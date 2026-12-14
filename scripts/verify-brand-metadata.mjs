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
  'aria-label="Rasheed Bustamam"',
  'property="og:image"',
  'property="twitter:image"',
];
for (const snippet of requiredSnippets) {
  if (!html.includes(snippet)) fail(`homepage missing snippet: ${snippet}`);
}
// The portfolio header shows the name wordmark, not the logo; the AI host keeps the logo (issue #296).
if (html.includes('brand-logo-svg')) fail('homepage contains brand-logo-svg (the portfolio header shows the name wordmark)');
const aiHome = readFileSync(join(dist, 'ai-guides/index.html'), 'utf8');
if (!aiHome.includes('brand-logo-svg')) fail('ai-guides/index.html missing snippet: brand-logo-svg');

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
// The one exception: 404.html is a single file nginx serves (error_page) for every
// missing path, and Astro names that page /404/, so that is the URL it declares.
const pathOf = (rel) => (rel === '404.html' ? '/404/' : `/${rel.replace(/(^|\/)index\.html$/, '$1')}`);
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

  // protects=a page's canonical, og:url and card images name the host that serves it, and canonical and og:url are the page's own URL;
  // fails_when=a page's canonical or og:url is not origin plus its own path (exactly the own host for ai-demo), or an image is on the other host;
  // no_claim=does not check the image bytes (checked below) or that the page itself is reachable
  // Every page's canonical, og:url and card images sit on the host that serves it (src/consts/hosts.ts).
  const pagePath = pathOf(rel);
  // An own-host page's canonical and og:url are exactly that host; every other page's are its own origin plus its own path.
  const expectedUrl = OWN_HOST[rel] ?? `${originFor(pagePath)}${pagePath}`;
  const canonical = page.match(/<link[^>]*rel="canonical"[^>]*href="([^"]*)"/)?.[1];
  const ogUrl = meta(page, 'property', 'og:url');
  for (const [label, value] of [['canonical', canonical], ['og:url', ogUrl]]) {
    if (!value) fail(`${rel}: missing ${label}`);
    else if (value.includes('blog.bustamam.tech')) fail(`${rel}: ${label} contains blog.bustamam.tech (${value})`);
    else if (value !== expectedUrl) {
      fail(`${rel}: ${label} is not ${expectedUrl} (${value})`);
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

  // protects=every page's og:site_name, og:type, <title> and (main host) fallback card match the site split;
  // fails_when=a page has no or two og:site_name, the wrong name for its host, og:type article off /writing/<slug>/ (or website on it), a bare About/Work/Series title, or a main-host page using the consulting, automation or demo card;
  // no_claim=does not check title or description wording beyond the bare titles (tests/site-metadata.spec.ts), or card pixels
  const siteNames = [...page.matchAll(/<meta[^>]*property="og:site_name"[^>]*content="([^"]*)"/g)].map((m) => m[1]);
  const wantName = OWN_HOST[rel] || isAiPath(pagePath) ? 'Bustamam Technology' : 'Rasheed Bustamam';
  if (siteNames.length !== 1 || siteNames[0] !== wantName) fail(`${rel}: og:site_name is [${siteNames.join(', ')}], expected exactly "${wantName}"`);
  const wantType = /^\/writing\/[^/]+\/$/.test(pagePath) ? 'article' : 'website';
  if (meta(page, 'property', 'og:type') !== wantType) fail(`${rel}: og:type is ${meta(page, 'property', 'og:type')}, expected ${wantType}`);
  const titleText = page.match(/<title>([^<]*)<\/title>/)?.[1];
  if (['About', 'Work', 'Series'].includes(titleText)) fail(`${rel}: <title> is the bare "${titleText}"`);
  const cardUrl = meta(page, 'property', 'og:image') ?? '';
  if (!OWN_HOST[rel] && !isAiPath(pagePath) && /\/og\/(consulting|automation|demo)\.png$/.test(cardUrl)) fail(`${rel}: a main-host page uses ${cardUrl}`);
  if ((OWN_HOST[rel] || isAiPath(pagePath)) && /\/og\/default\.png$/.test(cardUrl)) fail(`${rel}: an AI-host page uses the default card (${cardUrl})`);
  const wantCard = { '/consulting/': 'consulting.png', '/consulting/contact/': 'consulting.png', '/automation/': 'automation.png', '/ai-training/reserved/': 'ai/guides.png', '/ai-demo/': 'demo.png' }[pagePath];
  if (wantCard && !cardUrl.endsWith(`/og/${wantCard}`)) fail(`${rel}: og:image is ${cardUrl}, expected .../og/${wantCard}`);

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

// protects=each host's sitemap lists only that host's pages, and the AI sitemap lists /consulting/;
// fails_when=sitemap-0.xml lists a path in AI_PREFIXES, ai-sitemap.xml is missing, lists a URL off the AI origin, or omits /consulting/;
// no_claim=does not check that every built page is listed, or lastmod values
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

// protects=no portfolio page carries the AvailabilityCard, and the home, about and contact files hold no consulting words anywhere (title and meta included);
// fails_when=the card's opening tag or its "a few clients at a time" text is in a non-AI built page, or one of the four consulting words is in those three files;
// no_claim=does not check other portfolio pages for the four words (tests/home.spec.ts checks the visible text of a few), or the AI pages
// ── Portfolio pages carry no consulting pitch ────────────────────────────
// The AvailabilityCard is the consulting call to action. Its markup may appear only on AI-host pages.
const cardSource = readFileSync(resolve(process.cwd(), 'src/components/AvailabilityCard.astro'), 'utf8').split('---').slice(2).join('---').trim();
const cardOpen = cardSource.match(/^<section[^>]*>/)?.[0];
const cardPhrase = cardSource.match(/a few clients at a time/)?.[0];
if (!cardOpen || !cardPhrase) fail('could not read the AvailabilityCard fingerprint from src/components/AvailabilityCard.astro');
for (const file of pages) {
  const rel = file.slice(dist.length + 1);
  const html = readFileSync(file, 'utf8');
  if (OWN_HOST[rel] || isAiPath(pathOf(rel)) || /http-equiv="refresh"/i.test(html)) continue;
  if (cardOpen && html.includes(cardOpen)) fail(`${rel}: a portfolio page contains the AvailabilityCard markup`);
  if (cardPhrase && html.includes(cardPhrase)) fail(`${rel}: a portfolio page contains the AvailabilityCard text`);
}
// The home, about and contact pages are checked whole, <title> and meta included.
for (const rel of ['index.html', 'about/index.html', 'contact/index.html']) {
  if (!existsSync(join(dist, rel))) {
    fail(`${rel}: missing`);
    continue;
  }
  const html = readFileSync(join(dist, rel), 'utf8').toLowerCase();
  for (const word of ['limited capacity', 'fractional', 'hire me', 'engagement']) {
    if (html.includes(word)) fail(`${rel}: contains "${word}"`);
  }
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
