import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "bun:test";

const REPO = resolve(__dirname, "..");
const SCRIPT = join(REPO, "scripts", "check-hosts.mjs");
const dir = mkdtempSync(join(tmpdir(), "check-hosts-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const CONF = `server {
  # hosts:ai-prefixes
  location ~ ^/(ai-guides|new-ai)(/|$) {
  }
}
`;

function run(array: string, tail = "") {
	const conf = join(dir, "nginx.conf");
	const src = join(dir, "hosts.ts");
	writeFileSync(conf, CONF);
	writeFileSync(src, `export const AI_PREFIXES = [${array}]${tail};\n`);
	return spawnSync("node", [SCRIPT, conf, src], { encoding: "utf8" });
}

describe("check-hosts AI_PREFIXES parsing", () => {
	it("passes when the literals match nginx", () => {
		expect(run("'/ai-guides', '/new-ai',").status).toBe(0);
	});
	it("fails on a mismatch", () => {
		expect(run("'/ai-guides'").status).toBe(1);
	});
	it("exits 2 on a spread element", () => {
		const r = run("'/ai-guides', ...EXTRA_PREFIXES");
		expect(r.status).toBe(2);
		expect(r.stderr).toContain("...EXTRA_PREFIXES");
	});
	it("exits 2 on an identifier element", () => {
		expect(run("'/ai-guides', '/new-ai', NEW").status).toBe(2);
	});
	it("exits 2 on a call element", () => {
		expect(run("'/ai-guides', '/new-ai', prefix('x')").status).toBe(2);
	});
	it("exits 2 on code after the closing bracket", () => {
		const r = run("'/ai-guides', '/new-ai'", ".concat(EXTRA)");
		expect(r.status).toBe(2);
		expect(r.stderr).toContain(".concat(EXTRA)");
	});
	it("accepts as const after the bracket", () => {
		expect(run("'/ai-guides', '/new-ai'", " as const").status).toBe(0);
	});
	it("ignores comments", () => {
		expect(run("'/ai-guides', // a\n /* b */ '/new-ai'").status).toBe(0);
	});
});
