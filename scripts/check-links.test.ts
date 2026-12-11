import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "bun:test";

const REPO = resolve(__dirname, "..");
const SCRIPT = join(REPO, "scripts", "check-links.mjs");
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function run(pages: Record<string, string>) {
	const dist = mkdtempSync(join(tmpdir(), "check-links-"));
	dirs.push(dist);
	for (const [rel, body] of Object.entries(pages)) {
		mkdirSync(dirname(join(dist, rel)), { recursive: true });
		writeFileSync(join(dist, rel), body);
	}
	return spawnSync("node", [SCRIPT, dist], { cwd: REPO, encoding: "utf8" });
}
const page = (...links: string[]) => `<html>${links.map((l) => `<a href="${l}">x</a>`).join("")}</html>`;
const SITE = { "work/index.html": page(), "ai-guides/index.html": page(), "_astro/a.css": "a{}", "index.html": page() };

// protects=a root-relative link from one host's page to the other host's path is caught, from the page's own path;
// fails_when=the script passes a link from an AI page to /work (or from a portfolio page to /ai-guides/), or fails a same-host or shared-file link;
// no_claim=does not check whether the target page has the right content or that a link to another site works
describe("check-links cross-host rule", () => {
	it("fails an AI page linking root-relative to a portfolio path", () => {
		const r = run({ ...SITE, "consulting/index.html": page("/work/"), });
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("CROSS-HOST /work/  (on /consulting/");
	});
	it("fails a portfolio page linking root-relative to an AI path", () => {
		const r = run({ ...SITE, "about/index.html": page("/ai-guides/") });
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("CROSS-HOST /ai-guides/  (on /about/");
	});
	it("passes same-host links, the shared root and shared files, and absolute cross-host links", () => {
		const r = run({
			...SITE,
			"consulting/index.html": page("/ai-guides/", "/", "/_astro/a.css", "https://bustamam.tech/work/"),
			"about/index.html": page("/work/", "/", "/_astro/a.css", "https://ai.bustamam.tech/ai-guides/"),
		});
		expect(r.stderr).toBe("");
		expect(r.status).toBe(0);
	});
});

// protects=a link is classified by the path the server will serve, not the string written in the HTML, and absolute links to the site's own origins are checked;
// fails_when=a dot-segment, percent-escape or relative link hides a cross-host link, or an absolute own-origin link is missing from dist or on the wrong origin;
// no_claim=does not check links to other sites
describe("check-links normalises before it classifies", () => {
	it("fails /_astro/../ai-guides/ on a portfolio page", () => {
		const r = run({ ...SITE, "about/index.html": page("/_astro/../ai-guides/") });
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("CROSS-HOST /_astro/../ai-guides/  (on /about/");
	});
	it("fails /%61i-guides/ on a portfolio page", () => {
		const r = run({ ...SITE, "about/index.html": page("/%61i-guides/") });
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("CROSS-HOST /%61i-guides/");
	});
	it("fails /consulting/../work/ on an AI page", () => {
		const r = run({ ...SITE, "ai-guides/x/index.html": page("/consulting/../work/") });
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("CROSS-HOST /consulting/../work/");
	});
	it("fails a document-relative link that crosses hosts", () => {
		const r = run({ ...SITE, "consulting/index.html": page("../work/") });
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("CROSS-HOST ../work/");
	});
	it("fails an absolute own-origin link whose path is not in dist", () => {
		const r = run({ ...SITE, "about/index.html": page("https://ai.bustamam.tech/ai-guides/missing/") });
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("BROKEN https://ai.bustamam.tech/ai-guides/missing/");
	});
	it("fails an absolute link to a path on the wrong origin", () => {
		const r = run({ ...SITE, "about/index.html": page("https://bustamam.tech/ai-guides/", "https://ai.bustamam.tech/work/") });
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("CROSS-HOST https://bustamam.tech/ai-guides/");
		expect(r.stderr).toContain("CROSS-HOST https://ai.bustamam.tech/work/");
	});
	it("still passes a dot-segment that stays on the same host", () => {
		const r = run({ ...SITE, "about/index.html": page("/work/../work/", "/_astro/../_astro/a.css") });
		expect(r.stderr).toBe("");
		expect(r.status).toBe(0);
	});
	it("resolves the AI host's /sitemap.xml and /robots.txt to its own files", () => {
		const r = run({ ...SITE, "ai-sitemap.xml": "<x/>", "ai-robots.txt": "x", "consulting/index.html": page("https://ai.bustamam.tech/sitemap.xml", "/robots.txt") });
		expect(r.stderr).toBe("");
		expect(r.status).toBe(0);
	});
	it("does not let a portfolio page link to a /sitemap.xml that dist lacks", () => {
		const r = run({ ...SITE, "ai-sitemap.xml": "<x/>", "about/index.html": page("/sitemap.xml") });
		expect(r.status).toBe(1);
	});
});

// protects=the 404 page's own canonical (/404/) resolves to dist/404.html, and nothing else gets a trailing-slash .html fallback;
// fails_when=/404/ is reported broken while dist/404.html exists, or /about/ passes with only dist/about.html;
// no_claim=does not check the 404 page's content or how nginx serves it
describe("check-links 404 self-reference", () => {
	it("passes /404/ when dist/404.html exists", () => {
		const r = run({ ...SITE, "404.html": page("https://bustamam.tech/404/") });
		expect(r.stderr).toBe("");
		expect(r.status).toBe(0);
	});
	it("still fails a trailing-slash link that only has a .html file", () => {
		const r = run({ ...SITE, "about.html": page(), "work/index.html": page("/about/") });
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("BROKEN /about/");
	});
});
