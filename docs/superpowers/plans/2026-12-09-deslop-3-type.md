# De-slop PR 3: Type Roles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop using the monospace face as the interface typeface. Mono stays for code, the terminal, and columns of figures; everything else a reader clicks or scans moves to Geist.

**Architecture:** Three component classes in `global.css` carry the UI text roles. A source-counting guard in `tests/slop.spec.ts` puts a ceiling on mono use outside the terminal. The conversion is mechanical and goes file by file under one decision rule and one mapping table.

**Tech Stack:** Astro 5, Tailwind 4 (`@layer components`), Playwright, bun.

**Spec:** `docs/superpowers/specs/2026-12-09-deslop-design.md`, section "PR 3".

**Starts after PR 2 has merged.**

---

## The decision rule

For every use of `font-mono` (a class) or `var(--font-mono)` (in a style block), ask what the text is:

| The text is | Typeface |
| :--- | :--- |
| Code, a command, a file path, a keyboard key, a prompt the reader is meant to copy | Mono. Leave it. |
| Inside `src/components/terminal/` or `TerminalWidget.astro` | Mono. Do not open these files. |
| A column of dates, years or durations that must line up down a list (it has `tabular-nums`) | Mono. Leave it. |
| A mock of someone else's interface in a guide (a chat screen, a spreadsheet cell) | Leave it as it is. |
| Anything else: nav, buttons, links, labels, captions, tags, form labels, bylines, back links, table headers | Geist, by the mapping below. |

When a case is not clearly in one row, treat it as "anything else".

## The mapping

| Today | Becomes |
| :--- | :--- |
| `font-mono text-12 text-faint tracking-caps uppercase` (and the `text-13 font-normal` and `tracking-[0.1em]` variants) on a label or small heading | `ui-label` |
| The same on a table or list column header | `ui-colhead` |
| `font-mono text-13 text-mute …` or `text-faint …` on a caption, byline, date in running text, or source note | `ui-meta` (keep any `text-mute` / `text-ink` color class after it) |
| `font-mono text-xs` / `text-13` on nav, a button or a link | swap `font-mono` for `font-sans`; make `text-xs` into `text-13` |
| `tracking-snug`, `tracking-loose`, `tracking-caps`, `tracking-[.04em]` on anything now sans | delete the class, except on `ui-colhead` |
| `uppercase` on anything now sans | delete the class, except on `ui-colhead` |
| `font-family: var(--font-mono)` in a style block, on a non-code element | `font-family: var(--font-sans)`; delete `letter-spacing` and `text-transform: uppercase` on the same rule unless it styles a table header |

Visible text that was written in lower case because it would be upper-cased by CSS (for example `based in`, `search posts`, `menu`) becomes sentence case: `Search posts`, `Menu`. Nav labels in `SiteHeader.astro` and footer links stay lower case: `tests/site-header.spec.ts` compares them exactly.

---

## File structure

| File | Action | Responsibility |
| :--- | :--- | :--- |
| `tests/slop.spec.ts` | Modify | Mono ceiling guard |
| `src/styles/global.css` | Modify | `.ui-label`, `.ui-meta`, `.ui-colhead` |
| `src/styles/ai.css` | Modify | AI-page roles: `.ai-kicker`, `.ai-label`, `.cohort-cta`, `.ai-link` |
| About 40 files under `src/pages`, `src/components`, `src/layouts`, `src/content/guides` | Modify | Apply the mapping |
| `src/pages/colophon.astro` | Modify | Typography entry matches reality |

---

### Task 0: Worktree and baseline

- [ ] **Step 1: Create the worktree**

```bash
cd /data/coding/blog
git fetch origin
git worktree add .claude/worktrees/deslop-type -b feat/deslop-type origin/main
cd .claude/worktrees/deslop-type
bun install
```

- [ ] **Step 2: Confirm PR 2 is in this tree**

```bash
test -f src/components/TerminalChrome.astro || echo chrome-gone; grep -rn '§' src | wc -l
```

Expected: `chrome-gone` and `0`.

- [ ] **Step 3: Measure the baseline**

```bash
X=(--exclude-dir=terminal --exclude-dir=content --exclude=TerminalWidget.astro)
echo "class: $(grep -rno "${X[@]}" 'font-mono' src | wc -l)"
echo "var:   $(grep -rno "${X[@]}" 'var(--font-mono)' src | wc -l)"
echo "files: $(grep -rc "${X[@]}" -E 'font-mono|var\(--font-mono\)' src | grep -vc ':0$')"
```

Write the three numbers down as BASELINE. On `origin/main` before PR 1 the first two were 240 and 90; PRs 1 and 2 lowered them.

---

### Task 1: The guard, failing

**Files:**
- Modify: `tests/slop.spec.ts`

