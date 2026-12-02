# Self-hosted n8n: intake workflow

Status: **prepared, not deployed.** Everything here is reference material and
config for abustamam/portfolio-blog#181. Nothing has been run on the server.
Facts below are tagged MEASURED (checked in this repo or from n8n's published
pages on 2026-12-02) or ASSUMED (not yet checked against a running instance).

This is the workflow that [`/automation/`](../src/pages/automation.astro)
describes: take a form post, sort it with an AI model, tell the owner by email,
send the customer a "we got it" note, draft the real reply, send it only when
the owner approves, and remind the owner the next morning.

Files, all under [`services/n8n-intake`](../services/n8n-intake):

| File | What it is |
|---|---|
| `workflows/intake.json` | The workflow export. No credentials, no addresses. Generated, do not hand-edit. |
| `src/approvalLink.js` | Sign and verify logic. Pasted verbatim into the Code nodes. |
| `src/nodes/*.js` | The rest of each Code node. |
| `scripts/build-workflow.mjs` | Builds `intake.json` from the two above. |
| `test/*.test.ts` | `bun test services/n8n-intake` |
| `compose.n8n.yml` | Compose service for n8n, pinned image. |
| `Caddyfile.n8n` | The two Caddy routes to merge into the `bustamam.tech` block. |
| `.env.example` | Placeholders for `/srv/n8n-intake.env`. |
| `schema.sql` | Roles, databases and the `intake_requests` table. |

## Architecture

```
browser ─POST /api/intake─────────▶ Cloudflare ─▶ Caddy (bustamam.tech)
owner's inbox ─GET/POST /api/intake/approve─▶          │ body limit, X-Real-IP
                                                       │ only these two paths
                                                       ▼
                                          n8n-intake:5678  (docker network only)
                                          ├─ /webhook/intake          form post
                                          ├─ /webhook/intake-approve  GET confirm page, POST send
                                          └─ schedule 08:00 America/Los_Angeles
                                                       │
                          ┌────────────────────────────┼────────────────────────┐
                          ▼                            ▼                        ▼
               postgres / n8n_intake         Anthropic Messages API      SMTP (owner's mail)
               intake_requests               (key from env)              owner note, customer note,
               (draft + recipient live here) summary, priority, draft    approved reply, reminder

editor and /healthz:  127.0.0.1:5678 on the server only, reached by SSH tunnel
postgres / n8n:       n8n's own tables (workflows, encrypted credentials)
```

### What happens to a form post

1. `POST /api/intake` with JSON `{ name, email, message, vertical?, website }`.
2. **Honeypot first.** A non-empty `website` gets `{"ok":true}` and nothing is
   stored or sent, the same fake success the quiz forms give.
3. **Validation.** `name` 1 to 120 characters, `email` a plain address of at most
   160, `message` 1 to 2000, `vertical` an optional kebab-case token of at most
   60. Anything else gets a 400 with the field names.
4. **Global cap.** A per-clock-hour counter (table `intake_rate`, one small row
   per hour, incremented atomically by one upsert) that also counts posts
   rejected over the cap. More than `INTAKE_MAX_PER_HOUR` (default 30) valid
   posts in a clock hour gets a 429. This is a circuit breaker for model and
   mail spend, not a per-IP limit; see "Rate limiting".
5. The request is stored (`status = new`) and the caller gets `{"ok":true}`. The
   rest runs after the response.
6. The model returns a one-line summary, a priority (`low`, `normal`, `high`,
   `urgent`) and a draft reply. The request text is passed as untrusted data and
   the model is told not to follow instructions in it. If the model call or its
   JSON fails, the owner still gets the mail, with the start of the customer's
   message as the summary, priority `normal`, and a generic draft.
7. The row is saved as `awaiting_approval`. The owner gets an email with the
   summary, priority, message, draft and the approval link. The customer gets a
   fixed "we got your request" note (no model text, no draft). `Reply-To` on the
   note is the owner.

### The approval link

`https://<site>/api/intake/approve?id=<32 hex>&exp=<unix seconds>&sig=<64 hex>`

- `sig` is HMAC-SHA256 over `"<id>.<exp>"`, keyed by `N8N_APPROVAL_SECRET`.
- The link carries no reply text and no address. The draft and the recipient
  are read from the database by `id`.
- **Expiry: 72 hours** from when the mail is built (`APPROVAL_TTL_SECONDS`).
  The reminder mail carries fresh links with a new 72 hours.
