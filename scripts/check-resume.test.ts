import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
	"555\u2013010\u20130199", // en dash
	"555\u2014010\u20140199", // em dash
	"555\u2011010\u20110199", // non-breaking hyphen
	"555 \u2013 010 \u2013 0199", // spaced en dashes
	"555/010/0199",
	"(555) 010/0199",
	"555\u00B7010\u00B70199", // middle dot
	"555\u2212010\u22120199", // minus sign
	"\uFF15\uFF15\uFF15-\uFF10\uFF11\uFF10-\uFF10\uFF11\uFF19\uFF19", // fullwidth digits
];
// Tracked text extracts with a space between every character.
const LETTER_SPACED = ["5 5 5 0 1 0 0 1 9 9", "5 5 5 - 0 1 0 - 0 1 9 9"];
const CLEAN = [
	"2015 – 2018",
	"Aug 2020 – Jul 2024",
	"1,000 ms",
	"10,000",
	"$150M",
	"120 fps",
	"10+ years",
	"2015\u20132018",
	"Jan 2015 \u2013 Mar 2018",
	"2019\u20132021 \u00B7 2021\u20132023",
	"1 2 3",
	"Top 5 of 10 in 2 years",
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
	for (const sample of LETTER_SPACED) {
		it(`flags letter-spaced ${maskNumber(sample)}`, () => {
			for (const text of [sample, `Call ${sample} today`]) {
				expect(findPhoneNumbers(text).length).toBe(1);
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

// A minimal one-page PDF with an uncompressed text stream. Optional `info`
// fields go in the document information dictionary, `links` become link
// annotations on the page.
function pdfWith(lines: string[], opts: { info?: Record<string, string>; links?: string[]; xmp?: string; notes?: string[]; noteSubtype?: string } = {}): Buffer {
	const content = `BT /F1 10 Tf 12 TL 40 750 Td ${lines.map((l) => `(${l}) '`).join(" ")} ET`;
	const links = opts.links ?? [];
	const notes = opts.notes ?? [];
	const annots = [...links, ...notes].map((_, i) => `${6 + i} 0 R`).join(" ");
	const xmpRef = opts.xmp !== undefined ? ` /Metadata ${6 + links.length + notes.length} 0 R` : "";
	const objs = [
		`<< /Type /Catalog /Pages 2 0 R${xmpRef} >>`,
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> /Annots [${annots}] >>`,
		`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
		...links.map((u) => `<< /Type /Annot /Subtype /Link /Rect [40 740 200 752] /Border [0 0 0] /A << /S /URI /URI (${u}) >> >>`),
		...notes.map((n) => `<< /Type /Annot /Subtype /${opts.noteSubtype ?? "Text"} /Rect [40 700 60 720] /Contents (${n}) /T (Reviewer) >>`),
	];
	if (opts.xmp !== undefined) {
		objs.push(`<< /Type /Metadata /Subtype /XML /Length ${opts.xmp.length} >>\nstream\n${opts.xmp}\nendstream`);
	}
	let infoRef = "";
	if (opts.info) {
		const fields = Object.entries(opts.info).map(([k, v]) => `/${k} (${v})`).join(" ");
		objs.push(`<< ${fields} >>`);
		infoRef = ` /Info ${objs.length} 0 R`;
	}
	let out = "%PDF-1.4\n";
	const offsets: number[] = [];
	objs.forEach((o, i) => {
		offsets.push(out.length);
		out += `${i + 1} 0 obj\n${o}\nendobj\n`;
	});
	const xref = out.length;
	out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
	for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
	out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R${infoRef} >>\nstartxref\n${xref}\n%%EOF\n`;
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
		expect(r.stdout).toContain("check-resume passed");
	});
	it("passes on a clean generated PDF", () => {
		const p = join(tmp, "clean.pdf");
		writeFileSync(p, pdfWith(FILLER));
		const r = run(p);
		expect(r.stderr).toBe("");
		expect(r.status).toBe(0);
		expect(r.stdout).toContain("check-resume passed");
	});
	it("runs the check when started through a symlink to the script", () => {
		const link = join(tmp, "linked-check.mjs");
		symlinkSync(SCRIPT, link);
		const p = join(tmp, "clean-linked.pdf");
		writeFileSync(p, pdfWith(FILLER));
		const r = spawnSync("node", [link, p], { cwd: REPO, encoding: "utf8" });
		expect(r.stderr).toBe("");
		expect(r.stdout).toContain("check-resume passed");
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
	it("fails when the only number is in the document info dictionary", () => {
		const p = join(tmp, "info.pdf");
		writeFileSync(p, pdfWith(FILLER, { info: { Subject: "Call 555-010-0199" } }));
		const r = run(p);
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("document info");
		expect(r.stdout + r.stderr).not.toContain("555");
	});
	it("fails when the only number is in the XMP metadata", () => {
		const p = join(tmp, "xmp.pdf");
		const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description><rdf:Alt><rdf:li xml:lang="x-default">Call 555-010-0199</rdf:li></rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
		writeFileSync(p, pdfWith(FILLER, { xmp }));
		const r = run(p);
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("XMP metadata");
		expect(r.stdout + r.stderr).not.toContain("555");
	});
	it("fails when the number is in a custom XMP attribute next to an identifier", () => {
		const p = join(tmp, "xmp-attr.pdf");
		const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/" xmlns:my="http://example.com/ns/" xmpMM:DocumentID="uuid:5f0e3c1a-9b2d-4e7f-8a61-a77552728765" my:contact="555-010-0199"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
		writeFileSync(p, pdfWith(FILLER, { xmp }));
		const r = run(p);
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("XMP metadata");
		expect(r.stdout + r.stderr).not.toContain("555");
	});
	it("fails when the only number is in an annotation's contents", () => {
		const p = join(tmp, "note.pdf");
		writeFileSync(p, pdfWith(FILLER, { notes: ["Call 555-010-0199"] }));
		const r = run(p);
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("annotation text");
		expect(r.stdout + r.stderr).not.toContain("555");
	});
	it("passes with clean XMP metadata and a clean annotation", () => {
		const p = join(tmp, "xmp-ok.pdf");
		const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreateDate="2026-12-09T10:00:00Z"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
		writeFileSync(p, pdfWith(FILLER, { xmp, notes: ["Looks good"] }));
		const r = run(p);
		expect(r.stderr).toBe("");
		expect(r.status).toBe(0);
	});
	it("passes when XMP identifiers carry a 12-digit run", () => {
		const p = join(tmp, "xmp-ids.pdf");
		const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmpMM:DocumentID="uuid:5f0e3c1a-9b2d-4e7f-8a61-a77552728765" xmpMM:InstanceID="xmp.iid:a77552728765"><xmpMM:OriginalDocumentID>xmp.did:a77552728765a77552728765</xmpMM:OriginalDocumentID><dc:format>application/pdf</dc:format></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
		writeFileSync(p, pdfWith(FILLER, { xmp }));
		const r = run(p);
		expect(r.stderr).toBe("");
		expect(r.status).toBe(0);
	});
	it("fails when the only number is in a FreeText annotation", () => {
		const p = join(tmp, "freetext.pdf");
		writeFileSync(p, pdfWith(FILLER, { notes: ["Call 555-010-0199"], noteSubtype: "FreeText" }));
		const r = run(p);
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("annotation text");
		expect(r.stdout + r.stderr).not.toContain("555");
	});
	it("reports an annotation's number once", () => {
		const p = join(tmp, "note-once.pdf");
		writeFileSync(p, pdfWith(FILLER, { notes: ["Call 555-010-0199"] }));
		const r = run(p);
		expect(r.stderr).toContain("1 phone-number-like match(es)");
	});
	it("fails on a tel: link annotation, without printing the number", () => {
		const p = join(tmp, "tel.pdf");
		writeFileSync(p, pdfWith(FILLER, { links: ["tel:+15550100199"] }));
		const r = run(p);
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("link annotation");
		expect(r.stdout + r.stderr).not.toContain("555");
	});
	it("fails on a TEL: link annotation whatever its digits", () => {
		const p = join(tmp, "tel-upper.pdf");
		writeFileSync(p, pdfWith(FILLER, { links: ["TEL:911"] }));
		const r = run(p);
		expect(r.status).toBe(1);
		expect(r.stderr).toContain("link annotation");
	});
	it("fails when the only number is in a web link's URL", () => {
		const p = join(tmp, "url.pdf");
		writeFileSync(p, pdfWith(FILLER, { links: ["https://example.com/call/555-010-0199"] }));
		const r = run(p);
		expect(r.status).toBe(1);
		expect(r.stdout + r.stderr).not.toContain("555");
	});
	it("passes with an ordinary link and a plain title", () => {
		const p = join(tmp, "link-ok.pdf");
		writeFileSync(p, pdfWith(FILLER, { info: { Title: "Resume" }, links: ["https://example.com"] }));
		const r = run(p);
		expect(r.stderr).toBe("");
		expect(r.stdout).toContain("check-resume passed");
		expect(r.status).toBe(0);
	});
	it("fails with exit 2 on a file holding more than one revision", () => {
		const p = join(tmp, "revisions.pdf");
		// Appending a second trailer section is enough to put a second %%EOF in the file.
		writeFileSync(p, Buffer.concat([pdfWith(FILLER), Buffer.from("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n0\n%%EOF\n")]));
		const r = run(p);
		expect(r.status).toBe(2);
		expect(r.stderr).toContain("export");
	});
});

describe("built output", () => {
	it("dist copy, when built, is byte-identical to the public file", () => {
		// With no dist/ (nothing built yet) this holds trivially; `bun run verify` builds first.
		const pub = join(REPO, "public/rasheed-bustamam-resume.pdf");
		const dist = join(REPO, "dist/rasheed-bustamam-resume.pdf");
		expect(!existsSync(dist) || readFileSync(dist).equals(readFileSync(pub))).toBe(true);
	});
});
