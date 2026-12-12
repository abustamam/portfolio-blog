/** Virtual cwd: `~`, `~/writing`, `~/writing/post-slug`, `~/work`, etc. */
export type VirtualCwd = string;

export interface TerminalState {
	cwd: VirtualCwd;
}

export interface BlogPostPayload {
	id: string;
	title: string;
	body: string;
	pubDate: string;
	tag?: string;
	readMin?: number;
	words?: number;
}

export interface SeriesPayload {
	id: string;
	title: string;
}

export interface WorkPayload {
	id: string;
	company: string;
	role: string;
	period: string;
	flagship: boolean;
	order?: number;
	skills: string[];
}

export interface SiteTerminalData {
	blog: BlogPostPayload[];
	series: SeriesPayload[];
	work: WorkPayload[];
}

export const BRIGHTNESS_THEMES = ['light', 'dark'] as const;
export const COLOR_THEMES = ['inherit', 'green', 'amber', 'ice'] as const;
export const VALID_THEMES = [...BRIGHTNESS_THEMES, ...COLOR_THEMES] as const;
export type BrightnessTheme = (typeof BRIGHTNESS_THEMES)[number];
export type ColorTheme = (typeof COLOR_THEMES)[number];
export type ThemeName = (typeof VALID_THEMES)[number];

export interface TerminalWidgetBridge {
	runLine: (raw: string) => void;
	syncCursor: (value: string, pos?: number) => void;
	showCursor: () => void;
	hideCursor: () => void;
	setFocused: (on: boolean) => void;
	readonly state: TerminalState;
	outputBuffer: { text: string; cls: string; href?: string }[];
	historyBuffer: string[];
	input: HTMLInputElement;
}

export interface CommandResult {
	next: TerminalState;
	lines: string[];
	/** Parallel to `lines`: a root-relative path or `mailto:` for a row that links, else undefined. */
	hrefs?: (string | undefined)[];
	closeTerminal?: boolean;
	navigateTo?: string;
	setBrightness?: BrightnessTheme;
	setColor?: ColorTheme;
}
