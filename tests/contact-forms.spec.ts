import { test, expect, type Locator, type Page } from '@playwright/test';
import { parseWaitlist } from '../services/ai-quiz-intake/src/waitlist';
import { TRAINING_OPEN } from './training-flag';

// The contact fields on every sign-up form. Run after `bun run build`: the pages come from dist/.
// The other specs fake the endpoint's answer; these ask the real parser, so a page whose
// `source` the service refuses fails here.

const WAITLIST = '**/api/ai-quiz/waitlist';
const INTAKE = '**/api/ai-quiz/intake';
const QUIZ = '**/api/ai-quiz';
const MALFORMED = 'WhatsApp number@5550100';
const HINT =
  "That doesn't look like an email or a phone number. Enter just one, like name@example.com or +1 916 555 0100.";
const ON_MY_END = "That didn't send, and the problem is on my end. Email me at info@bustamam.tech instead.";
const TOO_MANY = "That didn't send: too many tries. Please try again in an hour.";
const GUIDE = 'prompt';

const ok = { status: 200, contentType: 'application/json', body: '{"ok":true}' };

/** Answers the waitlist the way the service would, and records what was posted. */
async function realWaitlist(page: Page) {
  const posts: Record<string, unknown>[] = [];
  await page.route(WAITLIST, (route) => {
    const body = route.request().postDataJSON();
    posts.push(body);
    const parsed = parseWaitlist(body);
    return route.fulfill(
      parsed.kind === 'invalid'
        ? { status: 400, contentType: 'application/json', body: JSON.stringify({ ok: false, error: parsed.error }) }
        : ok,
    );
  });
  return posts;
}

/** Counts every post to a form endpoint. */
async function countPosts(page: Page) {
  const posts: string[] = [];
  for (const pattern of [QUIZ, WAITLIST, INTAKE]) {
    await page.route(pattern, (route) => {
      posts.push(route.request().url());
      return route.fulfill(ok);
    });
  }
  return posts;
}

const notify = (page: Page) => page.locator('[data-notify-form]');

async function toContactStep(page: Page) {
  await page.goto('/ai-quiz/');
  // Answer whatever each step asks: the first choice, or a line of text.
  while (await page.locator('#quiz-next').isVisible()) {
    const step = page.locator('.quiz-step:not([hidden])');
    if (await step.locator('textarea').count()) await step.locator('textarea').first().fill('Weekly reminder messages');
    else await step.locator('input').first().check();
    await page.locator('#quiz-next').click();
  }
  await expect(page.locator('#quiz-contact')).toBeVisible();
}

async function toResult(page: Page) {
  await toContactStep(page);
  await page.getByRole('button', { name: 'No thanks, show my result' }).click();
  await expect(page.locator('#result-notify')).toBeVisible();
}

async function fillIntake(page: Page) {
  await page.goto('/ai-cohort/intake');
  await page.locator('input[name="name"]').fill('Test Person');
  await page.locator('textarea[name="weeklyTask"]').fill('Turning the sign-up sheet into a schedule');
  await page.locator('input[name="timeTaken"][value="1-2h"]').check();
  await page.locator('input[name="track"][value="everyday"]').check();
  await page.locator('input[name="recordingConsent"]').check();
}

/** The five contact fields: how to reach each, its submit button, and where its message shows. */
const FIELDS: { name: string; open: (page: Page) => Promise<{ input: Locator; submit: Locator; message: Locator }> }[] = [
  {
    name: 'the notify form',
    open: async (page) => {
      await page.goto('/ai-guides/');
      return {
        input: notify(page).locator('input[name="contact"]'),
        submit: notify(page).getByRole('button', { name: 'Tell me' }),
        message: notify(page).locator('[data-notify-status]'),
      };
    },
  },
  {
    name: 'the last quiz step',
    open: async (page) => {
      await toContactStep(page);
      return { input: page.locator('#quiz-contact'), submit: page.locator('#quiz-submit'), message: page.locator('#quiz-error') };
    },
  },
  {
    name: 'the quiz result',
    open: async (page) => {
      await toResult(page);
      return {
        input: page.locator('#result-notify-contact'),
        submit: page.locator('#result-notify button[type="submit"]'),
        message: page.locator('#result-notify-status'),
      };
    },
  },
  {
    name: 'the cohort waitlist',
    open: async (page) => {
      await page.goto('/ai-cohort/waitlist');
      await page.locator('input[name="name"]').fill('Test Person');
      return {
        input: page.locator('input[name="contact"]'),
        submit: page.locator('#waitlist-submit'),
        message: page.locator('#waitlist-contact-error'),
      };
    },
  },
  {
    name: 'the cohort intake',
    open: async (page) => {
      await fillIntake(page);
      return {
        input: page.locator('input[name="contact"]'),
        submit: page.locator('#intake-submit'),
        message: page.locator('#intake-contact-error'),
      };
    },
  },
];

