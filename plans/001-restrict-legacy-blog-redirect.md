# Plan 001: The legacy `/blog/<slug>` redirect can no longer add a response header

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 7e6b956..HEAD -- nginx.conf scripts/check-nginx.sh .github/workflows/ci.yml`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `7e6b956`, 2026-11-27

## Why this matters

`nginx.conf` redirects old `/blog/<slug>` URLs to `/writing/<slug>/`. The slug
is captured with `[^/]+` and written into the `Location` header. nginx matches
a `location` regex against the *decoded* path, so a slug containing an encoded
line break (`%0d%0a`) is written into the response as a real line break, and
whatever follows it becomes a second response header chosen by the requester.

Measured on 2026-11-27 with `nginx:alpine` (nginx 1.31.10) serving this exact
file: `GET /blog/abc%0d%0aX-Injected:%20yes/` answered `301` with a
`Location: /writing/abc` line followed by a separate `X-Injected: yes/` header
line. Not measured: whether Cloudflare and Caddy, which sit in front of nginx
in production, pass such a request through.

After this plan the redirect only fires for slugs made of letters, digits, `-`
and `_` (every post slug on the site fits), anything else falls through to the
normal 404, and a script that requests the redirects from a real nginx runs in
CI so the behavior cannot regress unnoticed.

## Current state

- `nginx.conf` (repo root) — the only web-server config; copied into the
  `nginx:alpine` image by `Dockerfile`. Lines 44-47 today:

  ```nginx
      # Legacy /blog/<slug> -> /writing/<slug>/ (Astro static builds cannot do this)
      location ~ ^/blog/(?<slug>[^/]+)/?$ {
          return 301 /writing/$slug/;
      }
  ```

  No other `location` in the file writes a regex capture into a response. The
  other redirects return fixed strings, for example lines 24-26:

  ```nginx
      location ~ ^/(services|projects)/?$ {
          return 301 /work/;
      }
  ```

  Line 6 (`return 301 https://bustamam.tech$request_uri;`) uses the raw,
  still-encoded request URI and is not affected. Leave it alone.

- `scripts/` — plain Node and shell helpers run from CI. There is no
  `scripts/check-nginx.sh` yet; this plan creates it.

- `.github/workflows/ci.yml` — one job, `build-and-test`, on `ubuntu-latest`
  (docker and curl are preinstalled there). The step this plan adds goes right
  after this existing step (lines 31-32):

  ```yaml
        - name: Check internal links in dist
          run: node scripts/check-links.mjs dist
  ```

- Post slugs today (`src/content/writing/*.md`): all lower-case letters,
  digits and `-`, for example `url-shortener-phase-2-redis`.

- Existing tests never start nginx. `tests/ai-training.spec.ts` has one test
  that reads `nginx.conf` as text and matches two unrelated redirect lines;
  it is unaffected by this plan and must not be edited.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Docker available | `docker info --format '{{.ServerVersion}}'` | prints a version, exit 0 |
| nginx checks | `sh scripts/check-nginx.sh` | last line `nginx checks passed`, exit 0 |
| Config syntax | `docker run --rm -v "$PWD/nginx.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine nginx -t` | `syntax is ok` and `test is successful` |

No install or site build is needed for this plan.

## Scope

**In scope** (the only files you should modify):
- `nginx.conf` — one line (line 45)
- `scripts/check-nginx.sh` (create)
- `.github/workflows/ci.yml` — add one step

**Out of scope** (do NOT touch, even though they look related):
- Any other `location` block, the cache rules, `gzip_static`, or adding
  security headers to `nginx.conf` — separate, larger work.
- `tests/ai-training.spec.ts` — its text-matching nginx test stays as is.
- `Dockerfile`, `.github/workflows/deploy.yml`.
- Caddy or Cloudflare configuration — not in this repository.

## Git workflow

This repository never commits to `main` and gives every change its own worktree:

```bash
git fetch origin
git worktree add .claude/worktrees/blog-redirect -b fix/blog-redirect-header origin/main
cd .claude/worktrees/blog-redirect
```

