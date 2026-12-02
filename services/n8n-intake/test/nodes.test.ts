import { describe, expect, test } from 'bun:test';
import * as nodeCrypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const wf = JSON.parse(readFileSync(join(import.meta.dir, '../workflows/intake.json'), 'utf8'));
const node = (name: string) => wf.nodes.find((n: any) => n.name === name);
const codeOf = (name: string): string => node(name).parameters.jsCode;

const SECRET = 'test-secret-not-real-0123456789';
const PREV = 'previous-secret-not-real-9876543210';
const BASE = 'https://example.com';

// Run a generated Code node the way n8n does: jsCode as the body of a function.
function run(name: string, input: unknown, env: Record<string, string> = {}, upstream: Record<string, unknown> = {}) {
  const $input = { first: () => ({ json: input }) };
  const $ = (n: string) => ({ first: () => ({ json: upstream[n] }) });
  const out = new Function('$input', '$env', '$', 'require', codeOf(name))($input, env, $, (m: string) => nodeCrypto && require(m));
  return out[0].json;
}

// Build links with the pasted module itself.
const mod = new Function('require', `${readFileSync(join(import.meta.dir, '../src/approvalLink.js'), 'utf8')}\nreturn { createApprovalLink, newRequestId };`)(require);
const ID = 'a'.repeat(32);
const link = (secret = SECRET, nowMs = Date.now()) => mod.createApprovalLink(BASE, secret, ID, nowMs);
const ENV = { N8N_APPROVAL_SECRET: SECRET };

describe('Validate node', () => {
  const good = { name: 'Ada Lovelace', email: 'ada@example.com', message: 'Hello', vertical: 'plumbing' };
  test('a non-empty website field is a honeypot, with no id', () => {
    const r = run('Validate', { body: { ...good, website: 'http://spam.example' } });
    expect(r.honeypot).toBe(true);
    expect(r.id).toBeUndefined();
  });
  test('a valid body is valid with a 32-hex id', () => {
    const r = run('Validate', { body: good });
    expect(r.valid).toBe(true);
    expect(r.id).toMatch(/^[0-9a-f]{32}$/);
  });
  test.each([
    ['email', { ...good, email: 'not-an-email' }],
    ['message', { ...good, message: '   ' }],
    ['vertical', { ...good, vertical: 'Bad Vertical!' }],
  ])('bad %s is rejected with that field', (field, body) => {
    const r = run('Validate', { body });
    expect(r.valid).toBe(false);
    expect(r.errors).toContain(field);
  });
});

describe.each([
  ['Verify POST', (l: any) => ({ body: { id: l.id, exp: String(l.exp), sig: l.sig } })],
  ['Verify GET', (l: any) => ({ query: { id: l.id, exp: String(l.exp), sig: l.sig } })],
])('%s node', (name, shape) => {
  const check = (l: any, env: Record<string, string> = ENV) => run(name, shape(l), env);
  test('a link made with the env secret verifies', () => {
    const r = check(link());
    expect(r.ok).toBe(true);
    expect(r.id).toBe(ID);
  });
  test('a wrong signature fails', () => {
    expect(check({ ...link(), sig: 'f'.repeat(64) }).ok).toBe(false);
  });
  test('an expired link fails', () => {
    expect(check(link(SECRET, Date.now() - 100 * 3600 * 1000)).ok).toBe(false);
  });
  test('a missing field fails', () => {
    expect(check({ ...link(), exp: undefined }).ok).toBe(false);
    expect(check({ ...link(), id: undefined }).ok).toBe(false);
  });
  test('a link signed with the previous secret verifies', () => {
    expect(check(link(PREV), { ...ENV, N8N_APPROVAL_SECRET_PREVIOUS: PREV }).ok).toBe(true);
  });
  test('a link signed with the previous secret fails once it is unset', () => {
    expect(check(link(PREV), ENV).ok).toBe(false);
  });
});

describe('Parse model reply node', () => {
  const upstream = { Validate: { id: ID, name: 'Ada Lovelace', message: 'Need a quote\nfor a job' } };
  const reply = (content: unknown) => run('Parse model reply', { content }, {}, upstream);
  test('a thinking block before the text block still parses', () => {
    const json = JSON.stringify({ summary: 'Quote request', priority: 'high', draft_reply: 'Hi Ada' });
    const r = reply([{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: json }]);
    expect(r.modelOk).toBe(true);
    expect(r.priority).toBe('high');
    expect(r.summary).toBe('Quote request');
  });
  test('garbage text falls back to the plain draft', () => {
    const r = reply([{ type: 'text', text: 'not json at all' }]);
    expect(r.modelOk).toBe(false);
    expect(r.priority).toBe('normal');
    expect(r.draft).toStartWith('Hi Ada,');
  });
});

describe('Rate cap', () => {
  test('the cap node is the atomic per-hour upsert', () => {
    const q: string = node('Count this hour').parameters.query;
    expect(q).toContain('insert into intake_rate');
    expect(q).toContain("date_trunc('hour', now())");
    expect(q).toContain('on conflict (hour) do update set n = intake_rate.n + 1');
    expect(q).toContain('returning n');
  });
  test('Under cap? compares with <= because n includes this request', () => {
    const cond = JSON.stringify(node('Under cap?').parameters);
    expect(cond).toContain('<= Number(');
    expect(cond).not.toMatch(/\$json\.n\) < /);
  });
});
