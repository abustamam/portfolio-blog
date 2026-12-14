import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "bun:test";
import { DUPLICATE_PAIRS, HOME_FIGURES, LATENCY_MS, QUOTE_SUCCESS_PCT, formatMs } from "../src/consts/homeFigures";

// protects=each number on the home page is stated in the work entry it links to;
// fails_when=a work entry is edited so a figure's evidence text is gone, or a figure points at a missing entry;
// no_claim=does not show the numbers are true, only that the site says the same thing in both places
describe("home figures", () => {
	for (const figure of HOME_FIGURES) {
		it(`${figure.value} is in work/${figure.entry}.md`, () => {
			const markdown = readFileSync(join(resolve(__dirname, ".."), "src", "content", "work", `${figure.entry}.md`), "utf8");
			expect(figure.evidence.length).toBeGreaterThan(0);
			for (const text of figure.evidence) expect(markdown).toContain(text);
		});
	}
});

// protects=the shown value and its evidence come from the same numbers, and the work entry states those numbers;
// fails_when=LATENCY_MS, DUPLICATE_PAIRS or QUOTE_SUCCESS_PCT is changed without the work entry (the evidence is built from them);
// no_claim=does not check the home page's rendering (tests/home.spec.ts does, in the browser)
describe("home figures have one source", () => {
	const byEntry = (entry: string) => HOME_FIGURES.find((f) => f.entry === entry)!;
	it("builds each value and evidence from the constants", () => {
		expect(byEntry("edvo").value).toBe(`${formatMs(LATENCY_MS.before)} → under ${formatMs(LATENCY_MS.after)}`);
		expect(byEntry("edvo").evidence[0]).toContain(`${formatMs(LATENCY_MS.before)} to under ${formatMs(LATENCY_MS.after)}`);
		expect(byEntry("salty-ai").value).toBe(`${DUPLICATE_PAIRS.before} → ${DUPLICATE_PAIRS.after}`);
		expect(byEntry("salty").value).toBe(`${QUOTE_SUCCESS_PCT.before}% → ${QUOTE_SUCCESS_PCT.after}%`);
		expect(byEntry("salty").evidence).toEqual([`from ${QUOTE_SUCCESS_PCT.before}% to ${QUOTE_SUCCESS_PCT.after}% in two months`]);
	});
	it("pins the numbers to the work entries today", () => {
		expect(LATENCY_MS).toEqual({ before: 1000, after: 100 });
		expect(DUPLICATE_PAIRS).toEqual({ before: 81, after: 0 });
		expect(QUOTE_SUCCESS_PCT).toEqual({ before: 60, after: 90 });
	});
	it("shows the three figures in the order edvo, salty, salty-ai, with no $150M", () => {
		expect(HOME_FIGURES.map((f) => f.entry)).toEqual(["edvo", "salty", "salty-ai"]);
		expect(HOME_FIGURES.some((f) => f.value.includes("$150M") || f.note !== undefined)).toBe(false);
	});
});
