# De-slop PR 2: Eyebrows and the Fake Window Bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the `§`, `$` and `№` furniture, the numbering, the fake window bar and the two fake controls, and move the two real controls from that bar into the site header.

**Architecture:** `TerminalChrome.astro` is deleted. `SiteHeader.astro` gains a `tools` prop and renders the terminal toggle and the theme picker, keeping their element ids so the terminal shell and existing tests keep working. Everything else is text and markup deletion, guarded by additions to `tests/slop.spec.ts`.

**Tech Stack:** Astro 5, Tailwind 4, Playwright, bun.

**Spec:** `docs/superpowers/specs/2026-12-09-deslop-design.md`, section "PR 2".

**Starts after PR 1 has merged.** This plan edits files PR 1 changed.

**How tests run here:** `bun run build && bunx playwright test <file>`. Read the bare command's exit code; never pipe it.

---

## File structure

| File | Action | Responsibility |
| :--- | :--- | :--- |
| `tests/slop.spec.ts` | Modify | Add the PR 2 guards |
| `src/components/TerminalChrome.astro` | Delete | The fake window bar |
| `src/components/SiteHeader.astro` | Modify | Hosts the terminal toggle, theme picker and a real search link |
| `src/layouts/BaseLayout.astro` | Modify | Stops rendering the bar; passes `tools` |
| `src/components/ThemePicker.astro` | Modify | Label shows brightness only |
| `src/pages/index.astro`, `contact.astro`, `colophon.astro`, `work/index.astro`, `work/[...slug].astro`, `writing/index.astro` | Modify | Labels, numbering, button names |
| `src/components/PostToc.astro`, `AvailabilityCard.astro`, `src/layouts/BlogPost.astro`, `GuidePage.astro` | Modify | Labels, button name, word counts |
| `src/styles/global.css` | Modify | Writing list loses its number column |
| `src/pages/ai-training.astro` | Modify | Kickers that repeat their heading |
| `tests/home-hero.spec.ts`, `tests/ai-guide-toc.spec.ts`, `tests/ai-ux.spec.ts` | Modify | Strings and wording that change |

---

### Task 0: Worktree and anchors

- [ ] **Step 1: Create the worktree**

```bash
cd /data/coding/blog
git fetch origin
git worktree add .claude/worktrees/deslop-eyebrows -b feat/deslop-eyebrows origin/main
cd .claude/worktrees/deslop-eyebrows
bun install
```

- [ ] **Step 2: Confirm PR 1 is in this tree**

```bash
grep -c "all systems nominal" src/components/SiteFooter.astro; test -f tests/slop.spec.ts && echo guard-present; test -f src/components/AuthorBio.astro || echo authorbio-gone
```

Expected: `0`, `guard-present`, `authorbio-gone`. If not, stop: PR 1 has not merged.

- [ ] **Step 3: Record the starting counts**

```bash
grep -rn '§' src | wc -l
grep -rnE '^\s*\$ [a-z]' src --include='*.astro' | wc -l
```

Expected: `25` and `3` (26 and 4 before PR 1 removed `AuthorBio`). Put both numbers in the PR body.

---

### Task 1: The guards, failing

**Files:**
- Modify: `tests/slop.spec.ts`

- [ ] **Step 1: Append to the end of the file**

