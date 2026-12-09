# De-slop PR 4: Containers and Motion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace card grids with ruled lists, and remove hover lifts, entrance animation and decorative gradients, keeping only motion that shows a state change.

**Architecture:** `WorkCard.astro` becomes a list row. The recent-engagements grid, the contact cards and the post sidebar boxes lose their boxes. CSS for `[data-rise]`, `[data-reveal]` and `.text-shimmer` is deleted along with the attributes that used it. Guards go in `tests/slop.spec.ts`; three tests in `tests/motion.spec.ts` that asserted the scroll reveal are rewritten.

**Tech Stack:** Astro 5, Tailwind 4, Playwright, bun.

**Spec:** `docs/superpowers/specs/2026-12-09-deslop-design.md`, section "PR 4".

**Starts after PR 3 has merged.** It uses the `ui-label` and `ui-meta` classes PR 3 adds.

**Selectors that must survive** (other tests use them): `a[data-work-card]` with the entry id (`tests/work.spec.ts`, `tests/motion.spec.ts`), `[data-recent-card]`, `[data-timeline-row]`, `[data-section="outcome"]`, `[data-section="sources"]`, and `[data-reveal]` inside `SpotTheMistake.astro` (an answer panel, unrelated to scroll reveals).

---

## File structure

| File | Action | Responsibility |
| :--- | :--- | :--- |
| `tests/slop.spec.ts` | Modify | PR 4 guards |
| `tests/motion.spec.ts` | Modify | Reveal tests become visibility tests |
| `src/components/WorkCard.astro` | Rewrite | One ruled row per entry |
| `src/components/WorkSection.astro` | Modify | Badges as words |
| `src/pages/index.astro` | Modify | List container instead of grid |
| `src/pages/work/index.astro` | Modify | Recent engagements as a list |
| `src/pages/contact.astro` | Modify | Sections instead of cards |
| `src/layouts/BlogPost.astro` | Modify | Sidebar without boxes |
| `src/styles/global.css` | Modify | Delete shimmer and reveal CSS |
| `src/styles/ai.css` | Modify | Delete rise stagger, hover lifts, gradient, glow |
| `src/pages/ai-training.astro`, `ai-guides/index.astro`, `work/[...slug].astro` and every file with `data-rise` | Modify | Remove attributes, hover lifts, hero wash |

---

### Task 0: Worktree and anchors

- [ ] **Step 1: Create the worktree**

```bash
cd /data/coding/blog
git fetch origin
git worktree add .claude/worktrees/deslop-containers -b feat/deslop-containers origin/main
cd .claude/worktrees/deslop-containers
bun install
```

- [ ] **Step 2: Confirm PR 3 is in this tree and record the starting counts**

```bash
grep -c "ui-meta" src/styles/global.css
grep -rno --include='*.astro' 'data-rise' src | wc -l
grep -rn 'data-reveal' src --include='*.astro' | grep -v SpotTheMistake | wc -l
grep -rnE 'translateY\(-[0-9]' src --include='*.astro' --include='*.css' | grep -v ai-demo | wc -l
```

Expected: the first is `1` or more (stop if `0`); the others were 39, 9 and 4 on `origin/main` before PR 1. Put the three counts in the PR body.

---

### Task 1: The guards, failing

**Files:**
- Modify: `tests/slop.spec.ts`

- [ ] **Step 1: Append to the end of the file**

`readFileSync`, `readdirSync`, `join` and `fileURLToPath` are already imported by the PR 3 block.

```ts
// PR 4: containers and motion.
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

test.describe('no unmotivated motion or boxes', () => {
  test('nothing fades or slides in on load or on scroll', async ({ page }) => {
    for (const path of ['/ai-training/', '/ai-quiz/', '/automation/', '/work/salty/']) {
      await page.goto(path);
      await expect(page.locator('[data-rise]'), path).toHaveCount(0);
      await expect(page.locator('[data-reveal]:not(.stm-reveal)'), path).toHaveCount(0);
    }
    const css = readdirSync(join(DIST, '_astro'))
      .filter((f) => f.endsWith('.css'))
      .map((f) => readFileSync(join(DIST, '_astro', f), 'utf8'))
      .join('\n');
    expect(css).not.toContain('reveal-up');
    expect(css).not.toContain('shimmer');
  });

  test('hovering a list item changes color, not position', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const [path, sel] of [
      ['/', 'a[data-work-card]'],
      ['/ai-guides/', '.hub-card'],
    ] as const) {
      await page.goto(path);
      const el = page.locator(sel).first();
      await el.scrollIntoViewIfNeeded();
      await el.hover();
      await page.waitForTimeout(400);
      const style = await el.evaluate((e) => {
        const s = getComputedStyle(e);
        return { transform: s.transform, translate: s.translate, shadow: s.boxShadow };
      });
      expect(style, `${sel} on ${path}`).toEqual({ transform: 'none', translate: 'none', shadow: 'none' });
    }
  });

  test('selected work is a list, not a grid of boxes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    const rows = page.locator('a[data-work-card]');
    expect(await rows.count()).toBeGreaterThan(1);
    const boxes = await rows.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y) })));
    // One column: every row starts at the same x, each lower than the last.
    expect(new Set(boxes.map((b) => b.x)).size).toBe(1);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].y).toBeGreaterThan(boxes[i - 1].y);
    await expect(rows.first()).toHaveCSS('border-top-width', '0px');
    await expect(rows.first()).toHaveCSS('border-left-width', '0px');
  });

  test('the training hero has a flat background', async ({ page }) => {
    await page.goto('/ai-training/');
    await expect(page.locator('.training-hero')).toHaveCSS('background-image', 'none');
  });
});
```

