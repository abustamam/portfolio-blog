/**
 * Groups open issues into waves that parallel agents can take without
 * colliding.
 *
 * Ported on 2026-12-09 from tm-scheduler (`src/lib/issue-batching.ts` at
 * e1632ca), which ported it from the `metadata` repo. The motivating failure
 * there was two sessions independently building the same fix because the
 * batches had been grouped by THEME. Theme correlates almost perfectly with
 * files, which is the worst property for parallel work.
 *
 * The unit that makes a batch reviewable is not the unit that makes it
 * parallelisable. This computes the second one, from the file paths the issue
 * bodies cite.
 *
 * What changed in the port is this repo's shape and nothing else: the cited
 * roots, extensions and root files, bracketed Astro route filenames, the
 * extensionless `Dockerfile` / `Caddyfile` branch, the import resolver (no
 * path alias here) and the migrations path. The planning, dependency and
 * claim logic is upstream's, unchanged. Issue numbers (`#973`, `#504` and so
 * on) and MEASURED figures in the comments below are tm-scheduler's unless
 * they carry a 2026-12 date.
 *
 * Pure: `scripts/batch-issues.ts` supplies the issues and the fan-in map, so
 * everything here is reachable from `bun test scripts`.
 */

import { join, normalize } from "node:path";

export type IssueFiles = {
	number: number;
	/** Repo-relative paths the issue body names. */
	paths: string[];
	/**
	 * Issue numbers that must land before this one, from `extractDependencies`.
	 * File-disjointness cannot see these: two issues can touch entirely
	 * different files and still be order-dependent.
	 */
	blockedBy?: number[];
	/**
	 * True when landing this issue writes a Drizzle migration, from
	 * `isMigrationBearing`. Forces it serial regardless of fan-in — see
	 * `planBatches`.
	 */
	migration?: boolean;
	/**
	 * True when the maintainer has marked this issue as going first, from
	 * `isPriority`. A tie-break on ORDER only — it never moves an issue between
	 * the serial section and a wave, and never overrides a dependency. See
	 * `planBatches`.
	 */
	priority?: boolean;
};

/** A dependency the plan could not honour. Reported, never silently reordered. */
export type DependencyWarning = {
	/** The issue that is scheduled too early. */
	issue: number;
	/** The issue it says must land first. */
	blocker: number;
	/**
	 * `before` — scheduled strictly earlier than its blocker.
	 * `parallel` — same wave, so two agents would work it simultaneously.
	 * `cycle` — the two claim to block each other; neither was reordered.
	 */
	kind: "before" | "parallel" | "cycle";
};

export type BatchPlan = {
	/**
	 * Run these first, one at a time, merging between: each touches a file that
	 * much of the repo imports, so its blast radius is not confined to its own
	 * diff.
	 */
	serial: number[];
	/** Each inner array is one wave of agents. No two share a file. */
	batches: number[][];
	/**
	 * Cited no files, so disjointness cannot be established. Held back rather
	 * than guessed at — and worth reading as "these issues need a path".
	 */
	unknown: number[];
	/**
	 * Dependencies the plan could not satisfy by reordering. Empty is the
	 * normal case; a non-empty list means the printed order is wrong and a
	 * human has to sequence those by hand.
	 */
	warnings: DependencyWarning[];
};

export type BatchOptions = {
	/**
	 * Imports-from-elsewhere count above which a file counts as shared
	 * infrastructure. 10 is upstream's number, kept. MEASURED here 2026-12-09
	 * (commit 7cbea43): 7 files reach it, led by `src/layouts/BaseLayout.astro`
	 * at 19 importers and `src/components/guides/Term.astro` at 18; the next
	 * file down has 9. Not yet measured against a real `ready-for-agent`
	 * backlog, because there was none on that date.
	 */
	fanInThreshold?: number;
	/** Cap on agents per wave. */
	maxBatchSize?: number;
};

/**
 * The two tuning numbers, exported so the CLI does not restate them.
 *
 * They were duplicated as bare literals in `scripts/batch-issues.ts`'s flag
 * defaults, which is the exact shape CLAUDE.md's coverage-traps section warns
 * about: a constant that lives in two files drifts silently, and the symptom
 * here would be the CLI serialising a different set than the library's own
 * default would. The CLI now passes a flag's value only when the flag was
 * given, so these stay the single source of truth.
 */
export const DEFAULT_FAN_IN_THRESHOLD = 10;
export const DEFAULT_MAX_BATCH_SIZE = 4;

/**
 * Top-level directories a cited path may live under.
 *
 * `scripts/batch-issues.ts` walks exactly these to decide whether a cited path
 * still exists, so a root missing here is a root whose citations are silently
 * discarded rather than rejected.
 *
 * `docs` is here because documentation is a conflict surface like any other:
 * two agents editing `docs/agents/issue-tracker.md` at once collide exactly
 * like two editing a component. It is safe to widen because the fan-in graph
 * is filtered separately: `scripts/batch-issues.ts` builds it from
 * `IMPORT_SOURCE_RE` only, so a `.md` path joins the citable set without
 * joining the import graph.
 *
 * This list is this repo's tracked top-level directories (ported from
 * tm-scheduler 2026-12-09, whose list was `src`, `drizzle`, `extension` and
 * so on). `services` holds the intake services and the numbered SQL
 * migrations `isMigrationBearing` reads; `kits` the downloadable kits; `tests`
 * the Playwright specs, which a content change usually edits too. `.claude`,
 * `.agents` and `.github` are where the project skills, the vendored skills
 * and `ci.yml` live. A cited path under a root missing here is not rejected
 * but DROPPED, so a new top-level directory must be added here. A dotted root
 * cannot use the `\b` the others lead with (a `.` is not a word character), so
 * `CITED_UNDER_ROOT` bounds those separately.
 */
export const CITED_ROOTS = [
	"src",
	"scripts",
	"services",
	"kits",
	"tests",
	"docs",
	"design",
	"notes",
	"plans",
	"public",
	".claude",
	".agents",
	".github",
] as const;

/**
 * Directories under a root the walk must NOT descend into, and whose files are
 * never citable.
 *
 * `.claude/worktrees/` holds every parallel agent's full checkout. Walking it
 * would not merely be slow: each copy's `src/**` passes the extension filter
 * and joins the FAN-IN graph, so every file's importer count is multiplied by
 * the number of live worktrees and ordinary files cross the shared-helper
 * threshold into SERIAL. Rejected in `isCitablePath` as well as pruned from the
 * walk, so the two halves still cannot disagree.
 */
export const UNCITABLE_DIRS = [".claude/worktrees"] as const;

/**
 * Extensions a cited path may end in.
 *
 * Longest-first, and it matters: the alternation is tried in order, so `ts`
 * ahead of `tsx` would consume the first two characters of `.tsx` and then
 * fail its trailing word boundary. `sql` and `sh` share a first character but
 * neither prefixes the other, so their order is free. The constraint is pinned
 * by a test rather than by memory, because the symptom of breaking it is a
 * silently unbatchable issue and not an error. `json` ahead of `js` is the live
 * case of it.
 *
 * `astro`, `mdx`, `mjs`, `jsx` and `jsonc` are this repo's additions: pages
 * and guides are `.astro` and `.mdx`, the build and check scripts are `.mjs`.
 * Each sits ahead of the shorter extension it starts with: `mdx` before `md`,
 * `jsonc` before `json`, and `json` and `jsx` before `js`.
 * The image, data and script extensions (`png`, `svg`, `csv`, `log`, `py`,
 * `ps1`, and so on) are here because an issue's `## Files` names social cards, kit
 * data and the scrub scripts as change targets. A root whose files no
 * extension matches is a root in name only.
 */
export const CITED_EXTENSIONS = [
	"astro",
	"tsx",
	"ts",
	"sql",
	"sh",
	"svg",
	"cjs",
	"css",
	"csv",
	"log",
	"mdx",
	"mjs",
	"md",
	"jsonc",
	"json",
	"jsx",
	"js",
	"yaml",
	"yml",
	"html",
	"jpeg",
	"jpg",
	"png",
	"ps1",
	"py",
	"pdf",
] as const;

