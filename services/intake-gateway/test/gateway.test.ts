import { describe, expect, test } from 'bun:test';
import { createHandler, type GatewayDeps } from '../src/app';

const ORIGIN = 'https://acme.example';
const good = { name: 'Ada', email: 'ada@example.com', message: 'Please sort my inbox', business: 'Acme', vertical: 'plumbing', website: '' };

function setup(opts: { upstream?: Response | 'throw' | 'timeout'; deps?: Partial<GatewayDeps> } = {}) {
  const sent: { url: string; body: any; headers: Headers }[] = [];
  const logs: string[] = [];
  const handle = createHandler({
    upstreamUrl: 'http://n8n/webhook/intake',
    allowedOrigins: [ORIGIN, 'https://www.acme.example'],
    log: (m, e) => void logs.push(JSON.stringify({ m, ...e })),
    fetch: (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)), headers: new Headers(init.headers) });
      const u = opts.upstream ?? new Response(JSON.stringify({ ok: true }), { status: 200 });
      if (u === 'throw') throw new Error('ECONNREFUSED secret@example.com');
      if (u === 'timeout') throw new DOMException('timed out', 'TimeoutError');
      return u.clone();
    }) as unknown as typeof fetch,
    ...opts.deps,
  });
  const post = (body: unknown, h: Record<string, string> = {}, o: { type?: string | null } = {}) => {
    const headers: Record<string, string> = { origin: ORIGIN, 'x-real-ip': '1.2.3.4', ...h };
    if (o.type !== null) headers['content-type'] = o.type ?? 'application/json';
    return handle(new Request('http://gw/intake', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }));
  };
  return { sent, logs, post, handle };
}

