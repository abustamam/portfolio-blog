# De-slop PR 5: The Demo Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the intake demo on the site's palette and self-hosted fonts, and remove its pulsing pill, eyebrow, emoji icons, blur and glow.

**Architecture:** The demo is one standalone page, `src/pages/ai-demo/index.astro`, with its own `<html>`, an inline `<style>` and an inline script. It stays standalone. Its token block is replaced with the site's values (light by default, dark by `prefers-color-scheme`, since the page has no theme toggle), its fonts come from the `@fontsource` packages the site already ships, and the option cards become a plain list of buttons. Guards go in `tests/ai-demo.spec.ts`.

**Tech Stack:** Astro 5, plain CSS, Playwright, bun.

**Spec:** `docs/superpowers/specs/2026-12-09-deslop-design.md`, section "PR 5".

**Independent of PRs 1–4.** It touches only `src/pages/ai-demo/index.astro` and `tests/ai-demo.spec.ts`. If you need to change any other file, stop and report.

**Left alone on purpose:** everything under `#email-mock` (it is a picture of an email in someone's inbox, so its fixed light colors are the point); the input focus ring; the staged appearance of the timeline items and the email after submit (they show the workflow's steps happening); the form's fields, ids, `data-vertical` values and the `fetch('/api/ai-quiz/demo'` call.

**Serving constraint:** on `ai-demo.bustamam.tech`, nginx serves only `/`, `/_astro/*` and `/ai-demo/favicon.svg`. Fonts imported through Astro land under `/_astro/`, which is why they are imported in the frontmatter and not linked from `/fonts/`. An existing test enforces this.

---

### Task 0: Worktree

- [ ] **Step 1: Create the worktree**

```bash
cd /data/coding/blog
git fetch origin
git worktree add .claude/worktrees/deslop-demo -b feat/deslop-demo origin/main
cd .claude/worktrees/deslop-demo
bun install
```

---

### Task 1: The guards, failing

**Files:**
- Modify: `tests/ai-demo.spec.ts`

- [ ] **Step 1: Append to the end of the file**

`readFileSync`, `DIST`, `test` and `expect` are already defined at the top of this file.

```ts
test.describe('ai-demo: no decoration, site palette, self-hosted fonts', () => {
  const html = () => readFileSync(`${DIST}ai-demo/index.html`, 'utf8');

  test('the built page has no emoji icons, status pill or eyebrow', () => {
    const h = html();
    // Pictographs, miscellaneous symbols (☕ ⚡), and the envelope. Check marks (✓) are fine.
    expect(h).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2709}]/u);
    for (const s of ['live-pill', 'live-dot', 'pick-eyebrow', 'v-icon']) expect(h, s).not.toContain(s);
    expect(h).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });

  test('it requests nothing from another host and sets the heading in the site serif', async ({ page }) => {
    const external: string[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).hostname !== 'localhost') external.push(r.url());
    });
    await page.goto('/ai-demo/');
    await page.waitForLoadState('networkidle');
    expect(external).toEqual([]);
    const family = await page.locator('#view-pick h1').evaluate((el) => getComputedStyle(el).fontFamily);
    expect(family).toMatch(/^"?Newsreader/);
  });

  test('nothing blurs, glows or animates at rest', async ({ page }) => {
    await page.goto('/ai-demo/');
    await expect(page.locator('nav')).toHaveCSS('backdrop-filter', 'none');
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    const card = page.locator('.v-card').first();
    await card.hover();
    await page.waitForTimeout(300);
    await expect(card).toHaveCSS('transform', 'none');
  });

  for (const [scheme, bg] of [
    ['light', 'rgb(245, 244, 239)'],
    ['dark', 'rgb(10, 12, 16)'],
  ] as const) {
    test(`it uses the site's ${scheme} background when the reader prefers ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/ai-demo/');
      await expect(page.locator('body')).toHaveCSS('background-color', bg);
    });
  }
});
```

- [ ] **Step 2: Run and confirm they fail**

```bash
bun run build && bunx playwright test tests/ai-demo.spec.ts -g "no decoration"
```

Expected: exit code 1, 5 failed (the dark-scheme test fails because today's background is `rgb(12, 13, 18)`). If any of the five passes, stop and fix that guard.

- [ ] **Step 3: Commit**

```bash
git add tests/ai-demo.spec.ts
git commit -m "test(ai-demo): guard against decoration, third-party fonts and the off-site palette (failing)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 2: Fonts

