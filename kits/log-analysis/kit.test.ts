// Tests for the log-analysis kit (bun test kits/log-analysis).
//
// The seeded values come from tools/seeded-pii.json, written by the generator
// as it invents them, so "nothing survives" is checked against ground truth,
// not against the scrub's own regexes.

import { describe, expect, test } from 'bun:test';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildKitZip, KIT_FILES, ZIP_ROOT } from '../../scripts/build-log-kit.mjs';

const KIT = new URL('./', import.meta.url).pathname;
const read = (f: string) => readFileSync(join(KIT, f), 'utf8');
const seeded: string[] = JSON.parse(read('tools/seeded-pii.json'));
const tmp = mkdtempSync(join(tmpdir(), 'log-kit-'));

function run(cmd: string[]) {
  const r = Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe', env: { ...process.env, POWERSHELL_TELEMETRY_OPTOUT: '1' } });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(' ')} exited ${r.exitCode}: ${r.stderr.toString()}`);
  return r.stdout.toString();
}

function scrubWithPython(out: string) {
  run(['python3', '-I', join(KIT, 'scrub/scrub.py'), join(KIT, 'sample-logs/app.log'), out]);
  return readFileSync(out, 'utf8');
}

describe('sample log', () => {
  test('has about 200 lines and every seeded value really is in it', () => {
    const log = read('sample-logs/app.log');
    const lines = log.trimEnd().split('\n').length;
    expect(lines).toBeGreaterThanOrEqual(180);
    expect(lines).toBeLessThanOrEqual(220);
    expect(seeded.length).toBeGreaterThan(20);
    for (const v of seeded) expect(log, v).toContain(v);
    // Every kind the page promises is seeded.
    for (const re of [/@example\./, /^\d+\.\d+\.\d+\.\d+$/, /^usr_/, /^eyJ/, /^demo_key_/, /^[0-9 -]{15,19}$/]) {
      expect(seeded.some((v) => re.test(v)), String(re)).toBe(true);
    }
  });
});

// One line in, one line out. Both scripts must agree on every row.
const CASES: [name: string, input: string, expected: string][] = [
  ['amex 4-6-5 spaced', 'card 3782 822463 10005 declined', 'card <CARD> declined'],
  ['amex 4-6-5 dashed', 'card 3782-822463-10005 declined', 'card <CARD> declined'],
  ['amex ungrouped', 'card 378282246310005 declined', 'card <CARD> declined'],
  ['16 ungrouped', 'card 4012888888881881 ok', 'card <CARD> ok'],
  ['16 spaced', 'card 4111 1111 1111 1111 ok', 'card <CARD> ok'],
  ['16 dashed', 'card 5555-5555-5555-4444 ok', 'card <CARD> ok'],
  ['19 ungrouped', 'pan 6200000000000000003 ok', 'pan <CARD> ok'],
  ['underscore prefix', 'card_4111111111111111 saved', 'card_<CARD> saved'],
  ['letter prefix', 'pan=x4111111111111111', 'pan=x<CARD>'],
  ['16 then a status code', 'card 4111111111111111 200 OK', 'card <CARD> 200 OK'],
  ['12 digits are left alone', 'order 123456789012 shipped', 'order 123456789012 shipped'],
  ['20 digits are left alone', 'id 12345678901234567890 x', 'id 12345678901234567890 x'],
  ['bearer upper case', 'Authorization: BEARER abc.def-123', 'Authorization: BEARER <TOKEN>'],
  ['bearer then a tab', 'Authorization: Bearer\tabc.def-123', 'Authorization: Bearer\t<TOKEN>'],
  ['bearer plain', 'Authorization: Bearer abc.def-123', 'Authorization: Bearer <TOKEN>'],
  ['api_key', 'GET /v1?api_key=demo_key_abc&x=1', 'GET /v1?api_key=<SECRET>&x=1'],
  ['API_KEY upper case', 'GET /v1?API_KEY=demo_key_abc&x=1', 'GET /v1?API_KEY=<SECRET>&x=1'],
  ['api-key with a dash', 'GET /v1?api-key=demo_key_abc&x=1', 'GET /v1?api-key=<SECRET>&x=1'],
];
const casesIn = join(tmp, 'cases.log');
writeFileSync(casesIn, CASES.map((c) => c[1]).join('\n') + '\n');
const expectedCases = CASES.map((c) => c[2]);
const lines = (file: string) => readFileSync(file, 'utf8').trimEnd().split('\n');
// Like run(), but returns the exit code instead of throwing.
const exitCode = (cmd: string[]) =>
  Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe', env: { ...process.env, POWERSHELL_TELEMETRY_OPTOUT: '1' } }).exitCode;

