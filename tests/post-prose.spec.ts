import { test, expect } from '@playwright/test';

const POST = '/writing/six-ways-i-fooled-myself-benchmarking/';

test.describe('post prose', () => {
  test('table cells have padding and a rule, and headers do not touch', async ({ page }) => {
    // protects=table typesetting in posts; fails_when=td padding-right < 16px, no 1px bottom rule, or header text within 16px of the next header; no_claim=table content or mobile overflow
    await page.goto(POST);
    const td = page.locator('article.post-prose td').first();
    const css = await td.evaluate((el) => {
      const c = getComputedStyle(el);
      return { pr: parseFloat(c.paddingRight), bb: parseFloat(c.borderBottomWidth) };
    });
    expect(css.pr).toBeGreaterThanOrEqual(16);
    expect(css.bb).toBe(1);
    const gap = await page.locator('article.post-prose th').evaluateAll((ths) => {
      const rect = (el: Element) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return r.getBoundingClientRect();
      };
      return rect(ths[1]).left - rect(ths[0]).right;
    });
    expect(gap).toBeGreaterThanOrEqual(16);
  });

  test('a bulleted list shows disc markers', async ({ page }) => {
    // protects=visible bullets on post lists; fails_when=the first ul has list-style-type other than disc or not four items; no_claim=ordered lists or guide lists
    await page.goto(POST);
    const ul = page.locator('article.post-prose ul').first();
    await expect(ul).toHaveCSS('list-style-type', 'disc');
    await expect(ul.locator('> li')).toHaveCount(4);
  });

  for (const path of [POST, '/about/']) {
    test(`no drop cap on ${path}`, async ({ page }) => {
      // protects=first letter is not floated or enlarged; fails_when=::first-letter floats or its font size differs from the paragraph; no_claim=paragraph wording
      await page.goto(path);
      const r = await page.locator('.post-prose > p, .about-prose p').first().evaluate((p) => {
        const f = getComputedStyle(p, '::first-letter');
        return { float: f.float, size: f.fontSize, para: getComputedStyle(p).fontSize };
      });
      expect(r.float).toBe('none');
      expect(r.size).toBe(r.para);
    });
  }

  test('mobile contents toggle has a chevron that rotates when opened', async ({ page }) => {
    // protects=the Contents summary looks tappable; fails_when=no single svg in summary, or its transform is unchanged after opening; no_claim=desktop layout
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(POST);
    const summary = page.locator('details.post-toc-details > summary');
    await expect(summary.locator('svg')).toHaveCount(1);
    const svg = summary.locator('svg');
    const before = await svg.evaluate((el) => getComputedStyle(el).transform);
    await summary.click();
    await expect(page.locator('details.post-toc-details')).toHaveJSProperty('open', true);
    await expect
      .poll(() => svg.evaluate((el) => getComputedStyle(el).transform))
      .not.toBe(before);
  });

  test('every post row on /writing/ has the same resting background', async ({ page }) => {
    // protects=no row looks permanently hovered; fails_when=any a.post-row background differs from the first; no_claim=hover styling
    await page.goto('/writing/');
    await page.mouse.move(0, 0);
    const bgs = await page
      .locator('a.post-row')
      .evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
    expect(bgs.length).toBeGreaterThan(1);
    expect(new Set(bgs).size).toBe(1);
  });
});
