// Approval link signing for the n8n intake workflow.
//
// n8n Code nodes cannot import repo files, so scripts/build-workflow.mjs pastes
// this file, verbatim, at the top of every Code node that needs it, and
// test/workflow.test.ts fails if the pasted text and this file ever differ.
// Edit this file, then run `bun services/n8n-intake/scripts/build-workflow.mjs`.
//
// Pure functions only: no $env, no n8n globals. The node code passes secrets
// in. The only dependency is Node's `crypto`, which n8n must allow in Code
// nodes (NODE_FUNCTION_ALLOW_BUILTIN=crypto, see docs/n8n-intake-setup.md).
//
// A link carries three values and nothing else: a request id, an expiry
// (unix seconds) and an HMAC-SHA256 over "<id>.<exp>". It never carries reply
// text or an address; those stay in the database, keyed by the id.
const crypto = require('crypto');

const APPROVAL_TTL_SECONDS = 72 * 60 * 60;
const REQUEST_ID_PATTERN = /^[0-9a-f]{32}$/;
const EXPIRY_PATTERN = /^[0-9]{1,12}$/;
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;

function newRequestId() {
  return crypto.randomBytes(16).toString('hex');
}

function signApproval(secret, id, exp) {
  return crypto.createHmac('sha256', secret).update(id + '.' + exp).digest('hex');
}

// Constant-time comparison of two hex digests of the same length.
function signaturesMatch(expectedHex, givenHex) {
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(givenHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createApprovalLink(baseUrl, secret, id, nowMs, ttlSeconds) {
  if (typeof secret !== 'string' || secret.length === 0) throw new Error('approval secret is not set');
  if (!REQUEST_ID_PATTERN.test(id)) throw new Error('bad request id');
  const exp = Math.floor(nowMs / 1000) + (ttlSeconds || APPROVAL_TTL_SECONDS);
  const sig = signApproval(secret, id, exp);
  const url = baseUrl.replace(/\/+$/, '') + '/api/intake/approve?id=' + id + '&exp=' + exp + '&sig=' + sig;
  return { url: url, id: id, exp: exp, sig: sig };
}

// secrets: the current secret first, then (optionally) the previous one, so
// links sent before a rotation keep working until they expire.
function verifyApproval(params, secrets, nowMs) {
  const p = params || {};
  const id = typeof p.id === 'string' ? p.id : '';
  const exp = typeof p.exp === 'string' ? p.exp : '';
  const sig = typeof p.sig === 'string' ? p.sig : '';
  if (!id || !exp || !sig) return { ok: false, reason: 'missing' };
  if (!REQUEST_ID_PATTERN.test(id) || !EXPIRY_PATTERN.test(exp) || !SIGNATURE_PATTERN.test(sig)) {
    return { ok: false, reason: 'malformed' };
  }
  const list = (Array.isArray(secrets) ? secrets : [secrets]).filter(function (s) {
    return typeof s === 'string' && s.length > 0;
  });
  if (list.length === 0) return { ok: false, reason: 'no-secret' };
  let match = false;
  for (const s of list) {
    if (signaturesMatch(signApproval(s, id, exp), sig)) match = true;
  }
  if (!match) return { ok: false, reason: 'bad-signature' };
  if (Number(exp) <= Math.floor(nowMs / 1000)) return { ok: false, reason: 'expired' };
  return { ok: true, id: id, exp: Number(exp) };
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pageShell(title, bodyHtml) {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">' +
    '<title>' + escapeHtml(title) + '</title>' +
    '<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem}' +
    'pre{white-space:pre-wrap;background:#f4f4f4;padding:1rem;border-radius:6px}' +
    'textarea{display:block;width:100%;box-sizing:border-box;font:inherit;margin:.5rem 0 1rem;padding:.5rem}' +
    'button{font:inherit;padding:.6rem 1.2rem}</style></head><body>' +
    bodyHtml + '</body></html>'
  );
}

// HTML mail. Mail clients drop <style> blocks and most CSS, so everything is
// inline and laid out with tables. Every value from a person goes through
// escapeHtml. Each HTML mail is sent with its plain-text twin.
const MAIL_FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

// The accent color comes from the env file; anything but #rrggbb falls back.
function mailColor(value) {
  return /^#[0-9a-fA-F]{6}$/.test(String(value == null ? '' : value)) ? String(value) : '#1f2937';
}

// Plain text to paragraphs: a blank line starts a new one, a single line end is kept.
function mailTextToHtml(text) {
  return String(text == null ? '' : text)
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map(function (p) { return p.trim(); })
    .filter(function (p) { return p !== ''; })
    .map(function (p) { return '<p style="margin:0 0 16px">' + escapeHtml(p).replace(/\n/g, '<br>') + '</p>'; })
    .join('');
}

function mailButton(url, label, color) {
  return (
    '<a href="' + escapeHtml(url) + '" style="display:inline-block;background:' + mailColor(color) +
    ';color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:6px">' + escapeHtml(label) + '</a>'
  );
}

// A quoted block: the customer's message, or a draft.
function mailBox(innerHtml) {
  return '<div style="background:#f3f4f6;border-radius:6px;padding:16px 16px 1px;margin:0 0 16px">' + innerHtml + '</div>';
}

// The logo is the one remote image a mail may carry. Only a plain https URL is
// accepted; anything else means no image, and the business name is shown as text.
function mailLogoUrl(value) {
  const v = String(value == null ? '' : value);
  return /^https:\/\/[^\s"'<>\\]{1,300}$/.test(v) ? v : '';
}

function mailShell(business, color, bodyHtml, footerText, logoUrl) {
  const c = mailColor(color);
  const name = escapeHtml(business);
  const logo = mailLogoUrl(logoUrl);
  // The alt text is styled like the text header, so a client that blocks images shows the name.
  const header = logo
    ? '<img src="' + escapeHtml(logo) + '" alt="' + name + '" height="40" style="display:block;border:0;outline:none;height:40px;width:auto;max-width:100%;color:' + c + '">'
    : name;
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light"><title>' + name + '</title></head>' +
    '<body style="margin:0;padding:0;background:#f3f4f6">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;border-top:4px solid ' + c + '">' +
    '<tr><td style="padding:24px 28px 4px;font:600 18px/1.3 ' + MAIL_FONT + ';color:' + c + '">' + header + '</td></tr>' +
    '<tr><td style="padding:12px 28px 12px;font:16px/1.55 ' + MAIL_FONT + ';color:#1f2937">' + bodyHtml + '</td></tr>' +
    '</table>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">' +
    '<tr><td style="padding:14px 28px;font:12px/1.5 ' + MAIL_FONT + ';color:#6b7280">' + escapeHtml(footerText) + '</td></tr>' +
    '</table></td></tr></table></body></html>'
  );
}
