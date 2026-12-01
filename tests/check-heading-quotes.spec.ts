import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

// The heading-quote scan (#170) against small HTML fixtures, so a change to
// its regex that lets a mis-curled heading through, or flags a good one,
// fails here. Pure script checks, no browser.

const SCAN = fileURLToPath(new URL('../scripts/check-heading-quotes.mjs', import.meta.url));

// [html, expected exit code]: 1 = flagged, 0 = clean.
const CASES: Record<string, [string, 0 | 1]> = {
  'literal closing quote': ['<h2>”Bad</h2>', 1],
  'closing single quote': ['<h3>’Bad</h3>', 1],
  '&rdquo;': ['<h2>&rdquo;Bad</h2>', 1],
  '&#8221;': ['<h3>&#8221;Bad</h3>', 1],
  '&#x201D;': ['<h2>&#x201D;Bad</h2>', 1],
  '&#x201d;': ['<h2>&#x201d;Bad</h2>', 1],
  '&rsquo;': ['<h2>&rsquo;Bad</h2>', 1],
  '&#8217;': ['<h2>&#8217;Bad</h2>', 1],
  '&#x2019;': ['<h2>&#x2019;Bad</h2>', 1],
  '> in a double-quoted attribute': ['<h2 data-x="a > b">”Bad</h2>', 1],
  "> in a single-quoted attribute": ["<h2 data-x='a > b'>”Bad</h2>", 1],
  'nested inline tags': ['<h2><span><b>”Bad</b></span></h2>', 1],
  'contents link': ['<a class="toc-link" href="#s">”Bad</a>', 1],
  'heading inside a plain link': ['<a href="/x"><h2>”Bad</h2></a>', 1],
  'heading that opens with an empty anchor': ['<h2><a id="title"></a>”Title</h2>', 1],
  'heading that opens with a self-link anchor': ['<h2><a href="#t" aria-hidden="true"></a>”Title</h2>', 1],
  'empty heading then a paragraph': ['<h2></h2><p>”Not a heading</p>', 0],
  'empty contents link then a paragraph': ['<a href="#x"></a><p>”x</p>', 0],
  'heading with only an empty span then a paragraph': ['<h2><span></span></h2><p>”x</p>', 0],
  'opening quote entity': ['<h2>&ldquo;Fine</h2>', 0],
  'opening quote literal': ['<h2>“Fine</h2>', 0],
  'closing quote mid-heading': ['<h2>Fine ”x</h2>', 0],
};

const root = mkdtempSync(join(tmpdir(), 'heading-quotes-'));

for (const [name, [html, want]] of Object.entries(CASES)) {
  test(`check-heading-quotes: ${name} exits ${want}`, () => {
    const dir = join(root, name.replace(/\W+/g, '_'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), html);
    const r = spawnSync(process.execPath, [SCAN, dir], { encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(want);
  });
}
