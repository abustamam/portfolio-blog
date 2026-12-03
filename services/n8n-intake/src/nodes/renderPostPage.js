// Tail for the "Render POST page" node. Runs after the pasted approvalLink.js.
const outcome = ($input.first().json || {}).outcome || 'unavailable';
const pages = {
  sent: ['Sent', 'The reply was sent.', 200],
  'too-long': ['Not sent', 'The reply is longer than 2000 characters. Nothing was sent. Go back, shorten it, and send again.', 400],
  invalid: ['Link not valid', 'This link is invalid or has expired. Nothing was sent.', 400],
  unavailable: ['Not sent', 'This reply was already sent, or it cannot be sent from this link. Nothing more was sent.', 409],
  failed: ['Not sent', 'The mail server did not confirm the message, so it may or may not have been delivered. Check your sent mail before trying again; opening the link again and sending can deliver it twice.', 502],
};
const p = pages[outcome] || pages.unavailable;
return [{ json: { status: p[2], html: pageShell(p[0], '<h1>' + escapeHtml(p[0]) + '</h1><p>' + escapeHtml(p[1]) + '</p>') } }];
