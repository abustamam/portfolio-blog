import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODULE_SOURCE, workflow as generated } from '../scripts/build-workflow.mjs';

const root = join(import.meta.dir, '..');
const raw = readFileSync(join(root, 'workflows/intake.json'), 'utf8');
const wf = JSON.parse(raw);
const SOURCE = readFileSync(join(root, 'src/approvalLink.js'), 'utf8');

type Node = { name: string; type: string; parameters: Record<string, any>; credentials?: Record<string, unknown> };
const nodes: Node[] = wf.nodes;
const byName = (n: string) => nodes.find((x) => x.name === n)!;
const codeNodes = nodes.filter((n) => n.type === 'n8n-nodes-base.code');

// These Code nodes use the signing module. Each must start with its text, verbatim.
const USES_MODULE = ['Validate', 'Build mails', 'Verify GET', 'Render GET page', 'Verify POST', 'Render POST page', 'Build reminder', 'Build reply mail'];

describe('Code nodes embed the module source', () => {
  test('the generator reads the same file as this test', () => {
    expect(MODULE_SOURCE).toBe(SOURCE);
  });

  for (const name of USES_MODULE) {
    test(`${name} starts with src/approvalLink.js verbatim`, () => {
      expect(byName(name).parameters.jsCode.startsWith(`${SOURCE}\n`)).toBe(true);
    });
  }

  test('no other Code node carries a partial copy of the module', () => {
    for (const n of codeNodes.filter((c) => !USES_MODULE.includes(c.name))) {
      expect(n.parameters.jsCode).not.toContain('function signApproval');
    }
  });

  test('the committed JSON equals a fresh build', () => {
    expect(wf).toEqual(JSON.parse(JSON.stringify(generated)));
  });
});

describe('workflow shape', () => {
  test('is inactive on export and uses the Los Angeles timezone', () => {
    expect(wf.active).toBe(false);
    expect(wf.settings.timezone).toBe('America/Los_Angeles');
  });

  test('the reminder runs at a fixed morning hour', () => {
    const rule = byName('Every morning').parameters.rule.interval[0];
    expect(rule.expression).toBe('0 8 * * *');
    // The option is named `cronExpression`. n8n 2.47.7 accepts any other value
    // (it shipped as `cron`), registers no schedule and logs nothing.
    expect(rule.field).toBe('cronExpression');
  });

  test('no mail carries the n8n footer', () => {
    // emailSend appends "This email was sent automatically with n8n" unless told not to.
    const mails = nodes.filter((n) => n.type === 'n8n-nodes-base.emailSend');
    expect(mails.length).toBe(5);
    for (const n of mails) expect(n.parameters.options.appendAttribution).toBe(false);
  });

  test('the export has a fixed id, so a re-import updates in place', () => {
    expect(wf.id).toBe('intakeWorkflow01');
  });

  test('the only POST that sends is behind Signed? and Claimed?', () => {
    const sends = nodes.filter((n) => n.type === 'n8n-nodes-base.emailSend').map((n) => n.name);
    expect(sends.sort()).toEqual(['Mail bounce alert', 'Mail customer', 'Mail owner', 'Mail reminder', 'Send approved reply']);
    // Walk back from the approved-reply mail: its only ancestors are the POST webhook path.
    const parents = (target: string) =>
      Object.entries(wf.connections as Record<string, any>)
        .filter(([, c]) => c.main.some((o: any[]) => o.some((e) => e.node === target)))
        .map(([from]) => from);
    // "Build reply mail" only shapes the mail; it sits after the claim, so the chain is unbroken.
    expect(parents('Send approved reply')).toEqual(['Build reply mail']);
    expect(parents('Build reply mail')).toEqual(['Claimed?']);
    expect(parents('Claimed?')).toEqual(['Claim']);
    expect(parents('Claim')).toEqual(['Signed?']);
    expect(parents('Signed?')).toEqual(['Verify POST']);
    expect(parents('Verify POST')).toEqual(['Approve (POST)']);
  });

  test('the GET path has no mail or write node', () => {
    const getPath = ['Approve link (GET)', 'Verify GET', 'Link ok?', 'Load request', 'Render GET page', 'Respond GET page'];
    for (const n of getPath) expect(byName(n).type).not.toBe('n8n-nodes-base.emailSend');
    expect(byName('Load request').parameters.query.trimStart().toLowerCase()).toStartWith('select');
  });

  test('the claim is conditional on status, so approval is idempotent', () => {
    const q = byName('Claim').parameters.query as string;
    expect(q).toContain("where id = $1 and status = 'awaiting_approval'");
    expect(q).toContain("set status = 'sending'");
  });

  test('the approval webhooks are GET and POST on one path', () => {
    expect(byName('Approve link (GET)').parameters.httpMethod).toBe('GET');
    expect(byName('Approve (POST)').parameters.httpMethod).toBe('POST');
    expect(byName('Approve link (GET)').parameters.path).toBe('intake-approve');
    expect(byName('Approve (POST)').parameters.path).toBe('intake-approve');
  });

  test('the honeypot check is the first branch after Validate, and the fake success stores nothing', () => {
    expect(wf.connections['Validate'].main[0][0].node).toBe('Honeypot?');
    expect(wf.connections['Honeypot?'].main[0][0].node).toBe('Respond fake success');
    expect(wf.connections['Respond fake success']).toBeUndefined();
    expect(byName('Validate').parameters.jsCode).toContain('body.website');
  });

  test('every Postgres write on the intake path is reached only after Valid? and Under cap?', () => {
    expect(wf.connections['Valid?'].main[0][0].node).toBe('Count this hour');
    expect(wf.connections['Under cap?'].main[0][0].node).toBe('Store request');
  });
});

