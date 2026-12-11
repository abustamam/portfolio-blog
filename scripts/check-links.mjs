#!/usr/bin/env node
// Offline internal link checker for the built site.
// Usage: node scripts/check-links.mjs [distDir]   (default: dist)
// Scans every .html file in distDir, extracts href/src/srcset targets that are
// internal (root-relative or document-relative), and exits 1 if any does not
// resolve to a file. Absolute links to the site's own two origins are checked too: the path must exist
// and belong to that origin. No network calls: other external URLs are ignored.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve, relative, sep, posix } from 'node:path';
import { loadHosts } from './lib/hosts.mjs';

const { isAiPath, mainOrigin, aiOrigin } = loadHosts();
const dist = resolve(process.argv[2] ?? 'dist');
if (!existsSync(dist)) {
	console.error(`check-links: ${dist} does not exist. Run the build first.`);
	process.exit(2);
}

function walk(dir) {
	return readdirSync(dir).flatMap((name) => {
		const p = join(dir, name);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}

function resolves(urlPath) {
	const p = urlPath; // already decoded and normalised by normalise()
	const target = join(dist, p);
	if (!target.startsWith(dist)) return false;
	if (existsSync(target) && statSync(target).isFile()) return true;
	if (existsSync(join(target, 'index.html'))) return true;
	if (!p.endsWith('/') && existsSync(target + '.html')) return true;
	// The 404 page is dist/404.html and BaseHead emits its canonical as /404/. Accept that one self-reference only;
	// letting any trailing-slash path fall back to .html would hide real broken links.
	if (p === '/404/' && existsSync(join(dist, '404.html'))) return true;
	return false;
}

const attrRe = /\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const srcsetRe = /\ssrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
// Paths a server answers, not files in dist. Listed one by one so a typo in
// any other /api/... link still fails. /api/ai-quiz/whatsapp is a 302 from the
// ai-quiz-intake service (see docs/ai-quiz-setup.md).
const SERVER_ROUTES = new Set(['/api/ai-quiz/whatsapp']);

// Served on both hosts from the same directory (the shared-files locations of the AI server block in nginx.conf).
// Both hosts also answer / (the AI host redirects it to /ai-guides/).
const SHARED_FILES = /^\/(?:$|_astro\/|fonts\/|downloads\/|og\/|favicon\.ico$|favicon-32\.png$|apple-touch-icon\.png$|bustamam-favicon\.svg$|bustamam-technology-wordmark\.(svg|png)$|build-info\.json$)/;

// Root files the AI host answers from differently named files in dist (the exact-match locations in nginx.conf).
const AI_HOST_FILES = { '/sitemap.xml': '/ai-sitemap.xml', '/robots.txt': '/ai-robots.txt' };

const files = walk(dist).filter((f) => f.endsWith('.html'));
let checked = 0;
let skipped = 0;
const broken = [];
const crossHost = [];

// Decodes percent escapes, then resolves "." and ".." and doubled slashes, so every rule below sees the path
// the server will serve: /_astro/../ai-guides/ and /%61i-guides/ are both /ai-guides/.
function normalise(path) {
	let p;
	try {
		p = decodeURIComponent(path);
	} catch {
		p = path;
	}
	p = posix.normalize(p.replace(/\\/g, '/'));
	return p.startsWith('/') ? p : '/' + p;
}

function check(file, raw) {
	const url = raw.trim();
	if (!url || url.startsWith('#')) return;
	const pageUrl = '/' + relative(dist, file).split(sep).join('/');
	const servedPath = pageUrl.replace(/index\.html$/, '');
	let abs;
	let origin = null;
	if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) {
		// External, mailto:, data:, etc. are ignored; the site's own two origins are checked against dist.
		let u;
		try {
			u = new URL(url, 'https://x.invalid');
		} catch {
			return;
		}
		if (u.origin !== mainOrigin && u.origin !== aiOrigin) return;
		origin = u.origin;
		abs = normalise(u.pathname);
	} else {
		const clean = url.split('#')[0].split('?')[0];
		if (!clean) return;
		abs = normalise(clean.startsWith('/') ? clean : new URL(clean, 'http://x' + pageUrl).pathname);
	}
	checked++;
	if (SERVER_ROUTES.has(abs)) return;
	const host = origin ?? (isAiPath(servedPath) ? aiOrigin : mainOrigin);
	if (host === aiOrigin && AI_HOST_FILES[abs]) {
		if (!resolves(AI_HOST_FILES[abs])) broken.push({ page: pageUrl, link: url });
		return;
	}
	if (!SHARED_FILES.test(abs)) {
		if (origin === null) {
			// A link without an origin stays on the page's host. A link that crosses hosts must be absolute
			// (hrefFrom in src/consts/hosts.ts), or the other host answers it with a redirect.
			if (isAiPath(servedPath) !== isAiPath(abs)) crossHost.push({ page: servedPath, link: url });
		} else if ((origin === aiOrigin) !== isAiPath(abs)) {
			crossHost.push({ page: servedPath, link: url, wrongOrigin: true });
		}
	}
	if (!resolves(abs)) broken.push({ page: pageUrl, link: url });
}

for (const file of files) {
	const html = readFileSync(file, 'utf8');
	// Astro emits meta-refresh stubs for dynamic redirects (e.g. /blog/:slug, which
	// is a pattern, not a real URL). Skip them; they contain no authored links.
	if (html.startsWith('<!doctype html><title>Redirecting to:')) {
		skipped++;
		continue;
	}
	for (const m of html.matchAll(attrRe)) check(file, m[1] ?? m[2] ?? '');
	for (const m of html.matchAll(srcsetRe)) {
		for (const part of (m[1] ?? m[2] ?? '').split(',')) check(file, part.trim().split(/\s+/)[0] ?? '');
	}
}

console.log(`check-links: ${files.length - skipped} pages scanned (${skipped} redirect stubs skipped), ${checked} internal links checked, ${broken.length} broken, ${crossHost.length} crossing hosts`);
for (const b of broken) console.error(`  BROKEN ${b.link}  (on ${b.page})`);
for (const b of crossHost) console.error(b.wrongOrigin ? `  CROSS-HOST ${b.link}  (on ${b.page}; the path belongs to the other host)` : `  CROSS-HOST ${b.link}  (on ${b.page}; link to the other host with an absolute URL)`);
process.exit(broken.length || crossHost.length ? 1 : 0);
