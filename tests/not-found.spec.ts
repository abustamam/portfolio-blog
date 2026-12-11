import { test, expect } from '@playwright/test';

// protects=a mistyped address gets a 404 status with the designed page, not the server's stock one;
// fails_when=the status is not 404, the h1 is not "Page not found", or the page has no header and footer;
// no_claim=does not check nginx (scripts/check-nginx.sh does) or that the links resolve
test('a missing path is a 404 with the designed page', async ({ page }) => {
  const res = await page.goto('/nope-not-here');
  expect(res?.status()).toBe(404);
  await expect(page.locator('h1')).toHaveText('Page not found');
  await expect(page.locator('header').first()).toBeVisible();
  await expect(page.locator('footer').first()).toBeVisible();
});

// protects=the one 404.html works on both hosts, so its links are absolute;
// fails_when=the page has other than three links in [data-not-found], or one is relative or points elsewhere;
// no_claim=does not follow the links
test('the 404 page offers three absolute links', async ({ page }) => {
  await page.goto('/nope-not-here');
  const hrefs = await page.locator('[data-not-found] a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs).toEqual([
    'https://bustamam.tech/work/',
    'https://bustamam.tech/writing/',
    'https://ai.bustamam.tech/ai-guides/',
  ]);
});

// protects=the 404 page fits a phone;
// fails_when=the document is wider than a 390 px viewport;
// no_claim=does not check other widths or the other pages
test('the 404 page does not overflow at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/nope-not-here');
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(w).toBe(390);
});

// protects=the 404 page is a real mobile page that search engines skip;
// fails_when=the page has no viewport meta, or no robots meta containing noindex;
// no_claim=does not check the robots.txt or the response headers
test('the 404 page has a viewport meta and a robots noindex', async ({ page }) => {
  await page.goto('/nope-not-here');
  await expect(page.locator('meta[name="viewport"]')).toHaveCount(1);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
});
