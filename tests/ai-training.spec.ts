import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { TRAINING_OPEN } from './training-flag';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const PAGE = '/ai-training/';
const LINKS = {
  everyday: 'https://buy.stripe.com/eVq5kE5rI9W8cztc0zdAk03',
  connect: 'https://buy.stripe.com/00w5kE9HYb0c0QL5CbdAk01',
  build: 'https://buy.stripe.com/6oU4gA8DU2tG6b5aWvdAk02',
};
const PRICES = { everyday: '$79', connect: '$99', build: '$149' };

test.describe('AI training page', () => {
  test('is indexed and in the sitemap; participant pages are not', () => {
    const html = readFileSync(`${DIST}ai-training/index.html`, 'utf8');
    expect(html).not.toContain('name="robots"');
    // The AI paths are in dist/ai-sitemap.xml, served from the AI host.
    const sitemap = readFileSync(`${DIST}ai-sitemap.xml`, 'utf8');
    expect(sitemap).toContain('<loc>https://ai.bustamam.tech/ai-training/</loc>');
    expect(sitemap).not.toContain('/ai-cohort/');
  });

  // Sales copy: only while TRAINING.open is true.
  if (TRAINING_OPEN) {
    test('each track has its price, four sessions and its own $25 deposit link', async ({ page }) => {
      await page.goto(PAGE);
      for (const [id, href] of Object.entries(LINKS)) {
        const card = page.locator(`#${id}`);
        await expect(card.locator('a.cohort-cta')).toHaveAttribute('href', href);
        await expect(card.locator('a.cohort-cta')).toContainText('$25');
        await expect(card.locator('.track-kicker')).toContainText(PRICES[id as keyof typeof PRICES]);
        await expect(card.locator('.track-sessions > li')).toHaveCount(4);
      }
      // The hero states the lowest of those prices.
      const lowest = Math.min(...Object.values(PRICES).map((p) => Number(p.slice(1))));
      await expect(page.locator('.training-assure > li').first()).toHaveText(`From $${lowest} a track`);
    });

    test('says what every track includes, how launch works, and links the quiz', async ({ page }) => {
      await page.goto(PAGE);
      await expect(page.locator('.training-included')).toContainText('private WhatsApp group');
      await expect(page.locator('body')).toContainText('Tracks never run at the same time');
      await expect(page.locator('.training-slots > li')).toHaveCount(3);
      await expect(page.locator('.training-slots')).toContainText('After Ramadan');
      await expect(page.locator('a[href="/ai-quiz/"]').first()).toBeVisible();
      const text = await page.locator('body').innerText();
      expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.\w+/);
      expect(text).not.toMatch(/meet\.google\.com/);
    });

    test('Everyday AI is confirmed with its dates and join-by date; Connect and Build keep the 5-reservation rule', async ({ page }) => {
      await page.goto(PAGE);
      const card = page.locator('#everyday');
      await expect(card.locator('.track-confirmed')).toContainText('Confirmed');
      await expect(card.locator('.track-confirmed')).toContainText('Mondays, January 11 – February 1, 2027');
      await expect(card.locator('.track-confirmed')).toContainText('Monday, December 21');
      await expect(card.locator('.track-small')).toContainText('Monday, January 4, 2027');
      await expect(card.locator('.track-small')).toContainText('Full refund until the end of session 1');
      await expect(card).not.toContainText(/5 people|reserved to launch/);
      await expect(page.locator('.track-confirmed')).toHaveCount(1);
      await expect(page.locator('section[aria-labelledby="how"]')).not.toContainText('A track launches once 5 people');
      await expect(page.locator('.training-slots > li').first()).toContainText('Everyday AI, confirmed');
      await expect(page.locator('.training-slots')).toContainText('Connect or Build');
      await expect(page.locator('section[aria-labelledby="how"]')).toContainText('5 people');
      await expect(page.locator('section[aria-labelledby="how"]')).toContainText('Sunday, January 31');
      await expect(page.locator('body')).not.toContainText('for a track that launches by Monday, December 21');
    });

    test('counts: Everyday AI reads as seats taken of 8, Connect as reserved to launch of 5', async ({ page }) => {
      await page.route('**/api/ai-quiz/tracks', (r) =>
        r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, counts: { everyday: 2, connect: 2, build: 0 } }) }),
      );
      await page.goto(PAGE);
      const everyday = page.locator('.track-count[data-track="everyday"]');
      await expect(everyday).toHaveText('2 of 8 seats taken');
      await expect(everyday).toHaveCSS('--fill', '25%');
      await expect(page.locator('.track-count[data-track="connect"]')).toHaveText('2 of 5 reserved to launch');
      await expect(page.locator('.track-count[data-track="connect"]')).toHaveCSS('--fill', '40%');
    });

    test('shows live counts from the endpoint', async ({ page }) => {
      await page.route('**/api/ai-quiz/tracks', (r) =>
        r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, counts: { everyday: 1, connect: 5, build: 8 } }) }),
      );
      await page.goto(PAGE);
      await expect(page.locator('.track-count[data-track="everyday"]')).toHaveText('1 of 8 seats taken');
      await expect(page.locator('.track-count[data-track="connect"]')).toHaveText('Launching · 5 of 8 seats taken');
      await expect(page.locator('.track-count[data-track="build"]')).toHaveText('Full. Join the waitlist.');
    });

    test('keeps the counts hidden when the endpoint fails', async ({ page }) => {
      await page.route('**/api/ai-quiz/tracks', (r) => r.fulfill({ status: 503, body: '{}' }));
      await page.goto(PAGE);
      await expect(page.locator('.track-count:visible')).toHaveCount(0);
    });

  }

  // Closed state (sign-ups closed 2026-11-30): nothing on the page sells the training.
  if (!TRAINING_OPEN) {
    test('does not link to Stripe, and has no Reserve button', async ({ page }) => {
      await page.goto(PAGE);
      await expect(page.locator('a[href*="buy.stripe.com"]')).toHaveCount(0);
      await expect(page.locator('a.cohort-cta[data-track]')).toHaveCount(0);
      await expect(page.getByRole('link', { name: /reserve/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /reserve/i })).toHaveCount(0);
      const html = readFileSync(`${DIST}ai-training/index.html`, 'utf8');
      expect(html).not.toContain('buy.stripe.com');
    });

    test('says sign-ups are closed and points to the free guides and the quiz', async ({ page }) => {
      await page.goto(PAGE);
      // protects=the closed /ai-training/ hero has no kicker repeating its h1, and says the reopen notice once outside the form heading (in the form's promise line);
      // fails_when=a kicker returns above the h1, the lead repeats "reopens", or the form's promise line stops carrying the notice;
      // no_claim=the open-state kicker (not built while closed) and the form's markup, which ai-guides-notify.spec.ts covers.
      await expect(page.locator('.training-hero .ai-kicker')).toHaveCount(0);
      await expect(page.locator('h1')).toHaveText('The training is closed for now');
      await expect(page.locator('.training-hero .ai-lead')).not.toContainText(/reopen/i);
      const main = await page.locator('main').innerText();
      const reopens = (main.match(/reopens?/gi) ?? []).length;
      // heading "...reopens?" + the promise line "...when it reopens"; the "Hear when the training reopens" aria-label is not text.
      expect(reopens, 'reopen notice outside the heading: heading + one sentence').toBe(2);
      await expect(page.locator('[data-notify-promise]')).toContainText('one message when it reopens');
      await expect(page.locator('.training-hero a.cohort-cta')).toHaveAttribute('href', '/ai-guides/');
      await expect(page.locator('.training-hero a[href="/ai-quiz/"]')).toBeVisible();
    });

    test('has no prices, dates, deposit, launch rule or counters', async ({ page }) => {
      await page.goto(PAGE);
      const text = await page.locator('main').innerText();
      // Tool costs in "You'll need" ($5 to $20 a month) are not class prices, so match the class prices only.
      for (const bad of [/\$(79|99|149|25)\b/, /December 21/, /January 31/, /Ramadan/, /deposit/i, /Confirmed/, /launches? (at|once)/i, /seats? taken/]) {
        expect(text, `closed page matches ${bad}`).not.toMatch(bad);
      }
      for (const sel of ['.training-included', '.track-price', '.track-confirmed', '.track-count', '.track-foot', '.training-steps', '.training-slots', '.training-guarantee', '.training-faq']) {
        await expect(page.locator(sel), sel).toHaveCount(0);
      }
      const html = readFileSync(`${DIST}ai-training/index.html`, 'utf8');
      expect(html).not.toMatch(/Reserve with a refundable/);
      // The live-counter box carries no endpoint, so its script has nothing to fetch (the notify form's
      // own data-endpoint is the waitlist, not the counts).
      expect(html).not.toContain('/api/ai-quiz/tracks');
    });

    test('is a short notice: no curriculum, sales copy or teacher pitch', async ({ page }) => {
      await page.goto(PAGE);
      // A full course outline with no way to join reads as a broken sales page, so none of it renders.
      for (const sel of ['#tracks', '.training-track', '#everyday', '#connect', '#build', '#who-teaches', '[data-wx]', '.training-close', '.training-assure']) {
        await expect(page.locator(sel), sel).toHaveCount(0);
      }
      await expect(page.locator('main')).not.toContainText('Get AI doing real work');
      await expect(page).toHaveTitle(/closed for now/);
    });

    test('offers the notify form, tagged training, promising one message when it reopens', async ({ page }) => {
      await page.goto(PAGE);
      const form = page.locator('form[data-notify-form]');
      await expect(form).toHaveCount(1);
      await expect(form).toHaveAttribute('data-source', 'training');
      await expect(form.locator('.notify__title')).toHaveText('Want to hear when the training reopens?');
      await expect(form.locator('[data-notify-promise]')).toContainText('one message when it reopens');
      await expect(form.locator('[data-notify-open]')).toHaveCount(0);
    });

    test('never asks for the live counts', async ({ page }) => {
      const asked: string[] = [];
      await page.route('**/api/ai-quiz/tracks', (r) => {
        asked.push(r.request().url());
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, counts: { everyday: 1, connect: 5, build: 8 } }) });
      });
      await page.goto(PAGE);
      await page.waitForLoadState('networkidle');
      expect(asked).toEqual([]);
      await expect(page.locator('.track-count')).toHaveCount(0);
    });
  }

  test('fits a phone screen without horizontal scroll', async ({ page }) => {
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto(PAGE);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${PAGE} at ${width}px overflows by ${overflow}px`).toBeLessThanOrEqual(0);
    }
  });

  test('nginx sends the old sign-up URLs here', () => {
    const conf = readFileSync(fileURLToPath(new URL('../nginx.conf', import.meta.url)), 'utf8');
    expect(conf).toMatch(/\^\/ai-cohort-1\/\?\$ \{\s*return 301 \/ai-training\/#everyday;/);
    expect(conf).toMatch(/\^\/ai-cohort-2\/\?\$ \{\s*return 301 \/ai-training\/#connect;/);
  });

  if (TRAINING_OPEN) {
    test('every "message me" opens WhatsApp through the redirect, in a new tab', async ({ page }) => {
      const src = readFileSync(fileURLToPath(new URL('../src/pages/ai-training.astro', import.meta.url)), 'utf8');
      const inSource = src.match(/message me/gi) ?? [];
      expect(inSource.length).toBe(3);
      await page.goto(PAGE);
      const text = await page.locator('main').textContent() ?? '';
      const total = (text.match(/message me/gi) ?? []).length;
      expect(total).toBe(3);
      const links = page.locator('main a[href="/api/ai-quiz/whatsapp"][target="_blank"]', { hasText: /message me/i });
      await expect(links).toHaveCount(3);
    });

    test('a full track links to the waitlist and its Reserve button goes there', async ({ page }) => {
      await page.route('**/api/ai-quiz/tracks', (r) =>
        r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, counts: { everyday: 1, connect: 5, build: 8 } }) }),
      );
      await page.goto(PAGE);
      const count = page.locator('.track-count[data-track="build"]');
      await expect(count).toHaveText('Full. Join the waitlist.');
      const link = count.locator('a');
      await expect(link).toHaveAttribute('href', '/ai-cohort/waitlist/');
      await expect(page.locator('#build a.cohort-cta')).toHaveAttribute('href', '/ai-cohort/waitlist/');
      const res = await page.request.get(new URL('/ai-cohort/waitlist/', page.url()).href);
      expect(res.status()).toBe(200);
      // Other tracks keep their deposit links.
      await expect(page.locator('#everyday a.cohort-cta')).toHaveAttribute('href', LINKS.everyday);
      await expect(page.locator('#connect a.cohort-cta')).toHaveAttribute('href', LINKS.connect);
      await expect(page.locator('.track-count[data-track="connect"] a')).toHaveCount(0);
    });
  }
});
