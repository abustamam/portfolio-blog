#!/usr/bin/env node
// Scans the built site for headings (and in-page contents links) whose text
// starts with a closing curly quote (U+201D or U+2019). Nothing legitimate
// starts a heading with a closing quote, so it is a mis-curled opening quote
// (see #170).
// Usage: node scripts/check-heading-quotes.mjs [distDir]   (default: dist)
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

const dist = resolve(process.argv[2] ?? 'dist');
if (!existsSync(dist)) {
	console.error(`check-heading-quotes: ${dist} does not exist. Run the build first.`);
	process.exit(2);
}

function walk(dir) {
	return readdirSync(dir).flatMap((name) => {
		const p = join(dir, name);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}

// First visible character after the opening tag, skipping nested tags.
// <h1-6> are headings; <a href="#..."> are the guide contents links.
// ATTRS lets a quoted attribute value contain ">". The skip group never
// consumes the matched element's own closing tag (\1: </hN> or </a>), so an
// empty heading cannot borrow the text of the next element, while a heading
// that opens with an empty anchor (<h2><a id="x"></a>...) is still checked.
// The first character may be an entity, which is decoded below before comparing.
const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const startRe = new RegExp(
	`<(h[1-6]|a)\\b(${ATTRS})>((?:\\s|<(?!/\\1\\b)[^>]*>)*)(&#?\\w+;|[^<\\s])`,
	'gi',
);
const CLOSING_QUOTE_ENTITY =
	/^&(?:rdquo|rsquo|CloseCurlyDoubleQuote|CloseCurlyQuote|#0*(?:8221|8217)|#[xX]0*(?:201[dD]|2019));$/;
const isClosingQuote = (c) => c === '”' || c === '’' || CLOSING_QUOTE_ENTITY.test(c);
const CONTENTS_LINK = /\shref\s*=\s*(["'])#/i;
const files = walk(dist).filter((f) => f.endsWith('.html'));
let checked = 0;
const bad = [];
for (const file of files) {
	const html = readFileSync(file, 'utf8');
	startRe.lastIndex = 0;
	let m;
	while ((m = startRe.exec(html))) {
		if (m[1].toLowerCase() === 'a' && !CONTENTS_LINK.test(m[2])) {
			// Not a contents link: rescan from inside it so a heading it wraps is seen.
			startRe.lastIndex = m.index + 1;
			continue;
		}
		checked++;
		if (isClosingQuote(m[4])) {
			const text = html.slice(m.index, m.index + 160).replace(/\s+/g, ' ');
			bad.push({ page: '/' + relative(dist, file), text });
		}
	}
}

console.log(
	`check-heading-quotes: checked ${checked} headings and contents links in ${files.length} pages, ${bad.length} start with a closing quote`,
);
for (const b of bad) console.error(`  ${b.page}: ${b.text}`);
process.exit(bad.length ? 1 : 0);
