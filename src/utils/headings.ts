// Reads the h2 headings out of rendered guide HTML. Astro's render(guide).headings
// leaves out headings from imported partials, so the output HTML is the only
// complete list. Kept pure so it can be tested without a browser.
//
// The input is Astro's own serialized Markdown/MDX output, not arbitrary HTML:
// it writes most characters literally and escapes only &, <, > and quotes, so
// the decoder handles numeric references plus that short list of names. It is
// not a general HTML parser (a literal `</h2>` inside a descendant's attribute
// value, which Astro never emits, would end the heading early).

const NAMED: Record<string, string> = Object.assign(Object.create(null), {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
});

/** Decode entities exactly once (so `&amp;lt;` becomes `&lt;`, not `<`). */
const decode = (t: string) =>
  t.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));/g, (m, dec, hex, name) => {
    if (dec || hex) {
      const cp = dec ? parseInt(dec, 10) : parseInt(hex, 16);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return Object.hasOwn(NAMED, name) ? NAMED[name] : m;
  });

// An HTML tag body that may contain `>` inside a quoted attribute value.
const TAG = `<(?:[^>"']|"[^"]*"|'[^']*')*>`;
const COMMENT = /<!--[\s\S]*?-->/g;

export interface H2Heading {
  depth: 2;
  slug: string;
  text: string;
}

export function h2Headings(html: string): H2Heading[] {
  const h2 = new RegExp(`<h2\\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\\s\\S]*?)<\\/h2>`, 'g');
  const strip = new RegExp(TAG, 'g');
  return [...html.replace(COMMENT, '').matchAll(h2)].flatMap((m) => {
    // `id` as its own attribute, not the tail of `data-id` or text in another value.
    const id = /(?:^|\s)id=(?:"([^"]*)"|'([^']*)')/.exec(m[1]);
    const raw = id?.[1] ?? id?.[2];
    return raw ? [{ depth: 2 as const, slug: decode(raw), text: decode(m[2].replace(strip, '')).trim() }] : [];
  });
}
