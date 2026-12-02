import { parseSubmission, type Row } from './validate';
import { parseIntake, type IntakeRow } from './intake';
import { parseWaitlist, type WaitlistRow } from './waitlist';
import { parseDemo, parseInquiry, secretsMatch, type InquiryPayload } from './inquiry';
import { createRateLimiter } from './rateLimit';
import { paymentFromEvent, verifyStripeSignature, type Payment } from './stripe';

export const PATH = '/api/ai-quiz';
/** The cohort pre-session form. Under PATH so the existing Caddy route covers it. */
export const INTAKE_PATH = `${PATH}/intake`;
/** The cohort waitlist, where the sold-out payment link points. Same Caddy route. */
export const WAITLIST_PATH = `${PATH}/waitlist`;
/** Live deposit counts per track, for /ai-training/. Same Caddy route. */
export const TRACKS_PATH = `${PATH}/tracks`;
/** Stripe's webhook for the cohort payment link. Same Caddy route. */
export const STRIPE_PATH = `${PATH}/stripe-webhook`;
/** The automation inquiry form: validated here, forwarded to n8n. Same Caddy route. */
export const INQUIRY_PATH = `${PATH}/inquiry`;
/** The ai-demo's Worker posts here, server to server, behind a shared secret. Same Caddy route. */
export const DEMO_PATH = `${PATH}/demo`;
/** Redirects to a WhatsApp chat, so the number lives in the server's env, not the site's HTML or JS. */
export const WHATSAPP_PATH = `${PATH}/whatsapp`;
/** International format, digits only (country code first, no +), as wa.me expects. */
export const WHATSAPP_NUMBER = /^\d{8,15}$/;
const MAX_BODY = 16 * 1024;
/** Stripe events are bigger than form posts. */
const MAX_STRIPE_BODY = 256 * 1024;

export interface Deps {
  insert: (row: Row, userAgent: string | null) => Promise<void>;
  ping: () => Promise<void>;
  /** Requests per IP per window. */
  limit?: number;
  windowMs?: number;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
  /** Called after a row is saved. Not awaited; a failure is logged, never returned. */
  notify?: (row: Row) => Promise<void>;
  /** Saves a cohort intake row. Without it, the intake path is a 404. */
  insertIntake?: (row: IntakeRow, userAgent: string | null) => Promise<void>;
  /** Like notify, for intake rows. */
  notifyIntake?: (row: IntakeRow) => Promise<void>;
  /** Saves a waitlist row. Without it, the waitlist path is a 404. */
  insertWaitlist?: (row: WaitlistRow, userAgent: string | null) => Promise<void>;
  /** Like notify, for waitlist rows. */
  notifyWaitlist?: (row: WaitlistRow) => Promise<void>;
  /** The webhook endpoint's signing secret (whsec_...). Without it, the Stripe path is a 404. */
  stripeWebhookSecret?: string;
  /**
   * Which payments notify: one payment link id, or a map of payment link id →
   * track name (the message then names the track). Unset = any paid checkout.
   */
  stripePaymentLink?: string | Record<string, string>;
  /** Deposit counts per track. Without it, the tracks path is a 404. */
  countTracks?: () => Promise<Record<string, number>>;
  /** Awaited: a failure returns 500 so Stripe retries the event. */
  notifyPayment?: (p: Payment) => Promise<void>;
  /**
   * Sends a valid inquiry to n8n; throws on any failure. Without it, the inquiry
   * path answers 503 (it never reports success when nothing was forwarded).
   */
  forwardInquiry?: (payload: InquiryPayload) => Promise<void>;
  /** Shared secret for the demo route (header x-demo-secret). Unset = that path answers 503. */
  demoSecret?: string;
  /** Demo posts per visitor IP per window, on a limiter of their own. */
  demoLimit?: number;
  /** Digits only, e.g. 15551234567. Without a valid one, the WhatsApp path is a 404. */
  whatsappNumber?: string;
  /** WhatsApp redirects per IP per window. Higher than forms: people click twice, and it saves nothing. */
  whatsappLimit?: number;
}

type Parse<T> = (raw: unknown) => { kind: 'ok'; row: T } | { kind: 'spam' } | { kind: 'invalid'; error: string };

