// Tail for the "Build alert" node. Plain code: no approvalLink.js needed.
// Every failure path ends here: a mail the server refused, a rejected model
// key, a bounce reported by the mail provider. The alert goes to the uptime
// monitor's failure URL, not by mail, because the mail itself may be what is
// broken. The text names what failed and never carries customer data.
const KINDS = {
  'Mail owner': 'The owner notification could not be sent (SMTP error).',
  'Mail customer': 'The customer acknowledgement could not be sent (SMTP error).',
  'Mail reminder': 'The morning reminder could not be sent (SMTP error).',
  'Mail bounce alert': 'A bounce alert could not be mailed to the owner (SMTP error).',
  'Key problem?': 'The model key was rejected or its credit ran out; drafts are generic until it is replaced.',
  'Bounce ok?': 'The mail provider reported a bounce or complaint; see the owner inbox.',
};
const from = typeof ALERT_FROM === 'string' ? ALERT_FROM : 'unknown';
const base = String($env.INTAKE_HEARTBEAT_URL || '').replace(/\/+$/, '');
return [{
  json: {
    configured: /^https?:\/\//.test(base),
    url: base + '/fail',
    text: '[' + ($env.INTAKE_BUSINESS_NAME || 'intake') + '] ' + (KINDS[from] || 'Intake workflow failure at ' + from + '.'),
  },
}];
