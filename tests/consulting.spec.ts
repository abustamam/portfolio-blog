import { test, expect } from '@playwright/test';

// protects=/consulting/ and /consulting/contact/ build, stay out of search, and read the same as today's / and /contact;
// fails_when=either page is missing, lacks the robots noindex meta, or its visible text differs from the page it copies;
// no_claim=does not check links (cross-host links are the switch issue's), nothing links to these pages yet, and the sitemap script is tested in scripts/
const PAIRS: [consulting: string, original: string][] = [
  ['/consulting/', '/'],
  ['/consulting/contact/', '/contact/'],
];

// The page's own text, without the header, footer, letterhead and terminal chrome that differ by host.
async function mainText(page: import('@playwright/test').Page, path: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path);
  const text = await page.evaluate(() => {
    const root = document.getElementById('terminal-inert-siblings');
    const skip = new Set(['HEADER', 'FOOTER', 'SCRIPT', 'STYLE', 'BUTTON']);
    return Array.from(root?.children ?? [])
      .filter((el) => !skip.has(el.tagName) && !el.id.startsWith('site-nav-'))
      .map((el) => (el as HTMLElement).innerText)
      .join('\n');
  });
  return text.replace(/\s+/g, ' ').trim();
}

for (const [consulting, original] of PAIRS) {
  test.describe(consulting, () => {
    test('renders and is noindex', async ({ page }) => {
      const response = await page.goto(consulting);
      expect(response?.status()).toBe(200);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
      await expect(page.locator('h1').first()).toBeVisible();
    });

    test(`matches ${original} in visible text`, async ({ page }) => {
      const a = await mainText(page, consulting);
      const b = await mainText(page, original);
      expect(a.length).toBeGreaterThan(200);
      expect(a).toBe(b);
    });
  });
}

// protects=the home page stays indexable while the /consulting/ copies are noindex;
// fails_when=/ gains a robots meta tag of any kind;
// no_claim=says nothing about the /consulting/ pages or the AI host
test('/ is still indexable', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
});
