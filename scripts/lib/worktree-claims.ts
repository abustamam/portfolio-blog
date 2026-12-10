import { extractIssueNumbersFromRef, type IssueClaim } from "./issue-batching";

/**
 * Claims held by the live worktrees in `git worktree list --porcelain` output.
 *
 * Records are blank-line separated. A record carrying a `prunable` line is a
 * worktree whose directory was deleted without `git worktree remove`; it holds
 * nothing, so its branch must not claim the issue (#233). Such records are
 * returned in `stale` so the planner can say so instead of hiding them.
 */
export function parseWorktreeClaims(porcelain: string): {
	claims: IssueClaim[];
	stale: string[];
} {
	const claims: IssueClaim[] = [];
	const stale: string[] = [];

	for (const record of porcelain.split(/\r?\n\r?\n/)) {
		const lines = record.split(/\r?\n/);
		const branch = lines.find((l) => l.startsWith("branch "));
		if (!branch) continue;
		const ref = branch.slice("branch ".length).replace(/^refs\/heads\//, "");
		if (lines.some((l) => l === "prunable" || l.startsWith("prunable "))) {
			stale.push(ref);
			continue;
		}
		for (const issue of extractIssueNumbersFromRef(ref)) {
			claims.push({ issue, source: `worktree ${ref}` });
		}
	}
	return { claims, stale };
}