/**
 * Files at the repo root that a cited path may name.
 *
 * The root-and-extension model above cannot express "a specific file at the
 * repo root": every path it matches begins with a directory and a slash, so
 * `CLAUDE.md` would match nothing and be invisible to the conflict graph. That
 * is the worst file in this repo to be blind to — it is the highest-traffic
 * non-source file here, it is edited constantly by exactly the parallel agents
 * this tool exists to keep apart, and it is long enough that two concurrent
 * edits to different sections still conflict.
 *
 * An allowlist rather than a bare `name.ext` pattern at the root. A pattern
 * rejects nothing, so "see package.json" in an issue that merely mentions it
 * becomes a citation, and a phantom path costs a wave.
 *
 * The list is this repo's tracked root files that an issue changes: the agent
 * instructions, the site, test and TypeScript configs, and the two files the
 * production container is built from (`Dockerfile`, `nginx.conf`). `bun.lock`
 * is deliberately NOT here: any dependency change rewrites it, an issue cites
 * `package.json` for that, and listing the lockfile would only add a second
 * name for the same collision.
 *
 * `.github/workflows/ci.yml` is not here because it needs no allowlisting:
 * `.github` is a root in `CITED_ROOTS`, and the walk descends into each root
 * by name, so its leading-`.` skip only applies to entries INSIDE a root.
 */
export const CITED_ROOT_FILES = [
	"CLAUDE.md",
	"AGENTS.md",
	"CODING_STANDARDS.md",
	"README.md",
	"vision.md",
	"package.json",
	"tsconfig.json",
	"astro.config.mjs",
	"playwright.config.ts",
	"nginx.conf",
	"Dockerfile",
	"skills-lock.json",
	".gitignore",
] as const;

const escapeLiteral = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * What `\b` means ahead of a word character, for a pattern that starts with a
 * `.`: the previous character is not a word character. `\b` itself cannot say
 * it there, because between a space and a `.` there is no word boundary at
 * all, so `\b.claude/…` matches nothing in ordinary prose.
 */
const NOT_AFTER_WORD = "(?<![A-Za-z0-9_])";

/**
 * The end of a cited path: no further path character, and no dot that starts
 * another extension. A plain `\b` stopped at the dot, so `src/foo.js.map`
 * was read as `src/foo.js` once `js` was citable — a citation of a DIFFERENT
 * file. A dot followed by a space or the end is a full stop and is allowed, so
 * "edit `.githooks/pre-commit`." keeps its cite.
 */
const ENDS_PATH = "(?![A-Za-z0-9_/$-]|\\.[A-Za-z0-9])";

/**
 * A root directory, then anything under it: `src/lib/dcp.ts`.
 *
 * `[`, `]` and `$` are in the character class, and the brackets are NOT
 * optional here. Astro encodes a route's params in the FILENAME, so this repo
 * has `src/pages/ai-guides/[...slug].astro` and four more like it (MEASURED
 * 2026-12-09: 5 tracked files with a bracket in the name). tm-scheduler, where
 * this was ported from, needed `$` for the same reason (TanStack route files)
 * and found the failure silent and doubled: `extractPaths` cannot read such a
 * path out of an issue body, so an issue whose whole change set is one route
 * cites nothing and is never planned; and the walk in
 * `scripts/batch-issues.ts` filters through `isCitablePath`, so those files
 * drop out of the FAN-IN graph too and stop counting as importers.
 *
 * A `]` that closes a Markdown link's text (`[src/x.ts](url)`) is not read as
 * part of the path: the match must still end in an extension, so it backs off
 * to `src/x.ts`.
 *
 * The trailing `-` stays last so it stays literal.
 */
const PATH_CHARS = "[A-Za-z0-9_./$\\[\\]-]";
const WORD_ROOTS = CITED_ROOTS.filter((r) => !r.startsWith("."));
const DOT_ROOTS = CITED_ROOTS.filter((r) => r.startsWith("."));
const CITED_UNDER_ROOT =
	`(?:\\b(?:${WORD_ROOTS.join("|")})` +
	`|${NOT_AFTER_WORD}(?:${DOT_ROOTS.map(escapeLiteral).join("|")}))` +
	`/${PATH_CHARS}+` +
	`\\.(?:${CITED_EXTENSIONS.join("|")})${ENDS_PATH}`;

/**
 * Files under a root that have no extension: `services/ai-quiz-intake/Dockerfile`.
 * The root-and-extension shape above cannot name one, so without this branch
 * every service's container definition would be invisible to the plan.
 *
 * An allowlist of names, for the reason `CITED_ROOT_FILES` is one: a bare
 * `dir/word` pattern would read prose such as `services/intake` as a file.
 * (tm-scheduler's version of this branch named git hooks under `.githooks/`;
 * this repo has none.)
 *
 * `ENDS_PATH` refuses a dot only when an extension-ish character follows it,
 * so `services/x/Dockerfile.dev` is not read as `services/x/Dockerfile`, while
 * the full stop ending "edit `services/x/Dockerfile`." does not cost the cite.
 */
export const CITED_BARE_NAMES = ["Dockerfile", "Caddyfile"] as const;
const CITED_BARE =
	`(?:\\b(?:${WORD_ROOTS.join("|")})` +
	`|${NOT_AFTER_WORD}(?:${DOT_ROOTS.map(escapeLiteral).join("|")}))` +
	`/(?:[A-Za-z0-9_.$\\[\\]-]+/)*` +
	`(?:${CITED_BARE_NAMES.join("|")})${ENDS_PATH}`;

/**
 * One of the allowlisted root files and nothing else: `CLAUDE.md`.
 *
 * Bounded by explicit lookarounds rather than by `\b`, because `\b` is
 * satisfied by a `/`. With word boundaries this branch would read `CLAUDE.md`
 * out of `.github/CLAUDE.md` and `README.md` out of `docs/README.md` —
 * promoting a string that names a *different* file into a citation of the root
 * one.
 *
 * That is the more dangerous half. An invented path is dropped by
 * `splitCitations` because the tree does not have it, so an issue whose only
 * citation was invented is not merely mis-batched: it is reported under CITED
 * PATHS ARE MISSING HERE and told to `git pull`, and never planned at all.
 *
 * The tail also refuses a dot that starts another extension, as `ENDS_PATH`
 * does. `Dockerfile` is on the allowlist here, and without that `Dockerfile.dev`
 * was read as a citation of `Dockerfile` (caught by the unrecognised-entries
 * test when this was ported, 2026-12-09).
 */
const CITED_ROOT_FILE =
	`(?<![A-Za-z0-9_./-])` +
	`(?:${CITED_ROOT_FILES.map(escapeLiteral).join("|")})` +
	`(?![A-Za-z0-9_/-]|\\.[A-Za-z0-9])`;

/**
 * The three shapes, as one alternation.
 *
 * Wrapped in a group, which is load-bearing: `|` binds looser than everything
 * around it, so an unwrapped alternation would attach the `^` of `CITED_WHOLE`
 * to the first branch only and its `$` to the last — and `isCitablePath` would
 * start accepting `some junk CLAUDE.md`, which the walk feeds straight into
 * the existence check.
 */
const CITED_PATH = `(?:${CITED_UNDER_ROOT}|${CITED_BARE}|${CITED_ROOT_FILE})`;

/** Anywhere in prose, bounded on both sides. */
const CITED_IN_PROSE = new RegExp(CITED_PATH, "g");
/** The whole string and nothing else. */
const CITED_WHOLE = new RegExp(`^${CITED_PATH}$`);

/**
 * A `## Files` heading, at any level. Its body is the issue's change set.
 *
 * `## Files Reference` counts too (added in the port, 2026-12-09): that is the
 * heading gstack `/spec` writes above its file table, and `/spec` is this
 * pipeline's exit. Without it a spec-written issue fell back to the whole-body
 * read with nothing printed to say so.
 */
