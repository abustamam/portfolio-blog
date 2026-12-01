import { test, expect } from '@playwright/test';

// Guides with at least GUIDE_TOC_MIN_SECTIONS (4) h2 sections get the same
// "§ contents" sidebar and progress bar as blog posts. job-search has 10 h2
// sections; prompt and examples have fewer than four.
// (/ai-guides/trading-bot/ is not on main yet: PR #165.)
const LONG = '/ai-guides/job-search/';
const SHORT = ['/ai-guides/prompt/', '/ai-guides/examples/'];
const BLOG = '/writing/url-shortener-phase-1-baseline/';

test.describe('guide table of contents', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('appears on a long guide and a click jumps to its section', async ({ page }) => {
    await page.goto(LONG);
    const toc = page.locator('details.post-toc-details');
    await expect(toc).toBeVisible();
    await expect(toc).toHaveJSProperty('open', true);
    const links = toc.locator('a.toc-link');
    expect(await links.count()).toBeGreaterThanOrEqual(4);

    const target = links.nth(3);
    const href = (await target.getAttribute('href'))!;
    const id = href.slice(1);
    await target.click();
    await expect(page).toHaveURL(new RegExp(`#${id}$`));
    const heading = page.locator(`h2[id="${id}"]`);
    await expect(heading).toBeInViewport();
    await expect(target).toHaveClass(/active/);
  });

  test('every entry points at a real heading', async ({ page }) => {
    await page.goto(LONG);
    const hrefs = await page.locator('details.post-toc-details a.toc-link').evaluateAll(
      (as) => as.map((a) => a.getAttribute('href')!.slice(1)),
    );
    expect(hrefs.length).toBeGreaterThanOrEqual(4);
    for (const id of hrefs) expect(await page.locator(`h2[id="${id}"]`).count()).toBe(1);
  });

  test('keeps the reading column width when it is present', async ({ page }) => {
    await page.goto(LONG);
    const w = await page.locator('article.post-prose').evaluate((el) => el.getBoundingClientRect().width);
    expect(w).toBeGreaterThan(600);
    expect(w).toBeLessThanOrEqual(46 * 16 + 1);
  });

  for (const path of SHORT) {
    test(`is absent on a short guide (${path})`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('details.post-toc-details')).toHaveCount(0);
      await expect(page.locator('#progress-bar')).toHaveCount(0);
    });
  }

  test('progress bar grows after scrolling', async ({ page }) => {
    await page.goto(LONG);
    const bar = page.locator('#progress-bar');
    const width = () => bar.evaluate((el) => (el as HTMLElement).getBoundingClientRect().width);
    expect(await width()).toBe(0);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
    await expect.poll(width).toBeGreaterThan(5);
    await expect(page.locator('#progress-label')).toContainText('min remaining');
  });
});

test.describe('guide table of contents on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('stays collapsed and does not scroll sideways', async ({ page }) => {
    await page.goto(LONG);
    const toc = page.locator('details.post-toc-details');
    await expect(toc).toHaveCount(1);
    await expect(toc).toHaveJSProperty('open', false);
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(sw).toBeLessThanOrEqual(iw);
    const body = await page.evaluate(() => document.body.scrollWidth);
    expect(body).toBeLessThanOrEqual(iw);
  });
});

test.describe('blog post table of contents (regression)', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('still renders the contents and progress bar', async ({ page }) => {
    await page.goto(BLOG);
    const toc = page.locator('details.post-toc-details');
    await expect(toc).toBeVisible();
    await expect(toc.locator('summary')).toHaveText('§ contents');
    expect(await toc.locator('a.toc-link').count()).toBeGreaterThan(0);
    await expect(page.locator('#progress-bar')).toHaveCount(1);
    await expect(page.getByText('progress', { exact: true })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
    await expect.poll(() => page.locator('#progress-bar').evaluate((el) => (el as HTMLElement).getBoundingClientRect().width)).toBeGreaterThan(5);
    await expect(page.locator('.toc-link.active')).toHaveCount(1);
  });
});