- [ ] **Step 1: Add imports at the top of the file**

Below the existing `import { test, expect } from '@playwright/test';` add:

```ts
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
```

- [ ] **Step 2: Append to the end of the file**

```ts
// PR 3: mono is for code, the terminal and figures that line up.
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const MONO_EXEMPT = [/[\\/]components[\\/]terminal[\\/]/, /TerminalWidget\.astro$/, /[\\/]content[\\/]/];
// The number of mono uses left after the conversion. Lower it when you remove
// one; raising it needs a reason in the PR.
const MONO_CEILING = 120;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return /\.(astro|css|ts|mdx?)$/.test(e.name) ? [p] : [];
  });
}

function monoUses(): { total: number; byFile: [string, number][] } {
  const byFile: [string, number][] = [];
  for (const f of sourceFiles(SRC)) {
    if (MONO_EXEMPT.some((re) => re.test(f))) continue;
    const n = (readFileSync(f, 'utf8').match(/font-mono|var\(--font-mono\)/g) ?? []).length;
    if (n > 0) byFile.push([f.slice(SRC.length), n]);
  }
  byFile.sort((a, b) => b[1] - a[1]);
  return { total: byFile.reduce((s, [, n]) => s + n, 0), byFile };
}

test('mono is not the interface typeface', () => {
  const { total, byFile } = monoUses();
  expect(total, `mono uses by file: ${JSON.stringify(byFile.slice(0, 15))}`).toBeLessThanOrEqual(MONO_CEILING);
});

test('interface text renders in the sans face', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const family = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).fontFamily);
  for (const sel of ['nav[aria-label="Primary"] a', '#offers-heading', 'footer a', 'section[aria-labelledby="hero-heading"] a[href^="mailto:"]']) {
    expect(await family(sel), sel).toMatch(/^"?Geist/);
  }
});
```

- [ ] **Step 3: Run and confirm both fail**

```bash
bun run build && bunx playwright test tests/slop.spec.ts -g "mono is not|interface text"
```

Expected: exit code 1, 2 failed. The first reports a total near BASELINE's sum. If the first passes, the ceiling is above the baseline: stop and report the number.

- [ ] **Step 4: Commit**

```bash
git add tests/slop.spec.ts
git commit -m "test(slop): put a ceiling on mono outside the terminal (failing)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 2: The role classes

**Files:**
- Modify: `src/styles/global.css`

- [ ] **Step 1: Add after the `.page-shell` rule**

They go in `@layer components` so a Tailwind utility on the same element (`text-ink`, `mb-4`) still wins.

```css
/* ── UI text roles ────────────────────────────────── */
/* Mono is for code, the terminal and figures that must line up. Text a reader
   clicks or scans uses one of these. */
@layer components {
  .ui-label {
    font-family: var(--font-sans);
    font-size: var(--text-13);
    font-weight: 500;
    line-height: 1.4;
    color: var(--color-mute);
  }
  .ui-meta {
    font-family: var(--font-sans);
    font-size: var(--text-13);
    line-height: 1.4;
    color: var(--color-faint);
  }
  .ui-colhead {
    font-family: var(--font-sans);
    font-size: var(--text-12);
    font-weight: 500;
    letter-spacing: var(--tracking-loose);
    text-transform: uppercase;
    color: var(--color-faint);
  }
}
```

- [ ] **Step 2: Convert the rules already in `global.css`**

- `.post-list-header`: this is a column header row. Replace its `font-family`, `font-size`, `color`, `letter-spacing` and `text-transform` declarations with the five from `.ui-colhead` above (sans, `var(--text-12)`, weight 500, `var(--tracking-loose)`, uppercase, `var(--color-faint)`).
- `.post-row__compact-meta` (inside the `max-width: 1023px` block): `font-family: var(--font-sans);`.
- `.post-toc-details__summary`: `font-family: var(--font-sans); font-weight: 500;` and delete its `letter-spacing` and `text-transform` lines.
- Any other `var(--font-mono)` in this file: apply the decision rule. The `termBlink` cursor and `code`/`pre` rules stay.

- [ ] **Step 3: Commit**

```bash
git add src/styles/global.css
git commit -m "feat(type): add ui-label, ui-meta and ui-colhead roles

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 3: Shared components and layouts

**Files:**
- Modify: `src/components/SiteHeader.astro`, `SiteFooter.astro`, `ThemePicker.astro`, `PostToc.astro`, `AvailabilityCard.astro`, `WorkCard.astro`, `WorkSection.astro`, `CopyButton.astro`, `DraftBadge.astro`, `src/layouts/BlogPost.astro`, `GuidePage.astro`, `CohortPage.astro`, `src/components/ai/Letterhead.astro`

- [ ] **Step 1: Apply the mapping to each file**

