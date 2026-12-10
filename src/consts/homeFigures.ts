// The four numbers on the home page. Each one is stated in its work entry;
// the numbers live once, in the constants below: the text here, the labels and the bars the
// figure components draw are all built from them. The bars and the text cannot drift apart;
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

// The numbers behind the home page. Everything shown is built from these.
export const LATENCY_MS = { before: 1000, after: 100 } as const;
export const DUPLICATE_PAIRS = { before: 81, after: 0 } as const;
export const GAVELUP_TOOLS = 49;

/** 1000 -> "1,000 ms". */
export const formatMs = (ms: number) => `${ms.toLocaleString('en-US')} ms`;

export const HOME_FIGURES: HomeFigure[] = [
	{
		entry: 'edvo',
		value: `${formatMs(LATENCY_MS.before)} → under ${formatMs(LATENCY_MS.after)}`,
		label: 'interaction latency on large workspaces, at 120 fps',
		evidence: [`over ${formatMs(LATENCY_MS.before)} to under ${formatMs(LATENCY_MS.after)} at 120 fps`],
	},
	{
		entry: 'salty-ai',
		value: `${DUPLICATE_PAIRS.before} → ${DUPLICATE_PAIRS.after}`,
		label: 'duplicate driver pairs in a replay of a week of production calls',
		evidence: [`duplicate driver pairs fell from ${DUPLICATE_PAIRS.before} to ${DUPLICATE_PAIRS.after === 0 ? 'zero' : DUPLICATE_PAIRS.after}`],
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
		value: String(GAVELUP_TOOLS),
		label: 'tools in the GavelUp MCP connector',
		evidence: [`has ${GAVELUP_TOOLS} tools`],
	},
];
