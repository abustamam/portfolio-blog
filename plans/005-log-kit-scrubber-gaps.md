# Plan 005: The log-kit scrubber catches the card and token shapes it misses today, and never overwrites its input

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 7e6b956..HEAD -- kits/log-analysis`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `7e6b956`, 2026-11-27

## Why this matters

`kits/log-analysis` is a downloadable kit for IT teams: sample logs, prompts,
and two equivalent scripts (`scrub.py`, `scrub.ps1`) that replace private
values in a log file before anyone pastes it into an AI tool. People run it
on real logs. Measured in memory on 2026-11-27, today's rules leave these
values **unchanged**:

| Input | Why it is missed |
|---|---|
| `3782 822463 10005`, `3782-822463-10005` | American Express groups 4-6-5; the rule only knows 4-4-4-4 |
| a 19-digit card number | the rule stops at 16 digits |
| `card_4111111111111111`, `x4111111111111111` | `\b` does not match between `_` or a letter and a digit |
| `BEARER <token>`, `Bearer<TAB><token>` | the rule needs exactly `Bearer ` or `bearer ` and one space |
| `API_KEY=...`, `api-key=...` | the rule needs exactly `api_key=` |

Separately, both scripts say "The input file is never changed", but
`scrub.py app.log app.log` reads the file and then writes the scrubbed text
over it. The original, which the person may still need, is gone.

After this plan the three rules cover those shapes, both scripts refuse to
run when input and output are the same file, the kit's README states the
limits that remain, and a table of cases is run through both scripts so the
two cannot drift apart.

## Current state

All paths below are under `kits/log-analysis/`.

- `scrub/scrub.py` — the Python scrubber. Rules, lines 19-28:

  ```python
  # (name, pattern, placeholder)
  RULES = [
      ("bearer token", r"(?<=[Bb]earer )[A-Za-z0-9._~+/=-]+", "<TOKEN>"),
      ("jwt", r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", "<TOKEN>"),
      ("api key", r"(?<=api_key=)[^\s&]+", "<SECRET>"),
      ("email", r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "<EMAIL>"),
      ("card number", r"\b[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{1,4}\b", "<CARD>"),
      ("ip address", r"\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b", "<IP>"),
      ("user id", r"\busr_[A-Za-z0-9]+\b", "<USER_ID>"),
  ]
  ```

  `main`, lines 39-53 — no check that the two paths differ:

  ```python
  def main(argv):
      if len(argv) != 3:
          print("usage: python scrub.py <input.log> <output.log>", file=sys.stderr)
          return 2
      src, dst = argv[1], argv[2]
      # newline="" keeps the file's own line endings, so the output matches scrub.ps1.
      with open(src, encoding="utf-8", newline="") as f:
          text = f.read()
      text, counts = scrub(text)
      with open(dst, "w", encoding="utf-8", newline="") as f:
          f.write(text)
  ```

  The file imports only `re` and `sys`, and its docstring says it runs on
  Python 3.8+ with no extra packages. Keep both true.

- `scrub/scrub.ps1` — the PowerShell twin. Rules, lines 29-38, are the same
  seven triples in the same order, written as
  `@('bearer token', '(?<=[Bb]earer )[A-Za-z0-9._~+/=-]+', '<TOKEN>'),`.
  Paths, lines 40-47:

  ```powershell
  # Resolve relative paths against the current folder, not the process's.
  $src = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($InputPath)
  $dst = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)

  # Read and write the whole file as UTF-8 without a BOM, keeping its own line
  # endings, so the output matches scrub.py byte for byte.
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  $text = [System.IO.File]::ReadAllText($src, $utf8)
  ```

  Its header says it runs in Windows PowerShell 5.1 or PowerShell 7.

- `kit.test.ts` — `bun test` suite. Things it already enforces, which your
  change must keep true:
  - `scrub.py` run on `sample-logs/app.log` reproduces the committed
    `sample-logs/app.scrubbed.log` byte for byte (line 51-53).
  - The rule triples in the two scripts are identical and in the same order.
    It extracts them with these patterns (lines 56-57), so **a pattern must
    not contain `"` or `'`**, and each rule must stay on one line:

    ```ts
    const py = [...read('scrub/scrub.py').matchAll(/^\s*\("([^"]+)", r"([^"]+)", "([^"]+)"\),$/gm)].map((m) => m.slice(1));
    const ps = [...read('scrub/scrub.ps1').matchAll(/^\s*@\('([^']+)', '([^']+)', '([^']+)'\),?$/gm)].map((m) => m.slice(1));
    ```
  - `scrub.ps1` output equals `scrub.py` output on the sample log. That test
    is skipped when `pwsh` is not installed, except in CI where a missing
    `pwsh` fails the run (lines 62-74):

    ```ts
    const pwsh = Bun.which('pwsh');
    if (!pwsh && !process.env.CI) console.warn('WARNING: pwsh not on PATH; scrub.ps1 output parity NOT tested here');
    test.skipIf(!pwsh && !process.env.CI)('scrub.ps1 writes byte-identical output to scrub.py', () => {
    ```
  - The helper `run(cmd)` (lines 18-22) throws when a command exits non-zero.
  - The built kit zip contains each kit file byte for byte, including the
    two scripts and `README-for-IT.md`.

