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
  // protects=every recent-writing row on a post carries its reading time; fails_when=any [data-recent-row] lacks "N min" or none render; no_claim=that the number is right (the index test compares it)
  await page.goto(`/writing/${POST}/`);
  const rows = page.locator('[data-recent-row]');
  const n = await rows.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    await expect(rows.nth(i)).toContainText(/\d+ min/);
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

// src/content.config.ts loads **/*.{md,mdx}: exactly one source file per post id.
function sourceFile(id: string): string {
  const found = ['md', 'mdx']
    .map((ext) => resolve(process.cwd(), 'src/content/writing', `${id}.${ext}`))
    .filter((f) => existsSync(f));
  expect(found.length, `exactly one .md/.mdx source for built post ${id}`).toBe(1);
  return found[0];
}

// One-line YAML scalar (double-quoted, single-quoted or plain) from a front matter block.
function parseScalar(raw: string): string {
  const v = raw.trim();
  if (v.startsWith('"')) {
    const m = v.match(/^"((?:[^"\\]|\\.)*)"/);
    if (!m) throw new Error(`unterminated double-quoted scalar: ${v}`);
    return m[1].replace(/\\(["\\\/]|n|t)/g, (_s, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
  }
  if (v.startsWith("'")) {
    const m = v.match(/^'((?:[^']|'')*)'/);
    if (!m) throw new Error(`unterminated single-quoted scalar: ${v}`);
    return m[1].replace(/''/g, "'");
  }
  return v.replace(/\s+#.*$/, '');
}

function frontmatterOf(text: string, key: string): string | undefined {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const line = block.split(/\r?\n/).find((l) => l.startsWith(`${key}:`));
  return line === undefined ? undefined : parseScalar(line.slice(key.length + 1));
}

function frontmatterField(id: string, key: string): string | undefined {
  return frontmatterOf(readFileSync(sourceFile(id), 'utf8'), key);
}

function frontmatterTitle(id: string): string {
  const title = frontmatterField(id, 'title');
  expect(title, `${id}: frontmatter has a title`).toBeTruthy();
  return title!;
}

// What BlogPost's excerpt() may do: show a prefix of the source, then drop trailing
// space/punctuation, then add "…". So what follows the shown text in the source is
// stripped punctuation, then whitespace or the end; never more letters of the same word.
function cutAtWholeWord(source: string, shown: string): boolean {
  return source.startsWith(shown) && /^[.,;:!?—–-]*(\s|$)/.test(source.slice(shown.length));
}

test('the whole-word cut check accepts stripped punctuation and rejects a mid-word cut', () => {
  // protects=the recent-writing cut check agrees with excerpt() and still bites; fails_when=a cut after "word," or "word —" is rejected, or a mid-word cut is accepted; no_claim=anything about rendered pages
  expect(cutAtWholeWord('alpha beta, gamma delta', 'alpha beta')).toBe(true);
  expect(cutAtWholeWord('alpha beta — gamma delta', 'alpha beta')).toBe(true);
  expect(cutAtWholeWord('alpha beta – gamma', 'alpha beta')).toBe(true);
  expect(cutAtWholeWord('alpha beta gamma', 'alpha beta')).toBe(true);
  expect(cutAtWholeWord('alpha beta', 'alpha beta')).toBe(true);
  expect(cutAtWholeWord('alpha betas gamma', 'alpha beta')).toBe(false);
  expect(cutAtWholeWord('alpha beta,gamma', 'alpha beta')).toBe(false);
  expect(cutAtWholeWord('alpha beta gamma', 'alpha bet')).toBe(false);
  expect(cutAtWholeWord('alpha beta gamma', 'beta')).toBe(false);
});

test('frontmatter scalars read double-quoted, single-quoted and plain values', () => {
  // protects=the title and description lookups unescape YAML correctly; fails_when=an escaped quote, a doubled apostrophe or a plain scalar is read wrongly or a missing key is not undefined; no_claim=multi-line scalars
  const fm = (body: string, key: string) => frontmatterOf(`---\n${body}\n---\nbody`, key);
  expect(fm('title: "Say \\"hi\\": it\'s"', 'title')).toBe('Say "hi": it\'s');
  expect(fm("title: 'it''s a \"test\"'", 'title')).toBe('it\'s a "test"');
  expect(fm('title: Plain words # note', 'title')).toBe('Plain words');
  expect(fm('title: "x"', 'dek')).toBeUndefined();
});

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
        const rowId = href.split('/')[2];
        const source = frontmatterField(rowId, 'dek') ?? frontmatterField(rowId, 'description') ?? '';
        expect(source.startsWith(body), `${id} ${href}: cut text is a prefix`).toBe(true);
        expect(cutAtWholeWord(source, body), `${id} ${href}: cut at a word boundary`).toBe(true);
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
  expect(text).not.toContain('/writing');
  expect(text).not.toContain(' / ');
  await expect(page.locator('#share-btn')).toHaveText('Share');
  await expect(page.getByText('Senior software engineer', { exact: true })).toBeVisible();
});
