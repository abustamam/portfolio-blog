# De-slop PR 1: Fake Status and Leakage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the decorative status dots, the status and stack text in the footer, and the redundant metadata grid, and correct the colophon.

**Architecture:** Deletions in four Astro files, one dead component removed, and a new Playwright guard file, `tests/slop.spec.ts`, that later PRs extend. The guard is written first and shown failing.

**Tech Stack:** Astro 5, Tailwind 4, Playwright, bun.

**Spec:** `docs/superpowers/specs/2026-12-09-deslop-design.md`, section "PR 1".

**How tests run here:** Playwright serves `dist/` through `astro preview`, so every test run needs a fresh build first: `bun run build && bunx playwright test <file>`. Never pipe the test command into `tail` or `grep`; read the exit code of the bare command.

---

## File structure

| File | Action | Responsibility |
| :--- | :--- | :--- |
| `tests/slop.spec.ts` | Create | Guard: decorative strings and dots stay gone |
| `src/components/SiteFooter.astro` | Modify | Footer without status or stack text |
| `src/pages/index.astro` | Modify | Hero location as plain text |
| `src/components/AvailabilityCard.astro` | Modify | Closing call to action without dot, pill or grid |
| `src/components/AuthorBio.astro` | Delete | Imported nowhere (MEASURED: `grep -rn AuthorBio src tests` finds only the file itself) |
| `src/pages/colophon.astro` | Modify | Correct accent color; plain lead |
| `src/content/work/fyc-preguntale.md` | Modify | Drop "seamless" |

---

### Task 0: Worktree

- [ ] **Step 1: Create the worktree from fresh main**

```bash
cd /data/coding/blog
git fetch origin
git worktree add .claude/worktrees/deslop-status -b feat/deslop-status origin/main
cd .claude/worktrees/deslop-status
bun install
```

Expected: `bun install` finishes in a few seconds with no errors. All later commands run from this directory.

---

### Task 1: The guard, failing

**Files:**
- Create: `tests/slop.spec.ts`

- [ ] **Step 1: Write the test file**

```ts
import { test, expect } from '@playwright/test';

// De-slop guard. Spec: docs/superpowers/specs/2026-12-09-deslop-design.md.
// Each check names something the site used to show that told a reader nothing
// about where they are, what a thing is, or what to do next.

export const PAGES = [
  '/',
  '/work/',
  '/writing/',
  '/about/',
  '/contact/',
  '/colophon/',
  '/writing/six-ways-i-fooled-myself-benchmarking/',
];

// PR 1: status and stack text.
const BANNED_TEXT = ['all systems nominal', 'built with astro', 'limited capacity', 'deep red'];

test.describe('no decorative status', () => {
  for (const path of PAGES) {
    test(`${path} shows no status or stack text and no footer dot`, async ({ page }) => {
      await page.goto(path);
      // innerText applies CSS text-transform, so compare in lower case.
      const body = (await page.locator('body').innerText()).toLowerCase();
      for (const s of BANNED_TEXT) expect(body, `"${s}" on ${path}`).not.toContain(s);
      await expect(page.locator('body > div > footer .rounded-full')).toHaveCount(0);
    });
  }

  test('the hero states the location as text, with no dot', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('section[aria-labelledby="hero-heading"]');
    await expect(hero.getByText('California, remote', { exact: true })).toBeVisible();
    await expect(hero.locator('.rounded-full.bg-accent')).toHaveCount(0);
  });

  test('the closing call to action shows the address and no metadata grid', async ({ page }) => {
    await page.goto('/');
    const cta = page.locator('section', { hasText: 'a few clients at a time' }).last();
    await expect(cta.getByText('admin@bustamam.tech', { exact: true })).toBeVisible();
    await expect(cta.locator('.rounded-full')).toHaveCount(0);
    await expect(cta).not.toContainText(/based in/i);
  });
});
```

- [ ] **Step 2: Run it against the untouched tree and confirm it fails**

```bash
bun run build && bunx playwright test tests/slop.spec.ts
```

Expected: exit code 1. All 7 page tests fail (`/colophon/` on `deep red`, the rest on `all systems nominal` or the footer dot), and both homepage tests fail. If any test passes, stop: the guard does not bite and must be fixed before going on.

- [ ] **Step 3: Commit the failing guard**

```bash
git add tests/slop.spec.ts
git commit -m "test(slop): guard against decorative status text and dots (failing)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 2: Footer

**Files:**
- Modify: `src/components/SiteFooter.astro`

- [ ] **Step 1: Replace the file's contents**

```astro
---
// SiteFooter.astro. `plain` adds the teaching credit on the AI training pages.
// The training link shows only while sign-ups are open (TRAINING.open).
import { TRAINING } from '../consts/aiCohort';
interface Props { plain?: boolean }
const { plain = false } = Astro.props;
const year = new Date().getFullYear();
---

<footer class="px-gutter py-7 border-t border-line bg-surface font-mono text-13 text-mute flex flex-col items-start gap-4 lg:flex-row lg:justify-between lg:items-center lg:flex-nowrap">
  <div class="flex gap-5 items-center flex-wrap">
    <span>© {year} bustamam.tech</span>
    {TRAINING.open && <a href="/ai-training/" class="text-mute no-underline">ai training</a>}
    <a href="/rss.xml" class="text-mute no-underline">rss</a>
    <a href="/feed.json" class="text-mute no-underline">json feed</a>
    <a href="/colophon" class="text-mute no-underline">colophon</a>
    <span class="text-faint" data-counting-line>no cookies or trackers</span>
  </div>
  {plain && (
    <div class="flex gap-5 items-center flex-wrap">
      <span class="text-faint">taught by Rasheed Bustamam</span>
      <a href="/about" class="text-mute no-underline">about me</a>
      <a href="/contact" class="text-mute no-underline">contact</a>
    </div>
  )}
