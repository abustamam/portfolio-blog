#!/usr/bin/env node
// Fails when the published résumé PDF contains a phone number, cannot be read,
// or yields almost no text. Usage: node scripts/check-resume.mjs [file.pdf]
// It never prints a matched number: only a count and a masked form.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractText, getDocumentProxy } from 'unpdf';

export const MIN_TEXT_LENGTH = 200;

// Optional country code, then 3-3-4 digits (area code optionally in parentheses),
// separated by spaces, newlines, dots or hyphens, or by nothing. The digit
// lookarounds keep it from matching inside a longer run such as a year range
// followed by more numbers.
const PHONE =
  /(?<!\d)(?:\+?\d{1,3}[\s.\-]*)?(?:\(\d{3}\)|\d{3})[\s.\-]*\d{3}[\s.\-]*\d{4}(?!\d)/g;

/** Every phone-number-shaped match in `text`. */
export function findPhoneNumbers(text) {
  return [...text.matchAll(PHONE)].map((m) => m[0]);
}

/** A match with every digit replaced, safe to print. */
export function maskNumber(match) {
  return match.replace(/\d/g, '#').replace(/\s+/g, ' ');
}

async function extract(path) {
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(path)));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

async function main() {
  const path = process.argv[2] ?? 'public/rasheed-bustamam-resume.pdf';
  let text;
  try {
    text = await extract(path);
  } catch (err) {
    const missing = err && err.code === 'ENOENT';
    console.error(
      `check-resume FAILED: ${missing ? 'file not found' : 'could not extract text'}: ${path}${missing ? '' : ` (${err?.name ?? 'error'})`}`,
    );
    process.exit(2);
  }
  const length = text.trim().length;
  if (length < MIN_TEXT_LENGTH) {
    console.error(`check-resume FAILED: only ${length} characters of text in ${path} (need ${MIN_TEXT_LENGTH}); extraction may have failed`);
    process.exit(2);
  }
  const found = findPhoneNumbers(text);
  if (found.length > 0) {
    console.error(`check-resume FAILED: ${found.length} phone-number-like match(es) in ${path}:`);
    for (const f of found) console.error(`- ${maskNumber(f)}`);
    process.exit(1);
  }
  console.log(`check-resume passed: ${length} characters of text, no phone number in ${path}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