/** A secondary form under PATH: how to parse it, where to save it, and its log label. */
interface Form<T> {
  label: string;
  parse: Parse<T>;
  insert: (row: T, userAgent: string | null) => Promise<void>;
  notify?: (row: T) => Promise<void>;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

/** True for `application/json`, with or without parameters such as a charset. */
const isJson = (contentType: string | null) => (contentType ?? '').split(';')[0].trim().toLowerCase() === 'application/json';

export function createHandler(deps: Deps) {
  const allow = createRateLimiter(deps.limit ?? 10, deps.windowMs ?? 60 * 60 * 1000);
  const log = deps.log ?? ((m, e) => console.log(JSON.stringify({ msg: m, ...e })));
  const whatsapp = deps.whatsappNumber?.trim();
  const whatsappOk = !!whatsapp && WHATSAPP_NUMBER.test(whatsapp);
  if (whatsapp && !whatsappOk) log('whatsapp number ignored: expected 8-15 digits, no + or spaces');
  const allowWhatsapp = createRateLimiter(deps.whatsappLimit ?? 30, deps.windowMs ?? 60 * 60 * 1000);

  const allowDemo = createRateLimiter(deps.demoLimit ?? 10, deps.windowMs ?? 60 * 60 * 1000);

  // Each form exists only when the service was given somewhere to save it.
  const forms = new Map<string, Form<any>>();
  if (deps.insertIntake) {
    forms.set(INTAKE_PATH, { label: 'intake', parse: parseIntake, insert: deps.insertIntake, notify: deps.notifyIntake });
  }
  if (deps.insertWaitlist) {
    forms.set(WAITLIST_PATH, { label: 'waitlist', parse: parseWaitlist, insert: deps.insertWaitlist, notify: deps.notifyWaitlist });
  }

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === `${PATH}/health` && req.method === 'GET') {
      try {
        await deps.ping();
        return json(200, { ok: true, service: 'ai-quiz-intake' });
      } catch {
        return json(503, { ok: false, error: 'database unavailable' });
      }
    }

    // Read-only and cached by countTracks, so it skips the form rate limiter.
    if (url.pathname === TRACKS_PATH && deps.countTracks) {
      if (req.method !== 'GET') return json(405, { ok: false, error: 'method not allowed' });
      try {
        return json(200, { ok: true, counts: await deps.countTracks() });
      } catch (err) {
        log('tracks count failed', { error: String(err) });
        return json(503, { ok: false, error: 'counts unavailable' });
      }
    }

