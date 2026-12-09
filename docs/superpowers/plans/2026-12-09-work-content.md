# Work Content Implementation Plan (site split, part 2 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status (2026-12-09):** Tasks 1 to 6 are done and open as pull request 214. The files in the pull request are the record; they differ from this plan in these ways:

- **Seven sentences in this plan said more than the résumé does**, and were tightened after review. Do not copy prose from this plan; read the entries. The three that mattered: Edvo said "I compiled the traversal to WebAssembly" (the résumé says integrated) and called graph traversal "the slowest part", and FullStack Labs called Procore "the sixth" of the six engagements.
- **The Salty.ai case study gives results and leaves out how the internal tools are built.** Decided after this plan was written. The entry and its test in Task 2 below are the versions in the pull request, not the ones first planned.
- **The CDK Global page shows one title.** Decided after this plan was written: the `additionalRoles` list and the "joined as a front-end engineer" and "promoted" wording are removed, with a test.
- **An entry of type `project` marked `recent` is listed once**, under Projects. The filter in Task 5 would have listed it twice.
- **Two more tests:** LayerOne's timeline row keeps the word `acquired`, and the GavelUp page says how it was built. `tests/work.spec.ts` has 25 tests (MEASURED: 25 passed, 0 skipped).

**Goal:** Make `/work` say what the résumé says: the right titles, the current Salty role as a flagship case study, the résumé's figures in the Edvo and CDK case studies, and GavelUp listed as a project.

**Architecture:** Content lives in `src/content/work/*.md` with frontmatter typed by `src/content.config.ts`. `/work/` reads three flags (`flagship`, `recent`, and now `type: project`) to place each entry. This plan edits entries, adds one entry type and one index section, and updates `tests/work.spec.ts` first at every step.

**Tech Stack:** Astro 5 content collections, Zod, Playwright, Bun.

**Spec:** `docs/superpowers/specs/2026-12-09-site-split-design.md`, sections "Content differences between the site and the résumé" and "Content decisions".

**Rules for the prose in this plan:**

- Every fact comes from the résumé or from the entry as it stands today. Add nothing else.
- First person, plain words, American spelling, as the existing case studies are written.
- The résumé itself is not in the repo and must not be added: it carries a phone number and this repository is public.
- Rasheed reads the pull request before it merges. These pages describe his current employer's internal tools.

**Not in this plan:** a public résumé PDF (open question in the spec), the home page, and anything about hosts.

---

## File map

| File | Change |
|---|---|
| `tests/work.spec.ts` | New flagship list, title checks, content checks, project checks |
| `src/content/work/conarrative.md` | Title and start date |
| `src/content/work/xy-findables.md` | Title |
| `src/content/work/salty.md` | Title, order, two paragraphs from the résumé |
| `src/content/work/salty-ai.md` | Becomes a flagship case study, rewritten from the résumé |
| `src/content/work/layerone.md` | Leaves the flagships; source link moves into the prose |
| `src/content/work/edvo.md` | Outcome and three paragraphs from the résumé |
| `src/content/work/fullstack-labs.md` | Body rewritten from the résumé |
| `src/content.config.ts` | `type` gains `project`; new optional `url` |
| `src/content/work/gavelup.md` | Create |
| `src/pages/work/index.astro` | New "Projects" section; intro copy |
| `src/pages/work/[...slug].astro` | "Link" row in the metadata box |

Work in a fresh worktree, per `CLAUDE.md`:

```bash
git fetch origin
git worktree add .claude/worktrees/work-content -b feat/work-content origin/main
cd .claude/worktrees/work-content && bun install
```

The Playwright tests run against the built site, so every "run the test" step below is:

```bash
bun run build && bunx playwright test tests/work.spec.ts
```

---

### Task 1: Titles and dates

**Files:**
- Modify: `tests/work.spec.ts`
- Modify: `src/content/work/conarrative.md`, `src/content/work/xy-findables.md`, `src/content/work/salty.md`

- [ ] **Step 1: Write the failing test**

In `tests/work.spec.ts`, add this block directly above the line `test.describe('renamed and merged entries', () => {`:

```ts
test.describe('titles match the résumé', () => {
  test('timeline rows carry the résumé titles', async ({ page }) => {
    await page.goto('/work/');
    await expect(page.locator('[data-timeline-row="xy-findables"]')).toContainText('Senior Front-End Engineer');
    await expect(page.locator('[data-timeline-row="conarrative"]')).toContainText('Junior Front-End Engineer');
    await expect(page.locator('[data-timeline-row="conarrative"]')).toContainText('2015–18');
  });

  test('the CDK Global case study says Staff Software Engineer', async ({ page }) => {
    await page.goto('/work/');
    await expect(page.locator('[data-flagship="salty"]')).toContainText('Staff Software Engineer');
    await page.goto('/work/conarrative/');
    await expect(page.locator('[data-work-meta]')).toContainText('Dec 2015');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun run build && bunx playwright test tests/work.spec.ts -g "titles match"`
Expected: 2 failed. The first names `Senior Front-End Engineer` as missing from the XY row.

- [ ] **Step 3: Edit the three entries**

In `src/content/work/conarrative.md`, replace these three frontmatter lines:

```yaml
role: Front-end Engineer / Web Developer
```
```yaml
startDate: 2015-01-01
```
```yaml
period: "2015 – Jul 2018 · 3 yrs"
```

with:

```yaml
role: Junior Front-End Engineer
```
```yaml
startDate: 2015-12-01
```
```yaml
period: "Dec 2015 – Jul 2018 · 2 yrs 8 mos"
```

In `src/content/work/xy-findables.md`, replace `role: Front-End Engineer` with:

```yaml
role: Senior Front-End Engineer
```

In `src/content/work/salty.md`, replace `role: Front-End Engineer → Staff Engineer` with:

```yaml
role: Staff Software Engineer
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun run build && bunx playwright test tests/work.spec.ts -g "titles match"`
Expected: `2 passed`.

- [ ] **Step 5: Commit**

```bash
git add tests/work.spec.ts src/content/work/conarrative.md src/content/work/xy-findables.md src/content/work/salty.md
git commit -m "content(work): titles and CoNarrative dates match the résumé"
```

---

### Task 2: The current Salty role becomes a flagship; LayerOne moves to the timeline

**Files:**
- Modify: `tests/work.spec.ts`
- Modify: `src/content/work/salty-ai.md`, `src/content/work/salty.md`, `src/content/work/layerone.md`

- [ ] **Step 1: Update the tests first**

In `tests/work.spec.ts`:

Replace

```ts
const FLAGSHIPS = ['salty', 'edvo', 'layerone'];
```

with

```ts
const FLAGSHIPS = ['salty-ai', 'edvo', 'salty'];
```

In the test `leads with the three flagships, then recent engagements, then the timeline`, replace

```ts
    expect(timelineIds).toContain('salty-ai');
```

with

```ts
    expect(timelineIds).toContain('layerone');
```

Add this test directly above `test('Salty never claims an early or founding role'`:

```ts
  test('Salty.ai gives results and leaves out how the internal tools are built', async ({ page }) => {
    await page.goto('/work/salty-ai/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('within a few months');
    expect(body).toContain('from 81 to zero');
    expect(body).toContain('about 3% of leads');
    expect(body).toContain('about 10,000 warm leads');
    expect(body).not.toMatch(/innovative|seamless|leverag/i);
    // Tool names and build details stay out of the prose. The skills list may still name the stack.
    const prose = await page.locator('[data-section="problem"], [data-section="what-i-did"], [data-section="outcome"]').allInnerTexts();
    expect(prose.join('\n')).not.toMatch(/\bStudio\b|TanStack|FlexSearch|Cmd-K|prefetch|worktree|model routing|write tools|kept out of the prompt/i);
  });
```

The existing test `LayerOne links the acquisition source and prints no price` stays as it is. It must keep passing after LayerOne stops being a flagship, which is why Step 4 moves the link into the prose.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bun run build && bunx playwright test tests/work.spec.ts`
Expected: failures in `leads with the three flagships`, the `salty-ai` flagship tests, `Salty.ai gives results...` and `homepage selected work shows exactly the three flagships`.

- [ ] **Step 3: Rewrite `src/content/work/salty-ai.md`**

Replace the whole file with:

```markdown
---
company: Salty.ai
role: Senior Software Engineer
type: employment
startDate: 2023-08-01
period: "Aug 2023 – Present"
location: Remote
skills: [TypeScript, React, TanStack Start, Remix, Node.js, PostgreSQL, Temporal, GCP]
logo: ../../assets/work/logos/ei-logo.svg
badges: []
flagship: true
problem: "Fulfillment specialists at Salty worked their leads out of a third-party CRM, and about 3% of leads were failing to submit to carrier sites because of duplicate drivers."
outcome: "The CRM I built replaced the third-party one within a few months. In a replay of a week of production calls, duplicate driver pairs fell from 81 to zero."
featured: true
order: 1
---