Fixed points, so the result is the same whoever does it:

- `SiteHeader.astro`: primary nav `font-mono text-xs` becomes `font-sans text-13`; drawer nav `font-mono text-sm` becomes `font-sans text-base`; the `menu` and `search posts` labels become `ui-label` with text `Menu` and `Search posts`; the search inputs' `font-mono` becomes `font-sans`; the terminal toggle button keeps `font-mono` (it names the terminal).
- `SiteFooter.astro`: the `<footer>` class `font-mono text-13` becomes `font-sans text-13`.
- `ThemePicker.astro`: button and options `font-mono` become `font-sans`; drop `uppercase` and `tracking-wider` from the button; the two group labels become `ui-label` with text `Brightness` and `Color`.
- `PostToc.astro`: `.post-toc-eyebrow` becomes `ui-label`; the link list `font-mono text-xs` becomes `font-sans text-13`.
- `AvailabilityCard.astro`: button `font-mono text-xs tracking-snug` becomes `font-sans text-13 font-medium`; the address beside it becomes `ui-meta`.
- `WorkCard.astro` and `WorkSection.astro`: role and period lines become `ui-meta`; the year column in `WorkSection` (it has `tabular-nums`) keeps `font-mono`; the section `h2` becomes `ui-label`.
- `BlogPost.astro`: the meta strip above the title, the byline and the share button become sans (`ui-meta` for text, `font-sans text-13` for the button); the series prev/next nav `font-mono text-xs` becomes `font-sans text-13`; the right sidebar's inline `font-family:var(--font-mono)` becomes `var(--font-sans)` and its two label `div`s lose `letter-spacing` and `text-transform`.

- [ ] **Step 2: Build and run the tests that read these components**

```bash
bun run build && bunx playwright test tests/site-header.spec.ts tests/ai-guide-toc.spec.ts tests/home-hero.spec.ts tests/work.spec.ts tests/ai-ux.spec.ts
```

Expected: exit code 0. A failure on label text means a test compares a string whose case you changed; change the string in the component back only if the test pins lower case on purpose (the nav labels), otherwise update the test's expected string to the sentence-case text.

- [ ] **Step 3: Commit**

```bash
git add src/components src/layouts tests
git commit -m "refactor(type): shared components and layouts use the sans roles

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 4: Main-site pages

**Files:**
- Modify: `src/pages/index.astro`, `about.astro`, `contact.astro`, `colophon.astro`, `writing/index.astro`, `work/index.astro`, `work/[...slug].astro`, `series/index.astro`, `series/[...slug].astro`

- [ ] **Step 1: Apply the mapping to each file**

Fixed points:

- `index.astro`: the two hero buttons become `font-sans text-13 font-medium` (drop `tracking-snug`); the location line becomes `ui-meta`; the proof strip labels (`2020–24`, `writing`) become `ui-label` with `text-accent-ink`; `#offers-heading` and the `Selected work` heading become `ui-label`; every `font-mono text-13 text-accent` link becomes `font-sans text-13 text-accent`. The line `simulated shell · tap it and type help` becomes `ui-meta`, with the word `help` inside it wrapped as `<code class="font-mono">help</code>`.
- `writing/index.astro`: the search input placeholder `grep titles, tags, years...` becomes `Search titles, tags, years`; tag buttons become `font-sans text-13`; the date and length columns keep `font-mono` (they have `tabular-nums`); the tag chip becomes `font-sans text-12` without `uppercase`; `general audience` becomes `ui-label` with text `General audience`.
- `work/[...slug].astro`: the constant `sectionHeading` becomes `'ui-label m-0 mb-4 pb-2 border-b border-line'`.
- `colophon.astro`: the seven row labels become `ui-label`; inline `<code>` keeps `font-mono`.
- `contact.astro`: the three labels become `ui-label`; the email address link becomes `font-sans`; `github <span>→ github.com/abustamam</span>` becomes `GitHub <span class="text-faint">github.com/abustamam</span>` and likewise `RSS <span class="text-faint">/rss.xml</span>`.
- Every `← home` back link: `font-sans text-13 text-mute`, and the visible text becomes `← Home`.

- [ ] **Step 2: Update the colophon's typography entry**

Find the two lines beginning `<strong class="font-semibold">Mono:</strong>` and `<strong class="font-semibold">Sans:</strong>` and change their descriptions to:

- Mono: `used for code, the terminal and columns of figures.`
- Sans: `used for navigation, buttons and labels.`

- [ ] **Step 3: Build, run the suite's page tests, commit**

```bash
bun run build && bunx playwright test tests/home-hero.spec.ts tests/work.spec.ts tests/post-dates.spec.ts tests/reading-time.spec.ts tests/slop.spec.ts
```

