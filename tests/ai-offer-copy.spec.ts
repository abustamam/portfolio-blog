import { test, expect } from '@playwright/test';
import { TRAINING_OPEN } from './training-flag';

// Copy that points at the AI training from outside the sales page must agree
// with it: three tracks (one of them teaches coding), and whether sign-ups are open.
// Run after `bun run build`.

test.describe('AI training: copy that points at the offer', () => {
  if (TRAINING_OPEN) {
    test('the homepage line does not say every cohort is for people who do not code', async ({ page }) => {
      await page.goto('/consulting/');
      const line = page.locator('p', { has: page.locator('a[href="/ai-training/"]') }).last();
      await expect(line).toContainText('hands-on AI cohorts');
      await expect(line).not.toContainText("for people who don't code");
      await expect(line).toContainText('build');
    });
  } else {
    // The line moved with the AI copy: the portfolio homepage no longer mentions the guides.
    test('the /consulting/ line points to the free guides and does not pitch the training', async ({ page }) => {
      await page.goto('/consulting/');
      const line = page.locator('p', { has: page.locator('a[href="/ai-guides/"]') }).last();
      await expect(line).toContainText('free, plain-English guides');
      await expect(line).not.toContainText('cohort');
      // Page-wide, except the letterhead mark (a.ai-letterhead__mark), which links to /ai-training/ on every AI-host page.
      await expect(page.locator('a[href="/ai-training/"]:not(.ai-letterhead__mark)')).toHaveCount(0);
    });
  }

  test('the announcement post says sign-ups are closed and no longer says the quiz takes contact details', async ({ page }) => {
    await page.goto('/writing/hands-on-ai-cohort/');
    const article = page.locator('article');
    await expect(article).not.toContainText('Your name and contact details are optional');
    await expect(article).not.toContainText('tell you when it opens');
    // Static content, not driven by TRAINING.open: flipping the flag back does not restore the old post.
    {
      await expect(article).toContainText('Update, November 30, 2026');
      await expect(article).toContainText('Sign-ups are closed while I rework the training');
      // The post lives on the portfolio host; its links to the AI pages are absolute.
      await expect(article.locator('a[href="https://ai.bustamam.tech/ai-guides/"]').first()).toBeVisible();
      await expect(article.locator('a[href="https://ai.bustamam.tech/ai-quiz"]').first()).toBeVisible();
      await expect(article).not.toContainText('Reserve a seat');
      await expect(article).not.toContainText('Reserving is open now');
      await expect(article).not.toContainText('December 21');
      await expect(article).not.toContainText('$79');
      await expect(article.locator('a[href*="buy.stripe.com"]')).toHaveCount(0);
      await expect(article).not.toContainText('See the training');
    }
  });
});
