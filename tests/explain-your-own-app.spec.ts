import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const POST = '/writing/explain-your-own-app/';
const FACTS = [
  '1. Corner Coffee (coffee)',
  '2. River Park (park)',
  '3. Taco Truck (food)',
  '4. Book Cafe (coffee)',
  '5. Dog Park (park)',
];

// protects=the figure's claim that one filter drives both views while the facts stay put;
// fails_when=a filter leaves the sidebar and map showing different places, the count disagrees, or the facts list changes;
// no_claim=the figure's styling or the pins' positions.
test('one filter updates the sidebar and the map together', async ({ page }) => {
  await page.goto(POST);
  const figure = page.locator('[data-one-list]');
  const facts = figure.locator('li:not([data-kind])');
  const sidebar = figure.locator('li[data-kind]:visible');
  const pins = figure.locator('span[data-kind]:visible');

  for (const [label, numbers] of [
    ['Coffee', ['1', '4']],
    ['Parks', ['2', '5']],
    ['Food', ['3']],
    ['All', ['1', '2', '3', '4', '5']],
  ] as const) {
    const button = figure.getByRole('button', { name: label, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(pins).toHaveText([...numbers]);
    await expect(sidebar).toHaveText(numbers.map((n) => new RegExp(`^${n}\\. `)));
    await expect(figure.locator('[data-count]')).toHaveText(String(numbers.length));
    await expect(facts).toHaveText(FACTS);
    for (const fact of await facts.all()) await expect(fact).toBeVisible();
  }
});

// protects=the post fits a phone;
// fails_when=the page scrolls sideways at 375px;
// no_claim=legibility.
test('the post does not scroll sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(POST);
  await expect(page.locator('.who-does')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// protects=the terminal prints the post as text, not MDX source;
// fails_when=the text embedded for the terminal carries an import line or a component tag, or loses the figure pointer;
// no_claim=how the terminal pages or wraps it.
test('the terminal copy of the post has no component source', () => {
  const html = readFileSync(fileURLToPath(new URL('../dist/index.html', import.meta.url)), 'utf8');
  expect(html).toContain('My mom desperately wanted me to move out.');
  expect(html).not.toContain('components/writing/');
  expect(html).not.toMatch(/(<|\\u003c|&lt;)(OneList|WhoDoesWhat)/i);
  expect(html).toContain('[Figure: open the post in the browser to see it]');
});
