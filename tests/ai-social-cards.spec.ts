import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { AI_CARDS } from '../src/consts/aiCards';
import { SITE_CARDS } from '../src/consts/siteCards';
import { AI_HOST, cardSvg, footer } from '../src/lib/og-card';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

const meta = (html: string, prop: string) =>
  html.match(new RegExp(`<meta property="${prop}" content="([^"]+)"`))?.[1];

/** Width and height from a PNG's IHDR chunk. */
function pngSize(buf: Buffer) {
  expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test.describe('AI page social cards', () => {
  for (const card of AI_CARDS) {
    test(`${card.path} shares its own 1200x630 card`, () => {
      const html = readFileSync(`${DIST}${card.path.slice(1)}index.html`, 'utf8');
      const image = `https://ai.bustamam.tech/og/ai/${card.id}.png`;
      expect(meta(html, 'og:image')).toBe(image);
      expect(meta(html, 'twitter:image')).toBe(image);
      expect(meta(html, 'og:image:width')).toBe('1200');

      const png = readFileSync(`${DIST}og/ai/${card.id}.png`);
      expect(pngSize(png)).toEqual({ width: 1200, height: 630 });
      // WhatsApp drops previews for large images; keep each card small.
      expect(png.length).toBeLessThan(100_000);
    });
  }

  test('the training card does not pitch a deposit or prices', () => {
    // Static copy, not driven by TRAINING.open: restore it by hand if sign-ups reopen.
    const subtitle = AI_CARDS.find((c) => c.id === 'training')!.subtitle;
    expect(subtitle).not.toMatch(/reserve|\$\d/i);
    // The card image draws prices and the deposit pill only while TRAINING.open is true.
    const og = readFileSync(fileURLToPath(new URL('../src/lib/og-ai.ts', import.meta.url)), 'utf8');
    expect(og).toContain('if (TRAINING.open) out.push(right(mono, price');
    expect(og).toContain("TRAINING.open ? 'RESERVE WITH $25' : 'SIGN-UPS CLOSED FOR NOW'");
  });

  test('every AI page has a card', () => {
    const pages = ['ai-training/', 'ai-quiz/'];
    for (const dir of readdirSync(`${DIST}ai-cohort`, { withFileTypes: true })) {
      if (dir.isDirectory() && existsSync(`${DIST}ai-cohort/${dir.name}/index.html`)) pages.push(`ai-cohort/${dir.name}/`);
    }
    pages.push('ai-cohort/');
    const covered = new Set(AI_CARDS.map((c) => c.path.slice(1)));
    expect(pages.filter((p) => !covered.has(p))).toEqual([]);
  });
});

test.describe('site cards', () => {
  // protects=the default card carries the product-engineer positioning, not the consulting pitch;
  // fails_when=eyebrow, title or subtitle of the default card contains fractional, advisor, hire or engagement;
  // no_claim=does not check the other cards' wording or that the PNG was drawn from this text
  test('the default card has no consulting words', () => {
    const d = SITE_CARDS.find((c) => c.id === 'default')!;
    expect(`${d.eyebrow} ${d.title} ${d.subtitle}`).not.toMatch(/fractional|advisor|hire|engagement/i);
  });

  // protects=each site card is built, 1200x630 and small enough for WhatsApp;
  // fails_when=a card PNG is missing, not 1200x630, or 100,000 bytes or more;
  // no_claim=does not check the card's pixels or text
  test('default, consulting, automation and demo cards are 1200x630 under 100 kB', () => {
    for (const { id } of SITE_CARDS) {
      const png = readFileSync(`${DIST}og/${id}.png`);
      expect(pngSize(png)).toEqual({ width: 1200, height: 630 });
      expect(png.length).toBeLessThan(100_000);
    }
  });

  // protects=the footer host follows the host the card is for, and every AI card's footer is built with the AI host;
  // fails_when=cardSvg ignores host, the footer fragments for the two hosts are equal, or og-ai.ts stops calling footer(AI_HOST);
  // no_claim=does not render aiCardSvg (src/lib/og-ai.ts pulls in Astro-only import.meta.env, so Playwright cannot import it), so it reads the call from source
  test('the footer names the host', () => {
    const base = { title: 'Same title', eyebrow: 'E', subtitle: 'S' };
    expect(cardSvg({ ...base, host: 'bustamam.tech' })).not.toBe(cardSvg({ ...base, host: 'ai.bustamam.tech' }));
    expect(cardSvg({ ...base })).toContain(footer('bustamam.tech'));
    expect(cardSvg({ ...base, host: 'ai.bustamam.tech' })).not.toContain(footer('bustamam.tech'));
    expect(AI_HOST).toBe('ai.bustamam.tech');
    const og = readFileSync(fileURLToPath(new URL('../src/lib/og-ai.ts', import.meta.url)), 'utf8');
    expect(og).toContain('parts.push(footer(AI_HOST));');
  });
});
