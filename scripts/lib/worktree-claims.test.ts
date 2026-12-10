import { describe, expect, test } from "bun:test";
import { parseWorktreeClaims } from "./worktree-claims";

describe("parseWorktreeClaims", () => {
	test("a live worktree claims its issue", () => {
		const out =
			"worktree /r\nHEAD abc\nbranch refs/heads/main\n\n" +
			"worktree /r/.claude/worktrees/a\nHEAD def\nbranch refs/heads/feat/checker-9001\n";
		const { claims, stale } = parseWorktreeClaims(out);
		expect(claims).toEqual([
			{ issue: 9001, source: "worktree feat/checker-9001" },
		]);
		expect(stale).toEqual([]);
	});

	test("a prunable worktree claims nothing and is reported stale", () => {
		const out =
			"worktree /r\nHEAD abc\nbranch refs/heads/main\n\n" +
			"worktree /gone\nHEAD def\nbranch refs/heads/feat/checker-9001\n" +
			"prunable gitdir file points to non-existent location\n\n" +
			"worktree /r/.claude/worktrees/b\nHEAD 123\nbranch refs/heads/feat/other-9002\n";
		const { claims, stale } = parseWorktreeClaims(out);
		expect(claims.map((c) => c.issue)).toEqual([9002]);
		expect(stale).toEqual(["feat/checker-9001"]);
	});

	test("a bare `prunable` line (no reason) is also stale", () => {
		const out = "worktree /gone\nHEAD d\nbranch refs/heads/feat/x-5\nprunable\n";
		expect(parseWorktreeClaims(out).claims).toEqual([]);
	});

	test("a detached worktree has no branch and claims nothing", () => {
		expect(parseWorktreeClaims("worktree /d\nHEAD d\ndetached\n").claims).toEqual([]);
	});
});
