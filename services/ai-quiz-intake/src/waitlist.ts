// Turns an untrusted /api/ai-quiz/waitlist POST body into a row to store.
// Three forms post here: the cohort waitlist at /ai-cohort/waitlist (where the
// sold-out Stripe link sends people: name and contact), the "tell me when the
// next cohort opens" form on the free guides and on /ai-training/ (contact only,
// plus a `source` naming the page), and the same ask on the /ai-quiz result
// screen (optional name, contact, and `quiz:<track>`). No imports: the pages and
// the service both load this file, and every page with an email-or-phone field
// takes its format check and messages from here.

export const WAITLIST_LIMITS = { name: 120, contact: 160, note: 400, source: 60 } as const;

/**
 * Where a sign-up came from: the guides hub, one guide by its id, the training
 * page, or the quiz result. The quiz tags it with the /ai-training/ track it recommended
 * (`everyday`, `connect`, `build`). Rows from before the goal question carry
 * the skill level instead (`foundations`, `applied`, `builder`), and a cached
 * page may still send those.
 */
export const SOURCE = /^(guides-hub|training|guide:[a-z0-9-]{1,50}|quiz:(everyday|connect|build|foundations|applied|builder))$/;

/**
 * Whether a contact field holds one email address or one phone number (8 to 15
 * digits, country code optional). Invisible format characters, which phones add
 * when a number is pasted, are ignored, as is one period after an address.
 */
export function isContact(value: string): boolean {
  const s = value.replace(/\p{Cf}/gu, '').trim();
  const address = s.replace(/\.$/, '');
  // The last label needs a letter, or "word@916.555.0100" passes as an address.
  if (/^[^\s@,;:<>()/]+@[^\s@.,;:<>()/]+(\.[^\s@.,;:<>()/]+)+$/.test(address)) return /\p{L}[^.]*$/u.test(address);
  const phone = s.replace(/[\p{Pd}\u2212]/gu, '-');
  if (!/^(\(?\+)?[\d\s().-]+$/.test(phone)) return false;
  const digits = phone.replace(/\D/g, '').length;
  return digits >= 8 && digits <= 15;
}

/** What a page says when isContact refuses what was typed. */
export const CONTACT_HINT =
  "That doesn't look like an email or a phone number. Enter just one, like name@example.com or +1 916 555 0100.";

/**
 * What to say when the server answered a sign-up with an error. Null when there
 * was no answer (status 0), so the page can blame the connection instead.
 */
export function serverFailure(status: number, email: string): string | null {
  if (!status) return null;
  if (status === 429) return "That didn't send: too many tries. Please try again in an hour.";
  return `That didn't send, and the problem is on my end. Email me at ${email} instead.`;
}

export interface WaitlistRow {
  /** Required on the cohort waitlist; the guides form has no name field. */
  name: string | null;
  contact: string;
  note: string | null;
  /** Null on the cohort waitlist; `guides-hub` or `guide:<id>` from the guides; `training`; `quiz:<track>` from the quiz. */
  source: string | null;
}

export type ParsedWaitlist =
  | { kind: 'ok'; row: WaitlistRow }
  | { kind: 'spam' }
  | { kind: 'invalid'; error: string };

const text = (v: unknown, k: string, max: number): string | null => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw new Error(`expected text for ${k}`);
  const s = v.trim();
  if (s.length > max) throw new Error(`${k} longer than ${max}`);
  return s || null;
};

export function parseWaitlist(raw: unknown): ParsedWaitlist {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { kind: 'invalid', error: 'body must be an object' };
  const b = raw as Record<string, unknown>;

  // Honeypot: people never see the "website" field, bots fill it.
  if (typeof b.website === 'string' && b.website.trim() !== '') return { kind: 'spam' };

  try {
    const source = text(b.source, 'source', WAITLIST_LIMITS.source);
    if (source && !SOURCE.test(source)) throw new Error('bad source');
    const name = text(b.name, 'name', WAITLIST_LIMITS.name);
    // A row with no name must say where it came from, or nobody knows what it signed up for.
    if (!name && !source) throw new Error('missing name');
    const contact = text(b.contact, 'contact', WAITLIST_LIMITS.contact);
    if (!contact) throw new Error('missing contact');
    if (!isContact(contact)) throw new Error('bad contact');
    return { kind: 'ok', row: { name, contact, note: text(b.note, 'note', WAITLIST_LIMITS.note), source } };
  } catch (err) {
    return { kind: 'invalid', error: (err as Error).message };
  }
}