describe('POST /intake', () => {
  test('forwards the known fields with source "site" and returns n8n body', async () => {
    const { sent, post } = setup();
    const res = await post(good);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe('http://n8n/webhook/intake');
    expect(sent[0]!.headers.get('content-type')).toBe('application/json');
    expect(sent[0]!.body).toEqual({ ...good, source: 'site' });
  });

  test('source comes from GATEWAY_SOURCE and the browser cannot override it', async () => {
    const { sent, post } = setup({ deps: { source: 'acme-site' } });
    await post({ ...good, source: 'ai-demo', evil: 1 });
    expect(sent[0]!.body.source).toBe('acme-site');
    expect(sent[0]!.body.evil).toBeUndefined();
  });

  test('default source is "site" even when the client sends one', async () => {
    const { sent, post } = setup();
    await post({ ...good, source: 'ai-demo' });
    expect(sent[0]!.body.source).toBe('site');
  });

  test('honeypot answers 200, is not forwarded, and does not use the rate limit', async () => {
    const { sent, post } = setup({ deps: { limit: 1 } });
    for (let i = 0; i < 5; i++) {
      const res = await post({ ...good, website: 'http://spam.example' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
    expect(sent).toHaveLength(0);
    expect((await post(good)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  test('rate limit: 5 per IP by default, then 429, per IP', async () => {
    const { sent, post } = setup();
    for (let i = 0; i < 5; i++) expect((await post(good)).status).toBe(200);
    const res = await post(good);
    expect(res.status).toBe(429);
    expect(sent).toHaveLength(5);
    expect((await post(good, { 'x-real-ip': '9.9.9.9' })).status).toBe(200);
  });

  test('rate limit window resets', async () => {
    let t = 0;
    const { post } = setup({ deps: { limit: 1, windowMs: 1000, now: () => t } });
    expect((await post(good)).status).toBe(200);
    expect((await post(good)).status).toBe(429);
    t = 1000;
    expect((await post(good)).status).toBe(200);
  });

  test('IP comes only from the configured header', async () => {
    const { post } = setup({ deps: { limit: 1 } });
    expect((await post(good, { 'x-forwarded-for': '5.5.5.5' })).status).toBe(200);
    // Other client-sent headers do not give a fresh bucket.
    expect((await post(good, { 'x-forwarded-for': '6.6.6.6', 'cf-connecting-ip': '7.7.7.7' })).status).toBe(429);
  });

  test('a custom GATEWAY_IP_HEADER is honored and x-real-ip is then ignored', async () => {
    const { post } = setup({ deps: { limit: 1, ipHeader: 'cf-connecting-ip' } });
    expect((await post(good, { 'cf-connecting-ip': '1.1.1.1', 'x-real-ip': 'a' })).status).toBe(200);
    expect((await post(good, { 'cf-connecting-ip': '1.1.1.1', 'x-real-ip': 'b' })).status).toBe(429);
  });

  test('missing IP header shares the "unknown" bucket', async () => {
    const { handle } = setup({ deps: { limit: 1 } });
    // Other client-sent IP headers must not stand in for the configured one.
    const p = (xff: string) =>
      handle(
        new Request('http://gw/intake', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': xff, 'cf-connecting-ip': xff },
          body: JSON.stringify(good),
        }),
      );
    expect((await p('1.1.1.1')).status).toBe(200);
    expect((await p('2.2.2.2')).status).toBe(429);
  });

  test('415 for non-JSON, and it does not use up a submission', async () => {
    const { sent, post } = setup({ deps: { limit: 1 } });
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', null]) {
      expect((await post(JSON.stringify(good), {}, { type })).status).toBe(415);
    }
    expect((await post(good)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  test('413 over the body limit (declared and actual), not counted', async () => {
    const { sent, post } = setup({ deps: { limit: 1, maxBodyBytes: 200 } });
    const big = { ...good, message: 'x'.repeat(500) };
    expect((await post(big)).status).toBe(413);
    expect((await post(big, { 'content-length': '999' })).status).toBe(413);
    expect((await post(good)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  test('default body limit is 16 KB', async () => {
    const { post } = setup();
    expect((await post({ ...good, message: 'x'.repeat(17 * 1024) })).status).toBe(413);
  });

  test('400 for invalid JSON and non-objects, not counted', async () => {
    const { sent, post } = setup({ deps: { limit: 1 } });
    expect((await post('{nope')).status).toBe(400);
    expect((await post('[1]')).status).toBe(400);
    expect((await post('null')).status).toBe(400);
    expect((await post(good)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  test('passes n8n 400 and 429 status and body back', async () => {
    for (const status of [400, 429]) {
      const body = { ok: false, error: 'bad', fields: ['email'] };
      const { post } = setup({ upstream: new Response(JSON.stringify(body), { status }) });
      const res = await post(good);
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual(body);
    }
  });

  test('5xx, 404, network error and timeout map to 503 {ok:false}', async () => {
    for (const upstream of [new Response('x', { status: 500 }), new Response('x', { status: 404 }), 'throw', 'timeout'] as const) {
      const { post } = setup({ upstream });
      const res = await post(good);
      expect(res.status).toBe(503);
      expect(((await res.json()) as { ok: boolean }).ok).toBe(false);
    }
  });

  test('logs never carry the message or email', async () => {
    const { logs, post } = setup({ upstream: 'throw' });
    await post(good);
    const ok = setup();
    await ok.post(good);
    const all = [...logs, ...ok.logs].join('\n');
    expect(all).not.toContain('ada@example.com');
    expect(all).not.toContain('secret@example.com');
    expect(all).not.toContain('sort my inbox');
    expect(logs.length).toBeGreaterThan(0);
  });
});

describe('CORS', () => {
  test('preflight from an allowed origin answers 204 with the headers', async () => {
    const { handle } = setup();
    const res = await handle(new Request('http://gw/intake', { method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'POST' } }));
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(res.headers.get('access-control-allow-methods')).toBe('POST');
    expect(res.headers.get('access-control-allow-headers')).toBe('content-type');
    expect(Number(res.headers.get('access-control-max-age'))).toBeGreaterThan(0);
    expect(res.headers.get('vary')).toContain('Origin');
  });

  test('preflight echoes the matching origin, not a wildcard', async () => {
    const { handle } = setup();
    const res = await handle(new Request('http://gw/intake', { method: 'OPTIONS', headers: { origin: 'https://www.acme.example' } }));
    expect(res.headers.get('access-control-allow-origin')).toBe('https://www.acme.example');
  });

  test('preflight from a disallowed origin is 403 with no CORS headers', async () => {
    const { handle } = setup();
    const res = await handle(new Request('http://gw/intake', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }));
    expect(res.status).toBe(403);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('POST from a disallowed origin is 403 and not forwarded', async () => {
    const { sent, post } = setup();
    for (const origin of ['https://evil.example', 'https://acme.example.evil.com', 'http://acme.example', 'null']) {
      const res = await post(good, { origin });
      expect(res.status).toBe(403);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
    expect(sent).toHaveLength(0);
  });

  test('a refused origin does not use up a submission', async () => {
    const { post } = setup({ deps: { limit: 1 } });
    expect((await post(good, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post(good)).status).toBe(200);
  });

  test('POST from an allowed origin carries Allow-Origin and Vary', async () => {
    const { post } = setup();
    const res = await post(good);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(res.headers.get('vary')).toContain('Origin');
  });

  test('a request with no Origin header is allowed', async () => {
    const { sent, handle } = setup();
    const res = await handle(new Request('http://gw/intake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(good) }));
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(sent).toHaveLength(1);
  });
});

describe('other routes', () => {
  test('GET /healthz is 200 ok', async () => {
    const { handle } = setup();
    const res = await handle(new Request('http://gw/healthz'));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });

  test('GET /intake is 405, unknown paths 404', async () => {
    const { handle } = setup();
    expect((await handle(new Request('http://gw/intake'))).status).toBe(405);
    expect((await handle(new Request('http://gw/nope'))).status).toBe(404);
  });
});

describe('server startup', () => {
  const run = (env: Record<string, string>) =>
    Bun.spawnSync(['bun', 'src/server.ts'], { cwd: `${import.meta.dir}/..`, env: { PATH: process.env.PATH!, ...env }, stderr: 'pipe' });

  test('fails fast without GATEWAY_UPSTREAM_URL', () => {
    const r = run({ GATEWAY_ALLOWED_ORIGINS: ORIGIN });
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr.toString()).toContain('GATEWAY_UPSTREAM_URL');
  });

  test('fails fast without GATEWAY_ALLOWED_ORIGINS', () => {
    const r = run({ GATEWAY_UPSTREAM_URL: 'http://x/y' });
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr.toString()).toContain('GATEWAY_ALLOWED_ORIGINS');
  });
});
