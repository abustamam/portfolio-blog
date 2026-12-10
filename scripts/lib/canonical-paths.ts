import { realpathSync } from "node:fs";
import { join, relative } from "node:path";

import { splitCitations } from "./issue-batching";

/**
 * The repo-relative path a cited path really points at, with every symlink
 * resolved. `.claude/skills/triage/SKILL.md` and `.agents/skills/triage/SKILL.md`
 * are one file; compared as strings they look disjoint, and `batch:issues` would
 * put both issues in one parallel wave. A path that cannot be resolved (missing,
 * or outside `root`) comes back unchanged.
 */
export function canonicalPath(path: string, root: string): string {
	try {
		const rel = relative(realpathSync(root), realpathSync(join(root, path)));
		return rel === "" || rel.startsWith("..") ? path : rel;
	} catch {
		return path;
	}
}

/** `canonicalPath` over a list, first-seen order, duplicates dropped. */
export function canonicalPaths(paths: readonly string[], root: string): string[] {
	return [...new Set(paths.map((p) => canonicalPath(p, root)))];
}

/**
 * One issue's citations as `batch:issues` plans them: the existence filter
 * first (missing paths are reported as cited, not canonicalised), then symlinks
 * resolved on what is present so the conflict surface names each real file once.
 */
export function conflictSurface(
	cited: readonly string[],
	exists: (path: string) => boolean,
	root: string,
): { paths: string[]; missing: string[] } {
	const { present, missing } = splitCitations(cited, exists);
	return { paths: canonicalPaths(present, root), missing };
}