    // Its own limiter: a link people click, not a form, and the number never appears in a response body.
    if (url.pathname === WHATSAPP_PATH && whatsappOk) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { ok: false, error: 'method not allowed' });
      if (!allowWhatsapp(req.headers.get('x-real-ip') ?? 'unknown')) {
        return json(429, { ok: false, error: 'too many requests, try again later' });
      }
      return new Response(null, {
        status: 302,
        headers: {
          Location: `https://wa.me/${whatsapp}`,
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow',
          'Referrer-Policy': 'no-referrer',
        },
      });
    }

    // Before the rate limiter: Stripe sends from a few shared IPs, and the signature is the gate.
    if (url.pathname === STRIPE_PATH && deps.stripeWebhookSecret) {
      if (req.method !== 'POST') return json(405, { ok: false, error: 'method not allowed' });
      return stripeWebhook(req, deps.stripeWebhookSecret);
    }

    const form = forms.get(url.pathname);
    if (url.pathname !== PATH && url.pathname !== INQUIRY_PATH && url.pathname !== DEMO_PATH && !form) return json(404, { ok: false, error: 'not found' });
    if (req.method !== 'POST') return json(405, { ok: false, error: 'method not allowed' });

    // The demo's gate comes first, so a refused request uses up nobody's limit.
    const isDemo = url.pathname === DEMO_PATH;
    if (isDemo) {
      if (!deps.demoSecret) return json(503, { ok: false, error: 'not available' });
      if (!secretsMatch(req.headers.get('x-demo-secret'), deps.demoSecret)) return json(403, { ok: false, error: 'forbidden' });
    }

    // The site's own fetch() always sends JSON. A page on another site can only make a
    // visitor's browser send text/plain, urlencoded or multipart without a preflight,
    // and this service answers no preflight. Checked before the limiter, so a refused
    // post costs the visitor none of their submissions.
    if (!isJson(req.headers.get('content-type'))) return json(415, { ok: false, error: 'expected application/json' });

    // One limiter for every form. Caddy sets X-Real-IP from Cf-Connecting-Ip (see docs/ai-quiz-setup.md).
    // The demo is keyed on the visitor's IP as the Worker saw it, on its own limiter.
    const ip = isDemo ? (req.headers.get('x-demo-client-ip') ?? 'unknown') : (req.headers.get('x-real-ip') ?? 'unknown');
    if (!(isDemo ? allowDemo : allow)(ip)) return json(429, { ok: false, error: 'too many submissions, try again later' });

    const declared = Number(req.headers.get('content-length') ?? 0);
    if (declared > MAX_BODY) return json(413, { ok: false, error: 'too large' });
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json(413, { ok: false, error: 'too large' });

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { ok: false, error: 'invalid JSON' });
    }

    const userAgent = req.headers.get('user-agent')?.slice(0, 300) ?? null;
    if (url.pathname === INQUIRY_PATH || isDemo) return inquiry(body, isDemo);
    if (form) return save(form, body, userAgent);

    const parsed = parseSubmission(body);
    // Pretend success to bots so they don't adapt.
    if (parsed.kind === 'spam') return json(200, { ok: true });
    if (parsed.kind === 'invalid') return json(400, { ok: false, error: parsed.error });

    try {
      await deps.insert(parsed.row, userAgent);
    } catch (err) {
      log('insert failed', { error: String(err) });
      return json(500, { ok: false, error: 'could not save' });
    }
    log('saved', { track: parsed.row.track });
    if (deps.notify) {
      deps.notify(parsed.row).catch((err) => log('notify failed', { error: String(err) }));
    }
    return json(200, { ok: true, track: parsed.row.track });
  };

  async function stripeWebhook(req: Request, secret: string): Promise<Response> {
    if (Number(req.headers.get('content-length') ?? 0) > MAX_STRIPE_BODY) return json(413, { ok: false, error: 'too large' });
    const raw = await req.text();
    if (raw.length > MAX_STRIPE_BODY) return json(413, { ok: false, error: 'too large' });
    if (!(await verifyStripeSignature(req.headers.get('stripe-signature'), raw, secret))) {
      log('stripe signature rejected');
      return json(400, { ok: false, error: 'bad signature' });
    }
    let event: unknown;
    try {
      event = JSON.parse(raw);
    } catch {
      return json(400, { ok: false, error: 'invalid JSON' });
    }
    const payment = paymentFromEvent(event, deps.stripePaymentLink);
    // Anything else (other types, other links, unpaid) is acknowledged so Stripe stops sending it.
    if (!payment) return json(200, { ok: true, ignored: true });
    log('stripe payment', { amount: payment.amount });
    if (deps.notifyPayment) {
      try {
        await deps.notifyPayment(payment);
      } catch (err) {
        log('payment notify failed', { error: String(err) });
        return json(500, { ok: false, error: 'notify failed' });
      }
    }
    return json(200, { ok: true });
  }

  async function inquiry(body: unknown, demo: boolean): Promise<Response> {
    const parsed = demo ? parseDemo(body) : parseInquiry(body);
    // Pretend success to bots so they don't adapt. Nothing is forwarded.
    if (parsed.kind === 'spam') return json(200, { ok: true });
    if (parsed.kind === 'invalid') return json(400, { ok: false, error: parsed.error });
    if (!deps.forwardInquiry) return json(503, { ok: false, error: 'not available' });
    try {
      await deps.forwardInquiry(parsed.payload);
    } catch (err) {
      // The error text, never the visitor's message or email.
      log(demo ? 'demo forward failed' : 'inquiry forward failed', { error: err instanceof Error ? err.message : 'unknown' });
      return json(502, { ok: false, error: 'could not send' });
    }
    log(demo ? 'demo forwarded' : 'inquiry forwarded');
    return json(200, { ok: true });
  }

  async function save<T>(form: Form<T>, body: unknown, userAgent: string | null): Promise<Response> {
    const parsed = form.parse(body);
    // Pretend success to bots so they don't adapt.
    if (parsed.kind === 'spam') return json(200, { ok: true });
    if (parsed.kind === 'invalid') return json(400, { ok: false, error: parsed.error });

    try {
      await form.insert(parsed.row, userAgent);
    } catch (err) {
      log(`${form.label} insert failed`, { error: String(err) });
      return json(500, { ok: false, error: 'could not save' });
    }
    const source = (parsed.row as { source?: unknown }).source;
    log(`${form.label} saved`, typeof source === 'string' ? { source } : undefined);
    if (form.notify) {
      form.notify(parsed.row).catch((err) => log(`${form.label} notify failed`, { error: String(err) }));
    }
    return json(200, { ok: true });
  }
}
