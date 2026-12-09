import { test, expect } from '@playwright/test';

// De-slop guard. Spec: docs/superpowers/specs/2026-12-09-deslop-design.md.
// Each check names something the site used to show that told a reader nothing
// about where they are, what a thing is, or what to do next.

export const PAGES = [
  '/',
  '/work/',
  '/writing/',
  '/about/',
  '/contact/',
  '/colophon/',
  '/writing/six-ways-i-fooled-myself-benchmarking/',
];

// PR 1: status and stack text.
const BANNED_TEXT = ['all systems nominal', 'built with astro', 'limited capacity', 'deep red'];

test.describe('no decorative status', () => {
  for (const path of PAGES) {
    test(`${path} shows no status or footer stack text and no footer dot`, async ({ page }) => {
      await page.goto(path);
      // innerText applies CSS text-transform, so compare in lower case.
      const body = (await page.locator('body').innerText()).toLowerCase();
      for (const s of BANNED_TEXT) {
        // The colophon documents the stack in its body, so "built with astro" is its own text there.
        if (path === '/colophon/' && s === 'built with astro') continue;
        expect(body, `"${s}" on ${path}`).not.toContain(s);
      }
      await expect(page.locator('body > div > footer .rounded-full')).toHaveCount(0);
    });
  }

  test('the hero states the location as text, with no dot', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('section[aria-labelledby="hero-heading"]');
    await expect(hero.getByText('California, remote', { exact: true })).toBeVisible();
    await expect(hero.locator('.rounded-full.bg-accent')).toHaveCount(0);
  });

  test('the closing call to action shows the address and no metadata grid', async ({ page }) => {
    await page.goto('/');
    const cta = page.locator('section', { hasText: 'a few clients at a time' }).last();
    await expect(cta.getByText('admin@bustamam.tech', { exact: true })).toBeVisible();
    await expect(cta.locator('.rounded-full')).toHaveCount(0);
    await expect(cta).not.toContainText(/based in/i);
  });
});