I built the internal CRM that fulfillment specialists work from. It shows them which leads to reach out to now, and it replaced the company's third-party CRM within a few months.

About 3% of leads were failing to submit to carrier sites because of duplicate drivers. I added guardrails to the LLM-assisted step that removes them. In a replay of a week of production calls, duplicate pairs fell from 81 to zero, and both wrong AI merges were caught.

Specialists search about 10,000 warm leads, and opening one is close to instant.

I set guardrails on a customer-facing AI assistant, so its answers are limited to the customer's own policy.

I led the delivery workflow for an internal sales outreach tool, built spec-first with AI agents.

Day to day I ship full-stack features across quoting and agent tooling.

Salty.ai was called Embedded Insurance when the team re-formed in 2023. Before that it was [Salty, inside CDK Global](/work/salty/).
```

- [ ] **Step 4: Move LayerOne out of the flagships**

Replace the whole of `src/content/work/layerone.md` with:

```markdown
---
company: LayerOne
role: Front-End Engineer
type: consulting
startDate: 2018-01-01
endDate: 2018-12-31
period: "2018"
skills: [React, CSS, Web3]
logo: ../../assets/work/logos/xyo-logo.svg
badges: [acquired]
featured: false
order: 3
---

LayerOne sold virtual land through smart contracts. I was the front-end engineer on a four-person team in 2018. I built the interface for buying land and wired it to the smart contracts that handled the purchase.

