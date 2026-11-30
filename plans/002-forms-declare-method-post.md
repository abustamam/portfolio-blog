# Plan 002: A form submitted without its script never puts a name or contact in the URL

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 7e6b956..HEAD -- src/pages/ai-cohort/intake.astro src/pages/ai-cohort/waitlist.astro src/pages/ai-quiz.astro src/components/guides/NotifyForm.astro src/components/guides/ModelMenu.astro src/components/TerminalWidget.astro src/components/terminal/TerminalModeShell.astro tests/forms-method.spec.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `7e6b956`, 2026-11-27

## Why this matters

Every form on the site is sent by a script that calls `preventDefault()` and
posts JSON. No `<form>` tag declares a `method`, so when that script has not
run (JavaScript off or blocked, a script error, or a click before the script
loads) the browser submits the form itself as a GET to the current page. The
typed name and email or WhatsApp number then appear in the address bar as
`?name=...&contact=...`, in browser history, and in the web server's access
log, which is kept for 30 days.

Measured on 2026-11-27 in a build of this commit with JavaScript disabled:
submitting the waitlist, intake and guides sign-up forms each produced a `GET`
navigation carrying the contact value. With `method="post"` on the tag the
same click produces a `POST` with an empty query string.

After this plan every form declares `method="post"`, and a test fails the
build if any form in the built site ever lacks it.

## Current state

There are eight `<form>` tags in seven files. None has a `method` attribute.

- `src/pages/ai-cohort/intake.astro:41` — cohort intake (fields include `name`, `contact`):

  ```astro
      <form id="cohort-intake" class="quiz" novalidate data-endpoint={endpoint} data-required-extras={requiredExtras}>
  ```

- `src/pages/ai-cohort/waitlist.astro:41` — cohort waitlist (`name`, `contact`, `note`):

  ```astro
      <form id="cohort-waitlist" class="quiz" novalidate data-endpoint={endpoint}>
  ```

- `src/components/guides/NotifyForm.astro:25` — sign-up under every guide (`contact`):

  ```astro
  <form class="notify" data-notify-form data-endpoint={endpoint} data-source={source} novalidate aria-labelledby={`${id}-title`}>
  ```

- `src/pages/ai-quiz.astro:183` — the quiz itself:

  ```astro
      <form id="ai-quiz" class="quiz" data-rise style="--i:3" novalidate data-endpoint={AI_QUIZ_ENDPOINT}>
  ```

- `src/pages/ai-quiz.astro:355` — sign-up on the quiz result (`name`, `contact`):

  ```astro
        <form id="result-notify" class="ai-card p-5 sm:p-6 mb-8 grid gap-3" novalidate data-endpoint={notifyEndpoint} aria-labelledby="result-notify-title">
  ```

- `src/components/guides/ModelMenu.astro:11` — an in-page chooser, never sent anywhere:

  ```astro
    <form class="quiz" data-mm-form>
  ```

- `src/components/terminal/TerminalModeShell.astro:114` — the terminal prompt, rendered on every page:

  ```astro
    <form id="terminal-prompt-form" class="shrink-0 flex h-12 items-center gap-2 border-t border-line px-4">
  ```

- `src/components/TerminalWidget.astro:130-134` — the home-page terminal prompt (tag spans several lines):

  ```astro
    <form
      id="widget-form"
      aria-label="Terminal"
      class="border-t border-line shrink-0 flex items-center gap-2 h-10 px-4"
    >
  ```

How the forms are sent today (do not change this) — example from
`src/pages/ai-cohort/waitlist.astro:95-96` and `:120-124`:

```ts
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    ...
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(p),
      });
```

The `fetch` call does not read the form's `method` attribute, so adding the
attribute cannot change how a scripted submit behaves.

Test conventions: Playwright specs live in `tests/*.spec.ts` and run against
`astro preview` serving `dist/`, so **the site must be rebuilt before the
tests see a source change**. An existing spec that reads `dist/` and one that
disables JavaScript, to model after:

```ts
// tests/ai-quiz.spec.ts:294-295
    const dist = join(process.cwd(), 'dist');
    const files = (readdirSync(dist, { recursive: true }) as string[]).filter((f) => /\.(html|js|json|xml|txt|md)$/.test(f));
```