```ts
// PR 2: eyebrows, numbering and the fake window bar.
const CASE_STUDY = '/work/salty/';
const GUIDE_WITH_TOC = '/ai-guides/job-search/';

test.describe('no tactical furniture', () => {
  for (const path of [...PAGES, CASE_STUDY, GUIDE_WITH_TOC]) {
    test(`${path} has no section marks, no numero column, no prompt-prefixed controls`, async ({ page }) => {
      await page.goto(path);
      const body = await page.locator('#terminal-inert-siblings').innerText();
      expect(body, `§ on ${path}`).not.toContain('§');
      expect(body, `№ on ${path}`).not.toContain('№');
      const names = await page
        .locator('#terminal-inert-siblings a, #terminal-inert-siblings button')
        .evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()));
      expect(names.filter((n) => n.startsWith('$ '))).toEqual([]);
    });
  }

  test('the window bar is gone and its two real controls live in the header', async ({ page }) => {
    await page.goto('/about/');
    await expect(page.getByText('rasheed@bustamam')).toHaveCount(0);
    await expect(page.locator('button[aria-label$="(unavailable)"]')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('limited availability');
    await expect(page.locator('header #terminal-expand-btn')).toBeVisible();
    await expect(page.locator('header #theme-picker-btn')).toBeVisible();
    await expect(page.locator('#theme-picker-btn')).not.toContainText(/inherit/i);
  });

  for (const width of [320, 375]) {
    test(`the header fits at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      for (const sel of ['#terminal-expand-btn', '#theme-picker-btn', '#site-nav-open']) {
        const box = await page.locator(sel).boundingBox();
        expect(box, sel).not.toBeNull();
        expect(box!.x, sel).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, sel).toBeLessThanOrEqual(width);
      }
    });
  }

  test('the header search is a link that lands on the writing search', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/about/');
    await page.locator('#site-search-link').click();
    await expect(page).toHaveURL(/\/writing\/?$/);
    await expect(page.locator('#search-input')).toBeFocused();
  });

  test('the writing list has no static sort label and no word counts', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/writing/');
    const main = await page.locator('#terminal-inert-siblings').innerText();
    expect(main).not.toMatch(/sort:/i);
    expect(main).not.toMatch(/\d[\d,]*\s+w\b/);
    await expect(page.locator('.post-row__idx')).toHaveCount(0);
  });
});
```

`#terminal-inert-siblings` is the wrapper in `BaseLayout.astro` around the header, page and footer. Scoping to it keeps the terminal shell, where `$` is a real prompt, out of the check.

- [ ] **Step 2: Run and confirm the new tests fail**

```bash
bun run build && bunx playwright test tests/slop.spec.ts
```

Expected: exit code 1. The PR 1 tests pass. In the new block: `/`, `/work/`, `/writing/`, `/contact/`, `/colophon/`, the post, the case study and the guide fail on `§`, `№` or `$ `; the window-bar test, the search-link test and the writing-list test fail. Two exceptions pass on `main` and that is expected: the two "header fits" tests (they protect the new header layout, which does not exist yet) and the furniture test for `/about/` (that page has none). If any other new test passes, stop and fix the guard.

- [ ] **Step 3: Commit**

```bash
git add tests/slop.spec.ts
git commit -m "test(slop): guard against section marks, prompt prefixes and the fake window bar (failing)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 2: Move the controls into the header and delete the bar

**Files:**
- Modify: `src/components/SiteHeader.astro`
- Modify: `src/layouts/BaseLayout.astro`
- Delete: `src/components/TerminalChrome.astro`
- Modify: `tests/ai-ux.spec.ts`

- [ ] **Step 1: `SiteHeader.astro` frontmatter**

After the line `import { TRAINING } from '../consts/aiCohort';` add:

```astro
import ThemePicker from './ThemePicker.astro';

interface Props {
  /** Terminal toggle and theme picker. Off on AI pages, whose letterhead has its own theme picker. */
  tools?: boolean;
}
const { tools = true } = Astro.props;
```

After the existing line that defines `ariaCurrent`, add:

```astro
const onWriting = path === '/writing';
```

- [ ] **Step 2: `SiteHeader.astro` header row**

Replace everything from `<button` with `id="site-nav-open"` through the closing `</nav>` of the `aria-label="Primary"` nav (the hamburger button, then the desktop nav with its search `div`) with:

```astro
    <div class="flex items-center gap-3 lg:gap-7 min-w-0">
      <nav class="hidden lg:flex items-center gap-7 font-mono text-xs" aria-label="Primary">
        {NAV.map((item) => {
          const current = isCurrent(item.match);
          return <a href={item.href} class:list={[current ? 'text-ink' : 'text-mute', 'no-underline']} aria-current={ariaCurrent(item)}>{item.label}</a>;
        })}
        <a
          href="/writing"
          id="site-search-link"
          class="flex items-center gap-1.5 py-1.25 px-2.5 border border-line rounded-sm text-faint text-13 no-underline transition-colors hover:border-ink"
        >
          <svg width="10" height="10" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.5"/>
            <path d="M10.5 10.5l3 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          <span>search</span>
          {onWriting && <span class="text-12 py-px px-1.25 bg-kbd rounded-sm text-mute">⌘K</span>}
        </a>
      </nav>

      {tools && (
        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            id="terminal-expand-btn"
            class="shrink-0 rounded-sm border border-line bg-surface px-2 py-1.5 font-mono text-12 tracking-snug text-mute transition-colors hover:border-ink hover:text-ink"
            aria-pressed="false"
            aria-label="Enter terminal mode"
          >
            <span data-terminal-expand-label>Terminal</span>
          </button>
          <ThemePicker />
        </div>
      )}

      <button
        type="button"
        class="lg:hidden shrink-0 p-3 -mr-3"
        id="site-nav-open"
        aria-expanded="false"
        aria-controls="site-nav-panel"
        aria-label="Open menu"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" stroke-linecap="round"/>
        </svg>
      </button>
    </div>
