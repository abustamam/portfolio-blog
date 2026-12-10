import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { loadHosts } from './lib/hosts.mjs';

const dist = resolve(process.cwd(), 'dist');
const { mainOrigin, aiOrigin, isAiPath, originFor } = loadHosts();
const failures = [];
const fail = (msg) => failures.push(msg);

// ── Homepage brand snippets ──────────────────────────────────────────────
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const requiredSnippets = [
  'href="/bustamam-favicon.svg"',
  'href="/favicon-32.png"',
  'href="/favicon.ico"',
  'href="/apple-touch-icon.png"',
  'brand-logo-svg',
  'property="og:image"',
  'property="twitter:image"',
];
for (const snippet of requiredSnippets) {
  if (!html.includes(snippet)) fail(`homepage missing snippet: ${snippet}`);
}

// ── Every built HTML page ────────────────────────────────────────────────
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

const meta = (page, attr, name) => {
  const m =
    page.match(new RegExp(`<meta[^>]*${attr}="${name}"[^>]*content="([^"]*)"`)) ??
    page.match(new RegExp(`<meta[^>]*content="([^"]*)"[^>]*${attr}="${name}"`));
  return m?.[1];
};

const APEX = `${mainOrigin}/`;
// Pages built here but served on a host of their own (nginx.conf). Their
// canonical and og:url must be exactly that host; images still come from the apex.
const OWN_HOST = { 'ai-demo/index.html': 'https://ai-demo.bustamam.tech/' };
// The URL path a built file is served at: dist/x/index.html is /x/.
const pathOf = (rel) => `/${rel.replace(/(^|\/)index\.html$/, '$1')}`;
const pages = walk(dist).filter((f) => f.endsWith('.html'));
const imageCache = new Map();
let checked = 0;
let skipped = 0;

for (const file of pages) {
  const rel = file.slice(dist.length + 1);
  const page = readFileSync(file, 'utf8');

  // Redirect-only pages (meta refresh) intentionally carry no social metadata
  if (/http-equiv="refresh"/i.test(page)) {
    skipped++;
    continue;
  }
  checked++;

  // Every page's canonical, og:url and card images sit on the host that serves it (src/consts/hosts.ts).
  const pagePath = pathOf(rel);
  const expectedOrigin = OWN_HOST[rel] ?? `${originFor(pagePath)}/`;
  const canonical = page.match(/<link[^>]*rel="canonical"[^>]*href="([^"]*)"/)?.[1];
  const ogUrl = meta(page, 'property', 'og:url');
  for (const [label, value] of [['canonical', canonical], ['og:url', ogUrl]]) {
    if (!value) fail(`${rel}: missing ${label}`);
    else if (value.includes('blog.bustamam.tech')) fail(`${rel}: ${label} contains blog.bustamam.tech (${value})`);
    else if (!value.startsWith(expectedOrigin)) {
      fail(`${rel}: ${label} is not on ${expectedOrigin} for ${pagePath} (${value})`);
    }
  }

  for (const prop of ['og:image', 'twitter:image']) {
    const attr = prop.startsWith('og') ? 'property' : 'property';
    const url = meta(page, attr, prop);
    if (!url) {
      fail(`${rel}: missing ${prop}`);
      continue;
    }
    // Images follow the page's host, except ai-demo's, which keep the apex.
    const imageOrigin = OWN_HOST[rel] ? APEX : `${originFor(pagePath)}/`;
    if (!url.startsWith(imageOrigin)) fail(`${rel}: ${prop} is not an absolute URL on ${imageOrigin} (${url})`);
    if (!/\.(png|jpe?g)$/i.test(new URL(url).pathname)) {
      fail(`${rel}: ${prop} is not a PNG/JPEG (${url})`);
      continue;
    }
    const local = join(dist, decodeURIComponent(new URL(url).pathname));
    if (!imageCache.has(local)) {
      if (!existsSync(local) || !statSync(local).isFile()) {
        imageCache.set(local, 'missing');
      } else {
        const { width, height, format } = await sharp(local).metadata();
        imageCache.set(local, `${format} ${width}x${height}`);
      }
    }
    const info = imageCache.get(local);
    if (info === 'missing') fail(`${rel}: ${prop} does not exist in dist (${url})`);
    else if (!/^(png|jpeg) 1200x630$/.test(info)) fail(`${rel}: ${prop} is ${info}, expected 1200x630 png/jpeg (${url})`);
  }

  if (meta(page, 'property', 'og:image:width') !== '1200' || meta(page, 'property', 'og:image:height') !== '630') {
    fail(`${rel}: og:image:width/height not 1200/630`);
  }
}

// ── Feeds and sitemap emit apex URLs only ────────────────────────────────
for (const f of ['rss.xml', 'feed.json', 'sitemap-0.xml']) {
  const p = join(dist, f);
  if (!existsSync(p)) {
    fail(`missing ${f}`);
    continue;
  }
  const body = readFileSync(p, 'utf8');
  if (body.includes('blog.bustamam.tech')) fail(`${f} contains blog.bustamam.tech`);
  if (!body.includes(APEX)) fail(`${f} has no apex URLs`);
}

// ── Sitemaps: each host lists only its own pages ─────────────────────────
const locs = (file) => (existsSync(join(dist, file)) ? [...readFileSync(join(dist, file), 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]) : null);
const mainLocs = locs('sitemap-0.xml');
for (const loc of mainLocs ?? []) {
  if (isAiPath(new URL(loc).pathname)) fail(`sitemap-0.xml lists an AI path (${loc})`);
}
const aiLocs = locs('ai-sitemap.xml');
if (!aiLocs) fail('missing ai-sitemap.xml');
else {
  for (const loc of aiLocs) {
    if (!loc.startsWith(`${aiOrigin}/`) || !isAiPath(new URL(loc).pathname)) fail(`ai-sitemap.xml lists a non-AI URL (${loc})`);
  }
  if (!aiLocs.includes(`${aiOrigin}/consulting/`)) fail('ai-sitemap.xml does not list /consulting/');
}

if (failures.length > 0) {
  console.error(`Brand metadata verification failed (${failures.length}):`);
  for (const f of failures) console.error(`- ${f}`);
  process.exit(1);
}

console.log(
  `Brand metadata verification passed: ${checked} pages checked (${skipped} meta-refresh redirect pages skipped), ` +
    `${imageCache.size} distinct og:image files all PNG/JPEG 1200x630, no blog.bustamam.tech in canonical/og:url.`,
);