```ts
// tests/ai-guides-notify.spec.ts:112-114
  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('says it needs JavaScript and gives the email address', async ({ page }) => {
```

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Install | `bun install --frozen-lockfile` | exit 0 |
| Browser for tests (once) | `bunx playwright install chromium` | exit 0 |
| Build | `bun run build` | exit 0 |
| New test only | `bunx playwright test tests/forms-method.spec.ts` | `4 passed` |
| Form-related specs | `bunx playwright test tests/terminal.spec.ts tests/ai-cohort-waitlist.spec.ts tests/ai-cohort-intake.spec.ts tests/ai-guides-notify.spec.ts tests/ai-quiz.spec.ts` | `63 passed` |
| Full Playwright suite | `bun run test` | 0 failed |

## Scope

**In scope** (the only files you should modify):
- `src/pages/ai-cohort/intake.astro`
- `src/pages/ai-cohort/waitlist.astro`
- `src/pages/ai-quiz.astro`
- `src/components/guides/NotifyForm.astro`
- `src/components/guides/ModelMenu.astro`
- `src/components/terminal/TerminalModeShell.astro`
- `src/components/TerminalWidget.astro`
- `tests/forms-method.spec.ts` (create)

**Out of scope** (do NOT touch, even though they look related):
- The `<script>` blocks that send the forms. They are correct.
- Adding an `action` attribute. The service only accepts JSON, so pointing a
  native form post at it would not save anything; that is a product decision.
- Making the forms work without JavaScript. Each page already shows a
  `<noscript>` note telling the person how to reach the owner.
- `services/ai-quiz-intake/**` — the server side is covered by another plan.

## Git workflow

This repository never commits to `main` and gives every change its own worktree:

```bash
git fetch origin
git worktree add .claude/worktrees/forms-method-post -b fix/forms-method-post origin/main
cd .claude/worktrees/forms-method-post
bun install --frozen-lockfile
```

- Commit style is conventional commits, as in `git log`:
  `fix(copy): use American spelling across src, with a spelling guard (#126) (#151)`.
  Suggested message: `fix(forms): declare method="post" so a native submit never puts contact details in the URL`.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Add the test, and watch it fail

Create `tests/forms-method.spec.ts` with exactly this content:

