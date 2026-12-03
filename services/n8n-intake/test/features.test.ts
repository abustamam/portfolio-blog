// #194 features: customer-note limit and switch, owner-edited drafts, retention,
// heartbeat, failure alerts and bounce reports. Code nodes run the way n8n runs
// them; wiring is read from the committed workflow.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const wf = JSON.parse(readFileSync(join(root, 'workflows/intake.json'), 'utf8'));
const node = (name: string) => {
  const n = wf.nodes.find((x: any) => x.name === name);
  if (!n) throw new Error(`no node ${name}`);
  return n;
};
const outs = (from: string, index = 0): string[] => (wf.connections[from]?.main[index] ?? []).map((e: any) => e.node);
const parents = (target: string) =>
  Object.entries(wf.connections as Record<string, any>)
    .filter(([, c]) => c.main.some((o: any[]) => o.some((e) => e.node === target)))
    .map(([from]) => from)
    .sort();

function run(name: string, input: unknown, env: Record<string, string> = {}, upstream: Record<string, unknown> = {}, all?: unknown[]) {
  const items = all ?? [input];
  const $input = { first: () => ({ json: items[0] }), all: () => items.map((json) => ({ json })) };
  const $ = (n: string) => ({ first: () => ({ json: upstream[n] }) });
  return new Function('$input', '$env', '$', 'require', node(name).parameters.jsCode)($input, env, $, require)[0].json;
}
// n8n If nodes hold a `={{ expr }}` condition; evaluate it with the given scope.
function cond(name: string, scope: { $env?: Record<string, string>; $json?: unknown; up?: Record<string, unknown> }) {
  const expr = node(name).parameters.conditions.conditions[0].leftValue.replace(/^=\{\{\s*/, '').replace(/\s*\}\}$/, '');
  const $ = (n: string) => ({ first: () => ({ json: scope.up?.[n] }) });
  return new Function('$env', '$json', '$', `return (${expr});`)(scope.$env ?? {}, scope.$json ?? {}, $);
}

describe('customer note: switch and one per address per day', () => {
  test('after the owner mail, the note path starts at Note on?', () => {
    expect(outs('Mail owner')).toContain('Note on?');
    expect(outs('Note on?')).toEqual(['Claim note']);
    expect(outs('Claim note')).toEqual(['First note today?']);
    expect(outs('First note today?')).toEqual(['Mail customer']);
    expect(parents('Mail customer')).toEqual(['First note today?']);
  });
  test('the switch is on by default and off only for "off"', () => {
    expect(cond('Note on?', { $env: {} })).toBe(true);
    expect(cond('Note on?', { $env: { INTAKE_CUSTOMER_NOTE: 'on' } })).toBe(true);
    expect(cond('Note on?', { $env: { INTAKE_CUSTOMER_NOTE: 'off' } })).toBe(false);
  });
  test('the claim is an insert that returns a row only the first time per day', () => {
    const n = node('Claim note');
    expect(n.parameters.query).toContain('insert into intake_note_sent');
    expect(n.parameters.query).toContain('md5(lower($1)), current_date');
    expect(n.parameters.query).toContain('on conflict do nothing returning day');
    expect(n.alwaysOutputData).toBe(true);
    expect(cond('First note today?', { $json: { day: '2026-12-03' } })).toBe(true);
    // A lost claim outputs one empty item (alwaysOutputData).
    expect(cond('First note today?', { $json: {} })).toBe(false);
  });
});

describe('owner can edit the draft', () => {
  const SECRET = 'test-secret-not-real-0123456789';
  const mod = new Function('require', `${readFileSync(join(root, 'src/approvalLink.js'), 'utf8')}\nreturn { createApprovalLink };`)(require);
  const l = mod.createApprovalLink('https://example.com', SECRET, 'a'.repeat(32), Date.now());
  const post = (draft?: unknown) => run('Verify POST', { body: { id: l.id, exp: String(l.exp), sig: l.sig, ...(draft === undefined ? {} : { draft }) } }, { N8N_APPROVAL_SECRET: SECRET });

  test('the GET page puts the draft in an editable, escaped textarea', () => {
    const html = run(
      'Render GET page',
      { id: 'a'.repeat(32), name: 'Ada', email: 'ada@example.com', summary: 's', priority: 'normal', draft_reply: 'Hi </textarea><script>x</script>', status: 'awaiting_approval' },
      {},
      { 'Verify GET': { ok: true, id: l.id, exp: String(l.exp), sig: l.sig } },
    ).html as string;
    expect(html).toContain('<textarea id="draft" name="draft" rows="12" maxlength="2000" required>Hi &lt;/textarea&gt;&lt;script&gt;');
    expect(html).not.toContain('<script>x');
  });
  test('an edited draft is passed on, trimmed, with line ends normalized', () => {
    expect(post('  Hi Ada,\r\n\r\nSee you Tuesday.  ').draft).toBe('Hi Ada,\n\nSee you Tuesday.');
  });
  test('a missing or blank draft means "send the stored one"', () => {
    expect(post().draft).toBe('');
    expect(post('   ').draft).toBe('');
    expect(post().ok).toBe(true);
  });
  test('a draft over 2000 characters sends nothing and says why', () => {
    const r = post('x'.repeat(2001));
    expect(r.ok).toBe(false);
    expect(r.outcome).toBe('too-long');
    expect(run('Render POST page', r).html).toContain('longer than 2000 characters');
    expect(post('x'.repeat(2000)).ok).toBe(true);
  });
  test('a bad signature never passes a draft along', () => {
    const r = run('Verify POST', { body: { id: l.id, exp: String(l.exp), sig: 'f'.repeat(64), draft: 'Hi' } }, { N8N_APPROVAL_SECRET: SECRET });
    expect(r.ok).toBe(false);
    expect(r.draft).toBe('');
  });
  test('the claim saves the edit in the same statement, and only on a winning claim', () => {
    const c = node('Claim');
    expect(c.parameters.query).toContain("draft_reply = coalesce(nullif($2, ''), draft_reply)");
    expect(c.parameters.query).toContain("where id = $1 and status = 'awaiting_approval'");
    expect(c.parameters.options.queryReplacement).toBe('={{ [ $json.id, $json.draft ] }}');
  });
  test('the approval route allows a body big enough for an edited draft', () => {
    const caddy = readFileSync(join(root, 'Caddyfile.n8n'), 'utf8');
    const block = caddy.slice(caddy.indexOf('handle @intake_approve'));
    expect(block).toMatch(/max_size 32KB/);
  });
});