describe('scrub', () => {
  test('scrub.py handles every case in the table', () => {
    const out = join(tmp, 'cases.py.log');
    run(['python3', '-I', join(KIT, 'scrub/scrub.py'), casesIn, out]);
    expect(lines(out)).toEqual(expectedCases);
  });

  test('scrub.py refuses to write over its input, and leaves it unchanged', () => {
    const same = join(tmp, 'same.py.log');
    copyFileSync(casesIn, same);
    expect(exitCode(['python3', '-I', join(KIT, 'scrub/scrub.py'), same, same])).not.toBe(0);
    expect(readFileSync(same, 'utf8')).toBe(readFileSync(casesIn, 'utf8'));
  });

  test('no seeded private value survives in app.scrubbed.log', () => {
    const scrubbed = read('sample-logs/app.scrubbed.log');
    const survivors = seeded.filter((v) => scrubbed.includes(v));
    expect(survivors).toEqual([]);
  });

  test('the committed app.scrubbed.log is what scrub.py writes today', () => {
    expect(scrubWithPython(join(tmp, 'py.log'))).toBe(read('sample-logs/app.scrubbed.log'));
  });

  test('scrub.ps1 and scrub.py list the same rules in the same order', () => {
    const py = [...read('scrub/scrub.py').matchAll(/^\s*\("([^"]+)", r"([^"]+)", "([^"]+)"\),$/gm)].map((m) => m.slice(1));
    const ps = [...read('scrub/scrub.ps1').matchAll(/^\s*@\('([^']+)', '([^']+)', '([^']+)'\),?$/gm)].map((m) => m.slice(1));
    expect(py.length).toBeGreaterThanOrEqual(6);
    expect(ps).toEqual(py);
  });

  // CI (ubuntu-latest) has pwsh, so there a missing pwsh fails the run. Locally
  // the test is skipped with a warning when pwsh is not installed.
  const pwsh = Bun.which('pwsh');
  if (!pwsh && !process.env.CI) console.warn('WARNING: pwsh not on PATH; scrub.ps1 output parity NOT tested here');
  test.skipIf(!pwsh && !process.env.CI)('scrub.ps1 writes byte-identical output to scrub.py', () => {
    expect(pwsh, 'pwsh must be installed in CI').toBeTruthy();
    const out = join(tmp, 'ps.log');
    run([pwsh!, '-NoProfile', '-NonInteractive', '-File', join(KIT, 'scrub/scrub.ps1'), '-InputPath', join(KIT, 'sample-logs/app.log'), '-OutputPath', out]);
    const py = join(tmp, 'py-for-ps.log');
    scrubWithPython(py);
    expect(readFileSync(out).equals(readFileSync(py))).toBe(true);
    // pwsh's cold start on a CI runner takes longer than bun's 5 s default.
  }, 60_000);

  test.skipIf(!pwsh && !process.env.CI)('scrub.ps1 handles every case in the table', () => {
    expect(pwsh, 'pwsh must be installed in CI').toBeTruthy();
    const out = join(tmp, 'cases.ps.log');
    run([pwsh!, '-NoProfile', '-NonInteractive', '-File', join(KIT, 'scrub/scrub.ps1'), '-InputPath', casesIn, '-OutputPath', out]);
    expect(lines(out)).toEqual(expectedCases);
  }, 60_000);

  test.skipIf(!pwsh && !process.env.CI)('scrub.ps1 refuses to write over its input, and leaves it unchanged', () => {
    expect(pwsh, 'pwsh must be installed in CI').toBeTruthy();
    const same = join(tmp, 'same.ps.log');
    copyFileSync(casesIn, same);
    expect(exitCode([pwsh!, '-NoProfile', '-NonInteractive', '-File', join(KIT, 'scrub/scrub.ps1'), '-InputPath', same, '-OutputPath', same])).not.toBe(0);
    expect(readFileSync(same, 'utf8')).toBe(readFileSync(casesIn, 'utf8'));
  }, 60_000);
});

describe('zip', () => {
  test('holds exactly the kit files, byte for byte, and passes a CRC check', () => {
    const { out } = buildKitZip(join(tmp, 'kit.zip'));
    const listing = run([
      'python3', '-I', '-c',
      'import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps({n:z.read(n).decode() for n in z.namelist()}))',
      out,
    ]);
    const entries = JSON.parse(listing);
    expect(Object.keys(entries)).toEqual(KIT_FILES.map((f) => ZIP_ROOT + f));
    for (const f of KIT_FILES) expect(entries[ZIP_ROOT + f], f).toBe(read(f));
  });
});