- **GET never sends.** Mail scanners and link previews prefetch links. GET
  verifies signature and expiry, looks the request up, and shows a page with
  the draft and a "Send this reply" button. The page says nothing has been sent.
- **POST sends.** The button posts `id`, `exp` and `sig` back. The workflow
  re-verifies them, then claims the row in one statement:
  `update ... set status = 'sending' where id = $1 and status = 'awaiting_approval'`.
  Only the request that wins the claim sends. A second click, a double post, an
  expired link, a bad signature, or an already-sent request sends nothing and
  gets an error page. If the mail node errors, the claim is released so the
  owner can try again. The outcome of that send is unknown (the server may have
  accepted the message and the acknowledgement been lost), so a retry after an
  unconfirmed send can deliver twice: check sent mail first. a crash between claim and send leaves the row in
  `sending` and sends nothing more (fix by hand, see "Operations").
- Constant-time comparison (`crypto.timingSafeEqual`) on equal-length digests.
  Failure reasons (`missing`, `malformed`, `bad-signature`, `expired`) stay
  internal; the pages say only "invalid or expired".

### The reminder

A schedule trigger runs at **08:00 `America/Los_Angeles`** (cron `0 8 * * *`;
the workflow's timezone setting is `America/Los_Angeles`, so daylight saving
time is handled). It emails the owner one digest of every request that is still
`awaiting_approval`, older than 4 hours, and not reminded yet, each with a fresh
link. Each request is reminded once (`reminded_at`). A request that arrives at
07:30 is reminded the next morning, not 30 minutes later. No unsent requests
means no mail.

## Decisions to know about

