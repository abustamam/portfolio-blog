import { test, expect } from '@playwright/test';

// The wordmark must not depend on installed fonts: it is outlined paths, and
// TECHNOLOGY's ink spans exactly BUSTAMAM's ink, left edge to right edge.
test('header wordmark is outlined and TECHNOLOGY is justified to BUSTAMAM', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator('.brand-logo-svg');
  await expect(svg.locator('text')).toHaveCount(0);

  const box = await svg.evaluate((el) => {
    const bb = (sel: string) => (el.querySelector(sel) as SVGGraphicsElement).getBBox();
    const top = bb('.wordmark-top');
    const sub = bb('.wordmark-sub');
    return { topL: top.x, topR: top.x + top.width, subL: sub.x, subR: sub.x + sub.width };
  });
  expect(Math.abs(box.topL - box.subL)).toBeLessThan(1);
  expect(Math.abs(box.topR - box.subR)).toBeLessThan(1);
});

test.describe('wordmark draw animation', () => {
  // protects=the wordmark draws on the first page of a session (a page without a scripted terminal) and not on the next;
  // fails_when=the first page does not draw, or a later page draws again;
  // no_claim=issue #276 moves this from / to /work/ because / now types its terminal instead
  test('plays on the first page of a session, not on the next', async ({ page }) => {
    await page.goto('/work/');
    await expect(page.locator('.brand-logo-wrap')).toHaveClass(/is-drawing/);
    await page.goto('/writing');
    await expect(page.locator('.brand-logo-wrap')).not.toHaveClass(/is-drawing/);
  });

  // protects=on a page with a scripted terminal the wordmark does not draw at DOMContentLoaded or later, and not on the next page either;
  // fails_when=is-drawing is present on / in a fresh session, or the wordmark draws on /work/ afterwards;
  // no_claim=does not check the terminal's own animation (tests/home-hero.spec.ts)
  test('does not draw on a page with a scripted terminal', async ({ page }) => {
    await page.goto('/');
    expect(await page.evaluate(() => new Promise<boolean>((res) => {
      const check = () => res(document.querySelector('.brand-logo-wrap')!.classList.contains('is-drawing'));
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check);
      else check();
    }))).toBe(false);
    await expect(page.locator('.brand-logo-wrap')).not.toHaveClass(/is-drawing/);
    await page.goto('/work/');
    await expect(page.locator('.brand-logo-wrap')).not.toHaveClass(/is-drawing/);
  });

  test('never plays under prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator('.brand-logo-wrap')).not.toHaveClass(/is-drawing/);
  });
});
