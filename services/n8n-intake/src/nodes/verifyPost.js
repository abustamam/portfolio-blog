// Tail for the "Verify POST" node. Runs after the pasted approvalLink.js.
// Re-verifies signature and expiry; the claim query then re-checks the status.
const b = $input.first().json.body || {};
const check = verifyApproval(
  { id: b.id, exp: b.exp, sig: b.sig },
  [$env.N8N_APPROVAL_SECRET, $env.N8N_APPROVAL_SECRET_PREVIOUS],
  Date.now(),
);
return [{ json: { ok: check.ok, reason: check.reason || '', id: check.id || '', outcome: check.ok ? 'verified' : 'invalid' } }];
