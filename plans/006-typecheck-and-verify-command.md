# Plan 006: The repo typechecks in CI, and one command runs every check

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 7e6b956..HEAD -- package.json bun.lock tsconfig.json .github/workflows/ci.yml playwright.config.ts src/components/SiteHeader.astro src/components/ThemePicker.astro src/components/terminal/terminal-commands.ts src/lib/og-ai.ts src/lib/og-card.ts scripts/build-wordmark.ts tests services/ai-quiz-intake/test`
> Other plans in this folder add tests and CI steps, so changes under `tests/`,
> `services/ai-quiz-intake/test/` and new steps in `ci.yml` are expected and
> are not a mismatch. A change to `package.json` scripts or dependencies, or to
> the source files listed in Step 3, is: compare against "Current state" and
> treat a mismatch as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED
- **Depends on**: none required. Run it **after** plans 001-005 if they are going to be executed, because they add test code this plan must typecheck.
- **Category**: dx
- **Planned at**: commit `7e6b956`, 2026-11-27

## Reviewer amendments (2026-11-30, after the first execution)

Four things in this plan were wrong or untested. Where they conflict with
the text below, these win:

1. **Pin `typescript@^5`, not `^6`.** `@astrojs/check` accepts `^5 || ^6`.
   The lockfile already resolves 5.9.3 for Astro's own build dependencies,
   and two of them declare ranges that exclude 6 (`tsconfck`: `^5.0.0`;
   `zod-to-ts`: `^4.9.4 || ^5.0.2`). MEASURED: with `^5` the lockfile's
   `typescript` entry is unchanged from `main`, `astro check` reports 0
   errors and the build exits 0. Read every `^6` below as `^5`.
2. **The one-line `declare module 'opentype.js';` is not enough.** It leaves
   four errors on `opentype.Font`. `src/opentype.d.ts` needs a small typed
   declaration of the members the code uses (`parse`, `Font`, `Glyph`,
   `Path`), with no `any`.
3. **`resolveCd` never returns `null`.** Its declared type is
   `VirtualCwd | null`, but every return path yields a string, so nothing
   throws today. The three `next === null ||` guards satisfy the compiler
   and change no behavior. Only the `og-ai.ts` change is a behavior fix.
4. **The done criterion `grep -c '"typescript": "^6' package.json` prints 0
   on macOS** (`^` is treated as an anchor). Use `grep -c -F`.

## Why this matters

The project is TypeScript in strict mode (`tsconfig.json` extends
`astro/tsconfigs/strict`), but nothing ever runs the type checker: there is no
`typescript` or `@astrojs/check` dependency and no script or CI step for it.
`astro build` does not typecheck. Measured on 2026-11-27 in a throwaway copy
of this commit, `astro check` reports **43 errors in 12 files**. Most are
missing null checks the compiler cannot see, but three are a real defect: the
social-card code reads a color that does not exist and writes the text
`undefined` into the image markup. Six more are a path that throws at runtime
in the terminal instead of printing "No such file or directory".

There is also no single command that runs what CI runs. `bun run test` only
starts Playwright, against whatever `dist/` happens to be on disk, so a stale
build passes or fails for the wrong reasons.

After this plan `bun run check` reports 0 errors and runs in CI, the existing
brand-metadata check runs in CI too, and `bun run verify` builds and runs
every check in order.

## Current state

- `package.json` — scripts today (lines 5-15):

  ```json
    "scripts": {
      "dev": "node scripts/build-log-kit.mjs && astro dev",
      "build": "node scripts/build-log-kit.mjs && astro build",
      "preview": "astro preview",
      "astro": "astro",
      "verify:brand": "npm run build && node scripts/verify-brand-metadata.mjs",
      "test": "playwright test",
      "test:ui": "playwright test --ui",
      "kit": "node scripts/build-log-kit.mjs",
      "build:wordmark": "bun scripts/build-wordmark.ts"
    },
  ```

  `devDependencies` holds only fonts, `@playwright/test` and `opentype.js`.
  The package manager is **bun** (`bun.lock` is committed; CI installs with
  `bun install --frozen-lockfile`).

- `tsconfig.json` (whole file):

  ```json
  {
    "extends": "astro/tsconfigs/strict",
    "include": [".astro/types.d.ts", "**/*"],
    "exclude": ["dist"],
    "compilerOptions": {
      "strictNullChecks": true
    }
  }
  ```

  Leave this file unchanged. Measured: `astro check` does **not** pick up
  nested checkouts under `.claude/worktrees/` (a deliberately broken `.ts`
  file placed there was not reported), so no extra `exclude` is needed.

- `.github/workflows/ci.yml` — one job, `build-and-test`. The steps this plan
  adds go between these two existing steps:

  ```yaml
        - name: Check internal links in dist
          run: node scripts/check-links.mjs dist

        - name: Test the quiz intake service
          run: bun test services/ai-quiz-intake
  ```

  (Another plan may have added a `Check nginx redirects` step after the link
  check. If it is there, add the new steps after it.)

- `scripts/verify-brand-metadata.mjs` — checks the built pages' social
  metadata. Measured on a fresh build of this commit: exit 0, "55 pages
  checked". It is never run in CI today.

- Measured facts about the toolchain that this plan depends on:
  - An unpinned `typescript` resolves to 7.x, and `astro check` then refuses
    to run: *"The TypeScript module loaded (found 7.0.2) does not expose the
    programmatic API that `astro check` relies on"*. TypeScript must be `^6`.
  - Without an explicit `@types/node`, an old transitive copy (17.x) is used
    and produces extra, misleading errors. With `@types/node@^22` the count
    is 43.
  - Versions that produced the 43: `@astrojs/check` 0.9.12, `typescript` 6.x,
    `@types/bun` 1.4.5, `@types/node` 22.20.7.

- The 43 errors, by file (line:column, as reported at commit `7e6b956`):

  | File | Count | Errors |
  |---|---|---|
  | `src/components/SiteHeader.astro` | 16 | `'btn'`/`'panel'`/`'backdrop' is possibly 'null'` at 112:9, 119:7, 120:7, 121:7, 128:7, 129:7, 130:7, 132:7, 136:14; `Property 'focus' does not exist on type 'Element'` at 124:24, 160:16, 165:17; `Property 'value' does not exist on type 'HTMLElement'` at 172:20, 172:37, 176:18, 176:37 |
  | `src/components/ThemePicker.astro` | 7 | `'label'`/`'root'`/`'popover'`/`'btn' is possibly 'null'` at 97:7, 99:7, 103:7, 110:7, 111:7, 115:7, 116:7 |
  | `src/components/terminal/terminal-commands.ts` | 6 | `'string \| null' is not assignable to 'string'` at 242:20, 245:4, 253:19, 259:20, 267:20, 270:4 |
  | `src/lib/og-ai.ts` | 3 | `Property 'faint' does not exist on type '{ bg; ink; mute; line; accent }'` at 85:100, 148:42, 188:119 |
  | `services/ai-quiz-intake/test/notify.test.ts` | 3 | conversion to `typeof fetch` at 93:14; `Property 'message' does not exist on type 'void \| Error'` at 97:16, 98:16 |
  | `tests/motion.spec.ts` | 2 | `A spread argument must either have a tuple type or be passed to a rest parameter` at 138:41, 176:45 |
  | `playwright.config.ts` | 1 | `Type 'ProcessEnv' has no properties in common with type '{ PORT?: string }'` at 5:41 |
  | `tests/ai-guide-term.spec.ts` | 1 | same `ProcessEnv` error at 18:32 |
  | `tests/preview-port.spec.ts` | 1 | same `ProcessEnv` error at 43:45 |
  | `tests/terminal.spec.ts` | 1 | `Parameter 'page' implicitly has an 'any' type` at 3:35 |
  | `src/lib/og-card.ts` | 1 | `Could not find a declaration file for module 'opentype.js'` at 7:22 |
  | `scripts/build-wordmark.ts` | 1 | same `opentype.js` error at 15:22 |

- Code behind the largest groups, so you can recognize it:

  `src/components/SiteHeader.astro:101-108` and `:110-125` — the elements are
  looked up once, checked once, then used inside hoisted functions where the
  compiler no longer knows they are non-null:

  ```ts
      const btn = document.getElementById('site-nav-open');
      const panel = document.getElementById('site-nav-panel');
      ...
      if (!btn || !panel || !backdrop) return;

      function focusables() {
        return Array.from(
          panel.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
      }
  ```

  `src/components/terminal/terminal-commands.ts:237-246` — `resolveCd` returns
  `string | null`, and `isValidCwd` calls `.replace` on its argument, so a
  `null` here throws today:

  ```ts
  	if (alias === 'ls') {
  		const pathArg = args[0];
  		let cwd = state.cwd;
  		if (pathArg) {
  			const next = resolveCd(cwd, pathArg);
  			if (!isValidCwd(next, data)) {
  				return { next: state, lines: [`ls: cannot access '${pathArg}': No such file or directory`] };
  			}
  			cwd = next;
  		}
  ```

  `src/lib/og-ai.ts:5-7` and `:85` — `C` is the shared palette from
  `og-card.ts` (`{ bg, ink, mute, line, accent }`); `faint` exists only on the
  local `S`:

  ```ts
  import { C, OG_HEIGHT, OG_WIDTH, black, esc, footer, mono, serif, textPath, width, wrap } from './og-card';

  const S = { surface: '#ffffff', faint: '#686d76', soft: '#e8e6dd', accentBg: '#dbeadf', accentInk: '#0f3f23', danger: '#b4432b' };
  ...
      out.push(`<circle cx="${IX + 20}" cy="${y + 19}" r="8" fill="none" stroke="${on ? C.accent : C.faint}" stroke-width="2"/>`);
  ```

  `tests/support/previewPort.ts:30` — the signature behind the three
  `ProcessEnv` errors:

  ```ts
  export function previewPort(dir: string, env: { PORT?: string }, linked = isLinkedWorktree(dir)): number {
  ```

- Conventions to match: browser scripts in `.astro` files already use
  non-null assertions and typed lookups, for example
  `src/components/guides/NotifyForm.astro:62-65`:

  ```ts
      const status = form.querySelector<HTMLElement>('[data-notify-status]')!;
      const input = form.querySelector<HTMLInputElement>('input[name="contact"]')!;
  ```

  Use the same two tools (`!` and `querySelector<T>` / `as T | null`). Do not
  restructure code to satisfy the compiler.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Install | `bun install --frozen-lockfile` | exit 0 |
| Typecheck (after Step 1) | `bun run check` | `0 errors`, exit 0 |
| Build | `bun run build` | exit 0 |
| Link check | `node scripts/check-links.mjs dist` | `0 broken` |
| Brand check | `node scripts/verify-brand-metadata.mjs` | `Brand metadata verification passed` |
| Service tests | `bun test services/ai-quiz-intake` | `0 fail` |
| Kit tests | `bun test kits/log-analysis` and `bun test kits/data-analysis` | `0 fail` |
| Browser for tests (once) | `bunx playwright install chromium` | exit 0 |
| Playwright | `bun run test` | 0 failed |

## Scope

**In scope** (the only files you should modify):
- `package.json`, `bun.lock`
- `.github/workflows/ci.yml` — add two steps
- `src/opentype.d.ts` (create)
- `tests/support/previewPort.ts` — the `env` parameter type only
- The files in the error table above, for type-only fixes, plus the two
  behavior-affecting fixes named in Step 3 (`og-ai.ts`, `terminal-commands.ts`)
- Any test file added by plans 001-005 that `bun run check` reports, for
  type-only fixes

**Out of scope** (do NOT touch, even though they look related):
- `tsconfig.json` — no change is needed (see "Current state").
- Compiler strictness. Do not add `skipLibCheck`, `// @ts-ignore`,
  `// @ts-expect-error`, `any` casts, or loosen `strict` to reach zero.
- The 18 *hints* `astro check` prints (unused variables and the like). Hints
  do not fail the command.
- Refactoring `SiteHeader.astro`, `ThemePicker.astro` or the terminal.
- `playwright.config.ts` settings (`retries`, `workers`), CI caching, action
  version pins.
- `CLAUDE.md`, `README.md`.

## Git workflow

This repository never commits to `main` and gives every change its own worktree:

```bash
git fetch origin
git worktree add .claude/worktrees/typecheck-verify -b chore/typecheck-and-verify origin/main
cd .claude/worktrees/typecheck-verify
bun install --frozen-lockfile
```

- Commit style is conventional commits, as in `git log`:
  `fix(copy): use American spelling across src, with a spelling guard (#126) (#151)`.
  Make at least three commits so the review is readable:
  1. `chore(dx): add astro check with pinned TypeScript 6`
  2. `fix(types): resolve the type errors astro check reports` (call out the
     two behavior fixes in the body)
  3. `ci: typecheck and check brand metadata; add bun run verify`
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Add the type checker and a `check` script

```bash
bun add -d @astrojs/check 'typescript@^6' @types/bun '@types/node@^22'
```

Then add this line to `package.json` `scripts`, after `"astro": "astro",`:

```json
    "check": "astro check",
```

**Verify**: `grep -E '"(typescript|@astrojs/check|@types/bun|@types/node)"' package.json`
→ four lines, and the `typescript` line reads `"^6"` or `"^6.x.y"`. It must
not start with `^7`.

**Verify**: `git diff --stat` → only `package.json` and `bun.lock` changed.

### Step 2: Record the baseline

**Verify**: `bun run check; echo "exit=$?"` → ends with a summary like
`- 43 errors`, and `exit=1`. Save the full output to compare against.

The number is 43 at commit `7e6b956`. It may be slightly different if other
plans have landed. What matters is the list: every error must be in a file
from the table in "Current state" or in a test file added by plans 001-005.
If an error is in any other file, STOP.

### Step 3: Fix the errors, one file at a time

Run `bun run check` after each file and confirm that file's errors are gone
and no new ones appeared. Rules for every fix: **no change in what the code
does**, except the two items marked *behavior fix* below.

1. **`src/opentype.d.ts`** (create) — fixes `og-card.ts` and `build-wordmark.ts`:

   ```ts
   // opentype.js ships no type declarations.
   declare module 'opentype.js';
   ```

2. **`tests/support/previewPort.ts`** — fixes `playwright.config.ts`,
   `tests/ai-guide-term.spec.ts`, `tests/preview-port.spec.ts`. Change the
   parameter type only:

   ```ts
   export function previewPort(dir: string, env: Record<string, string | undefined>, linked = isLinkedWorktree(dir)): number {
   ```

3. **`tests/terminal.spec.ts:3`** — add the type and import it:
   `import { test, expect, type Page } from '@playwright/test';` and
   `async function clearTerminalState(page: Page) {`.

4. **`tests/motion.spec.ts:138` and `:176`** — the spread of
   `(i % 2 ? CASE_STUDY_TO_HOME : HOME_TO_CASE_STUDY)` loses its tuple type.
   Destructure first, then pass plain arguments:

   ```ts
   const [selector, url] = i % 2 ? CASE_STUDY_TO_HOME : HOME_TO_CASE_STUDY;
   ... await navigate(page, selector, url) ...
   ```

5. **`services/ai-quiz-intake/test/notify.test.ts`** — line 93: change
   `as typeof fetch` to `as unknown as typeof fetch`. Lines 95-98: type the
   caught value once, `const err = (await notify(row).catch((e) => e)) as Error;`.
   If another plan already changed this file, keep its changes.

6. **`src/components/ThemePicker.astro`** and
   **`src/components/SiteHeader.astro`** — the elements are already checked
   for `null` before use; the compiler loses that inside the hoisted
   functions. Fix at the *lookup*, not at every use, wherever the file already
   has an early `return` for missing elements:
   - for the `possibly 'null'` errors, re-bind once after the existing guard,
     or add `!` at the use — whichever touches fewer lines; never remove or
     reorder the existing guard;
   - `Property 'focus' does not exist on type 'Element'`:
     `panel.querySelectorAll<HTMLElement>(...)` in `focusables()`;
   - `Property 'value' does not exist on type 'HTMLElement'`: type the two
     lookups, `document.getElementById('nav-search-input') as HTMLInputElement | null`
     and the same for `'search-input'`.

7. **`src/lib/og-ai.ts`** — *behavior fix*. Replace `C.faint` with `S.faint`
   at lines 85, 148 and 188. Today those three places put the literal text
   `undefined` where a color belongs; after the change they use `#686d76`,
   which is what `S.faint` on line 7 defines. Three generated social-card
   images will look slightly different. Say so in the commit body.

8. **`src/components/terminal/terminal-commands.ts`** — *behavior fix*. In
   the three blocks at lines 237-246 (`ls`), 249-258 (`cd`) and 261-271
   (`open`), change the condition `if (!isValidCwd(next, data))` to
   `if (next === null || !isValidCwd(next, data))`. Nothing else. Today a
   `null` from `resolveCd` makes `isValidCwd` throw; with the guard the user
   gets the existing "No such file or directory" line instead.

**Verify**: `bun run check; echo "exit=$?"` → `- 0 errors` and `exit=0`.

**Verify**: `git diff origin/main | grep -cE '^\+.*(@ts-ignore|@ts-expect-error|skipLibCheck|as any)'`
→ `0` (your changes add no suppression).

### Step 4: Prove nothing else moved

**Verify**, in this order, each must succeed:

1. `bun run build` → exit 0
2. `node scripts/check-links.mjs dist` → `0 broken`
3. `node scripts/verify-brand-metadata.mjs` → `Brand metadata verification passed`
4. `bun test services/ai-quiz-intake` → `0 fail`
5. `bun test kits/log-analysis` → `0 fail`
6. `bun test kits/data-analysis` → `0 fail`
7. `bun run test` → 0 failed (this includes `tests/terminal.spec.ts`,
   `tests/site-header.spec.ts` and `tests/ai-social-cards.spec.ts`, which
   cover the files changed in Step 3)

### Step 5: Add `verify`, and run the new checks in CI

Add to `package.json` `scripts`, after the `"check"` line:

```json
    "verify": "bun run build && node scripts/check-links.mjs dist && node scripts/verify-brand-metadata.mjs && bun run check && bun test services/ai-quiz-intake && bun test kits/log-analysis && bun test kits/data-analysis && playwright test",
```

In `.github/workflows/ci.yml`, add these two steps after
`Check internal links in dist` (and after `Check nginx redirects` if that
step exists), before `Test the quiz intake service`:

```yaml
      - name: Check brand metadata in dist
        run: node scripts/verify-brand-metadata.mjs

      - name: Typecheck
        run: bun run check
```

**Verify**: `bun run verify; echo "exit=$?"` → `exit=0`.

**Verify**: `grep -c -E "name: (Typecheck|Check brand metadata in dist)" .github/workflows/ci.yml` → `2`.

### Step 6: Prove the type check bites

Temporarily add a line to the end of `src/consts.ts`:
`export const __typecheckProbe: number = 'not a number';`

**Verify**: `bun run check; echo "exit=$?"` → reports `1 errors` (naming
`src/consts.ts`) and `exit=1`.

Remove the line again.

**Verify**: `git diff --stat -- src/consts.ts` → prints nothing, and
`bun run check` is back to `0 errors`.

## Test plan

- No new test files. The new gate is `astro check` itself, proven to fail on
  a deliberate type error in Step 6.
- Regression safety for the Step 3 edits is the existing suites in Step 4.
- The two behavior fixes are covered indirectly (`tests/ai-social-cards.spec.ts`
  builds and checks the card images; `tests/terminal.spec.ts` drives `ls`,
  `cd` and `open`). If you can show a terminal input that reaches the `null`
  branch, add one case to `tests/terminal.spec.ts` in the style of its
  neighbors; if you cannot find one quickly, say so in your report instead.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `bun run check` exits 0 with `0 errors`
- [ ] `bun run verify` exits 0
- [ ] `grep -c '"typescript": "^6' package.json` prints `1`
- [ ] `grep -c -E "name: (Typecheck|Check brand metadata in dist)" .github/workflows/ci.yml` prints `2`
- [ ] `git diff origin/main -- tsconfig.json` prints nothing
- [ ] `git diff origin/main | grep -cE '^\+.*(@ts-ignore|@ts-expect-error|skipLibCheck|as any)'` prints `0`
- [ ] `git diff --stat origin/main` lists only in-scope files
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- `bun add` installs TypeScript 7, or `bun run check` prints the message about
  the "programmatic API". Pin `typescript@^6`; if that version cannot be
  installed, stop.
- The Step 2 baseline contains an error in a file that is neither in the
  table nor a test added by plans 001-005.
- Fixing an error seems to need a change in what the code does, other than
  the two behavior fixes this plan names.
- A suite in Step 4 fails that passes on `origin/main`. Revert your last file
  and report which fix caused it.
- `bun run check` takes more than five minutes or runs out of memory.
- `bun.lock` changes entries unrelated to the four added packages and their
  dependencies.

## Maintenance notes

- `typescript` is pinned below 7 because `astro check` cannot load 7.x yet
  (tracked upstream at https://github.com/withastro/roadmap/discussions/1321).
  Revisit the pin when `@astrojs/check` supports it.
- `bun run test` still runs Playwright against whatever is in `dist/`. Use
  `bun run verify` for a trustworthy local run. Deferred on purpose: making
  Playwright refuse to start when `dist/` is older than `src/`.
- Deferred on purpose: CI caching, the single Playwright worker, and surfacing
  tests that only pass on retry.
- If `scripts/check-nginx.sh` exists it is not part of `verify` because it
  needs Docker; CI runs it.
- Reviewer: read the `og-ai.ts` and `terminal-commands.ts` hunks as behavior
  changes, and everything else as type-only. Reject any hunk that adds a cast
  to `any`.
