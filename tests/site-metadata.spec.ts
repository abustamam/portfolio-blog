import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const page = (p: string) => readFileSync(`${DIST}${p}`, 'utf8');
const title = (h: string) => h.match(/<title>([^<]*)<\/title>/)?.[1];
const desc = (h: string) => h.match(/<meta name="description" content="([^"]*)"/)?.[1];
const decode = (s: string | undefined) => s?.replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&amp;/g, '&');

const SITE_TITLE = 'Rasheed Bustamam — Product Engineer for AI-Native Teams';
const SITE_DESCRIPTION =
  "Product engineer for AI-native teams. Senior Software Engineer at Salty, before that Staff at CDK Global and Edvo's founding engineer. Case studies and writing.";

const PAGES: Array<[string, string | undefined, string]> = [
  ['about/index.html', 'About — Rasheed Bustamam', 'Rasheed Bustamam is a product engineer in California: Senior Software Engineer at Salty, with 10+ years taking products from idea to production.'],
  ['work/index.html', 'Work — Rasheed Bustamam', undefined as unknown as string],
  ['series/index.html', 'Series — Rasheed Bustamam', undefined as unknown as string],
  ['contact/index.html', undefined, 'How to reach Rasheed Bustamam, a product engineer in California.'],
  ['ai-quiz/index.html', undefined, 'Ten short questions about how you use AI now. It takes about four minutes, and you get a result at the end.'],
  ['consulting/contact/index.html', undefined, 'Contact Rasheed Bustamam about part-time founding engineer or technical advisor work for your startup.'],
  ['index.html', SITE_TITLE, SITE_DESCRIPTION],
];

test.describe('site metadata', () => {
  // protects=the exact titles and descriptions from the site-split copy, in the pages and in both feeds;
  // fails_when=any listed title or description differs by a character, or rss.xml or feed.json carries the old site title or description;
  // no_claim=does not check pages not listed, visible body copy, or how a platform renders the preview
  test('titles, descriptions and feeds carry the site-split copy', () => {
    for (const [file, t, d] of PAGES) {
      const h = page(file);
      if (t) expect(decode(title(h)), file).toBe(t);
      if (d) expect(decode(desc(h)), file).toBe(d);
    }
    const rss = page('rss.xml');
    expect(rss).toContain(SITE_TITLE);
    expect(decode(rss)).toContain(SITE_DESCRIPTION);
    const feed = JSON.parse(page('feed.json'));
    expect(feed.title).toBe(SITE_TITLE);
    expect(feed.description).toBe(SITE_DESCRIPTION);
  });

  // protects=a non-flagship work page names at most four skills; one without skills keeps the plain line; a flagship keeps its outcome;
  // fails_when=layerone's description lacks "Worked with React, CSS, Web3.", lists a fifth skill on xy-findables, or a work page's description names a fifth skill;
  // no_claim=does not check every work entry's description
  test('non-flagship work descriptions end with up to four skills', () => {
    expect(decode(desc(page('work/layerone/index.html')))).toMatch(/\. Worked with React, CSS, Web3\.$/);
    const four = decode(desc(page('work/xy-findables/index.html')))!;
    expect(four).toMatch(/Worked with Leaflet, Solidity, Web3, Blockchain\.$/);
    expect(four).not.toContain('NFT');
  });
});
