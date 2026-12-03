import { describe, expect, test } from 'bun:test';
import { createHandler, DEMO_PATH, INQUIRY_PATH } from '../src/app';
import { createInquiryForwarder, parseInquiry, type InquiryPayload } from '../src/inquiry';

const good = { name: 'Ada Lovelace', business: 'Analytical Engines', email: 'ada@example.com', message: 'Please sort my inbox', website: '' };

function setup(opts: { forward?: 'ok' | 'throw' | 'none'; limit?: number } = {}) {
  const sent: InquiryPayload[] = [];
  const logs: string[] = [];
  const mode = opts.forward ?? 'ok';
  const handle = createHandler({
    insert: async () => {},
    ping: async () => {},
    limit: opts.limit ?? 10,
    log: (m, e) => void logs.push(JSON.stringify({ m, ...e })),
    forwardInquiry:
      mode === 'none'
        ? undefined
        : async (p) => {
            sent.push(p);
            if (mode === 'throw') throw new Error('n8n answered 500');
          },
  });
  const post = (body: unknown, init: { ip?: string; type?: string | null; method?: string } = {}) => {
    const headers: Record<string, string> = { 'x-real-ip': init.ip ?? '1.2.3.4' };
    if (init.type !== null) headers['content-type'] = init.type ?? 'application/json';
    return handle(
      new Request(`http://x${INQUIRY_PATH}`, {
        method: init.method ?? 'POST',
        headers,
        body: init.method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      }),
    );
  };
  return { sent, logs, post };
}

