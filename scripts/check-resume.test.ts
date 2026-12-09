import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "bun:test";
import { findPhoneNumbers, maskNumber } from "./check-resume.mjs";

const SCRIPT = resolve(__dirname, "check-resume.mjs");
const REPO = resolve(__dirname, "..");
const tmp = mkdtempSync(join(tmpdir(), "check-resume-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const FLAGGED = [
	"(555) 010-0199",
	"555-010-0199",
	"555.010.0199",
	"555 010 0199",
	"+1 555 010 0199",
	"5550100199",
];
const CLEAN = [
	"2015 – 2018",
	"Aug 2020 – Jul 2024",
	"1,000 ms",
	"10,000",
	"$150M",
	"120 fps",
	"10+ years",
];

// PDF text extraction can split a line oddly, so each sample is tried alone,
// inside a sentence, and with its separators swapped for newlines.
const shapes = (s: string) => [s, `Call ${s} today`, `Call\n${s}\ntoday`, s.replace(/ /g, "\n")];

describe("findPhoneNumbers", () => {
	for (const sample of FLAGGED) {
		it(`flags ${maskNumber(sample)}`, () => {
			for (const text of shapes(sample)) {
				expect(findPhoneNumbers(text).length).toBe(1);
			}
		});
	}
	for (const sample of CLEAN) {
		it(`does not flag "${sample}"`, () => {
			for (const text of shapes(sample)) {
				expect(findPhoneNumbers(text)).toEqual([]);
			}
		});
	}
	it("does not flag a run of clean items joined by newlines or spaces", () => {
		expect(findPhoneNumbers(CLEAN.join("\n"))).toEqual([]);
		expect(findPhoneNumbers(CLEAN.join(" "))).toEqual([]);
	});
	it("masks every digit", () => {
		expect(maskNumber("+1 555-010-0199")).toBe("+# ###-###-####");
	});
});

// A minimal one-page PDF with an uncompressed text stream.
function pdfWith(lines: string[]): Buffer {
	const content = `BT /F1 10 Tf 12 TL 40 750 Td ${lines.map((l) => `(${l}) '`).join(" ")} ET`;
	const objs = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
		`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
	];
	let out = "%PDF-1.4\n";
	const offsets: number[] = [];
	objs.forEach((o, i) => {
		offsets.push(out.length);
		out += `${i + 1} 0 obj\n${o}\nendobj\n`;
	});
	const xref = out.length;
	out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
	for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
	out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return Buffer.from(out, "latin1");
}

const FILLER = Array.from(
	{ length: 8 },
	(_, i) => `Line ${i + 1}: Built and shipped software for a team of engineers across several years.`,
);

function run(path: string) {
	return spawnSync("node", [SCRIPT, path], { cwd: REPO, encoding: "utf8" });
}

describe("check-resume CLI", () => {
	it("passes on the committed PDF", () => {
		const r = run(join(REPO, "public/rasheed-bustamam-resume.pdf"));
		expect(r.stderr).toBe("");
		expect(r.status).toBe(0);
	});
	it("passes on a clean generated PDF", () => {
		const p = join(tmp, "clean.pdf");
		writeFileSync(p, pdfWith(FILLER));
		const r = run(p);
		expect(r.stderr).toBe("");
		expect(r.status).toBe(0);
	});
	it("fails on a generated PDF with a phone number, without printing it", () => {
		const p = join(tmp, "phone.pdf");
		writeFileSync(p, pdfWith([...FILLER, "Phone 555-010-0199"]));
		const r = run(p);
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("1 phone-number-like match");
		expect(r.stderr).toContain("###-###-####");
		expect(r.stdout + r.stderr).not.toContain("555");
	});
	it("fails for a path that does not exist", () => {
		const r = run(join(tmp, "missing.pdf"));
		expect(r.status).not.toBe(0);
		expect(r.stderr).toContain("file not found");
	});
	it("fails on a PDF with almost no text", () => {
		const p = join(tmp, "short.pdf");
		writeFileSync(p, pdfWith(["Hello"]));
		const r = run(p);
		expect(r.status).not.toBe(0);
		expect(r.stderr).toContain("characters of text");
	});
	it("fails on a file that is not a PDF", () => {
		const p = join(tmp, "junk.pdf");
		writeFileSync(p, "not a pdf");
		const r = run(p);
		expect(r.status).not.toBe(0);
		expect(r.stderr).toContain("could not extract text");
	});
});
