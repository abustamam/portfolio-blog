import { test, expect } from '@playwright/test';

// De-slop guard. Spec: docs/superpowers/specs/2026-12-09-deslop-design.md.
// Each check names something the site used to show that told a reader nothing
// about where they are, what a thing is, or what to do next.

const PAGES = [
  '/',
  '/work/',
  '/writing/',
  '/about/',
  '/contact/',
  '/colophon/',
  '/writing/six-ways-i-fooled-myself-benchmarking/',
  '/work/fyc-preguntale/',
];

// PR 1: status and stack text.
// "based in" is the old grid's first label; it appears nowhere else in site prose.
// "one-person practice" does not match /about's "one-person consulting practice".
const BANNED_TEXT = [
  'all systems nominal',
  'built with astro',
  'limited capacity',
  'deep red',
  'one-person practice',
  'seamless',
  'california · remote',
  'based in',
];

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
      const footer = page.getByRole('contentinfo');
      await expect(footer).toHaveCount(1);
      await expect(footer.locator('.rounded-full')).toHaveCount(0);
    });
  }

  test('the hero states the location as text, with no dot', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('section[aria-labelledby="hero-heading"]');
    await expect(hero.getByText('California, remote', { exact: true })).toBeVisible();
    await expect(hero.locator('.rounded-full.bg-accent')).toHaveCount(0);
  });

  for (const path of ['/', '/writing/six-ways-i-fooled-myself-benchmarking/']) {
    test(`the closing call to action on ${path} shows the address and no dot or grid`, async ({ page }) => {
      await page.goto(path);
      const cta = page.locator('section', { hasText: 'a few clients at a time' }).last();
      await expect(cta).toHaveCount(1);
      await expect(cta.getByRole('link', { name: /start a conversation/ })).toBeVisible();
      await expect(cta.getByText('admin@bustamam.tech', { exact: true })).toBeVisible();
      await expect(cta.locator('.rounded-full')).toHaveCount(0);
      // The old grid's cell labels (based in / working / hours / contact / elsewhere).
      await expect(cta.locator('div.text-faint.text-12.uppercase.tracking-loose')).toHaveCount(0);
      await expect(cta).not.toContainText(/based in/i);
    });
  }
});