describe('retention', () => {
  const sql = readFileSync(join(root, 'migrations/002-note-limit-and-retention.sql'), 'utf8');
  test('the morning run purges with the configured days, default 90', () => {
    const p = node('Purge old');
    expect(p.parameters.query).toBe('select * from intake_purge($1::int);');
    expect(p.parameters.options.queryReplacement).toBe('={{ [ Number($env.INTAKE_RETENTION_DAYS || 90) ] }}');
  });
  test('the purge function refuses fewer than 7 days and is the only delete grant', () => {
    expect(sql).toContain('if keep_days is null or keep_days < 7 then');
    expect(sql).toContain('security definer');
    expect(sql).toContain('set search_path = public, pg_temp');
    expect(sql).toContain('grant execute on function intake_purge(int) to n8n_intake;');
    expect(sql).not.toMatch(/^grant[^;]*\bdelete\b/im);
    const schema = readFileSync(join(root, 'schema.sql'), 'utf8');
    expect(schema).not.toMatch(/^grant[^;]*\bdelete\b/im);
  });
  test('the purge runs after the reminder, whether or not there was one', () => {
    expect(outs('Any unsent?', 0)).toEqual(['Mail reminder']);
    expect(outs('Any unsent?', 1)).toEqual(['Purge old']);
    expect(outs('Mark reminded')).toEqual(['Purge old']);
  });
});

describe('heartbeat and alerts', () => {
  test('the heartbeat is the last step of the morning run', () => {
    expect(outs('Purge old')).toEqual(['Heartbeat set?']);
    expect(outs('Heartbeat set?')).toEqual(['Ping heartbeat']);
    expect(node('Ping heartbeat').parameters.url).toBe('={{ $env.INTAKE_HEARTBEAT_URL }}');
    expect(cond('Heartbeat set?', { $env: {} })).toBe(false);
    expect(cond('Heartbeat set?', { $env: { INTAKE_HEARTBEAT_URL: 'https://hc-ping.com/abc' } })).toBe(true);
  });
  test('an empty "Find unsent" sends no reminder but still reaches the heartbeat', () => {
    expect(node('Find unsent').alwaysOutputData).toBe(true);
    const r = run('Build reminder', {}, { INTAKE_PUBLIC_BASE_URL: 'https://example.com', N8N_APPROVAL_SECRET: 'x'.repeat(32) }, {}, [{}]);
    expect(r.send).toBe(false);
  });
  test('every mail node sends its error output to an alert', () => {
    for (const m of ['Mail owner', 'Mail customer', 'Mail reminder', 'Mail bounce alert']) {
      expect(node(m).onError).toBe('continueErrorOutput');
      expect(outs(m, 1)).toEqual([`Alert: ${m}`]);
    }
  });
  test('the approved reply keeps its own error path (release the claim)', () => {
    expect(outs('Send approved reply', 1)).toEqual(['Release claim']);
    // The node that shapes the reply sits between the claim and the send: if it
    // fails, the claim must be released the same way.
    expect(node('Build reply mail').onError).toBe('continueErrorOutput');
    expect(outs('Build reply mail', 0)).toEqual(['Send approved reply']);
    expect(outs('Build reply mail', 1)).toEqual(['Release claim']);
  });
  test('each alert names its source, carries no customer data, and posts to /fail', () => {
    const r = run('Alert: Mail customer', {}, { INTAKE_HEARTBEAT_URL: 'https://hc-ping.com/abc/', INTAKE_BUSINESS_NAME: 'Acme' });
    expect(r).toEqual({ configured: true, url: 'https://hc-ping.com/abc/fail', text: '[Acme] The customer acknowledgement could not be sent (SMTP error).' });
    expect(run('Alert: Mail owner', {}, {}).configured).toBe(false);
    expect(parents('Alert configured?').length).toBe(6);
    expect(outs('Alert configured?')).toEqual(['Ping failure']);
  });
});