Expected: exit code 0 except the mono-ceiling test, which may still fail until Task 5.

```bash
git add src/pages tests
git commit -m "refactor(type): main-site pages use the sans roles

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 5: AI pages, guides and their styles

**Files:**
- Modify: `src/styles/ai.css`, `src/pages/ai-training.astro`, `ai-quiz.astro`, `automation.astro`, `ai-training/reserved.astro`, `ai-guides/index.astro`, `ai-cohort/*.astro`, `src/components/ai/*.astro`, `src/components/guides/*.astro`, and the `<style>` blocks in `src/content/guides/*.mdx`

`src/pages/ai-demo/index.astro` is not touched here: PR 5 owns it.

- [ ] **Step 1: `ai.css` roles**

- `.ai-kicker`, `.ai-label`: `font-family: var(--font-sans)`; delete `letter-spacing` and `text-transform`; keep color and size. Then put the kicker strings that were written in lower case into sentence case in their pages (`ai training intake` becomes `AI training intake`, `small business · automation` becomes `Small business · automation`, `handout · session 1` becomes `Handout · session 1`, and so on for each `kicker=` prop and `.ai-kicker` element).
- `.cohort-cta`: `font-family: var(--font-sans); font-weight: 500;` and delete `letter-spacing`.
- `.ai-link`: `font-family: var(--font-sans);`.
- Every other `var(--font-mono)` in the file: apply the decision rule.

- [ ] **Step 2: Guide components and MDX style blocks**

Apply the decision rule file by file. Table headers (`.limits-table`, `.which-tool-table`, `.projects-table`, `.pfv-table`, `.model-table`, `.wx-sheet th`) keep their uppercase and tracking and switch to `var(--font-sans)`. Mock interfaces (`ChatScreen`, `AttachExamples`, the prompt text in `PromptBuilder`, `Scrubber`'s text areas, `ContextWindow`'s messages) are left alone where the mono face stands for typed or pasted text; their captions and controls move to sans.

- [ ] **Step 3: Build and run the AI and guide tests**

```bash
bun run build && bunx playwright test tests/ai-*.spec.ts tests/automation-inquiry.spec.ts
```

Expected: exit code 0. `tests/ai-guides-jargon.spec.ts` and `tests/ai-offer-copy.spec.ts` read copy; if one fails on a kicker's case, update the expected string to the new sentence-case text.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "refactor(type): AI pages and guides use the sans roles

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 6: Set the ceiling, verify, open the PR

- [ ] **Step 1: Count what is left**

```bash
X=(--exclude-dir=terminal --exclude-dir=content --exclude=TerminalWidget.astro)
grep -rno "${X[@]}" -E 'font-mono|var\(--font-mono\)' src | wc -l
grep -rc "${X[@]}" -E 'font-mono|var\(--font-mono\)' src | grep -v ':0$' | sort -t: -k2 -rn
```

Read the per-file list. Every remaining use must fall in one of the first four rows of the decision rule. Convert any that does not.

- [ ] **Step 2: Set `MONO_CEILING` to the measured total**

In `tests/slop.spec.ts`, replace `120` with the number from Step 1. If that number is above 120, list the remaining uses by file in the PR body with one line each on why it is mono.

- [ ] **Step 3: Prove the ceiling bites**

Add one stray `font-mono` to a class in `src/pages/about.astro`, run `bunx playwright test tests/slop.spec.ts -g "mono is not"` and confirm exit code 1; then `git checkout src/pages/about.astro` and confirm exit code 0.

- [ ] **Step 4: The whole suite**

```bash
bun run verify
```

Expected: exit code 0. Record `N passed`, confirm `0 skipped`.

- [ ] **Step 5: Look at it**

Screenshot `/`, `/work/`, `/work/salty/`, `/writing/`, one post, `/contact/`, `/colophon/`, `/ai-training/`, `/ai-guides/` and one guide at 375px and 1280px, light and dark, as one contact sheet, next to the same pages from `origin/main`. Check: labels are still distinguishable from body text without the uppercase; no label wraps where it used to fit; code samples and the home terminal are still mono.

- [ ] **Step 6: Push and open the PR**

```bash
git push -u origin feat/deslop-type
gh pr create --title "refactor: mono is for code, not for the interface (de-slop 3/5)" --body "$(cat <<'EOF'
Third of five PRs from docs/superpowers/specs/2026-12-09-deslop-design.md.

Mono stays for code, the terminal and columns of figures. Navigation, buttons, labels, captions and links use Geist through three role classes: ui-label, ui-meta, ui-colhead.

A source-counting guard holds the line; the baseline and final counts are below.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Add BASELINE and the final count to the PR body. Report the PR URL, the counts, the passed and skipped numbers and the contact sheet.
