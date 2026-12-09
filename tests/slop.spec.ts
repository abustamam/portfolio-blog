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
      await expect(cta.getByRole('link', { name: /start a conversation/i })).toBeVisible();
      await expect(cta.getByText('admin@bustamam.tech', { exact: true })).toBeVisible();
      await expect(cta.locator('.rounded-full')).toHaveCount(0);
      // The old grid's cell labels (based in / working / hours / contact / elsewhere).
      await expect(cta.locator('div.text-faint.text-12.uppercase.tracking-loose')).toHaveCount(0);
      await expect(cta).not.toContainText(/based in/i);
    });
  }
});

// PR 2: eyebrows, numbering and the fake window bar.
const FURNITURE_PAGES = [...PAGES, '/ai-guides/job-search/', '/ai-training/'];

test.describe('no tactical furniture', () => {
  for (const path of FURNITURE_PAGES) {
    test(`${path} has no section marks, no numero column, no prompt-prefixed controls`, async ({ page }) => {
      await page.goto(path);
      const body = await page.locator('#terminal-inert-siblings').innerText();
      expect(body, `section mark on ${path}`).not.toContain('§');
      expect(body, `numero on ${path}`).not.toContain('№');
      const names = await page
        .locator('#terminal-inert-siblings a, #terminal-inert-siblings button')
        .evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()));
      expect(names.filter((n) => n.startsWith('$ '))).toEqual([]);
    });
  }

  test('the window bar is gone and its two real controls live in the header', async ({ page }) => {
    await page.goto('/about/');
    await expect(page.getByText('rasheed@bustamam')).toHaveCount(0);
    await expect(page.locator('button[aria-label$="(unavailable)"]')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('limited availability');
    await expect(page.locator('header #terminal-expand-btn')).toBeVisible();
    await expect(page.locator('header #theme-picker-btn')).toBeVisible();
    await expect(page.locator('#theme-picker-btn')).not.toContainText(/inherit/i);
  });

  test('AI pages keep the letterhead and get no terminal toggle', async ({ page }) => {
    await page.goto('/ai-training/');
    await expect(page.locator('#terminal-expand-btn')).toHaveCount(0);
  });

  for (const width of [320, 375]) {
    test(`the header fits at ${width}px with both controls`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      for (const sel of ['#terminal-expand-btn', '#theme-picker-btn', '#site-nav-open']) {
        const box = await page.locator(sel).boundingBox();
        expect(box, sel).not.toBeNull();
        expect(box!.x, sel).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, sel).toBeLessThanOrEqual(width);
      }
    });
  }

  test('the header search is a link that lands on a focused search box', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/about/');
    await page.locator('#site-search-link').click();
    await expect(page).toHaveURL(/\/writing\/?$/);
    await expect(page.locator('#search-input')).toBeFocused();
  });

  test('the writing list has no static sort label, no number column and no word counts', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/writing/');
    const main = await page.locator('#terminal-inert-siblings').innerText();
    expect(main).not.toMatch(/sort:/i);
    expect(main).not.toMatch(/\d[\d,]*\s+w\b/);
    await expect(page.locator('.post-row__idx')).toHaveCount(0);
  });

  test('case studies and work entries carry no numbering', async ({ page }) => {
    await page.goto('/work/');
    expect(await page.locator('#terminal-inert-siblings').innerText()).not.toMatch(/^\s*0[1-9]\s*$/m);
    await page.goto('/work/salty/');
    await expect(page.locator('body')).not.toContainText(/case study \d/i);
  });
});
