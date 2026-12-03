// Tail for the "Parse model reply" node. Never throws: a model failure falls
// back to a plain summary, so the owner is still told about the request.
const req = $('Validate').first().json;
const fallbackSummary = req.message.replace(/\s+/g, ' ').slice(0, 160);
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
let summary = fallbackSummary;
let priority = 'normal';
let draft = '';
let modelOk = false;
// A rejected key or an empty credit balance fails every request until someone
// acts, so it is reported apart from a one-off timeout or a bad reply.
// "Classify and draft" continues on error, so its error arrives here as data.
const reply = $input.first().json;
const KEY_PROBLEM = /\b(401|403)\b|authentication_error|permission_error|invalid x-api-key|credit balance/i;
const keyProblem = !(reply && Array.isArray(reply.content)) && KEY_PROBLEM.test(JSON.stringify(reply || {}).slice(0, 4000));
try {
  const block = reply && Array.isArray(reply.content) ? reply.content.find((b) => b && b.type === 'text') : undefined;
  const text = block ? String(block.text || '') : '';
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  const parsed = JSON.parse(text.slice(start, end + 1));
  if (typeof parsed.summary === 'string' && parsed.summary.trim()) summary = parsed.summary.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (PRIORITIES.includes(parsed.priority)) priority = parsed.priority;
  if (typeof parsed.draft_reply === 'string') draft = parsed.draft_reply.trim().slice(0, 1200);
  modelOk = true;
} catch (e) {
  modelOk = false;
}
if (!draft) {
  draft = 'Hi ' + req.name.split(' ')[0] + ',\n\nThanks for reaching out. We read your request and will get back to you soon.';
}
return [{ json: { id: req.id, summary, priority, draft, modelOk, keyProblem } }];
