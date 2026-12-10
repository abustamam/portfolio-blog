import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { canonicalPath, canonicalPaths, conflictSurface } from "./canonical-paths";
import { planBatches } from "./issue-batching";

let root: string;

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "canon-"));
	mkdirSync(join(root, ".agents/skills/triage"), { recursive: true });
	mkdirSync(join(root, ".claude/skills"), { recursive: true });
	writeFileSync(join(root, ".agents/skills/triage/SKILL.md"), "x");
	symlinkSync("../../.agents/skills/triage", join(root, ".claude/skills/triage"));
	writeFileSync(join(root, "CLAUDE.md"), "x");
	symlinkSync("CLAUDE.md", join(root, "AGENTS.md"));
});
afterAll(() => rmSync(root, { recursive: true }));

describe("canonicalPath", () => {
	test("a file under a symlinked directory resolves to its target", () => {
		expect(canonicalPath(".claude/skills/triage/SKILL.md", root)).toBe(
			".agents/skills/triage/SKILL.md",
		);
	});
	test("a symlinked file resolves to its target", () => {
		expect(canonicalPath("AGENTS.md", root)).toBe("CLAUDE.md");
	});
	test("a plain path and a missing path are unchanged", () => {
		expect(canonicalPath("CLAUDE.md", root)).toBe("CLAUDE.md");
		expect(canonicalPath("nope/x.md", root)).toBe("nope/x.md");
	});
	test("two spellings of one file collapse to one", () => {
		expect(
			canonicalPaths(
				[".claude/skills/triage/SKILL.md", ".agents/skills/triage/SKILL.md"],
				root,
			),
		).toEqual([".agents/skills/triage/SKILL.md"]);
	});
});

describe("conflict detection through a symlink", () => {
	const cited = [
		[".claude/skills/triage/SKILL.md"],
		[".agents/skills/triage/SKILL.md"],
	];
	const plan = (resolve: boolean) =>
		planBatches(
			cited.map((paths, n) => ({
				number: n + 1,
				paths: resolve ? canonicalPaths(paths, root) : paths,
				blockedBy: [],
				migration: false,
				priority: false,
			})),
			new Map(),
		);
	test("control: unresolved spellings share a wave (the bug)", () => {
		expect(plan(false).batches.some((w) => w.length === 2)).toBe(true);
	});
	test("resolved spellings never share a wave", () => {
		expect(plan(true).batches.every((w) => w.length < 2)).toBe(true);
	});
});

describe("conflictSurface, the mapping batch-issues.ts calls", () => {
	const exists = (p: string) => p !== "nope/x.md";
	const surface = (cited: string[]) => conflictSurface(cited, exists, root);
	test("two issues citing one file by two spellings never share a wave", () => {
		const issues = [
			[".claude/skills/triage/SKILL.md"],
			[".agents/skills/triage/SKILL.md"],
		].map((cited, n) => ({
			number: n + 1,
			paths: surface(cited).paths,
			blockedBy: [],
			migration: false,
			priority: false,
		}));
		const { batches } = planBatches(issues, new Map());
		expect(batches.every((w) => w.length < 2)).toBe(true);
	});
	test("a missing path is reported as cited and kept off the surface", () => {
		expect(surface(["nope/x.md", "AGENTS.md"])).toEqual({
			paths: ["CLAUDE.md"],
			missing: ["nope/x.md"],
		});
	});
});
