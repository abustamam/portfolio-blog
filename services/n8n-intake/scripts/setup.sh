#!/usr/bin/env bash
# Brings up one business's intake stack from its config file, on a server with
# Docker. Safe to run again: secrets that exist are kept, the database schema
# is created once, migrations are idempotent, and the workflow is re-imported
# and published from the config every time.
#
#   services/n8n-intake/scripts/setup.sh --business services/n8n-intake/businesses/<slug>.json --dir /srv/intake-<slug>
#
# First run only, these must be in the environment (never on the command line):
#   INTAKE_ANTHROPIC_API_KEY   the business's own model key
#   SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD   its sending account (implicit TLS)
#   GATEWAY_ALLOWED_ORIGINS    the business's site origins, comma-separated
# Optional: INTAKE_HEARTBEAT_URL (uptime monitor ping URL), SMTP_SECURE (default true),
# CADDY_GLOBAL (e.g. local_certs for a test run), HTTP_PORT, HTTPS_PORT, N8N_LOCAL_PORT.
#
# It writes, in --dir, mode 600: stack.env (compose settings and the Postgres
# superuser password), n8n-intake.env (n8n's settings and secrets),
# credentials.json (database and SMTP credentials for n8n), intake.json (the
# built workflow). Back up --dir: N8N_ENCRYPTION_KEY in it decrypts the stored
# credentials.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
svc=$(cd "$here/.." && pwd)
repo=$(cd "$svc/../.." && pwd)

business='' dir='' skip_checks=0
while [ $# -gt 0 ]; do
  case "$1" in
    --business) business=$2; shift 2 ;;
    --dir) dir=$2; shift 2 ;;
    --skip-checks) skip_checks=1; shift ;;
    -h|--help) sed -n '2,24p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$business" ] && [ -n "$dir" ] || { echo "usage: $0 --business <file> --dir <dir>" >&2; exit 2; }
business=$(cd "$(dirname "$business")" && pwd)/$(basename "$business")
mkdir -p "$dir"
dir=$(cd "$dir" && pwd)
umask 077

say() { printf '\n== %s\n' "$*"; }
die() { echo "setup: $*" >&2; exit 1; }
rand() { openssl rand -hex "$1"; }
need() { command -v "$1" >/dev/null || die "$1 is not installed"; }
need docker
need openssl
need python3

# Runs bun from PATH, or from the pinned image when the server has none.
bunx_() {
  if command -v bun >/dev/null; then
    bun "$@"
  else
    docker run --rm -u "$(id -u):$(id -g)" -v "$repo:$repo" -v "$dir:$dir" -w "$PWD" oven/bun:1.3.14-alpine bun "$@"
  fi
}

