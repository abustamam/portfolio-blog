import { test, expect } from '@playwright/test';
import { AI_TOOLS, FACT_ORDER, UNCONFIRMED, allFacts, lastChecked } from '../src/consts/guides/aiTools';
import { EMPLOYER_LINE, QUESTIONS, allAnswerSets, nextQuestion, questionsFor, recommend } from '../src/utils/toolPicker';

// /ai-guides/which-tool/: the data file, the picker's rules, and the page.
// The shared guide checks (indexed, card, CTA, no sideways scroll) are in ai-guides.spec.ts.

const PATH = '/ai-guides/which-tool/';

// Words that would plug the course. Allowed only inside the GuideCta block.
const SALES_WORDS = /\b(tracks?|training|courses?|cohorts?)\b/i;
// The site speaks as "I". Matches "we", "we'd", "we're", "our" as whole words.
const WE_WORDS = /\b(we|we['’](d|re|ll|ve)|our|ours)\b/i;

const onDomain = (url: string, domains: string[]) => {
  const { protocol, hostname } = new URL(url);
  return protocol === 'https:' && domains.some((d) => hostname === d || hostname.endsWith(`.${d}`));
};

test.describe('which-tool: data', () => {
  test('four tools, and every fact has an https source on that vendor and a checked date', () => {
    expect(AI_TOOLS.map((t) => t.id)).toEqual(['gemini', 'chatgpt', 'copilot', 'claude']);
    for (const t of AI_TOOLS) expect(Object.keys(t.facts).sort()).toEqual([...FACT_ORDER].sort());

    for (const { tool, key, fact } of allFacts()) {
      const where = `${tool.id}.${key}`;
      expect(onDomain(fact.source, tool.domains), `${where} source ${fact.source}`).toBe(true);
      for (const url of fact.more ?? []) expect(onDomain(url, tool.domains), `${where} more ${url}`).toBe(true);
      expect(fact.checked, where).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(fact.checked)), where).toBe(false);
      expect(fact.text.trim().length, where).toBeGreaterThan(0);
      // A fact the vendor did not confirm says so, and nothing else.
      if (!fact.confirmed) expect(fact.text, where).toBe(UNCONFIRMED);
    }
  });

  test('sources stay off third-party sites even when a vendor domain appears in the path', () => {
    expect(onDomain('https://example.com/claude.com/pricing', ['claude.com'])).toBe(false);
    expect(onDomain('https://notclaude.com/', ['claude.com'])).toBe(false);
    expect(onDomain('http://claude.com/pricing', ['claude.com'])).toBe(false);
    expect(onDomain('https://support.claude.com/x', ['claude.com'])).toBe(true);
  });
});

test.describe('which-tool: picker rules', () => {
  test('every combination of answers returns one recommendation with a reason and a first step', () => {
    const sets = allAnswerSets();
    expect(sets).toHaveLength(3 * 3 + 3 * 3 * 2);
    for (const a of sets) {
      const r = recommend(a);
      const where = JSON.stringify(a);
      expect(r.first.length, where).toBeGreaterThan(0);
      expect(r.reason.length, where).toBeGreaterThan(0);
      expect(r.firstStep.length, where).toBeGreaterThan(0);
      if (r.tool) expect(AI_TOOLS.map((t) => t.id), where).toContain(r.tool);
    }
  });

  test('no result or question mentions the training, and none speaks as "we"', () => {
    // The owner's review: the only call to action is the GuideCta at the bottom,
    // and the site speaks as "I". Results carry text only, no links.
    for (const a of allAnswerSets()) {
      const r = recommend(a);
      const where = JSON.stringify(a);
      expect(Object.keys(r).sort(), where).toEqual(['first', 'firstStep', 'reason', 'tool', 'workAccount']);
      for (const text of [r.first, r.reason, r.firstStep]) {
        expect(text, where).not.toMatch(SALES_WORDS);
        expect(text, where).not.toMatch(WE_WORDS);
      }
    }
    for (const q of QUESTIONS)
      for (const text of [q.text, ...q.options.map((o) => o.label)]) {
        expect(text).not.toMatch(SALES_WORDS);
        expect(text).not.toMatch(WE_WORDS);
      }
  });

  test('a work account always gets "use what your employer allows" first, never a personal account', () => {
    for (const a of allAnswerSets()) {
      const r = recommend(a);
      if (a.account === 'work') {
        expect(r.first).toBe(EMPLOYER_LINE);
        expect(r.workAccount).toBe(true);
      } else {
        expect(r.first).not.toBe(EMPLOYER_LINE);
        expect(r.workAccount).toBe(false);
      }
    }
  });

  test('at most four questions; a work account is not asked about paying', () => {
    expect(QUESTIONS).toHaveLength(4);
    expect(questionsFor({ account: 'work' }).map((q) => q.id)).toEqual(['account', 'ecosystem', 'task']);
    expect(questionsFor({ account: 'personal' }).map((q) => q.id)).toEqual(['account', 'ecosystem', 'task', 'pay']);
    expect(nextQuestion({ account: 'work', ecosystem: 'google', task: 'code' })).toBeNull();
    expect(nextQuestion({ account: 'personal', ecosystem: 'google', task: 'code' })?.id).toBe('pay');
  });
});

