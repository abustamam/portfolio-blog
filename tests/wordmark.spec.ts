import { test, expect, type Page } from '@playwright/test';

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

test.describe('name wordmark motion', () => {
  const MARK = '.wordmark';
  // Resting width of the plain-text wordmark at size=17px, measured at 898c51e
  // (before the per-letter markup), at a 1280px viewport where clamp() gives 17px.
  const BASELINE_WIDTH = 169;

  const settle = (page: Page) =>
    page.waitForFunction(
      (sel) => document.querySelector(sel)!.getAnimations({ subtree: true }).every((a) => a.playState === 'finished'),
      MARK,
    );

  const state = (page: Page) =>
    page.evaluate((sel) => {
      const el = document.querySelector(sel)!;
      const last = [...el.querySelectorAll('.wordmark__last .wordmark__glyph')].map((l) => getComputedStyle(l).fontWeight);
      return { last, dot: getComputedStyle(el.querySelector('.wordmark__dot')!).opacity };
    }, MARK);

  // Samples the wordmark, its link and the first nav link every 50ms once fonts are loaded (a font swap is not the motion under test).
  type Sample = { w: number; ax: number; nx: number; sweeping: boolean; waving: boolean };

  const sampler = (page: Page, ms: number) =>
    page.addInitScript((ms) => {
      const out: Sample[] = [];
      (window as any).__samples = out;
      const t0 = performance.now();
      const id = setInterval(() => {
        const el = document.querySelector('.wordmark');
        const nav = document.querySelector('nav[aria-label="Primary"] a');
        if (el && nav && document.fonts.status === 'loaded') {
          out.push({
            w: el.getBoundingClientRect().width,
            ax: el.closest('a')!.getBoundingClientRect().x,
            nx: nav.getBoundingClientRect().x,
            sweeping: el.classList.contains('is-sweeping'),
            waving: el.classList.contains('is-waving'),
          });
        }
        if (performance.now() - t0 > ms) clearInterval(id);
      }, 50);
    }, ms);

  const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);

  const expectNoShift = (samples: Sample[]) => {
    expect(spread(samples.map((x) => x.w))).toBeLessThan(0.5);
    expect(spread(samples.map((x) => x.ax))).toBeLessThan(0.5);
    expect(spread(samples.map((x) => x.nx))).toBeLessThan(0.5);
  };

  // protects=the name sweeps on the first page of a session and not on the second, ending at weight 700 with the dot shown;
  // fails_when=/work/ first gets no is-sweeping, ends with a letter not at 700 or a hidden dot, or /about/ next carries is-drawing or is-sweeping;
  // no_claim=does not check the sweep's look or timing; real Geist font, real session storage
  test('sweeps on the first page, not on the next', async ({ page }) => {
    await page.goto('/work/');
    await expect(page.locator(MARK)).toHaveClass(/is-sweeping/);
    await settle(page);
    const s = await state(page);
    expect(s.last).toHaveLength(8);
    expect(s.last.every((w) => w === '700')).toBe(true);
    expect(s.dot).toBe('1');
    await page.goto('/about/');
    await expect(page.locator(MARK)).not.toHaveClass(/is-drawing/);
    await expect(page.locator(MARK)).not.toHaveClass(/is-sweeping/);
  });

  // protects=the home terminal takes the page's one animation, then the next page sweeps;
  // fails_when=/ first gets is-sweeping or sets the session flag, or /work/ next does not sweep;
  // no_claim=does not check the terminal's own typing (tests/home-hero.spec.ts)
  test('yields to the home terminal, then the next page sweeps', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1200);
    await expect(page.locator(MARK)).not.toHaveClass(/is-sweeping/);
    await expect(page.locator(MARK)).not.toHaveClass(/is-drawing/);
    expect(await page.evaluate(() => sessionStorage.getItem('name-wordmark-swept'))).toBeNull();
    await page.goto('/work/');
    await expect(page.locator(MARK)).toHaveClass(/is-sweeping/);
  });

  // protects=nothing around the name moves during the sweep;
  // fails_when=the wordmark width varies by 0.5px or more, or the link's x or the nav's x does, across samples taken every 50ms while it sweeps;
  // no_claim=samples are 50ms apart, so a shift shorter than that could be missed; desktop 1280px only
  test('no layout shift through the sweep', async ({ page }) => {
    await sampler(page, 1800);
    await page.goto('/work/');
    await page.waitForTimeout(2000);
    const samples = await page.evaluate(() => (window as any).__samples as Sample[]);
    expect(samples.some((x) => x.sweeping)).toBe(true);
    expect(samples.length).toBeGreaterThan(20);
    expectNoShift(samples);
  });

  // protects=reduced motion gets no sweep and no wave;
  // fails_when=/work/ carries is-drawing, or hovering the link adds is-waving;
  // no_claim=does not check the BT logo
  test('reduced motion: no sweep, no wave', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/work/');
    await expect(page.locator(MARK)).not.toHaveClass(/is-drawing/);
    await page.locator(MARK).hover();
    await page.waitForTimeout(150);
    await expect(page.locator(MARK)).not.toHaveClass(/is-waving/);
  });

  // protects=without JavaScript the name shows finished;
  // fails_when=a Bustamam letter does not compute to 700 or the dot's opacity is not 1;
  // no_claim=Chromium only
  test('no JS: the finished name shows', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await ctx.newPage();
    await page.goto('/work/');
    const s = await state(page);
    expect(s.last.every((w) => w === '700')).toBe(true);
    expect(s.dot).toBe('1');
    await ctx.close();
  });

  // protects=a font that does not load never leaves the name half-drawn, and the next page may still sweep;
  // fails_when=is-sweeping appears, is-drawing remains 700ms after DOMContentLoaded, or name-wordmark-swept is set;
  // no_claim=aborts every .woff/.woff2 request, which stands in for a slow or failed font network
  test('font blocked: finished state, flag unset', async ({ page }) => {
    await page.route(/\.woff2?(\?|$)/, (r) => r.abort());
    await page.goto('/work/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator(MARK)).not.toHaveClass(/is-drawing/, { timeout: 700 });
    await expect(page.locator(MARK)).not.toHaveClass(/is-sweeping/);
    expect(await page.evaluate(() => sessionStorage.getItem('name-wordmark-swept'))).toBeNull();
  });

  // protects=hovering the home link waves the name once, it ends, and nothing moves;
  // fails_when=is-waving never appears, is still there after 1s, or the width, link x or nav x varies by 0.5px or more;
  // no_claim=pointer hover only; the focus-visible path is the keyboard test below
  test('hover wave runs, ends, no shift', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await sampler(page, 4000);
    await page.goto('/work/');
    await settle(page);
    await page.locator(MARK).hover();
    await expect(page.locator(MARK)).toHaveClass(/is-waving/);
    await expect(page.locator(MARK)).not.toHaveClass(/is-waving/, { timeout: 1000 });
    const samples = await page.evaluate(() => (window as any).__samples as Sample[]);
    const during = samples.filter((x) => x.waving);
    expect(during.length).toBeGreaterThan(0);
    expectNoShift(samples);
  });

  // protects=after the sweep the name rests on its base styles, so nothing that ends animations (reduced motion turning on) can undo it;
  // fails_when=is-drawing or is-sweeping is still on the name once the sweep has settled, or Bustamam computes to less than 700 or the dot is hidden after reduced motion turns on;
  // no_claim=Chromium only; reduced motion is switched on after the sweep, not during it
  test('after the sweep the name rests on base styles', async ({ page }) => {
    await page.goto('/work/');
    await expect(page.locator(MARK)).toHaveClass(/is-sweeping/);
    await settle(page);
    await expect(page.locator(MARK)).not.toHaveClass(/is-sweeping/);
    await expect(page.locator(MARK)).not.toHaveClass(/is-drawing/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const s = await state(page);
    expect(s.last.every((w) => w === '700')).toBe(true);
    expect(s.dot).toBe('1');
  });

  // protects=copying the name gives "Rasheed · Bustamam" once, on one line;
  // fails_when=the selected text of the name has a line break or a doubled letter;
  // no_claim=selection text only (what a copy puts on the clipboard); innerText is not asserted
  test('copying the name gives it once, on one line', async ({ page }) => {
    await page.goto('/work/');
    await settle(page);
    const text = await page.locator(MARK).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      return sel.toString();
    });
    expect(text).toBe('Rasheed \u00b7 Bustamam');
  });

  // protects=keyboard focus on the home link waves the name once, and the wave ends;
  // fails_when=is-waving never appears after Tab, or is still there after 1s;
  // no_claim=Chromium's :focus-visible heuristic for keyboard focus; the width is checked by the hover test
  test('keyboard focus waves the name, then it ends', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/work/');
    await settle(page);
    const link = page.locator(`a:has(${MARK})`);
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect(page.locator(MARK)).toHaveClass(/is-waving/);
    await expect(page.locator(MARK)).not.toHaveClass(/is-waving/, { timeout: 1000 });
  });

  // protects=the resting name is as wide as the old plain-text one (per-letter cells cost under 1px);
  // fails_when=the width at 17px differs from the 898c51e baseline by 1px or more;
  // no_claim=one font and viewport (1280px); says nothing about kerning of single pairs
  test('resting width matches the plain-text baseline', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/work/');
    await page.evaluate(() => document.fonts.ready);
    const w = await page.locator(MARK).evaluate((el) => el.getBoundingClientRect().width);
    expect(Math.abs(w - BASELINE_WIDTH)).toBeLessThan(1);
  });
});
