import { createRateLimiter } from './rateLimit';

export const INTAKE_PATH = '/intake';
export const HEALTH_PATH = '/healthz';
/** The only fields the browser can pass on. Anything else it sends is dropped. */
export const FORWARDED_FIELDS = ['name', 'email', 'message', 'business', 'vertical'] as const;

export interface GatewayDeps {
  /** The n8n webhook, e.g. http://n8n-intake:5678/webhook/intake. */
  upstreamUrl: string;
  /** Exact origins (scheme://host[:port]) allowed to post from a browser. */
  allowedOrigins: string[];
  /** Set by the gateway, never by the client. Kebab-case. */
  source?: string;
  /** Name of the header the reverse proxy sets to the client IP. */
  ipHeader?: string;
  maxBodyBytes?: number;
  limit?: number;
  windowMs?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

const isJson = (ct: string | null) => /^application\/json\s*(;|$)/i.test(ct ?? '');

export function createHandler(deps: GatewayDeps): (req: Request) => Promise<Response> {
  const doFetch = deps.fetch ?? fetch;
  const source = deps.source ?? 'site';
  const ipHeader = (deps.ipHeader ?? 'x-real-ip').toLowerCase();
  const maxBody = deps.maxBodyBytes ?? 16 * 1024;
  const timeoutMs = deps.timeoutMs ?? 10_000;
  const allowed = new Set(deps.allowedOrigins);
  const allow = createRateLimiter(deps.limit ?? 5, deps.windowMs ?? 60 * 60 * 1000, deps.now);
  const log = deps.log ?? ((m, e) => console.log(JSON.stringify({ msg: m, ...e })));

  const reply = (status: number, body: unknown, origin: string | null = null): Response => {
    const headers = new Headers({ 'Content-Type': 'application/json', Vary: 'Origin' });
    if (origin && allowed.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
    return new Response(JSON.stringify(body), { status, headers });
  };

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === HEALTH_PATH && req.method === 'GET') return new Response('ok');
    if (url.pathname !== INTAKE_PATH) return reply(404, { ok: false, error: 'not found' });

    // No Origin header (curl, a server) is allowed; a browser always sends one on a POST.
    const origin = req.headers.get('origin');
    if (origin !== null && !allowed.has(origin)) {
      log('origin refused');
      return reply(403, { ok: false, error: 'origin not allowed' });
    }

    if (req.method === 'OPTIONS') {
      const headers = new Headers({ Vary: 'Origin' });
      if (origin) {
        headers.set('Access-Control-Allow-Origin', origin);
        headers.set('Access-Control-Allow-Methods', 'POST');
        headers.set('Access-Control-Allow-Headers', 'content-type');
        headers.set('Access-Control-Max-Age', '86400');
      }
      return new Response(null, { status: 204, headers });
    }
    if (req.method !== 'POST') return reply(405, { ok: false, error: 'method not allowed' }, origin);

    // Everything that can reject the request runs before the limiter, so a refused
    // post costs the visitor none of their submissions.
    if (!isJson(req.headers.get('content-type'))) return reply(415, { ok: false, error: 'expected application/json' }, origin);
    const declared = Number(req.headers.get('content-length') ?? 0);
    if (declared > maxBody) return reply(413, { ok: false, error: 'too large' }, origin);
    const raw = new Uint8Array(await req.arrayBuffer());
    if (raw.byteLength > maxBody) return reply(413, { ok: false, error: 'too large' }, origin);

    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return reply(400, { ok: false, error: 'invalid JSON' }, origin);
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return reply(400, { ok: false, error: 'expected an object' }, origin);
    }
    const b = body as Record<string, unknown>;

    // Honeypot: pretend success so bots don't adapt. Nothing is forwarded, and the
    // bot does not use up the bucket of a real visitor behind the same IP.
    if (b.website !== undefined && b.website !== null && b.website !== '') return reply(200, { ok: true }, origin);

    // The IP comes only from the header the reverse proxy sets.
    const ip = req.headers.get(ipHeader)?.trim() || 'unknown';
    if (!allow(ip)) return reply(429, { ok: false, error: 'too many submissions, try again later' }, origin);

    const payload: Record<string, unknown> = {};
    for (const k of FORWARDED_FIELDS) if (b[k] !== undefined) payload[k] = b[k];
    payload.website = '';
    payload.source = source;

    let res: Response;
    let data: unknown;
    try {
      res = await doFetch(deps.upstreamUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      data = await res.json().catch(() => undefined);
    } catch (err) {
      // The error name only, never text that could carry the visitor's message.
      log('upstream failed', { error: err instanceof Error ? err.name : 'unknown' });
      return reply(503, { ok: false, error: 'could not send' }, origin);
    }
    if (res.status === 200 || res.status === 400 || res.status === 429) {
      log('forwarded', { status: res.status });
      return reply(res.status, data ?? { ok: res.status === 200 }, origin);
    }
    log('upstream refused', { status: res.status });
    return reply(503, { ok: false, error: 'could not send' }, origin);
  };
}