</footer>
```

- [ ] **Step 2: Commit**

```bash
git add src/components/SiteFooter.astro
git commit -m "fix(footer): drop the status dot and the stack line

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 3: Hero location

**Files:**
- Modify: `src/pages/index.astro`

- [ ] **Step 1: Replace the pill**

Find:

```astro
            <div class="inline-flex items-center gap-2 mt-1.5 py-1 px-2.5 bg-accent-bg text-accent-ink rounded-sm font-mono text-12 tracking-loose uppercase">
              <span class="w-1.5 h-1.5 rounded-full bg-accent"></span>
              California · remote
            </div>
```

Replace with:

```astro
            <div class="mt-1 font-mono text-13 text-mute">California, remote</div>
```

- [ ] **Step 2: Commit**

```bash
git add src/pages/index.astro
git commit -m "fix(home): state the location as text, not a status pill

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 4: Closing call to action

**Files:**
- Modify: `src/components/AvailabilityCard.astro`

- [ ] **Step 1: Replace the file's contents**

The `$ ` prefix and arrow on the button stay for now; PR 2 removes them and `tests/home-hero.spec.ts:131` still pins the current name.

```astro
---
// AvailabilityCard.astro — closing call to action on the homepage and under posts
---

<section class="px-gutter py-14 border-t border-line bg-surface">
  <div class="max-w-lg">
    <p class="font-serif text-2xl text-ink leading-snug tracking-tight m-0 mb-3">
      I have a day job, so I only take <em class="italic text-accent">a few clients at a time</em>.
    </p>
    <p class="font-serif text-base text-mute leading-relaxed m-0 mb-6">
      If you're a founder or CTO with a first version to build, or a decision you don't
      want to get wrong, email me. If I don't have room, I'll say so.
    </p>
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <a
        href="mailto:admin@bustamam.tech"
        class="inline-block bg-ink text-bg border border-ink transition-colors duration-150 hover:bg-accent hover:border-accent py-2.5 px-4.5 rounded-sm font-mono text-xs tracking-snug no-underline"
      >
        $ start a conversation →
      </a>
      <span class="font-mono text-13 text-mute">admin@bustamam.tech</span>
    </div>
  </div>
</section>
```

- [ ] **Step 2: Commit**

```bash
git add src/components/AvailabilityCard.astro
git commit -m "fix(cta): drop the dot, the capacity pill and the metadata grid

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 5: Delete the unused author bio

**Files:**
- Delete: `src/components/AuthorBio.astro`

- [ ] **Step 1: Confirm nothing imports it**

```bash
grep -rn "AuthorBio" src tests
```

Expected: no output other than lines inside `src/components/AuthorBio.astro` itself. If any other file appears, stop and report; do not delete.

- [ ] **Step 2: Delete and commit**

```bash
git rm src/components/AuthorBio.astro
git commit -m "chore: remove AuthorBio, which nothing imports

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 6: Colophon and one case study

**Files:**
- Modify: `src/pages/colophon.astro`
- Modify: `src/content/work/fyc-preguntale.md`

- [ ] **Step 1: Colophon lead**

Find:

```astro
      How this site is made — the honest accounting of tools, type, and decisions.
```

Replace with:

```astro
      How this site is made.
```

- [ ] **Step 2: Colophon accent color**

Find `Accent color is a deep red.` and replace with `The accent color is green; the theme menu also offers amber and blue.`

(`--color-accent` is `#1f6f43` in `src/styles/global.css`.)

- [ ] **Step 3: Case-study copy**

In `src/content/work/fyc-preguntale.md`, find:

```
Built the cross-platform mobile application using Expo and React Native, enabling seamless communication workflows.
```

Replace with:

```
Built the cross-platform mobile application using Expo and React Native.
```

- [ ] **Step 4: Commit**

```bash
git add src/pages/colophon.astro src/content/work/fyc-preguntale.md
git commit -m "fix(copy): correct the colophon's accent color; plainer lead and case study

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 7: Verify and open the PR

- [ ] **Step 1: The guard passes**

```bash
bun run build && bunx playwright test tests/slop.spec.ts
```

Expected: exit code 0, 9 passed, 0 skipped.

- [ ] **Step 2: The whole suite**

```bash
bun run verify
```

Expected: exit code 0. Record the Playwright line `N passed` and confirm `0 skipped`; a skipped browser test counts as a failure. If `tests/ai-ux.spec.ts` or `tests/ai-counting-line.spec.ts` fail, the footer edit broke the `plain` branch or removed `data-counting-line`; fix that, do not edit the tests.

- [ ] **Step 3: Look at it**

Start the dev server on a free port and screenshot `/`, `/colophon/` and one post at 375px and 1280px, light and dark. Assemble one contact sheet. Check: the footer is one row on desktop, the hero name block is not misaligned by the missing pill, the call to action wraps cleanly at 375px.

- [ ] **Step 4: Push and open the PR**

```bash
git push -u origin feat/deslop-status
gh pr create --title "fix: remove decorative status and stack text (de-slop 1/5)" --body "$(cat <<'EOF'
First of five PRs from docs/superpowers/specs/2026-12-09-deslop-design.md.

- Footer: no status dot, no "all systems nominal", no "built with astro"
- Hero: location is plain text
- Closing call to action: no dot, no capacity pill, no metadata grid; the address is shown as text
- AuthorBio removed (imported nowhere)
- Colophon: accent color corrected to green

New guard: tests/slop.spec.ts, shown failing on main before the change.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Report the PR URL, the passed and skipped counts, and the contact sheet.
