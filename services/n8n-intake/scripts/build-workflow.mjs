// Builds a business's workflow from src/approvalLink.js, src/nodes/*.js and its
// config file (businesses/<slug>.json, checked by business-config.mjs).
// Run: bun services/n8n-intake/scripts/build-workflow.mjs [--business <file>] [--out <file>]
// With no arguments it builds businesses/bustamam-tech.json into
// workflows/intake.json; test/workflow.test.ts checks that committed JSON
// against a fresh build.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBusiness } from './business-config.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_BUSINESS = join(root, 'businesses/bustamam-tech.json');
const read = (p) => readFileSync(join(root, p), 'utf8');
export const MODULE_SOURCE = read('src/approvalLink.js');
const tail = (name) => read(`src/nodes/${name}.js`);
// Code nodes that use the signing module get it pasted verbatim, then their own tail.
const withModule = (name) => `${MODULE_SOURCE}\n${tail(name)}`;

const PG = { postgres: { id: 'intake-db', name: 'Intake DB' } };
const SMTP = { smtp: { id: 'intake-smtp', name: 'Intake SMTP' } };
// "Business Name" <address>, so inboxes show the business, not the mailbox name.
// The name is stripped of the characters that could end the quoted part or the header.
const FROM = String.raw`={{ $env.INTAKE_BUSINESS_NAME ? '"' + String($env.INTAKE_BUSINESS_NAME).replace(/["\\<>\r\n]/g, '') + '" <' + $env.INTAKE_FROM_EMAIL + '>' : $env.INTAKE_FROM_EMAIL }}`;
const OWNER = '={{ $env.INTAKE_OWNER_EMAIL }}';