const FILES_HEADING = /^[ \t]*(#{1,6})[ \t]+Files(?:[ \t]+Reference)?[ \t]*$/;
/** Any ATX heading, captured so its level can be compared. */
const ANY_HEADING = /^[ \t]*(#{1,6})[ \t]+\S/;
/**
 * A fence opener, per CommonMark: indented 0-3 spaces, three or more of one
 * character. Four spaces is an indented code line, not a fence.
 */
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * A line-by-line fenced-block tracker. Headings inside a fence are not
 * headings, and dependency phrases inside one are quoted text.
 *
 * Tracks the opener's CHARACTER and LENGTH, because CommonMark closes a fence
 * only with the same character, at least as long, and nothing after it but
 * whitespace. A toggle on any fence-shaped line — what this replaced — flipped
 * on a `~~~` line INSIDE a ``` block and read everything after the block as
 * fenced: a real dependency below it vanished.
 *
 * `step` returns true when the line is fence content or a delimiter, i.e. not
 * prose. An unclosed fence runs to the end of the body, as GitHub renders it.
 */
function fenceTracker(): { step: (line: string) => boolean } {
	let open: { char: string; length: number } | null = null;
	return {
		step(line) {
			if (open !== null) {
				const close = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
				const run = close?.[1];
				if (run?.[0] === open.char && run.length >= open.length) open = null;
				return true;
			}
			const m = line.match(FENCE_OPEN);
			const run = m?.[1];
			if (!run) return false;
			// A backtick fence's info string may not contain a backtick — that
			// line is an inline code span, not a fence.
			if (run[0] === "`" && (m?.[2] ?? "").includes("`")) return false;
			open = { char: run[0] as string, length: run.length };
			return true;
		},
	};
}

/**
 * The lines under a `## Files` heading, or `null` if the body has none.
 *
 * Ends at the next heading of the same level or higher, so a `###` subsection
 * stays inside a `##` section. Fenced blocks are tracked because a `#` opening
 * a shell comment is not a heading, and treating one as a section boundary
 * would silently truncate the change set.
 */
/** CRLF and lone CR are line endings too; a trailing `\r` breaks heading and fence matching. */
const LINE_BREAK = /\r\n|\r|\n/;

function filesSection(body: string): string | null {
	const lines = body.split(LINE_BREAK);
	const fence = fenceTracker();
	let start = -1;
	let level = 0;

	for (const [i, line] of lines.entries()) {
		if (fence.step(line)) continue;

		if (start === -1) {
			const heading = line.match(FILES_HEADING);
			if (heading?.[1]) {
				start = i + 1;
				level = heading[1].length;
			}
			continue;
		}

		const next = line.match(ANY_HEADING);
		if (next?.[1] && next[1].length <= level)
			return lines.slice(start, i).join("\n");
	}

	return start === -1 ? null : lines.slice(start).join("\n");
}

/**
 * Repo-relative source paths an issue says it will change.
 *
 * Read from the issue's `## Files` section when it has one, and from the whole
 * body — code fences included — when it does not.
 *
 * The section is preferred because a body-wide read cannot tell a file an
 * issue *changes* from one it merely *mentions*. Upstream measured both
 * failure directions: an issue naming two files under a heading reading "Not
 * in scope" was serialised on both, and another serialised on a component it
 * only imports while the component it actually edits was absent from its path
 * set entirely — and a missing path is the dangerous half, since it lets two
 * issues that edit one file land in the same wave.
 *
 * A section naming no path yields to the body rather than returning nothing.
 * Honouring an empty section would drop the issue from the plan and report it
 * as citing no files, which is worse than the phantom paths this removes.
 */
export function extractPaths(body: string): string[] {
	const section = filesSection(body);
	// `isUncitableDir` filtered here as well as in `isCitablePath`, so the
	// extractor cannot emit a path the walk refuses to produce.
	const cited = (text: string) => [
		...new Set(
			(text.match(CITED_IN_PROSE) ?? []).filter((p) => !isUncitableDir(p)),
		),
	];

	const fromSection = section === null ? [] : cited(section);
	return (fromSection.length > 0 ? fromSection : cited(body)).sort();
}

/** Characters that wrap a path in Markdown or prose rather than belong to it. */
const PATH_WRAPPING = /^[`*_"'([<-]+|[`*_"')\]>,;:.!?]+$/g;
/** `dir/file`, `dir/`, or a file with a letters-only extension of 2-5. */
const PATH_SHAPED =
	/^(?:[A-Za-z0-9_.$[\]-]*\/[A-Za-z0-9_./$[\]-]*|[A-Za-z0-9_$-]{2,}(?:\.[A-Za-z0-9_$-]+)*\.[A-Za-z]{2,5})$/;

/**
 * Path-shaped entries in an issue's `## Files` section that `extractPaths`
 * did not read, so the batcher is not batching on them.
 *
 * `## Files` is the issue's own statement of its change set, so a path there
 * that the citation pattern cannot name is a conflict surface lost without a
 * word — #973 found `.claude/skills/…/SKILL.md` dropped exactly that way, from
 * a plan that printed the other three paths as if they were all of them.
 * Widening `CITED_ROOTS` fixed that root; this is what makes the NEXT one
 * visible (`Dockerfile.dev`, `tsconfig.json`, a directory named instead of a
 * file) rather than another silent drop.
 *
 * Only the `## Files` section is read. Across the whole body a path-shaped
 * token is as likely to be prose as a change target, and flagging prose is the
 * noise that teaches a reader to skip the line. An entry that CONTAINS a path
 * `extractPaths` did read (`./src/x.ts`, `src/x.ts:12`) is covered by it and
 * not reported, and neither is a URL. Two more shapes are skipped because
 * MEASURED against the open backlog (2026-09-26) they were all noise: a bare
 * filename that names a cited path's last segment ("`agenda.ts` is read, not
 * edited"), and a directory (`drizzle/` for "a new migration"), which cannot
 * be batched on whatever the pattern accepts and which the `migration` label
 * already covers.
 */
export function unrecognisedFilesEntries(body: string): string[] {
	const section = filesSection(body);
	if (section === null) return [];
	const cited = extractPaths(body);
	const out = new Set<string>();
	for (const raw of section.split(/\s+/)) {
		const token = raw.replace(PATH_WRAPPING, "");
		if (token === "" || token.includes("://")) continue;
		if (!PATH_SHAPED.test(token) || token.endsWith("/")) continue;
		if (cited.some((c) => token.includes(c) || c.endsWith(`/${token}`)))
			continue;
		out.add(token);
	}
	return [...out].sort();
}

/**
 * Whether a repo-relative path is one `extractPaths` could have produced —
 * the walk filter behind the batcher's "does this path still exist" check.
 *
 * It shares `CITED_ROOTS`, `CITED_EXTENSIONS` and `CITED_ROOT_FILES` with
 * `extractPaths` on purpose, and the walk collects the root files by name for
 * the same reason it walks the roots: neither half may be able to name a path
 * the other cannot. Upstream let the two hold independent definitions and they
 * disagreed — the extractor accepted extensions the walk did not, and every
 * issue citing only those was dropped from the plan while being reported as
 * citing no files at all, which sends you off to add paths that are already
 * there.
 */
export function isCitablePath(path: string): boolean {
	return CITED_WHOLE.test(path) && !isUncitableDir(path);
}

/** Whether `path` is, or sits under, one of `UNCITABLE_DIRS`. */
export function isUncitableDir(path: string): boolean {
	return UNCITABLE_DIRS.some((d) => path === d || path.startsWith(`${d}/`));
}

/** An issue's cited paths, split by whether this working tree has them. */
export type Citations = {
	/** Present here. The only paths disjointness may be computed from. */
	present: string[];
	/** Cited, citable, and absent from this checkout. */
	missing: string[];
};

/**
 * Splits cited paths into the ones this checkout has and the ones it does not.
 *
 * Dropping a path the tree lacks is correct — an issue can name a file that
 * has since been renamed, and a stale path would fake disjointness. Forgetting
 * that it was dropped is not: an issue whose every citation is missing then
 * prints identically to one that cited nothing, and "cite the files in the
 * body" is the wrong instruction when the body already does.
 *
 * Two different causes produce a missing path here and they want opposite
 * responses, which is why `scripts/batch-issues.ts` splits them in the report.
 * The checkout may be behind (`git pull --ff-only`), or the issue may be
 * PROPOSING a file that does not exist yet — MEASURED here 2026-08-31, #504
 * cites `src/lib/club-logo-limits.ts` as a file it will create.
 *
 * `exists` is injected rather than read here because this module is pure —
 * `scripts/batch-issues.ts` owns the filesystem walk.
 */
export function splitCitations(
	cited: readonly string[],
	exists: (path: string) => boolean,
): Citations {
	const present: string[] = [];
	const missing: string[] = [];
	for (const path of cited) (exists(path) ? present : missing).push(path);
	return { present, missing };
}

/** One space or tab, or a single newline that is not part of a blank line (a paragraph break). */
const SOFT_WS = "(?:[^\\S\\n]|\\n(?![^\\S\\n]*\\n))";
/** Not preceded by a letter or digit: "unblocks" is not "blocks"; `_Requires_` reads. */
const PHRASE_START = "(?<![A-Za-z0-9])";
/**
 * Between a dependency phrase and its first `#N`: `:`, markdown emphasis, spaces. Never
 * empty, so `requires#5` is not a dependency.
 */
const PHRASE_GAP = `(?=[:*_]|${SOFT_WS})(?:[:*_]|${SOFT_WS})+`;
/** One `#N`, optionally followed by a parenthetical note: `#1281 (audience frame)`. */
const ISSUE_REF = `#\\d+(?:${SOFT_WS}*\\([^)\\n]*\\))?`;
/** What joins two numbers in a list: `,`, `and`, `&`, `/`, `or`, with emphasis. */
const LIST_PAD = `(?:[*_]|${SOFT_WS})*`;
const LIST_JOIN = `${LIST_PAD}(?:(?:,${LIST_PAD})?(?:and|or)\\b|,|&|/)${LIST_PAD}`;
/** `#A`, then any number of `<join> #B`. Ends at the first token that is not a join. */
const ISSUE_LIST = `${ISSUE_REF}(?:${LIST_JOIN}${ISSUE_REF})*`;

/**
 * Phrasings that mean "this issue must wait for #N".
 *
 * `blocks` deliberately does NOT match "unblocks": a letter precedes it. An
 * underscore may, so `_Requires_ #5` reads.
 */
const BLOCKED_BY_PATTERNS = [
	new RegExp(
		`${PHRASE_START}(?:blocked\\s+by|depends\\s+on|requires)${PHRASE_GAP}(${ISSUE_LIST})`,
		"gi",
	),
	/\bland\s+(#\d+)\s+first/gi,
];
const BLOCKS_PATTERNS = [
	new RegExp(`${PHRASE_START}blocks${PHRASE_GAP}(${ISSUE_LIST})`, "gi"),
];

/** A blockquote line (0-3 spaces, then `>`): usually someone else's text. */
const BLOCKQUOTE = /^ {0,3}>/;
/** The `>` marker and the one space after it. */
const BLOCKQUOTE_MARK = /^ {0,3}>[ \t]?/;
/** A code span's content that is just `#N`, optionally with a note. */
const BARE_REF_SPAN = /^\s*#\d+(?:\s*\([^)\n]*\))?\s*$/;
/**
 * The first line of a GitHub alert block. An alert is the AUTHOR's own
 * emphasis — `> [!IMPORTANT]` then `> Blocked by #940` is the most emphatic way
 * this repo can state a dependency — so it and its `>` continuation lines are
 * read as prose, never as a quote.
 */
const ALERT_OPEN = /^ {0,3}>[ \t]*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i;
/**
 * An inline code span, CommonMark-shaped: a backtick run closed by a run of
 * EXACTLY the same length. The lookarounds stop a lone backtick from pairing
 * with one half of a longer run, which is what let an unbalanced backtick
 * swallow the rest of its line.
 */
const CODE_SPAN = /(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g;

/** Where a skipped dependency phrase was quoted. */
export type QuotedIn = "a fenced block" | "a blockquote" | "a code span";

/** A dependency phrase the body QUOTES, and so was not read as its own. */
export type IgnoredDependency = {
	/** The phrase as written, whitespace collapsed: `Blocked by #940`. */
	phrase: string;
	/** The number it names. */
	issue: number;
	direction: "blockedBy" | "blocks";
	quotedIn: QuotedIn;
};

/**
 * A body split into the text it STATES and the spans it QUOTES: fenced blocks,
 * blockquote lines that are not GitHub alerts, and inline code spans.
 *
 * Deliberately NOT double-quoted prose. Straight quotes appear unpaired here
 * constantly (`a 12" print`), and a line quoted for emphasis is still the
 * author's own statement; stripping those dropped real dependencies — the
 * dangerous direction, since a dropped blocker is how #942 got dispatched
 * early (#967).
 */
export function splitQuotedText(body: string): {
	stated: string;
	quoted: { text: string; quotedIn: QuotedIn }[];
} {
	const fence = fenceTracker();
	const stated: string[] = [];
	const quoted: { text: string; quotedIn: QuotedIn }[] = [];
	let inAlert = false;

	for (const line of body.split(LINE_BREAK)) {
		if (fence.step(line)) {
			inAlert = false;
			quoted.push({ text: line, quotedIn: "a fenced block" });
			continue;
		}
		if (ALERT_OPEN.test(line)) inAlert = true;
		else if (!BLOCKQUOTE.test(line)) inAlert = false;

		if (BLOCKQUOTE.test(line) && !inAlert) {
			quoted.push({ text: line, quotedIn: "a blockquote" });
			continue;
		}
		// An alert's `>` marker is formatting, not text: left in, it ends a
		// wrapped list (`> Blocked by #5,` / `> #6`) at the line break.
		const text = inAlert ? line.replace(BLOCKQUOTE_MARK, "") : line;
		stated.push(
			text.replace(CODE_SPAN, (span, _ticks, inner: string) => {
				// A span holding only an issue number is the AUTHOR's own markup
				// (``Blocked by `#5` ``), not a quoted phrase: keep the number in
				// the stated text so the phrase still reaches it.
				if (BARE_REF_SPAN.test(inner)) return ` ${inner.trim()} `;
				quoted.push({ text: span, quotedIn: "a code span" });
				return " ";
			}),
		);
	}
	return { stated: stated.join("\n"), quoted };
}

/** Every `(phrase, number)` a set of patterns matches in `text`. */
const matchPhrases = (text: string, patterns: RegExp[]) =>
	patterns.flatMap((re) =>
		[...text.matchAll(re)].flatMap((m) =>
			[...m[1].replace(/\([^)]*\)/g, " ").matchAll(/#(\d+)/g)].map((n) => ({
				phrase: m[0].replace(/\s+/g, " "),
				issue: Number(n[1]),
			})),
		),
	);

/**
 * The ordering constraints an issue body states in prose.
 *
 * Returns both directions because both are written: `blockedBy` is "I must
 * wait for these", `blocks` is "these must wait for me". A caller assembling
 * the graph needs to invert the second — see `scripts/batch-issues.ts`.
 *
 * Deliberately narrow. A bare `#630` anywhere in a body is a cross-reference,
 * not a dependency, and treating it as one would make almost every issue in
 * this repo look blocked by almost every other — the bodies here cite issue
 * numbers constantly.
 *
 * A phrase inside quoted text (see `splitQuotedText`) is not this issue's own:
 * #967's body had to be reworded because quoting #942's blocker line made
 * #967 read as blocked too. But skipping one can be WRONG — an author who
 * writes their own dependency in a blockquote, or leaves a fence unclosed
 * above it — and a dropped blocker is the dangerous direction. So every
 * skipped phrase whose number did not also parse from the stated text comes
 * back in `ignored`, and the CLI prints it. A suppression is never silent.
 *
 * What remains unseen: a dependency REPORTED in plain prose ("#942 is blocked
 * by #940") still reads as this issue's own. Put the report in a code span or
 * blockquote, or drop the `#`.
 */
export function extractDependencies(body: string): {
	blockedBy: number[];
	blocks: number[];
	ignored: IgnoredDependency[];
} {
	const { stated, quoted } = splitQuotedText(body);
	const sorted = (ns: number[]) => [...new Set(ns)].sort((a, b) => a - b);
	const blockedBy = sorted(
		matchPhrases(stated, BLOCKED_BY_PATTERNS).map((m) => m.issue),
	);
	const blocks = sorted(
		matchPhrases(stated, BLOCKS_PATTERNS).map((m) => m.issue),
	);

	const ignored: IgnoredDependency[] = [];
	const seen = new Set<string>();
	for (const { text, quotedIn } of quoted) {
		for (const [direction, patterns, parsed] of [
			["blockedBy", BLOCKED_BY_PATTERNS, blockedBy],
			["blocks", BLOCKS_PATTERNS, blocks],
		] as const) {
			for (const m of matchPhrases(text, patterns)) {
				if (parsed.includes(m.issue)) continue; // read anyway; nothing lost
				const key = `${direction}:${m.issue}:${quotedIn}`;
				if (seen.has(key)) continue;
				seen.add(key);
				ignored.push({ ...m, direction, quotedIn });
			}
		}
	}
	return { blockedBy, blocks, ignored };
}

/** The inline tag for an issue's ignored quoted phrases, or `""`. */
export function ignoredTag(ignored: readonly IgnoredDependency[]): string {
	if (ignored.length === 0) return "";
	const ns = [...new Set(ignored.map((d) => `#${d.issue}`))];
	return `[QUOTED DEPENDENCY IGNORED: ${ns.join(", ")}]`;
}

// ---- open blockers -----------------------------------------------------------

/**
 * Whether an issue has landed, as far as the planner can tell.
 *
 * `unreadable` is its own state rather than folding into either side: printing
 * one as open could report a closed blocker, and treating it as closed hides
 * a real one. It is tagged on its own.
 */
export type IssueState = "open" | "closed" | "unreadable";

/** What GitHub answered, per number. A number it did not answer is absent. */
export type IssueStateMap = Map<number, "open" | "closed">;

/** An issue's blockers, split by what the planner can say about them. */
export type BlockerStatus = {
	/** Still OPEN ON GITHUB. */
	open: number[];
	/** GitHub could not be asked, or did not answer, for these. */
	unreadable: number[];
};

/**
 * Every issue's blockers classified once, keyed by issue, omitting issues with
 * nothing to report. The one source both the per-line tags and the wave
 * warnings read, so the two cannot disagree.
 *
 * "Open" means OPEN ON GITHUB, not "in this plan": a blocker can be open while
 * sitting outside the planned set entirely — still `needs-triage`, carrying a
 * different label, or held back because someone is working it — and that is
 * precisely the blocker the plan's ordering cannot protect you from. A closed
 * blocker has landed (or been dropped) and is never reported.
 */
export function classifyBlockers(
	blockedBy: ReadonlyMap<number, readonly number[]>,
	stateOf: (issue: number) => IssueState,
): Map<number, BlockerStatus> {
	const out = new Map<number, BlockerStatus>();
	for (const [issue, blockers] of blockedBy) {
		const open = blockers.filter((b) => stateOf(b) === "open");
		const unreadable = blockers.filter((b) => stateOf(b) === "unreadable");
		if (open.length > 0 || unreadable.length > 0)
			out.set(issue, { open, unreadable });
	}
	return out;
}

/**
 * The inline tags for an issue's blockers, or `[]` when it has none to report.
 *
 * Printed on the issue's own line beside `[PRIORITY]` / `[MIGRATION — run
 * alone]`, because the line is what a dispatcher copies into a brief. #942
 * printed alone in a wave with nothing on its line, was paired with the first
 * SERIAL issue because they shared no files, and its two blockers were both
 * still in SERIAL (#967).
 */
export function blockerTags(status: BlockerStatus | undefined): string[] {
	if (!status) return [];
	const list = (ns: number[]) => ns.map((n) => `#${n}`).join(", ");
	return [
		status.open.length > 0 ? `[BLOCKED BY ${list(status.open)} — open]` : "",
		status.unreadable.length > 0
			? `[BLOCKER STATE UNKNOWN ${list(status.unreadable)}]`
			: "",
	].filter(Boolean);
}

/** Where an issue sits relative to the printed plan, in the report's words. */
export type PlanLocation =
	| "SERIAL"
	| `WAVE ${number}`
	| "already being worked"
	| "not batched"
	| "not in this plan";

export function locateInPlan(
	issue: number,
	plan: Pick<BatchPlan, "serial" | "batches" | "unknown">,
	heldBack: ReadonlySet<number>,
): PlanLocation {
	if (plan.serial.includes(issue)) return "SERIAL";
	const wave = plan.batches.findIndex((b) => b.includes(issue));
	if (wave !== -1) return `WAVE ${wave + 1}`;
	if (heldBack.has(issue)) return "already being worked";
	if (plan.unknown.includes(issue)) return "not batched";
	return "not in this plan";
}

/** One wave issue that cannot start yet, and what it is waiting on. */
export type WaitingIssue = {
	issue: number;
	blockers: { issue: number; where: PlanLocation }[];
};

/** A wave with something to say about its blockers. */
export type WaveBlockers = {
	/** 1-based, matching the printed `=== WAVE n` header. */
	wave: number;
	/** Issues with an OPEN blocker. Non-empty ⇒ not dispatchable now. */
	waiting: WaitingIssue[];
	/** Issues with a blocker whose state could not be read. Check by hand. */
	unreadable: { issue: number; blockers: number[] }[];
};

/**
 * Per wave, the issues that cannot start now (an open blocker) and the ones
 * nobody can vouch for (a blocker whose state is unreadable). Waves with
 * neither are omitted.
 *
 * The rule is deliberately the plain one — any open blocker, wherever it sits.
 * A blocker in SERIAL is the case that shipped (#967): the plan's ORDER was
 * right, SERIAL runs before wave 1, but nothing on the wave said so, and a wave
 * issue sharing no files with the first SERIAL issue looked safe to pair with
 * it. A blocker in an earlier wave, held back by someone else's worktree, or
 * outside the plan altogether is equally unlanded, and the last is worse: no
 * amount of following the plan's order will land it. A blocker in the SAME or
 * a LATER wave is already a `DependencyWarning`, and listed here too.
 */
export function waveBlockers(
	plan: Pick<BatchPlan, "serial" | "batches" | "unknown">,
	status: ReadonlyMap<number, BlockerStatus>,
	heldBack: ReadonlySet<number>,
): WaveBlockers[] {
	const out: WaveBlockers[] = [];
	plan.batches.forEach((batch, i) => {
		const waiting: WaitingIssue[] = [];
		const unreadable: WaveBlockers["unreadable"] = [];
		for (const issue of batch) {
			const s = status.get(issue);
			if (!s) continue;
			if (s.open.length > 0)
				waiting.push({
					issue,
					blockers: s.open.map((b) => ({
						issue: b,
						where: locateInPlan(b, plan, heldBack),
					})),
				});
			if (s.unreadable.length > 0)
				unreadable.push({ issue, blockers: s.unreadable });
		}
		if (waiting.length > 0 || unreadable.length > 0)
			out.push({ wave: i + 1, waiting, unreadable });
	});
	return out;
}

/**
 * Open pull requests with the two things a claim is read from: the branch
 * name and GitHub's own closing links.
 *
 * 100 is the API's page cap. A repo with more open PRs than that is not
 * planned claim-blind: `parsePullRequestClaims` throws on a further page, and
 * the caller reports the PR half as unread.
 */
export const PULL_REQUEST_CLAIMS_QUERY =
	"query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { " +
	"pullRequests(states: OPEN, first: 100) { pageInfo { hasNextPage } " +
	"nodes { number headRefName closingIssuesReferences(first: 20) { nodes { number } } } } } }";

/**
 * The issues each open PR holds, from `PULL_REQUEST_CLAIMS_QUERY`'s response.
 *
 * Two signals, and both are load-bearing. GitHub's closing link is the
 * authoritative one, but it exists only when the PR body used a closing
 * keyword. Reading the branch name catches the rest; reading only the branch
 * name would miss a PR whose branch was named thematically but whose body does
 * say "Closes #N".
 *
 * Throws on a response with no PR list or with a further page, so a shape it
 * cannot read is reported as unread and never as "no claims".
 */
export function parsePullRequestClaims(response: unknown): IssueClaim[] {
	const prs = (
		response as {
			data?: {
				repository?: {
					pullRequests?: {
						pageInfo?: { hasNextPage?: boolean };
						nodes?: {
							number: number;
							headRefName?: string | null;
							closingIssuesReferences?: {
								nodes?: { number: number }[];
							} | null;
						}[];
					};
				};
			};
		}
	)?.data?.repository?.pullRequests;
	if (!prs || !Array.isArray(prs.nodes)) {
		throw new Error("no pull request list in the response");
	}
	if (prs.pageInfo?.hasNextPage) {
		throw new Error("more than 100 open pull requests; claims are incomplete");
	}
	return prs.nodes.flatMap((pr) => {
		const numbers = new Set<number>([
			...(pr.closingIssuesReferences?.nodes ?? []).map((r) => r.number),
			...extractIssueNumbersFromRef(pr.headRefName ?? ""),
		]);
		return [...numbers].map((issue) => ({ issue, source: `PR #${pr.number}` }));
	});
}

/**
 * One GraphQL query reading the state of every listed issue or PR.
 *
 * `issueOrPullRequest` rather than `issue`: "blocked by #N" is written about
 * PRs too, and `gh issue list` omits them — a blocker that is an open PR would
 * read as closed and vanish from the report. Aliased `n<number>` so the answer
 * can be keyed back without relying on field order. `{owner}` / `{repo}` are
 * `gh api`'s own placeholders, passed as the two variables.
 */
export function issueStateQuery(numbers: readonly number[]): string {
	const fields = numbers
		.map(
			(n) =>
				`n${n}: issueOrPullRequest(number: ${n}) { ... on Issue { state } ... on PullRequest { state } }`,
		)
		.join(" ");
	return `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`;
}

/**
 * The states `issueStateQuery`'s response carries, keyed by number.
 *
 * A number the response does not resolve — nonexistent, a transfer, a partial
 * error — is ABSENT from the map, which the caller reads as `unreadable`.
 * GraphQL answers a missing number with `null` plus an `errors` entry, and
 * `gh` exits non-zero while still printing the rest of the data, so this is
 * fed that output too rather than discarding a mostly-good answer.
 *
 * `MERGED` is closed: a merged PR has landed.
 */
export function parseIssueStates(
	response: unknown,
	numbers: readonly number[],
): IssueStateMap {
	const repo = (response as { data?: { repository?: Record<string, unknown> } })
		?.data?.repository;
	const states: IssueStateMap = new Map();
	if (!repo || typeof repo !== "object") return states;
	for (const n of numbers) {
		const state = (repo[`n${n}`] as { state?: unknown } | null | undefined)
			?.state;
		if (state === "OPEN") states.set(n, "open");
		else if (state === "CLOSED" || state === "MERGED") states.set(n, "closed");
	}
	return states;
}

/** An issue someone is already working, and the thing that says so. */
export type IssueClaim = {
	/** The issue number being claimed. */
	issue: number;
	/** Human-readable, printed in the report: `PR #649`, `worktree fix-646`. */
	source: string;
};

/** Everything up to the last `/` or `+` — a `docs/` or `fix/` type prefix. */
const REF_PREFIX = /^.*[/+]/;

/**
 * Issue numbers a branch or worktree name claims, by this repo's
 * `<slug>-<issue>` SUFFIX convention.
 *
 * This is the one place the port inverts upstream. `metadata` names branches
 * `fix/<issue>-<slug>` and reads LEADING numeric tokens; this repo's branches
 * already put the number last — `worktree-layer-text-link-646`,
 * `bench-flake-641`, `worktree-dialog-close-sticky-627` — so the tokens are
 * read from the END instead. See CLAUDE.md's "Branch naming" rule, which
 * exists to make this reading reliable.
 *
 * Every trailing token must be digits end to end, and reading stops at the
 * first that is not, so `worktree-editable-ordinary-meetings-622a` claims
 * nothing rather than claiming #622. Several are allowed because one branch
 * may close several issues — `worktree-convert-guard-617-618` claims both.
 *
 * A thematic name must claim NOTHING. Upstream's collision happened precisely
 * because both branches were named thematically and neither carried a number,
 * and the fix is the convention, not a guess: inventing a number for a
 * thematic name would hold back an issue nobody is working, which is a worse
 * failure than the one this prevents.
 *
 * The known false-positive shape is a slug whose last token is incidentally
 * numeric (`...-utf-8` would claim #8). It is tolerated rather than
 * heuristically excluded: `partitionClaimedIssues` ignores a claim on an issue
 * that is not being planned, so the blast radius is one issue that is both
 * open and labelled, and the failure direction is "held back", which is the
 * safe one. A digit-count floor was considered and rejected — it would encode
 * this repo's current issue numbering into a parser.
 *
 * The `+` in `REF_PREFIX` is not decoration: `.claude/worktrees/` cannot hold
 * a `/`, so a worktree directory carries the branch name with it substituted.
 */
export function extractIssueNumbersFromRef(ref: string): number[] {
	const tokens = ref.replace(REF_PREFIX, "").split("-");
	const out: number[] = [];
	for (let i = tokens.length - 1; i >= 0; i--) {
		const token = tokens[i];
		if (token === undefined || !/^\d+$/.test(token)) break;
		out.unshift(Number(token));
	}
	return out;
}

/**
 * Split the issues being planned into those free to dispatch and those someone
 * already holds.
 *
 * Claims are collected rather than deduplicated to a single winner: a worktree
 * claim appears before any push and the PR arrives later, so the same issue
 * legitimately carries both. Showing both is what tells a reader whether the
 * work is merely started or already up for review.
 *
 * A claim naming an issue that is not being planned is ignored — most claims
 * are, since the claim sources cover the whole repo and the plan covers one
 * label.
 */
export function partitionClaimedIssues<T extends { number: number }>(
	issues: readonly T[],
	claims: readonly IssueClaim[],
): { unclaimed: T[]; claimed: { issue: T; sources: string[] }[] } {
	const sourcesByIssue = new Map<number, string[]>();
	for (const { issue, source } of claims) {
		const list = sourcesByIssue.get(issue) ?? [];
		if (!list.includes(source)) list.push(source);
		sourcesByIssue.set(issue, list);
	}

	const unclaimed: T[] = [];
	const claimed: { issue: T; sources: string[] }[] = [];
	for (const issue of issues) {
		const sources = sourcesByIssue.get(issue.number);
		if (sources !== undefined && sources.length > 0) {
			claimed.push({ issue, sources });
		} else {
			unclaimed.push(issue);
		}
	}
	return { unclaimed, claimed };
}

/**
 * The ordered candidate paths an import specifier could resolve to, or `[]`
 * for a bare package specifier that names no file in this repo.
 *
 * Kept in the library, with an injected filesystem on the caller's side, for
 * the reason tm-scheduler (where this was ported from) gave: the resolver is
 * the function a port breaks silently. That port matched `from '...'` where
 * its repo wrote double quotes and resolved the wrong alias; either bug alone
 * empties the fan-in map, which deletes the SERIAL section from the plan while
 * the report still looks clean.
 *
 * This repo has no path alias (MEASURED 2026-12-09: every non-relative
 * specifier in `src`, `services`, `kits`, `scripts` and `tests` names a
 * package), so only a relative specifier resolves. `.astro`, `.mdx` and asset
 * imports carry their extension and resolve as the exact path. Extension order
 * matters for the rest: an extensionless specifier must try the exact path
 * before `.ts`, and `index.*` last, so a directory containing both `foo.ts`
 * and `foo/index.ts` resolves the way the bundler does. A `.js` specifier also
 * tries the `.ts` beside it, the TypeScript convention for ESM output.
 *
 * Pure path math: no I/O here, so the caller owns the filesystem.
 */
export function importCandidates(fromDir: string, spec: string): string[] {
	if (!spec.startsWith(".")) return []; // a package, not a file in this repo
	// Vite's `?raw` / `?url` suffix is not part of the filename. Five imports of
	// kit files carried `?raw` and resolved to nothing (MEASURED 2026-12-09).
	const base = normalize(join(fromDir, spec.replace(/\?.*$/, "")));

	// Containment. `join`/`normalize` collapse `..`, so a deep relative
	// specifier can climb above the repo root. Nothing outside the tree is ever
	// a real import target, and letting one through would put a `statSync` on a
	// path outside the repo and a phantom key in the fan-in map.
	if (base.startsWith("..")) return [];

	const candidates = [
		base,
		`${base}.ts`,
		`${base}.tsx`,
		`${base}.mjs`,
		`${base}.js`,
		`${base}.jsx`,
		join(base, "index.ts"),
		join(base, "index.tsx"),
		join(base, "index.js"),
	];
	if (base.endsWith(".js")) candidates.push(`${base.slice(0, -3)}.ts`);
	return candidates;
}

/** Label marking an issue whose branch will add a numbered SQL migration. */
export const MIGRATION_LABEL = "migration";

/**
 * A service's migrations directory: `services/n8n-intake/migrations/`. A file
 * here means the migration already exists.
 */
const MIGRATION_PATH = /^services\/[^/]+\/migrations\//;

/**
 * Whether landing this issue adds a SQL migration.
 *
 * This is NOT a file-conflict question and cannot be answered by
 * disjointness. A migration here is a numbered file (`002-…sql`) that the
 * maintainer applies by hand to the live database, in order
 * (`docs/n8n-intake-setup.md`). Two issues in one wave would each write the
 * next number without citing a common path, since neither file exists yet, so
 * the collision is outside what the cited paths can show. In tm-scheduler,
 * where this was ported from, the reason was a shared test database; the
 * shape of the problem, and the fix, are the same.
 *
 * ## Why this reads a label and not the body
 *
 * Upstream tried three signals against a real backlog and only out-of-band
 * ones survived. The word "migration" in the prose failed on its first real
 * run: the issue *requesting* this feature discussed migrations at length and
 * was flagged as performing one. A body marker fails the same way, since any
 * literal string can appear inside a quotation of another issue.
 *
 * A label cannot be quoted. It is stated by whoever triages the issue, exactly
 * like `ready-for-agent`.
 *
 * A service's `schema.sql` is deliberately NOT a signal: an issue can cite the
 * schema while adding no migration, and two issues that both edit it already
 * collide on the path.
 *
 * The migrations path stays as a second signal for the case where the
 * migration already exists in the branch and the label was forgotten. An issue
 * *proposing* a migration cannot cite one, which is why the label carries the
 * weight. `scripts/batch-issues.ts` reports when no OPEN issue carries the
 * label.
 *
 * Erring toward serialising costs one wave. Erring the other way costs a
 * renumbering after two PRs are already open.
 */
export function isMigrationBearing({
	labels = [],
	paths = [],
}: {
	labels?: readonly string[];
	paths?: readonly string[];
}): boolean {
	if (labels.includes(MIGRATION_LABEL)) return true;
	return paths.some((p) => MIGRATION_PATH.test(p));
}

/** Label marking an issue the planner should order ahead of its arrival slot. */
export const PRIORITY_LABEL = "priority";

/**
 * Whether the maintainer has marked this issue as going first.
 *
 * ## Why a label and not a heuristic
 *
 * The same argument as `isMigrationBearing`, for a different reason. Urgency
 * is not a property of the diff: an issue on the revenue path and an issue
 * nobody is waiting on can cite identical files, so nothing this module can
 * compute distinguishes them. It is a statement about the world outside the
 * repo, and the only person who holds it is the maintainer.
 *
 * MEASURED on 2026-09-08: the planner ordered by arrival, which put #716 —
 * the one issue on the revenue path — in wave 2 behind four polish items, and
 * the maintainer ranked 21 issues by hand rather than trust the plan. A plan
 * that has to be re-sorted before it is used is not a plan.
 *
 * ## Why it is a tie-break and not a promotion
 *
 * `priority` reorders; it never reclassifies. A priority issue that touches a
 * widely-imported file is still serial, a priority migration still runs alone,
 * and a priority issue blocked by a non-priority one still lands after its
 * blocker — because the alternative is a label that quietly defeats the three
 * mechanisms the plan exists to enforce. Going first and going alone are
 * different questions; only the maintainer's label answers the first.
 *
 * Deliberately a boolean, not a P0-P3 ladder. One bit is the smallest thing
 * that fixes the measured failure; a ladder buys precision the backlog has not
 * yet asked for, and every rung is a judgement call at triage time.
 */
export function isPriority(labels: readonly string[] = []): boolean {
	return labels.includes(PRIORITY_LABEL);
}

/**
 * Order `serial` so a blocker precedes everything it blocks.
 *
 * Free to do here and nowhere else: the serial section already runs one issue
 * at a time, merging between, so its array order *is* its run order and
 * permuting it costs nothing. Waves are ordered by the packing itself, which
 * places an issue after every wave holding one of its blockers.
 *
 * Kahn's algorithm with the original index as a stable tie-break, so an
 * unconstrained list comes back untouched. A cycle leaves its members in
 * their original relative order and is reported rather than resolved.
 *
 * That tie-break is where `priority` reaches the serial section: `planBatches`
 * builds `serial` from a list already sorted priority-first, so the index
 * carries it and no rule here needs to know the label exists. A dependency
 * still wins — a blocker is not "ready" while its dependent is waiting, whoever
 * is labelled.
 */
function orderByDependency(
	serial: readonly number[],
	blockedBy: ReadonlyMap<number, number[]>,
): { ordered: number[]; cycles: DependencyWarning[] } {
	const inSerial = new Set(serial);
	const rank = new Map(serial.map((n, i) => [n, i]));
	const deps = new Map(
		serial.map((n) => [
			n,
			new Set((blockedBy.get(n) ?? []).filter((b) => inSerial.has(b))),
		]),
	);

	const ordered: number[] = [];
	const cycles: DependencyWarning[] = [];
	const remaining = new Set(serial);

	while (remaining.size > 0) {
		const ready = [...remaining]
			.filter((n) => [...(deps.get(n) ?? [])].every((d) => !remaining.has(d)))
			.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));

		if (ready.length > 0) {
			for (const n of ready) {
				ordered.push(n);
				remaining.delete(n);
			}
			continue;
		}

		// Stalled: every remaining issue waits on another remaining one. That is
		// a cycle, but not every stalled issue is IN it: one merely downstream of
		// a cycle waits on it without being part of it. Only members of a
		// strongly connected component are reported as cycles, and the walk
		// resumes after emitting a component nothing else still blocks, so a
		// downstream issue still lands after its blockers.
		const reach = new Map<number, Set<number>>();
		for (const n of remaining) {
			const seen = new Set<number>();
			const stack = [...(deps.get(n) ?? [])].filter((d) => remaining.has(d));
			while (stack.length > 0) {
				const m = stack.pop() as number;
				if (seen.has(m)) continue;
				seen.add(m);
				for (const d of deps.get(m) ?? [])
					if (remaining.has(d) && !seen.has(d)) stack.push(d);
			}
			reach.set(n, seen);
		}
		const sameComponent = (n: number, m: number) =>
			n === m || (reach.get(n)?.has(m) && reach.get(m)?.has(n));
		const source = [...remaining]
			.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0))
			.find(
				(n) =>
					reach.get(n)?.has(n) &&
					[...(reach.get(n) ?? [])].every((m) => sameComponent(n, m)),
			);
		if (source === undefined) break; // unreachable: a stall always has a source component
		const members = [...remaining]
			.filter((m) => sameComponent(source, m))
			.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
		for (const n of members) {
			for (const b of deps.get(n) ?? []) {
				if (members.includes(b))
					cycles.push({ issue: n, blocker: b, kind: "cycle" });
			}
		}
		for (const n of members) {
			ordered.push(n);
			remaining.delete(n);
		}
	}

	return { ordered, cycles };
}

