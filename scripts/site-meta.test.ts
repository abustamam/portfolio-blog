import { describe, expect, it } from "bun:test";
import { AI_CARDS } from "../src/consts/aiCards";
import { aiCardSvg } from "../src/lib/og-ai";
import { footer } from "../src/lib/og-card";
import { workDescription } from "../src/lib/workDescription";

// protects=an AI social card is rendered with the AI host in its footer, not the main host;
// fails_when=og-ai.ts builds its footer without the AI host (footer() instead of footer(AI_HOST));
// no_claim=does not check the card's pixels, only that the footer fragment for the host is in the SVG
describe("AI card footer", () => {
	it("carries ai.bustamam.tech and not bustamam.tech", () => {
		const card = AI_CARDS[0];
		const svg = aiCardSvg(card);
		expect(svg).toContain(footer("ai.bustamam.tech"));
		expect(svg).not.toContain(footer("bustamam.tech"));
	});
});

// protects=the work page meta description rule: outcome for a flagship, otherwise role, company, period, plus up to four skills;
// fails_when=a non-flagship entry without skills gets anything but "<role> at <company>. <period>.", skills are not capped at four or comma-joined, or a flagship outcome is not used;
// no_claim=does not read the content collection, so it does not show which real entries hit which case
describe("workDescription", () => {
	const base = { role: "Engineer", company: "Acme", period: "2020 to 2022" };
	it("non-flagship with skills lists at most four, comma-joined", () => {
		expect(workDescription({ ...base, skills: ["A", "B", "C", "D", "E"] })).toBe(
			"Engineer at Acme. 2020 to 2022. Worked with A, B, C, D.",
		);
	});
	it("non-flagship without skills is unchanged", () => {
		expect(workDescription({ ...base, skills: [] })).toBe("Engineer at Acme. 2020 to 2022.");
	});
	it("flagship with an outcome uses the outcome", () => {
		expect(workDescription({ ...base, flagship: true, outcome: "Cut latency by half.", skills: ["A"] })).toBe("Cut latency by half.");
	});
	it("flagship without an outcome keeps the plain line", () => {
		expect(workDescription({ ...base, flagship: true, skills: ["A"] })).toBe("Engineer at Acme. 2020 to 2022.");
	});
});
