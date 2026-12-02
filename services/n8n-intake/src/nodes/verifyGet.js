// Tail for the "Verify GET" node. Runs after the pasted approvalLink.js.
// Opening a link only verifies it. It never sends.
const q = $input.first().json.query || {};
const check = verifyApproval(
  { id: q.id, exp: q.exp, sig: q.sig },
  [$env.N8N_APPROVAL_SECRET, $env.N8N_APPROVAL_SECRET_PREVIOUS],
  Date.now(),
);
return [{ json: { ok: check.ok, reason: check.reason || '', id: check.id || '', exp: q.exp || '', sig: q.sig || '' } }];
