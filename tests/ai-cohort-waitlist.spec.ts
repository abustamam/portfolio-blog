import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { TRAINING_OPEN } from './training-flag';

const PATH = '/ai-cohort/waitlist';
const ENDPOINT = '**/api/ai-quiz/waitlist';
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

test.describe('cohort waitlist', () => {
  test('the built page is noindex', () => {
    const html = readFileSync(`${DIST}ai-cohort/waitlist/index.html`, 'utf8');
    expect(html).toContain('<meta name="robots" content="noindex">');
  });

  // protects: the sold-out wording while sign-ups are open, and the link to the other tracks.
  // fails_when: the open-state heading, the seat claim or the other-tracks link is changed or dropped.
  // no_claim: says nothing about the closed state; that is the next test.
  if (TRAINING_OPEN) {
    test('open: says the track is full and links the other tracks', async ({ page }) => {
      await page.goto(PATH);
      await expect(page.locator('h1')).toHaveText('This track is full');
      await expect(page.locator('#waitlist-intro')).toContainText('All 8 seats in this track are taken');
      await expect(page.locator('#waitlist-intro a')).toHaveAttribute('href', '/ai-training/#tracks');
      await expect(page.locator('#waitlist-thanks')).toContainText('as soon as a seat opens');
    });
  } else {
    // protects: a closed training makes no seat claim and offers no other track.
    // fails_when: the page says "is full" or "seats", links the other tracks, or loses the reopen heading
    //   (the intro and the thank-you are both read, hidden or not, via textContent).
    // no_claim: says nothing about the open-state wording.
    test('closed: hear-when-it-reopens heading, no seat claim, no other-tracks link', async ({ page }) => {
      await page.goto(PATH);
      await expect(page.locator('h1')).toHaveText('Hear when the training reopens');
      const copy = (await page.locator('#waitlist-intro, #waitlist-thanks').allTextContents()).join(' ');
      expect(copy.length).toBeGreaterThan(100); // the guard reads something
      expect(copy).not.toMatch(/is full|seats?\b/i);
      expect(copy).toContain('when the training reopens');
      await expect(page.locator('#waitlist-intro a')).toHaveCount(0);
      await expect(page.locator('#waitlist-intro')).not.toContainText('other tracks');
    });
  }

  // protects: the thank-you has no kicker repeating its heading, and the WhatsApp sentence is in first person.
  // fails_when: an .ai-kicker returns inside #waitlist-thanks, or the built HTML says "message Rasheed" instead of "message me".
  // no_claim: only the "message ..." phrasing is checked, not every use of the name (the <title> legitimately contains it);
  //   does not check the wording of the heading itself.
  test('thank-you has no kicker above its heading; the WhatsApp line says "message me", not "message Rasheed"', async ({ page }) => {
    await page.goto(PATH);
    await expect(page.locator('#waitlist-thanks h2')).toHaveCount(1); // the section exists
    await expect(page.locator('#waitlist-thanks .ai-kicker')).toHaveCount(0);
    const html = readFileSync(`${DIST}ai-cohort/waitlist/index.html`, 'utf8');
    expect(html).toContain('message me on WhatsApp'); // the sentences the check is about exist
    expect(html).not.toMatch(/message Rasheed/);
  });

  // protects: the waitlist page does not print a contact address or phone number.
  // fails_when: an email-shaped or phone-shaped string appears in the page's visible text.
  // no_claim: attributes (a mailto href, a wa.me link) are not read; only rendered text.
  test('shows no email address or phone number', async ({ page }) => {
    await page.goto(PATH);
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.\w+/);
    expect(text).not.toMatch(/\+?\d[\d\s().-]{7,}\d/);
  });

  test('blocks submit until name and contact are filled', async ({ page }) => {
    let posts = 0;
    await page.route(ENDPOINT, (route) => {
      posts += 1;
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await page.goto(PATH);
    await page.locator('#waitlist-submit').click();
    await expect(page.locator('#waitlist-error')).toHaveText('Please add your name and how to reach you.');
    await page.locator('input[name="name"]').fill('Test Person');
    await page.locator('#waitlist-submit').click();
    await expect(page.locator('#waitlist-error')).toHaveText('Please add how to reach you.');
    expect(posts).toBe(0);
  });

  test('a complete form is POSTed and replaced by the thank-you', async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await page.route(ENDPOINT, async (route) => {
      body = JSON.parse(route.request().postData() ?? '{}');
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await page.goto(PATH);
    await expect(page.locator('#cohort-waitlist')).toHaveAttribute('data-endpoint', '/api/ai-quiz/waitlist');
    await page.locator('input[name="name"]').fill('Test Person');
    await page.locator('input[name="contact"]').fill('+1 916 555 0100');
    await page.locator('textarea[name="note"]').fill('Weeknights');
    await page.locator('#waitlist-submit').click();

    await expect(page.locator('#waitlist-thanks')).toBeVisible();
    await expect(page.locator('#cohort-waitlist')).toBeHidden();
    expect(body).toEqual({ name: 'Test Person', contact: '+1 916 555 0100', note: 'Weeknights', website: '' });
  });

  test('a failed send keeps the form and offers to try again', async ({ page }) => {
    await page.route(ENDPOINT, (route) => route.fulfill({ status: 500, body: 'nope' }));
    await page.goto(PATH);
    await page.locator('input[name="name"]').fill('Test Person');
    await page.locator('input[name="contact"]').fill('test@example.com');
    await page.locator('#waitlist-submit').click();
    await expect(page.locator('#waitlist-status')).toContainText("didn't send");
    await expect(page.locator('#waitlist-submit')).toHaveText('Try again');
    await expect(page.locator('#waitlist-thanks')).toBeHidden();
  });

  test('fits a phone screen without horizontal scroll', async ({ page }) => {
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto(PATH);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${PATH} at ${width}px overflows by ${overflow}px`).toBeLessThanOrEqual(0);
    }
  });
});