export function planBatches(
	issues: readonly IssueFiles[],
	fanIn: ReadonlyMap<string, number>,
	{
		fanInThreshold = DEFAULT_FAN_IN_THRESHOLD,
		maxBatchSize = DEFAULT_MAX_BATCH_SIZE,
	}: BatchOptions = {},
): BatchPlan {
	// The one place `priority` acts, and the only ORDERED read of it is the
	// classification loop below — the two `blockedBy` Maps further down are keyed
	// lookups, so they read this list for uniformity (nothing below should reach
	// past the sort) rather than for any behaviour of their own.
	//
	// Every rule downstream — the fan-in test, migration serialisation, the
	// dependency promotion, the greedy packing — is otherwise untouched, so
	// priority can only change WHERE an issue lands in the order, never WHICH
	// section it lands in.
	//
	// `sort` is stable (ES2019 onward), so arrival order survives inside each
	// group and a backlog with no priority labels sorts to itself. That is what
	// makes this safe to run unconditionally.
	const prioritised = [...issues].sort(
		(a, b) => Number(b.priority ?? false) - Number(a.priority ?? false),
	);

	const serial: number[] = [];
	const unknown: number[] = [];
	const batchable: IssueFiles[] = [];

	for (const issue of prioritised) {
		if (issue.paths.length === 0) {
			unknown.push(issue.number);
			continue;
		}
		const touchesSharedInfra = issue.paths.some(
			(p) => (fanIn.get(p) ?? 0) >= fanInThreshold,
		);
		// A migration serialises for a reason unrelated to fan-in: it writes to
		// a shared database, so it collides with agents it shares no file with.
		// See `isMigrationBearing`.
		if (touchesSharedInfra || issue.migration) serial.push(issue.number);
		else batchable.push(issue);
	}

	// A blocker that packed into a wave would run AFTER the issue it blocks:
	// the plan's stages are the whole serial section, then wave 1, then wave 2.
	// So lift it into serial, where `orderByDependency` below can sequence it.
	// Transitive, because a blocker's own blockers have to precede it too.
	const blockersOf = new Map(
		prioritised.map((i) => [i.number, i.blockedBy ?? []] as const),
	);
	const mustPrecedeSerial = new Set<number>();
	// Set lookups rather than `serial.includes` / `batchable.some` inside the
	// per-edge loop: both were O(n) scans, making the walk O(E*(|serial|+
	// |batchable|)). Inert at today's `gh issue list --limit 200` ceiling, but
	// the sets cost one pass and remove the reason to think about it again.
	const serialSet = new Set(serial);
	const batchableNumbers = new Set(batchable.map((b) => b.number));
	const pending = [...serial];
	// Terminates even on a dependency cycle: a blocker is pushed only when it is
	// newly added to `mustPrecedeSerial`, so each issue enters `pending` at most
	// once.
	while (pending.length > 0) {
		const n = pending.pop();
		for (const blocker of blockersOf.get(n as number) ?? []) {
			if (serialSet.has(blocker) || mustPrecedeSerial.has(blocker)) continue;
			// Only issues in this plan, and only ones actually packed into a wave.
			// A blocker citing no files constrains nothing, and one absent from the
			// plan entirely is someone else's problem — `findViolations` already
			// says nothing about either.
			if (!batchableNumbers.has(blocker)) continue;
			mustPrecedeSerial.add(blocker);
			pending.push(blocker);
		}
	}

	if (mustPrecedeSerial.size > 0) {
		for (let i = batchable.length - 1; i >= 0; i--) {
			const promoted = batchable[i];
			if (!promoted || !mustPrecedeSerial.has(promoted.number)) continue;
			batchable.splice(i, 1);
			// Prepended, not appended: it has to reach `orderByDependency` ahead of
			// its dependent, and that sort is stable on the incoming order.
			serial.unshift(promoted.number);
		}
	}

	// Greedy first-fit: walk the issues blockers-first and drop each into the
	// earliest wave that shares none of its files, has room, and sits AFTER every
	// wave holding one of its blockers (waves run in order, so a blocker in the
	// same or a later wave would run alongside or after its dependent). Optimal
	// packing is graph colouring and not worth it — the input is dozens of
	// issues, and a slightly wider plan costs nothing but an extra wave.
	//
	// The blockers-first order is `orderByDependency` (Kahn, arrival index as the
	// tie-break), the same walk the serial section uses, so a backlog with no
	// dependencies packs exactly as before and a self-blocking issue is a cycle
	// in both places. Cycles among wave issues are reported below.
	const batchableByNumber = new Map(batchable.map((b) => [b.number, b]));
	const waveBlockers = new Map(
		batchable.map((b) => [b.number, b.blockedBy ?? []] as const),
	);
	const { ordered: waveOrder, cycles: waveCycles } = orderByDependency(
		batchable.map((b) => b.number),
		waveBlockers,
	);
	const placementOrder = waveOrder.map(
		(n) => batchableByNumber.get(n) as IssueFiles,
	);

	const waves: { issues: number[]; files: Set<string> }[] = [];
	const waveOf = new Map<number, number>();

	for (const issue of placementOrder) {
		let earliest = 0;
		for (const b of waveBlockers.get(issue.number) ?? []) {
			const w = waveOf.get(b);
			if (w !== undefined) earliest = Math.max(earliest, w + 1);
		}
		let slot = -1;
		for (let i = earliest; i < waves.length; i++) {
			const w = waves[i];
			if (
				w &&
				w.issues.length < maxBatchSize &&
				issue.paths.every((p) => !w.files.has(p))
			) {
				slot = i;
				break;
			}
		}
		if (slot === -1) {
			waves.push({ issues: [], files: new Set() });
			slot = waves.length - 1;
		}
		const wave = waves[slot] as { issues: number[]; files: Set<string> };
		wave.issues.push(issue.number);
		for (const p of issue.paths) wave.files.add(p);
		waveOf.set(issue.number, slot);
	}

	const blockedBy = new Map(
		prioritised.map((i) => [i.number, i.blockedBy ?? []] as const),
	);
	const { ordered, cycles } = orderByDependency(serial, blockedBy);
	const batches = waves.map((w) => w.issues);

	// An edge already reported as a cycle must not ALSO be reported as
	// mis-ordered. `orderByDependency` gives up on a cycle and leaves its
	// members in their original relative order; `findViolations` then reads that
	// arbitrary order back and derives a "before" verdict from it, knowing
	// nothing about the cycle. MEASURED before this filter: a two-issue cycle
	// emitted THREE warnings — `1->2 cycle`, `2->1 cycle`, and a redundant
	// `1->2 before` — and the report renders the two kinds as unrelated
	// sentences ("each claim to block the other" vs "is scheduled BEFORE #2"),
	// so one problem read as two contradictory ones.
	const allCycles = [...cycles, ...waveCycles];
	const cycleEdges = new Set(allCycles.map((c) => `${c.issue}->${c.blocker}`));

	return {
		serial: ordered,
		batches,
		unknown,
		warnings: [
			...allCycles,
			...findViolations(ordered, batches, blockedBy).filter(
				(w) => !cycleEdges.has(`${w.issue}->${w.blocker}`),
			),
		],
	};
}