- [ ] **Step 2: Run and confirm all four fail**

```bash
bun run build && bunx playwright test tests/slop.spec.ts -g "no unmotivated motion or boxes"
```

Expected: exit code 1, 4 failed. If one passes, stop and fix that guard.

- [ ] **Step 3: Commit**

```bash
git add tests/slop.spec.ts
git commit -m "test(slop): guard against entrance animation, hover lifts and card grids (failing)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 2: Work entries as rows

**Files:**
- Rewrite: `src/components/WorkCard.astro`
- Modify: `src/pages/index.astro`
- Modify: `src/components/WorkSection.astro`

- [ ] **Step 1: Replace the whole of `WorkCard.astro`**

```astro
---
// One work entry as a row in a ruled list: logo, name, one line of facts, one
// line of outcome. The file keeps its name; `data-work-card` is used by tests.
import { Image } from 'astro:assets';
import type { CollectionEntry } from 'astro:content';

interface Props {
  entry: CollectionEntry<'work'>;
}

const { entry } = Astro.props;
const { company, projectName, role, period, badges, logo, darkLogo, location, outcome, summary } = entry.data;

const badgeWords: Record<string, string> = {
  acquired: 'acquired',
  zeroToOne: 'zero to one',
};

const facts = [role, period, location, ...badges.map((b) => badgeWords[b] ?? b)].filter(Boolean).join(' · ');
// Lead with the result when the entry has one.
const blurb = outcome ?? summary;
---

<a
  href={`/work/${entry.id}/`}
  class="group grid grid-cols-[2.5rem_1fr] gap-x-4 py-5 border-b border-line-soft no-underline text-inherit"
  data-work-card={entry.id}
>
  <div class="w-10 h-10 flex items-center justify-center">
    {logo ? (
      <Image
        src={logo}
        alt={`${company} logo`}
        width={40}
        height={40}
        class:list={['work-logo w-10 h-10 object-contain rounded', darkLogo && 'is-dark']}
      />
    ) : (
      <span class="w-10 h-10 rounded bg-accent-bg text-accent-ink font-sans text-13 font-semibold flex items-center justify-center">
        {company.slice(0, 2).toUpperCase()}
      </span>
    )}
  </div>
  <div class="min-w-0">
    <div class="font-serif text-xl font-medium text-ink tracking-tight transition-colors duration-150 group-hover:text-accent-ink group-focus-visible:text-accent-ink">
      {company}{projectName && <span class="font-normal text-mute"> · {projectName}</span>}
    </div>
    <div class="ui-meta mt-0.5">{facts}</div>
    {blurb && <p class="font-serif text-base leading-relaxed text-mute m-0 mt-2 max-w-2xl">{blurb}</p>}
  </div>
