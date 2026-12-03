// Tail for the "Verify bounce" node. Runs after the pasted approvalLink.js.
// The mail provider (Resend, or any provider that can POST JSON) calls
// /api/intake/bounce?token=<INTAKE_BOUNCE_TOKEN>. The token is compared in
// constant time. Only bounce and complaint events raise an alert. Everything in
// the body is untrusted: it is cut down to one-line text before use.
const crypto = require('crypto');
const input = $input.first().json || {};
const q = input.query || {};
const body = input.body && typeof input.body === 'object' ? input.body : {};
const expected = String($env.INTAKE_BOUNCE_TOKEN || '');
const given = typeof q.token === 'string' ? q.token : '';
const digest = (s) => crypto.createHash('sha256').update(s).digest();
const tokenOk = expected.length >= 32 && crypto.timingSafeEqual(digest(expected), digest(given));
const line = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const type = line(body.type, 40);
const ALERT_TYPES = ['email.bounced', 'email.complained'];
const data = body.data && typeof body.data === 'object' ? body.data : {};
const to = (Array.isArray(data.to) ? data.to : [data.to]).filter((t) => typeof t === 'string').slice(0, 5).map((t) => line(t, 160));
const bounce = data.bounce && typeof data.bounce === 'object' ? data.bounce : {};
const text = [
  'The mail provider reported: ' + type,
  'To: ' + (to.join(', ') || 'not given'),
  'Subject: ' + (line(data.subject, 200) || 'not given'),
  bounce.message ? 'Reason: ' + line(bounce.message, 300) : '',
  '',
  'A bounce means the message did not arrive. If it was a customer note or an approved reply, contact them another way.',
  'A complaint means the recipient marked it as spam.',
].filter((l, i, all) => l !== '' || (i > 0 && all[i - 1] !== '')).join('\n');
const owner = String($env.INTAKE_OWNER_EMAIL || '').toLowerCase();
// Never mail the owner about a bounce of a mail to the owner, or of an earlier
// bounce alert: that mail would bounce too, and each bounce would trigger another.
const loops = to.some((t) => t.toLowerCase() === owner) || /^Mail (bounce|complaint):/.test(line(data.subject, 200));
return [{
  json: {
    ok: tokenOk && ALERT_TYPES.includes(type),
    mailOwner: !loops,
    // An unknown event with a good token still gets 200, so the provider does not retry it.
    status: tokenOk ? 200 : 401,
    subject: 'Mail ' + (type === 'email.complained' ? 'complaint' : 'bounce') + ': ' + (to[0] || 'unknown recipient'),
    text,
  },
}];