**Files:**
- Modify: `src/pages/ai-demo/index.astro`

- [ ] **Step 1: Import the fonts in the frontmatter**

Directly under the opening `---`, above the existing comment, add:

```astro
import '@fontsource-variable/geist/index.css';
import '@fontsource-variable/newsreader/index.css';
```

- [ ] **Step 2: Delete the three Google Fonts tags**

```html
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Syne:wght@600;700;800&family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;1,9..40,400&display=swap" rel="stylesheet" />
```

- [ ] **Step 3: Point the two font tokens at the site faces**

In `:root`:

```css
      --display:   'Syne', sans-serif;
      --body:      'DM Sans', sans-serif;
```

becomes

```css
      --display:   'Newsreader Variable', 'Iowan Old Style', Georgia, serif;
      --body:      'Geist Variable', -apple-system, system-ui, sans-serif;
```

The one hard-coded `font-family: 'DM Sans', sans-serif;` further down becomes `font-family: var(--body);`.

- [ ] **Step 4: Fit the weights to a serif**

Syne was set at 700 and 800. In each of the five rules that set `font-family: var(--display)` (`.nav-logo`, `.pick-hero h1`, `.v-label`, and the two further down; find them with `grep -n "var(--display)" src/pages/ai-demo/index.astro`), set `font-weight: 500;` and, where `letter-spacing` is tighter than `-0.02em`, set it to `-0.02em`.

- [ ] **Step 5: Build and check the existing asset test still passes**

```bash
bun run build && bunx playwright test tests/ai-demo.spec.ts -g "posts to the intake route|requests nothing"
```

Expected: exit code 0, 2 passed. The first proves every asset path is still under `/_astro/` or the favicon.

- [ ] **Step 6: Commit**

```bash
git add src/pages/ai-demo/index.astro
git commit -m "fix(ai-demo): self-hosted Newsreader and Geist; no Google Fonts requests

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 3: Palette

**Files:**
- Modify: `src/pages/ai-demo/index.astro`

- [ ] **Step 1: Rename the tokens**

Longest names first, so `--amber` does not eat the others:

```bash
sed -i 's/--amber-border/--accent-border/g; s/--amber-dim/--accent-dim/g; s/--amber/--accent/g; s/--green/--ok/g' src/pages/ai-demo/index.astro
grep -n "amber\|--green" src/pages/ai-demo/index.astro
```

Expected: the only remaining matches are the class name `tl-badge-amber` (in the CSS and the script). It keeps its name.

- [ ] **Step 2: Replace the color tokens in `:root`**

Replace the color lines of the `:root` block (from `--bg` through `--green`/`--ok`, and `--radius`) with the following, keeping `--display`, `--body` and `--ease` as they are, and add the dark block directly after `:root`'s closing brace. The values are the site's, from `src/styles/global.css`.

```css
      --bg:            #f5f4ef;
      --surface:       #ffffff;
      --surface-2:     #f1efe6;
      --accent:        #1f6f43;
      --accent-dim:    #dbeadf;
      --accent-border: #9bbfa8;
      --text:          #0c0f14;
      --text-2:        #565c66;
      --border:        #dcdad2;
      --ok:            #1f6f43;
      --warn:          #9a5f00;
      --danger:        #b4432b;
      --radius:        4px;
```

```css
    @media (prefers-color-scheme: dark) {
      :root {
        --bg:            #0a0c10;
        --surface:       #10141a;
        --surface-2:     #181c24;
        --accent:        #8cff5c;
        --accent-dim:    #172010;
        --accent-border: #3d6b2c;
        --text:          #eceae3;
        --text-2:        #a3a8b0;
        --border:        #1c2129;
        --ok:            #8cff5c;
        --warn:          #ffb000;
        --danger:        #ff6b4a;
      }
    }