export function buildWorkflow(cfg) {
  let y = 0;
  const nodes = [];
  const add = (name, type, typeVersion, position, parameters, extra = {}) => {
    nodes.push({ parameters, id: `n-${nodes.length + 1}`, name, type: `n8n-nodes-base.${type}`, typeVersion, position, ...extra });
  };
  const webhook = (name, method, path, position, id) =>
    add(name, 'webhook', 2, position, { httpMethod: method, path, responseMode: 'responseNode', options: {} }, { webhookId: id });
  const code = (name, position, jsCode) => add(name, 'code', 2, position, { jsCode });
  const iff = (name, position, expr) =>
    add(name, 'if', 2.2, position, {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{ id: 'c1', leftValue: `={{ ${expr} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and',
      },
      options: {},
    });
  const pg = (name, position, query, replacement, extra = {}) =>
    add(
      name,
      'postgres',
      2.5,
      position,
      { operation: 'executeQuery', query, options: replacement ? { queryReplacement: `={{ ${replacement} }}` } : {} },
      { credentials: PG, ...extra },
    );
  // With `html`, the mail goes out as both parts; clients that cannot show HTML use the text.
  const mail = (name, position, to, subject, text, replyTo, extra = {}, html = null) =>
    add(
      name,
      'emailSend',
      2.1,
      position,
      // appendAttribution defaults to true and adds "This email was sent automatically with n8n" to every mail.
      {
        fromEmail: FROM,
        toEmail: to,
        subject,
        emailFormat: html ? 'both' : 'text',
        text,
        ...(html ? { html } : {}),
        options: { appendAttribution: false, ...(replyTo ? { replyTo } : {}) },
      },
      { credentials: SMTP, ...extra },
    );
  const respondJson = (name, position, body, code) =>
    add(name, 'respondToWebhook', 1.4, position, { respondWith: 'json', responseBody: `={{ JSON.stringify(${body}) }}`, options: { responseCode: code } });
  const respondPage = (name, position) =>
    add(name, 'respondToWebhook', 1.4, position, {
      respondWith: 'text',
      responseBody: '={{ $json.html }}',
      options: {
        responseCode: '={{ $json.status }}',
        responseHeaders: {
          entries: [
            { name: 'Content-Type', value: 'text/html; charset=utf-8' },
            { name: 'Cache-Control', value: 'no-store' },
            { name: 'Referrer-Policy', value: 'no-referrer' },
            { name: 'X-Robots-Tag', value: 'noindex' },
          ],
        },
      },
    });

  // A. Intake: form post -> store -> sort -> tell the owner -> acknowledge the customer.
  webhook('Intake form', 'POST', 'intake', [0, 0], '6f1c6b0e-0a52-4f0e-9d0e-0b6a3b6e1a01');
  code('Validate', [220, 0], withModule('validate'));
  iff('Honeypot?', [440, 0], '$json.honeypot');
  respondJson('Respond fake success', [660, -140], '{ ok: true }', 200);
  iff('Valid?', [660, 0], '$json.valid');
  respondJson('Respond invalid', [880, -140], "{ ok: false, error: 'invalid', fields: $('Validate').first().json.errors }", 400);
  pg('Count this hour', [880, 0], "insert into intake_rate (hour, n) values (date_trunc('hour', now()), 1) on conflict (hour) do update set n = intake_rate.n + 1 returning n;", null);
  iff('Under cap?', [1100, 0], 'Number($json.n) <= Number($env.INTAKE_MAX_PER_HOUR || 30)');
  respondJson('Respond busy', [1320, -140], "{ ok: false, error: 'busy' }", 429);
  pg(
    'Store request',
    [1320, 0],
    "insert into intake_requests (id, name, email, message, vertical, business, source, status) values ($1, $2, $3, $4, nullif($5, ''), nullif($6, ''), $7, 'new') on conflict (id) do nothing;",
    "[ $('Validate').first().json.id, $('Validate').first().json.name, $('Validate').first().json.email, $('Validate').first().json.message, $('Validate').first().json.vertical, $('Validate').first().json.business, $('Validate').first().json.source ]",
  );
  respondJson('Reply OK', [1540, 0], '{ ok: true }', 200);
  // The prompt pack is data: JSON.stringify makes it a JS literal, never code.
  code('Build model request', [1760, 0], `const PACK = ${JSON.stringify(cfg.prompt)};\n${tail('buildModelRequest')}`);
  add(
    'Classify and draft',
    'httpRequest',
    4.2,
    [1980, 0],
    {
      method: 'POST',
      url: 'https://api.anthropic.com/v1/messages',
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: 'x-api-key', value: '={{ $env.INTAKE_ANTHROPIC_API_KEY }}' },
          { name: 'anthropic-version', value: '2023-06-01' },
          { name: 'content-type', value: 'application/json' },
        ],
      },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: '={{ JSON.stringify($json.modelRequest) }}',
      options: { timeout: 30000 },
    },
    { retryOnFail: true, maxTries: 2, waitBetweenTries: 3000, onError: 'continueRegularOutput' },
  );
  code('Parse model reply', [2200, 0], tail('parseModelReply'));
  pg(
    'Save classification',
    [2420, 0],
    "update intake_requests set summary = $2, priority = $3, draft_reply = $4, status = 'awaiting_approval' where id = $1 and status = 'new';",
    '[ $json.id, $json.summary, $json.priority, $json.draft ]',
  );
  code('Build mails', [2640, 0], withModule('buildMails'));
  mail('Mail owner', [2860, 0], OWNER, '={{ $json.ownerSubject }}', '={{ $json.ownerText }}', null, { onError: 'continueErrorOutput' }, '={{ $json.ownerHtml }}');
  iff('Key problem?', [3080, -160], "$('Parse model reply').first().json.keyProblem");
  // The customer note: on unless INTAKE_CUSTOMER_NOTE=off, and at most one per
  // address per day. The claim insert wins once per (address, day).
  iff('Note on?', [3080, 0], "($env.INTAKE_CUSTOMER_NOTE || 'on') !== 'off'");
  pg(
    'Claim note',
    [3300, 0],
    'insert into intake_note_sent (addr_hash, day) values (md5(lower($1)), current_date) on conflict do nothing returning day;',
    "[ $('Validate').first().json.email ]",
    { alwaysOutputData: true },
  );
  iff('First note today?', [3520, 0], '!!$json.day');
  mail(
    'Mail customer',
    [3740, 0],
    "={{ $('Build mails').first().json.ackTo }}",
    "={{ $('Build mails').first().json.ackSubject }}",
    "={{ $('Build mails').first().json.ackText }}",
    OWNER,
    { onError: 'continueErrorOutput' },
    "={{ $('Build mails').first().json.ackHtml }}",
  );

  // B. Approval page: GET only verifies and shows the draft.
  webhook('Approve link (GET)', 'GET', 'intake-approve', [0, 520], '6f1c6b0e-0a52-4f0e-9d0e-0b6a3b6e1a02');
  code('Verify GET', [220, 520], withModule('verifyGet'));
  iff('Link ok?', [440, 520], '$json.ok');
  pg(
    'Load request',
    [660, 520],
    'select id, name, email, summary, priority, draft_reply, status from intake_requests where id = $1;',
    '[ $json.id ]',
    { alwaysOutputData: true },
  );
  code('Render GET page', [880, 600], withModule('renderGetPage'));
  respondPage('Respond GET page', [1100, 600]);

  // C. Approval POST: the only path that sends the drafted reply.
  webhook('Approve (POST)', 'POST', 'intake-approve', [0, 900], '6f1c6b0e-0a52-4f0e-9d0e-0b6a3b6e1a03');
  code('Verify POST', [220, 900], withModule('verifyPost'));
  iff('Signed?', [440, 900], '$json.ok');
  pg(
    'Claim',
    [660, 900],
    // $2 is the owner's edited draft, or '' to send the stored one. The edit is
    // saved in the same statement that claims the row, so what is stored is what is sent.
    "update intake_requests set status = 'sending', approved_at = now(), draft_reply = coalesce(nullif($2, ''), draft_reply) where id = $1 and status = 'awaiting_approval' and coalesce(nullif($2, ''), draft_reply, '') <> '' returning id, email, draft_reply;",
    '[ $json.id, $json.draft ]',
    { alwaysOutputData: true },
  );
  iff('Claimed?', [880, 900], '!!$json.id');
  // Between the claim and the send, so a failure here must release the claim
  // the same way a failed send does: its error output goes to "Release claim".
  add('Build reply mail', 'code', 2, [1000, 720], { jsCode: withModule('buildReplyMail') }, { onError: 'continueErrorOutput' });
  mail('Send approved reply', [1100, 840], '={{ $json.to }}', '={{ $json.subject }}', '={{ $json.text }}', OWNER, { onError: 'continueErrorOutput' }, '={{ $json.html }}');
  pg(
    'Mark sent',
    [1320, 800],
    "update intake_requests set status = 'sent', sent_at = now() where id = $1 and status = 'sending' returning id, 'sent'::text as outcome;",
    "[ $('Claim').first().json.id ]",
  );
  pg(
    'Release claim',
    [1320, 980],
    "update intake_requests set status = 'awaiting_approval', approved_at = null where id = $1 and status = 'sending' returning id, 'failed'::text as outcome;",
    "[ $('Claim').first().json.id ]",
  );
  code('Render POST page', [1540, 900], withModule('renderPostPage'));
  respondPage('Respond POST page', [1760, 900]);

  // D. Next-morning reminder, 08:00 in the workflow timezone.
  add('Every morning', 'scheduleTrigger', 1.2, [0, 1300], { rule: { interval: [{ field: 'cronExpression', expression: `0 ${cfg.reminderHour} * * *` }] } });
  pg(
    'Find unsent',
    [220, 1300],
    "select id, name, summary, priority from intake_requests where status = 'awaiting_approval' and reminded_at is null and created_at < now() - interval '4 hours' order by created_at;",
    null,
    { alwaysOutputData: true },
  );
  code('Build reminder', [440, 1300], withModule('buildReminder'));
  iff('Any unsent?', [660, 1300], '$json.send');
  mail('Mail reminder', [880, 1240], OWNER, '={{ $json.subject }}', '={{ $json.text }}', null, { onError: 'continueErrorOutput' });
  pg(
    'Mark reminded',
    [1100, 1240],
    'update intake_requests set reminded_at = now() where id = any(string_to_array($1, \',\'));',
    "[ $('Build reminder').first().json.ids ]",
    { alwaysOutputData: true },
  );
  // Retention: the workflow role cannot delete rows; intake_purge() (schema
  // migration 002) can, and only rows older than the given number of days.
  pg('Purge old', [1320, 1300], 'select * from intake_purge($1::int);', '[ Number($env.INTAKE_RETENTION_DAYS || 90) ]', { alwaysOutputData: true });
  // The heartbeat is the last step, so a missing ping means this run failed
  // somewhere: reminder mail, database or n8n itself.
  iff('Heartbeat set?', [1540, 1300], "/^https?:\\/\\//.test(String($env.INTAKE_HEARTBEAT_URL || ''))");
  add('Ping heartbeat', 'httpRequest', 4.2, [1760, 1300], { method: 'GET', url: '={{ $env.INTAKE_HEARTBEAT_URL }}', options: { timeout: 10000 } }, { onError: 'continueRegularOutput' });

  // E. Bounce and complaint reports from the mail provider.
  webhook('Bounce report', 'POST', 'intake-bounce', [0, 1700], '6f1c6b0e-0a52-4f0e-9d0e-0b6a3b6e1a04');
  code('Verify bounce', [220, 1700], tail('verifyBounce'));
  respondJson('Respond bounce', [440, 1700], "{ ok: $('Verify bounce').first().json.status === 200 }", "={{ $('Verify bounce').first().json.status }}");
  iff('Bounce ok?', [660, 1700], "$('Verify bounce').first().json.ok");
  iff('Mail owner about it?', [880, 1640], "$('Verify bounce').first().json.mailOwner");
  mail('Mail bounce alert', [1100, 1640], OWNER, "={{ $('Verify bounce').first().json.subject }}", "={{ $('Verify bounce').first().json.text }}", null, { onError: 'continueErrorOutput' });

  // F. Failure alerts go to the uptime monitor's /fail URL, not by mail: the
  // mail may be what is broken. One small node per source names what failed.
  const ALERTS = ['Mail owner', 'Mail customer', 'Mail reminder', 'Mail bounce alert', 'Key problem?', 'Bounce ok?'];
  ALERTS.forEach((from, i) => code(`Alert: ${from}`, [1980, 1900 + i * 140], `const ALERT_FROM = ${JSON.stringify(from)};\n${tail('buildAlert')}`));
  iff('Alert configured?', [2200, 2200], '$json.configured');
  add(
    'Ping failure',
    'httpRequest',
    4.2,
    [2420, 2200],
    { method: 'POST', url: '={{ $json.url }}', sendBody: true, contentType: 'raw', rawContentType: 'text/plain', body: '={{ $json.text }}', options: { timeout: 10000 } },
    { onError: 'continueRegularOutput' },
  );

  const link = (from, ...outs) => [from, outs];
  const edges = [
    link('Intake form', ['Validate']),
    link('Validate', ['Honeypot?']),
    link('Honeypot?', ['Respond fake success'], ['Valid?']),
    link('Valid?', ['Count this hour'], ['Respond invalid']),
    link('Count this hour', ['Under cap?']),
    link('Under cap?', ['Store request'], ['Respond busy']),
    link('Store request', ['Reply OK']),
    link('Reply OK', ['Build model request']),
    link('Build model request', ['Classify and draft']),
    link('Classify and draft', ['Parse model reply']),
    link('Parse model reply', ['Save classification']),
    link('Save classification', ['Build mails']),
    link('Build mails', ['Mail owner']),
    link('Mail owner', ['Note on?', 'Key problem?'], ['Alert: Mail owner']),
    link('Key problem?', ['Alert: Key problem?']),
    link('Note on?', ['Claim note']),
    link('Claim note', ['First note today?']),
    link('First note today?', ['Mail customer']),
    link('Mail customer', [], ['Alert: Mail customer']),
    link('Approve link (GET)', ['Verify GET']),
    link('Verify GET', ['Link ok?']),
    link('Link ok?', ['Load request'], ['Render GET page']),
    link('Load request', ['Render GET page']),
    link('Render GET page', ['Respond GET page']),
    link('Approve (POST)', ['Verify POST']),
    link('Verify POST', ['Signed?']),
    link('Signed?', ['Claim'], ['Render POST page']),
    link('Claim', ['Claimed?']),
    link('Claimed?', ['Build reply mail'], ['Render POST page']),
    link('Build reply mail', ['Send approved reply'], ['Release claim']),
    link('Send approved reply', ['Mark sent'], ['Release claim']),
    link('Mark sent', ['Render POST page']),
    link('Release claim', ['Render POST page']),
    link('Render POST page', ['Respond POST page']),
    link('Every morning', ['Find unsent']),
    link('Find unsent', ['Build reminder']),
    link('Build reminder', ['Any unsent?']),
    link('Any unsent?', ['Mail reminder'], ['Purge old']),
    link('Mail reminder', ['Mark reminded'], ['Alert: Mail reminder']),
    link('Mark reminded', ['Purge old']),
    link('Purge old', ['Heartbeat set?']),
    link('Heartbeat set?', ['Ping heartbeat']),
    link('Bounce report', ['Verify bounce']),
    link('Verify bounce', ['Respond bounce']),
    link('Respond bounce', ['Bounce ok?']),
    link('Bounce ok?', ['Mail owner about it?', 'Alert: Bounce ok?']),
    link('Mail owner about it?', ['Mail bounce alert']),
    link('Mail bounce alert', [], ['Alert: Mail bounce alert']),
    ...ALERTS.map((from) => link(`Alert: ${from}`, ['Alert configured?'])),
    link('Alert configured?', ['Ping failure']),
  ];
  const connections = {};
  for (const [from, outs] of edges) {
    connections[from] = { main: outs.map((o) => o.map((node) => ({ node, type: 'main', index: 0 }))) };
  }

  const workflow = {
    // Fixed id: `n8n import:workflow` then updates this workflow in place. Without
    // one, every re-import adds a copy whose webhooks collide with the first.
    id: 'intakeWorkflow01',
    name: 'Intake: sort, notify, approve, remind',
    nodes,
    connections,
    active: false,
    settings: { executionOrder: 'v1', timezone: cfg.timeZone, saveDataSuccessExecution: 'none', saveDataErrorExecution: 'all', saveExecutionProgress: false },
    pinData: {},
    tags: [],
  };
  return workflow;
}

export const workflow = buildWorkflow(loadBusiness(DEFAULT_BUSINESS));

if (import.meta.main) {
  const arg = (flag) => {
    const i = process.argv.indexOf(flag);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const businessFile = arg('--business') ? resolve(arg('--business')) : DEFAULT_BUSINESS;
  const out = arg('--out') ? resolve(arg('--out')) : join(root, 'workflows/intake.json');
  const wf = buildWorkflow(loadBusiness(businessFile));
  writeFileSync(out, JSON.stringify(wf, null, 2) + '\n');
  console.log(`wrote ${out}: ${wf.nodes.length} nodes`);
}
