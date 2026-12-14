import { test, expect } from '@playwright/test';

// The wordmark must not depend on installed fonts: it is outlined paths, and
// TECHNOLOGY's ink spans exactly BUSTAMAM's ink, left edge to right edge.
// protects=the AI-host logo is outlined paths and TECHNOLOGY spans exactly BUSTAMAM's ink;
// fails_when=the logo has <text> or the two lines' edges differ by 1 unit or more;
// no_claim=issue #296 retargets this from / to /ai-guides/ because the portfolio host now shows the name wordmark
test('header wordmark is outlined and TECHNOLOGY is justified to BUSTAMAM', async ({ page }) => {
  await page.goto('/ai-guides/');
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

test.describe('header brand per host', () => {
  // protects=portfolio pages show the name wordmark and not the consulting logo;
  // fails_when=a portfolio header lacks aria-label="Rasheed Bustamam", has .brand-logo-svg, or says TECHNOLOGY, or the link is not to / or under 24px tall;
  // no_claim=does not check the AI host or the wordmark's visual design
  for (const path of ['/', '/work/', '/writing/', '/about/', '/contact/', '/colophon/']) {
    test(`${path} header shows the name wordmark`, async ({ page }) => {
      await page.goto(path);
      const header = page.locator('body > header, header').first();
      await expect(header.locator('[aria-label="Rasheed Bustamam"]')).toHaveCount(1);
      await expect(header.locator('.brand-logo-svg')).toHaveCount(0);
      expect(await header.innerText()).not.toMatch(/technology/i);
      const link = header.locator('a:has([aria-label="Rasheed Bustamam"])');
      await expect(link).toHaveAttribute('href', '/');
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    });
  }

  // protects=AI-host pages keep the BrandLogo and not the name wordmark;
  // fails_when=an AI-host header lacks .brand-logo-svg or carries aria-label="Rasheed Bustamam";
  // no_claim=does not check the logo's drawing
  for (const path of ['/ai-guides/', '/consulting/']) {
    test(`${path} header shows the logo`, async ({ page }) => {
      await page.goto(path);
      const header = page.locator('header').first();
      await expect(header.locator('.brand-logo-svg')).toHaveCount(1);
      await expect(header.locator('[aria-label="Rasheed Bustamam"]')).toHaveCount(0);
    });
  }

  // protects=the portfolio header does not overflow a 375px phone;
  // fails_when=the document is wider than the viewport on /;
  // no_claim=other pages and widths
  test('no horizontal overflow at 375px on /', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe('wordmark draw animation', () => {
  // protects=the wordmark draws on the first page of a session (a page without a scripted terminal) and not on the next;
  // fails_when=the first page does not draw, or a later page draws again;
  // no_claim=issue #296 moves this to /ai-guides/ then /consulting/contact/ (AI-host pages), since the portfolio host has no logo
  test('plays on the first page of a session, not on the next', async ({ page }) => {
    await page.goto('/ai-guides/');
    await expect(page.locator('.brand-logo-wrap')).toHaveClass(/is-drawing/);
    await page.goto('/consulting/contact/');
    await expect(page.locator('.brand-logo-wrap')).not.toHaveClass(/is-drawing/);
  });

  // protects=on a page with a scripted terminal the wordmark does not draw at DOMContentLoaded or later, and not on the next page either;
  // fails_when=is-drawing is present on /consulting/ in a fresh session, or the wordmark draws on /ai-guides/ afterwards;
  // no_claim=does not check the terminal's own animation (tests/home-hero.spec.ts)
  test('does not draw on a page with a scripted terminal', async ({ page }) => {
    await page.goto('/consulting/');
    expect(await page.evaluate(() => new Promise<boolean>((res) => {
      const check = () => res(document.querySelector('.brand-logo-wrap')!.classList.contains('is-drawing'));
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check);
      else check();
    }))).toBe(false);
    await expect(page.locator('.brand-logo-wrap')).not.toHaveClass(/is-drawing/);
    await page.goto('/ai-guides/');
    await expect(page.locator('.brand-logo-wrap')).not.toHaveClass(/is-drawing/);
  });

  test('never plays under prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/ai-guides/');
    await expect(page.locator('.brand-logo-wrap')).not.toHaveClass(/is-drawing/);
  });
});