```

The search link's class list deliberately has no `text-ink`: `tests/site-header.spec.ts` treats any primary-nav link with that class as the current section.

- [ ] **Step 3: `SiteHeader.astro` script**

Inside the existing IIFE, immediately before its closing `})();`, add:

```ts
    // The desktop search link. On the writing index it focuses the search box
    // in place; anywhere else it lets the link navigate and asks the writing
    // index to focus the box when it loads (it already reads this flag).
    document.getElementById('site-search-link')?.addEventListener('click', (e) => {
      if (mainSearch) {
        e.preventDefault();
        mainSearch.focus();
        return;
      }
      try {
        sessionStorage.setItem('site:focus-search', '1');
      } catch {
        /* ignore */
      }
    });
```

`mainSearch` is already defined at the top of that IIFE as `document.getElementById('search-input')`.

- [ ] **Step 4: `BaseLayout.astro`**

Remove the line `import TerminalChrome from '../components/TerminalChrome.astro';`.

Find:

```astro
    {chrome === 'letterhead' ? <Letterhead /> : <TerminalChrome path={chromePath} />}
    <div id="terminal-inert-siblings">
      <SiteHeader />
```

Replace with:

```astro
    {chrome === 'letterhead' && <Letterhead />}
    <div id="terminal-inert-siblings">
      <SiteHeader tools={chrome !== 'letterhead'} />
