import { describe, expect, test } from 'bun:test';
import * as nodeCrypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SOURCE = readFileSync(join(import.meta.dir, '../src/approvalLink.js'), 'utf8');
const NAMES = ['newRequestId', 'createApprovalLink', 'verifyApproval', 'escapeHtml', 'pageShell', 'APPROVAL_TTL_SECONDS'];

// Load the module the way an n8n Code node runs it: as plain text, with `require` supplied.
function load(requireFn: (m: string) => unknown = (m) => require(m)) {
  return new Function('require', `${SOURCE}\nreturn { ${NAMES.join(', ')} };`)(requireFn);
}
const mod = load();

const SECRET = 'test-secret-not-real-0123456789';
const BASE = 'https://example.com';
const NOW = Date.UTC(2026, 11, 2, 12, 0, 0);

function make(id = mod.newRequestId(), secret = SECRET, now = NOW) {
  const link = mod.createApprovalLink(BASE, secret, id, now);
  return { id, exp: String(link.exp), sig: link.sig, url: link.url as string };
}

describe('approval link', () => {
  test('a valid link verifies', () => {
    const { id, exp, sig } = make();
    expect(mod.verifyApproval({ id, exp, sig }, [SECRET], NOW + 1000)).toEqual({ ok: true, id, exp: Number(exp) });
  });

  test('the url carries only id, exp and sig', () => {
    const { url } = make();
    const u = new URL(url);
    expect(u.origin).toBe(BASE);
    expect(u.pathname).toBe('/api/intake/approve');
    expect([...u.searchParams.keys()].sort()).toEqual(['exp', 'id', 'sig']);
  });

  test('expiry is 72 hours', () => {
    expect(mod.APPROVAL_TTL_SECONDS).toBe(72 * 3600);
    const { exp } = make();
    expect(Number(exp)).toBe(Math.floor(NOW / 1000) + 72 * 3600);
  });

  test('a tampered id fails', () => {
    const { exp, sig } = make();
    const other = mod.newRequestId();
    expect(mod.verifyApproval({ id: other, exp, sig }, [SECRET], NOW)).toEqual({ ok: false, reason: 'bad-signature' });
  });

  test('a tampered expiry fails', () => {
    const { id, exp, sig } = make();
    const later = String(Number(exp) + 3600);
    expect(mod.verifyApproval({ id, exp: later, sig }, [SECRET], NOW)).toEqual({ ok: false, reason: 'bad-signature' });
  });

  test('a tampered signature fails', () => {
    const { id, exp, sig } = make();
    const flipped = (sig[0] === 'a' ? 'b' : 'a') + sig.slice(1);
    expect(mod.verifyApproval({ id, exp, sig: flipped }, [SECRET], NOW).ok).toBe(false);
  });

  test('the wrong secret fails', () => {
    const { id, exp, sig } = make();
    expect(mod.verifyApproval({ id, exp, sig }, ['another-secret'], NOW)).toEqual({ ok: false, reason: 'bad-signature' });
  });

  test('missing parts fail', () => {
    const { id, exp, sig } = make();
    expect(mod.verifyApproval({ id, exp }, [SECRET], NOW)).toEqual({ ok: false, reason: 'missing' });
    expect(mod.verifyApproval({ id, exp, sig: '' }, [SECRET], NOW)).toEqual({ ok: false, reason: 'missing' });
    expect(mod.verifyApproval({ exp, sig }, [SECRET], NOW)).toEqual({ ok: false, reason: 'missing' });
    expect(mod.verifyApproval({}, [SECRET], NOW).ok).toBe(false);
    expect(mod.verifyApproval(undefined, [SECRET], NOW).ok).toBe(false);
  });

  test('non-string and malformed parts fail', () => {
    const { id, exp, sig } = make();
    expect(mod.verifyApproval({ id: [id], exp, sig }, [SECRET], NOW).ok).toBe(false);
    expect(mod.verifyApproval({ id, exp, sig: sig.toUpperCase() }, [SECRET], NOW)).toEqual({ ok: false, reason: 'malformed' });
    expect(mod.verifyApproval({ id: 'x', exp, sig }, [SECRET], NOW)).toEqual({ ok: false, reason: 'malformed' });
    expect(mod.verifyApproval({ id, exp: '1e9', sig }, [SECRET], NOW)).toEqual({ ok: false, reason: 'malformed' });
  });

  test('an expired link fails, and one second before expiry still passes', () => {
    const { id, exp, sig } = make();
    const expMs = Number(exp) * 1000;
    expect(mod.verifyApproval({ id, exp, sig }, [SECRET], expMs - 1000).ok).toBe(true);
    expect(mod.verifyApproval({ id, exp, sig }, [SECRET], expMs)).toEqual({ ok: false, reason: 'expired' });
    expect(mod.verifyApproval({ id, exp, sig }, [SECRET], expMs + 86_400_000)).toEqual({ ok: false, reason: 'expired' });
  });

  test('with no secret configured nothing verifies, even a link signed with an empty secret', () => {
    const { id, exp, sig } = make();
    expect(mod.verifyApproval({ id, exp, sig }, [undefined, ''], NOW)).toEqual({ ok: false, reason: 'no-secret' });
    expect(mod.verifyApproval({ id, exp, sig }, [], NOW).reason).toBe('no-secret');
    expect(() => mod.createApprovalLink(BASE, '', id, NOW)).toThrow();
  });

  test('rotation: links signed with the previous secret verify while it is listed', () => {
    const old = make(undefined, 'old-secret');
    expect(mod.verifyApproval(old, ['new-secret', 'old-secret'], NOW).ok).toBe(true);
    expect(mod.verifyApproval(old, ['new-secret', undefined], NOW).ok).toBe(false);
  });

  test('the signature is HMAC-SHA256 over "<id>.<exp>", hex, 64 chars', () => {
    const { id, exp, sig } = make();
    const expected = nodeCrypto.createHmac('sha256', SECRET).update(`${id}.${exp}`).digest('hex');
    expect(sig).toBe(expected);
    expect(sig).toHaveLength(64);
  });

  test('comparison is constant time: timingSafeEqual is called, and no other equality on the digest', () => {
    const calls: number[] = [];
    const spyCrypto = {
      ...nodeCrypto,
      randomBytes: nodeCrypto.randomBytes,
      createHmac: nodeCrypto.createHmac,
      timingSafeEqual: (a: Uint8Array, b: Uint8Array) => {
        calls.push(a.length);
        return nodeCrypto.timingSafeEqual(a, b);
      },
    };
    const spied = load((m) => (m === 'crypto' ? spyCrypto : require(m)));
    const link = spied.createApprovalLink(BASE, SECRET, 'a'.repeat(32), NOW);
    const ok = spied.verifyApproval({ id: 'a'.repeat(32), exp: String(link.exp), sig: link.sig }, [SECRET], NOW);
    expect(ok.ok).toBe(true);
    expect(calls).toEqual([32]);
    // a wrong signature still goes through timingSafeEqual, with no early exit
    spied.verifyApproval({ id: 'a'.repeat(32), exp: String(link.exp), sig: '0'.repeat(64) }, [SECRET, 'x'], NOW);
    expect(calls).toEqual([32, 32, 32]);
    // the source never compares signatures with == / ===
    expect(SOURCE).toContain('timingSafeEqual');
    expect(SOURCE).not.toMatch(/(expectedHex|givenHex)\s*[!=]==|[!=]==\s*(expectedHex|givenHex)|signApproval\([^)]*\)\s*[!=]==/);
  });

  test('escapeHtml neutralizes markup', () => {
    expect(mod.escapeHtml(`<script>"'&`)).toBe('&lt;script&gt;&quot;&#39;&amp;');
    expect(mod.escapeHtml(null)).toBe('');
    expect(mod.pageShell('<b>', '<p>x</p>')).toContain('<title>&lt;b&gt;</title>');
  });

  test('request ids are 32 hex characters and unique', () => {
    const a = mod.newRequestId();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(mod.newRequestId()).not.toBe(a);
  });
});