describe('POST /api/ai-quiz/inquiry', () => {
  test('a valid post is forwarded with source "site" and answers 200', async () => {
    const { sent, post } = setup();
    const res = await post(good);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sent).toEqual([{ ...good, website: '', source: 'site' }]);
  });

  test('business is optional', async () => {
    const { sent, post } = setup();
    const { business: _b, ...rest } = good;
    expect((await post(rest)).status).toBe(200);
    expect(sent[0].business).toBe('');
  });

  test('source is set by the service, not the client', async () => {
    const { sent, post } = setup();
    await post({ ...good, source: 'ai-demo' });
    expect(sent[0].source).toBe('site');
  });

  test('the honeypot answers 200 and forwards nothing', async () => {
    const { sent, post } = setup();
    const res = await post({ ...good, website: 'http://spam.example' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(0);
  });

  test('the honeypot answers 200 even when n8n is not configured', async () => {
    const { post } = setup({ forward: 'none' });
    expect((await post({ ...good, website: 'x' })).status).toBe(200);
  });

  test.each([
    ['an empty name', { name: '  ' }],
    ['a name over 120', { name: 'x'.repeat(121) }],
    ['a business over 120', { business: 'x'.repeat(121) }],
    ['a bad email', { email: 'not-an-email' }],
    ['an email over 160', { email: `${'a'.repeat(156)}@b.co` }],
    ['an empty message', { message: '   ' }],
    ['a message over 2000', { message: 'x'.repeat(2001) }],
    ['a non-string name', { name: 42 }],
  ])('%s is a 400 and forwards nothing', async (_label, patch) => {
    const { sent, post } = setup();
    const res = await post({ ...good, ...patch });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { ok: boolean; error: string };
    expect(body.ok).toBe(false);
    expect(typeof body.error).toBe('string');
    expect(sent).toHaveLength(0);
  });

  test('the limits are inclusive: 120, 160 and 2000 pass', async () => {
    const { post } = setup();
    const res = await post({ ...good, name: 'n'.repeat(120), business: 'b'.repeat(120), email: `${'a'.repeat(154)}@b.co`, message: 'm'.repeat(2000) });
    expect(res.status).toBe(200);
  });

  test('a body that is not an object is a 400', async () => {
    const { sent, post } = setup();
    expect((await post('[1,2]')).status).toBe(400);
    expect((await post('"hi"')).status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  test.each([
    ['a 4xx', 'n8n answered 404'],
    ['a 5xx', 'n8n answered 500'],
    ['a timeout', 'The operation timed out.'],
  ])('upstream %s is a 502 "could not send"', async (_label, message) => {
    const handle = createHandler({
      insert: async () => {},
      ping: async () => {},
      log: () => {},
      forwardInquiry: async () => {
        throw new Error(message);
      },
    });
    const res = await handle(
      new Request(`http://x${INQUIRY_PATH}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(good) }),
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, error: 'could not send' });
  });

  test('a failed forward is logged without the message or the email', async () => {
    const { logs, post } = setup({ forward: 'throw' });
    const res = await post({ ...good, message: 'SECRET-MESSAGE-TEXT' });
    expect(res.status).toBe(502);
    expect(logs.join('\n')).toContain('inquiry forward failed');
    expect(logs.join('\n')).not.toContain('SECRET-MESSAGE-TEXT');
    expect(logs.join('\n')).not.toContain('ada@example.com');
  });

  test('N8N_INTAKE_URL unset is a 503 "not available", never a success', async () => {
    const { post } = setup({ forward: 'none' });
    const res = await post(good);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: 'not available' });
  });

  test('invalid fields are still a 400 when n8n is not configured', async () => {
    const { post } = setup({ forward: 'none' });
    expect((await post({ ...good, email: 'x' })).status).toBe(400);
  });

  test('a non-JSON content type is a 415 and forwards nothing', async () => {
    const { sent, post } = setup();
    expect((await post(JSON.stringify(good), { type: 'text/plain' })).status).toBe(415);
    expect((await post(JSON.stringify(good), { type: null })).status).toBe(415);
    expect(sent).toHaveLength(0);
  });

  test('the shared per-IP limiter answers 429 after the limit', async () => {
    const { sent, post } = setup({ limit: 2 });
    expect((await post(good)).status).toBe(200);
    expect((await post(good)).status).toBe(200);
    expect((await post(good)).status).toBe(429);
    expect(sent).toHaveLength(2);
    // Another IP is not affected.
    expect((await post(good, { ip: '9.9.9.9' })).status).toBe(200);
  });

  test('the limiter is shared with the other forms and runs before the body limit', async () => {
    const { post } = setup({ limit: 1 });
    expect((await post(good)).status).toBe(200);
    expect((await post('x'.repeat(20 * 1024))).status).toBe(429);
  });

  test('a body over 16 KiB is a 413', async () => {
    const { sent, post } = setup();
    expect((await post({ ...good, message: 'x'.repeat(20 * 1024) })).status).toBe(413);
    expect(sent).toHaveLength(0);
  });

  test('invalid JSON is a 400', async () => {
    const { sent, post } = setup();
    const res = await post('{nope');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, error: 'invalid JSON' });
    expect(sent).toHaveLength(0);
  });

  test('GET is a 405', async () => {
    const { post } = setup();
    expect((await post(null, { method: 'GET' })).status).toBe(405);
  });
});

describe('parseInquiry', () => {
  test('cleans name, business and email to one line, and trims the message', () => {
    const p = parseInquiry({ name: ' Ada\n  Lovelace ', business: 'A\tB', email: ' ada@example.com ', message: '  hi\nthere  ' });
    expect(p.kind).toBe('ok');
    if (p.kind !== 'ok') return;
    expect(p.payload.name).toBe('Ada Lovelace');
    expect(p.payload.business).toBe('A B');
    expect(p.payload.email).toBe('ada@example.com');
    expect(p.payload.message).toBe('hi\nthere');
  });
});

describe('createInquiryForwarder', () => {
  const payload: InquiryPayload = { ...good, website: '', source: 'site' };

  test('POSTs the payload as JSON to the configured URL', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const forward = createInquiryForwarder({
      url: 'http://n8n-intake:5678/webhook/intake',
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response('{"ok":true}', { status: 200 });
      }) as unknown as typeof fetch,
    });
    await forward(payload);
    expect(calls[0].url).toBe('http://n8n-intake:5678/webhook/intake');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init.body))).toEqual(payload);
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  test.each([404, 429, 500, 503])('a %i answer throws', async (status) => {
    const forward = createInquiryForwarder({ url: 'http://x', fetch: (async () => new Response('no', { status })) as unknown as typeof fetch });
    await expect(forward(payload)).rejects.toThrow(String(status));
  });

  test('a network error throws', async () => {
    const forward = createInquiryForwarder({
      url: 'http://x',
      fetch: (async () => {
        throw new TypeError('fetch failed');
      }) as unknown as typeof fetch,
    });
    await expect(forward(payload)).rejects.toThrow();
  });

  test('a hung upstream is cut off by the timeout', async () => {
    const forward = createInquiryForwarder({
      url: 'http://x',
      timeoutMs: 20,
      fetch: ((_u: string, init: RequestInit) =>
        new Promise((_res, rej) => init.signal!.addEventListener('abort', () => rej(init.signal!.reason)))) as unknown as typeof fetch,
    });
    await expect(forward(payload)).rejects.toThrow();
  });
});

describe('POST /api/ai-quiz/demo', () => {
  const demo = { name: 'Sam', email: 'sam@example.com', message: 'Leaky tap', vertical: 'plumbing', website: '' };
  const SECRET = 'demo-secret-not-real';

  function setupDemo(opts: { secret?: string | undefined; forward?: 'ok' | 'throw' | 'none'; demoLimit?: number; limit?: number } = {}) {
    const sent: InquiryPayload[] = [];
    const logs: string[] = [];
    const mode = opts.forward ?? 'ok';
    const secret = 'secret' in opts ? opts.secret : SECRET;
    const handle = createHandler({
      insert: async () => {},
      ping: async () => {},
      limit: opts.limit ?? 10,
      demoLimit: opts.demoLimit ?? 10,
      demoSecret: secret,
      log: (m, e) => void logs.push(JSON.stringify({ m, ...e })),
      forwardInquiry:
        mode === 'none'
          ? undefined
          : async (p) => {
              sent.push(p);
              if (mode === 'throw') throw new Error('n8n answered 500');
            },
    });
    const post = (body: unknown, headers: Record<string, string> = {}, path = DEMO_PATH) =>
      handle(
        new Request(`http://x${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-demo-secret': SECRET, 'x-demo-client-ip': '5.5.5.5', 'x-real-ip': '10.0.0.1', ...headers },
          body: typeof body === 'string' ? body : JSON.stringify(body),
        }),
      );
    return { sent, logs, post };
  }

  test('a valid post is forwarded with source "ai-demo" and the vertical, and answers 200', async () => {
    const { sent, post } = setupDemo();
    const res = await post(demo);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sent).toEqual([{ name: 'Sam', email: 'sam@example.com', message: 'Leaky tap', vertical: 'plumbing', website: '', source: 'ai-demo' }]);
    expect('business' in sent[0]).toBe(false);
  });

  test('vertical is optional', async () => {
    const { sent, post } = setupDemo();
    const { vertical: _v, ...rest } = demo;
    expect((await post(rest)).status).toBe(200);
    expect(sent[0].vertical).toBe('');
  });

  test('source comes from the route, not the client', async () => {
    const { sent, post } = setupDemo();
    await post({ ...demo, source: 'site', business: 'Evil' });
    expect(sent[0].source).toBe('ai-demo');
    expect('business' in sent[0]).toBe(false);
  });

  test('secret unset is a 503 "not available", even with a header', async () => {
    const { sent, post } = setupDemo({ secret: undefined });
    const res = await post(demo);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: 'not available' });
    expect(sent).toHaveLength(0);
  });

  test.each([
    ['a missing header', { 'x-demo-secret': '' }],
    ['a wrong secret', { 'x-demo-secret': 'nope' }],
    ['a secret that is a prefix of the real one', { 'x-demo-secret': 'demo-secret' }],
  ])('%s is a 403 "forbidden" and forwards nothing', async (_l, headers) => {
    const { sent, post } = setupDemo();
    const res = await post(demo, headers);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ ok: false, error: 'forbidden' });
    expect(sent).toHaveLength(0);
  });

  test('no header at all is a 403', async () => {
    const { sent } = setupDemo();
    const handle = createHandler({ insert: async () => {}, ping: async () => {}, log: () => {}, demoSecret: SECRET, forwardInquiry: async (p) => void sent.push(p) });
    const res = await handle(new Request(`http://x${DEMO_PATH}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(demo) }));
    expect(res.status).toBe(403);
    expect(sent).toHaveLength(0);
  });

  test('refused requests do not use up anyone\'s limit', async () => {
    const { sent, post } = setupDemo({ demoLimit: 1 });
    for (let i = 0; i < 5; i++) expect((await post(demo, { 'x-demo-secret': 'wrong' })).status).toBe(403);
    expect((await post(demo)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  test('the limit is per x-demo-client-ip, not x-real-ip', async () => {
    const { post } = setupDemo({ demoLimit: 1 });
    expect((await post(demo, { 'x-demo-client-ip': '1.1.1.1' })).status).toBe(200);
    expect((await post(demo, { 'x-demo-client-ip': '1.1.1.1', 'x-real-ip': '9.9.9.9' })).status).toBe(429);
    expect((await post(demo, { 'x-demo-client-ip': '2.2.2.2', 'x-real-ip': '10.0.0.1' })).status).toBe(200);
  });

  test('demo traffic cannot lock out site inquiries, and the reverse', async () => {
    const { post } = setupDemo({ demoLimit: 1, limit: 1 });
    expect((await post(demo)).status).toBe(200);
    expect((await post(demo)).status).toBe(429);
    // Same address string on the site route is a different limiter.
    expect((await post(good, { 'x-real-ip': '5.5.5.5' }, INQUIRY_PATH)).status).toBe(200);
    expect((await post(good, { 'x-real-ip': '5.5.5.5' }, INQUIRY_PATH)).status).toBe(429);
  });

  test('x-demo-client-ip is ignored on the inquiry route', async () => {
    const { post } = setupDemo({ limit: 1 });
    const h = (ip: string) => ({ 'x-real-ip': '7.7.7.7', 'x-demo-client-ip': ip });
    expect((await post(good, h('1.1.1.1'), INQUIRY_PATH)).status).toBe(200);
    expect((await post(good, h('2.2.2.2'), INQUIRY_PATH)).status).toBe(429);
  });

  test('the inquiry route does not need or look at the demo secret', async () => {
    const { post } = setupDemo();
    expect((await post(good, { 'x-demo-secret': 'wrong' }, INQUIRY_PATH)).status).toBe(200);
  });

  test('the honeypot answers 200 and forwards nothing', async () => {
    const { sent, post } = setupDemo();
    const res = await post({ ...demo, website: 'http://spam.example' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(0);
  });

  test.each([
    ['an empty name', { name: '' }],
    ['a bad email', { email: 'x' }],
    ['an empty message', { message: ' ' }],
    ['a message over 2000', { message: 'x'.repeat(2001) }],
    ['a vertical that is not a token', { vertical: 'Bad Vertical!' }],
    ['a vertical over 60', { vertical: 'a'.repeat(61) }],
    ['a non-string vertical', { vertical: 5 }],
  ])('%s is a 400 and forwards nothing', async (_l, patch) => {
    const { sent, post } = setupDemo();
    const res = await post({ ...demo, ...patch });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { ok: boolean }).ok).toBe(false);
    expect(sent).toHaveLength(0);
  });

  test('a vertical of exactly 60 is valid', async () => {
    const { post } = setupDemo();
    expect((await post({ ...demo, vertical: 'a'.repeat(60) })).status).toBe(200);
  });

  test('upstream failure is a 502 "could not send", logged without the message or email', async () => {
    const { logs, post } = setupDemo({ forward: 'throw' });
    const res = await post({ ...demo, message: 'SECRET-DEMO-TEXT' });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, error: 'could not send' });
    expect(logs.join('\n')).not.toContain('SECRET-DEMO-TEXT');
    expect(logs.join('\n')).not.toContain('sam@example.com');
  });

  test('N8N_INTAKE_URL unset is a 503, never a success', async () => {
    const { post } = setupDemo({ forward: 'none' });
    const res = await post(demo);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: 'not available' });
  });

  test('a non-JSON content type is a 415, after the gate', async () => {
    const { sent, post } = setupDemo();
    expect((await post(JSON.stringify(demo), { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await post(JSON.stringify(demo), { 'content-type': 'text/plain', 'x-demo-secret': 'wrong' })).status).toBe(403);
    expect(sent).toHaveLength(0);
  });

  test('a body over 16 KiB is a 413 and invalid JSON is a 400', async () => {
    const { post } = setupDemo();
    expect((await post({ ...demo, message: 'x'.repeat(20 * 1024) })).status).toBe(413);
    expect((await post('{nope')).status).toBe(400);
  });
});
