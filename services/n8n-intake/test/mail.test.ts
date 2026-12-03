// How the mails look: the sender name, and the HTML part that goes out next to
// the plain text. Code nodes run the way n8n runs them, from the committed export.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkBusiness, envLines } from '../scripts/business-config.mjs';

const root = join(import.meta.dir, '..');
const wf = JSON.parse(readFileSync(join(root, 'workflows/intake.json'), 'utf8'));
const node = (name: string) => {
  const n = wf.nodes.find((x: any) => x.name === name);
  if (!n) throw new Error(`no node ${name}`);
  return n;
};
function run(name: string, input: unknown, env: Record<string, string> = {}, upstream: Record<string, unknown> = {}) {
  const $input = { first: () => ({ json: input }) };
  const $ = (n: string) => ({ first: () => ({ json: upstream[n] }) });
  return new Function('$input', '$env', '$', 'require', node(name).parameters.jsCode)($input, env, $, require)[0].json;
}
// Evaluate a `={{ expr }}` parameter with the given $env.
const expr = (value: string, $env: Record<string, string>) =>
  new Function('$env', `return (${value.replace(/^=\{\{\s*/, '').replace(/\s*\}\}$/, '')});`)($env);

const ENV = { INTAKE_PUBLIC_BASE_URL: 'https://example.com', N8N_APPROVAL_SECRET: 'x'.repeat(32), INTAKE_BUSINESS_NAME: 'Acme & Sons', INTAKE_BRAND_COLOR: '#1f6f43' };
const mails = (over: Record<string, unknown> = {}, cls: Record<string, unknown> = {}, env: Record<string, string> = ENV) =>
  run('Build mails', {}, env, {
    Validate: { id: 'a'.repeat(32), name: 'Ada <b>Lovelace</b>', email: 'ada@example.com', message: 'Line one\nline two\n\n<script>alert(1)</script>', source: 'site', ...over },
    'Parse model reply': { priority: 'high', summary: 'Wants a <quote>', draft: 'Hi Ada,\n\nWe can help.', modelOk: true, keyProblem: false, ...cls },
  });

describe('sender name', () => {
  const from = node('Mail customer').parameters.fromEmail as string;
  test('every mail uses the same sender expression', () => {
    const sends = wf.nodes.filter((n: any) => n.type === 'n8n-nodes-base.emailSend');
    expect(sends.length).toBe(5);
    for (const n of sends) expect(n.parameters.fromEmail).toBe(from);
  });
  test('the business name is shown, with the address behind it', () => {
    expect(expr(from, { INTAKE_BUSINESS_NAME: 'Bustamam Technology', INTAKE_FROM_EMAIL: 'info@example.com' })).toBe('"Bustamam Technology" <info@example.com>');
  });
  test('with no business name the bare address is used', () => {
    expect(expr(from, { INTAKE_FROM_EMAIL: 'info@example.com' })).toBe('info@example.com');
    expect(expr(from, { INTAKE_BUSINESS_NAME: '', INTAKE_FROM_EMAIL: 'info@example.com' })).toBe('info@example.com');
  });
  test('a name cannot close the quotes, add an address or add a header', () => {
    const out = expr(from, { INTAKE_BUSINESS_NAME: 'A" <evil@example.org>\r\nBcc: x@example.org\\', INTAKE_FROM_EMAIL: 'info@example.com' });
    expect(out).toBe('"A evil@example.orgBcc: x@example.org" <info@example.com>');
    expect(out).not.toMatch(/[\r\n]/);
  });
});

