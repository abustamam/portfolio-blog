// Uptime monitor for an n8n-intake copy, as a Cloudflare Worker (portfolio-blog#194).
// It runs off the intake server, so it also notices the server being down.
//
//   GET|POST /ping/<token>        the morning run finished (INTAKE_HEARTBEAT_URL)
//   POST     /ping/<token>/fail   something failed; the body is a short plain-text reason
//   cron (hourly)                 after EXPECT_HOUR + GRACE_HOURS local time, if today
//                                 has no ping yet, send one "missed" message per day
//
// Messages go to Telegram as plain text (no parse_mode), so nothing in a failure
// reason can change the formatting. The reason never carries customer data: the
// workflow's alert nodes only name what failed.

export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export interface Env {
  STATE: KV;
  PING_TOKEN: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID: string;
  /** Shown at the start of every message, e.g. "bustamam.tech intake". */
  LABEL?: string;
  /** IANA zone of the business's morning run. */
  TIME_ZONE?: string;
  /** Local hour the morning run starts (the config's reminderHour). */
  EXPECT_HOUR?: string;
  /** Hours after EXPECT_HOUR before a missing ping counts as missed. */
  GRACE_HOURS?: string;
  /** Failure messages sent per clock hour before the rest are held back. */
  MAX_FAILS_PER_HOUR?: string;
}

export interface Deps {
  fetch?: typeof fetch;
  now?: () => Date;
}

const MAX_REASON = 500;
const MIN_TOKEN = 32;

/** Year-month-day and hour in a time zone. */
export function localParts(d: Date, timeZone: string): { day: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** Constant-time comparison; a short or unset expected token never matches. */
export function tokenMatches(given: string, expected: string | undefined): boolean {
  if (!expected || expected.length < MIN_TOKEN) return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}

/** One line of printable text, at most MAX_REASON characters. */
export function cleanReason(raw: string): string {
  const one = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!one) return 'no reason given';
  return one.length > MAX_REASON ? one.slice(0, MAX_REASON - 1) + '…' : one;
}

async function telegram(env: Env, text: string, doFetch: typeof fetch): Promise<boolean> {
  try {
    const res = await doFetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
    });
    if (!res.ok) console.log(JSON.stringify({ msg: 'telegram refused', status: res.status }));
    return res.ok;
  } catch (e) {
    console.log(JSON.stringify({ msg: 'telegram unreachable', error: String(e) }));
    return false;
  }
}

const label = (env: Env) => env.LABEL || 'intake';
const tz = (env: Env) => env.TIME_ZONE || 'America/Los_Angeles';
const notFound = () => new Response('Not found', { status: 404 });

export function createWorker(deps: Deps = {}) {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? (() => new Date());

  async function ping(env: Env): Promise<Response> {
    const t = now();
    const { day } = localParts(t, tz(env));
    await env.STATE.put('last', t.toISOString());
    // A ping on a day already reported as missed: say it came back.
    if ((await env.STATE.get('missed')) === day) {
      await env.STATE.put('missed', '');
      await telegram(env, `✅ ${label(env)}: the morning run reported in late (${day}).`, doFetch);
    }
    return new Response('ok');
  }

  async function fail(req: Request, env: Env): Promise<Response> {
    const body = (await req.text()).slice(0, 4096);
    const t = now();
    const hourKey = 'fails:' + t.toISOString().slice(0, 13);
    const count = Number((await env.STATE.get(hourKey)) || '0') + 1;
    await env.STATE.put(hourKey, String(count), { expirationTtl: 2 * 60 * 60 });
    const cap = Number(env.MAX_FAILS_PER_HOUR || '10');
    if (count <= cap) {
      await telegram(env, `⚠️ ${label(env)}: ${cleanReason(body)}`, doFetch);
    } else if (count === cap + 1) {
      await telegram(env, `⚠️ ${label(env)}: more than ${cap} failures this hour; holding the rest back until the next hour.`, doFetch);
    }
    return new Response('ok');
  }

  return {
    async fetch(req: Request, env: Env): Promise<Response> {
      const m = /^\/ping\/([^/]+)(\/fail)?\/?$/.exec(new URL(req.url).pathname);
      if (!m || !tokenMatches(decodeURIComponent(m[1]), env.PING_TOKEN)) return notFound();
      if (m[2]) return req.method === 'POST' ? fail(req, env) : notFound();
      return req.method === 'GET' || req.method === 'POST' || req.method === 'HEAD' ? ping(env) : notFound();
    },

    /** Hourly. Sends at most one "missed" message per local day. */
    async scheduled(_event: unknown, env: Env): Promise<void> {
      const t = now();
      const { day, hour } = localParts(t, tz(env));
      const due = Number(env.EXPECT_HOUR ?? '8') + Number(env.GRACE_HOURS ?? '1');
      if (hour < due) return;
      const last = await env.STATE.get('last');
      if (last && localParts(new Date(last), tz(env)).day === day) return;
      if ((await env.STATE.get('missed')) === day) return;
      const seen = last ? `last ping ${last}` : 'no ping on record';
      const sent = await telegram(env, `🔴 ${label(env)}: no morning run reported by ${due}:00 (${day}, ${seen}). The intake server or n8n may be down.`, doFetch);
      // Only mark the day once the message went out, so a Telegram outage retries next hour.
      if (sent) await env.STATE.put('missed', day);
    },
  };
}

export default createWorker();
