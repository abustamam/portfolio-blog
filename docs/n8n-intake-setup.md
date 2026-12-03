# Self-hosted n8n: intake workflow

Status: **deployed on 2026-12-02; the forms are live since 2026-12-03.** n8n
runs on the server with the workflow published. Three paths are public:
`/api/intake/approve` (the approval link), `/api/ai-quiz/inquiry` (the form on
`/automation/`) and `/api/ai-quiz/demo` on `ai-demo.bustamam.tech` (the demo).
The two form paths go through `ai-quiz-intake`, which holds the per-IP limit
(see "Rate limiting"); n8n's own webhook `/api/intake` is still not routed.
See "Server results". Facts below are tagged MEASURED (checked in this repo,
from n8n's published pages, in the local dry run, or on the server, on the
dates given) or ASSUMED (not yet checked against a running instance).

The dry run used the pinned image `n8nio/n8n:2.47.7` with this repo's compose
service and Caddy routes, a throwaway `postgres:16`, and a local mail catcher in
place of SMTP. See "Dry run results". It found three defects, all fixed in the
export: the reminder's schedule never registered, every mail carried an n8n
footer, and a re-import added a second copy of the workflow.

Since #194 the workflow is a per-business template: one copy per business, on
that business's own server and accounts, driven by a config file. See "A new
business" for bringing one up, "Data rules" and "Monitoring" for what was added
with it. bustamam.tech is the first business (`businesses/bustamam-tech.json`).

This is the workflow that [`/automation/`](../src/pages/automation.astro)
describes: take a form post, sort it with an AI model, tell the owner by email,
send the customer a "we got it" note, draft the real reply, send it only when
the owner approves, and remind the owner the next morning.

Files, all under [`services/n8n-intake`](../services/n8n-intake):

| File | What it is |
|---|---|
| `businesses/<slug>.json` | One business's config: name, addresses, time zone, reminder hour, limits, switches, prompt pack. No secrets. |
| `workflows/intake.json` | The workflow export for `bustamam-tech`. No credentials, no addresses. Generated, do not hand-edit. |
| `src/approvalLink.js` | Sign and verify logic. Pasted verbatim into the Code nodes. |
| `src/nodes/*.js` | The rest of each Code node. |
| `scripts/business-config.mjs` | Checks a config file; gives its env file lines. |
| `scripts/build-workflow.mjs` | Builds a workflow from the config and the two above (`--business`, `--out`). |
| `scripts/setup.sh` | Brings up a new business's stack from its config (see "A new business"). |
| `stack/compose.yml`, `stack/Caddyfile` | That stack: Postgres, n8n, the form gateway, Caddy. |
| `test/*.test.ts` | `bun test services/n8n-intake` |
| `compose.n8n.yml` | Compose service for n8n on the bustamam.tech server, pinned image. |
| `Caddyfile.n8n` | The Caddy routes to merge into the `bustamam.tech` block. |
| `.env.example` | Placeholders for `/srv/n8n-intake.env`. |
| `credentials.example.json` | Placeholders for the two n8n credentials, loaded with `n8n import:credentials`. |
| `schema.sql` | Roles, databases and the `intake_requests` table. Run once. |
| `migrations/*.sql` | Later schema changes, safe to re-run. `002` adds the note limit and `intake_purge()`. |

The form gateway for a business's own site is [`services/intake-gateway`](../services/intake-gateway/README.md).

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

1. `POST /api/intake` with JSON `{ name, email, message, business?, vertical?, source?, website }`.
   The site's forms do not post here directly: they post to `ai-quiz-intake`,
   which forwards (see "Rate limiting").
2. **Honeypot first.** A non-empty `website` gets `{"ok":true}` and nothing is
   stored or sent, the same fake success the quiz forms give.
3. **Validation.** `name` 1 to 120 characters, `email` a plain address of at most
   160, `message` 1 to 2000, `vertical` an optional kebab-case token of at most
   60, `business` an optional name of at most 120 (cleaned like `name`), `source`
   an optional kebab-case token of at most 40 (default `site`). Anything else gets
   a 400 with the field names. Both new fields are stored, `business` goes to the
   model request, and `source` is a tag in the owner mail's subject
   (`[site] [normal] summary`), so a form from another place is never mixed in
   untagged.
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
   note is the owner. The note goes out at most once per address per day (an
   insert into `intake_note_sent` that only the first request of the day wins),
   and not at all when `INTAKE_CUSTOMER_NOTE=off`. If the model key was
   rejected or its credit ran out, the owner mail's subject starts with
   `[model key problem]` and an alert goes to the monitor (see "Monitoring").

### The approval link

`https://<site>/api/intake/approve?id=<32 hex>&exp=<unix seconds>&sig=<64 hex>`

- `sig` is HMAC-SHA256 over `"<id>.<exp>"`, keyed by `N8N_APPROVAL_SECRET`.
- The link carries no reply text and no address. The draft and the recipient
  are read from the database by `id`.
- **Expiry: 72 hours** from when the mail is built (`APPROVAL_TTL_SECONDS`).
  The reminder mail carries fresh links with a new 72 hours.
- **GET never sends.** Mail scanners and link previews prefetch links. GET
  verifies signature and expiry, looks the request up, and shows a page with
  the draft in an editable box and a "Send this reply" button. The page says
  nothing has been sent.