</a>
```

The `index` prop and the skills fallback are gone. Every featured entry has an `outcome` or `summary`; confirm with `grep -L "^outcome:\|^summary:" src/content/work/*.md` and, if a featured file is listed, stop and report it.

- [ ] **Step 2: The home list container**

In `src/pages/index.astro`, find the `<div>` that wraps `featuredWork.map` (its class contains `repeat(auto-fill,minmax(300px,1fr))`) and replace that element and its children with:

```astro
      <div class="border-t border-line-soft">
        {featuredWork.map((entry) => (
          <WorkCard entry={entry} />
        ))}
      </div>
```

- [ ] **Step 3: Timeline badges as words**

In `src/components/WorkSection.astro`, find the `<span class="hidden sm:flex items-center gap-1.5">` element and replace it and its children with:

```astro
            <span class="hidden sm:block ui-meta">
              {[...badges.map((b) => badgeLabels[b] ?? b), type].join(' · ')}
            </span>
```

and change the `badgeLabels` value `'0→1'` to `'zero to one'`.

- [ ] **Step 4: Build and run the work tests**

```bash
bun run build && bunx playwright test tests/work.spec.ts tests/motion.spec.ts -g "work|selected|view transitions"
```

Expected: exit code 0.

- [ ] **Step 5: Commit**

```bash
git add src/components/WorkCard.astro src/components/WorkSection.astro src/pages/index.astro
git commit -m "refactor(work): entries are rows in a ruled list, badges are words

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 3: Recent engagements, contact, post sidebar

**Files:**
- Modify: `src/pages/work/index.astro`, `src/pages/contact.astro`, `src/layouts/BlogPost.astro`

- [ ] **Step 1: Recent engagements**

In `work/index.astro`, inside the `data-recent` section, replace the `<div class="grid grid-cols-1 sm:grid-cols-3 gap-4">` element and everything in it with:

```astro
        <ul class="list-none m-0 p-0">
          {recent.map((entry) => {
            const { company, projectName, role, period, logo, darkLogo, summary } = entry.data;
            return (
              <li class="border-b border-line-soft">
                <a
                  href={`/work/${entry.id}/`}
                  class="group grid grid-cols-[2.25rem_1fr] gap-x-4 py-4 no-underline text-inherit"
                  data-recent-card={entry.id}
                >
                  <div class="w-9 h-9">
                    {logo && (
                      <Image
                        src={logo}
                        alt={`${company} logo`}
                        width={36}
                        height={36}
                        class:list={['work-logo w-9 h-9 object-contain rounded', darkLogo && 'is-dark']}
                      />
                    )}
                  </div>
                  <div class="min-w-0">
                    <div class="font-serif text-lg font-medium text-ink transition-colors duration-150 group-hover:text-accent-ink">
                      {company}{projectName && <span class="font-normal text-mute"> · {projectName}</span>}
                    </div>
                    <div class="ui-meta mt-0.5">{role} · {period}</div>
                    {summary && <p class="font-serif text-base leading-relaxed text-mute m-0 mt-1.5 max-w-2xl">{summary}</p>}
                  </div>
                </a>
              </li>
            );
          })}
        </ul>
```

Also change the section heading's bottom margin class `mb-5` to `mb-0` so the first rule sits under it.

- [ ] **Step 2: Contact**

In `contact.astro`, replace the `<div class="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-3xl">` element and everything in it with:

```astro
    <div class="max-w-2xl">
      <section class="py-7 border-t border-line-soft">
        <h2 class="ui-label m-0 mb-3">Email</h2>
        <a href="mailto:admin@bustamam.tech" class="font-serif text-xl text-accent no-underline hover:underline">
          admin@bustamam.tech
        </a>
        <p class="font-serif text-base text-mute m-0 mt-3 leading-relaxed">
          Best for consulting inquiries and project discussions. I typically respond within one business day.
        </p>
      </section>

      <section class="py-7 border-t border-line-soft">
        <h2 class="ui-label m-0 mb-3">Consulting</h2>
        <p class="font-serif text-base leading-relaxed text-ink m-0 mb-3.5">
          I take on a small number of consulting engagements each quarter. If you're building something in the web or mobile space and need a senior engineer who can think across the full stack, let's talk.
        </p>
        <p class="font-serif text-base leading-relaxed text-mute m-0">
          For a full picture of past work, see the <a href="/work" class="text-accent no-underline hover:underline">work page</a>.
        </p>
      </section>

      <section class="py-7 border-t border-line-soft">
        <h2 class="ui-label m-0 mb-3">Elsewhere</h2>
        <ul class="list-none m-0 p-0 flex flex-col gap-2 font-sans text-base">
          <li><a href="https://github.com/abustamam" target="_blank" rel="noreferrer" class="text-ink no-underline hover:underline">GitHub</a> <span class="ui-meta">github.com/abustamam</span></li>
          <li><a href="/rss.xml" class="text-ink no-underline hover:underline">RSS</a> <span class="ui-meta">/rss.xml</span></li>
        </ul>
      </section>
    </div>
```

The paragraph copy is unchanged from the current page.

- [ ] **Step 3: Post sidebar**

In `BlogPost.astro`, inside `<aside class="post-aside-right" …>`, both inner boxes carry the inline style `padding:14px; background:var(--color-surface); border:1px solid var(--color-line); border-radius:3px;`. On the first, replace that style with `margin-bottom:20px;` (dropping its existing `margin-bottom:14px;`); on the second, remove the `style` attribute.

- [ ] **Step 4: Build, test, commit**

```bash
bun run build && bunx playwright test tests/work.spec.ts tests/post-dates.spec.ts tests/ai-guide-toc.spec.ts
```

Expected: exit code 0.

```bash
git add src/pages/work/index.astro src/pages/contact.astro src/layouts/BlogPost.astro
git commit -m "refactor: recent work, contact and the post sidebar lose their boxes

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 4: Hover lifts, gradient and glow

**Files:**
- Modify: `src/styles/ai.css`, `src/pages/ai-guides/index.astro`, `src/pages/ai-training.astro`

- [ ] **Step 1: `ai.css`**

`.cohort-cta` block: change

```css
  transition: transform .18s ease, box-shadow .18s ease, filter .18s ease;
```

to

```css
  transition: filter .18s ease;
```

Replace

```css
.cohort-cta:hover, .cohort-prose a.cohort-cta:hover {
  filter: brightness(1.08); transform: translateY(-1px);
  box-shadow: 0 6px 18px -8px color-mix(in srgb, var(--color-accent) 70%, transparent);
}
.cohort-cta:active { transform: none; box-shadow: none; }
```

with

```css
.cohort-cta:hover, .cohort-prose a.cohort-cta:hover { filter: brightness(1.08); }
```

`.ai-card`: delete its `box-shadow` declaration (both lines of the value).

`.ai-seal`: change

```css
  background: linear-gradient(180deg, var(--color-accent-bg), transparent 140%), var(--color-surface);
```

to

```css
  background: var(--color-surface);
```

`.quiz-option`: change its `transition` to `transition: border-color .15s ease, background-color .15s ease;` and change

```css
.quiz-option:hover { border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-line)); transform: translateY(-1px); box-shadow: 0 8px 18px -16px var(--color-ink); }
```

to

```css
.quiz-option:hover { border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-line)); }
```

- [ ] **Step 2: `ai-guides/index.astro`**

```css
    transition: border-color .18s ease, transform .18s ease;
  }
  .hub-card:hover { border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-line)); transform: translateY(-1px); }
```

becomes

```css
    transition: border-color .18s ease;
  }
  .hub-card:hover { border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-line)); }
```

- [ ] **Step 3: `ai-training.astro`**

```css
    background:
      radial-gradient(60rem 28rem at 85% -10%, color-mix(in srgb, var(--color-accent) 9%, transparent), transparent 70%),
      var(--color-bg);
```

becomes

```css
    background: var(--color-bg);
```

In `.training-track`, change `transition: transform .25s ease, box-shadow .25s ease, border-color .25s ease;` to `transition: border-color .25s ease;` and delete the line `.training-track:hover { transform: translateY(-3px); }`.

- [ ] **Step 4: Commit**

```bash
git add src/styles/ai.css src/pages/ai-guides/index.astro src/pages/ai-training.astro
git commit -m "fix(ai): hover changes color only; flat hero and seal backgrounds

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 5: Entrance animation

**Files:**
- Modify: `src/styles/ai.css`, `src/styles/global.css`, every `.astro` file with `data-rise`, `src/pages/ai-training.astro`, `src/pages/work/[...slug].astro`
- Modify: `tests/motion.spec.ts`

- [ ] **Step 1: Delete the rise stagger rule**

In `ai.css`, delete:

```css
/* Load-in for the first screen. Opacity and transform only, so no layout shift. */
```

and

```css
@media screen and (prefers-reduced-motion: no-preference) {
  [data-rise] { animation: ai-rise .7s cubic-bezier(.2, .7, .2, 1) both; animation-delay: calc(var(--i, 0) * 90ms); }
}
```

Keep `@keyframes ai-rise`: the quiz step change and the result panel still use it, and those mark a state change.

- [ ] **Step 2: Remove the attributes**

```bash
grep -rl --include='*.astro' 'data-rise' src | xargs sed -i -E 's/ data-rise( style="--i:[0-9]+")?//g'
grep -rn 'data-rise' src
```

Expected from the second command: no output. The pattern only removes a `style="--i:N"` that directly follows `data-rise`; `--i` on `.skill-pip` and elsewhere is untouched. Check with `git diff --stat` that only `.astro` files changed and `git diff | grep '^-' | grep -v 'data-rise' | grep -v '^---'` prints nothing.

- [ ] **Step 3: Delete the shimmer and scroll-reveal CSS**

In `global.css`, delete the whole "Text shimmer utility" block (`@keyframes shimmer` and `.text-shimmer`) and, in the "Motion pass (#33)" section, the comment about case-study scroll reveals, `@keyframes reveal-up`, and the `@media … @supports … [data-reveal]` rule. Keep the `::view-transition-old(root), ::view-transition-new(root)` rule and its comment.

- [ ] **Step 4: Remove the scroll-reveal attributes**

```bash
sed -i 's/ data-reveal>/>/; s/ data-reveal$//' src/pages/ai-training.astro 'src/pages/work/[...slug].astro'
grep -rn 'data-reveal' src --include='*.astro'
```

Expected: only lines in `src/components/guides/SpotTheMistake.astro`. If a line in the two edited files remains (an attribute in the middle of a tag), remove ` data-reveal` from it by hand.

- [ ] **Step 5: Rewrite the three reveal tests in `tests/motion.spec.ts`**

Delete the whole `test.describe('case-study reveals with motion allowed', …)` block.

In `test.describe('reduced motion', …)`, replace the test `case-study content is visible without scrolling and nothing animates` with:

```ts
  test('case-study content is visible without scrolling and nothing animates', async ({ page }) => {
    await page.goto(CASE_STUDY);
    await expect(page.locator('[data-section="outcome"]')).toContainText('$150M');
    const sections = page.locator('[data-section]');
    expect(await sections.count()).toBeGreaterThan(0);
    for (const el of await sections.all()) {
      await expect(el).toHaveCSS('opacity', '1');
      expect(await el.evaluate((e) => e.getAnimations().length)).toBe(0);
    }
  });
