import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { topSkills } from '../src/lib/skill-counts';

// The skills of every published work entry, read from the frontmatter (inline `skills: [a, b]` arrays).
function workSkills(): { skills: string[] }[] {
  const dir = new URL('../src/content/work/', import.meta.url);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => readFileSync(new URL(f, dir), 'utf8'))
    .filter((src) => !/^draft:\s*true\s*$/m.test(src))
    .map((src) => ({ skills: (src.match(/^skills:\s*\[(.*)\]\s*$/m)?.[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean) }));
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HEADLINE = /I build products and measure whether they worked\./;
const SUBHEAD =
  'At Edvo I wrote a canvas rendering engine in Rust and WebAssembly. At CDK Global I led the team that took automated insurance quotes from 60% to 90% success. At Salty I built the CRM that 25 specialists work from.';

// protects=the home page leads with the employer-facing hero and the right title;
// fails_when=the headline, the positioning line, the two links or the title change, or the old consulting copy comes back;
// no_claim=does not check the sections below the hero (tests/home.spec.ts)
test.describe('homepage hero copy', () => {
  test('states the role, links the work and the résumé, and drops the consulting copy', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText(HEADLINE);
    const hero = page.locator('section[aria-labelledby="hero-heading"]');
    await expect(hero).toContainText(
      SUBHEAD,
    );
    await expect(hero.getByRole('link', { name: 'See my work' })).toHaveAttribute('href', '/work');
    await expect(hero.getByRole('link', { name: 'Résumé (PDF)' })).toHaveAttribute('href', '/rasheed-bustamam-resume.pdf');
    await expect(hero.locator('a[href^="mailto:"]')).toHaveCount(0);
    const body = await page.locator('body').innerText();
    for (const gone of ['maxed out', 'Q3 2026', 'open to roles', 'Fractional founding engineer', 'Start a conversation']) {
      expect(body).not.toContain(gone);
    }
    await expect(page).toHaveTitle('Rasheed Bustamam — Senior Software Engineer');
  });

  // protects=the hero subhead paragraph is exactly the copy from issue #298, and the home page never says AI-native;
  // fails_when=the subhead text differs by a word, or "AI-native" appears in the page text or in the meta description or og:title;
  // no_claim=does not check the other portfolio pages (tests/home.spec.ts and tests/site-metadata.spec.ts)
  test('the subhead is exact and the page carries no AI-native wording', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('section[aria-labelledby="hero-heading"] p').first()).toHaveText(SUBHEAD);
    expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('ai-native');
    const metas = await page.locator('meta[name="description"], meta[property="og:title"]').evaluateAll((els) => els.map((e) => e.getAttribute('content') ?? ''));
    expect(metas.length).toBeGreaterThanOrEqual(2);
    for (const m of metas) expect(m.toLowerCase()).not.toContain('ai-native');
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
  // fails_when=a later command is typed character by character, the session replays results (the Results band already shows it) or shows other than 12 stack rows, the intro runs long, or the page scrolls or the prompt is focused;
  // no_claim=does not check the 45 ms cadence or the intro's intermediate frames
  test('types the first command, shows the rest together, then hands over without stealing focus or scrolling', async ({ page }) => {
    await page.goto('/');
    const widget = page.locator('#terminal-widget');
    await expect(widget).toHaveAttribute('data-intro', 'pending');
    await expect(widget).toHaveAttribute('data-intro-done', '', { timeout: 2_500 });
    await expect(widget).not.toHaveAttribute('data-intro', /.*/);

    const output = page.locator('#widget-output');
    await expect(output).toContainText('senior software engineer at salty');
    await expect(output).toContainText('~ $ stack');
    await expect(output.locator('.grid')).toHaveCount(12);
    const [topSkill, topCount] = topSkills(workSkills(), 12)[0];
    await expect(output.locator('.grid').first()).toHaveText(new RegExp(`^\\s*${escapeRe(topSkill)}\\s*${topCount}\\s*$`));
    await expect(output).not.toContainText('~ $ results');
    await expect(output).not.toContainText('~$150M');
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

  // protects=after the intro no scripted row's left cell wraps at 1280 or 375 (a label may wrap in its own column), at 1280 no row is taller than 1.6 lines (issue #276's AC1), and the whole session shows without an inner scroll;
  // fails_when=a left cell wraps, a row at 1280 is taller than 1.6 x 16 px (a label wraps beside its value), or #widget-output scrolls;
  // no_claim=does not check row height at 375, where a label may wrap in its own column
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
          lines: rows.map((r) => r.getBoundingClientRect().height / lh),
        };
      });
      expect(m.cellRows).toBe(12);
      expect(m.leftTall).toBe(0);
      expect(m.scroll[0]).toBeLessThanOrEqual(m.scroll[1]);
      if (width === 1280) for (const n of m.lines) expect(n).toBeLessThanOrEqual(1.6);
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
    expect(m.count).toBeGreaterThanOrEqual(3 + 3 + 12);
    expect(m.tall).toBe(0);
    expect(m.sw).toBe(m.iw);
  });

  // protects=each chip runs its command as if typed (echo and output), keeps focus on the chip, and does not scroll the page;
  // fails_when=a chip appends no echo, moves focus to the prompt, scrolls the window, contact is not a mailto link, or results does not render the Edvo case-study link to /work/edvo/;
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
    await expect(out.getByRole('link', { name: /latency on large workspaces/ })).toHaveAttribute('href', '/work/edvo/');
  });

  // protects=the replay's last row is still inside the output box at 375 and 1440, so nothing scrolls after the intro;
  // fails_when=#widget-output.scrollHeight exceeds its clientHeight after the replay, or the replay does not render the 12 stack rows;
  // no_claim=does not check row wrapping (the test above) or the typed-command output a visitor adds later
  for (const [width, height] of [[375, 812], [1440, 900]]) {
    test(`the replay fits the output box without scrolling at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      await expect(page.locator('#terminal-widget')).toHaveAttribute('data-intro-done', '', { timeout: 1_000 });
      const out = page.locator('#widget-output');
      await expect(out).toContainText('~ $ stack');
      await expect(out.locator('.grid')).toHaveCount(12);
      const [sh, ch] = await out.evaluate((el) => [el.scrollHeight, el.clientHeight]);
      expect(sh).toBeLessThanOrEqual(ch);
    });
  }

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

// protects=the three home case-study headings name the company once each, with the project after a slash when it has one;
// fails_when=a heading drops its project name, or Salty reads as the same company twice;
// no_claim=does not check the links or the cards' other text (tests/home.spec.ts)
test('the case-study headings are told apart', async ({ page }) => {
  await page.goto('/');
  const headings = await page.locator('[data-case-study] h3').evaluateAll((els) =>
    els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()),
  );
  expect(headings).toEqual(['Salty (formerly Embedded Insurance)', 'Edvo', 'Salty / CDK Global']);
});

test.describe('hero without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  // protects=with JavaScript off the static session still renders: headline, links, the whoami and stack commands, and 12 skill rows led by the most-used skill;
  // fails_when=the headline or either link is missing, whoami or stack is not shown, there are not exactly 12 rows, or the first row is not the top skill with its count;
  // no_claim=does not check the replay's typing or the later rows' order
  test('shows headline, subhead, links and the static session', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText(HEADLINE);
    await expect(page.getByRole('link', { name: 'Résumé (PDF)' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'See my work' })).toBeVisible();
    const output = page.locator('#widget-output');
    await expect(output.getByText('~ $ whoami')).toBeVisible();
    await expect(output.getByText('senior software engineer at salty')).toBeVisible();
    for (const cmd of ['~ $ whoami', '~ $ stack']) {
      await expect(output.getByText(cmd, { exact: true })).toBeVisible();
    }
    await expect(output.locator('.grid')).toHaveCount(12);
    const [topSkill, topCount] = topSkills(workSkills(), 12)[0];
    await expect(output.locator('.grid').first()).toHaveText(new RegExp(`^\\s*${escapeRe(topSkill)}\\s*${topCount}\\s*$`));
  });
});
