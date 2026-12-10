import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// No post sets readMin/words in frontmatter; they are computed from the body.
// The index, related-writing cards and the post header must all agree.
const POST = 'six-ways-i-fooled-myself-benchmarking';

async function postReadMin(page: import('@playwright/test').Page) {
  await page.goto(`/writing/${POST}/`);
  const header = await page.getByText(/\d+ min read/).first().textContent();
  return Number(header!.match(/(\d+) min read/)![1]);
}

test('every row on the writing index shows a reading time', async ({ page }) => {
  await page.goto('/writing/');
  const lens = page.locator('.post-row__len');
  const n = await lens.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    await expect(lens.nth(i)).toContainText(/\b\d+ min\b/);
  }
});

test('the index reading time matches the post page', async ({ page }) => {
  const min = await postReadMin(page);
  await page.goto('/writing/');
  const row = page.locator(`a[href="/writing/${POST}/"]`).first();
  await expect(row.locator('.post-row__len')).toContainText(`${min} min`);
});

test('recent-writing rows show a reading time', async ({ page }) => {
  await page.goto(`/writing/${POST}/`);
  const cards = page.locator('[data-recent-row]');
  const n = await cards.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    await expect(cards.nth(i)).toContainText(/\d+ min/);
  }
});

// Every built post, read from the build output, so a new post is covered too.
const WRITING_DIR = resolve(process.cwd(), 'dist/writing');
const builtIds = (() => {
  expect(existsSync(WRITING_DIR), 'dist/writing must exist: run the tests against a build').toBe(true);
  return readdirSync(WRITING_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(resolve(WRITING_DIR, d.name, 'index.html')))
    .map((d) => d.name);
})();

function frontmatterTitle(id: string): string {
  const file = resolve(process.cwd(), 'src/content/writing', `${id}.md`);
  expect(existsSync(file), `source for built post ${id} must be ${id}.md`).toBe(true);
  const m = readFileSync(file, 'utf8').match(/^title:\s*"(.*)"\s*$/m);
  expect(m, `${id}: frontmatter title is a double-quoted string`).not.toBeNull();
  return m![1];
}

test('the build contains posts to check', () => {
  // protects=the per-post guards below cannot pass over an empty list; fails_when=the build has fewer than 5 posts; no_claim=which posts exist
  expect(builtIds.length).toBeGreaterThanOrEqual(5);
});

test('every post h1 is its frontmatter title, unchanged', async ({ page }) => {
  // protects=a post heading is the title as written (no appended period); fails_when=any built post's h1 text differs from its frontmatter title; no_claim=the title text itself reads well
  for (const id of builtIds) {
    await page.goto(`/writing/${id}/`);
    const h1 = (await page.locator('h1').first().innerText()).trim();
    expect(h1, id).toBe(frontmatterTitle(id));
  }
});

test('no post page carries the old sidebar label, list name or glyph', async ({ page }) => {
  // protects=the removed furniture stays removed on every post; fails_when=a built post contains "About this post", "Related writing", "↳" or "↗ share"; no_claim=how the replacement list looks
  for (const id of builtIds) {
    const html = readFileSync(resolve(WRITING_DIR, id, 'index.html'), 'utf8');
    for (const gone of ['About this post', 'Related writing', '↳', '↗ share']) {
      expect(html.includes(gone), `${id} contains "${gone}"`).toBe(false);
    }
  }
  await page.goto(`/writing/${builtIds[0]}/`);
  await expect(page.getByText('Recent writing', { exact: true })).toBeVisible();
});

test('no recent-writing row ends in ".…" and a cut ends at a whole word', async ({ page }) => {
  // protects=an ellipsis appears only after text that was cut; fails_when=any row's description ends in ".…" or in a "…" that follows a partial word of the full description; no_claim=which posts are listed
  for (const id of builtIds) {
    await page.goto(`/writing/${id}/`);
    const rows = page.locator('[data-recent-row]');
    const n = await rows.count();
    expect(n, `${id} lists recent writing`).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      const href = (await rows.nth(i).getAttribute('href'))!;
      const text = (await rows.nth(i).locator('div').last().innerText()).trim();
      expect(text.endsWith('.…'), `${id} row ${href}: ${text}`).toBe(false);
      if (text.endsWith('…')) {
        const body = text.slice(0, -1);
        const full = readFileSync(
          resolve(process.cwd(), 'src/content/writing', `${href.split('/')[2]}.md`),
          'utf8',
        );
        const field = (k: string) => full.match(new RegExp(`^${k}:\\s*"(.*)"\\s*$`, 'm'))?.[1];
        const source = field('dek') ?? field('description') ?? '';
        expect(source.startsWith(body), `${id} ${href}: cut text is a prefix`).toBe(true);
        expect(/\s/.test(source[body.length] ?? ' '), `${id} ${href}: cut at a word boundary`).toBe(true);
      }
    }
  }
});

test('post header uses "·" and no leading slash; Share has a capital', async ({ page }) => {
  // protects=the breadcrumb matches the guide pages and the controls read as sentence case; fails_when=the breadcrumb contains "/writing" or a " / " separator, or the button/author text differs; no_claim=pixel layout
  await page.goto(`/writing/${POST}/`);
  const crumb = page.locator('.ui-meta', { has: page.locator('a[href="/writing"]') }).first();
  const text = (await crumb.innerText()).replace(/\s+/g, ' ');
  expect(text).toContain('← Writing · ');
  expect(text).not.toContain('/');
  await expect(page.locator('#share-btn')).toHaveText('Share');
  await expect(page.getByText('Senior software engineer', { exact: true })).toBeVisible();
});
