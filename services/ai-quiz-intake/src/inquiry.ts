import { createHash, timingSafeEqual } from 'node:crypto';

// The automation inquiry form (/automation/). Validated here, then forwarded to
// the self-hosted n8n intake webhook over the docker network. Nothing is stored
// by this service. The same rules run again inside n8n, so the webhook is safe
// if it is ever reached another way.

export const INQUIRY_LIMITS = { name: 120, business: 120, email: 160, message: 2000 } as const;
/** Set by this service, never by the client. A later `ai-demo` source tags its own posts in n8n. */
export const INQUIRY_SOURCE = 'site';
/** Same pattern as the n8n Validate node. */
const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

export interface InquiryPayload {
  name: string;
  business?: string;
  email: string;
  message: string;
  /** Only the demo route sets it. */
  vertical?: string;
  website: '';
  source: string;
}

export type ParsedInquiry =
  | { kind: 'ok'; payload: InquiryPayload }
  | { kind: 'spam' }
  | { kind: 'invalid'; error: string };

/** One line: control characters and runs of whitespace become one space. */
const clean = (v: unknown): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : '';

export function parseInquiry(raw: unknown): ParsedInquiry {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { kind: 'invalid', error: 'expected an object' };
  const b = raw as Record<string, unknown>;
  // Honeypot first: any value in the hidden field means a bot.
  if (b.website !== undefined && b.website !== null && b.website !== '') return { kind: 'spam' };

  for (const k of ['name', 'business', 'email', 'message'] as const) {
    if (b[k] !== undefined && b[k] !== null && typeof b[k] !== 'string') return { kind: 'invalid', error: `${k} must be text` };
  }
  const name = clean(b.name);
  const business = clean(b.business);
  const email = clean(b.email);
  const message = typeof b.message === 'string' ? b.message.replace(/\u0000/g, '').trim() : '';

  if (name.length < 1 || name.length > INQUIRY_LIMITS.name) return { kind: 'invalid', error: 'name is required (up to 120 characters)' };
  if (business.length > INQUIRY_LIMITS.business) return { kind: 'invalid', error: 'business is too long (up to 120 characters)' };
  if (email.length > INQUIRY_LIMITS.email || !EMAIL.test(email)) return { kind: 'invalid', error: 'a valid email is required' };
  if (message.length < 1 || message.length > INQUIRY_LIMITS.message) {
    return { kind: 'invalid', error: 'message is required (up to 2000 characters)' };
  }
  return { kind: 'ok', payload: { name, business, email, message, website: '', source: INQUIRY_SOURCE } };
}

/**
 * POSTs the payload as JSON to the n8n intake webhook. Resolves on a 2xx and
 * throws otherwise (non-2xx, timeout, network error). The thrown message never
 * carries the payload.
 */
/** Source tag for posts that come through the ai-demo's Worker. Set by the route, never by the client. */
export const DEMO_SOURCE = 'ai-demo';
export const DEMO_VERTICAL_MAX = 60;

export type ParsedDemo =
  | { kind: 'ok'; payload: InquiryPayload }
  | { kind: 'spam' }
  | { kind: 'invalid'; error: string };

/** The ai-demo form: name, email, message and an optional vertical. No business field. */
export function parseDemo(raw: unknown): ParsedDemo {
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    const v = (raw as Record<string, unknown>).vertical;
    if (v !== undefined && v !== null && typeof v !== 'string') return { kind: 'invalid', error: 'vertical must be text' };
  }
  const base = parseInquiry(typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? { ...raw, business: '' } : raw);
  if (base.kind !== 'ok') return base;
  const vertical = clean((raw as Record<string, unknown>).vertical).toLowerCase();
  if (vertical.length > DEMO_VERTICAL_MAX || !/^[a-z0-9-]*$/.test(vertical)) {
    return { kind: 'invalid', error: 'vertical must be a short lowercase token' };
  }
  const { name, email, message } = base.payload;
  return { kind: 'ok', payload: { name, email, message, vertical, website: '', source: DEMO_SOURCE } };
}

/** Constant-time string equality (hashes first so lengths do not leak). */
export function secretsMatch(given: string | null, expected: string): boolean {
  if (given === null) return false;
  const h = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(h(given), h(expected));
}

export function createInquiryForwarder(opts: {
  url: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}): (payload: InquiryPayload) => Promise<void> {
  const doFetch = opts.fetch ?? fetch;
  return async (payload) => {
    const res = await doFetch(opts.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
    });
    // Drain so the connection is released; the body is not read for content.
    await res.arrayBuffer().catch(() => {});
    if (!res.ok) throw new Error(`n8n answered ${res.status}`);
  };
}
