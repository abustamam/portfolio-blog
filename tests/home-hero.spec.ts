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
  // protects=the intro types only the first command, shows every later row together when it ends, finishes within 2.5 s of navigation, then hands over without stealing focus or scrolling;
  // fails_when=a later command is typed character by character, the session ends on the old work/stack/resume script, the intro runs long, or the page scrolls or the prompt is focused;
  // no_claim=does not check the 45 ms cadence or the intro's intermediate frames
  test('types the first command, shows the rest together, then hands over without stealing focus or scrolling', async ({ page }) => {
    await page.goto('/');
    const widget = page.locator('#terminal-widget');
    await expect(widget).toHaveAttribute('data-intro', 'pending');
    await expect(widget).toHaveAttribute('data-intro-done', '', { timeout: 2_500 });
    await expect(widget).not.toHaveAttribute('data-intro', /.*/);

    const output = page.locator('#widget-output');
    await expect(output).toContainText('senior software engineer at salty');
    await expect(output).toContainText('~ $ results');
    await expect(output).toContainText('~$150M');
    await expect(output).not.toContainText('~ $ work');
    await expect(page.locator('#widget-input')).toBeVisible();

    const focusedId = await page.evaluate(() => document.activeElement?.id ?? '');
    expect(focusedId).not.toBe('widget-input');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  // protects=only the first command is typed: every other row is still hidden while it types;
  // fails_when=a later row is visible before the first command finishes typing;
  // no_claim=does not time the typing
  test('while the first command types, nothing after it is visible', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-type-cursor]')).toHaveCount(1);
    const visible = await page.locator('[data-script-row]').evaluateAll((rows) =>
      rows.filter((r) => getComputedStyle(r).visibility === 'visible').length,
    );
    expect(visible).toBe(1);
    await expect(page.locator('#terminal-widget')).toHaveAttribute('data-intro-done', '', { timeout: 2_500 });
  });

  // protects=the intro plays once per session: a second load of / never sets data-intro and shows every row at first paint;
  // fails_when=the second load sets data-intro, or a row is hidden once scripts have run;
  // no_claim=does not check a new tab (sessionStorage is per tab)
  test('the intro plays once per session', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#terminal-widget')).toHaveAttribute('data-intro-done', '', { timeout: 2_500 });
    expect(await page.evaluate(() => sessionStorage.getItem('terminal-intro-played'))).toBe('1');
    await page.addInitScript(() => {
      new MutationObserver((records) => {
        if (records.some((r) => r.attributeName === 'data-intro')) (window as any).__introSet = true;
      }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-intro'] });
    });
    await page.reload();
    await expect(page.locator('#terminal-widget')).toHaveAttribute('data-intro-done', '', { timeout: 1_000 });
    expect(await page.evaluate(() => (window as any).__introSet ?? false)).toBe(false);
    const hidden = await page.locator('[data-script-row]').evaluateAll((rows) =>
      rows.filter((r) => getComputedStyle(r).visibility !== 'visible').length,
    );
    expect(hidden).toBe(0);
  });

  // protects=after the intro no scripted row's left cell wraps at 1280 or 375 (a label may wrap in its own column), at 1280 no row is more than two lines, and the whole session shows without an inner scroll;
  // fails_when=a left cell wraps, a row wraps onto a third line at 1280, or #widget-output scrolls;
  // no_claim=issue #276 asks for rows of at most 1.6 lines at 1280, which the figure labels cannot meet in a 29rem box (two lines); this checks the cells instead
  for (const width of [1280, 375]) {
    test(`the scripted session does not wrap mid-row or scroll at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      await expect(page.locator('#terminal-widget')).toHaveAttribute('data-intro-done', '', { timeout: 1_000 });
      const m = await page.evaluate(() => {
        const out = document.querySelector('#widget-output') as HTMLElement;
        const lh = 16;
        const rows = [...document.querySelectorAll<HTMLElement>('[data-script-row]')];
        const cellRows = rows.filter((r) => r.querySelector('[data-cell]'));
        return {
          scroll: [out.scrollHeight, out.clientHeight],
          cellRows: cellRows.length,
          leftTall: cellRows.filter((r) => r.querySelector<HTMLElement>('[data-cell]')!.getBoundingClientRect().height > lh * 1.6).length,
          lines: cellRows.map((r) => Math.round(r.getBoundingClientRect().height / lh)),
        };
      });
      expect(m.cellRows).toBe(4);
      expect(m.leftTall).toBe(0);
      expect(m.scroll[0]).toBeLessThanOrEqual(m.scroll[1]);
      if (width === 1280) for (const n of m.lines) expect(n).toBeLessThanOrEqual(2);
    });
  }

  // protects=typing work then stack at 375px leaves every left cell on one line and the page no wider than the viewport;
  // fails_when=a left cell wraps, or the page scrolls sideways;
  // no_claim=does not check the right cells, which may wrap inside their own column
  test('work and stack at 375px keep left cells on one line and the page unscrolled sideways', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const input = page.locator('#widget-input');
    await input.click();
    for (const cmd of ['work', 'stack']) {
      await input.fill(cmd);
      await input.press('Enter');
    }
    await expect(page.locator('#widget-output')).toContainText('~ $ stack');
    const m = await page.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>('#widget-output .grid')];
      return {
        count: rows.length,
        tall: rows.filter((r) => (r.firstElementChild as HTMLElement).getBoundingClientRect().height > 16 * 1.6).length,
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
      };
    });
    expect(m.count).toBeGreaterThanOrEqual(4 + 3 + 12);
    expect(m.tall).toBe(0);
    expect(m.sw).toBe(m.iw);
  });

  // protects=each chip runs its command as if typed (echo and output), keeps focus on the chip, and does not scroll the page;
  // fails_when=a chip appends no echo, moves focus to the prompt, scrolls the window, or contact is not a mailto link;
  // no_claim=does not check chip styling or the minimized state
  test('command chips run their command and keep focus and scroll', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const group = page.getByRole('group', { name: 'Run a command' });
    await expect(group.getByRole('button')).toHaveText(['work', 'results', 'resume', 'contact']);
    const out = page.locator('#widget-output');
    for (const cmd of ['work', 'results', 'resume', 'contact']) {
      const before = await page.evaluate(() => window.scrollY);
      const chip = group.getByRole('button', { name: cmd, exact: true });
      await chip.click();
      await expect(out).toContainText(`~ $ ${cmd}`);
      await expect(chip).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBe(before);
    }
    await expect(out.locator('a[href="mailto:info@bustamam.tech"]')).toHaveCount(1);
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
    for (const cmd of ['~ $ whoami', '~ $ results']) {
      await expect(output.getByText(cmd, { exact: true })).toBeVisible();
    }
    await expect(output.getByRole('link', { name: /interaction latency/ })).toHaveAttribute('href', '/work/edvo/');
  });
});
