import { test, expect, type Page } from '@playwright/test';

// Page shell (#279): the footer pins to the window bottom on short pages, and a first
// visit follows the system's dark setting.

const WORK = '/work/gavelup/';
const AI = '/ai-training/reserved/';
const LONG = '/writing/six-ways-i-fooled-myself-benchmarking/';
// scrollHeight of LONG at 1280x800 on main before the change (#279), measured 2026-12-11.
const LONG_BEFORE = 5971;

async function shell(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => ({
    footerBottom: document.querySelector('#terminal-inert-siblings > footer')!.getBoundingClientRect().bottom,
    inner: window.innerHeight,
    scroll: document.documentElement.scrollHeight,
  }));
}

test.describe('footer pinned on short pages', () => {
  // protects=a short page's footer ends at the window bottom with no bare band; fails_when=the wrapper stops filling body's min-height or the footer loses margin-top:auto; no_claim=anything about pages taller than the window
  for (const h of [800, 1400]) {
    test(`${WORK} at 1280x${h}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: h });
      await page.goto(WORK);
      const m = await shell(page);
      expect(Math.abs(m.footerBottom - m.inner)).toBeLessThanOrEqual(1);
      expect(m.scroll).toBe(m.inner);
    });
  }

  // protects=the same pin on a page with the letterhead bar; fails_when=the letterhead page's wrapper does not fill the window; no_claim=other AI pages
  test(`${AI} with the letterhead`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(AI);
    await page.evaluate(() => document.fonts.ready);
    const natural = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: 1280, height: natural + 200 });
    const m = await shell(page);
    expect(Math.abs(m.footerBottom - m.inner)).toBeLessThanOrEqual(1);
    expect(m.scroll).toBe(m.inner);
  });

  // protects=a long page keeps its height and the footer stays last in flow; fails_when=the flex change adds or removes height on a tall page; no_claim=other long pages
  test('a long page is unchanged', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(LONG);
    const m = await shell(page);
    expect(m.scroll).toBe(LONG_BEFORE);
    const lastIsFooter = await page.evaluate(
      () => document.querySelector('#terminal-inert-siblings')!.lastElementChild!.tagName === 'FOOTER',
    );
    expect(lastIsFooter).toBe(true);
  });

  // protects=terminal mode still covers the viewport; fails_when=the body flex layout shrinks or offsets the fixed shell; no_claim=terminal contents
  test('terminal mode covers the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(WORK);
    await page.keyboard.press('Control+Shift+T');
    const term = page.locator('#terminal-mode-shell');
    await expect(term).toBeVisible();
    const box = await term.boundingBox();
    expect(Math.abs(box!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(box!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(box!.width - 1280)).toBeLessThanOrEqual(1);
    expect(Math.abs(box!.height - 800)).toBeLessThanOrEqual(1);
  });
});

test.describe('first-visit theme follows the system', () => {
  async function probe(page: Page, stored?: string) {
    await page.addInitScript((t) => {
      if (t) localStorage.setItem('theme', t);
      document.addEventListener('DOMContentLoaded', () => {
        (window as any).__darkAtDCL = document.documentElement.classList.contains('dark');
      });
    }, stored);
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    return page.evaluate(() => (window as any).__darkAtDCL as boolean);
  }

  test.describe('system dark, empty storage', () => {
    test.use({ colorScheme: 'dark' });
    // protects=a first visit on a dark system gets the dark class before paint, the "Dark" label and checked item, and storage is not written; fails_when=the pre-paint or picker fallback is 'light', or either writes storage; no_claim=the dark palette
    test('is dark, labelled, checked, and writes nothing', async ({ page }) => {
      expect(await probe(page)).toBe(true);
      await expect(page.locator('#theme-picker-label')).toContainText('Dark');
      await page.locator('#theme-picker-btn').click();
      await expect(page.locator('[data-brightness="dark"]')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('[data-brightness="light"]')).toHaveAttribute('aria-checked', 'false');
      expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
    });

    // protects=an explicit stored choice beats the system setting; fails_when=the fallback overrides localStorage.theme; no_claim=the picker's label for a stored choice
    test('a stored light choice wins', async ({ page }) => {
      expect(await probe(page, 'light')).toBe(false);
    });
  });

  test.describe('system light, empty storage', () => {
    test.use({ colorScheme: 'light' });
    // protects=a light system stays light with the "Light" label; fails_when=the fallback goes dark on a light system; no_claim=the amber and ice themes
    test('is light and labelled Light', async ({ page }) => {
      expect(await probe(page)).toBe(false);
      await expect(page.locator('#theme-picker-label')).toContainText('Light');
    });
  });
});
