import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// COHORT.datesConfirmed in src/consts/aiCohort.ts is a build-time flag, like TRAINING.open (see
// training-flag.ts). Specs read it from the source so they assert the state the site was built in
// and register tests only for the matching state, so nothing shows up as skipped.
const source = readFileSync(fileURLToPath(new URL('../src/consts/aiCohort.ts', import.meta.url)), 'utf8');
const flag = source.match(/export const COHORT = \{[\s\S]*?\n\s*datesConfirmed:\s*(true|false)\b/);
if (!flag) throw new Error('could not read COHORT.datesConfirmed from src/consts/aiCohort.ts');

export const DATES_CONFIRMED = flag[1] === 'true';
