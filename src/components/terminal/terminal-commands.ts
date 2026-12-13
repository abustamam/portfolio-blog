import type { CommandResult, SiteTerminalData, TerminalState, BrightnessTheme, ColorTheme } from './terminal-types';
import { BRIGHTNESS_THEMES, COLOR_THEMES } from './terminal-types';
import { topSkills } from '../../lib/skill-counts';
import { isValidCwd, lsLines, resolveCd, routeForCwd } from './terminal-fs';
import { HOME_FIGURES } from '../../consts/homeFigures';

const MAN_PAGES: Record<string, string[]> = {
	help: [
		'NAME',
		'  help — list available commands',
		'',
		'SYNOPSIS',
		'  help',
		'',
		'DESCRIPTION',
		'  You are in a simulated shell. No real processes run here.',
		'  Try: ls, cd, pwd, cat, open, man, clear, exit',
	],
	ls: [
		'NAME',
		'  ls — list virtual directory entries',
		'',
		'SYNOPSIS',
		'  ls [path]',
	],
	cat: [
		'NAME',
		'  cat — print file contents (markdown source for posts)',
		'',
		'SYNOPSIS',
		'  cat [file]',
		'  From ~/writing/<slug>: cat, cat README.md, cat index.md',
	],
	'easter-eggs': [
		'NAME',
		'  easter-eggs — hints for curious visitors',
		'',
		'DESCRIPTION',
		'  Not everything is listed in help.',
		'  If you found this page, you are already doing great.',
		'  Try: whoami, hint, trace, coffee, and explore with cd.',
	],
	results: [
		'NAME',
		'  results — the three numbers, each linked to its case study',
		'',
		'SYNOPSIS',
		'  results',
	],
	rasheed: [
		'NAME',
		'  rasheed — short bio',
		'',
		'DESCRIPTION',
		'  Senior software engineer at Salty (formerly Embedded Insurance), California.',
		'  This site is an engineering journal.',
	],
};

// Lines for the practice-intro commands. The homepage hero renders these at
// build time (static session) and replays them, so keep each line short
// enough to fit a 375px-wide phone without wrapping (~40 chars).
export const WHOAMI_LINES = [
	'rasheed bustamam',
	'senior software engineer at salty',
	'(formerly embedded insurance)',
];

export const RESUME_LINES = ['résumé  /rasheed-bustamam-resume.pdf'];

export const CONTACT_EMAIL = 'info@bustamam.tech';

export const START_HERE_LINES = [
	'work\t/work',
	'writing\t/writing',
	`contact\t${CONTACT_EMAIL}`,
];

const STACK_LIMIT = 12;

/**
 * `rows` as `<left>\t<right>` lines. The tab marks a two-cell row: every renderer lays
 * the cells out as a grid (the left cell never wraps), so no padding is computed here.
 */
export function padRows(rows: [left: string, right: string][]): string[] {
	return rows.map(([left, right]) => `${left}\t${right}`);
}

/** The two cells of a `left\tright` row, or null for any other line (multi-line text is never a row). */
export function splitRow(line: string): [left: string, right: string] | null {
	if (line.includes('\n')) return null;
	const i = line.indexOf('\t');
	return i < 0 ? null : [line.slice(0, i), line.slice(i + 1)];
}

/** One row per HOME_FIGURES entry, in order: `<value>\t<label>`, linked to its case study. */
function resultsRows(): { lines: string[]; hrefs: string[] } {
	return {
		lines: padRows(HOME_FIGURES.map((f) => [f.value, f.label])),
		hrefs: HOME_FIGURES.map((f) => `/work/${f.entry}/`),
	};
}

/** One line per flagship work entry, by `order` (entries without one last, then by company): `<company>  <role>  /work/<slug>/`. */
function workLines(data: SiteTerminalData): string[] {
	const flagships = data.work
		.filter((w) => w.flagship)
		.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.company.localeCompare(b.company));
	return padRows(flagships.map((w) => [w.company, `${w.role}  /work/${w.id}/`]));
}

/** The most common skills across the published work entries: `<skill>  <count>`, ties alphabetical, ignoring case. */
function stackLines(data: SiteTerminalData): string[] {
	return padRows(topSkills(data.work, STACK_LIMIT).map(([skill, n]) => [skill, String(n)]));
}

