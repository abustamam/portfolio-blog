import { test, expect } from '@playwright/test';
import { DUPLICATE_PAIRS, LATENCY_MS, formatMs } from '../src/consts/homeFigures';

// Words that sell consulting. None may appear on a portfolio page.
const CONSULTING_WORDS = ['limited capacity', 'fractional', 'hire me', 'engagement', 'a few clients at a time', 'start a conversation'];

// protects=the home page has its four sections, in order, with the case studies in the order the issue gives;
// fails_when=a section is missing, reordered or renamed, or a case study is missing or out of order;
// no_claim=does not check what is inside a section beyond its heading and links, nor how it looks
test('the home page has four sections in order', async ({ page }) => {
  await page.goto('/');
  const labels = await page
    .locator('#terminal-inert-siblings > section')
    .evaluateAll((sections) =>
      sections.map((s) => document.getElementById(s.getAttribute('aria-labelledby') ?? '')?.textContent?.trim() ?? ''),
    );
  expect(labels).toEqual(['I build fast, AI-powered products.', 'Four numbers', 'Case studies', 'Stack']);
  const cases = await page.locator('[data-case-study]').evaluateAll((els) => els.map((e) => e.getAttribute('data-case-study')));
  expect(cases).toEqual(['salty-ai', 'edvo', 'salty']);
  for (const id of cases) {
    const card = page.locator(`[data-case-study="${id}"]`);
    await expect(card.getByRole('link', { name: 'Read the case study →' })).toHaveAttribute('href', `/work/${id}/`);
  }
  // Two case studies carry a figure with the numbers in its label; salty carries none.
  await expect(page.locator('[data-case-study="edvo"] figure svg')).toHaveAttribute('aria-label', /1,000 milliseconds.*100 milliseconds/);
  await expect(page.locator('[data-case-study="salty-ai"] figure svg')).toHaveAttribute('aria-label', /81 before, 0 after/);
  await expect(page.locator('[data-case-study="salty"] figure')).toHaveCount(0);
});

// protects=each of the four numbers links to the case study it comes from, and the sourced figure keeps its source note;
// fails_when=a number links to the wrong entry, a value changes, or the ~$150M note is dropped;
// no_claim=does not prove the numbers are true (scripts/home-figures.test.ts checks each against its work entry)
test('the four numbers link to their case studies', async ({ page }) => {
  await page.goto('/');
  const items = page.locator('[data-figure]');
  await expect(items).toHaveCount(4);
  const rows = await items.evaluateAll((els) =>
    els.map((el) => ({ entry: el.getAttribute('data-figure'), href: el.querySelector('a')?.getAttribute('href'), text: (el as HTMLElement).innerText.replace(/\s+/g, ' ') })),
  );
  expect(rows.map((r) => [r.entry, r.href])).toEqual([
    ['edvo', '/work/edvo/'],
    ['salty-ai', '/work/salty-ai/'],
    ['salty', '/work/salty/'],
    ['gavelup', '/work/gavelup/'],
  ]);
  expect(rows[0].text).toContain('1,000 ms → under 100 ms');
  expect(rows[1].text).toContain('81 → 0');
  expect(rows[2].text).toContain('~$150M');
  expect(rows[2].text).toContain('S&P Capital IQ');
  expect(rows[3].text).toContain('49');
});

// protects=the career line has a text alternative that lists the same entries it draws, each linking to its entry;
// fails_when=the SVG draws a band the list does not name, or a segment has no link or accessible name;
// no_claim=does not check bar positions or colours
// fixme until issue 248 brings the career line back.
test.fixme('the career line draws one linked band per entry and lists them as text', async ({ page }) => {
  await page.goto('/');
  const segments = page.locator('#career-heading ~ div svg a');
  const listed = page.locator('#career-heading ~ div ol li a');
  expect(await segments.count()).toBeGreaterThan(5);
  expect(await segments.evaluateAll((as) => as.map((a) => a.getAttribute('href')).sort())).toEqual(
    await listed.evaluateAll((as) => as.map((a) => a.getAttribute('href')).sort()),
  );
  for (const label of await segments.evaluateAll((as) => as.map((a) => a.getAttribute('aria-label')))) expect(label).toBeTruthy();
  await expect(page.locator('#career-heading ~ div ol')).toContainText('acquired');
});