// ---- secrets and personal data ----
const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const SECRET_PATTERNS: [string, RegExp][] = [
  ['Anthropic/OpenAI style key', /sk-[A-Za-z0-9_-]{8,}/],
  ['Slack token', /xox[abprs]-[A-Za-z0-9-]{8,}/],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{20,}/],
  ['AWS key id', /AKIA[0-9A-Z]{16}/],
  ['Bearer token', /bearer\s+[A-Za-z0-9._~+/=-]{8,}/i],
  ['JWT', /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./],
  ['password word', /password/i],
  ['Authorization header', /authorization/i],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['long hex literal', /\b[0-9a-f]{40,}\b/i],
  ['IPv4 address', /\b(?:\d{1,3}\.){3}\d{1,3}\b/],
  ['old demo host', /n8n\.cloud/i],
];

function scan(text: string) {
  const hits: string[] = [];
  for (const [label, re] of SECRET_PATTERNS) if (re.test(text)) hits.push(label);
  for (const m of text.match(ADDRESS) ?? []) {
    if (!/@example\.com$/i.test(m)) hits.push(`address ${m}`);
  }
  return hits;
}

describe('storing business and source', () => {
  const store = wf.nodes.find((n: any) => n.name === 'Store request');
  test('the insert names both columns and passes both values', () => {
    expect(store.parameters.query).toContain('business, source');
    expect(store.parameters.options.queryReplacement).toContain('.business');
    expect(store.parameters.options.queryReplacement).toContain('.source');
  });
  test('schema.sql adds both columns nullable and idempotently', () => {
    const sql = readFileSync(join(import.meta.dir, '../schema.sql'), 'utf8');
    expect(sql).toMatch(/alter table intake_requests add column if not exists business text(?! not null)/);
    expect(sql).toMatch(/alter table intake_requests add column if not exists source text(?! not null)/);
  });
});

describe('no secrets or personal data in the export', () => {
  test('the scan finds nothing in intake.json', () => {
    expect(scan(raw)).toEqual([]);
  });

  test('the scan itself bites on seeded bad values', () => {
    expect(scan('key sk-ant-api03-abcdefghijklmnop')).not.toEqual([]);
    expect(scan('a someone@mail.invalid address')).toEqual(['address someone@mail.invalid']);
    expect(scan('fine@example.com')).toEqual([]);
    expect(scan('"password": "x"')).not.toEqual([]);
    expect(scan('Bearer abcdefgh12345678')).not.toEqual([]);
    expect(scan('connect 10.0.0.5')).not.toEqual([]);
  });

  test('every credentials entry is a name reference only', () => {
    const withCreds = nodes.filter((n) => n.credentials);
    expect(withCreds.length).toBeGreaterThan(0);
    for (const n of withCreds) {
      for (const [type, ref] of Object.entries(n.credentials!)) {
        expect(['postgres', 'smtp']).toContain(type);
        const r = ref as Record<string, unknown>;
        expect(Object.keys(r).sort()).toEqual(['id', 'name']);
        expect(String(r.id)).toMatch(/^[a-z][a-z0-9-]{2,30}$/);
        expect(String(r.name)).toMatch(/^[A-Za-z ]{3,30}$/);
      }
    }
  });

  test('addresses, base URL, key and model come from the environment', () => {
    expect(byName('Mail owner').parameters.toEmail).toBe('={{ $env.INTAKE_OWNER_EMAIL }}');
    // The sender is built from the environment too; test/mail.test.ts evaluates it.
    for (const n of nodes.filter((x) => x.type === 'n8n-nodes-base.emailSend')) {
      expect(n.parameters.fromEmail).toContain('$env.INTAKE_FROM_EMAIL');
      expect(n.parameters.fromEmail).not.toMatch(/@[a-z0-9-]+\./i);
    }
    const http = byName('Classify and draft').parameters;
    const keyHeader = http.headerParameters.parameters.find((h: { name: string }) => h.name === 'x-api-key');
    expect(keyHeader.value).toBe('={{ $env.INTAKE_ANTHROPIC_API_KEY }}');
    expect(byName('Build model request').parameters.jsCode).toContain('$env.INTAKE_MODEL');
    expect(byName('Build mails').parameters.jsCode).toContain('$env.INTAKE_PUBLIC_BASE_URL');
    expect(byName('Build mails').parameters.jsCode).toContain('$env.N8N_APPROVAL_SECRET');
  });

  // n8n 2.47.7 reads ANTHROPIC_API_KEY for its editor Assistant (instance-ai).
  // The workflow's key must not use that name, or the Assistant can spend it.
  test("the model key is not under the name n8n's Assistant reads", () => {
    expect(raw).not.toMatch(/\$env\.ANTHROPIC_API_KEY/);
    const envExample = readFileSync(join(root, '.env.example'), 'utf8');
    expect(envExample).not.toMatch(/^ANTHROPIC_API_KEY=/m);
    expect(envExample).toMatch(/^INTAKE_ANTHROPIC_API_KEY=/m);
  });
});