```

In `<head>`, add `<meta name="color-scheme" content="light dark" />` after the viewport meta.

- [ ] **Step 3: Replace hard-coded colors outside the email mock**

List them:

```bash
grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(' src/pages/ai-demo/index.astro
```

Skip the `:root` blocks and every line inside a rule whose selector starts with `#email-mock`. For the rest, apply this table (line numbers are from `origin/main` at `7cbea43` and will have shifted a little):

| Where | Today | Becomes |
| :--- | :--- | :--- |
| `nav` background (~71) | `rgba(12,13,18,0.92)` | `var(--bg)` |
| `input.invalid, select.invalid` (~256) | `#ef4444` | `var(--danger)` |
| `.form-error` border and text (~300) | `#c0392b` and any red beside it | `var(--danger)` |
| `.btn-submit` text (~312) | `#0C0D12` | `var(--bg)` |
| Success box (~333) | `rgba(34,197,94,0.12)` / `rgba(34,197,94,0.3)` | `var(--accent-dim)` / `var(--accent-border)` |
| Timeline line (~438) | `#252838` | `var(--border)` |
| Timeline done marker (~445–451) | green `rgba(34,197,94,…)` background, border, color | `var(--accent-dim)`, `var(--accent-border)`, `var(--ok)` |
| Timeline pending marker (~457–459) | amber `rgba(245,166,35,…)` and `#F5A623` | background `var(--surface-2)`, border `var(--border)`, color `var(--warn)` |
| Timeline title (~470) | `#EEEEF2` | `var(--text)` |
| Timeline detail (~476) | `#7E8299` | `var(--text-2)` |
| `.tl-badge-red` (~489) | red rgba values and `#f87171` | `background: color-mix(in srgb, var(--danger) 14%, transparent); color: var(--danger); border: 1px solid color-mix(in srgb, var(--danger) 40%, transparent);` |
| `.tl-badge-amber` (~490) | amber rgba values and `#F5A623` | the same three declarations with `var(--warn)` |

- [ ] **Step 4: Check nothing outside the mock is hard-coded**

```bash
awk '/#email-mock/ {next} /#[0-9a-fA-F]{6}\b|rgba?\(/ {print NR": "$0}' src/pages/ai-demo/index.astro
```

Expected: only the token lines of the two `:root` blocks, the input focus ring if it uses an rgba, and the `#email-mock` drop shadow line (handled in Task 4). Anything else gets a token.

- [ ] **Step 5: Build and run the palette guards**

```bash
bun run build && bunx playwright test tests/ai-demo.spec.ts -g "background when the reader prefers"
```

Expected: exit code 0, 2 passed.

- [ ] **Step 6: Commit**

```bash
git add src/pages/ai-demo/index.astro
git commit -m "fix(ai-demo): use the site palette, light and dark by preference

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 4: Decoration

**Files:**
- Modify: `src/pages/ai-demo/index.astro`

- [ ] **Step 1: The pulsing pill**

Delete from the markup:

```html
  <div class="live-pill">
    <span class="live-dot"></span>
    Interactive demo
  </div>
```

Delete from the CSS the `.live-pill` rule, the `.live-dot` rule and `@keyframes pulse`.

- [ ] **Step 2: The eyebrow**

Delete `<span class="pick-eyebrow">Automation demo</span>` and the `.pick-eyebrow` CSS rule.

- [ ] **Step 3: The blur and the glow**

In the `nav` rule, delete `backdrop-filter: blur(12px);`. In the `#email-mock` rule, replace `box-shadow: 0 8px 32px rgba(0,0,0,0.45);` with `box-shadow: none;` (the mock keeps its own 1px border).

- [ ] **Step 4: Emoji**

Delete the four lines `<span class="v-icon">…</span>` and the `.v-icon` CSS rule. In the script, change

```js
'🚨 SMS alert would go out: respond within 1 hour'
```

to

```js
'SMS alert would go out: respond within 1 hour'
```

and change the send button from `✉&nbsp; Send this reply&nbsp;<span …>` to `Send this reply&nbsp;<span …>`.

- [ ] **Step 5: Title and description**

The page is titled "See it in action" and described with "Experience client intake automation from both sides." Replace every occurrence (`<title>`, `og:title`, `twitter:title`; `description`, `og:description`, `twitter:description`):

- Title: `Client intake demo — Bustamam Technology`
- Description: `Fill in an intake form as a client would, then see what the business owner receives.`

Then run `grep -n "See it in action\|from both sides" tests/ai-demo.spec.ts src/pages/ai-demo/index.astro`. Expected: no output. Do not touch `tests/ai-guide-scrubber.spec.ts`: its "See it in action" is a heading in a guide, not this page.

- [ ] **Step 6: Commit**

```bash
git add src/pages/ai-demo/index.astro
git commit -m "fix(ai-demo): remove the pulsing pill, eyebrow, emoji icons, blur and glow

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 5: Options as a list

**Files:**
- Modify: `src/pages/ai-demo/index.astro`

- [ ] **Step 1: Replace the option-card CSS**

Replace everything from the `.vertical-grid {` rule through the `.v-card:hover .v-arrow { … }` rule (the grid, its 560px media rule, `.v-card`, `.v-card:hover`, `.v-label`, `.v-desc`, `.v-arrow`, and the arrow hover) with:

```css
    .vertical-grid {
      display: grid;
      grid-template-columns: 1fr;
      border-top: 1px solid var(--border);
    }
    .v-card {
      display: grid;
      grid-template-columns: 1fr auto;
      column-gap: 1rem;
      row-gap: 0.25rem;
      align-items: baseline;
      padding: 1.125rem 0;
      background: none;
      border: 0;
      border-bottom: 1px solid var(--border);
      border-radius: 0;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .v-card:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .v-label {
      grid-column: 1;
      font-family: var(--display);
      font-size: 1.25rem;
      font-weight: 500;
      color: var(--text);
      transition: color 150ms var(--ease);
    }
    .v-card:hover .v-label, .v-card:focus-visible .v-label { color: var(--accent); }
    .v-desc { grid-column: 1; font-size: 0.9375rem; color: var(--text-2); }
    .v-arrow {
      grid-column: 2;
      grid-row: 1 / span 2;
      align-self: center;
      font-size: 0.875rem;
      color: var(--accent);
      white-space: nowrap;
    }
```

The markup keeps its four `<button class="v-card" data-vertical="…">` elements and their `v-label`, `v-desc` and `v-arrow` spans; the script selects `.v-card` and reads `data-vertical`.

- [ ] **Step 2: Build and run the whole demo spec**

```bash
bun run build && bunx playwright test tests/ai-demo.spec.ts
```

Expected: exit code 0, 0 skipped. The submission tests (`?v=coffee`, the 429 and 503 cases, URL prefill) must pass unchanged.

- [ ] **Step 3: Commit**

```bash
git add src/pages/ai-demo/index.astro
git commit -m "refactor(ai-demo): business types are a plain list of buttons

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 6: Verify and open the PR

- [ ] **Step 1: Only the two files changed**

```bash
git diff --stat origin/main...HEAD
```

Expected: `src/pages/ai-demo/index.astro` and `tests/ai-demo.spec.ts` only.

- [ ] **Step 2: The whole suite**

```bash
bun run verify
```

Expected: exit code 0. Record `N passed`, confirm `0 skipped`.

- [ ] **Step 3: Look at it**

Run the dev server and screenshot `/ai-demo/` (the picker), `/ai-demo/?v=dental` (the form), and the result view after a submission with the network route mocked or the form's demo response, at 375px and 1280px, in light and dark, as one contact sheet beside `origin/main`. Check: text contrast on the submit button in both schemes; the email mock is readable on the dark background; the timeline's done, pending and priority states are still distinguishable from each other; the form's invalid state is visibly red.

- [ ] **Step 4: Push and open the PR**

```bash
git push -u origin feat/deslop-demo
gh pr create --title "fix(ai-demo): site palette and fonts, no decoration (de-slop 5/5)" --body "$(cat <<'EOF'
Fifth of five PRs from docs/superpowers/specs/2026-12-09-deslop-design.md. Independent of the other four.

- Site palette, light or dark by the reader's preference
- Newsreader and Geist, self-hosted; the page no longer requests Google Fonts
- No pulsing pill, eyebrow, emoji icons, nav blur or glow
- Business types are a plain list of buttons
- The email mock, the form and the submission flow are unchanged

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Report the PR URL, the passed and skipped numbers and the contact sheet.
