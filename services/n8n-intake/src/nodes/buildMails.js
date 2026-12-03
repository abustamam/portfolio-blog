// Tail for the "Build mails" node. Runs after the pasted approvalLink.js.
const req = $('Validate').first().json;
const cls = $('Parse model reply').first().json;
const link = createApprovalLink($env.INTAKE_PUBLIC_BASE_URL, $env.N8N_APPROVAL_SECRET, req.id, Date.now());
const business = $env.INTAKE_BUSINESS_NAME || 'us';
const line = (s) => String(s).replace(/[\r\n]+/g, ' ');
const ownerText = [
  'New request from ' + line(req.name) + ' <' + line(req.email) + '>',
  req.business ? 'Business: ' + line(req.business) : '',
  'Source: ' + line(req.source),
  '',
  'Priority: ' + cls.priority,
  'Summary: ' + line(cls.summary),
  cls.modelOk ? '' : '(The AI model did not answer; the summary is the start of their message and the draft is generic.)',
  cls.keyProblem ? 'ACTION NEEDED: the model key was rejected or its credit has run out, so every request gets this generic draft until it is fixed. Replace INTAKE_ANTHROPIC_API_KEY in the env file and restart n8n-intake.' : '',
  '',
  'Their message:',
  req.message,
  '',
  'Drafted reply (not sent):',
  cls.draft,
  '',
  'To send this reply, open the link, read the draft, and press the button.',
  'Opening the link does not send anything. It expires in 72 hours.',
  link.url,
].join('\n');
const firstName = line(req.name).split(' ')[0];
const ACK_BODY = 'We got your request and will reply soon. This is an automatic note; a person will read your message.';
const ackText = ['Hi ' + firstName + ',', '', ACK_BODY, '', business].join('\n');

// HTML twins of the two mails above: same words, same link.
const color = $env.INTAKE_BRAND_COLOR;
const logo = $env.INTAKE_LOGO_URL;
const p = (html) => '<p style="margin:0 0 16px">' + html + '</p>';
const label = (text) => '<p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#6b7280">' + escapeHtml(text) + '</p>';
const warn = (text) => '<p style="margin:0 0 16px;padding:12px 14px;background:#fef3c7;border-radius:6px;color:#78350f">' + escapeHtml(text) + '</p>';
const ackHtml = mailShell(
  business,
  color,
  p('Hi ' + escapeHtml(firstName) + ',') + p(escapeHtml(ACK_BODY)) + p(escapeHtml(business)),
  'You are getting this note because this address was entered in a request form for ' + business + '. If that was not you, you can ignore it.',
  logo,
);
const ownerHtml = mailShell(
  business,
  color,
  p('<strong>New request from ' + escapeHtml(line(req.name)) + '</strong><br>' + escapeHtml(line(req.email))) +
    p(
      'Priority: <strong>' + escapeHtml(cls.priority) + '</strong> &middot; Source: ' + escapeHtml(line(req.source)) +
        (req.business ? ' &middot; Business: ' + escapeHtml(line(req.business)) : ''),
    ) +
    label('Summary') + p(escapeHtml(line(cls.summary))) +
    (cls.modelOk ? '' : warn('The AI model did not answer; the summary is the start of their message and the draft is generic.')) +
    (cls.keyProblem ? warn('ACTION NEEDED: the model key was rejected or its credit has run out, so every request gets this generic draft until it is fixed. Replace INTAKE_ANTHROPIC_API_KEY in the env file and restart n8n-intake.') : '') +
    label('Their message') + mailBox(mailTextToHtml(req.message)) +
    label('Drafted reply (not sent)') + mailBox(mailTextToHtml(cls.draft)) +
    p(mailButton(link.url, 'Review and send', color)) +
    p('To send this reply, open the link, read the draft, and press the button. Opening the link does not send anything. It expires in 72 hours.') +
    '<p style="margin:0 0 16px;font-size:13px;color:#6b7280;word-break:break-all">' + escapeHtml(link.url) + '</p>',
  'Sent by the ' + business + ' intake workflow.',
  logo,
);
return [{
  json: {
    ownerSubject: (cls.keyProblem ? '[model key problem] ' : '') + '[' + line(req.source) + '] [' + cls.priority + '] ' + line(cls.summary).slice(0, 120),
    ownerText,
    ownerHtml,
    ackTo: req.email,
    ackSubject: 'We got your request',
    ackText,
    ackHtml,
  },
}];
