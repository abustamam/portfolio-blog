import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

const PATH = '/automation';
const ENDPOINT = '**/api/ai-quiz/inquiry';
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
// Words that explain how the demo is built; a visitor should never read them (#253).
const BANNED_WORDS = ['real workflow', 'simulation', 'mock', 'vertical', 'not watching', 'send this reply'];

const answers = {
  name: 'Test Person',
  business: 'Test Plumbing',
  email: 'test@example.com',
  message: 'New quote requests land in my inbox and I answer them a day late.',
};

async function fill(page: Page) {
  await page.locator('#automation-inquiry input[name="name"]').fill(answers.name);
  await page.locator('#automation-inquiry input[name="business"]').fill(answers.business);
  await page.locator('#automation-inquiry input[name="email"]').fill(answers.email);
  await page.locator('#automation-inquiry textarea[name="message"]').fill(answers.message);
}

const ok = { status: 200, contentType: 'application/json', body: '{"ok":true}' };

test.describe('automation inquiry form', () => {
  test('the built page stays unlisted and has no third-party host in the form', () => {
    const html = readFileSync(`${DIST}automation/index.html`, 'utf8');
    expect(html).toContain('<meta name="robots" content="noindex">');
    const form = html.match(/<form id="automation-inquiry"[\s\S]*?<\/form>/)![0];
    expect(form).toContain('method="post"');
    expect(form).not.toMatch(/https?:\/\//);
    expect(html).not.toContain('n8n.cloud');
  });

  // protects=the Send bar is in the page flow below the last field, so it never floats over the fields; the quiz keeps its sticky bar;
  // fails_when=the automation form's .quiz-nav computes to sticky, or its Send button sits above the message field's bottom at any scroll;
  // no_claim=says nothing about submitting the form or about the bar's look.
  test('the Send bar is static and sits below the last field', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(PATH);
    const nav = page.locator('.automation-form .quiz-nav');
    expect(await nav.evaluate((e) => getComputedStyle(e).position)).toBe('static');
    for (const y of [0, 400, 100000]) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      const gap = await page.evaluate(() => {
        const send = document.querySelector('.automation-form .quiz-nav button')!.getBoundingClientRect().top + scrollY;
        const area = document.querySelector('textarea[name="message"]')!.getBoundingClientRect().bottom + scrollY;
        return send - area;
      });
      expect(gap).toBeGreaterThan(0);
    }
    await page.goto('/ai-quiz');
    expect(await page.locator('#ai-quiz .quiz-nav').evaluate((e) => getComputedStyle(e).position)).toBe('sticky');
  });

  test('says what happens to what is typed, and promises no reply time', async ({ page }) => {
    await page.goto(PATH);
    const explain = page.locator('#inquiry-explain');
    await expect(explain).toContainText('automated workflow reads your message');
    await expect(explain).toContainText('AI model drafts');
    await expect(explain).toContainText('I read all of it and decide what to send');
    await expect(explain).toContainText('automatic email saying we got your request');
    await expect(explain).toContainText('stored on a server I run and deleted after 90 days');
    await expect(explain).toContainText('at most one a day per address');
    await expect(explain).toContainText('sent to Anthropic');
    await expect(explain).toContainText('email delivery service');
    await expect(explain).toContainText('Apart from the automatic note below, nothing goes back to you that I have not read');
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/within \d+ ?(hours?|minutes?|days?)/i);
    expect(text).not.toMatch(/\$\s?\d/);
  });

  // protects: a visitor learns, in plain words, that the demo sends a real email to their address and that
  //   the result screen shows an example, not the owner's summary; the page never explains how it is built.
  // fails_when: the note loses the real-email sentence or the example sentence, or any visible text brings
  //   back "real workflow", "simulation", "mock", "vertical" or "not watching".
  // no_claim: does not check what the demo posts (tests/ai-demo.spec.ts does) or the headline wording.
  test('the demo note says the demo sends a real email and its result screen is an example, in plain words', async ({ page }) => {
    await page.goto(PATH);
    const note = page.locator('#demo-note');
    await expect(note).toHaveCount(1);
    await expect(note).toContainText('it sends a real confirmation email, so use your own address');
    await expect(note).toContainText('Its result screen shows an example summary and reply');
    const text = (await page.locator('body').innerText()).toLowerCase();
    expect(text.length).toBeGreaterThan(500);
    for (const word of BANNED_WORDS) {
      expect(text, word).not.toContain(word);
    }
  });

  // protects: the inquiry form's intro is the one plain sentence the issue asks for.
  // fails_when: the intro again says the form "runs the real workflow".
  // no_claim: does not read the form's fields, action or script.
  test('the inquiry intro is just what the visitor can ask for', async ({ page }) => {
    await page.goto(PATH);
    const intro = page.locator('#inquiry-heading + p');
    await expect(intro).toHaveCount(1);
    await expect(intro).toHaveText('Tell me what you would like taken off your plate.');
  });

  test('blocks submit until name, email and message are filled', async ({ page }) => {
    let posts = 0;
    await page.route(ENDPOINT, (route) => {
      posts += 1;
      return route.fulfill(ok);
    });
    await page.goto(PATH);
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-error')).toHaveText('Please add your name and your email and what you would like done.');
    await page.locator('#automation-inquiry input[name="name"]').fill(answers.name);
    await page.locator('#automation-inquiry input[name="email"]').fill('not-an-email');
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-error')).toHaveText('Please add what you would like done.');
    await page.locator('#automation-inquiry textarea[name="message"]').fill(answers.message);
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-error')).toHaveText('Please check your email address.');
    expect(posts).toBe(0);
    await expect(page.locator('#inquiry-thanks')).toBeHidden();
  });

  test('a complete form is POSTed with the contract body and shows the success state', async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    let request: { method: string; type: string | undefined } | null = null;
    await page.route(ENDPOINT, async (route) => {
      body = JSON.parse(route.request().postData() ?? '{}');
      request = { method: route.request().method(), type: route.request().headers()['content-type'] };
      await route.fulfill(ok);
    });
    await page.goto(PATH);
    await expect(page.locator('#automation-inquiry')).toHaveAttribute('data-endpoint', '/api/ai-quiz/inquiry');
    await fill(page);
    await page.locator('#inquiry-submit').click();

    await expect(page.locator('#inquiry-thanks')).toBeVisible();
    await expect(page.locator('#automation-inquiry')).toBeHidden();
    expect(request).toEqual({ method: 'POST', type: 'application/json' });
    expect(body).toEqual({ ...answers, website: '' });
  });

  test('business is optional', async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await page.route(ENDPOINT, async (route) => {
      body = JSON.parse(route.request().postData() ?? '{}');
      await route.fulfill(ok);
    });
    await page.goto(PATH);
    await fill(page);
    await page.locator('#automation-inquiry input[name="business"]').fill('');
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-thanks')).toBeVisible();
    expect(body).toMatchObject({ business: '' });
  });

  test('the honeypot is hidden from people, rides along in the body, and does not fake success', async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await page.route(ENDPOINT, async (route) => {
      body = JSON.parse(route.request().postData() ?? '{}');
      await route.fulfill({ status: 400, contentType: 'application/json', body: '{"ok":false}' });
    });
    await page.goto(PATH);
    const trap = page.locator('#automation-inquiry input[name="website"]');
    await expect(trap).toHaveAttribute('aria-hidden', 'true');
    await expect(trap).toHaveAttribute('tabindex', '-1');
    await fill(page);
    await trap.fill('http://spam.example');
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-status')).toContainText("didn't send");
    await expect(page.locator('#inquiry-thanks')).toBeHidden();
    expect(body).toMatchObject({ website: 'http://spam.example' });
  });

  for (const status of [400, 413, 415, 500, 502, 503]) {
    test(`a ${status} shows the failure, keeps what was typed and never shows success`, async ({ page }) => {
      await page.route(ENDPOINT, (route) => route.fulfill({ status, contentType: 'application/json', body: '{"ok":false}' }));
      await page.goto(PATH);
      await fill(page);
      await page.locator('#inquiry-submit').click();
      await expect(page.locator('#inquiry-status')).toContainText("didn't send");
      await expect(page.locator('#inquiry-submit')).toHaveText('Try again');
      await expect(page.locator('#inquiry-thanks')).toBeHidden();
      await expect(page.locator('#automation-inquiry')).toBeVisible();
      await expect(page.locator('#automation-inquiry input[name="email"]')).toHaveValue(answers.email);
      await expect(page.locator('#automation-inquiry textarea[name="message"]')).toHaveValue(answers.message);
    });
  }

  test('a 429 says to try again later and keeps what was typed', async ({ page }) => {
    await page.route(ENDPOINT, (route) => route.fulfill({ status: 429, contentType: 'application/json', body: '{"ok":false}' }));
    await page.goto(PATH);
    await fill(page);
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-status')).toContainText('try again later');
    await expect(page.locator('#inquiry-thanks')).toBeHidden();
    await expect(page.locator('#automation-inquiry textarea[name="message"]')).toHaveValue(answers.message);
  });

  test('a 200 without ok:true is not a success', async ({ page }) => {
    await page.route(ENDPOINT, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await page.goto(PATH);
    await fill(page);
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-status')).toContainText("didn't send");
    await expect(page.locator('#inquiry-thanks')).toBeHidden();
  });

  test('an aborted request shows the failure, keeps what was typed and never shows success', async ({ page }) => {
    await page.route(ENDPOINT, (route) => route.abort('failed'));
    await page.goto(PATH);
    await fill(page);
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-status')).toContainText("didn't send");
    await expect(page.locator('#inquiry-thanks')).toBeHidden();
    await expect(page.locator('#automation-inquiry input[name="name"]')).toHaveValue(answers.name);
  });

  test('a failure can be retried and then succeeds', async ({ page }) => {
    let calls = 0;
    await page.route(ENDPOINT, (route) => {
      calls += 1;
      return calls === 1 ? route.fulfill({ status: 502, body: 'bad gateway' }) : route.fulfill(ok);
    });
    await page.goto(PATH);
    await fill(page);
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-status')).toContainText("didn't send");
    await page.locator('#inquiry-submit').click();
    await expect(page.locator('#inquiry-thanks')).toBeVisible();
    expect(calls).toBe(2);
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

test('the built page says the form needs JavaScript in a noscript message', () => {
  // Playwright's JavaScript-off context still parses <noscript> as text, so the
  // message is checked in the built HTML.
  const html = readFileSync(`${DIST}automation/index.html`, 'utf8');
  expect(html).toMatch(/<noscript>\s*<p[^>]*>This form needs JavaScript\./);
});
