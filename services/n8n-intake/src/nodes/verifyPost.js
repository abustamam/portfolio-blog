// Tail for the "Verify POST" node. Runs after the pasted approvalLink.js.
// Re-verifies signature and expiry; the claim query then re-checks the status.
// The owner may have edited the draft on the page. The edit is not signed: only
// someone holding a valid link can post it, and the link is the owner's.
const b = $input.first().json.body || {};
const check = verifyApproval(
  { id: b.id, exp: b.exp, sig: b.sig },
  [$env.N8N_APPROVAL_SECRET, $env.N8N_APPROVAL_SECRET_PREVIOUS],
  Date.now(),
);
// Empty or missing means "send the stored draft as it is".
const draft = typeof b.draft === 'string' ? b.draft.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').trim() : '';
const DRAFT_MAX = 2000;
if (check.ok && draft.length > DRAFT_MAX) {
  return [{ json: { ok: false, reason: 'draft-too-long', id: '', draft: '', outcome: 'too-long' } }];
}
return [{ json: { ok: check.ok, reason: check.reason || '', id: check.id || '', draft: check.ok ? draft : '', outcome: check.ok ? 'verified' : 'invalid' } }];
