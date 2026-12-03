# intake-heartbeat

The uptime monitor for an n8n-intake copy (portfolio-blog#194): a Cloudflare
Worker that sends alerts to Telegram. It runs off the intake server, so it also
notices the server being down. It stands in for a hosted service such as
healthchecks.io and uses the same URL shape, so `INTAKE_HEARTBEAT_URL` can point
at either.

| Request | Effect |
|---|---|
| `GET` or `POST /ping/<token>` | The morning run finished. Stores the time. On a day already reported as missed, it also sends "reported in late". |
| `POST /ping/<token>/fail` with a plain-text reason | Sends `⚠️ <LABEL>: <reason>` straight away. The reason is cut to one line of at most 500 characters. Past `MAX_FAILS_PER_HOUR` in a clock hour, it sends one "holding the rest back" notice, then nothing more until the next hour. |
| Hourly cron (`5 * * * *`) | From `EXPECT_HOUR + GRACE_HOURS` local time onward, if today has no ping, it sends `🔴 no morning run reported` once per local day. It marks the day only after Telegram accepted the message, so a Telegram outage is retried the next hour. |
| Anything else, or a wrong token | 404, and nothing is stored or sent. |

Messages are sent as plain text (no `parse_mode`). The workflow's alert nodes
only name what failed, never customer data.

## Deploy (MEASURED 2026-12-03)

```bash
npx wrangler@4 kv namespace create intake-heartbeat-state   # once; its id is in wrangler.jsonc
npx wrangler@4 deploy -c services/intake-heartbeat/wrangler.jsonc
openssl rand -hex 24 | tr -d '\n' | npx wrangler@4 secret put PING_TOKEN -c services/intake-heartbeat/wrangler.jsonc
# TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID: the same bot and chat as /srv/.env on the server
```

Then on the intake server, add
`INTAKE_HEARTBEAT_URL=https://intake-heartbeat.bustamam.workers.dev/ping/<PING_TOKEN>`
to `/srv/n8n-intake.env` and run
`docker compose up -d --force-recreate --no-deps n8n-intake`.

For another business, deploy a copy under another name, with that business's
`LABEL`, `TIME_ZONE` and `EXPECT_HOUR` (its `reminderHour`), its own KV
namespace and its own token.

## What it cannot see

- A server that goes down after the morning run is only noticed the next morning.
- A dead model key while no requests arrive (the next request reports it).
- Mail that was accepted and then filtered as spam.
- Telegram being down when a `/fail` arrives: that alert is lost. Only the
  "missed" alert is retried.
- KV is eventually consistent, so the hourly failure cap is approximate.

## Tests

`bun test services/intake-heartbeat` covers 17 cases. I broke each of 10
guards in turn (the token length and comparison, GET on `/fail`, the hourly
cap, the grace hour, today's ping, the once-a-day check, marking only after a
send, the control-character strip, the late notice), and each break failed at
least one test.