- **The owner can edit the draft** (#194). What is in the box when they press
  the button is what is sent and stored, up to 2000 characters (more gets a
  "too long, nothing sent" page). An empty box sends the stored draft. The
  edit is not signed; only someone holding the owner's link can post one.
- **POST sends.** The button posts `id`, `exp`, `sig` and `draft` back. The
  workflow re-verifies the link, then claims the row and saves the edit in one
  statement:
  `update ... set status = 'sending', draft_reply = coalesce(nullif($2, ''), draft_reply) where id = $1 and status = 'awaiting_approval'`.
  Only the request that wins the claim sends. A second click, a double post, an
  expired link, a bad signature, or an already-sent request sends nothing and
  gets an error page. If the mail node errors, the claim is released so the
  owner can try again. The outcome of that send is unknown (the server may have
  accepted the message and the acknowledgement been lost), so a retry after an
  unconfirmed send can deliver twice: check sent mail first. A crash between claim and send leaves the row in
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
  The default internal task runner in 2.47.7 inherits it, and Code nodes read
  `$env` (MEASURED: the dry run signed and verified links).
- **Credentials.** The model key and every address are environment variables.
  The SMTP and database secrets are not: see "Deviation from #181" below.
- **Model.** `https://api.anthropic.com/v1/messages` with
  `INTAKE_ANTHROPIC_API_KEY`. Not `ANTHROPIC_API_KEY`: n8n 2.47.7 reads that
  name for its editor Assistant (MEASURED: `instance-ai-settings.service.js`
  maps the provider `anthropic` to it, and the editor's "Connect a model"
  dialog showed the key as set by the environment), so the Assistant could
  spend the workflow's key.
  The model id is `INTAKE_MODEL`, default `claude-haiku-5-5`.
- **How the mails look.** Every mail is sent as `"Business Name" <fromEmail>`,
  so an inbox lists the business and not the mailbox name. The owner notice,
  the customer note and the approved reply go out with an HTML part next to
  the plain text (same words; the owner notice gets a button for the approval
  link). The reminder and the bounce alert stay plain text. The HTML uses
  inline styles and tables only, and every value a person or the model wrote
  is escaped. The only remote content is the logo, when `logoUrl` is set: one
  image from the business's own site, with the business name as its alt text
  for clients that block images. Bustamam Technology's is
  `public/bustamam-technology-wordmark.png`, written by
  `scripts/build-wordmark.ts` on solid white so dark-mode clients do not hide
  it. "Build reply mail" sits
  between the claim and the send; its error output releases the claim, like a
  failed send. MEASURED in tests, and on the server in Gmail (see "Server
  results"); Outlook and Apple Mail are not checked.
- **Customer note abuse.** The "we got it" note goes to whatever address the
  form gave, so the form can be used to send one short note to a stranger. One
  note per address per day, the hourly cap and the per-IP limit bound that; they
  do not remove it. `INTAKE_CUSTOMER_NOTE=off` removes it, at the cost of
  customers getting no acknowledgement.

## Deviation from #181

Issue #181 says credentials (mail, model API key) live in the server's
environment, not in git. The model key does. **The SMTP and Postgres secrets do
not:** they are n8n credential objects (`Intake SMTP`, `Intake DB`) stored in
the `n8n` database, encrypted with `N8N_ENCRYPTION_KEY`, which is in the
environment file. Nothing secret is in git.

They are loaded from a file, not typed into the editor:
`n8n import:credentials` reads a JSON file shaped like
`credentials.example.json` (MEASURED on 2.47.7: it imported both before any
owner account existed). The ids in that file, `intake-db` and `intake-smtp`,
are the ids the workflow's nodes point at, so nothing has to be re-linked by
hand, now or after a re-import. A credential created in the editor gets a
random id; every `import:workflow` would then point the nodes back at ids that
do not exist. Keep the filled-in file next to the env file
(`/srv/n8n-intake.credentials.json`, mode 600) or delete it after the import
and recreate it when a secret changes.

`CREDENTIALS_OVERWRITE_DATA` was not used: n8n documents it for OAuth client
secrets, says the environment-variable form "isn't recommended", and does not
say it covers the `smtp` or `postgres` types
(https://docs.n8n.io/administer/manage-credentials/credential-overwrites/,
read 2026-12-02). It was not tested.

## Owner steps (one time)

Everything marked **OWNER** needs your accounts, DNS or secrets. Steps 1 to 8
were done on 2026-12-02; see "Server results" for what is still open.

1. **OWNER: pick the mail account.** Any SMTP account that can send as
   `INTAKE_FROM_EMAIL`. Set up SPF and DKIM for that sender domain, or the
   customer note will land in spam. In use: Resend (`smtp.resend.com`, user
   `resend`, a sending-only API key as the password), with its DKIM and `send`
   subdomain records in Cloudflare; the root MX and SPF records stay Google's.
   **Use port 2465, not 465:** the server cannot open outbound connections on
   port 465 (MEASURED: timed out, while 2465 and 587 connected). 2465 is
   Resend's second implicit-TLS port, so `secure` stays `true`.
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

   Keep `$INTAKE_DB_PW`; it goes into the credentials file in step 8.
6. **Container.** Merge `compose.n8n.yml` into the server's compose file, which
   is `docker-compose.yml` in abustamam/hetzner-deploy (`/srv` is a checkout of
   it). The env file from step 4 must exist first. After the merge, on the box:
   `git pull --ff-only`, then `docker compose up -d --no-deps n8n-intake`.
7. **Caddy.** Merge `Caddyfile.n8n` into the existing `bustamam.tech` block,
   above the catch-all, in the same repo. After the pull,
   `docker compose up -d --force-recreate --no-deps caddy`: the Caddyfile is
   bind-mounted by inode, so a reload after a pull re-reads the old file (that
   repo's `docs/operations.md`).
   To keep the form route closed until per-IP rate limiting exists (see "Rate
   limiting"), leave out the `@intake_post` matcher and its `handle`. The
   closing `handle /api/intake*` then answers `/api/intake` with 404 while the
   approval link still works (MEASURED in the dry run). Test posts go to
   `http://127.0.0.1:5678/webhook/intake` on the server.
8. **Credentials and workflow.** Copy `credentials.example.json` to
   `/srv/n8n-intake.credentials.json`, `chmod 600` it, fill in the SMTP account
   and `$INTAKE_DB_PW`, then load both (see "Import the workflow").
9. **Editor account.** Tunnel in and create the owner account, so nobody else
   who reaches the port can claim it:

   ```bash
   ssh -L 5678:127.0.0.1:5678 <your-server>   # then open http://127.0.0.1:5678
   ```

   The first visit asks you to create the owner account. Use a strong password
   and 2FA if offered. The setup page loads over this plain-HTTP tunnel address
   (MEASURED), and with `N8N_PROTOCOL=https` the owner created the account and
   reached the editor through it (MEASURED on the server, 2026-12-02).
   After sign-in the editor offers "Connect a model" for its built-in
   Assistant. Cancel it: the workflow does not use the Assistant.
10. Run the checks in "Before turning it on" against the server.

## Import the workflow

On the server, from the repo checkout:

```bash
docker cp /srv/n8n-intake.credentials.json n8n-intake:/tmp/credentials.json
docker exec n8n-intake n8n import:credentials --input=/tmp/credentials.json
docker exec -u root n8n-intake rm /tmp/credentials.json

docker cp services/n8n-intake/workflows/intake.json n8n-intake:/tmp/intake.json
docker exec n8n-intake n8n import:workflow --input=/tmp/intake.json
docker exec n8n-intake n8n publish:workflow --id=intakeWorkflow01
docker restart n8n-intake
```

All four n8n commands are MEASURED on 2.47.7. What to know:

- The export has a fixed id (`intakeWorkflow01`), so importing again updates
  the same workflow. Without an id, each import adds a copy.
- **Every import unpublishes the workflow** ("Deactivating workflow"). Run
  `publish:workflow` after each one.
- The restart is what was tested. The CLI says a running n8n "applies this
  change shortly"; that path was not timed.
- Check it took:

  ```bash
  docker exec postgres psql -U postgres -d n8n -Atc 'select "webhookPath", method from webhook_entity order by 1, 2;'
  # intake|POST   intake-approve|GET   intake-approve|POST
  ```

To change the workflow: edit `src/approvalLink.js` or `src/nodes/*.js`, run
`bun services/n8n-intake/scripts/build-workflow.mjs`, commit the regenerated
`intake.json`, and import and publish again. If you change it in the editor
instead, export it and run `bun test services/n8n-intake`, which checks for
secrets and for drift from the source.

## Dry run results

MEASURED on 2026-12-02, locally, on `n8nio/n8n:2.47.7` behind `caddy:2.11.4`
with the routes from `Caddyfile.n8n`. The mail server was a local catcher and
the model key was not real, so two things are still unmeasured: delivery
through a real SMTP account, and a real model call. The model request's shape
and the parsing of a reply were checked against a local stub that answered in
the Messages API format.

| Check | Result |
|---|---|
| Container health | `healthy` in about 20 s; the image has `wget`; `/healthz/readiness` answers 503 until the database is connected, then 200 |
| Webhooks | `intake` POST and `intake-approve` GET and POST all registered from one workflow |
| Honeypot post | 200 `{"ok":true}`, nothing stored, no mail |
| Invalid post | 400 with the field names |
| Valid post | 200 in 85 ms; row `awaiting_approval`; one owner mail, one customer note |
| Model down (401) | Owner mail still sent, with the fallback summary and generic draft |
| Model reply (stub) | Summary, priority and draft stored; owner subject `[urgent] ...` |
| Hourly cap | With the counter at 30, the next post got 429, was counted (31) and not stored |
| Link opened twice (GET) | 200 both times, no mail |
| Button in a real browser | Sent once, page "Sent". n8n adds `Content-Security-Policy: sandbox ...` to the page; the list includes `allow-forms`, so the form posts |
| Second post, same link | 409, no mail |
| Five posts at once | One 200 and four 409; one mail |
| One character of `sig` changed, GET and POST | 400, no mail |
| `exp` in the past | 400, no mail |
| Mail server down during approval | 502 after 71 s; row back to `awaiting_approval`; the same link then sent once |
| Reminder | With the cron set to every minute: one digest for two requests older than 4 hours, a newer one left out, `reminded_at` set, no second digest on the next tick |
| Paths other than the two routes | Did not reach n8n |
| Memory | 506 MiB just after first boot, about 380 MiB idle later, against the 768 MiB limit |

Also seen:

- n8n prints "Postgres 16 is outside the supported range and receives
  compatibility support only". Everything above ran on `postgres:16`, which is
  what the server runs. Read the release notes for this before an n8n upgrade.
- `WEBHOOK_URL` and `N8N_RUNNERS_ENABLED` are deprecated in 2.47.7. The env
  example now uses `N8N_WEBHOOK_URL` and the compose file drops the second.
- Successful executions are marked deleted as soon as they finish, but their
  rows stay in the `n8n` database until n8n's pruning removes them (ASSUMED:
  about an hour, n8n's default buffer). They hold the customer's text until
  then.

## Server results

MEASURED on 2026-12-02 on the server, with the real mail account (Resend) and a
real model key (`claude-haiku-5-5`).

| Check | Result |
|---|---|
| Container | `healthy` about 24 s after first start (database migrations included), 21 s after a restart; 517 MiB just after first boot, 463 MiB after the restart, against the 768 MiB limit |
| Other containers | All 25 stayed up through the n8n start |
| Import and publish | 2 credentials and 1 workflow imported before any owner account existed; after publish and restart, the three webhooks were registered |
| SMTP login | `235 Authentication successful` on port 2465; a wrong key got 535. Port 465 timed out |
| Model call | One direct call from the server returned 200 |
| Honeypot and invalid posts | 200 and 400; no rows stored |
| Valid post | Row `awaiting_approval` within about 4 s, with the model's summary, priority and draft (not the fallback) |
| Caddy recreate | 4 of 60 half-second probes of the site failed, spread over about 8 s; no error lines in Caddy's log |
| Routes from outside | `/api/intake/approve` reaches n8n (400 without parameters); `/api/intake`, `/api/intake/other`, `PUT /api/intake/approve` and `/webhook/intake` return 404 |
| Forged signature, GET and POST, from outside | 400 |
| Button pressed by the owner from the real mail | Page "Sent"; row `sent`, 1.4 s between claim and send |
| Second POST with a valid signature | 409; `sent_at` unchanged |
| Expired link | 400 |
| Key variable renamed to `INTAKE_ANTHROPIC_API_KEY` | Before: the editor's "Connect a model" dialog showed provider and key as set by the environment. After the rename, re-import and restart: the container has no `ANTHROPIC_API_KEY`, and a new post still got the model's summary and draft (not the fallback) |

MEASURED on 2026-12-03 on the server, after the sender name, HTML mails and
logo (#200) were deployed:

| Check | Result |
|---|---|
| Morning run | The two requests left unapproved on 2026-12-02 got `reminded_at` 2026-12-03 08:00:01 Pacific |
| Outside mailbox | A customer note to a Gmail mailbox outside the domain landed in the inbox, not spam (the owner's report; the plain-text note, before #200) |
| Logo | `https://bustamam.tech/bustamam-technology-wordmark.png` returns 200 and is byte-identical to the file in `public/` |
| Import and publish | 62 nodes; after publish and restart the container was `healthy` in about 21 s with 4 webhooks registered, and the other containers stayed up |
| Valid post | Row `awaiting_approval` within about 4 s; owner notice and customer note sent with the HTML part |
| Approval through "Build reply mail" | A request from 2026-12-02 approved with a signed form POST: 200, page "Sent", row `sent` |
| How the mails look | The owner checked all three HTML mails (owner notice, customer note, approved reply) in the owner mailbox, which is Google Workspace: sender shown as "Bustamam Technology", logo shown, layout right |

Not measured: Outlook, Apple Mail and dark mode; the HTML mails in a mailbox
outside the domain (all three went to the owner's own domain).

MEASURED on 2026-12-03, the inquiry and demo routes (#195), from the server
and from outside:

| Check | Result |
|---|---|
| Column migration | `business` and `source` are present on `intake_requests`, both nullable |
| Webhooks | `POST intake`, `GET` and `POST intake-approve`, `POST intake-bounce` registered; n8n `healthy` |
| `ai-quiz-intake` | `healthy`; `N8N_INTAKE_URL` is `http://n8n-intake:5678/webhook/intake` |
| Network | `fetch` of `http://n8n-intake:5678/healthz` from inside `ai-quiz-intake`: 200 |
| Inquiry route from outside | Empty fields: 400 with the field's error. Not JSON: 415. Honeypot filled: 200 `{"ok":true}` |
| Demo route from outside, on `ai-demo.bustamam.tech` | Empty fields: 400. Honeypot filled: 200 `{"ok":true}`. The old `/api/demo-intake`: 404 |
| Nothing stored by those posts | 3 rows before, 3 after |
| Routes that stay closed | `POST /api/intake` and `POST /webhook/intake`: 404. `/api/intake/approve` without parameters: 400 |
| A real inquiry through the form | One stored request has `source` `site`, with business, priority, summary and draft, and it was approved and sent (created 2026-12-02 16:38 Pacific) |

Not measured: the owner mail's subject for that inquiry (it should start with
`[site]`; needs the owner's inbox), and a demo post end to end (no stored
request has the source `ai-demo`).

### Before turning it on

Run on the server, where the mail account and the model key are real:

- [x] A POST to the webhook with the owner's own address as the customer gets
      one owner mail and one customer note, and the owner mail's link works.
      From the server, while `/api/intake` is not routed publicly:
      `curl -H 'content-type: application/json' -d '{"name":"...","email":"...","message":"...","website":""}' http://127.0.0.1:5678/webhook/intake`
- [x] The owner mail's summary is the model's, not the fallback (the mail says
      so when the model did not answer).
- [x] The customer note is not in spam. (2026-12-03: a note to an outside
      Gmail mailbox landed in the inbox, as the owner reported. That was the
      plain-text note; the HTML note has only gone to the owner's own domain.)
- [x] The confirm page's button sends once; pressing it again sends nothing.
- [x] A link with one character changed returns the error page and sends
      nothing.
- [x] The reminder fires at 08:00 Pacific: leave one test request unapproved
      overnight. (2026-12-03: two requests left on 2026-12-02 got
      `reminded_at` 08:00:01 Pacific.)

### Owner steps for #194 on bustamam.tech

The live server predates the template. To bring it up to date, in this order:

1. Run migration 002 (safe to repeat):
   `docker exec -i postgres psql -U postgres -d n8n_intake -v ON_ERROR_STOP=1 < services/n8n-intake/migrations/002-note-limit-and-retention.sql`
   Do this before the re-import: the new workflow's morning run calls
   `intake_purge()` and its note claim uses `intake_note_sent`.
2. Add to `/srv/n8n-intake.env`: `INTAKE_RETENTION_DAYS=90`,
   `INTAKE_CUSTOMER_NOTE=on`, `INTAKE_BOUNCE_TOKEN=$(openssl rand -hex 24)`,
   and `INTAKE_HEARTBEAT_URL` once the monitor check exists. (Done
   2026-12-03: all four are set, the heartbeat pointing at `services/intake-heartbeat`.)
3. Caddy (abustamam/hetzner-deploy): the `bustamam.tech` block gets the
   bounce route, and the approval route's body limit goes from 4 KB to 32 KB,
   as in `Caddyfile.n8n`.
4. Re-import and publish the workflow, then recreate `n8n-intake` so it reads
   the new env lines.
5. Resend: add the bounce webhook (see "Monitoring").

## A new business

One copy per business, on a server and accounts that business owns: its own
model key and spend limit, its own sending domain with SPF and DKIM, its own
database and backups. Nothing is shared with bustamam.tech.

1. **Config file.** Copy `businesses/example.json` to
   `businesses/<slug>.json` and fill it in. `scripts/business-config.mjs` checks
   it and fails on unknown keys, so a typo is an error, not a silent default.

   | Key | Meaning | Default |
   |---|---|---|
   | `slug` | kebab-case name for files and the compose project | required |
   | `businessName` | used in the prompt, the customer note and subjects, and shown as the sender name of every mail | required |
   | `ownerEmail`, `fromEmail` | who is notified; who mail comes from | required |
   | `publicBaseUrl` | `https://` host the approval links and form use, no path | required |
   | `timeZone` | IANA zone for the workflow and the reminder | required |
   | `reminderHour` | hour of the morning run (reminder, purge, heartbeat) | 8 |
   | `maxPerHour` | global hourly cap on accepted requests | 30 |
   | `retentionDays` | requests older than this are deleted (at least 7) | 90 |
   | `customerNote` | send the "we got it" note | true |
   | `model` | model id | `claude-haiku-5-5` |
   | `brandColor` | `#rrggbb` accent of the HTML mails: top rule, business name, button | `#1f2937` |
   | `logoUrl` | `https` address of a PNG, JPEG or GIF shown at the top of the HTML mails in place of the name (not SVG: Gmail does not show it) | none |
   | `prompt.about` | one line on what the business does | none |
   | `prompt.urgent` | up to 10 lines: what counts as urgent | none |
   | `prompt.firstInLine` | who goes first | none |
   | `prompt.replySuggests` | the next step the draft reply suggests | none |

   The prompt pack is baked into the workflow at build time as data; the
   fixed safety rules (untrusted input, no promises of prices or times, no
   links) always stay. Addresses and switches go into the env file instead, so
   no address is in the workflow export. An empty pack gives exactly the
   prompt bustamam.tech had before #194 (tested).
2. **Accounts the business creates**: a model API key with a spend limit; an
   SMTP account that can send as `fromEmail` (implicit TLS; on Hetzner use a
   port other than 465, see owner step 1); DNS for the intake host; an uptime
   monitor check (see "Monitoring").
3. **Run the setup script** on the server, from a checkout of this repo:

   ```bash
   export INTAKE_ANTHROPIC_API_KEY=... SMTP_HOST=... SMTP_PORT=2465 SMTP_USER=... SMTP_PASSWORD=...
   export GATEWAY_ALLOWED_ORIGINS=https://www.acme.example,https://acme.example
   export INTAKE_HEARTBEAT_URL=https://hc-ping.com/<uuid>   # optional
   services/n8n-intake/scripts/setup.sh --business services/n8n-intake/businesses/<slug>.json --dir /srv/intake-<slug>
   ```

   It builds the workflow; writes `stack.env`, `n8n-intake.env` and
   `credentials.json` in `--dir` (mode 600, secrets generated once and never
   overwritten); starts Postgres; creates the roles and databases from
   `schema.sql` once and runs every migration; starts n8n, imports the
   credentials and workflow, publishes and restarts; starts the gateway and
   Caddy; and checks that the four webhooks are registered, that a honeypot
   post through the gateway stores nothing, and that the workflow role can
   call `intake_purge()`. Running it again re-applies the config (for example
   after changing the prompt pack) and keeps every secret.
   Back up `--dir`: `N8N_ENCRYPTION_KEY` in it is what decrypts the stored
   credentials.
4. **By hand**, as the script's last lines list: DNS for the intake host;
   the mail provider's bounce webhook; the monitor; the editor owner account
   (owner step 9); the checks in "Before turning it on".
5. **The business's site form** posts JSON to `https://<intake host>/intake`
   with the fields and honeypot in the gateway's README, and shows a notice
   like the one under "Data rules".

The public paths on a business's intake host are exactly three (see
`stack/Caddyfile`): `/intake` (the gateway), `/api/intake/approve` and
`/api/intake/bounce`. Everything else, the n8n editor included, is 404.

MEASURED on 2026-12-03, locally on Docker with `n8nio/n8n:2.47.7`,
`postgres:16`, `caddy:2.11.4` (`local_certs`), a mail catcher and a heartbeat
stub, through Caddy over HTTPS:

| Check | Result |
|---|---|
| `setup.sh` on an empty directory | exit 0; four webhooks registered; honeypot 200 and 0 rows; purge callable |
| Valid post from an allowed origin / another origin / invalid | 200 / 403 / 400 |
| Fake model key (401 from the API) | owner mail `[model key problem] ...`, customer note, alert to the monitor's `/fail` |
| Second request from the same address, any case | owner mail, no second note |
| Approval page | draft in an escaped `<textarea>` |
| Edited draft, 2001 characters | 400 "longer than 2000 characters", row still `awaiting_approval` |
| Edited draft with Unicode and `<tags>` | page "Sent"; stored text and mail body equal the edit; second POST 409 |
| Bounce report, right token / wrong token / `email.delivered` | 200 with owner mail and alert / 401 / 200, nothing |
| Bounce of a mail to the owner | alert, no owner mail |
| `GET` on the bounce route, `/rest/settings`, `/webhook/intake` | 404 |
| Morning run (cron set to every minute) | one digest for the request older than 4 hours, `reminded_at` set; the 100-day-old request and an old note claim purged; heartbeat `GET`; the next tick sent no mail and still pinged |
| Mail server stopped | post 200, owner mail failed, alert "owner notification could not be sent" within 20 s |
| `intake_purge(3)` / `delete` as the workflow role | refused / permission denied |
| `setup.sh` again with `customerNote: false` | exit 0, schema skipped, migration re-run, encryption key unchanged, daily cron restored; next post sent the owner mail and no note |
| Gateway limit through Caddy | the 6th post in the hour from one address got 429 |
| Memory | n8n 399 MiB of 768 MiB, gateway 13 MiB |

Not measured: a real SMTP account and DNS for a second business, a real
monitor service, and a real provider's bounce event (the payload shape is
Resend's documented `email.bounced`; ASSUMED until one arrives).

## Data rules

- **Retention.** Requests are deleted `retentionDays` after they arrive
  (default 90), whatever their status. The workflow role has no delete
  grant; the morning run calls `intake_purge(days)` (migration 002), a
  `security definer` function that refuses fewer than 7 days, so a wrong unit
  cannot wipe requests the owner has not seen. It also deletes note claims
  and hourly counters older than two days. n8n's own execution data is pruned
  after 7 days (`EXECUTIONS_DATA_MAX_AGE=168`). Backups keep data as long as
  the backups are kept: rotate them on the same 90 days.
- **What goes where.** The request is stored in the business's database. Its
  text (name, business, message, vertical) is sent to Anthropic to draft the
  summary and reply. Mail goes through the business's mail provider. The note
  limit stores `md5(lower(address))` and the day, not the address.
- **Notice.** Every form that posts to the workflow says so, next to the form.
  The site's forms use: "What you type is stored on our server and deleted
  after 90 days. To write the summary and draft reply, its text is sent to
  Anthropic's Claude model." (`/automation/` and the ai-demo; tested).

## Monitoring

Set `INTAKE_HEARTBEAT_URL` to a check on an uptime monitor that takes a ping
URL and a `/fail` suffix. bustamam.tech uses `services/intake-heartbeat`, a
Cloudflare Worker that alerts on Telegram (deployed and measured 2026-12-03;
see its README). healthchecks.io takes the same URL shape (MEASURED from its
docs for the URL shape only); there, schedule the check as a cron of
`0 <reminderHour> * * *` in the business's time zone with an hour's grace.

| Event | What happens |
|---|---|
| The morning run finishes (reminder, purge) | `GET` the heartbeat URL, last step |
| The morning run fails anywhere, or n8n is down at that hour | no ping: the monitor alerts after the grace period |
| A mail fails to send (owner mail, customer note, reminder, bounce alert) | `POST <url>/fail` naming which mail, no customer data |
| The model key is rejected (401, 403) or out of credit | owner mail tagged `[model key problem]` and a `/fail` alert, on each request |
| The mail provider reports a bounce or spam complaint | owner mail "Mail bounce: <address>" (not if the bounced mail was to the owner or was itself a bounce alert) and a `/fail` alert |

**Bounce webhook.** In the mail provider, add a webhook for bounce and
complaint events to `https://<host>/api/intake/bounce?token=<INTAKE_BOUNCE_TOKEN>`.
On Resend: Webhooks, events `email.bounced` and `email.complained`. The token
is compared in constant time and must be at least 32 characters; any other
event with a good token gets 200 and is ignored. The provider's own signature
header is not checked: n8n hands the Code node the parsed body, not the raw
bytes a signature covers. A leaked token lets someone send fake bounce
alerts, nothing more; rotate it in the env file and the provider.

What this cannot see: a dead key while no requests arrive (the next request
reports it); a bounce from a provider that does not post webhooks; mail that
was accepted and then filtered as spam. The editor's own health is covered by
the health check below, not by the heartbeat.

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
n8n is up. `/healthz/readiness` also reports the database connection (MEASURED
on 2.47.7: 503 while n8n was still connecting, 200 after).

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
`healthy` status. The compose healthcheck uses `wget`, which the image
includes (MEASURED).

This only tells you n8n is up. It does not tell you the 08:00 reminder ran or
that mail is being delivered. See "What is not done".

## Rate limiting

Stock Caddy has no rate limiter, and n8n has no per-IP limit. Inside the
workflow there is only the global hourly cap above, which stops a flood from
running up the model bill but also lets one abuser lock real customers out. A
per-IP limit has to come from outside n8n.

| Option | Per-IP limit | Cost and trade-offs |
|---|---|---|
| **A. Front the webhook with `ai-quiz-intake`** (issue #183) | Yes: its 10 per hour per `X-Real-IP`, plus honeypot, JSON-only and body limit, already tested | **Built and live** (2026-12-03). The site's form posts to `POST /api/ai-quiz/inquiry`; the service validates and forwards to `N8N_INTAKE_URL` over the docker network. The form path needs no public route to n8n at all (only the approval link does). Costs a dependency from this workflow on that service's uptime. The honeypot and validation exist twice (kept in n8n too, so the webhook is safe if reached another way). |
| **B. Caddy build with a rate-limit module** (e.g. `caddy-ratelimit`) | Yes, at the edge, per `client_ip` | Replaces the stock Caddy image on the server with a custom build that must be kept up to date, and every other site on that Caddy is on the new binary. Not chosen. |
| **C. Cloudflare rate limiting rule** on `/api/ai-quiz/inquiry` | Yes, per IP, at Cloudflare | Optional stopgap or second layer. No server change. Counted by Cloudflare, so it works even if Caddy or the service is down; depends on the plan's rule limits (the free plan has a small allowance and coarse periods) and ties the protection to one vendor's dashboard rather than to the repo. |
| **D. Global cap only** | No | Already in the workflow. Not enough alone for a public form that mails strangers; it stays as the backstop behind A. |

The chosen design is A, with C optional. `/api/intake` stays unrouted in Caddy.

### The inquiry route (option A)

The contract the `/automation/` form codes against (unit-tested in
`services/ai-quiz-intake/test/inquiry.test.ts`, with the forwarder injected, no
network):

- `POST /api/ai-quiz/inquiry`, JSON `{ name, business, email, message, website }`.
  `name` 1 to 120, `business` optional up to 120, `email` plausible and up to
  160, `message` 1 to 2000, `website` the honeypot.
- The service's usual guards run first and in order: JSON-only (415), the
  shared per-IP limiter on `X-Real-IP` (429), the 16 KB body limit (413), JSON
  parse (400).
- Honeypot filled: `200 {"ok":true}`, nothing forwarded. Invalid fields:
  `400 {"ok":false,"error":"..."}`, nothing forwarded.
- Valid: POST to `N8N_INTAKE_URL` with `source: "site"` (set by the service,
  never taken from the client) and a 10 second timeout. Upstream 2xx: `200`.
  Upstream 4xx, 5xx, timeout or network error: `502 {"ok":false,"error":"could not send"}`,
  logged without the visitor's message or email. `N8N_INTAKE_URL` unset:
  `503 {"ok":false,"error":"not available"}`. The route never reports success
  when nothing was forwarded, except for the honeypot.

### The demo route (for the ai-demo)

The ai-demo page (`src/pages/ai-demo/`, served at `ai-demo.bustamam.tech`)
posts from the browser to its own host: `POST /api/ai-quiz/demo`, JSON
`{ name, email, message, vertical?, website }` (no `business`; `vertical` an
optional kebab-case token up to 60). Caddy sends that one path on the ai-demo
host to this service and everything else to nginx (abustamam/portfolio-blog#194).
Until then a Cloudflare Worker in abustamam/bustamam-tech-agency forwarded it
server to server behind a shared secret (`DEMO_FORWARD_SECRET`); the route no
longer reads that secret or the Worker's `x-demo-client-ip` header.

- The limiter key is `X-Real-IP`, which Caddy sets from `Cf-Connecting-Ip`, the
  same as the site forms, but on a limiter of its own (same 10 per hour), so
  demo traffic cannot lock out site inquiries.
- JSON only (`415` otherwise), checked before the limiter, like the other forms.
- Forwarded with `source: "ai-demo"` (set by the route) and the vertical; the
  200, 502, 503 and honeypot behaviour match the inquiry route.
- **n8n's customer note goes to whatever address a demo visitor types.** The
  limit and the global hourly cap are what keep that from being a mail relay
  for strangers; it is the same exposure as the site form.

### Owner steps for the inquiry and demo routes

In this order. All five are done on bustamam.tech (see "Server results"); they
stay here for a server that predates the two columns. After step 1 the old
workflow still works (the columns are nullable); steps 2 to 4 can then go in
any order, but the form works only when all are done.

1. **Migrate the existing database** (adds two nullable columns; safe to repeat):

   ```bash
   docker exec postgres psql -U postgres -d n8n_intake -v ON_ERROR_STOP=1 -c \
     "alter table intake_requests add column if not exists business text check (char_length(business) <= 120), add column if not exists source text check (char_length(source) <= 40);"
   ```

   Do this **before** re-importing the workflow: the new workflow's insert names
   both columns and fails without them. (`services/n8n-intake/schema.sql` holds
   the same two statements for a fresh install.)
2. **Point `ai-quiz-intake` at n8n.** In the compose service for
   `ai-quiz-intake` (see `docs/ai-quiz-setup.md`, step 2) add
   `N8N_INTAKE_URL: http://n8n-intake:5678/webhook/intake`. (The demo route
   needed `DEMO_FORWARD_SECRET` too until #194; it no longer does.) Both containers are on the server's default network
   (`srv-network`), so the name `n8n-intake` resolves (MEASURED 2026-12-03: a
   `fetch` of `http://n8n-intake:5678/healthz` from inside `ai-quiz-intake`
   returned 200; if it fails on another server, put both services on one
   network).
3. **Re-import and publish the workflow** (see "Import the workflow"): the
   regenerated `intake.json` stores `business` and `source` and tags the owner
   mail's subject.
4. **Recreate both containers** so they pick up the changes:
   `docker compose up -d --force-recreate --no-deps ai-quiz-intake n8n-intake`
   (after pulling the image for the new `ai-quiz-intake` code).
5. Check from the server, with the real addresses (this sends one owner mail
   and one customer note): a valid `POST /api/ai-quiz/inquiry` returns
   `{"ok":true}` and the owner mail's subject starts with `[site]`.

Do not add a public Caddy route for `/api/intake`. The `/api/ai-quiz*` route
already covers the new paths.

The unit tests (MEASURED) cover the route's behavior with the forwarder
injected, and the n8n node tests cover the new fields; neither calls n8n. What
ran against the server is under "Server results".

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
3. Start the container. The workflows and credentials come back from the `n8n`
   database, but owner step 5 generated new database passwords and the restored
   `Intake DB` credential still holds the old one: put the new `$INTAKE_DB_PW`
   in the credentials file and run `import:credentials` again (same ids, so it
   replaces them; MEASURED: a second import left two credentials). If you lost the
   dump, do owner step 8 in full; pending requests in `n8n_intake` still work.
4. Run the health check, then the checks under "Before turning it on".

If `N8N_ENCRYPTION_KEY` is lost, the `n8n` database restores but its
credentials do not decrypt: recreate them in the editor.

## Operations

- Requests stuck in `sending` (a crash between claim and send):
  `docker exec -i postgres psql -U postgres -d n8n_intake -c "select id, name, created_at from intake_requests where status = 'sending';"`
  Check the owner's sent mail. If it did not go, set the row back to
  `awaiting_approval`; if it did, set it to `sent`.
- Customer text and drafts are deleted by the morning run after
  `INTAKE_RETENTION_DAYS` (see "Data rules"). n8n's own execution history is
  pruned after 7 days (`EXECUTIONS_DATA_MAX_AGE=168`); successful runs are
  marked deleted at once and removed by the next pruning pass.
- An approval pressed while the mail server is unreachable takes about 70
  seconds to answer. The page then says the reply was not sent, and the link
  works again.
- n8n upgrades: change the pinned tag in `compose.n8n.yml`, read n8n's release
  notes first, back up, then re-run the checklist above.

## What is not done

- `/automation/` is live with the form but unlisted (`noindex`) and makes no
  offer yet (#184).
- A rejected model key is reported on the next request, not before (see
  "Monitoring"). Rotate a key with an expiry date before it expires (replace
  `INTAKE_ANTHROPIC_API_KEY` in `/srv/n8n-intake.env`, then
  `docker compose up -d --force-recreate --no-deps n8n-intake`).
- A demo post has not been followed end to end on the server: the route
  answers (see "Server results"), but no stored request carries the source
  `ai-demo` yet, and no owner mail tagged `[ai-demo]` has been checked.
- The owner mail's `[site]` subject tag has not been checked in the inbox.
- No SMS for emergencies.
- A form on another origin goes through `services/intake-gateway`, which
  answers the CORS preflight; n8n's webhook stays same-origin only.
- The server's compose file names its default network `srv-network` and does
  not declare it external (read 2026-12-02). When merging `compose.n8n.yml`
  into it, drop the snippet's `networks:` blocks; the `wud.watch=false` label
  and the `postgres` service name match.
