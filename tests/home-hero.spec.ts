import { test, expect } from '@playwright/test';

const HEADLINE = /Product engineer for AI-native teams\./;

// protects=the home page leads with the employer-facing hero and the right title;
// fails_when=the headline, the positioning line, the two links or the title change, or the old consulting copy comes back;
// no_claim=does not check the sections below the hero (tests/home.spec.ts)
test.describe('homepage hero copy', () => {
  test('states the role, links the work and the résumé, and drops the consulting copy', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText(HEADLINE);
    const hero = page.locator('section[aria-labelledby="hero-heading"]');
    await expect(hero).toContainText(
      "Senior Software Engineer at Salty (formerly Embedded Insurance). Before that, Staff Software Engineer at CDK Global and four years as Edvo's founding engineer.",
    );
    await expect(hero.getByRole('link', { name: 'See my work' })).toHaveAttribute('href', '/work');
    await expect(hero.getByRole('link', { name: 'Résumé (PDF)' })).toHaveAttribute('href', '/rasheed-bustamam-resume.pdf');
    await expect(hero.locator('a[href^="mailto:"]')).toHaveCount(0);
    const body = await page.locator('body').innerText();
    for (const gone of ['maxed out', 'Q3 2026', 'open to roles', 'Fractional founding engineer', 'Start a conversation']) {
      expect(body).not.toContain(gone);
    }
    await expect(page).toHaveTitle('Rasheed Bustamam — Product Engineer for AI-Native Teams');
  });

  // protects=no link on the whole home page, nav and footer included, points at the AI pages or the cohort post;
  // fails_when=any anchor href on / contains ai-quiz, ai-guides, ai-training or hands-on-ai-cohort;
  // no_claim=does not check the other portfolio pages (scripts/check-links.mjs checks every built page) or absolute links to ai.bustamam.tech
  test('main nav and homepage do not link to the AI pages', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('a[href*="ai-quiz"], a[href*="ai-guides"], a[href*="ai-training"], a[href*="hands-on-ai-cohort"]')).toHaveCount(0);
  });
});

test.describe('hero terminal', () => {
  test('types the session, then hands over without stealing focus or scrolling', async ({ page }) => {
    await page.goto('/');
    const widget = page.locator('#terminal-widget');
    await expect(widget).toHaveAttribute('data-intro', 'pending');
    await expect(widget).toHaveAttribute('data-intro-done', '', { timeout: 15_000 });
    await expect(widget).not.toHaveAttribute('data-intro', /.*/);

    const output = page.locator('#widget-output');
    await expect(output).toContainText('senior software engineer at salty');
    // The employer script ends on `resume`.
    await expect(output).toContainText('résumé  /rasheed-bustamam-resume.pdf');
    await expect(output).not.toContainText('a few clients at a time');
    await expect(page.locator('#widget-input')).toBeVisible();

    const focusedId = await page.evaluate(() => document.activeElement?.id ?? '');
    expect(focusedId).not.toBe('widget-input');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('reduced motion shows the final state with no typing', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const widget = page.locator('#terminal-widget');
    // Final state as soon as scripts run: no pending intro, input ready.
    await expect(widget).toHaveAttribute('data-intro-done', '', { timeout: 1_000 });
    await expect(widget).not.toHaveAttribute('data-intro', /.*/);
    await expect(page.locator('#widget-input')).toBeVisible({ timeout: 1_000 });
    const hidden = await page.locator('[data-script-row]').evaluateAll((rows) =>
      rows.filter((r) => getComputedStyle(r).visibility !== 'visible').length,
    );
    expect(hidden).toBe(0);
    await expect(page.locator('[data-type-cursor]')).toHaveCount(0);
  });

  test('a typed command produces output', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const input = page.locator('#widget-input');
    await expect(input).toBeVisible();
    await input.click();
    await input.fill('ls work');
    await input.press('Enter');
    const output = page.locator('#widget-output');
    await expect(output).toContainText('~ $ ls work');
    await expect(output).toContainText('edvo/');

    await input.fill('resume');
    await input.press('Enter');
    await expect(output).toContainText('~ $ resume');
    await expect(output).toContainText('/rasheed-bustamam-resume.pdf');
  });

  test('clicking mid-intro skips to the end and focuses the prompt', async ({ page }) => {
    await page.goto('/');
    const widget = page.locator('#terminal-widget');
    await expect(widget).toHaveAttribute('data-intro', 'pending');
    await page.locator('#widget-output').click();
    await expect(widget).toHaveAttribute('data-intro-done', '');
    await expect(page.locator('#widget-input')).toBeFocused();
  });

  test('fits a 375px phone without horizontal scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    // Scoped to the top chrome and the hero; tests/home.spec.ts checks the whole page.
    const overflowing = await page.evaluate(() => {
      const roots = [
        document.body.firstElementChild,
        document.querySelector('section[aria-labelledby="hero-heading"]'),
      ].filter(Boolean) as Element[];
      return roots.flatMap((root) =>
        [root, ...root.querySelectorAll('*')]
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
          .map((el) => `${el.tagName}.${String(el.className).slice(0, 60)}`),
      );
    });
    expect(overflowing).toEqual([]);
    const box = await page.locator('#terminal-widget').boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  });
});

test.describe('hero without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('shows headline, subhead, links and the static session', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText(HEADLINE);
    await expect(page.getByRole('link', { name: 'Résumé (PDF)' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'See my work' })).toBeVisible();
    const output = page.locator('#widget-output');
    await expect(output.getByText('~ $ whoami')).toBeVisible();
    await expect(output.getByText('senior software engineer at salty')).toBeVisible();
    for (const cmd of ['~ $ whoami', '~ $ work', '~ $ stack', '~ $ resume']) {
      await expect(output.getByText(cmd, { exact: true })).toBeVisible();
    }
    await expect(output.getByRole('link', { name: /\/work\/edvo\// })).toHaveAttribute('href', '/work/edvo/');
  });
});