// protects=the career timeline is hidden from the home page, in the DOM and in the shipped HTML source, until issue 248 restores it;
// fails_when=the career section or its heading renders, or its markup or legend text ships in the page source;
// no_claim=does not check the other sections or that the component still builds
test('the career timeline is not on the home page', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#career-heading')).toHaveCount(0);
  expect(await page.content()).not.toContain('Dark bars are jobs');
});

// protects=a visitor reaches the résumé, GitHub and the email from the last section, and the home carries no consulting pitch;
// fails_when=the PDF or GitHub link is missing, a mailto call to action appears outside contact, or a consulting word comes back;
// no_claim=does not check the PDF itself (scripts/check-resume.mjs) or the page at 375px (the next test)
test('the home has the résumé and contact links and no consulting text', async ({ page }) => {
  await page.goto('/');
  const contact = page.locator('section[aria-labelledby="stack-heading"]');
  await expect(contact.getByRole('link', { name: /Résumé/ })).toHaveAttribute('href', '/rasheed-bustamam-resume.pdf');
  await expect(contact.getByRole('link', { name: /GitHub/ })).toHaveAttribute('href', 'https://github.com/abustamam');
  await expect(contact.locator('a[href="mailto:admin@bustamam.tech"]')).toHaveCount(1);
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(1);
  const body = (await page.locator('body').innerText()).toLowerCase();
  for (const w of CONSULTING_WORDS) expect(body, w).not.toContain(w);
  // The stack list is the twelve most common skills, each with a count.
  await expect(contact.getByRole('list', { name: /Most used skills/ }).locator('li')).toHaveCount(12);
});

// protects=the home fits a phone: no sideways scroll and the primary link is above the fold;
// fails_when=any element is wider than the viewport at 375px, or "See my work" starts below 812px;
// no_claim=does not check the pages other than the home
test('the home fits 375x812 with its primary link above the fold', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await page.getByRole('link', { name: 'See my work' }).boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(812);
});

// protects=/about, /contact and a post carry no consulting pitch, and /about points to the AI host for the practice;
// fails_when=a consulting word returns on any of them, or the about page loses its one link to Bustamam Technology;
// no_claim=does not check the AI host's own pages, which keep their consulting copy
test.describe('portfolio pages carry no consulting text', () => {
  for (const path of ['/about/', '/contact/', '/writing/six-ways-i-fooled-myself-benchmarking/']) {
    test(`${path}`, async ({ page }) => {
      await page.goto(path);
      const body = (await page.locator('#terminal-inert-siblings').innerText()).toLowerCase();
      for (const w of CONSULTING_WORDS) expect(body, w).not.toContain(w);
      if (path === '/about/') {
        await expect(page.getByRole('link', { name: 'Bustamam Technology', exact: true })).toHaveAttribute('href', 'https://ai.bustamam.tech/consulting/');
        await expect(page.locator('meta[name="description"]')).toHaveAttribute(
          'content',
          'Rasheed Bustamam is a senior software engineer at Salty.ai, working remotely from California.',
        );
      } else {
        expect(body).not.toContain('consulting');
      }
    });
  }
});

// protects=the two bar figures draw the numbers in HOME_FIGURES: bar widths in proportion, and the printed labels equal the constants;
// fails_when=a bar's width is not its number's share of the longer bar, or a printed label differs from LATENCY_MS / DUPLICATE_PAIRS;
// no_claim=does not check bar colours or the figure's height
test('the bar figures draw the same numbers as the figures list', async ({ page }) => {
  await page.goto('/');
  for (const [entry, numbers, labels] of [
    ['edvo', LATENCY_MS, [formatMs(LATENCY_MS.before), formatMs(LATENCY_MS.after)]],
    ['salty-ai', DUPLICATE_PAIRS, [String(DUPLICATE_PAIRS.before), String(DUPLICATE_PAIRS.after)]],
  ] as const) {
    const svg = page.locator(`[data-case-study="${entry}"] figure svg`);
    const widths = await svg.locator('rect').evaluateAll((rs) => rs.map((r) => Number(r.getAttribute('width'))));
    expect(widths).toHaveLength(2);
    // The 2px floor draws a zero as a sliver; any other value is exactly its share of the longer bar.
    expect(widths[1]).toBeCloseTo(Math.max(2, (numbers.after / numbers.before) * widths[0]), 0);
    expect(await svg.locator('text').evaluateAll((ts) => ts.map((t) => t.textContent))).toEqual(['before', labels[0], 'after', labels[1]]);
  }
});
