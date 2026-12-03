// Tail for the "Build reply mail" node. Runs after the pasted approvalLink.js.
// Input is the row "Claim" returned: the address and the draft the owner approved.
// The text part is the draft exactly as stored; the HTML part is the same words.
const row = $input.first().json;
const business = $env.INTAKE_BUSINESS_NAME || 'us';
return [{
  json: {
    to: row.email,
    subject: 'Your request to ' + business,
    text: row.draft_reply,
    html: mailShell(business, $env.INTAKE_BRAND_COLOR, mailTextToHtml(row.draft_reply), 'You can reply to this email to reach ' + business + '.', $env.INTAKE_LOGO_URL),
  },
}];
