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
// no_claim=does not check absolute links or whether the target page has the right content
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