```ts
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

// Every <form> on the site is submitted by a script. When that script has not
// run (JavaScript off or blocked, or a click before it loads), the browser
// submits the form itself. Without method="post" that is a GET, and whatever
// was typed (name, email, WhatsApp number) lands in the URL and so in the
// server's access logs. Run after `bun run build`: the first test reads dist/.

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

test('every form in the built site declares method="post"', () => {
  const pages = (readdirSync(DIST, { recursive: true }) as string[]).filter((f) => f.endsWith('.html'));
  expect(pages.length).toBeGreaterThan(20);
  const missing: string[] = [];
  let forms = 0;
  for (const page of pages) {
    for (const [tag] of readFileSync(DIST + page, 'utf8').matchAll(/<form\b[^>]*>/gi)) {
      forms += 1;
      if (!/\smethod="post"/i.test(tag)) missing.push(`${page}: ${tag.slice(0, 80)}`);
    }
  }
  expect(forms).toBeGreaterThan(0);
  expect(missing).toEqual([]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const { path, form } of [
    { path: '/ai-cohort/waitlist/', form: '#cohort-waitlist' },
    { path: '/ai-cohort/intake/', form: '#cohort-intake' },
    { path: '/ai-guides/', form: '[data-notify-form]' },
  ]) {
    test(`${path}: the browser's own submit keeps the contact out of the URL`, async ({ page }) => {
      await page.goto(path);
      await page.locator(`${form} input[name="contact"]`).fill('reader@example.com');
      const [request] = await Promise.all([
        page.waitForRequest((r) => r.isNavigationRequest()),
        page.locator(`${form} button[type="submit"]`).click(),
      ]);
      expect(request.method()).toBe('POST');
      expect(request.url()).not.toContain('reader');
      expect(new URL(request.url()).search).toBe('');
    });
  }
});
```

Build, then run only this file, before changing any form:

**Verify**: `bun run build && bunx playwright test tests/forms-method.spec.ts`
→ `4 failed`. The first failure lists forms missing the attribute; the other
three say `Expected: "POST"` / `Received: "GET"`. (Measured on 2026-11-27.)
If any of the four passes at this point, the test does not bite — STOP.

### Step 2: Add `method="post"` to all eight form tags

Insert the attribute; change nothing else on each tag.

| File | Tag after the change |
|---|---|
| `src/pages/ai-cohort/intake.astro` | `<form id="cohort-intake" method="post" class="quiz" novalidate data-endpoint={endpoint} data-required-extras={requiredExtras}>` |
| `src/pages/ai-cohort/waitlist.astro` | `<form id="cohort-waitlist" method="post" class="quiz" novalidate data-endpoint={endpoint}>` |
| `src/components/guides/NotifyForm.astro` | ``<form class="notify" method="post" data-notify-form data-endpoint={endpoint} data-source={source} novalidate aria-labelledby={`${id}-title`}>`` |
| `src/pages/ai-quiz.astro` (line 183) | `<form id="ai-quiz" method="post" class="quiz" data-rise style="--i:3" novalidate data-endpoint={AI_QUIZ_ENDPOINT}>` |
| `src/pages/ai-quiz.astro` (line 355) | `<form id="result-notify" method="post" class="ai-card p-5 sm:p-6 mb-8 grid gap-3" novalidate data-endpoint={notifyEndpoint} aria-labelledby="result-notify-title">` |
| `src/components/guides/ModelMenu.astro` | `<form class="quiz" method="post" data-mm-form>` |
| `src/components/terminal/TerminalModeShell.astro` | `<form id="terminal-prompt-form" method="post" class="shrink-0 flex h-12 items-center gap-2 border-t border-line px-4">` |
| `src/components/TerminalWidget.astro` | add a line `method="post"` directly under the `id="widget-form"` line, same indentation |

**Verify**: `grep -rn --include='*.astro' '<form' src | wc -l` → `8`, and
`grep -rn --include='*.astro' 'method="post"' src | wc -l` → `8`.

### Step 3: Rebuild and run the tests

**Verify**: `bun run build && bunx playwright test tests/forms-method.spec.ts`
→ `4 passed`.

**Verify**: `bunx playwright test tests/terminal.spec.ts tests/ai-cohort-waitlist.spec.ts tests/ai-cohort-intake.spec.ts tests/ai-guides-notify.spec.ts tests/ai-quiz.spec.ts`
→ `63 passed`, 0 failed. (Measured with these exact edits on 2026-11-27. If
the count differs because specs were added since, 0 failed is the requirement.)

**Verify**: `bun run test` → 0 failed.

## Test plan

- New file `tests/forms-method.spec.ts`, four tests:
  - a scan of every `.html` file in `dist/` that fails if any `<form>` tag
    lacks `method="post"` (this is the guard for forms added later);
  - with JavaScript disabled, a native submit of the waitlist, intake and
    guides sign-up forms must be a `POST` with no query string.
- Pattern: `tests/ai-guides-notify.spec.ts` (JavaScript-off block) and
  `tests/ai-quiz.spec.ts:294-295` (reading `dist/`).
- Proof it bites: Step 1 shows `4 failed` before the fix.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `grep -rn --include='*.astro' '<form' src | wc -l` equals `grep -rn --include='*.astro' 'method="post"' src | wc -l` (both `8`)
- [ ] `bun run build` exits 0
- [ ] `bunx playwright test tests/forms-method.spec.ts` reports `4 passed`
- [ ] `bun run test` reports 0 failed
- [ ] `git status --short` lists only the eight in-scope files (and `plans/README.md`)
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- A form tag does not match its excerpt in "Current state", or
  `grep -rn --include='*.astro' '<form' src | wc -l` is not `8` before you start
  (a form was added or removed; the table in Step 2 is then incomplete).
- Step 1 does not report `4 failed` on the unmodified source.
- After Step 2, any existing spec fails that passed before your change.
- A page turns out to need a real GET form (for example a search box). Do
  not weaken the scan to allow it; report it.

## Maintenance notes

- New forms must declare `method="post"`; the `dist/` scan enforces it. If a
  genuine GET form is ever wanted (site search), add an explicit, named
  exception to the scan and make sure that form has no personal fields.
- Without JavaScript the submit now posts to the page's own URL. nginx
  answers a POST to a static file with an error page (expected 405; not
  measured on the production stack). The `<noscript>` note on each page already
  tells the person what to do, so this is acceptable, but a reviewer may
  prefer a friendlier fallback later.
- Operator follow-up, outside this plan: access logs from before this fix may
  hold `contact=` query strings. Searching the log store for `contact=` on
  `/ai-cohort/` and `/ai-guides/` paths shows whether any were recorded.
