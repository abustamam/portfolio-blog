import { test, expect } from '@playwright/test';

// The cohort announcement (sign-ups closed) is served at its URL but unlisted
// (#297): `listed: false` in src/content/writing/hands-on-ai-cohort.md. Run
// after `bun run build`.

const COHORT = '/writing/hands-on-ai-cohort/';

// protects=the writing index omits an unlisted post, keeps the General audience divider and lists the 6 published posts;
// fails_when=the index links the cohort post, loses the divider or its general post, or the post count is not 6 (5 engineering, 1 general);
// no_claim=the order of the rows, or the tag filters.
test('/writing/ omits the cohort post and keeps the general-audience divider', async ({ page }) => {
  await page.goto('/writing/');
  await expect(page.locator(`a[href="${COHORT}"]`)).toHaveCount(0);
  await expect(page.getByText('General audience', { exact: true })).toBeVisible();
  await expect(page.locator('a.post-row')).toHaveCount(6);
  await expect(
    page.locator('a.post-row[href^="/writing/ai-literacy"]'),
  ).toHaveCount(1);
});

// protects=both feeds leave out an unlisted post and still carry a listed one;
// fails_when=rss.xml or feed.json contains hands-on-ai-cohort, or loses url-shortener-phase-1-baseline (over-filtering);
// no_claim=feed item order or contents beyond those two slugs.
for (const feed of ['/rss.xml', '/feed.json']) {
  test(`${feed} omits the cohort post and keeps phase 1`, async ({ request }) => {
    const res = await request.get(feed);
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).not.toContain('hands-on-ai-cohort');
    expect(body).toContain('url-shortener-phase-1-baseline');
  });
}

// protects=an unlisted post keeps answering at its URL (not over-filtered out of the build);
// fails_when=the cohort URL stops answering 200 or loses its h1;
// no_claim=its sitemap entry or social card.
test('the cohort post still serves at its URL', async ({ page }) => {
  const res = await page.goto(COHORT);
  expect(res?.status()).toBe(200);
  await expect(page.locator('h1')).toBeVisible();
});

// protects=the "Recent writing" rows under a post never advertise an unlisted post, and an unlisted post's own page still shows three listed rows;
// fails_when=a row links the cohort post, or the cohort page shows other than 3 rows or one linking itself;
// no_claim=which 3 posts appear.
test('rows under posts omit the cohort post', async ({ page }) => {
  await page.goto('/writing/six-ways-i-fooled-myself-benchmarking/');
  await expect(page.locator('[data-recent-row]').first()).toBeVisible();
  await expect(page.locator(`[data-recent-row][href="${COHORT}"]`)).toHaveCount(0);

  await page.goto(COHORT);
  const rows = page.locator('[data-recent-row]');
  await expect(rows).toHaveCount(3);
  await expect(page.locator(`[data-recent-row][href="${COHORT}"]`)).toHaveCount(0);
});

// protects=the URL-shortener series page says it is paused and marks each phase's status;
// fails_when=the pause line is missing or after the first h2, or the phase table lacks a Status column reading published x3 and not written x3;
// no_claim=the series intro prose.
test('series page says it is paused and the table has a Status column', async ({ page }) => {
  await page.goto('/series/url-shortener-systems-design/');
  const before = await page.evaluate(() => {
    const h2 = document.querySelector('h2');
    const p = [...document.querySelectorAll('p')].find((el) =>
      el.textContent?.includes('Paused after Phase 3.'),
    );
    if (!h2 || !p) return false;
    return !!(p.compareDocumentPosition(h2) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(before).toBe(true);
  const table = page.locator('table').first();
  await expect(table.locator('th').nth(3)).toHaveText('Status');
  const status = table.locator('tbody tr td:nth-child(4)');
  await expect(status).toHaveText([
    'published', 'published', 'published', 'not written', 'not written', 'not written',
  ]);
});
