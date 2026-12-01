// Reads the h2 headings out of rendered guide HTML. Astro's render(guide).headings
// leaves out headings from imported partials, so the output HTML is the only
// complete list. Kept pure so it can be tested without a browser.

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Decode HTML entities exactly once (so `&amp;lt;` becomes `&lt;`, not `<`). */
const decode = (t: string) =>
  t.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));/g, (m, dec, hex, name) => {
    if (dec || hex) {
      const cp = dec ? parseInt(dec, 10) : parseInt(hex, 16);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[name] ?? m;
  });

// An HTML tag body that may contain `>` inside a quoted attribute value.
const TAG = `<(?:[^>"']|"[^"]*"|'[^']*')*>`;

export interface H2Heading {
  depth: 2;
  slug: string;
  text: string;
}

export function h2Headings(html: string): H2Heading[] {
  const h2 = new RegExp(`<h2\\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\\s\\S]*?)<\\/h2>`, 'g');
  const strip = new RegExp(TAG, 'g');
  return [...html.matchAll(h2)].flatMap((m) => {
    const id = /\bid=(?:"([^"]*)"|'([^']*)')/.exec(m[1]);
    const slug = id?.[1] ?? id?.[2];
    return slug ? [{ depth: 2 as const, slug, text: decode(m[2].replace(strip, '')).trim() }] : [];
  });
}