- `README-for-IT.md`, lines 57-64:

  ```markdown
  ## What the scrub does not catch

  The rules replace bearer tokens and JWTs, `api_key=` values, email addresses,
  card-like numbers, IPv4 addresses and user IDs in the `usr_...` format. They
  do **not** catch names or addresses in free text, phone numbers, IPv6
  addresses, session cookies, or IDs in any other format. Regexes are a first
  pass, not a guarantee: look at your own logs, add the rules they need to both
  scripts, and keep reading samples.
  ```

Measured for the replacement rules in this plan (Python 3.10, in memory): all
18 cases in the Step 1 table pass, and running them over `sample-logs/app.log`
produces output identical to the committed `app.scrubbed.log` with the same
per-rule counts. Today's rules pass 9 of the 18. **Not measured**: the same
patterns under PowerShell (no `pwsh` on the planning machine) and under
Python 3.8.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Kit tests | `bun test kits/log-analysis` | `0 fail` |
| Is PowerShell here? | `command -v pwsh` | a path, or nothing |
| Python version | `python3 --version` | 3.8 or newer |

No install is needed. The tests need `python3` on `PATH`.

## Scope

**In scope** (the only files you should modify):
- `kits/log-analysis/scrub/scrub.py`
- `kits/log-analysis/scrub/scrub.ps1`
- `kits/log-analysis/kit.test.ts`
- `kits/log-analysis/README-for-IT.md`

**Out of scope** (do NOT touch, even though they look related):
- `kits/log-analysis/sample-logs/*` and `tools/*` — the sample log, its
  scrubbed copy and the seeded list must stay byte-identical.
- `src/utils/scrub.ts` and `src/components/guides/Scrubber.astro` — a third,
  browser-side scrubber with different rules. Aligning it is separate work.
