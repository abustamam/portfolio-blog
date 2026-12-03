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