```

In `test.describe('without JavaScript', …)`, replace the test body's locator: `const reveals = page.locator('[data-reveal]');` becomes `const reveals = page.locator('[data-section]');`. The rest of that test stays.

Add, directly after the `reduced motion` describe block:

```ts
test.describe('with motion allowed', () => {
  test('case-study sections are visible on load, before any scroll', async ({ page }) => {
    await page.goto(CASE_STUDY);
    const sections = page.locator('[data-section]');
    expect(await sections.count()).toBeGreaterThan(0);
    for (const el of await sections.all()) await expect(el).toHaveCSS('opacity', '1');
  });
});
```

Update the file's header comment: where it lists "scroll-driven reveals on case studies" as part of the motion pass, say they were removed in the de-slop pass and only view transitions remain.

- [ ] **Step 6: Build and run**

```bash
bun run build && bunx playwright test tests/motion.spec.ts tests/ai-guide-when-wrong.spec.ts tests/ai-ux.spec.ts tests/ai-quiz.spec.ts
```

Expected: exit code 0. `ai-guide-when-wrong` covers the `SpotTheMistake` answer panel and must be unaffected.

- [ ] **Step 7: Commit**

```bash
git add src tests/motion.spec.ts
git commit -m "fix(motion): remove entrance staggers, scroll reveals and the unused shimmer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 6: Verify and open the PR

