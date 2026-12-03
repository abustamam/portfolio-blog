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
const ackText = [
  'Hi ' + line(req.name).split(' ')[0] + ',',
  '',
  'We got your request and will reply soon. This is an automatic note; a person will read your message.',
  '',
  business,
].join('\n');
return [{
  json: {
    ownerSubject: '[' + line(req.source) + '] [' + cls.priority + '] ' + line(cls.summary).slice(0, 120),
    ownerText,
    ackTo: req.email,
    ackSubject: 'We got your request',
    ackText,
  },
}];
