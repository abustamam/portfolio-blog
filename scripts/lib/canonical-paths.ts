import { realpathSync } from "node:fs";
import { relative } from "node:path";

/**
 * The repo-relative path a cited path really points at, with every symlink
 * resolved. `.claude/skills/triage/SKILL.md` and `.agents/skills/triage/SKILL.md`
 * are one file; compared as strings they look disjoint, and `batch:issues` would
 * put both issues in one parallel wave. A path that cannot be resolved (missing,
 * or outside `root`) comes back unchanged.
 */
export function canonicalPath(path: string, root: string): string {
	try {
		const rel = relative(realpathSync(root), realpathSync(`${root}/${path}`));
		return rel === "" || rel.startsWith("..") ? path : rel;
	} catch {
		return path;
	}
}

/** `canonicalPath` over a list, first-seen order, duplicates dropped. */
export function canonicalPaths(paths: readonly string[], root: string): string[] {
	return [...new Set(paths.map((p) => canonicalPath(p, root)))];
}
