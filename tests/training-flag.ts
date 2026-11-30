import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// TRAINING.open in src/consts/aiCohort.ts is a build-time flag. Specs read it from the source so
// the suite asserts the state the site was built in: the closed state today, and the original
// sales copy again if the flag is flipped back to true. Tests are registered only for the
// matching state, so nothing shows up as skipped.
const source = readFileSync(fileURLToPath(new URL('../src/consts/aiCohort.ts', import.meta.url)), 'utf8');
const flag = source.match(/export const TRAINING = \{[\s\S]*?\n\s*open:\s*(true|false)\b/);
if (!flag) throw new Error('could not read TRAINING.open from src/consts/aiCohort.ts');

export const TRAINING_OPEN = flag[1] === 'true';