- [ ] **Step 1: The guards pass**

```bash
bun run build && bunx playwright test tests/slop.spec.ts
```

Expected: exit code 0, 0 skipped.

- [ ] **Step 2: The whole suite**

```bash
bun run verify
```

Expected: exit code 0. Record `N passed`, confirm `0 skipped`.

- [ ] **Step 3: Recount**

Re-run the three counting commands from Task 0 Step 2. Expected: `0`, `0`, `0`.

- [ ] **Step 4: Look at it**

Screenshot `/`, `/work/`, `/contact/`, one post at 1280px (for the sidebar), `/ai-training/`, `/ai-guides/` and `/ai-quiz/` at 375px and 1280px, light and dark, as one contact sheet beside `origin/main`. Check: the home work list reads as a list with clear separation between entries; the contact page does not look empty at 1280px; the AI pages show their content immediately on load with no blank first frame.

- [ ] **Step 5: Push and open the PR**

```bash
git push -u origin feat/deslop-containers
gh pr create --title "refactor: lists instead of card grids; motion only for state (de-slop 4/5)" --body "$(cat <<'EOF'
Fourth of five PRs from docs/superpowers/specs/2026-12-09-deslop-design.md.

- Home work, recent engagements, contact and the post sidebar: ruled lists and plain sections, no boxes
- Badges are words in the facts line
- No hover lifts or hover shadows; hover changes color
- No entrance staggers or scroll reveals; view transitions and state-change motion stay
- Flat training hero and seal

tests/motion.spec.ts: the three scroll-reveal tests now assert that case-study sections are visible on load.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Add the before and after counts. Report the PR URL, the counts, the passed and skipped numbers and the contact sheet.
