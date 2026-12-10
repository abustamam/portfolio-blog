import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "bun:test";

const REPO = resolve(__dirname, "..");
const SCRIPT = join(REPO, "scripts", "build-ai-sitemap.mjs");
const root = mkdtempSync(join(tmpdir(), "ai-sitemap-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const HOSTS = join(root, "hosts.ts");
writeFileSync(
	HOSTS,
	"export const AI_ORIGIN = 'https://ai.example.test';\nexport const AI_PREFIXES = ['/ai-guides', '/consulting'];\n",
);

function page(dist: string, path: string, head = "") {
	const file = join(dist, path, "index.html");
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, `<!doctype html><html><head><title>x</title>${head}</head><body></body></html>`);
}

function run(dist: string) {
	return spawnSync("node", [SCRIPT, dist, HOSTS], { encoding: "utf8" });
}

// protects=the AI sitemap lists exactly the indexable AI-prefixed pages, sorted, on the AI origin;
// fails_when=a non-AI page or a noindex page is listed, or an AI page is missing, or the order is not sorted;
// no_claim=nothing about the built site's real pages; this is a fixture dist
describe("build-ai-sitemap", () => {
	it("lists AI pages sorted, and skips a noindex AI page and a non-AI page", () => {
		const dist = join(root, "ok");
		page(dist, "ai-guides/prompt");
		page(dist, "ai-guides");
		page(dist, "consulting", '<meta name="robots" content="noindex">');
		page(dist, "writing/post");
		const r = run(dist);
		expect(r.status).toBe(0);
		const xml = readFileSync(join(dist, "ai-sitemap.xml"), "utf8");
		const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
		expect(locs).toEqual(["https://ai.example.test/ai-guides/", "https://ai.example.test/ai-guides/prompt/"]);
	});

	// protects=a build that produced no AI page cannot ship an empty sitemap;
	// fails_when=an empty dist exits 0 or writes the file;
	// no_claim=says nothing about a dist with pages
	it("exits non-zero on an empty dist", () => {
		const dist = join(root, "empty");
		mkdirSync(dist, { recursive: true });
		const r = run(dist);
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("0 indexable pages");
	});

	// protects=a noindex-only AI section counts as zero pages;
	// fails_when=the script lists a noindex page when it is the only one;
	// no_claim=none beyond the fixture
	it("exits non-zero when every AI page is noindex", () => {
		const dist = join(root, "all-noindex");
		page(dist, "consulting", '<meta name="robots" content="noindex">');
		expect(run(dist).status).toBe(1);
	});

	// protects=an AI_PREFIXES entry inside a comment is not walked, as in scripts/check-hosts.mjs;
	// fails_when=a commented-out prefix's pages appear in the sitemap;
	// no_claim=does not cover the other hosts.ts shapes check-hosts rejects
	it("ignores a commented-out prefix", () => {
		const hosts = join(root, "commented-hosts.ts");
		writeFileSync(
			hosts,
			"export const AI_ORIGIN = 'https://ai.example.test';\nexport const AI_PREFIXES = [\n  '/ai-guides',\n  // '/old-line',\n  /* '/old-block', */\n];\n",
		);
		const dist = join(root, "commented");
		page(dist, "ai-guides");
		page(dist, "old-line");
		page(dist, "old-block");
		const r = spawnSync("node", [SCRIPT, dist, hosts], { encoding: "utf8" });
		expect(r.status).toBe(0);
		const xml = readFileSync(join(dist, "ai-sitemap.xml"), "utf8");
		const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
		expect(locs).toEqual(["https://ai.example.test/ai-guides/"]);
	});
});
