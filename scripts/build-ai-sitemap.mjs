#!/usr/bin/env node
// Writes <dist>/ai-sitemap.xml: every indexable page under an AI_PREFIXES path,
// as an https://ai.bustamam.tech URL. nginx serves it as /sitemap.xml on that host.
// A page that carries <meta name="robots" content="noindex"> is left out.
// Exits non-zero when it finds no page. Usage: node scripts/build-ai-sitemap.mjs [dist] [hosts.ts]
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const distDir = process.argv[2] ?? 'dist';
const sourcePath = process.argv[3] ?? 'src/consts/hosts.ts';
const source = readFileSync(sourcePath, 'utf8');

// The same source of truth as scripts/check-hosts.mjs, which fails the build when the list has an unreadable element.
const list = source.match(/export const AI_PREFIXES = \[([^\]]*)\]/);
const origin = source.match(/export const AI_ORIGIN = '([^']+)'/)?.[1];
if (!list || !origin) {
  console.error(`build-ai-sitemap: could not read AI_PREFIXES and AI_ORIGIN from ${sourcePath}`);
  process.exit(2);
}
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const prefixes = [...stripComments(list[1]).matchAll(/(['"`])(\/[a-z0-9-]+)\1/g)].map((m) => m[2]);
if (prefixes.length === 0) {
  console.error(`build-ai-sitemap: AI_PREFIXES in ${sourcePath} has no entries`);
  process.exit(2);
}
if (!existsSync(distDir)) {
  console.error(`build-ai-sitemap: ${distDir} does not exist; run the build first`);
  process.exit(2);
}

function* indexFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* indexFiles(full);
    else if (entry.name === 'index.html') yield full;
  }
}

const isNoindex = (html) =>
  [...html.matchAll(/<meta\b[^>]*>/gi)].some(
    ([tag]) => /\bname=["']?robots["']?/i.test(tag) && /\bcontent=["'][^"']*noindex/i.test(tag),
  );

const urls = [];
for (const prefix of prefixes) {
  const root = join(distDir, prefix);
  if (!existsSync(root)) continue;
  for (const file of indexFiles(root)) {
    if (isNoindex(readFileSync(file, 'utf8'))) continue;
    const path = file.slice(distDir.length).replace(/\\/g, '/').replace(/index\.html$/, '');
    urls.push(`${origin}${path.startsWith('/') ? path : `/${path}`}`);
  }
}
urls.sort();

if (urls.length === 0) {
  console.error(`build-ai-sitemap: found 0 indexable pages under ${prefixes.join(', ')} in ${distDir}`);
  process.exit(1);
}

const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
  .map((u) => `  <url><loc>${u}</loc></url>`)
  .join('\n')}\n</urlset>\n`;
writeFileSync(join(distDir, 'ai-sitemap.xml'), xml);
console.log(`build-ai-sitemap: wrote ${urls.length} URLs to ${join(distDir, 'ai-sitemap.xml')}`);
