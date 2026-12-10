import { describe, expect, it } from "bun:test";
import { topSkills } from "../src/lib/skill-counts";

// protects=the home page's stack list and the terminal's `stack` count skills the same way;
// fails_when=a skill listed twice in one entry counts twice, a non-stack tag such as Team Leadership is listed, ties are not alphabetical ignoring case, or the limit is ignored;
// no_claim=does not read the content collection
describe("topSkills", () => {
	it("counts each entry once, orders by count then name ignoring case, and cuts at the limit", () => {
		const entries = [
			{ skills: ["React", "React", "go", "Zed"] },
			{ skills: ["React", "Go"] },
			{ skills: ["alpha", "Zed"] },
		];
		expect(topSkills(entries, 3)).toEqual([
			["React", 2],
			["Zed", 2],
			["alpha", 1],
		]);
		// Equal names ignoring case fall back to code order, so "Go" comes before "go".
		expect(topSkills(entries).map(([skill]) => skill)).toEqual(["React", "Zed", "alpha", "Go", "go"]);
	});

	it("leaves out tags that are not a tech stack", () => {
		const entries = [
			{ skills: ["Team Leadership", "React"] },
			{ skills: ["Team Leadership", "Project Management"] },
		];
		expect(topSkills(entries)).toEqual([["React", 1]]);
	});
});