/**
 * Dependencies still unsatisfied after `orderByDependency` has done what it
 * can — i.e. every case that spans the serial/wave boundary or sits inside
 * the waves, where reordering is not free.
 *
 * Positions are compared on a single scale: serial runs first and in order,
 * then wave 1, wave 2, and so on. An issue in `unknown` has no position and
 * is skipped — it cites no files, so it can run anywhere and constrains
 * nothing.
 */
function findViolations(
	serial: readonly number[],
	batches: readonly (readonly number[])[],
	blockedBy: ReadonlyMap<number, number[]>,
): DependencyWarning[] {
	const position = new Map<number, { stage: number; slot: number }>();
	serial.forEach((n, i) => {
		position.set(n, { stage: 0, slot: i });
	});
	batches.forEach((wave, w) => {
		for (const n of wave) position.set(n, { stage: w + 1, slot: 0 });
	});

	const warnings: DependencyWarning[] = [];
	for (const [issue, blockers] of blockedBy) {
		const here = position.get(issue);
		if (!here) continue;
		for (const blocker of blockers) {
			const there = position.get(blocker);
			if (!there) continue; // not in this plan; nothing to say about it
			if (
				here.stage < there.stage ||
				(here.stage === 0 && here.slot < there.slot)
			) {
				warnings.push({ issue, blocker, kind: "before" });
			} else if (here.stage === there.stage && here.stage > 0) {
				// Same wave: two agents would work these at the same time, which for
				// a dependency is as wrong as the wrong order.
				warnings.push({ issue, blocker, kind: "parallel" });
			}
		}
	}
	return warnings;
}