- Commit style is conventional commits, as in `git log`:
  `fix(copy): use American spelling across src, with a spelling guard (#126) (#151)`.
  Suggested message: `fix(nginx): only redirect /blog/ slugs made of letters, digits, - and _`.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Add the check script, and watch it fail on today's config

Create `scripts/check-nginx.sh` with exactly this content:

```sh
#!/bin/sh
# Serves nginx.conf from a throwaway container and checks its redirects by
# requesting them, not by reading the file. Needs docker and curl.
#
#   sh scripts/check-nginx.sh [path/to/nginx.conf]
#
# Exits 0 when every check passes, 1 when any fails.
set -eu

CONF=${1:-nginx.conf}
CONF_ABS="$(cd "$(dirname "$CONF")" && pwd)/$(basename "$CONF")"
NAME="blog-nginx-check-$$"
PORT=${NGINX_CHECK_PORT:-18643}
URL="http://127.0.0.1:$PORT"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --name "$NAME" -p "127.0.0.1:$PORT:80" \
  -v "$CONF_ABS:/etc/nginx/conf.d/default.conf:ro" nginx:alpine >/dev/null
# Wait until nginx answers. --retry-all-errors matters: the port can accept a
# connection and return nothing before nginx is up.
curl -sS -o /dev/null --retry 20 --retry-all-errors --retry-delay 1 "$URL/"

fail=0

# check <path> <expected status> <expected Location header, or - for none>
check() {
  headers=$(curl -sS -o /dev/null -D - --path-as-is "$URL$1" | tr -d '\r')
  status=$(printf '%s\n' "$headers" | sed -n '1s/^HTTP[^ ]* \([0-9][0-9]*\).*/\1/p')
  location=$(printf '%s\n' "$headers" | sed -n 's/^[Ll]ocation: //p')
  [ -n "$location" ] || location=-
  if [ "$status" = "$2" ] && [ "$location" = "$3" ]; then
    echo "ok    $1 -> $status $location"
  else
    echo "FAIL  $1 -> $status $location (expected $2 $3)"
    fail=1
  fi
  # No request may add a header line of its own to the response.
  if printf '%s\n' "$headers" | grep -qi '^x-injected'; then
    echo "FAIL  $1 added a response header: $(printf '%s\n' "$headers" | grep -i '^x-injected')"
    fail=1
  fi
}

check /blog/hello                           301 /writing/hello/
check /blog/url-shortener-phase-2-redis/    301 /writing/url-shortener-phase-2-redis/
check /blog/under_score-and-dash            301 /writing/under_score-and-dash/
check '/blog/abc%0d%0aX-Injected:%20yes/'   404 -
check '/blog/abc%0aX-Injected:%20yes'       404 -
check '/blog/abc%20def'                     404 -
check /blog/a.b                             404 -
check /services                             301 /work/
check /projects/                            301 /work/
check /work/cdk-global                      301 /work/salty/
check /work/embedded-insurance/             301 /work/salty-ai/
check /ai-cohort-1                          301 '/ai-training/#everyday'
check /ai-cohort-2/                         301 '/ai-training/#connect'

if [ "$fail" -ne 0 ]; then
  echo "nginx checks FAILED"
  exit 1
fi
echo "nginx checks passed"
```

Do not change `nginx.conf` yet. Run the script against today's config to
prove the check can fail:

**Verify**: `sh scripts/check-nginx.sh; echo "exit=$?"` → output contains
these lines, and ends `nginx checks FAILED` / `exit=1`:

```
FAIL  /blog/abc%0d%0aX-Injected:%20yes/ -> 301 /writing/abc (expected 404 -)
FAIL  /blog/abc%0d%0aX-Injected:%20yes/ added a response header: X-Injected: yes/
FAIL  /blog/abc%20def -> 301 /writing/abc def/ (expected 404 -)
FAIL  /blog/a.b -> 301 /writing/a.b/ (expected 404 -)
```

(Measured on 2026-11-27: six `FAIL` lines, seven `ok` lines, exit 1.) If the
script passes at this point, the check does not bite — STOP.