test.describe('which-tool: page', () => {
  test('the table has one row per tool, every fact linked to its source', async ({ page }) => {
    await page.goto(PATH);
    const rows = page.locator('[data-tools-table] tbody tr');
    await expect(rows).toHaveCount(AI_TOOLS.length);
    expect(await rows.evaluateAll((trs) => trs.map((tr) => tr.getAttribute('data-tool')))).toEqual(
      AI_TOOLS.map((t) => t.id),
    );
    for (const tool of AI_TOOLS) {
      for (const key of FACT_ORDER) {
        const fact = tool.facts[key];
        const cell = page.locator(`[data-tools-table] tr[data-tool="${tool.id}"] td[data-fact="${key}"]`);
        await expect(cell).toHaveCount(1);
        await expect(cell).toContainText(fact.text);
        const hrefs = await cell.locator('a[data-source]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
        expect(hrefs, `${tool.id}.${key}`).toEqual([fact.source, ...(fact.more ?? [])]);
      }
    }
  });

  test('"last checked" is the oldest checked date in the data', async ({ page }) => {
    await page.goto(PATH);
    const time = page.locator('[data-last-checked]');
    await expect(time).toHaveCount(1);
    await expect(time).toHaveAttribute('datetime', lastChecked());
  });

  test('every path reaches a result in at most four taps, can restart, and sends nothing', async ({ page }) => {
    await page.goto(PATH);
    await page.waitForLoadState('networkidle');
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    const url = page.url();
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }));

    const picker = page.locator('[data-tool-picker]');
    const result = picker.locator('[data-tp-result]');

    for (const a of allAnswerSets()) {
      let taps = 0;
      while (await result.isHidden()) {
        const text = (await picker.locator('[data-tp-question]').innerText()).trim();
        const question = QUESTIONS.find((x) => x.text === text);
        expect(question, `unknown question "${text}"`).toBeDefined();
        if (!question) break;
        await picker.locator(`[data-tp-options] button[data-tp-value="${a[question.id]}"]`).click();
        taps++;
        expect(taps, JSON.stringify(a)).toBeLessThanOrEqual(4);
      }
      const r = recommend(a);
      await expect(result.locator('[data-tp-first]')).toHaveText(r.first);
      await expect(result.locator('[data-tp-reason]')).toHaveText(r.reason);
      await expect(result.locator('[data-tp-step]')).toHaveText(r.firstStep);
      await expect(result).toHaveAttribute('data-tool', r.tool ?? 'employer');
      await expect(result.locator('a[href*="/ai-training"]')).toHaveCount(0);

      await result.locator('[data-tp-restart]').click();
      await expect(result).toBeHidden();
      await expect(picker.locator('[data-tp-question]')).toHaveText(QUESTIONS[0].text);
    }

    expect(requests).toEqual([]);
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toBe(storage);
  });

  test('the guide prose has no course plug and no "we" outside the GuideCta', async ({ page }) => {
    await page.goto(PATH);
    // The header (title and lead) and the article, without the facts table:
    // vendor facts there use "training" in the model-training sense.
    const prose = await page.evaluate(() => {
      const parts = [document.querySelector('[data-guide] > header'), document.querySelector('[data-guide] > article')];
      return parts
        .map((el) => {
          if (!el) return '';
          const copy = el.cloneNode(true) as HTMLElement;
          copy.querySelectorAll('table, style, script, [data-guide-cta]').forEach((n) => n.remove());
          return copy.textContent ?? '';
        })
        .join('\n');
    });
    expect(prose.length).toBeGreaterThan(1000);
    expect(prose.match(SALES_WORDS)?.[0], 'course word in the guide prose').toBeUndefined();
    expect(prose.match(WE_WORDS)?.[0], '"we" in the guide prose').toBeUndefined();

    // No link to the training from the body; the one call to action is the GuideCta below it.
    const bodyHrefs = await page
      .locator('[data-guide] > header a, [data-guide] > article a')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    expect(bodyHrefs.filter((h) => h.includes('/ai-training') || h.includes('/ai-quiz'))).toEqual([]);
    await expect(page.locator('[data-guide-cta]')).toHaveCount(1);
    await expect(page.locator('[data-guide-cta] a[href="/ai-training/"]')).toHaveCount(1);
  });

  test('Back undoes the last answer', async ({ page }) => {
    await page.goto(PATH);
    const picker = page.locator('[data-tool-picker]');
    await picker.locator('button[data-tp-value="personal"]').click();
    await expect(picker.locator('[data-tp-question]')).toHaveText(QUESTIONS[1].text);
    await picker.locator('[data-tp-back]').click();
    await expect(picker.locator('[data-tp-question]')).toHaveText(QUESTIONS[0].text);
    await expect(picker.locator('[data-tp-back]')).toBeHidden();
  });
});

