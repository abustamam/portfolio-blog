// The four numbers on the home page. Each one is stated in its work entry;
// scripts/home-figures.test.ts reads src/content/work/<entry>.md and fails when any
// `evidence` string is missing from it, so a number cannot drift from its source.
export interface HomeFigure {
	/** Work entry id: src/content/work/<entry>.md, served at /work/<entry>/. */
	entry: string;
	value: string;
	label: string;
	/** Exact substrings of the entry's markdown (frontmatter included) that state the number. */
	evidence: string[];
	/** Shown beside the value, as the work entry shows it. */
	note?: string;
}

export const HOME_FIGURES: HomeFigure[] = [
	{
		entry: 'edvo',
		value: '1,000 ms → under 100 ms',
		label: 'interaction latency on large workspaces, at 120 fps',
		evidence: ['over 1,000 ms to under 100 ms at 120 fps'],
	},
	{
		entry: 'salty-ai',
		value: '81 → 0',
		label: 'duplicate driver pairs in a replay of a week of production calls',
		evidence: ['duplicate driver pairs fell from 81 to zero'],
	},
	{
		entry: 'salty',
		value: '~$150M',
		label: "CDK Global's acquisition of Salty",
		evidence: ['value: "~$150M"', "CDK Global's acquisition of Salty"],
		note: 'Deal value: S&P Capital IQ, via MarketScreener.',
	},
	{
		entry: 'gavelup',
		value: '49',
		label: 'tools in the GavelUp MCP connector',
		evidence: ['has 49 tools'],
	},
];

// The numbers the two bar figures draw. Their wording is in HOME_FIGURES above.
export const LATENCY_MS = { before: 1000, after: 100 } as const;
export const DUPLICATE_PAIRS = { before: 81, after: 0 } as const;