- **Env access in Code nodes.** The signing secret and settings are read with
  `$env`, so the compose file sets `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` (n8n
  blocks it by default, MEASURED from n8n's security variables page). Anyone who
  can edit workflows can then read the environment. Only the owner has an
  editor account, and the editor is not public.
- **Node `crypto` in Code nodes** needs `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.
  Whether the default internal task runner in 2.47 inherits that variable is
  ASSUMED. If Code nodes fail with a `crypto` error on first test, see n8n's
  task runner docs for passing it to the runner.
- **Credentials.** The model key and every address are environment variables.
  The SMTP and database secrets are not: see "Deviation from #181" below.
- **Model.** `https://api.anthropic.com/v1/messages` with `ANTHROPIC_API_KEY`.
  The model id is `INTAKE_MODEL`, default `claude-haiku-5-5`.
- **Customer note abuse.** The "we got it" note goes to whatever address the
  form gave, so the form can be used to send one short note to a stranger. The
  hourly cap and the rate limit below bound that; they do not remove it.

## Deviation from #181

Issue #181 says credentials (mail, model API key) live in the server's
environment, not in git. The model key does. **The SMTP and Postgres secrets do
not:** they are n8n credential objects (`Intake SMTP`, `Intake DB`) typed into
the editor once and stored in the `n8n` database, encrypted with
`N8N_ENCRYPTION_KEY`, which is in the environment file. Nothing secret is in git.

Why the environment-variable route was not used (MEASURED from n8n's docs on
2026-12-02):

- n8n's `CREDENTIALS_OVERWRITE_DATA` exists
  (https://docs.n8n.io/hosting/configuration/environment-variables/credentials/),
  described only as "Overwrites for credentials". Its own page,
  https://docs.n8n.io/administer/manage-credentials/credential-overwrites/,
  says it is for setting data such as OAuth client secrets globally, gives only
  OAuth examples (`googleOAuth2Api` and similar), and says the environment
  variable form "isn't recommended" because "Environment variables aren't
  protected in n8n, so the data can leak to users". It recommends a REST
  endpoint instead.
- Neither page says overwrites work for the `smtp` or `postgres` credential
  types, and neither says whether `n8n:2.47.7` behaves differently. Using it for
  them would be a guess, and it would still need a credential object created in
  the editor for the nodes to point at.

What would close the gap: run one test on a throwaway instance of the pinned
image to see whether `CREDENTIALS_OVERWRITE_DATA='{"smtp":{...},"postgres":{...}}'`
fills those two types and survives a restart. If it does, add the values to
`.env.example` and `compose.n8n.yml` and drop the typing in owner step 8.
Alternatively, render the two credentials from the environment at deploy time
and load them with `n8n import:credentials`. Either puts the secrets in
`/srv/n8n-intake.env` next to the others.

## Owner steps (one time)

Everything marked **OWNER** needs your accounts, DNS or secrets. None of it has
been done.

1. **OWNER: pick the mail account.** Any SMTP account that can send as
   `INTAKE_FROM_EMAIL`. Set up SPF and DKIM for that sender domain, or the
   customer note will land in spam.
2. **OWNER: get a model API key** and spend limit from the model provider.
3. **OWNER: DNS.** None needed if the routes live on `bustamam.tech`, which is
   how this is written. (An `n8n.` subdomain is deliberately not used: the
   editor must not be reachable by name.)
4. **OWNER: create the secrets** on the server:

   ```bash
   openssl rand -hex 32   # N8N_ENCRYPTION_KEY
   openssl rand -hex 32   # N8N_APPROVAL_SECRET
   openssl rand -hex 24   # database passwords, one each for roles n8n and n8n_intake
   ```

   Copy `services/n8n-intake/.env.example` to `/srv/n8n-intake.env`, `chmod 600`
   it, and fill it in. **Back up `N8N_ENCRYPTION_KEY` somewhere outside the
   server**: without it a restored database cannot decrypt its credentials.
5. **Databases.** On the server, from the repo checkout:

   ```bash
   N8N_DB_PW=$(openssl rand -hex 24); INTAKE_DB_PW=$(openssl rand -hex 24)
   echo "DB_POSTGRESDB_PASSWORD=$N8N_DB_PW" >> /srv/n8n-intake.env   # replace the placeholder line instead if present
   docker exec -i postgres psql -U postgres -v ON_ERROR_STOP=1 \
     -v n8n_pw="$N8N_DB_PW" -v intake_pw="$INTAKE_DB_PW" \
     < services/n8n-intake/schema.sql
   ```

   Keep `$INTAKE_DB_PW`; you type it into the `Intake DB` credential in step 8.
6. **Container.** Merge `compose.n8n.yml` into the server's compose file (the
   external `srv-network`, the `postgres` service name and the `wud.watch`
   label follow the quiz service). Then `docker compose up -d n8n-intake`.
7. **Caddy.** Merge `Caddyfile.n8n` into the existing `bustamam.tech` block,
   above the catch-all. Edit `/srv/Caddyfile` in place, as
   `docs/ai-quiz-setup.md` explains, then validate and reload.
8. **Editor.** Tunnel in, create the owner account, add the two credentials:

   ```bash
   ssh -L 5678:127.0.0.1:5678 <your-server>   # then open http://127.0.0.1:5678
   ```

   The first visit asks you to create the owner account. Do it before anything
   else, over the tunnel, with a strong password and 2FA if offered. Create
   credentials named exactly **Intake SMTP** and **Intake DB** (host
   `postgres`, database `n8n_intake`, user `n8n_intake`).
9. **Import** (below), connect the two credentials on the nodes that show a
   warning, and run the checks in "Before turning it on".

## Import the workflow

Editor: **Workflows, Import from file**, choose `workflows/intake.json`. Or on
the server:

```bash
docker cp services/n8n-intake/workflows/intake.json n8n-intake:/tmp/intake.json
docker exec n8n-intake n8n import:workflow --input=/tmp/intake.json
```

The export is inactive. After import, open each Postgres node and each mail
node, select `Intake DB` / `Intake SMTP` if the node shows a missing-credential
warning (credential ids differ between instances; the names match), then
activate the workflow.

To change the workflow: edit `src/approvalLink.js` or `src/nodes/*.js`, run
`bun services/n8n-intake/scripts/build-workflow.mjs`, commit the regenerated
`intake.json`, and re-import. If you change it in the editor instead, export it
and run `bun test services/n8n-intake`, which checks for secrets and for drift
from the source.

### Before turning it on (nothing here has been checked)

These are ASSUMED until someone runs them against a real instance:

- [ ] A POST to the webhook with the owner's own address as the customer gets
      one owner mail and one customer note, and the owner mail's link works.
- [ ] **The confirm page's button works.** n8n serves HTML from webhooks inside
      a sandboxed frame in recent versions; a form post out of that frame may
      be blocked. If it is, serve the confirm page from Caddy as a static file
      that posts to `/api/intake/approve`, and keep n8n for the verify and send.
- [ ] Opening the link twice (GET) sends nothing; pressing the button twice
      sends once.
- [ ] A link with one character changed, and a link older than 72 hours, return
      the error page and send nothing.
- [ ] Code nodes can `require('crypto')` and read `$env`.
- [ ] The reminder fires at 08:00 Pacific. Test by temporarily setting the
      cron to a few minutes ahead.
- [ ] Two webhooks on the same path (`intake-approve`, GET and POST) both
      register.

## Rotate the approval secret

Rotate when a link might have leaked or when you rotate secrets as a habit.

1. In `/srv/n8n-intake.env`, move the current value of `N8N_APPROVAL_SECRET`
   into `N8N_APPROVAL_SECRET_PREVIOUS`, and set a new `N8N_APPROVAL_SECRET`
   (`openssl rand -hex 32`).
2. `docker compose up -d --force-recreate n8n-intake`. New links use the new
   secret. Links already in the inbox keep working for up to 72 hours, because
   verification accepts either secret.
3. After 72 hours, empty `N8N_APPROVAL_SECRET_PREVIOUS` and recreate again.
4. To kill every outstanding link at once, skip step 1's "previous" value: old
   links fail immediately. The reminder skips rows with `reminded_at` set, so
   clear it to have pending requests get fresh links in the next reminder:

   ```bash
   docker exec postgres psql -U postgres -d n8n_intake -c "update intake_requests set reminded_at = null where status = 'awaiting_approval';"
   ```

## Health check

n8n's own health endpoint is `/healthz` (the path is `N8N_ENDPOINT_HEALTH`,
default `healthz`, MEASURED on n8n's endpoints variables page). It answers once
n8n is up. `/healthz/readiness` also reports the database connection (ASSUMED
from n8n's monitoring docs; check on the pinned version).

Caddy does not route either path, so they are not public. From the server:

```bash
curl -fsS --max-time 5 http://127.0.0.1:5678/healthz && echo ok
docker inspect --format '{{.State.Health.Status}}' n8n-intake   # healthy
```

A cron job:

```cron
*/5 * * * *  curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:5678/healthz/readiness || echo "n8n-intake down $(date -Is)" >> /var/log/n8n-intake-health.log
```

`curl -f` exits 22 on an HTTP error and 7 or 28 when the port is closed or
slow. A deploy script can gate on the same command, or on the container's
`healthy` status. The compose healthcheck uses `wget`, which the image is
ASSUMED to include; if the container reports unhealthy while `curl` from the
host works, switch the check to `node -e` with `http.get`.

This only tells you n8n is up. It does not tell you the 08:00 reminder ran or
that mail is being delivered. See "What is not done".

## Rate limiting (open decision)

Stock Caddy has no rate limiter, and n8n has no per-IP limit. Inside the
workflow there is only the global hourly cap above, which stops a flood from
running up the model bill but also lets one abuser lock real customers out. A
per-IP limit has to come from outside n8n. Nothing below is implemented.

| Option | Per-IP limit | Cost and trade-offs |
|---|---|---|
| **A. Front the webhook with `ai-quiz-intake`** (issue #183) | Yes: its 10 per hour per `X-Real-IP`, plus honeypot, JSON-only and body limit, already tested | The site's form posts to the existing service; it forwards valid posts to `n8n-intake:5678/webhook/intake` on the docker network. The form path then needs no public route to n8n at all (only the approval link does). Costs a new route in that service, which is a code change there and a dependency from this workflow on that service's uptime. The honeypot and validation then exist twice (kept in n8n too, so the webhook is safe if reached another way). |
| **B. Caddy build with a rate-limit module** (e.g. `caddy-ratelimit`) | Yes, at the edge, per `client_ip` | Replaces the stock Caddy image on the server with a custom build that must be kept up to date, and every other site on that Caddy is on the new binary. Smallest app change, largest ops change. |
| **C. Cloudflare rate limiting rule** on `/api/intake` | Yes, per IP, at Cloudflare | No server change. Counted by Cloudflare, so it works even if Caddy or n8n is down; depends on the plan's rule limits (the free plan has a small allowance and coarse periods) and ties the protection to one vendor's dashboard rather than to the repo. |
| **D. Global cap only** (what is built) | No | Free and already in the workflow. Not enough alone for a public form that mails strangers. |

**Recommendation: A, with C as a cheap stopgap until A ships.** A keeps the
limit, honeypot and body cap in the same tested code as the other forms, keeps
the form route off n8n entirely, and needs no change to Caddy's binary. B is
the fallback if the intake service should not grow a second job.

## Backup and restore

What lives where:

| Thing | Where | In git |
|---|---|---|
| Workflow definitions | `workflows/intake.json`, and the `n8n` database | yes (export) |
| Credentials (SMTP, DB) | `n8n` database, encrypted by `N8N_ENCRYPTION_KEY` | no |
| Requests, drafts, status | `n8n_intake` database | no |
| Secrets and env | `/srv/n8n-intake.env` | no |

Back up (daily is plenty at this volume; keep a copy off the server):

```bash
umask 077; mkdir -p ~/backups/n8n-intake; d=$(date +%F)
docker exec postgres pg_dump -U postgres -Fc n8n        > ~/backups/n8n-intake/n8n-$d.dump
docker exec postgres pg_dump -U postgres -Fc n8n_intake > ~/backups/n8n-intake/n8n_intake-$d.dump
cp /srv/n8n-intake.env ~/backups/n8n-intake/env-$d   # contains secrets: encrypt before it leaves the server
```

Restore onto a rebuilt server:

1. Do owner steps 4 to 7: env file (with the **same** `N8N_ENCRYPTION_KEY` and
   `N8N_APPROVAL_SECRET`), roles and empty databases from `schema.sql`, the
   container, the Caddy routes. Keep the container stopped for step 2.
2. Load the dumps (`schema.sql` already created the table; restore over it):

   ```bash
   docker exec -i postgres pg_restore -U postgres -d n8n        --clean --if-exists --no-owner --role=n8n < n8n-YYYY-MM-DD.dump
   docker exec -i postgres pg_restore -U postgres -d n8n_intake --clean --if-exists --no-owner < n8n_intake-YYYY-MM-DD.dump
   docker exec -i postgres psql -U postgres -d n8n_intake -c "grant select, insert, update on intake_requests to n8n_intake;"
   docker exec -i postgres psql -U postgres -d n8n_intake -c "grant select, insert, update on intake_rate to n8n_intake;"
   ```
3. Start the container. Owner step 5 generated new database passwords, but the
   restored `Intake DB` credential still holds the old one: open the editor
   (tunnel) and update the `Intake DB` credential with the new `$INTAKE_DB_PW`.
   The workflows and credentials come back from the `n8n`
   database. If you lost that dump, re-import `workflows/intake.json` and
   recreate the two credentials by hand (owner step 8); pending requests in
   `n8n_intake` still work.
4. Run the health check, then the checks under "Before turning it on".

If `N8N_ENCRYPTION_KEY` is lost, the `n8n` database restores but its
credentials do not decrypt: recreate them in the editor.

## Operations

- Requests stuck in `sending` (a crash between claim and send):
  `docker exec -i postgres psql -U postgres -d n8n_intake -c "select id, name, created_at from intake_requests where status = 'sending';"`
  Check the owner's sent mail. If it did not go, set the row back to
  `awaiting_approval`; if it did, set it to `sent`.
- Customer text and drafts stay in `n8n_intake` until someone deletes rows
  (the workflow role cannot). n8n's own execution history is pruned after 7
  days (`EXECUTIONS_DATA_MAX_AGE=168`) and keeps successful runs off entirely.
- n8n upgrades: change the pinned tag in `compose.n8n.yml`, read n8n's release
  notes first, back up, then re-run the checklist above.

## What is not done

- Nothing is deployed. No server access was used; no image was pulled; the
  workflow has never run in n8n. `intake.json` is built to n8n's node schema
  from documentation and is untested inside a real instance.
- `package.json` and CI do not run these tests yet. Change this line in the
  `verify` script and the matching step in `.github/workflows/ci.yml`:
  add `&& bun test services/n8n-intake` after `bun test services/ai-quiz-intake`.
- Rate limiting (decision above), and the repoint of the form: the demo at
  `ai-demo.bustamam.tech` still posts to the dead hosted workspace. That form's
  source is not in this repo.
- `/automation/` still says no workflow is running. Update that note once the
  checklist passes, and not before.
- The owner cannot edit the draft before sending; they can reply by hand
  instead. No SMS for emergencies.
- No alert if the 08:00 reminder fails or mail bounces. The health check covers
  only whether n8n is up. A heartbeat from the reminder to an uptime monitor
  would close that.
- CORS: if the form is served from another origin, set the webhook's allowed
  origins and also add `OPTIONS` to the `@intake_post` method list in the
  Caddyfile, or the preflight fails; the same-origin site form needs nothing.
- The compose snippet's `wud.watch=false` label and `srv-network` follow the
  quiz service; confirm they match the server's actual compose file.
