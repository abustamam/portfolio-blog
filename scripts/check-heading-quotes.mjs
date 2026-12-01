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
const startRe = /<(?:h[1-6]\b|a\s[^>]*href="#[^"]*")[^>]*>((?:\s|<[^>]*>)*)([^<\s])/gi;
const files = walk(dist).filter((f) => f.endsWith('.html'));
let checked = 0;
const bad = [];
for (const file of files) {
	const html = readFileSync(file, 'utf8');
	for (const m of html.matchAll(startRe)) {
		checked++;
		if (m[2] === '”' || m[2] === '’') {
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
