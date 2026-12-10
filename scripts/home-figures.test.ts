import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "bun:test";
import { DUPLICATE_PAIRS, GAVELUP_TOOLS, HOME_FIGURES, LATENCY_MS, formatMs } from "../src/consts/homeFigures";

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

// protects=the shown value, its evidence and the bars come from the same numbers, and the work entry states those numbers;
// fails_when=LATENCY_MS, DUPLICATE_PAIRS or GAVELUP_TOOLS is changed without the work entry (the evidence is built from them), or a figure component hardcodes a number again;
// no_claim=does not measure the drawn bars (tests/home.spec.ts does, in the browser)
describe("home figures have one source", () => {
	const byEntry = (entry: string) => HOME_FIGURES.find((f) => f.entry === entry)!;
	it("builds each value and evidence from the constants", () => {
		expect(byEntry("edvo").value).toBe(`${formatMs(LATENCY_MS.before)} → under ${formatMs(LATENCY_MS.after)}`);
		expect(byEntry("edvo").evidence[0]).toContain(`${formatMs(LATENCY_MS.before)} to under ${formatMs(LATENCY_MS.after)}`);
		expect(byEntry("salty-ai").value).toBe(`${DUPLICATE_PAIRS.before} → ${DUPLICATE_PAIRS.after}`);
		expect(byEntry("gavelup").value).toBe(String(GAVELUP_TOOLS));
	});
	it("pins the numbers to the work entries today", () => {
		expect(LATENCY_MS).toEqual({ before: 1000, after: 100 });
		expect(DUPLICATE_PAIRS).toEqual({ before: 81, after: 0 });
		expect(GAVELUP_TOOLS).toBe(49);
	});
	for (const file of ["LatencyFigure", "DuplicatePairsFigure"]) {
		it(`${file}.astro draws from the constants, not literals`, () => {
			const source = readFileSync(join(resolve(__dirname, ".."), "src", "components", "home", `${file}.astro`), "utf8");
			const markup = source.split("---").slice(2).join("---");
			expect(markup).not.toMatch(/>\s*[\d,]+( ms)?\s*</);
			expect(markup).not.toMatch(/width="\d+"/);
			expect(markup).not.toMatch(/\b1,000\b|\b100 ms\b/);
		});
	}
});