describe('which mails carry HTML', () => {
  test('owner notice, customer note and approved reply go out as text and HTML', () => {
    for (const m of ['Mail owner', 'Mail customer', 'Send approved reply']) {
      const p = node(m).parameters;
      expect(p.emailFormat).toBe('both');
      expect(p.text).toMatch(/^=\{\{/);
      expect(p.html).toMatch(/^=\{\{/);
      expect(p.options.appendAttribution).toBe(false);
    }
  });
  test('the reminder and the bounce alert stay plain text', () => {
    for (const m of ['Mail reminder', 'Mail bounce alert']) {
      expect(node(m).parameters.emailFormat).toBe('text');
      expect(node(m).parameters.html).toBeUndefined();
    }
  });
});

describe('customer note', () => {
  const r = mails();
  test('the text part is unchanged', () => {
    expect(r.ackText).toBe('Hi Ada,\n\nWe got your request and will reply soon. This is an automatic note; a person will read your message.\n\nAcme & Sons');
  });
  test('the HTML part says the same thing, escaped, in the brand color', () => {
    expect(r.ackHtml).toStartWith('<!doctype html>');
    expect(r.ackHtml).toContain('Hi Ada,');
    expect(r.ackHtml).toContain('We got your request and will reply soon.');
    expect(r.ackHtml).toContain('Acme &amp; Sons');
    expect(r.ackHtml).not.toContain('Acme & Sons');
    expect(r.ackHtml).toContain('border-top:4px solid #1f6f43');
    expect(r.ackHtml).toContain('this address was entered in a request form for Acme &amp; Sons');
  });
  test('it never carries the message, the draft or the approval link', () => {
    expect(r.ackHtml).not.toContain('Line one');
    expect(r.ackHtml).not.toContain('We can help');
    expect(r.ackHtml).not.toContain('/api/intake/approve');
  });
  test('a first name with markup is escaped', () => {
    expect(mails({ name: '<img/src=x>' }).ackHtml).toContain('Hi &lt;img/src=x&gt;,');
  });
});

describe('owner notice', () => {
  const r = mails();
  test('the HTML part escapes everything the customer or the model wrote', () => {
    expect(r.ownerHtml).toContain('New request from Ada &lt;b&gt;Lovelace&lt;/b&gt;');
    expect(r.ownerHtml).toContain('Wants a &lt;quote&gt;');
    expect(r.ownerHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(r.ownerHtml).not.toContain('<script>');
    expect(r.ownerHtml).not.toContain('<b>Lovelace');
  });
  test('line ends in the message and the draft survive', () => {
    expect(r.ownerHtml).toContain('Line one<br>line two</p>');
    expect(r.ownerHtml).toContain('<p style="margin:0 0 16px">Hi Ada,</p><p style="margin:0 0 16px">We can help.</p>');
  });
  test('the button and the written-out link are the same link as the text part', () => {
    const url = (r.ownerText as string).split('\n').pop() as string;
    expect(url).toStartWith('https://example.com/api/intake/approve?id=');
    const href = url.replace(/&/g, '&amp;');
    expect(r.ownerHtml).toContain(`<a href="${href}"`);
    expect(r.ownerHtml).toContain('>Review and send</a>');
    expect((r.ownerHtml as string).split(href).length - 1).toBe(2);
  });
  test('the warnings of the text part appear in the HTML part too', () => {
    expect(r.ownerHtml).not.toContain('ACTION NEEDED');
    const bad = mails({}, { modelOk: false, keyProblem: true });
    expect(bad.ownerHtml).toContain('The AI model did not answer');
    expect(bad.ownerHtml).toContain('ACTION NEEDED');
  });
});

describe('approved reply', () => {
  const reply = (draft: string, env: Record<string, string> = ENV) => run('Build reply mail', { id: 'a'.repeat(32), email: 'ada@example.com', draft_reply: draft }, env);
  test('the text part is the stored draft, byte for byte', () => {
    const draft = 'Hi Ada,\r\n\r\n  We can help.  \n';
    const r = reply(draft);
    expect(r.text).toBe(draft);
    expect(r.to).toBe('ada@example.com');
    expect(r.subject).toBe('Your request to Acme & Sons');
  });
  test('the HTML part is the same words in paragraphs, escaped', () => {
    const r = reply('Hi Ada,\n\nFirst line\nsecond line <b>bold</b>');
    expect(r.html).toContain('<p style="margin:0 0 16px">Hi Ada,</p><p style="margin:0 0 16px">First line<br>second line &lt;b&gt;bold&lt;/b&gt;</p>');
    expect(r.html).toContain('You can reply to this email to reach Acme &amp; Sons.');
  });
  test('with no business name or color it still renders', () => {
    const r = reply('Hi', {});
    expect(r.subject).toBe('Your request to us');
    expect(r.html).toContain('border-top:4px solid #1f2937');
  });
  test('a color that is not #rrggbb cannot reach the style attribute', () => {
    const r = reply('Hi', { ...ENV, INTAKE_BRAND_COLOR: 'red;background:url(https://evil.example/x)' });
    expect(r.html).not.toContain('evil.example');
    expect(r.html).toContain('border-top:4px solid #1f2937');
  });
});

describe('brand color in the business config', () => {
  const example = JSON.parse(readFileSync(join(root, 'businesses/example.json'), 'utf8'));
  test('it is optional, defaults to a dark gray, and reaches the env file', () => {
    const { brandColor: _drop, ...rest } = example;
    const d = checkBusiness(rest);
    expect(d.ok).toBe(true);
    expect(d.config!.brandColor).toBe('#1f2937');
    expect(envLines(d.config!)).toContain('INTAKE_BRAND_COLOR=#1f2937');
    const c = checkBusiness({ ...rest, brandColor: '#1F6F43' });
    expect(envLines(c.config!)).toContain('INTAKE_BRAND_COLOR=#1F6F43');
  });
  test('anything but #rrggbb is refused', () => {
    for (const bad of ['green', '#fff', '#12345g', 'rgb(1,2,3)', 7, '#1f6f43;x']) {
      const r = checkBusiness({ ...example, brandColor: bad });
      expect(r.ok).toBe(false);
      expect(r.errors!.join(' ')).toContain('brandColor');
    }
  });
});

describe('logo', () => {
  const LOGO = 'https://example.com/logo.png';
  const reply = (env: Record<string, string>) => run('Build reply mail', { id: 'a'.repeat(32), email: 'ada@example.com', draft_reply: 'Hi' }, env).html as string;
  const HEADER_TEXT = />Acme &amp; Sons<\/td>/;
  test('with a logo, all three HTML mails show it, with the name as alt text', () => {
    const env = { ...ENV, INTAKE_LOGO_URL: LOGO };
    const m = mails({}, {}, env);
    for (const html of [m.ackHtml, m.ownerHtml, reply(env)] as string[]) {
      expect(html).toContain(`<img src="${LOGO}" alt="Acme &amp; Sons" height="40"`);
      expect(html).not.toMatch(HEADER_TEXT);
      expect(html.split('<img ').length - 1).toBe(1);
    }
  });
  test('with no logo the name is shown as text and no image is loaded', () => {
    for (const html of [mails().ackHtml, mails().ownerHtml, reply(ENV)] as string[]) {
      expect(html).toMatch(HEADER_TEXT);
      expect(html).not.toContain('<img');
    }
  });
  test('anything but a plain https address is ignored', () => {
    for (const bad of ['http://example.com/logo.png', 'javascript:alert(1)', 'https://example.com/x.png" onerror="alert(1)', 'https://example.com/a b.png', 'data:image/png;base64,AAAA', '//example.com/logo.png']) {
      const html = reply({ ...ENV, INTAKE_LOGO_URL: bad });
      expect(html).not.toContain('<img');
      expect(html).not.toContain('onerror');
      expect(html).toMatch(HEADER_TEXT);
    }
  });
});

describe('logo in the business config', () => {
  const example = JSON.parse(readFileSync(join(root, 'businesses/example.json'), 'utf8'));
  test('it is optional and reaches the env file', () => {
    const none = checkBusiness(example);
    expect(none.config!.logoUrl).toBe('');
    expect(envLines(none.config!)).toContain('INTAKE_LOGO_URL=');
    const set = checkBusiness({ ...example, logoUrl: 'https://example.com/img/logo.PNG' });
    expect(envLines(set.config!)).toContain('INTAKE_LOGO_URL=https://example.com/img/logo.PNG');
  });
  test('SVG, http, and addresses with a query or odd characters are refused', () => {
    for (const bad of ['https://example.com/logo.svg', 'http://example.com/logo.png', 'https://example.com/logo.png?v=1', 'https://example.com/lo go.png', 'logo.png', 7]) {
      const r = checkBusiness({ ...example, logoUrl: bad });
      expect(r.ok).toBe(false);
      expect(r.errors!.join(' ')).toContain('logoUrl');
    }
  });
  test("Bustamam Technology's logo is a file this repo publishes: a 660x120 PNG", () => {
    const cfg = JSON.parse(readFileSync(join(root, 'businesses/bustamam-tech.json'), 'utf8'));
    expect(cfg.businessName).toBe('Bustamam Technology');
    expect(cfg.logoUrl).toBe(`${cfg.publicBaseUrl}/bustamam-technology-wordmark.png`);
    const png = readFileSync(join(root, '../../public/bustamam-technology-wordmark.png'));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([660, 120]);
  });
});