function tokenize(line: string): string[] {
	const trimmed = line.trim();
	if (!trimmed) return [];
	const parts: string[] = [];
	let cur = '';
	let quote: '"' | "'" | null = null;
	for (let i = 0; i < trimmed.length; i++) {
		const c = trimmed[i];
		if (quote) {
			if (c === quote) {
				quote = null;
				parts.push(cur);
				cur = '';
			} else {
				cur += c;
			}
			continue;
		}
		if (c === '"' || c === "'") {
			quote = c as '"' | "'";
			continue;
		}
		if (c === ' ') {
			if (cur) {
				parts.push(cur);
				cur = '';
			}
			continue;
		}
		cur += c;
	}
	if (cur) parts.push(cur);
	return parts;
}

function catPost(data: SiteTerminalData, slug: string): string[] {
	const post = data.blog.find((b) => b.id === slug);
	if (!post) return [`cat: ${slug}: No such file`];
	const meta = [
		`── ${post.title} ──`,
		`slug: ${post.id}  date: ${post.pubDate}${post.tag ? `  tag: ${post.tag}` : ''}${post.readMin != null ? `  ${post.readMin} min` : ''}`,
		'',
		post.body.trimEnd(),
		'',
	];
	return meta;
}

export function runCommandLine(
	line: string,
	state: TerminalState,
	data: SiteTerminalData,
): CommandResult {
	const tokens = tokenize(line);
	if (tokens.length === 0) return { next: state, lines: [] };

	const cmd0 = tokens[0].toLowerCase();
	const alias =
		cmd0 === 'll'
			? 'ls'
			: cmd0 === '?'
				? 'help'
				: cmd0;
	const args = tokens.slice(1);

	if (tokens[0] === '..') {
		const next = resolveCd(state.cwd, '..');
		return { next: { cwd: next ?? state.cwd }, lines: [] };
	}

	if (alias === 'exit') {
		return { next: state, lines: ['bye'], closeTerminal: true };
	}

	if (alias === 'clear') {
		return { next: state, lines: ['__CLEAR__'] };
	}

	if (alias === 'pwd') {
		return { next: state, lines: [state.cwd] };
	}

	if (alias === 'whoami') {
		return { next: state, lines: WHOAMI_LINES };
	}

	if (alias === 'work') {
		return { next: state, lines: workLines(data) };
	}

	if (alias === 'results') {
		const { lines, hrefs } = resultsRows();
		return { next: state, lines, hrefs };
	}

	if (alias === 'contact') {
		return { next: state, lines: [CONTACT_EMAIL], hrefs: [`mailto:${CONTACT_EMAIL}`] };
	}

	if (alias === 'stack') {
		return { next: state, lines: stackLines(data) };
	}

	if (alias === 'resume') {
		return { next: state, lines: RESUME_LINES };
	}

	if (alias === 'start-here') {
		return { next: state, lines: START_HERE_LINES };
	}

	if (alias === 'hint') {
		return {
			next: state,
			lines: [
				'try: man easter-eggs',
				'try: trace',
				'try: coffee',
				'try: cd writing && ls',
			],
		};
	}

	if (alias === 'trace') {
		return {
			next: state,
			lines: [
				'Segmentation fault (core dumped)',
				'#0  0x00000000 in existence ()',
				'#1  0x0000002a in career.c:404',
				'#2  0x00c0ffee in main ()',
				'    at life.c:1',
				'note: try turning it off and on again',
			],
		};
	}

	if (alias === 'coffee') {
		return {
			next: state,
			lines: [
				'     ( (',
				'      ) )',
				'   .______.',
				'   |      |]',
				'   \\      /',
				"    `----'",
				'> brewing ideas',
			],
		};
	}

	if (alias === 'help') {
		return {
			next: state,
			lines: [
				'commands:',
				'  whoami, work, results, stack, resume, start-here, contact',
				'  help, ?, ls, ll, cd, pwd, cat, open, man, clear, exit, hint',
				'  hotkey: Ctrl/Cmd + Shift + T toggles terminal mode',
			],
		};
	}

	if (alias === 'man') {
		const topic = (args[0] ?? 'help').toLowerCase();
		const page = MAN_PAGES[topic];
		if (!page) return { next: state, lines: [`No manual entry for ${topic}`] };
		return { next: state, lines: page };
	}

	if (alias === 'ls') {
		const pathArg = args[0];
		let cwd = state.cwd;
		if (pathArg) {
			const next = resolveCd(cwd, pathArg);
			if (next === null || !isValidCwd(next, data)) {
				return { next: state, lines: [`ls: cannot access '${pathArg}': No such file or directory`] };
			}
			cwd = next;
		}
		return { next: state, lines: lsLines(cwd, data) };
	}

	if (alias === 'cd') {
		const target = args.join(' ') || '~';
		const next = resolveCd(state.cwd, target);
		if (next === null || !isValidCwd(next, data)) {
			return {
				next: state,
				lines: [`cd: no such file or directory: ${target}`],
			};
		}
		return { next: { cwd: next }, lines: [] };
	}

	if (alias === 'open') {
		const pathArg = args[0];
		let cwd = state.cwd;
		if (pathArg) {
			const next = resolveCd(state.cwd, pathArg);
			if (next === null || !isValidCwd(next, data)) {
				return { next: state, lines: [`open: ${pathArg}: No such file or directory`] };
			}
			cwd = next;
		}
		const href = routeForCwd(cwd);
		if (!href) return { next: state, lines: ['open: nowhere to go from this path'] };
		return { next: state, lines: [`opening ${href}`], navigateTo: href };
	}

	if (alias === 'cat') {
		const inner = state.cwd.startsWith('~/') ? state.cwd.slice(2) : '';
		const parts = inner.split('/').filter(Boolean);
		if (parts[0] === 'writing' && parts.length === 0) {
			return { next: state, lines: ['cat: not a file (cd into a post first)'] };
		}
		const slug = (parts[0] === 'writing' && parts.length === 1 && args[0])
			? args[0].replace(/\/$/, '')
			: null;

		const file = args[0]?.toLowerCase();
		if (parts[0] === 'writing' && parts.length === 2) {
			if (!args.length || file === 'readme.md' || file === 'index.md') {
				return { next: state, lines: catPost(data, parts[1]) };
			}
			return { next: state, lines: [`cat: ${args[0]}: No such file`] };
		}

		if (slug) {
			if (!args.length || file === 'readme.md' || file === 'index.md') {
				return { next: state, lines: catPost(data, slug) };
			}
			return { next: state, lines: [`cat: ${args[0]}: No such file`] };
		}

		if (parts[0] === 'work' && parts.length === 2) {
			const w = data.work.find((x) => x.id === parts[1]);
			if (!w) return { next: state, lines: ['cat: not found'] };
			if (!args.length || file === 'readme.md') {
				return {
					next: state,
					lines: [`── ${w.company} ──`, `role: ${w.role}`, `period: ${w.period}`, ''],
				};
			}
			return { next: state, lines: [`cat: ${args[0]}: No such file`] };
		}

		if (parts[0] === 'series' && parts.length === 2) {
			const s = data.series.find((x) => x.id === parts[1]);
			if (!s) return { next: state, lines: ['cat: not found'] };
			if (!args.length || file === 'readme.md') {
				return { next: state, lines: [`── ${s.title} ──`, ''] };
			}
			return { next: state, lines: [`cat: ${args[0]}: No such file`] };
		}

		return { next: state, lines: ['cat: open a project or post directory first (cd …)'] };
	}

	if (alias === 'theme') {
		const requested = (args[0] ?? '').toLowerCase();

		if (!requested) {
			return {
				next: state,
				lines: [
					'brightness: [light · dark]',
					'color:      [inherit · green · amber · ice]',
					'usage: theme <light|dark|inherit|green|amber|ice>',
				],
			};
		}

		if ((BRIGHTNESS_THEMES as readonly string[]).includes(requested)) {
			return {
				next: state,
				lines: [`brightness: ${requested}`],
				setBrightness: requested as BrightnessTheme,
			};
		}

		if ((COLOR_THEMES as readonly string[]).includes(requested)) {
			return {
				next: state,
				lines: [`color: ${requested}`],
				setColor: requested as ColorTheme,
			};
		}

		return {
			next: state,
			lines: [
				`theme: unknown theme '${requested}'`,
				`brightness: light · dark`,
				`color:      inherit · green · amber · ice`,
			],
		};
	}

	return {
		next: state,
		lines: [`command not found: ${tokens[0]}`, 'try: help'],
	};
}