say "1. Check the config and build the workflow"
bunx_ "$svc/scripts/build-workflow.mjs" --business "$business" --out "$dir/intake.json"
slug=$(bunx_ -e "import { loadBusiness } from '$svc/scripts/business-config.mjs'; console.log(loadBusiness('$business').slug)")
base_url=$(bunx_ -e "import { loadBusiness } from '$svc/scripts/business-config.mjs'; console.log(loadBusiness('$business').publicBaseUrl)")
host=${base_url#https://}

# set_line FILE KEY VALUE: replace the KEY= line, or append it.
set_line() {
  local f=$1 k=$2 v=$3 tmp
  tmp=$(mktemp "$dir/.tmp.XXXXXX")
  grep -v "^$k=" "$f" > "$tmp" || true
  printf '%s=%s\n' "$k" "$v" >> "$tmp"
  mv "$tmp" "$f"
  chmod 600 "$f"
}
get_line() { grep -m1 "^$2=" "$1" 2>/dev/null | cut -d= -f2- || true; }
# keep_or FILE KEY DEFAULT: keep an existing non-empty value, else set DEFAULT.
keep_or() {
  local cur; cur=$(get_line "$1" "$2")
  if [ -z "$cur" ]; then set_line "$1" "$2" "$3"; fi
}

say "2. Write the env files"
stack_env=$dir/stack.env
n8n_env=$dir/n8n-intake.env
touch "$stack_env" "$n8n_env"
chmod 600 "$stack_env" "$n8n_env"

keep_or "$stack_env" POSTGRES_PASSWORD "$(rand 24)"
set_line "$stack_env" COMPOSE_PROJECT_NAME "intake-$slug"
set_line "$stack_env" INTAKE_ENV_FILE "$n8n_env"
set_line "$stack_env" INTAKE_HOST "$host"
set_line "$stack_env" GATEWAY_SOURCE "site"
if [ -n "${GATEWAY_ALLOWED_ORIGINS:-}" ]; then set_line "$stack_env" GATEWAY_ALLOWED_ORIGINS "$GATEWAY_ALLOWED_ORIGINS"; fi
[ -n "$(get_line "$stack_env" GATEWAY_ALLOWED_ORIGINS)" ] || die "GATEWAY_ALLOWED_ORIGINS is not set (first run: export it)"
for k in CADDY_GLOBAL HTTP_PORT HTTPS_PORT N8N_LOCAL_PORT; do
  if [ -n "${!k:-}" ]; then set_line "$stack_env" "$k" "${!k}"; fi
done

# Secrets: generated once, never overwritten.
keep_or "$n8n_env" N8N_ENCRYPTION_KEY "$(rand 32)"
keep_or "$n8n_env" DB_POSTGRESDB_PASSWORD "$(rand 24)"
keep_or "$n8n_env" N8N_APPROVAL_SECRET "$(rand 32)"
keep_or "$n8n_env" N8N_APPROVAL_SECRET_PREVIOUS ""
keep_or "$n8n_env" INTAKE_BOUNCE_TOKEN "$(rand 24)"
if [ -n "${INTAKE_ANTHROPIC_API_KEY:-}" ]; then set_line "$n8n_env" INTAKE_ANTHROPIC_API_KEY "$INTAKE_ANTHROPIC_API_KEY"; fi
[ -n "$(get_line "$n8n_env" INTAKE_ANTHROPIC_API_KEY)" ] || die "INTAKE_ANTHROPIC_API_KEY is not set (first run: export it)"
if [ -n "${INTAKE_HEARTBEAT_URL:-}" ]; then set_line "$n8n_env" INTAKE_HEARTBEAT_URL "$INTAKE_HEARTBEAT_URL"; fi
# Settings from the config file: rewritten every run, so the file is the source.
while IFS= read -r line; do
  set_line "$n8n_env" "${line%%=*}" "${line#*=}"
done < <(bunx_ -e "import { loadBusiness, envLines } from '$svc/scripts/business-config.mjs'; console.log(envLines(loadBusiness('$business')).join('\n'))")

creds=$dir/credentials.json
if [ ! -s "$creds" ]; then
  for k in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD; do
    [ -n "${!k:-}" ] || die "$k is not set (first run: export it)"
  done
  intake_db_pw=$(rand 24)
  CREDS_OUT=$creds INTAKE_DB_PW=$intake_db_pw SMTP_SECURE=${SMTP_SECURE:-true} \
    python3 - "$svc/credentials.example.json" <<'PY'
import json, os, sys
c = json.load(open(sys.argv[1]))
for e in c:
    d = e["data"]
    if e["type"] == "postgres":
        d["password"] = os.environ["INTAKE_DB_PW"]
    elif e["type"] == "smtp":
        d.update(host=os.environ["SMTP_HOST"], port=int(os.environ["SMTP_PORT"]), user=os.environ["SMTP_USER"],
                 password=os.environ["SMTP_PASSWORD"], secure=os.environ["SMTP_SECURE"] == "true")
fd = os.open(os.environ["CREDS_OUT"], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f:
    json.dump(c, f, indent=2)
PY
fi
intake_db_pw=$(python3 -c 'import json,sys; print(next(e["data"]["password"] for e in json.load(open(sys.argv[1])) if e["type"]=="postgres"))' "$creds")

compose() { docker compose --env-file "$stack_env" -f "$svc/stack/compose.yml" "$@"; }
wait_healthy() {
  local svc_name=$1 i id state
  for i in $(seq 1 60); do
    id=$(compose ps -q "$svc_name")
    state=$(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null || echo starting)
    [ "$state" = healthy ] && return 0
    sleep 3
  done
  die "$svc_name did not become healthy"
}
psql_() { compose exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 "$@"; }

say "3. Start Postgres and create the databases"
compose up -d postgres
wait_healthy postgres
if [ "$(psql_ -Atc "select 1 from pg_database where datname = 'n8n_intake'")" != 1 ]; then
  psql_ -v n8n_pw="$(get_line "$n8n_env" DB_POSTGRESDB_PASSWORD)" -v intake_pw="$intake_db_pw" < "$svc/schema.sql"
else
  echo "databases exist; schema.sql skipped"
fi
for m in "$svc"/migrations/*.sql; do
  echo "migration $(basename "$m")"
  psql_ -d n8n_intake -q < "$m"
done

say "4. Start n8n, import credentials and the workflow, publish"
compose up -d n8n-intake
wait_healthy n8n-intake
n8n_id=$(compose ps -q n8n-intake)
docker cp "$creds" "$n8n_id:/tmp/credentials.json"
docker exec "$n8n_id" n8n import:credentials --input=/tmp/credentials.json
docker exec -u root "$n8n_id" rm -f /tmp/credentials.json
docker cp "$dir/intake.json" "$n8n_id:/tmp/intake.json"
docker exec "$n8n_id" n8n import:workflow --input=/tmp/intake.json
docker exec "$n8n_id" n8n publish:workflow --id=intakeWorkflow01
docker exec -u root "$n8n_id" rm -f /tmp/intake.json
compose restart n8n-intake
sleep 5
wait_healthy n8n-intake

say "5. Start the gateway and Caddy"
compose up -d --build intake-gateway caddy

hooks=$(psql_ -d n8n -Atc "select string_agg(\"webhookPath\" || ' ' || method, ', ' order by \"webhookPath\", method) from webhook_entity")
echo "webhooks: $hooks"
[ "$hooks" = "intake POST, intake-approve GET, intake-approve POST, intake-bounce POST" ] || die "unexpected webhooks: $hooks"

if [ "$skip_checks" = 0 ]; then
  say "6. Checks"
  gw_id=$(compose ps -q intake-gateway)
  for i in $(seq 1 20); do docker exec "$gw_id" wget -qO- http://127.0.0.1:3000/healthz >/dev/null 2>&1 && break; sleep 1; done
  # A honeypot post through the gateway: 200, nothing forwarded or stored.
  before=$(psql_ -d n8n_intake -Atc 'select count(*) from intake_requests')
  code=$(docker exec "$gw_id" wget -q -S -O- --header 'content-type: application/json' \
    --post-data '{"name":"Setup check","email":"setup@example.com","message":"honeypot","website":"x"}' \
    http://127.0.0.1:3000/intake 2>&1 | awk '/HTTP\//{print $2}' | tail -1)
  after=$(psql_ -d n8n_intake -Atc 'select count(*) from intake_requests')
  echo "honeypot through the gateway: HTTP $code, rows $before -> $after"
  [ "$code" = 200 ] && [ "$before" = "$after" ] || die "honeypot check failed"
  # The purge function answers as the workflow role would call it.
  psql_ -d n8n_intake -Atc "set role n8n_intake; select * from intake_purge(90);" >/dev/null && echo "intake_purge: callable by n8n_intake"
fi

cat <<EOF

Done. Still to do by hand (docs/n8n-intake-setup.md, "A new business"):
  - DNS: point $host at this server. Caddy gets the certificate on the first request.
  - Mail provider: send bounce and complaint events to
      $base_url/api/intake/bounce?token=<INTAKE_BOUNCE_TOKEN from $n8n_env>
  - Uptime monitor: a daily check, expected at $(bunx_ -e "import { loadBusiness } from '$svc/scripts/business-config.mjs'; const c = loadBusiness('$business'); console.log(c.reminderHour + ':00 ' + c.timeZone)"), and its URL in INTAKE_HEARTBEAT_URL.
  - Editor owner account: ssh -L 5678:127.0.0.1:5678 <server>, open http://127.0.0.1:5678.
  - The checks in "Before turning it on".
EOF