describe('model key problems', () => {
  const up = { Validate: { id: 'a'.repeat(32), name: 'Ada', message: 'Hello' } };
  test.each([
    ['a 401', { error: { message: '401 - {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}' } }],
    ['a 403', { error: { message: 'Forbidden - perhaps check your credentials? 403' } }],
    ['no credit', { error: { message: '400 - Your credit balance is too low to access the Anthropic API.' } }],
  ])('%s is a key problem', (_l, input) => {
    expect(run('Parse model reply', input, {}, up).keyProblem).toBe(true);
  });
  test('a timeout or a good reply is not', () => {
    expect(run('Parse model reply', { error: { message: 'timeout of 30000ms exceeded' } }, {}, up).keyProblem).toBe(false);
    const good = { content: [{ type: 'text', text: '{"summary":"s","priority":"low","draft_reply":"Hi"}' }] };
    expect(run('Parse model reply', good, {}, up).keyProblem).toBe(false);
  });
  test('a key problem tags the owner mail and raises an alert', () => {
    const r = run('Build mails', {}, { INTAKE_PUBLIC_BASE_URL: 'https://example.com', N8N_APPROVAL_SECRET: 'x'.repeat(32) }, {
      Validate: { id: 'a'.repeat(32), name: 'Ada', email: 'ada@example.com', message: 'Hello', source: 'site' },
      'Parse model reply': { priority: 'normal', summary: 'Hello', draft: 'Hi', modelOk: false, keyProblem: true },
    });
    expect(r.ownerSubject).toStartWith('[model key problem] ');
    expect(r.ownerText).toContain('ACTION NEEDED');
    expect(outs('Key problem?')).toEqual(['Alert: Key problem?']);
    expect(cond('Key problem?', { up: { 'Parse model reply': { keyProblem: true } } })).toBe(true);
  });
});

describe('bounce reports', () => {
  const TOKEN = 't'.repeat(40);
  const env = { INTAKE_BOUNCE_TOKEN: TOKEN, INTAKE_OWNER_EMAIL: 'owner@example.com' };
  const event = (type: string, to: unknown = ['ada@example.com'], subject = 'We got your request') => ({ type, data: { to, subject, bounce: { message: 'Mailbox does not exist' } } });
  const hit = (body: unknown, token = TOKEN, e: Record<string, string> = env) => run('Verify bounce', { query: { token }, body }, e);

  test('a bounce with the right token alerts and mails the owner', () => {
    const r = hit(event('email.bounced'));
    expect(r).toMatchObject({ ok: true, status: 200, mailOwner: true, subject: 'Mail bounce: ada@example.com' });
    expect(r.text).toContain('Reason: Mailbox does not exist');
  });
  test('a complaint alerts too', () => {
    expect(hit(event('email.complained')).ok).toBe(true);
  });
  test('a wrong or missing token gets 401 and no alert', () => {
    expect(hit(event('email.bounced'), 'x'.repeat(40))).toMatchObject({ ok: false, status: 401 });
    expect(run('Verify bounce', { query: {}, body: event('email.bounced') }, env)).toMatchObject({ ok: false, status: 401 });
  });
  test('a short configured token is refused, so an unset token never matches an empty one', () => {
    expect(hit(event('email.bounced'), '', { ...env, INTAKE_BOUNCE_TOKEN: '' }).status).toBe(401);
    expect(hit(event('email.bounced'), 'short', { ...env, INTAKE_BOUNCE_TOKEN: 'short' }).status).toBe(401);
  });
  test('other events are acknowledged without an alert', () => {
    expect(hit(event('email.delivered'))).toMatchObject({ ok: false, status: 200 });
  });
  test('a bounce of mail to the owner, or of a bounce alert, does not mail the owner again', () => {
    expect(hit(event('email.bounced', ['Owner@Example.com'])).mailOwner).toBe(false);
    expect(hit(event('email.bounced', ['ada@example.com'], 'Mail bounce: someone@example.com')).mailOwner).toBe(false);
  });
  test('untrusted fields are cut to one line', () => {
    const r = hit(event('email.bounced', ['ada@example.com\nBcc: x@example.com'], 'Hi\r\nthere'));
    expect(r.subject).not.toMatch(/[\r\n]/);
    expect(r.text).toContain('Subject: Hi there');
  });
  test('wiring: respond first, then alert; the owner mail is behind the loop guard', () => {
    expect(outs('Verify bounce')).toEqual(['Respond bounce']);
    expect(outs('Respond bounce')).toEqual(['Bounce ok?']);
    expect(outs('Bounce ok?').sort()).toEqual(['Alert: Bounce ok?', 'Mail owner about it?']);
    expect(parents('Mail bounce alert')).toEqual(['Mail owner about it?']);
    expect(node('Bounce report').parameters.path).toBe('intake-bounce');
    expect(node('Bounce report').parameters.httpMethod).toBe('POST');
  });
});
