// Loads and checks one business's config file (businesses/<slug>.json).
// The file is the single source for a business: build-workflow.mjs bakes the
// prompt pack, time zone and reminder hour into the workflow, and setup.sh
// writes the runtime settings (addresses, switches, limits) into the env file
// with envLines(). Secrets never go in this file.
import { readFileSync } from 'node:fs';

const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Only these keys are allowed, so a typo fails the build instead of being ignored.
const KEYS = [
  'slug', 'businessName', 'ownerEmail', 'fromEmail', 'publicBaseUrl', 'timeZone', 'reminderHour',
  'maxPerHour', 'retentionDays', 'customerNote', 'model', 'brandColor', 'logoUrl', 'prompt',
];
const PROMPT_KEYS = ['about', 'urgent', 'firstInLine', 'replySuggests'];

function validTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// Plain one-line text: no control characters, bounded length.
const oneLine = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const optLine = (v, max) => v === undefined || v === '' || oneLine(v, max);

export function checkBusiness(raw) {
  const errors = [];
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['the file must hold one JSON object'] };
  for (const k of Object.keys(raw)) if (!KEYS.includes(k)) errors.push(`unknown key "${k}"`);

  if (typeof raw.slug !== 'string' || !SLUG.test(raw.slug) || raw.slug.length > 40) errors.push('slug: kebab-case, at most 40 characters');
  if (!oneLine(raw.businessName, 80)) errors.push('businessName: one line, 1 to 80 characters');
  for (const k of ['ownerEmail', 'fromEmail']) {
    if (typeof raw[k] !== 'string' || raw[k].length > 160 || !EMAIL.test(raw[k])) errors.push(`${k}: a plain email address`);
  }
  let url;
  try {
    url = new URL(raw.publicBaseUrl);
  } catch {
    url = null;
  }
  if (!url || url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || /\/$/.test(raw.publicBaseUrl)) {
    errors.push('publicBaseUrl: https://host with no path or trailing slash');
  }
  if (typeof raw.timeZone !== 'string' || !validTimeZone(raw.timeZone)) errors.push('timeZone: an IANA time zone such as America/Los_Angeles');
  const int = (k, lo, hi, def) => {
    const v = raw[k] === undefined ? def : raw[k];
    if (!Number.isInteger(v) || v < lo || v > hi) errors.push(`${k}: a whole number from ${lo} to ${hi}`);
    return v;
  };
  const reminderHour = int('reminderHour', 0, 23, 8);
  const maxPerHour = int('maxPerHour', 1, 1000, 30);
  // At least a week, so a misread unit can never wipe requests the owner has not seen.
  const retentionDays = int('retentionDays', 7, 3650, 90);
  const customerNote = raw.customerNote === undefined ? true : raw.customerNote;
  if (typeof customerNote !== 'boolean') errors.push('customerNote: true or false');
  const model = raw.model === undefined ? 'claude-haiku-5-5' : raw.model;
  if (typeof model !== 'string' || !/^[a-z0-9][a-z0-9.-]{2,60}$/.test(model)) errors.push('model: a model id such as claude-haiku-5-5');
  // The accent color of the HTML mails: the top rule, the business name and the button.
  const brandColor = raw.brandColor === undefined ? '#1f2937' : raw.brandColor;
  if (typeof brandColor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(brandColor)) errors.push('brandColor: a color such as #1f6f43');
  // The logo at the top of the HTML mails. PNG, JPEG or GIF only: Gmail and
  // others do not show SVG. Empty means the business name is shown as text.
  const logoUrl = raw.logoUrl === undefined ? '' : raw.logoUrl;
  if (typeof logoUrl !== 'string' || (logoUrl !== '' && !/^https:\/\/[^\s"'<>\\?#]{1,280}\.(png|jpe?g|gif)$/i.test(logoUrl))) {
    errors.push('logoUrl: an https address of a .png, .jpg or .gif image');
  }

  const p = raw.prompt === undefined ? {} : raw.prompt;
  if (p === null || typeof p !== 'object' || Array.isArray(p)) {
    errors.push('prompt: an object');
  } else {
    for (const k of Object.keys(p)) if (!PROMPT_KEYS.includes(k)) errors.push(`prompt: unknown key "${k}"`);
    if (!optLine(p.about, 300)) errors.push('prompt.about: one line, at most 300 characters');
    if (!optLine(p.firstInLine, 300)) errors.push('prompt.firstInLine: one line, at most 300 characters');
    if (!optLine(p.replySuggests, 300)) errors.push('prompt.replySuggests: one line, at most 300 characters');
    if (p.urgent !== undefined && (!Array.isArray(p.urgent) || p.urgent.length > 10 || !p.urgent.every((u) => oneLine(u, 160)))) {
      errors.push('prompt.urgent: a list of at most 10 lines, each at most 160 characters');
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    config: {
      slug: raw.slug,
      businessName: raw.businessName.trim(),
      ownerEmail: raw.ownerEmail,
      fromEmail: raw.fromEmail,
      publicBaseUrl: raw.publicBaseUrl,
      timeZone: raw.timeZone,
      reminderHour,
      maxPerHour,
      retentionDays,
      customerNote,
      model,
      brandColor,
      logoUrl,
      prompt: {
        about: (p.about || '').trim(),
        urgent: (p.urgent || []).map((u) => u.trim()),
        firstInLine: (p.firstInLine || '').trim(),
        replySuggests: (p.replySuggests || '').trim(),
      },
    },
  };
}

export function loadBusiness(path) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`${path}: not readable JSON (${e.message})`);
  }
  const r = checkBusiness(raw);
  if (!r.ok) throw new Error(`${path}:\n  ${r.errors.join('\n  ')}`);
  return r.config;
}

// The non-secret runtime settings, as env file lines. The workflow reads these
// with $env, so changing one needs a container restart, not a rebuild.
export function envLines(c) {
  const host = new URL(c.publicBaseUrl).host;
  return [
    `N8N_HOST=${host}`,
    `N8N_WEBHOOK_URL=${c.publicBaseUrl}/`,
    `N8N_EDITOR_BASE_URL=${c.publicBaseUrl}/`,
    `TZ=${c.timeZone}`,
    `GENERIC_TIMEZONE=${c.timeZone}`,
    `INTAKE_PUBLIC_BASE_URL=${c.publicBaseUrl}`,
    `INTAKE_OWNER_EMAIL=${c.ownerEmail}`,
    `INTAKE_FROM_EMAIL=${c.fromEmail}`,
    `INTAKE_BUSINESS_NAME=${c.businessName}`,
    `INTAKE_MAX_PER_HOUR=${c.maxPerHour}`,
    `INTAKE_RETENTION_DAYS=${c.retentionDays}`,
    `INTAKE_CUSTOMER_NOTE=${c.customerNote ? 'on' : 'off'}`,
    `INTAKE_MODEL=${c.model}`,
    `INTAKE_BRAND_COLOR=${c.brandColor}`,
    `INTAKE_LOGO_URL=${c.logoUrl}`,
  ];
}
