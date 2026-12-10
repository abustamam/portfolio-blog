#!/usr/bin/env node
// Fails when the published résumé PDF contains a phone number, cannot be read,
// or yields almost no text. Usage: node scripts/check-resume.mjs [file.pdf]
// It never prints a matched number: only a count and a masked form.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractText, getDocumentProxy } from 'unpdf';

const MIN_TEXT_LENGTH = 200;

// Optional country code, then 3-3-4 digits (area code optionally in parentheses),
// separated by whitespace, dots, slashes, hyphens, the Unicode dashes U+2010 to
// U+2015, the minus sign U+2212 or the middle dot U+00B7, or by nothing. The digit
// lookarounds keep it from matching inside a longer run such as a year range
// followed by more numbers.
const SEP = String.raw`[\s.\-/\u2010-\u2015\u2212\u00B7]`;
const PHONE = new RegExp(
  String.raw`(?<!\d)(?:\+?\d{1,3}${SEP}*)?(?:\(\d{3}\)|\d{3})${SEP}*\d{3}${SEP}*\d{4}(?!\d)`,
  'g',
);

// Tracked text extracts as "5 5 5 0 1 0": join runs of single digits split by single spaces.
const SPACED_DIGITS = /(?<!\d)\d(?: \d)+(?!\d)/g;

/** Every phone-number-shaped match in `text`, after folding digit and dash variants (NFKC). */
export function findPhoneNumbers(text) {
  const folded = text.normalize('NFKC').replace(SPACED_DIGITS, (run) => run.replaceAll(' ', ''));
  return [...folded.matchAll(PHONE)].map((m) => m[0]);
}

/** A match with every digit replaced, safe to print. */
export function maskNumber(match) {
  return match.replace(/\d/g, '#').replace(/\s+/g, ' ');
}

/** Every string value in a (possibly nested) info dictionary. */
function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out);
  return out;
}

async function extract(bytes) {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  const { info, metadata } = await pdf.getMetadata();
  const xmp = typeof metadata?.getRaw === 'function' ? metadata.getRaw() : '';
  const urls = [];
  const notes = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    for (const a of await page.getAnnotations()) {
      const url = a.url ?? a.unsafeUrl;
      if (typeof url === 'string') urls.push(url);
      // Visible and hidden text an annotation can carry: a sticky note's or FreeText box's
      // contents, its author, its alternative text and its rich text.
      for (const v of [a.contentsObj?.str, a.contents, a.titleObj?.str, a.title, a.alternativeText, a.richText?.str]) {
        if (typeof v === 'string' && v) notes.push(v);
      }
    }
  }
  return { text, infoStrings: strings(info), xmp: typeof xmp === 'string' ? xmp : '', urls, notes };
}

function fail(code, message) {
  console.error(`check-resume FAILED: ${message}`);
  process.exit(code);
}

async function main() {
  const path = process.argv[2] ?? 'public/rasheed-bustamam-resume.pdf';
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (err) {
    fail(2, err && err.code === 'ENOENT' ? `file not found: ${path}` : `could not read ${path}`);
  }
  // An incremental save keeps earlier revisions, which the reader below ignores
  // and which may still hold a removed number.
  const revisions = bytes.toString('latin1').split('%%EOF').length - 1;
  if (revisions > 1) {
    fail(2, `${path} holds ${revisions} revisions (more than one %%EOF); export the file fresh from the source instead of editing a copy`);
  }
  let doc;
  try {
    doc = await extract(bytes);
  } catch (err) {
    fail(2, `could not extract text: ${path} (${err?.name ?? 'error'})`);
  }
  const length = doc.text.trim().length;
  if (length < MIN_TEXT_LENGTH) {
    fail(2, `only ${length} characters of text in ${path} (need ${MIN_TEXT_LENGTH}); extraction may have failed`);
  }
  // Each hit is a location and a masked form, never the value.
  const hits = [];
  for (const m of findPhoneNumbers(doc.text)) hits.push(['text', maskNumber(m)]);
  for (const s of doc.infoStrings) for (const m of findPhoneNumbers(s)) hits.push(['document info', maskNumber(m)]);
  for (const m of findPhoneNumbers(doc.xmp)) hits.push(['XMP metadata', maskNumber(m)]);
  for (const n of doc.notes) for (const m of findPhoneNumbers(n)) hits.push(['annotation text', maskNumber(m)]);
  for (const u of doc.urls) {
    if (/^\s*tel:/i.test(u)) hits.push(['link annotation', 'tel: link']);
    else for (const m of findPhoneNumbers(u)) hits.push(['link annotation', maskNumber(m)]);
  }
  if (hits.length > 0) {
    console.error(`check-resume FAILED: ${hits.length} phone-number-like match(es) in ${path}:`);
    for (const [where, masked] of hits) console.error(`- ${where}: ${masked}`);
    process.exit(1);
  }
  console.log(`check-resume passed: ${length} characters of text, no phone number in ${path}`);
}

// Compare real paths: Node resolves symlinks for import.meta.url but not for argv[1].
function isEntry() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isEntry()) {
  await main();
}
