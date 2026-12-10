import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { DATES_CONFIRMED, EVERYDAY_BALANCE_BY, EVERYDAY_DATE_FRAGMENTS, EVERYDAY_WHEN } from './cohort-dates-flag';
import { TRAINING_OPEN } from './training-flag';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const PAGE = '/ai-training/reserved/';
const ENDPOINT = '**/api/ai-quiz/tracks';
const NAMES = { everyday: 'Everyday AI', connect: 'Connect', build: 'Build' } as const;
const GUIDES = {
  everyday: ['/ai-guides/never-paste/', '/ai-guides/prompt/', '/ai-guides/examples/'],
  connect: ['/ai-guides/never-paste/', '/ai-guides/which-tool/', '/ai-guides/when-ai-is-wrong/'],
  build: ['/ai-guides/never-paste/', '/ai-guides/when-ai-is-wrong/', '/ai-guides/which-model/'],
};
const COUNTS = { ok: true, counts: { everyday: 2, connect: 5, build: 8 } };

const mockCounts = (page: Page) =>
  page.route(ENDPOINT, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(COUNTS) }));

const visibleGuides = (page: Page) =>
  page.locator('.reserved-guides:visible a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));

test.describe('post-deposit page', () => {
  test('is noindex, out of the sitemap and out of the nav', async ({ page }) => {
    const html = readFileSync(`${DIST}ai-training/reserved/index.html`, 'utf8');
    expect(html).toMatch(/<meta name="robots" content="noindex/);
    expect(readFileSync(`${DIST}sitemap-0.xml`, 'utf8')).not.toContain('/ai-training/reserved');
    await page.goto('/ai-training/');
    await expect(page.locator('a[href^="/ai-training/reserved"]')).toHaveCount(0);
    expect(await page.locator('nav a[href*="reserved"]').count()).toBe(0);
  });

  test('says what happens next, in order, with no link to the cohort pages', async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator('body')).toContainText('Salaam');
    const steps = page.locator('.reserved-steps > li:visible');
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText('Everyday AI is confirmed');
    await expect(steps.nth(0)).toContainText('launch at 5 deposits');
    await expect(steps.nth(1)).toContainText('WhatsApp');
    await expect(steps.nth(2)).toContainText('refundable');
    await expect(steps.nth(2)).toContainText('$25 comes back in full');
    await expect(steps.nth(2)).toContainText('full refund until the end of session 1');
    await expect(page.locator('a[href^="/ai-cohort"]:not([href="/ai-cohort/waitlist/"])')).toHaveCount(0);
    await expect(page.locator('a[href="/ai-cohort/waitlist/"]')).toHaveCount(0);
  });

  test('no query: generic content naming all three tracks, no count', async ({ page }) => {
    await mockCounts(page);
    await page.goto(PAGE);
    await expect(page.locator('h1 [data-only]:visible')).toHaveText('Your seat is reserved');
    for (const name of Object.values(NAMES)) await expect(page.locator('.ai-lead')).toContainText(name);
    expect(await visibleGuides(page)).toEqual(['/ai-guides/never-paste/', '/ai-guides/prompt/', '/ai-guides/when-ai-is-wrong/']);
    await expect(page.locator('#reserved-count')).toBeHidden();
  });

  for (const [id, name] of Object.entries(NAMES)) {
    test(`?track=${id}: fits the track, its guides and its live count`, async ({ page }) => {
      await mockCounts(page);
      await page.goto(`${PAGE}?track=${id}`);
      await expect(page.locator('h1 [data-only]:visible')).toHaveText(`Your seat in ${name} is reserved`);
      expect(await visibleGuides(page)).toEqual(GUIDES[id as keyof typeof GUIDES]);
      const expected = { everyday: '2 of 8 seats taken', connect: 'Launching · 5 of 8 seats taken', build: 'This track is full. Join the waitlist.' }[id]!;
      await expect(page.locator('#reserved-count')).toHaveText(expected);
    });
  }

  // protects: the Everyday AI steps follow COHORT.datesConfirmed; confirmed, they name the run and the balance date.
  // fails_when: the confirmed branch loses its dates, or the 5-person launch rule leaks into Everyday AI.
  // no_claim: the other flag state is not asserted here (the test is registered for this build's state only); the page-wide
  //   guard for unconfirmed dates is the "unconfirmed dates" test below, and the generic view has its own test.
  test(`?track=everyday: confirmed wording, no 5-person launch rule${DATES_CONFIRMED ? ', dates and balance date shown' : ', no dates while unconfirmed'}`, async ({ page }) => {
    await mockCounts(page);
    await page.goto(`${PAGE}?track=everyday`);
    const steps = page.locator('.reserved-steps > li:visible');
    await expect(steps).toHaveCount(3);
    const text = (await steps.allInnerTexts()).join(' ');
    expect(text).toContain('Everyday AI is confirmed');
    if (DATES_CONFIRMED) {
      expect(text).toContain(EVERYDAY_WHEN);
      expect(text).toContain(`by ${EVERYDAY_BALANCE_BY}`);
    } else {
      expect(text).toContain('settling the dates and will message you');
    }
    expect(text).not.toContain('launches at');
    expect(text).not.toContain('5 deposits');
    await expect(page.locator('main')).not.toContainText(/needs? 5 people/);
  });

  test('?track=connect: still launches at 5 deposits, with the January 31 deadline', async ({ page }) => {
    await mockCounts(page);
    await page.goto(`${PAGE}?track=connect`);
    const first = page.locator('.reserved-steps > li:visible').first();
    await expect(first).toContainText('Connect launches at 5 deposits');
    await expect(first).toContainText('Sunday, January 31, 2027');
  });

  if (TRAINING_OPEN) {
    // protects: the open-state share section, and that its text claims no 5-person minimum.
    // fails_when: the WhatsApp link is dropped while open, or its text says a track needs 5.
    // no_claim: nothing about the closed state.
    test('open: the share text does not claim a track needs 5 people', async ({ page }) => {
      await page.goto(PAGE);
      const href = (await page.locator('a[href^="https://wa.me/?text="]').getAttribute('href'))!;
      expect(decodeURIComponent(href)).not.toMatch(/needs? 5|5 people/);
    });
  } else {
    // protects: a closed training does not ask the reader to recruit for it.
    // fails_when: the share heading, the WhatsApp share link or the /ai-training/ link renders in main.
    // no_claim: nothing about the open state.
    test('closed: no share section and no link to /ai-training/', async ({ page }) => {
      await page.goto(PAGE);
      await expect(page.locator('#reach')).toBeVisible(); // the page rendered
      await expect(page.locator('#share')).toHaveCount(0);
      await expect(page.locator('a[href^="https://wa.me/?text="]')).toHaveCount(0);
      await expect(page.locator('main a[href="/ai-training/"]')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText("Know someone who'd like it");
    });
  }

  if (!DATES_CONFIRMED) {
    // protects: while the dates are unconfirmed, no variant of the page (hidden track variants included) names a session date.
    // fails_when: EVERYDAY_RUN.when or .balanceBy (read from src/consts/aiCohort.ts, not copied here), or the day-and-month
    //   fragment of either, renders anywhere in main, hidden or not.
    // no_claim: Connect and Build launch deadlines and months are not session dates and stay; a date written in some other
    //   form than EVERYDAY_RUN's own strings is not caught.
    test('unconfirmed dates: no session date anywhere in the page, and a message is promised', async ({ page }) => {
      await page.goto(PAGE);
      const text = (await page.locator('main').textContent()) ?? '';
      expect(text.length).toBeGreaterThan(1000); // the guard reads the whole page
      expect(text).not.toContain(EVERYDAY_WHEN);
      expect(text).not.toContain(EVERYDAY_BALANCE_BY);
      for (const fragment of EVERYDAY_DATE_FRAGMENTS) {
        expect(text, `the page leaks "${fragment}"`).not.toMatch(new RegExp(`${fragment}\\b`));
      }
      expect(text).toContain('will message you');
    });

    // protects: the generic view (no ?track=) says the dates are being settled and names no session date.
    // fails_when: the visible steps lose the "settling its dates and will message you" wording, or show EVERYDAY_RUN's dates.
    // no_claim: hidden track variants are covered by the page-wide test above.
    test('generic view, unconfirmed: dates are being settled, no session date', async ({ page }) => {
      await page.goto(PAGE);
      const text = (await page.locator('.reserved-steps > li:visible').allInnerTexts()).join(' ');
      expect(text.length).toBeGreaterThan(100);
      expect(text).toContain('settling its dates and will message you');
      expect(text).not.toContain(EVERYDAY_WHEN);
      expect(text).not.toContain(EVERYDAY_BALANCE_BY);
      for (const fragment of EVERYDAY_DATE_FRAGMENTS) {
        expect(text, `the generic view leaks "${fragment}"`).not.toMatch(new RegExp(`${fragment}\\b`));
      }
    });
  } else {
    // protects: once COHORT.datesConfirmed is true, the generic view names the Everyday AI run and its balance date.
    // fails_when: the visible steps lose EVERYDAY_RUN.when or .balanceBy, or keep the "settling" wording.
    // no_claim: registered only when the build is confirmed, so CI's unconfirmed build does not run it.
    test('generic view, confirmed: the run and the balance date are shown', async ({ page }) => {
      await page.goto(PAGE);
      const text = (await page.locator('.reserved-steps > li:visible').allInnerTexts()).join(' ');
      expect(text).toContain(EVERYDAY_WHEN);
      expect(text).toContain(EVERYDAY_BALANCE_BY);
      expect(text).not.toContain('settling its dates');
    });
  }

  // protects: no kicker repeats the heading under it.
  // fails_when: an .ai-kicker or the "deposit received" line returns in the page.
  // no_claim: the heading text is checked elsewhere.
  test('no kicker above the heading', async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator('main h1')).toHaveCount(1);
    await expect(page.locator('main .ai-kicker')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('deposit received');
  });

  test('a full track links the waitlist from the count line', async ({ page }) => {
    await mockCounts(page);
    await page.goto(`${PAGE}?track=build`);
    const link = page.locator('#reserved-count a');
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', '/ai-cohort/waitlist/');
    await expect(link).toHaveText('Join the waitlist.');
    await expect(page.locator('a[href^="/ai-cohort"]:not([href="/ai-cohort/waitlist/"])')).toHaveCount(0);
  });

  test('every "message me" on the page opens WhatsApp through the redirect', async ({ page }) => {
    await page.goto(PAGE);
    const text = await page.locator('main').innerText();
    const mentions = (text.match(/message me/gi) ?? []).length;
    const links = await page.locator('main a[href="/api/ai-quiz/whatsapp"][target="_blank"]:visible').evaluateAll(
      (as) => as.filter((a) => /message me/i.test(a.textContent ?? '')).length,
    );
    expect(mentions).toBeGreaterThanOrEqual(1);
    expect(links).toBe(mentions);
  });

  test('unknown track falls back to generic', async ({ page }) => {
    await mockCounts(page);
    for (const q of ['?track=nope', '?track=generic', '?track=']) {
      await page.goto(PAGE + q);
      await expect(page.locator('h1 [data-only]:visible')).toHaveText('Your seat is reserved');
      await expect(page.locator('#reserved-count')).toBeHidden();
    }
  });

  test('hides the count when the endpoint fails', async ({ page }) => {
    await page.route(ENDPOINT, (r) => r.fulfill({ status: 503, body: '{}' }));
    await page.goto(`${PAGE}?track=everyday`);
    await expect(page.locator('h1 [data-only]:visible')).toHaveText('Your seat in Everyday AI is reserved');
    await expect(page.locator('#reserved-count')).toBeHidden();
    await page.route(ENDPOINT, (r) => r.abort());
    await page.goto(`${PAGE}?track=build`);
    await expect(page.locator('h1 [data-only]:visible')).toHaveText('Your seat in Build is reserved');
    await expect(page.locator('#reserved-count')).toBeHidden();
  });

  test('works with JavaScript off, even with a track in the URL', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`${PAGE}?track=connect`);
    await expect(page.locator('h1 [data-only]:visible')).toHaveText('Your seat is reserved');
    await expect(page.locator('.reserved-steps > li:visible')).toHaveCount(3);
    expect(await visibleGuides(page)).toHaveLength(3);
    await expect(page.locator('#reserved-count')).toBeHidden();
    await expect(page.locator('a[href="mailto:admin@bustamam.tech"]').first()).toBeVisible();
    await context.close();
  });

  // protects: the contact mailto is on the page, and the share link is there while sign-ups are open.
  // fails_when: the mailto is missing, or (open) the share section or its /ai-training link is.
  // no_claim: the closed state is guarded by "closed: no share section".
  test('has the contact mailto (and a share link while open)', async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator('a[href="mailto:admin@bustamam.tech"]').first()).toBeVisible();
    if (TRAINING_OPEN) {
      await expect(page.locator('#share')).toBeVisible();
      await expect(page.locator('a[href^="https://wa.me/?text="]')).toHaveAttribute('href', /ai-training/);
    }
  });

  test('every guide link points at a built page', async () => {
    for (const href of new Set(Object.values(GUIDES).flat())) {
      expect(() => readFileSync(`${DIST}${href.slice(1)}index.html`), href).not.toThrow();
    }
  });

  test('fits a phone screen without horizontal scroll', async ({ page }) => {
    await mockCounts(page);
    for (const width of [375, 320]) {
      for (const q of ['', '?track=connect']) {
        await page.setViewportSize({ width, height: 812 });
        await page.goto(PAGE + q);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${PAGE}${q} at ${width}px overflows by ${overflow}px`).toBeLessThanOrEqual(0);
      }
    }
  });
});
