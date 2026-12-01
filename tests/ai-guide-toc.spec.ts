import { test, expect } from '@playwright/test';

// Guides with at least GUIDE_TOC_MIN_SECTIONS (4) h2 sections get the same
// "§ contents" sidebar and progress bar as blog posts. job-search has 10 h2
// sections; examples and glossary have fewer than four. Headings are read from
// the rendered article, so h2s from imported partials (prompt, never-paste) count.
// (/ai-guides/trading-bot/ is not on main yet: PR #165.)
const LONG = '/ai-guides/job-search/';
const SHORT = ['/ai-guides/examples/', '/ai-guides/glossary/'];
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

  test('is a left rail beside the reading column, which keeps its width', async ({ page }) => {
    await page.goto(LONG);
    const toc = await page.locator('details.post-toc-details').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { right: r.right, top: r.top, bottom: r.bottom };
    });
    const art = await page.locator('article.post-prose').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, bottom: r.bottom, width: r.width };
    });
    expect(toc.right).toBeLessThanOrEqual(art.left);
    expect(toc.top).toBeLessThan(art.bottom);
    expect(art.top).toBeLessThan(toc.bottom);
    expect(art.width).toBeGreaterThan(600);
    expect(art.width).toBeLessThanOrEqual(46 * 16 + 1);
  });

  test('includes headings from imported partials (prompt, never-paste)', async ({ page }) => {
    await page.goto('/ai-guides/prompt/');
    const links = page.locator('details.post-toc-details a.toc-link');
    await expect(links).toHaveCount(6);
    await expect(links.locator('xpath=self::*[@href="#worked-example"]')).toHaveCount(1);
    await page.goto('/ai-guides/never-paste/');
    await expect(page.locator('details.post-toc-details')).toHaveCount(1);
    expect(await page.locator('details.post-toc-details a.toc-link').count()).toBeGreaterThanOrEqual(4);
  });

  test('entry text has entities decoded once (curly quotes)', async ({ page }) => {
    await page.goto('/ai-guides/prompt/');
    const texts = await page.locator('details.post-toc-details a.toc-link').allTextContents();
    expect(texts.join('|')).not.toMatch(/&(amp|#\d+|#x[0-9a-f]+|quot|lt|gt);/i);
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

test.describe('wide comparison tables stay in the reading column', () => {
  for (const width of [1152, 1440]) {
    test(`at ${width}px they neither cover the contents nor overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/ai-guides/which-tool/');
      const m = await page.evaluate(() => {
        const toc = document.querySelector('details.post-toc-details')!.getBoundingClientRect();
        const wide = [...document.querySelectorAll('.guide-wide')].map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right };
        });
        return { tocRight: toc.right, wide, iw: window.innerWidth, sw: document.documentElement.scrollWidth };
      });
      expect(m.wide.length).toBeGreaterThan(0);
      for (const w of m.wide) {
        expect(w.left).toBeGreaterThanOrEqual(m.tocRight);
        expect(w.right).toBeLessThanOrEqual(m.iw);
      }
      expect(m.sw).toBeLessThanOrEqual(m.iw);
    });
  }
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
