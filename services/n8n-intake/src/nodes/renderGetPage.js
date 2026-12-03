// Tail for the "Render GET page" node. Runs after the pasted approvalLink.js.
const v = $('Verify GET').first().json;
const row = $input.first().json || {};
const text = (title, msg, status) => ({ json: { status, html: pageShell(title, '<h1>' + escapeHtml(title) + '</h1><p>' + escapeHtml(msg) + '</p>') } });
if (!v.ok) return [text('Link not valid', 'This link is invalid or has expired. Nothing was sent. Use a newer link from your inbox.', 400)];
if (!row.id) return [text('Not found', 'No request matches this link. Nothing was sent.', 404)];
if (row.status === 'sent') return [text('Already sent', 'This reply was already sent. Nothing more was sent.', 200)];
if (row.status === 'sending') return [text('Sending', 'This reply is being sent right now.', 200)];
if (row.status !== 'awaiting_approval') return [text('Not ready', 'This request has no draft yet. Try again in a minute.', 409)];
const body =
  '<h1>Send this reply?</h1>' +
  '<p><strong>To:</strong> ' + escapeHtml(row.name) + ' &lt;' + escapeHtml(row.email) + '&gt;<br>' +
  '<strong>Priority:</strong> ' + escapeHtml(row.priority) + '<br>' +
  '<strong>Summary:</strong> ' + escapeHtml(row.summary) + '</p>' +
  '<form method="post" action="/api/intake/approve">' +
  '<label for="draft"><strong>Reply</strong> (edit it if you like; what is in this box is what gets sent)</label>' +
  '<textarea id="draft" name="draft" rows="12" maxlength="2000" required>' + escapeHtml(row.draft_reply) + '</textarea>' +
  '<input type="hidden" name="id" value="' + escapeHtml(v.id) + '">' +
  '<input type="hidden" name="exp" value="' + escapeHtml(v.exp) + '">' +
  '<input type="hidden" name="sig" value="' + escapeHtml(v.sig) + '">' +
  '<button type="submit">Send this reply</button></form>' +
  '<p>Nothing has been sent yet. Close this page to leave it unsent; edits are kept only if you send.</p>';
return [{ json: { status: 200, html: pageShell('Send this reply?', body) } }];