XYO acquired the company that July ([Business Wire](https://www.businesswire.com/news/home/20180719005086/en/Blockchain-Levels-Up-with-Another-Mega-Deal-XYO-Announces-Acquisition-of-LayerOne-and-Will-Be-Open-Sourcing-Its-Geospatial-Technology)), and I went on to work at [XY](/work/xy-findables/).
```

- [ ] **Step 5: Put the CDK case study third**

In `src/content/work/salty.md`, replace the frontmatter line `order: 1` with:

```yaml
order: 3
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `bun run build && bunx playwright test tests/work.spec.ts`
Expected: all pass, 0 skipped. If `salty-ai at 375px puts the title above the metadata box` fails, stop and report: it means the flagship layout depends on something the entry lacks.

- [ ] **Step 7: Run the other tests that touch work pages**

Run: `bunx playwright test tests/motion.spec.ts tests/home-hero.spec.ts`
Expected: all pass. `motion.spec.ts` opens the first home page work card, which is now Salty.ai.

- [ ] **Step 8: Commit**

```bash
git add tests/work.spec.ts src/content/work/salty-ai.md src/content/work/salty.md src/content/work/layerone.md
git commit -m "content(work): the current Salty role is a flagship; LayerOne moves to the timeline"
```

---

### Task 3: The résumé's figures in the Edvo and CDK case studies

**Files:**
- Modify: `tests/work.spec.ts`
- Modify: `src/content/work/edvo.md`, `src/content/work/salty.md`

- [ ] **Step 1: Write the failing tests**

In `tests/work.spec.ts`, add directly above `test('Salty never claims an early or founding role'`:

```ts
  test('Edvo carries the WebAssembly latency figures', async ({ page }) => {
    await page.goto('/work/edvo/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('WebAssembly');
    expect(body).toContain('over 1,000 ms to under 100 ms');
    expect(body).toContain('120 fps');
    expect(body).toContain('Playwright');
  });

  test('CDK Global describes the trace spans and the learning sessions', async ({ page }) => {
    await page.goto('/work/salty/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('its own trace span');
    expect(body).toContain('learning sessions');
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bun run build && bunx playwright test tests/work.spec.ts -g "Edvo carries|CDK Global describes"`
Expected: 2 failed, the first on `WebAssembly`.

- [ ] **Step 3: Edit `src/content/work/edvo.md`**

Replace the frontmatter lines `skills:` and `outcome:` with:

```yaml
skills: [Firestore, React, TypeScript, WebAssembly, Electron, Browser Extensions, Graph Data Models, Playwright]
```
```yaml
outcome: "Four years later Edvo had a web app, a browser extension and a desktop app, all on one real-time data model, and graph traversal on large workspaces took under 100 ms where it had taken over a second."
```

Replace the body (everything after the closing `---`) with:

```markdown

I was Edvo's founding engineer from August 2020 to July 2024.

I started with the data model: a graph stored in Firestore, built so people could collaborate in real time. Then I built three apps on top of it: the web app, a browser extension, and an Electron desktop app.

The slowest part was traversing that graph in the browser. I compiled the traversal to WebAssembly and integrated the modules into React. On large workspaces, latency went from over 1,000 ms to under 100 ms at 120 fps.

I built an end-to-end test suite with Playwright that runs inside the app, which cut the number of problems reaching production.

I designed and documented the architecture for an AI chat feature that knows what the user is working on. It connects the graph data model to LLM APIs for semantic search and suggestions inside the app.

As the team grew I mentored the junior developers, and had a lot to do with how the team worked.
```

- [ ] **Step 4: Edit `src/content/work/salty.md`**

Replace the body paragraph that begins `After the acquisition I was promoted to Staff Engineer` with these three paragraphs:

```markdown
After the acquisition I was promoted to Staff Engineer and led three automation engineers. We built a platform that quotes insurance by filling out forms with Puppeteer, and takes payment through Stripe. Taking card payments meant it had to be PCI compliant.

We treated telemetry as part of the product. Each step of an automated quote ran in its own trace span, so the team could see exactly where a run failed and fix it quickly.

I worked with product and technical program managers to take friction out of the flows customers used. I mentored engineers and ran learning sessions on secure web automation.
```

Leave the first and last paragraphs of the body as they are.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `bun run build && bunx playwright test tests/work.spec.ts`
Expected: all pass, including `Salty never claims an early or founding role`. That test fails on the words "founding", "founder" and "early engineer", so do not introduce them into `salty.md`.

- [ ] **Step 6: Commit**

```bash
git add tests/work.spec.ts src/content/work/edvo.md src/content/work/salty.md
git commit -m "content(work): the résumé's figures in the Edvo and CDK Global case studies"
```

---

### Task 4: FullStack Labs in plain words

**Files:**
- Modify: `tests/work.spec.ts`
- Modify: `src/content/work/fullstack-labs.md`

- [ ] **Step 1: Write the failing test**

In `tests/work.spec.ts`, add inside `test.describe('titles match the résumé', () => {`, after its last test:

```ts
  test('FullStack Labs states the six engagements and the Procore team', async ({ page }) => {
    await page.goto('/work/fullstack-labs/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('six client engagements');
    expect(body).toContain('sole engineer on five');
    expect(body).toContain('Procore');
    expect(body).not.toMatch(/demonstrated expertise|diverse industries/i);
  });
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun run build && bunx playwright test tests/work.spec.ts -g "FullStack Labs states"`
Expected: 1 failed on `six client engagements`.

- [ ] **Step 3: Rewrite the body**

In `src/content/work/fullstack-labs.md`, replace the body (everything after the closing `---`) with:

```markdown

I owned six client engagements at the same time, from discovery through architecture, build and delivery. I was the sole engineer on five of them.

On the sixth, a staff augmentation engagement for Procore Technologies, I led a team of six engineers. I coordinated contributors in different places and kept the architecture consistent and the delivery on time.

The work was in React Native, Shopify and Ruby on Rails, for clients that included Procore and SunDoc Filings.
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun run build && bunx playwright test tests/work.spec.ts -g "FullStack Labs states"`
Expected: `1 passed`.

- [ ] **Step 5: Commit**

```bash
git add tests/work.spec.ts src/content/work/fullstack-labs.md
git commit -m "content(work): FullStack Labs rewritten from the résumé"
```

---

### Task 5: GavelUp as a project

**Files:**
- Modify: `tests/work.spec.ts`
- Modify: `src/content.config.ts` (the `work` collection schema)
- Create: `src/content/work/gavelup.md`
- Modify: `src/pages/work/index.astro`
- Modify: `src/pages/work/[...slug].astro`

- [ ] **Step 1: Write the failing tests**

In `tests/work.spec.ts`, add at the end of the file:

```ts
test.describe('projects', () => {
  test('/work/ lists GavelUp under Projects, between recent engagements and the timeline', async ({ page }) => {
    await page.goto('/work/');
    const ids = await page.locator('[data-project-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-project-card')),
    );
    expect(ids).toEqual(['gavelup']);
    await expect(page.locator('[data-project-card="gavelup"]')).toContainText('49 tools');
    await expect(page.locator('[data-timeline-row="gavelup"]')).toHaveCount(0);

    const tops = await Promise.all(
      ['[data-recent]', '[data-projects]', '[data-work-timeline]'].map((s) =>
        page.locator(s).evaluate((el) => el.getBoundingClientRect().top),
      ),
    );
    expect(tops[0]).toBeLessThan(tops[1]);
    expect(tops[1]).toBeLessThan(tops[2]);
  });

  test('the GavelUp page links to the live app and says how it was built', async ({ page }) => {
    await page.goto('/work/gavelup/');
    await expect(page.locator('h1')).toContainText('GavelUp');
    const link = page.locator('[data-work-meta] a[href="https://gavelup.app"]');
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('rel', /noopener/);
    // The type is lowercase in the markup and capitalized with CSS.
    await expect(page.locator('[data-work-meta]')).toContainText(/\bproject\b/i);
    const body = await page.locator('main').innerText();
    expect(body).toContain('OAuth 2.1');
    expect(body).toContain('previewed before it applies');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bun run build && bunx playwright test tests/work.spec.ts -g "projects"`
Expected: 2 failed. The second fails because `/work/gavelup/` is a 404.

- [ ] **Step 3: Extend the schema**

In `src/content.config.ts`, in the `work` collection, replace

```ts
			type:        z.enum(['consulting', 'employment']),
```

with

```ts
			type:        z.enum(['consulting', 'employment', 'project']),

			// Projects only: the live thing, linked from the metadata box.
			url: z.string().url().optional(),
```

- [ ] **Step 4: Create the entry**

Create `src/content/work/gavelup.md`:

```markdown
---
company: GavelUp
projectName: Toastmasters club app
role: Solo designer and engineer
type: project
url: https://gavelup.app
startDate: 2026-06-01
period: "Jun 2026 – Present"
skills: [MCP, OAuth 2.1, AI agents]
badges: [zeroToOne]
summary: "A Toastmasters club app with an MCP connector for Claude and ChatGPT: 49 tools, and every write previewed before it applies."
featured: false
order: 1
---

GavelUp is an app for Toastmasters clubs. I designed and shipped it.

It has an MCP connector for Claude and ChatGPT, so an assistant can work with a club's records. The connector signs in with OAuth 2.1 and has 49 tools. Every write is previewed before it applies.

I built it solo by directing AI agents.
```

- [ ] **Step 5: Add the Projects section to `/work/`**

In `src/pages/work/index.astro`, replace

```ts
const recent = allWork.filter((e) => !e.data.flagship && e.data.recent).sort(byOrder);
const timeline = allWork.filter((e) => !e.data.flagship && !e.data.recent).sort(byNewest);
```

with

```ts
const recent = allWork.filter((e) => !e.data.flagship && e.data.recent).sort(byOrder);
const projects = allWork.filter((e) => !e.data.flagship && e.data.type === 'project').sort(byOrder);
const timeline = allWork
  .filter((e) => !e.data.flagship && !e.data.recent && e.data.type !== 'project')
  .sort(byNewest);
```

Replace the `description` prop of `<BaseLayout>`:

```astro
  description="Three case studies from startups I helped build and carry through acquisition, then recent engagements and the full record."
```

with

```astro
  description="Three case studies, then recent engagements, a project of my own and the full record."
```

Replace the intro paragraph text

```astro
        The three I'd point you to first, then recent clients, then everything else.
```

with

```astro
        The three I'd point you to first, then recent clients, a project of my own, then everything else.
```

Replace

```astro
    <!-- Everything else -->
    {timeline.length > 0 && <WorkSection title="§ Timeline" entries={timeline} />}
```

with

```astro
    <!-- Projects of my own -->
    {projects.length > 0 && (
      <section class="mb-16" aria-labelledby="projects-heading" data-projects>
        <h2 id="projects-heading" class="font-mono text-13 font-normal text-faint tracking-caps uppercase m-0 mb-5 pb-2 border-b border-line">
          § Projects
        </h2>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {projects.map((entry) => {
            const { company, projectName, role, period, summary } = entry.data;
            return (
              <a
                href={`/work/${entry.id}/`}
                class="flex flex-col no-underline text-inherit border border-line rounded p-5 bg-surface transition-colors duration-150 hover:border-accent"
                data-project-card={entry.id}
              >
                <div class="font-sans text-sm font-semibold text-ink">{company}</div>
                <div class="font-mono text-13 text-faint tracking-snug mb-3">{period}</div>
                {projectName && <div class="font-mono text-13 text-mute tracking-snug mb-1">{projectName}</div>}
                {summary && <p class="font-serif text-[0.95rem] leading-relaxed text-ink m-0 mb-3">{summary}</p>}
                <div class="mt-auto font-mono text-13 text-mute tracking-snug">{role}</div>
              </a>
            );
          })}
        </div>
      </section>
    )}

    <!-- Everything else -->
    {timeline.length > 0 && <WorkSection title="§ Timeline" entries={timeline} />}
```

- [ ] **Step 6: Add the Link row to the detail page**

In `src/pages/work/[...slug].astro`, replace

```ts
  flagship, problem, outcome, quote, metrics,
} = entry.data;
```

with

```ts
  flagship, problem, outcome, quote, metrics, url,
} = entry.data;
```

Then, in the `<dl>` of the `<aside data-work-meta>`, insert this block directly above the line `{badges.length > 0 && (`:

```astro
          {url && (
            <div class="py-2 border-b border-line-soft first:pt-0 last:border-b-0 last:pb-0">
              <dt class="font-mono text-12 tracking-[0.1em] uppercase text-faint mb-1">Link</dt>
              <dd class="font-mono text-xs m-0">
                <a href={url} target="_blank" rel="noopener noreferrer" class="text-accent-ink underline decoration-accent underline-offset-2">
                  {new URL(url).host} ↗
                </a>
              </dd>
            </div>
          )}

```

- [ ] **Step 7: Run the tests to verify they pass**

Run: `bun run build && bunx playwright test tests/work.spec.ts`
Expected: all pass, 0 skipped.

- [ ] **Step 8: Check the social card was generated**

Run: `node -e "const s=require('sharp');s('dist/og/work/gavelup.png').metadata().then(m=>console.log(m.format,m.width+'x'+m.height))"`
Expected: `png 1200x630`.

- [ ] **Step 9: Commit**

```bash
git add tests/work.spec.ts src/content.config.ts src/content/work/gavelup.md src/pages/work/index.astro 'src/pages/work/[...slug].astro'
git commit -m "feat(work): a Projects section, with GavelUp as its first entry"
```

---

### Task 6: Look at it, verify everything, open the pull request

- [ ] **Step 1: Look at the pages**

Start the preview with the `preview_start` tool (never with Bash) and open `/work/`, `/work/salty-ai/`, `/work/edvo/`, `/work/salty/` and `/work/gavelup/` at 1280px and at 375px wide. Check that no text overflows its box and that the GavelUp card and the "Link" row read well. Take one screenshot of `/work/` and one of `/work/salty-ai/` for the pull request.

- [ ] **Step 2: Run the full suite**

Run: `bun run verify; echo "exit=$?"`
Expected: `exit=0`. Record the Playwright totals and confirm 0 skipped.

- [ ] **Step 3: Confirm the diff holds only the intended files**

Run: `git diff --stat origin/main...HEAD`
Expected: the twelve files in the file map above, and nothing else. `src/pages/work/[...slug].astro` and `src/pages/work/index.astro` are the only non-content source files.

- [ ] **Step 4: Push and open the pull request**

```bash
git push -u origin feat/work-content
gh pr create --title "content(work): case studies and titles from the résumé, plus GavelUp" --body "Part 2 of the site split (docs/superpowers/specs/2026-12-09-site-split-design.md). The current Salty role becomes a flagship case study and LayerOne moves to the timeline. Titles and the CoNarrative start date follow the résumé. The Edvo, CDK Global and FullStack Labs pages gain the résumé's figures. GavelUp is listed under a new Projects section.

Please read the Salty.ai page closely before merging: it describes internal tools at a current employer."
```

---

## Done when

- `bun run verify` exits 0 with no skipped Playwright tests.
- `/work/` leads with Salty.ai, Edvo and Salty / CDK Global, in that order.
- LayerOne is in the timeline with its "acquired" badge, and its page still links the Business Wire source.
- `/work/gavelup/` links to `https://gavelup.app`.
- Rasheed has read the Salty.ai page and approved the pull request.