- `src/pages/ai-cohort/log-analysis.astro` — its wording ("the private
  details it recognizes") is already accurate.
- `kits/data-analysis/**`.
- New rule types (phone numbers, IPv6, cookies). This plan only repairs the
  three existing rules.

## Git workflow

This repository never commits to `main` and gives every change its own worktree:

```bash
git fetch origin
git worktree add .claude/worktrees/log-kit-scrubber -b fix/log-kit-scrubber-gaps origin/main
cd .claude/worktrees/log-kit-scrubber
```

- Commit style is conventional commits, as in `git log`:
  `fix(copy): use American spelling across src, with a spelling guard (#126) (#151)`.
  Suggested message: `fix(log-kit): catch Amex, long and prefixed card numbers and more token spellings; refuse to overwrite the input`.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Add the case table and the overwrite test, and watch them fail

In `kit.test.ts`, add this above `describe('scrub', ...)`:

```ts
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
```

Change the `node:fs` import on line 8 to also import `writeFileSync` and
`copyFileSync`:

```ts
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
```

Inside `describe('scrub', ...)`, add these tests. The two `pwsh` tests use
the same skip rule as the existing parity test and must be placed **after**
the existing `const pwsh = Bun.which('pwsh');` line:

```ts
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
```

**Verify**: `bun test kits/log-analysis` → the two `scrub.py` tests **fail**
(the table test lists the nine rows that differ; the overwrite test sees exit
code `0`). With `pwsh` installed the two `scrub.ps1` tests fail the same way;
without it they are skipped. Every pre-existing test still passes. If a new
test passes now, it does not bite — STOP.

### Step 2: Replace three rules, identically, in both scripts

In `scrub/scrub.py`, replace the `bearer token`, `api key` and `card number`
lines with:

```python
    ("bearer token", r"(?<=(?i:bearer)\s)[A-Za-z0-9._~+/=-]+", "<TOKEN>"),
```
```python
    ("api key", r"(?<=(?i:api[_-]key)=)[^\s&]+", "<SECRET>"),
```
```python
    ("card number", r"(?<![0-9])(?:[0-9]{4}[ -]?[0-9]{6}[ -]?[0-9]{5}|[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{1,7})(?![0-9])", "<CARD>"),
```

In `scrub/scrub.ps1`, replace the same three lines with the same patterns:

```powershell
    @('bearer token', '(?<=(?i:bearer)\s)[A-Za-z0-9._~+/=-]+', '<TOKEN>'),
```
```powershell
    @('api key', '(?<=(?i:api[_-]key)=)[^\s&]+', '<SECRET>'),
```
```powershell
    @('card number', '(?<![0-9])(?:[0-9]{4}[ -]?[0-9]{6}[ -]?[0-9]{5}|[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{1,7})(?![0-9])', '<CARD>'),
```

Keep the order of the seven rules and leave the other four lines untouched.
What the new patterns mean, for your own checking:

- `(?i:bearer)` matches the word in any letter case; `\s` accepts a space or a tab.
- `(?i:api[_-]key)` matches `api_key` and `api-key` in any letter case.
- The card rule accepts a 4-6-5 grouping, or 4-4-4 followed by 1 to 7 more
  digits (13 to 19 in all); `(?<![0-9])` and `(?![0-9])` replace `\b` so a
  letter or `_` next to the number no longer hides it, while a longer run of
  digits is still left alone.

**Verify**: `bun test kits/log-analysis` → `scrub.py handles every case in
the table` passes, and these pre-existing tests still pass:
`the committed app.scrubbed.log is what scrub.py writes today` and
`scrub.ps1 and scrub.py list the same rules in the same order`.

### Step 3: Refuse to run when input and output are the same file

In `scrub/scrub.py`, add `import os` next to the other imports (keep them
alphabetical: `os`, `re`, `sys`), and insert this directly after the line
`src, dst = argv[1], argv[2]`:

```python
    # Writing over the input would destroy the only unscrubbed copy.
    if os.path.abspath(src) == os.path.abspath(dst) or (os.path.exists(dst) and os.path.samefile(src, dst)):
        print("error: the output file must be different from the input file", file=sys.stderr)
        return 2
```

In `scrub/scrub.ps1`, insert this directly after the `$dst = ...` line:

```powershell
# Writing over the input would destroy the only unscrubbed copy.
if ([string]::Equals([System.IO.Path]::GetFullPath($src), [System.IO.Path]::GetFullPath($dst), [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'The output file must be different from the input file.'
}
```

In both files' header text, change the sentence `The input file is never changed.`
to `The input file is never changed: the output must be a different file.`

**Verify**: `bun test kits/log-analysis` → `0 fail`. With `pwsh` installed,
all new tests ran; without it, the output shows the `pwsh not on PATH` warning
and the `scrub.ps1` tests as skipped. (Dry run of this plan against `7e6b956`
on a machine without `pwsh`: `5 pass, 1 skip` before any change; `2 fail`
after Step 1; `7 pass, 3 skip, 0 fail` after Step 3.)

### Step 4: State the remaining limits in the README

In `README-for-IT.md`, replace the paragraph under
`## What the scrub does not catch` (lines 59-64 in "Current state") with:

```markdown
The rules replace tokens that follow the word `Bearer`, JWTs, `api_key=` and
`api-key=` values, email addresses, card-like numbers of 13 to 19 digits
(plain, in groups of four, or in American Express 4-6-5 groups), IPv4
addresses and user IDs in the `usr_...` format. They do **not** catch:

- names or addresses in free text, phone numbers, IPv6 addresses or session
  cookies;
- a 19-digit card number written in groups (`4-4-4-4-3`): the last three
  digits are left behind;
- a token that does not follow the word `Bearer`, or a key under any other
  name (`apikey=`, `X-Api-Key:`, a `"api_key": "..."` JSON field);
- IDs in any other format.

Numbers that only look like cards, such as a 13-digit timestamp, are replaced
too. Regexes are a first pass, not a guarantee: look at your own logs, add the
rules they need to both scripts, and keep reading samples.

The scripts stop without writing anything when the output file is the same as
the input file.
```

**Verify**: `bun test kits/log-analysis` → `0 fail` (the zip test compares the
README byte for byte with the file on disk, so it must still pass).

**Verify**: `git diff --stat -- kits/log-analysis/sample-logs kits/log-analysis/tools` → prints nothing.

## Test plan

- `kit.test.ts`: an 18-row table of one-line inputs and expected outputs, run
  through `scrub.py` always and through `scrub.ps1` whenever `pwsh` exists
  (always in CI). It covers each missed shape from "Why this matters", the
  shapes that already worked, and three "leave alone" rows (12 and 20 digits,
  a status code after a card number).
- `kit.test.ts`: each script exits non-zero and leaves the file untouched
  when input and output are the same path.
- Existing guards that must stay green: the committed scrubbed sample equals
  what `scrub.py` writes; the two rule lists are identical; the zip holds the
  files byte for byte.
- Proof it bites: Step 1 runs the new tests before the fix.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `bun test kits/log-analysis` reports `0 fail`
- [ ] `grep -c '(?i:bearer)' kits/log-analysis/scrub/scrub.py kits/log-analysis/scrub/scrub.ps1` prints `1` for each file
- [ ] `grep -c 'Bb\]earer' kits/log-analysis/scrub/scrub.py kits/log-analysis/scrub/scrub.ps1` prints `0` for each file
- [ ] `git diff --stat -- kits/log-analysis/sample-logs kits/log-analysis/tools` prints nothing
- [ ] `git status --short` lists only the four in-scope files (and `plans/README.md`)
- [ ] Your report says whether the `scrub.ps1` tests **ran** or were **skipped** on your machine
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The rule lines or `main` do not match the excerpts in "Current state".
- After Step 2, `the committed app.scrubbed.log is what scrub.py writes today`
  fails. The new rules were measured to reproduce that file exactly; a
  difference means the sample changed or a pattern was mistyped. Do **not**
  regenerate `app.scrubbed.log` to make the test pass.
- `python3 --version` is older than 3.8, or a pattern raises `re.error`.
- `pwsh` is installed and a `scrub.ps1` test fails after Steps 2-3. The
  PowerShell patterns were not measured when this plan was written; report
  the exact error rather than changing one script's pattern away from the
  other's.
- `pwsh` is not installed: finish the plan, but state clearly in your report
  that the PowerShell half is unverified until CI runs it.

## Maintenance notes

- The scripts' own header says: add a rule to both files. The case table is
  now where a new rule's examples go, so both scripts are checked against it.
- The card rule deliberately over-matches (any 13 to 19 digit run). If a team
  needs timestamps or order numbers preserved, that is a rule to tighten on
  purpose with a new table row, not a reason to loosen the lookarounds.
- Lookbehind in Python must have a fixed width. That is why `api[_-]key` and
  `apikey` cannot share one rule, and why a second whitespace character after
  `Bearer` is not accepted. A reviewer should reject a "simplification" that
  makes a lookbehind variable-width: it works in PowerShell and fails in Python.
- Deferred on purpose: a shared corpus that also covers the browser scrubber
  in `src/utils/scrub.ts`, and header-style or JSON-style secrets.
