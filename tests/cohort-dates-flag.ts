import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// COHORT.datesConfirmed in src/consts/aiCohort.ts is a build-time flag, like TRAINING.open (see
// training-flag.ts). Specs read it from the source so they assert the state the site was built in
// and register tests only for the matching state, so nothing shows up as skipped.
const source = readFileSync(fileURLToPath(new URL('../src/consts/aiCohort.ts', import.meta.url)), 'utf8');

// Comments are removed first, so a flag or a date written inside one is never read. Only whole-line
// `//` comments and block comments are stripped: a `//` inside a string (a URL) is left alone.
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

/** The body of `export const <name> = { ... }`, bounded to that literal. Throws if it nests braces. */
function objectBody(name: string): string {
  const start = source.indexOf(`const ${name} = {`);
  if (start < 0) throw new Error(`could not find ${name} in src/consts/aiCohort.ts`);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  if (close < 0) throw new Error(`${name} in src/consts/aiCohort.ts has no closing brace`);
  const body = stripComments(source.slice(open + 1, close));
  if (body.includes('{')) {
    throw new Error(`${name} in src/consts/aiCohort.ts now has a nested object; cohort-dates-flag.ts cannot bound it`);
  }
  return body;
}

function flagFrom(body: string): boolean {
  const found = [...body.matchAll(/^[ \t]*datesConfirmed:[ \t]*([^\n]*?)[ \t]*$/gm)];
  if (found.length !== 1) {
    throw new Error(`expected one datesConfirmed line in COHORT, found ${found.length}`);
  }
  const literal = /^(true|false),$/.exec(found[0][1]);
  if (!literal) {
    throw new Error(`COHORT.datesConfirmed must be a bare true or false followed by a comma, got: ${found[0][1]}`);
  }
  return literal[1] === 'true';
}

function stringFrom(body: string, key: string): string {
  const found = [...body.matchAll(new RegExp(`^[ \\t]*${key}:[ \\t]*'([^'\\n]+)',[ \\t]*$`, 'gm'))];
  if (found.length !== 1) throw new Error(`expected one '${key}' string literal in EVERYDAY_RUN, found ${found.length}`);
  return found[0][1];
}

export const DATES_CONFIRMED = flagFrom(objectBody('COHORT'));

const everydayBody = objectBody('EVERYDAY_RUN');
/** EVERYDAY_RUN.when, as the confirmed page prints it. */
export const EVERYDAY_WHEN = stringFrom(everydayBody, 'when');
/** EVERYDAY_RUN.balanceBy, as the confirmed page prints it. */
export const EVERYDAY_BALANCE_BY = stringFrom(everydayBody, 'balanceBy');

/** The day-and-month fragments ("January 11") of both strings: what a leaked date still contains. */
export const EVERYDAY_DATE_FRAGMENTS: string[] = [
  ...new Set([EVERYDAY_WHEN, EVERYDAY_BALANCE_BY].flatMap((s) => s.match(/[A-Z][a-z]+ \d{1,2}\b/g) ?? [])),
];
if (EVERYDAY_DATE_FRAGMENTS.length === 0) {
  throw new Error('EVERYDAY_RUN holds no "Month day" fragment; the unconfirmed-dates guard would read nothing');
}
