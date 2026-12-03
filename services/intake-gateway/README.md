# intake-gateway

A small public service that sits in front of one business's n8n intake webhook (`services/n8n-intake`) so that the business's own website, on another origin, can post its contact form straight into the workflow. A browser must not hold a secret, so the gateway does the abuse protection instead: origin allowlist, body limit, honeypot and a per-IP rate limit. Nothing is stored here. Deploy one gateway beside each business's n8n.

It is a generic copy of the `inquiry` and `demo` routes of `services/ai-quiz-intake`. Field validation stays in n8n: the gateway forwards `{ name, email, message, business, vertical, website }` plus a `source` it sets itself, and passes n8n's 200, 400 and 429 answers back unchanged.

## Endpoints

| Route | Answer |
| --- | --- |
| `POST /intake` | JSON body. 200, 400 (with n8n's field names) and 429 come from n8n or this service. 403 origin not allowed, 413 too large, 415 not JSON. Network errors, timeouts and n8n 5xx become 503 `{"ok":false}`. |
| `OPTIONS /intake` | CORS preflight, 204. |
| `GET /healthz` | 200 `ok`. |

Order of checks on a POST: origin (403), content type (415), size (413), JSON (400), honeypot, rate limit (429), forward. Everything before the rate limit is free: a refused request does not use up a submission. A non-empty `website` field answers `{"ok":true}` 200, is not forwarded and does not use the limit.

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `GATEWAY_UPSTREAM_URL` | required | The n8n webhook, e.g. `http://n8n-intake:5678/webhook/intake`. |
| `GATEWAY_ALLOWED_ORIGINS` | required | Comma-separated exact origins, e.g. `https://acme.example,https://www.acme.example`. A request with no `Origin` header (curl, a server) is allowed. |
| `GATEWAY_SOURCE` | `site` | Tag sent as `source`. Kebab-case. The browser cannot choose it. |
| `GATEWAY_IP_HEADER` | `x-real-ip` | The only header the client IP is read from. The reverse proxy must set it. Missing means bucket `unknown`. |
| `GATEWAY_RATE_LIMIT` | `5` | Submissions per IP per window. |
| `GATEWAY_RATE_WINDOW_MS` | `3600000` | Window length (fixed window, in memory). |
| `GATEWAY_MAX_BODY_BYTES` | `16384` | Largest accepted body. |
| `GATEWAY_UPSTREAM_TIMEOUT_MS` | `10000` | Timeout for the call to n8n. |
| `PORT` | `3000` | Listen port. |

The service refuses to start without `GATEWAY_UPSTREAM_URL` and `GATEWAY_ALLOWED_ORIGINS`. Logs are one JSON line per event and never carry message text or email addresses.

The limiter lives in memory, so run one container and expect a restart to reset it.

## Caddy

On the business's intake host, send only `/intake` (POST and OPTIONS) to the gateway and set the IP header from the real client address. Caddy overwrites any `X-Real-IP` the client sent. `services/n8n-intake/stack/Caddyfile` is the full site block for a business's intake host (this route plus the approval and bounce routes), and `services/n8n-intake/scripts/setup.sh` deploys it.

```caddyfile
intake.acme.example {
	@intake {
		path /intake
		method POST OPTIONS
	}
	handle @intake {
		request_body {
			max_size 32KB
		}
		reverse_proxy intake-gateway:3000 {
			header_up X-Real-IP {client_ip}
		}
	}
	respond 404
}
```

If Cloudflare is in front, use `header_up X-Real-IP {http.request.header.Cf-Connecting-Ip}` instead, and only when Caddy accepts traffic from Cloudflare's addresses alone. `{client_ip}` is the right value when Caddy faces the internet directly.

## Docker compose

Build context is the repo root.

```yaml
  intake-gateway:
    build:
      context: .
      dockerfile: services/intake-gateway/Dockerfile
    restart: unless-stopped
    environment:
      GATEWAY_UPSTREAM_URL: http://n8n-intake:5678/webhook/intake
      GATEWAY_ALLOWED_ORIGINS: https://acme.example,https://www.acme.example
      GATEWAY_SOURCE: acme-site
    depends_on:
      - n8n-intake
```

## Browser side

Show a notice next to the form. The workflow stores the request and sends its
text to Anthropic to draft the reply; the business's notice should say so and
say how long requests are kept (its `retentionDays`). See "Data rules" in
`docs/n8n-intake-setup.md`.

```js
fetch('https://intake.acme.example/intake', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name, email, message, website: '' }), // `website` is the hidden honeypot field
});
```

## Tests

```sh
bun test services/intake-gateway
```
