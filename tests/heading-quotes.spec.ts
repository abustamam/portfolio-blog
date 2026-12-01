import { test, expect } from '@playwright/test';

// Headings that start with a quote must curl it as an opening quote (#170).
// src/plugins/remark-smartypants-headings.mjs does this; if it, or its stock
// smartypants call, is removed the quotes stay straight or curl the wrong way.
// scripts/check-heading-quotes.mjs only catches the wrong-way case, so these
// pin the exact curled text. Run after `bun run build`.

const CASES = [
  {
    page: '/ai-guides/which-model/',
    id: 'thinking-or-reasoning-settings',
    text: '“Thinking” or “reasoning” settings',
  },
  {
    // src/content/writing/hands-on-ai-cohort.md
    page: '/writing/hands-on-ai-cohort/',
    id: 'is-it-online-what-does-it-cost',
    text: '“Is it online? What does it cost?”',
  },
];

for (const c of CASES) {
  test(`${c.page}: heading starting with a quote opens with a curly quote`, async ({ page }) => {
    await page.goto(c.page);
    const heading = page.locator(`h2#${c.id}`);
    await expect(heading).toHaveCount(1);
    expect((await heading.innerText()).trim()).toBe(c.text);
  });
}
