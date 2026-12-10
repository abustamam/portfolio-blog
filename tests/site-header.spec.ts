import { test, expect } from '@playwright/test';
import { TRAINING_OPEN } from './training-flag';

// Which primary-nav item is marked as the section the page belongs to.
// null: the page belongs to none of them, so nothing is marked.
const CASES: [path: string, label: string | null, exact: boolean][] = [
  ['/', null, false],
  ['/colophon/', null, false],
  ['/writing/', 'writing', true],
  ['/series/', 'writing', false],
  ['/work/', 'work', true],
  ['/about/', 'about', true],
  ['/contact/', 'contact', true],
  ['/ai-guides/', 'ai guides', true],
  ['/ai-guides/prompt/', 'ai guides', false],
  // While sign-ups are closed the nav has no training item, so these pages mark nothing.
  ['/ai-training/', TRAINING_OPEN ? 'ai training' : null, true],
  ['/ai-quiz/', TRAINING_OPEN ? 'ai training' : null, false],
  ['/ai-cohort/', TRAINING_OPEN ? 'ai training' : null, false],
];

test.describe('site header: current section', () => {
  for (const [path, label, exact] of CASES) {
    test(`${path} marks ${label ?? 'nothing'}`, async ({ page }) => {
      await page.goto(path);
      for (const nav of ['Primary', 'Mobile primary']) {
        const current = page.locator(`nav[aria-label="${nav}"] a[aria-current]`);
        if (label === null) {
          await expect(current, nav).toHaveCount(0);
          continue;
        }
        await expect(current, nav).toHaveCount(1);
        expect((await current.textContent())?.trim(), nav).toBe(label);
        // "page" only on the link to this very page; a section ancestor is "true".
        await expect(current, nav).toHaveAttribute('aria-current', exact ? 'page' : 'true');
      }
      // The desktop nav inks the current item and mutes the rest.
      const inked = await page
        .locator('nav[aria-label="Primary"] a')
        .evaluateAll((as) => as.filter((a) => a.classList.contains('text-ink')).map((a) => a.textContent?.trim()));
      expect(inked).toEqual(label === null ? [] : [label]);
      // The drawer links are all ink, so the current one is set in a heavier weight.
      const heavier = await page.locator('nav[aria-label="Mobile primary"] a').evaluateAll((as) => {
        const weight = (a: Element) => Number(getComputedStyle(a).fontWeight);
        const base = Math.min(...as.map(weight));
        return as.filter((a) => weight(a) > base).map((a) => a.textContent?.trim());
      });
      expect(heavier).toEqual(label === null ? [] : [label]);
    });
  }
});

// protects=on an AI page the links to writing, work and about are absolute main-host URLs and the AI links stay root-relative, in the header, the drawer and the footer;
// fails_when=a nav or footer link to /writing, /work or /about is root-relative on an AI page (it would 404 on the AI host), or an AI link is made absolute;
// no_claim=does not follow the links, and does not cover the brand logo link
test.describe('AI host header and footer', () => {
  for (const path of ['/ai-guides/', '/ai-guides/prompt/', '/consulting/', '/consulting/contact/']) {
    test(`${path} links back to the main host with absolute URLs`, async ({ page }) => {
      await page.goto(path);
      for (const nav of ['Primary', 'Mobile primary']) {
        const hrefs = await page.locator(`nav[aria-label="${nav}"] a`).evaluateAll((as) => as.map((a) => a.getAttribute('href')));
        expect(hrefs, nav).toEqual([
          '/ai-guides/',
          ...(TRAINING_OPEN ? ['/ai-training/'] : []),
          '/consulting/',
          'https://bustamam.tech/writing',
          'https://bustamam.tech/work',
          'https://bustamam.tech/about',
          ...(nav === 'Primary' ? ['https://bustamam.tech/writing'] : []),
        ]);
      }
      const footer = await page.locator('footer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      expect(footer).toEqual([
        ...(TRAINING_OPEN ? ['/ai-training/'] : []),
        '/consulting/',
        '/consulting/contact/',
        'https://bustamam.tech/about',
      ]);
      await expect(page.locator('footer')).not.toContainText('taught by');
    });
  }
});

// protects=the portfolio nav and footer are unchanged by the AI-host work;
// fails_when=a portfolio page gets the AI nav or an absolute link, or loses contact, rss, json feed or colophon;
// no_claim=does not cover the AI pages, which the block above does
test.describe('portfolio header and footer', () => {
  test('/writing/ keeps the portfolio nav and footer', async ({ page }) => {
    await page.goto('/writing/');
    const hrefs = await page.locator('nav[aria-label="Primary"] a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs).toEqual([
      '/writing',
      '/work',
      '/about',
      '/contact',
      '/writing',
    ]);
    const footer = await page.locator('footer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(footer).toEqual(['/rss.xml', '/feed.json', '/colophon']);
  });

  // protects=a visitor on a portfolio page is not offered the AI guides, training or consulting, in the header, the drawer or the footer;
  // fails_when=any nav or footer link on a portfolio page points at an AI path or the AI host, or a nav label says ai or consulting;
  // no_claim=says nothing about links in page bodies (scripts/check-links.mjs covers those)
  for (const path of ['/', '/writing/', '/work/', '/about/', '/contact/']) {
    test(`${path} has no AI links in its nav or footer`, async ({ page }) => {
      await page.goto(path);
      const links = await page.locator('header a, footer a, nav a').evaluateAll((as) =>
        as.map((a) => ({ href: a.getAttribute('href') ?? '', text: (a.textContent ?? '').trim().toLowerCase() })),
      );
      for (const { href, text } of links) {
        expect(href, `link "${text}"`).not.toMatch(/\/(ai-guides|ai-training|ai-quiz|ai-cohort|automation|consulting)(\/|$)|ai\.bustamam\.tech/);
        expect(text).not.toMatch(/\bai (guides|training)\b|consulting/);
      }
    });
  }
});