test.describe('a malformed contact', () => {
  for (const { name, open } of FIELDS) {
    test(`${name}: says what is wrong, keeps the text and posts nothing until it is fixed`, async ({ page }) => {
      const posts = await countPosts(page);
      const { input, submit, message } = await open(page);
      // The quiz result posts the answers on arrival; only count what the field does.
      await page.waitForLoadState('networkidle');
      const before = posts.length;
      await input.fill(MALFORMED);
      await submit.click();
      await expect(message).toHaveText(HINT);
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(MALFORMED);
      expect(posts.length).toBe(before);

      await input.fill('name@example.com');
      await expect(input).not.toHaveAttribute('aria-invalid');
      await submit.click();
      await expect.poll(() => posts.length).toBeGreaterThan(before);
    });
  }

  test('the quiz still shows the result on "No thanks", and sends no contact', async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await page.route(QUIZ, (route) => {
      body = route.request().postDataJSON();
      return route.fulfill(ok);
    });
    await toContactStep(page);
    await page.locator('#quiz-contact').fill(MALFORMED);
    await page.locator('#quiz-submit').click();
    await page.getByRole('button', { name: 'No thanks, show my result' }).click();
    await expect(page.locator('#quiz-result')).toBeVisible();
    await expect.poll(() => body).not.toBeNull();
    expect(body).not.toHaveProperty('contact');
  });

  test('is reported even where the form has no endpoint', async ({ page }) => {
    await page.goto('/ai-guides/');
    await notify(page).evaluate((el: HTMLElement) => (el.dataset.endpoint = ''));
    await notify(page).locator('input[name="contact"]').fill('asdf');
    await notify(page).getByRole('button', { name: 'Tell me' }).click();
    await expect(notify(page).locator('[data-notify-status]')).toHaveText(HINT);
  });
});

test.describe('a valid contact is accepted by the real parser', () => {
  const pages = [
    ...(TRAINING_OPEN ? [] : [{ path: '/ai-training/', source: 'training' }]),
    { path: '/ai-guides/', source: 'guides-hub' },
    { path: `/ai-guides/${GUIDE}/`, source: `guide:${GUIDE}` },
  ];
  for (const { path, source } of pages) {
    test(`${path} thanks the reader`, async ({ page }) => {
      const posts = await realWaitlist(page);
      await page.goto(path);
      await notify(page).locator('input[name="contact"]').fill('name@example.com');
      await notify(page).getByRole('button', { name: 'Tell me' }).click();
      await expect(notify(page).locator('[data-notify-status]')).toContainText('Thank you');
      expect(posts).toEqual([{ contact: 'name@example.com', source, website: '' }]);
    });
  }

  test('the quiz result thanks the reader', async ({ page }) => {
    await page.route(QUIZ, (route) => route.fulfill(ok));
    const posts = await realWaitlist(page);
    await toResult(page);
    await page.locator('#result-notify-contact').fill('+1 (916) 555-0100');
    await page.locator('#result-notify button[type="submit"]').click();
    await expect(page.locator('#result-notify-status')).toContainText('Thank you');
    expect(String(posts[0].source)).toMatch(/^quiz:/);
  });
});

test.describe('why it did not send', () => {
  const forms = FIELDS.filter((f) => ['the notify form', 'the quiz result', 'the cohort waitlist'].includes(f.name));
  const cases = [
    { why: 'no connection', status: 0, expected: /Check your connection and try again/ },
    { why: 'a 400', status: 400, expected: ON_MY_END },
    { why: 'a 500', status: 500, expected: ON_MY_END },
    { why: 'a 429', status: 429, expected: TOO_MANY },
  ];
  for (const { name, open } of forms) {
    for (const { why, status, expected } of cases) {
      test(`${name}: ${why}`, async ({ page }) => {
        await page.route(QUIZ, (route) => route.fulfill(ok));
        await page.route(WAITLIST, (route) =>
          status === 0
            ? route.abort('failed')
            : route.fulfill({ status, contentType: 'application/json', body: '{"ok":false,"error":"x"}' }),
        );
        const { input, submit } = await open(page);
        await input.fill('name@example.com');
        await submit.click();
        const said = page.locator('[data-notify-status], #result-notify-status, #waitlist-status').filter({ hasText: "didn't send" });
        await expect(said).toHaveText(expected);
        await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
      });
    }
  }
});

test.describe('after a failed send, a malformed contact', () => {
  for (const [name, endpoint, id] of [
    ['the cohort waitlist', WAITLIST, '#waitlist-status'],
    ['the cohort intake', INTAKE, '#intake-status'],
  ]) {
    test(`${name}: drops the old "didn't send" text`, async ({ page }) => {
      await page.route(endpoint, (route) =>
        route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"x"}' }),
      );
      const { input, submit, message } = await FIELDS.find((f) => f.name === name)!.open(page);
      const status = page.locator(id);
      await input.fill('name@example.com');
      await submit.click();
      await expect(status).toHaveAttribute('data-state', 'error');
      await input.fill(MALFORMED);
      await submit.click();
      await expect(message).toHaveText(HINT);
      await expect(status).toHaveText('');
      await expect(status).not.toHaveAttribute('data-state');
    });
  }
});

// The cohort forms keep their Send button stuck to the bottom of a phone screen.
test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  for (const name of ['the cohort waitlist', 'the cohort intake']) {
    test(`${name}: nothing covers the message about the contact`, async ({ page }) => {
      const { input, submit, message } = await FIELDS.find((f) => f.name === name)!.open(page);
      await input.fill(MALFORMED);
      // Send from the top of the page, as someone who scrolled back up would: the field is off screen.
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await submit.click();
      await expect(message).toHaveText(HINT);
      // Both ends of the message: the element on top there is the message itself.
      const uncovered = () =>
        message.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return [r.top + 2, r.bottom - 2].every((y) => document.elementFromPoint(r.left + r.width / 2, y) === el);
        });
      await expect.poll(uncovered).toBe(true);
    });
  }
});