```

In the `Props` comment, change `no terminal bar, a plainer footer` to `a letterhead bar, no terminal toggle, a plainer footer`. Leave `chromePath` and `<TerminalModeShell initialPath={chromePath} />` as they are: the shell uses it as its starting directory.

- [ ] **Step 5: Delete the bar**

```bash
git rm src/components/TerminalChrome.astro
grep -rn "TerminalChrome\|chrome-traffic-green" src tests
```

Expected from the grep: only comment lines, in `ThemePicker.astro` ("replaces ThemeToggle in TerminalChrome") and `ai/Letterhead.astro`. Reword those two comments to say "the site header" instead. No import or id reference may remain.

- [ ] **Step 6: Reword the one test title that names the bar**

In `tests/ai-ux.spec.ts`, change the title

```ts
  test('AI pages show the letterhead, not the terminal bar; other pages keep the terminal bar', async ({ page }) => {
```

to

```ts
  test('AI pages show the letterhead and no terminal toggle; other pages have the toggle', async ({ page }) => {
```

Its assertions stay as they are and must still pass.

- [ ] **Step 7: Run the affected tests**

```bash
bun run build && bunx playwright test tests/ai-ux.spec.ts tests/site-header.spec.ts tests/terminal.spec.ts tests/motion.spec.ts
```

Expected: exit code 0. If a "header fits" guard later fails at 320px, do not shrink text or hide a control to make it pass; stop and report the measured overflow in pixels.

- [ ] **Step 8: Commit**

```bash
git add -A src/components src/layouts tests/ai-ux.spec.ts
git commit -m "refactor(header): move the terminal toggle and theme picker into the header; delete the fake window bar

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 3: Theme picker label

**Files:**
- Modify: `src/components/ThemePicker.astro`

- [ ] **Step 1: The label shows brightness only**

In `syncUI`, find:

```ts
      const icon = brightness === 'dark' ? '☾' : '☀';
      // The color name is dropped below `sm`: the full label made the chrome bar
      // overflow narrow phones (320px). The menu still shows the color.
      const suffix = document.createElement('span');
      suffix.className = 'hidden sm:inline';
      suffix.textContent = ` · ${color}`;
      label!.replaceChildren(`${icon} ${brightness}`, suffix);
```

Replace with:

```ts
      const icon = brightness === 'dark' ? '☾' : '☀';
      // Below `sm` the label is the icon alone, so the header fits a 320px phone.
      const word = document.createElement('span');
      word.className = 'hidden sm:inline';
      word.textContent = ` ${brightness}`;
      label!.replaceChildren(icon, word);
      btn!.setAttribute('aria-label', `Theme: ${brightness}`);
```

`color` is still used below for the menu check marks; leave that.

- [ ] **Step 2: The menu says "default", not "inherit"**

Find:

```astro
      <span class="w-2 h-2 rounded-full bg-accent shrink-0"></span> inherit
```

Replace with:

```astro
      <span class="w-2 h-2 rounded-full bg-accent shrink-0"></span> default
```

Keep `data-color="inherit"` and the stored value; only the visible word changes.

- [ ] **Step 3: Commit**

```bash
git add src/components/ThemePicker.astro
git commit -m "fix(theme): the picker label shows brightness only

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 4: Section marks

The rule: a `§` label that sits above a heading saying the same thing is deleted; any other becomes plain words in sentence case. Classes are left alone here; PR 3 changes the typeface.

**Files:**
- Modify: `src/pages/index.astro`, `src/pages/contact.astro`, `src/pages/colophon.astro`, `src/pages/work/index.astro`, `src/pages/work/[...slug].astro`, `src/components/PostToc.astro`, `src/layouts/BlogPost.astro`, `src/layouts/GuidePage.astro`
- Modify: `tests/ai-guide-toc.spec.ts`

- [ ] **Step 1: Make each edit in this table**

| File | Find | Replace with |
| :--- | :--- | :--- |
| `index.astro` | `§ what you can hire me for</h2>` | `What you can hire me for</h2>` |
| `index.astro` | `<div class="font-mono text-12 text-faint tracking-caps uppercase">§ selected work</div>` | `<h2 class="font-mono text-12 text-faint tracking-caps uppercase font-normal m-0">Selected work</h2>` |
| `contact.astro` | `§ email</div>` | `Email</div>` |
| `contact.astro` | `§ elsewhere</div>` | `Elsewhere</div>` |
| `contact.astro` | `§ consulting</div>` | `Consulting</div>` |
| `colophon.astro` | `§ framework`, `§ styling`, `§ typography`, `§ design`, `§ hosting`, `§ ai tooling`, `§ feeds` | `Framework`, `Styling`, `Typography`, `Design`, `Hosting`, `AI tooling`, `Feeds` |
| `work/index.astro` | `§ Case studies` | `Case studies` |
| `work/index.astro` | `§ Recent engagements` | `Recent engagements` |
| `work/index.astro` | `title="§ Timeline"` | `title="Timeline"` |
| `work/[...slug].astro` | `§ The situation`, `§ What I did`, `§ How it went`, `§ Sources` | `The situation`, `What I did`, `How it went`, `Sources` |
| `PostToc.astro` | the comment `// "§ contents" sidebar` | `// "Contents" sidebar` |
| `PostToc.astro` | `<summary class="post-toc-details__summary">§ contents</summary>` | `<summary class="post-toc-details__summary">Contents</summary>` |
| `PostToc.astro` | the line `      § contents` inside `.post-toc-eyebrow` | `      Contents` |
| `BlogPost.astro` | `§ about this post</div>` | `This post</div>` |
| `BlogPost.astro` | `§ series</div>` | `Series</div>` |
| `GuidePage.astro` | `"§ contents" sidebar` in the comment | `"Contents" sidebar` |

- [ ] **Step 2: Nothing is left**

```bash
grep -rn '§' src
```

Expected: no output.

- [ ] **Step 3: Update the pinned string**

In `tests/ai-guide-toc.spec.ts`, change both the comment near line 4 (`"§ contents" sidebar` to `"Contents" sidebar`) and:

```ts
    await expect(toc.locator('summary')).toHaveText('§ contents');
```

to:

```ts
    await expect(toc.locator('summary')).toHaveText('Contents');
```

`toHaveText` compares DOM text, not the upper-cased rendering, so `Contents` is right.

- [ ] **Step 4: Commit**

```bash
git add src tests/ai-guide-toc.spec.ts
git commit -m "fix(labels): drop section marks; labels are plain words

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 5: Button names

**Files:**
- Modify: `src/pages/index.astro`, `src/components/AvailabilityCard.astro`
- Modify: `tests/home-hero.spec.ts`

- [ ] **Step 1: Replace the three button labels**

| File | Find | Replace with |
| :--- | :--- | :--- |
| `index.astro` | `            $ start a conversation →` | `            Start a conversation` |
| `index.astro` | `            $ see my work →` | `            See my work` |
| `AvailabilityCard.astro` | `        $ start a conversation →` | `        Start a conversation` |

- [ ] **Step 2: Update the two pinned names**

In `tests/home-hero.spec.ts`:

```ts
    await expect(page.getByRole('link', { name: '$ start a conversation →' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: '$ see my work →' })).toBeVisible();
```

becomes:

```ts
    await expect(page.getByRole('link', { name: 'Start a conversation' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'See my work' })).toBeVisible();
```

Leave the two lines after them alone: `~ $ whoami` and `04  ai coding tools, checked` are terminal output, where a prompt and numbering are real.

- [ ] **Step 3: Commit**

```bash
git add src/pages/index.astro src/components/AvailabilityCard.astro tests/home-hero.spec.ts
git commit -m "fix(buttons): name buttons for what they do, without a shell prompt

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 6: Numbering and word counts

**Files:**
- Modify: `src/pages/index.astro`, `src/pages/work/index.astro`, `src/pages/work/[...slug].astro`, `src/pages/writing/index.astro`, `src/layouts/BlogPost.astro`, `src/styles/global.css`

- [ ] **Step 1: Home offers**

In `index.astro`, find:

```astro
          <div class="flex items-baseline gap-3 mb-2">
            <span class="font-mono text-xs text-accent">{String(i + 1).padStart(2, '0')}</span>
            <h3 class="font-serif text-lg font-medium text-ink m-0">{offer.title}</h3>
          </div>
```

Replace with:

```astro
          <h3 class="font-serif text-lg font-medium text-ink m-0 mb-2">{offer.title}</h3>
```

Then change `{offers.map((offer, i) => (` to `{offers.map((offer) => (`. The list stays an `<ol>`: `tests/home-hero.spec.ts` selects `#offers-heading + ol h3` and the order is meaningful.

- [ ] **Step 2: Work index**

In `work/index.astro`, find:

```astro
            <div class="grid grid-cols-[3rem_1fr] gap-x-5 max-[640px]:grid-cols-1 max-[640px]:gap-y-3">
              <div class="font-mono text-13 text-faint tracking-caps pt-2">{pad(i + 1)}</div>
```

Replace with:

```astro
            <div>
```

Change `{flagships.map((entry, i) => {` to `{flagships.map((entry) => {`, and delete the line `const pad = (n: number) => String(n).padStart(2, '0');` from the frontmatter. The inner `<div>` that held the entry keeps its content; check the closing tags still balance (the wrapper `div` you edited still closes where the grid did).

- [ ] **Step 3: Case-study page**

In `work/[...slug].astro`, delete:

```astro
        {flagship && caseNumber && (
          <div class="font-mono text-13 text-faint tracking-caps uppercase mb-4">Case study {pad(caseNumber)}</div>
        )}
```

Then run `grep -n "caseNumber\|\bpad\b" 'src/pages/work/[...slug].astro'` and delete the now-unused `pad` and `caseNumber` definitions it shows. `bun run check` in Task 9 fails on an unused variable only if it is reported as an error; remove them regardless.

- [ ] **Step 4: Writing list markup**

In `writing/index.astro`:

Delete the static sort label:

```astro
      <div class="w-full ml-0 lg:w-auto lg:ml-auto font-mono text-13 text-faint">
        sort: <span class="text-ink">recent ↓</span>
      </div>
```

Change the column header row from

```astro
      <div>№</div><div>date</div><div>title · dek</div><div>tag</div><div class="text-right">length</div><div></div>
```

to

```astro
      <div>date</div><div>title</div><div>tag</div><div class="text-right">length</div><div></div>
```

Delete the index cell:

```astro
          <div class="post-row__idx font-mono text-13 text-faint tracking-snug tabular-nums">
            {String(i + 1).padStart(3, '0')}
          </div>
```

Delete the word count from the compact meta:

```astro
              {post.data.words != null && (
                <span class="post-row__words"> · {post.data.words.toLocaleString()} w</span>
              )}
```

Delete the word count from the length column:

```astro
            {post.data.words && <span class="text-faint">{post.data.words.toLocaleString()} w</span>}
```

`i` is still used by `i === firstGeneralIdx` and `i === 0`, so the `.map((post, i)` signature stays.

- [ ] **Step 5: Writing list grid**

In `src/styles/global.css`, in both `.post-list-header` and `.post-row`, change

```css
  grid-template-columns: 48px 110px 1fr 150px 90px 24px;
```

to

```css
  grid-template-columns: 110px 1fr 150px 90px 24px;
```

In the `@media (max-width: 1023px)` block, remove `.post-row__idx,` from the selector list. Delete these two rules entirely:

```css
.post-row__words {
  display: none;
}
```

```css
@media (min-width: 640px) and (max-width: 1023px) {
  .post-row__words {
    display: inline !important;
  }
}
```

- [ ] **Step 6: Post page**

In `src/layouts/BlogPost.astro`, change

```astro
              <span>{readMin} min read{words ? ` · ${words.toLocaleString()} words` : ''}</span>
```

to

```astro
              <span>{readMin} min read</span>
```

and delete

```astro
          {words && <div style="color:var(--color-faint);">{words.toLocaleString()} words</div>}
```

If `words` is then unused in the frontmatter destructuring, remove it there. Run `bunx playwright test tests/reading-time.spec.ts` after the next build; if it asserts a rendered word count, stop and report which assertion, do not delete it.

- [ ] **Step 7: Commit**

```bash
git add src
git commit -m "fix(lists): remove decorative numbering and word counts; drop the static sort label

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 7: Kickers that repeat their heading

**Files:**
- Modify: `src/pages/ai-training.astro`

- [ ] **Step 1: Delete three lines**

```astro
      <p class="ai-kicker">In every track</p>
```

```astro
      <p class="ai-kicker">Three tracks</p>
```

```astro
      <p class="ai-kicker">How it works</p>
```

Each sits directly above an `<h2 class="ai-h2">` that says the same thing. Leave every other kicker, including `Before you decide` and `your track` on the quiz.

- [ ] **Step 2: Commit**

```bash
git add src/pages/ai-training.astro
git commit -m "fix(training): drop kickers that repeat their heading

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 8: Verify and open the PR

- [ ] **Step 1: The guard passes**

```bash
bun run build && bunx playwright test tests/slop.spec.ts
```

Expected: exit code 0, 0 skipped.

- [ ] **Step 2: The whole suite**

```bash
bun run verify
```

Expected: exit code 0. Record `N passed` and confirm `0 skipped`.

- [ ] **Step 3: Recount**

```bash
grep -rn '§' src | wc -l
grep -rnE '^\s*\$ [a-z]' src --include='*.astro' | wc -l
```

Expected: `0` and `0`.

- [ ] **Step 4: Look at it**

Screenshot `/`, `/work/`, `/work/salty/`, `/writing/`, one post, `/contact/`, `/colophon/` and `/ai-training/` at 320px, 375px and 1280px, light and dark, as one contact sheet. Check: the header controls do not wrap or collide with the logo at 320px; the theme menu opens fully on screen from its new position; the writing list columns line up without the number column; `/ai-training/` still shows the letterhead and one theme picker.

- [ ] **Step 5: Push and open the PR**

```bash
git push -u origin feat/deslop-eyebrows
gh pr create --title "fix: remove eyebrow furniture and the fake window bar (de-slop 2/5)" --body "$(cat <<'EOF'
Second of five PRs from docs/superpowers/specs/2026-12-09-deslop-design.md.

- The window bar is gone; the terminal toggle and theme picker are in the header
- No section marks, shell-prompt button names, numero column, decorative numbering or word counts
- The header search is a real link; the static "sort" label is gone
- Three training-page kickers that repeated their heading are gone

Counts before and after are in the description below; guards added to tests/slop.spec.ts were shown failing first.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Add the before and after counts from Task 0 and Step 3 to the PR body. Report the PR URL, the passed and skipped counts, and the contact sheet.
