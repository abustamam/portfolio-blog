import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "bun:test";
import { HOME_FIGURES } from "../src/consts/homeFigures";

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
