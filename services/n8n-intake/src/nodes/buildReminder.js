// Tail for the "Build reminder" node. Runs after the pasted approvalLink.js.
// Each reminder carries fresh links (new 72 hour expiry) signed by the current secret.
// "Find unsent" always outputs one item, empty when nothing is waiting.
const rows = $input.all().map((i) => i.json).filter((r) => r && r.id);
if (rows.length === 0) return [{ json: { send: false, subject: '', text: '', ids: '' } }];
const line = (s) => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ');
const now = Date.now();
const parts = rows.map((r) => {
  const link = createApprovalLink($env.INTAKE_PUBLIC_BASE_URL, $env.N8N_APPROVAL_SECRET, r.id, now);
  return '[' + line(r.priority) + '] ' + line(r.summary) + ' (' + line(r.name) + ')\n' + link.url;
});
return [{
  json: {
    send: true,
    subject: rows.length + ' request' + (rows.length === 1 ? '' : 's') + ' still waiting for your reply',
    text: 'These drafted replies have not been sent. Each link opens a page to read the draft first; opening it sends nothing.\n\n' + parts.join('\n\n'),
    ids: rows.map((r) => r.id).join(','),
  },
}];