test.describe('which-tool: before you connect anything', () => {
  // protects=a reader finds the connection rules, and every per-app claim about connected data links the vendor's own page; fails_when=the heading is missing or renamed, fewer than six numbered rules, a row misses an app, or a cell has no link to the vendor's domain; no_claim=that what the cells say still matches the vendor pages (that is a manual re-read, dated in the text)
  test('the section has six rules and a per-app table, every cell linked to the vendor', async ({ page }) => {
    await page.goto(PATH);
    const heading = page.locator('article h2#before-you-connect-anything');
    await expect(heading).toHaveText('Before you connect anything');
    // Each rule's bold lead, in order: a rule reworded into its opposite fails here.
    await expect(page.locator('article h2#before-you-connect-anything + p + ol > li > strong')).toHaveText([
      'Connect it yourself, on your own account.',
      'Connect the narrowest thing that works.',
      'A person approves anything that leaves.',
      'Know how to turn it off.',
      'Some things should not be connected at all.',
      'Check what your plan does with connected data.',
    ]);
    // Rule 3's body keeps the person in the loop.
    await expect(page.locator('article h2#before-you-connect-anything + p + ol > li').nth(2)).toContainText(
      'Ask for drafts, not sends. Where the app asks before it sends, leave that on.',
    );
    // The chat-settings pointer names the first table's column, not the connect table.
    await expect(page.locator('article')).toContainText('in the first table on this page, in its last column');

    const rows = page.locator('[data-connect-table] tbody tr');
    expect(await rows.evaluateAll((trs) => trs.map((tr) => tr.getAttribute('data-connect')))).toEqual(
      AI_TOOLS.map((t) => t.id),
    );
    for (const tool of AI_TOOLS) {
      const cells = page.locator(`[data-connect-table] tr[data-connect="${tool.id}"] td`);
      await expect(cells, tool.id).toHaveCount(3);
      for (let i = 0; i < 3; i++) {
        const hrefs = await cells.nth(i).locator('a[data-connect-source]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
        expect(hrefs.length, `${tool.id} cell ${i} has a source link`).toBeGreaterThan(0);
        for (const h of hrefs) expect(onDomain(h, tool.domains), `${tool.id} cell ${i} ${h}`).toBe(true);
        // The cell says something besides its Source link.
        const prose = (await cells.nth(i).innerText()).replace(/Source/g, '').trim();
        expect(prose.length, `${tool.id} cell ${i} has prose`).toBeGreaterThan(40);
        // Rule 4 promises the last column says how to switch the connection off.
        if (i === 2) expect(prose, `${tool.id} says how to turn it off`).toMatch(/disconnect|on or off/i);
      }
    }
    // Rule 6 is dated, as the rest of the guide's claims are.
    await expect(page.locator('article')).toContainText('December 2, 2026');
  });
});

// protects=the picker section is headed "Find your app" and every in-page link on the guide (table of contents included) lands on a real id;
// fails_when=the heading is renamed without the anchor following, or a #fragment link points at an id that is gone;
// no_claim=does not check the picker's questions, answers or scroll position.
test('which-tool: the picker heading says what you get, and in-page links resolve', async ({ page }) => {
  await page.goto(PATH);
  await expect(page.locator('h2#find-your-app')).toHaveText('Find your app');
  await expect(page.locator('[data-tool-picker]')).toHaveAttribute('aria-label', /.+/);
  const hrefs = await page.$$eval('a[href^="#"]', (as) => as.map((a) => a.getAttribute('href')!).filter((h) => h.length > 1));
  expect(hrefs).toContain('#find-your-app');
  for (const h of new Set(hrefs)) expect(await page.locator(`[id="${h.slice(1)}"]`).count(), h).toBeGreaterThan(0);
});