### Step 2: Restrict the slug in `nginx.conf`

Replace line 45 only. From:

```nginx
    location ~ ^/blog/(?<slug>[^/]+)/?$ {
```

to:

```nginx
    location ~ ^/blog/(?<slug>[A-Za-z0-9_-]+)/?$ {
```

Leave the comment on line 44, the `return` on line 46 and the brace on line
47 unchanged. In the character class the `-` must stay last.

**Verify**: `sh scripts/check-nginx.sh; echo "exit=$?"` → 13 lines starting
`ok`, no `FAIL` line, then `nginx checks passed` and `exit=0`. (Measured with
this exact change on 2026-11-27.)

**Verify**: `git diff --stat -- nginx.conf` → `1 file changed, 1 insertion(+), 1 deletion(-)`.

### Step 3: Run the check in CI

In `.github/workflows/ci.yml`, add this step immediately after the
`Check internal links in dist` step, at the same indentation as its neighbors:

```yaml
      # Serves nginx.conf from a container and requests its redirects, so a
      # redirect that echoes part of the URL cannot ship unchecked.
      - name: Check nginx redirects
        run: sh scripts/check-nginx.sh
```

**Verify**: `grep -n -A1 "Check nginx redirects" .github/workflows/ci.yml` →
shows the step name followed by `run: sh scripts/check-nginx.sh`.

**Verify**: `python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/ci.yml'))" && echo valid`
→ `valid`. (If `yaml` is not installed, skip this check and say so in your report.)

## Test plan

- The new script *is* the test. It covers: three slugs that must still
  redirect, two encoded line-break slugs that must 404 without adding a
  header, a slug with a space and one with a dot that must 404, and the six
  other redirects in the file so they are exercised for the first time.
- Proof it bites: Step 1 (fails on the unfixed file) and Step 2 (passes on
  the fixed file).
- No Playwright or `bun test` change is needed; those suites never start nginx.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `sh scripts/check-nginx.sh` exits 0 and prints `nginx checks passed`
- [ ] `grep -c 'blog/(?<slug>\[A-Za-z0-9_-\]+)' nginx.conf` prints `1`
- [ ] `grep -c 'slug>\[^/\]' nginx.conf` prints `0`
- [ ] `grep -c "Check nginx redirects" .github/workflows/ci.yml` prints `1`
- [ ] `git status --short` lists only `nginx.conf`, `scripts/check-nginx.sh`, `.github/workflows/ci.yml` (and `plans/README.md`)
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- Line 45 of `nginx.conf` does not match the excerpt in "Current state".
- `docker info` fails: the fix cannot be verified without a real nginx. Do not
  ship the one-line change unverified.
- Step 1's script passes against the unmodified `nginx.conf`.
- Port 18643 is in use. Re-run once with `NGINX_CHECK_PORT=18644 sh scripts/check-nginx.sh`;
  if that also fails to start, stop.
- Any `ok` line from Step 1 turns into `FAIL` after Step 2 (the fix broke an
  existing redirect).

## Maintenance notes

- Any future redirect that writes a regex capture into `Location` must use an
  explicit character class, never `[^/]+` or `.*`, and needs its own `check`
  lines in `scripts/check-nginx.sh` (one that redirects, one that must not).
- Behavior change to mention in the PR: `/blog/<slug>` with a dot, space or any
  character outside `[A-Za-z0-9_-]` now gets the normal 404 instead of a
  redirect to a page that would itself 404.
- After the deploy, the operator can confirm the live site with:
  `curl -sS -o /dev/null -D - --path-as-is 'https://bustamam.tech/blog/abc%0d%0aX-Injected:%20yes/'`
  Expected: a `404` status line and no `x-injected` header.
- Deferred on purpose: security headers, cache rules for `.webp`/`.avif`, and
  the `gzip_static` setting in `nginx.conf`. This script is the harness that
  work should extend.
- This plan describes an unfixed weakness in a public repository. Do not
  publish this file (push, PR, issue) before the fix is merged and deployed.
