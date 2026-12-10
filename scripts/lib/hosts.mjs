// Reads which path belongs to which host from src/consts/hosts.ts, the one list, for the build
// checks that run under plain node (which cannot import a .ts file). Same parse as
// scripts/build-ai-sitemap.mjs; scripts/check-hosts.mjs fails the build when the list has an
// element this cannot read.
import { readFileSync } from 'node:fs';

export function loadHosts(sourcePath = 'src/consts/hosts.ts') {
  const source = readFileSync(sourcePath, 'utf8');
  const list = source.match(/export const AI_PREFIXES = \[([^\]]*)\]/);
  const mainOrigin = source.match(/export const MAIN_ORIGIN = '([^']+)'/)?.[1];
  const aiOrigin = source.match(/export const AI_ORIGIN = '([^']+)'/)?.[1];
  if (!list || !mainOrigin || !aiOrigin) throw new Error(`could not read AI_PREFIXES, MAIN_ORIGIN and AI_ORIGIN from ${sourcePath}`);
  const stripped = list[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const prefixes = [...stripped.matchAll(/(['"`])(\/[a-z0-9-]+)\1/g)].map((m) => m[2]);
  if (prefixes.length === 0) throw new Error(`AI_PREFIXES in ${sourcePath} has no entries`);
  const isAiPath = (pathname) => {
    const path = pathname.split(/[?#]/, 1)[0];
    return prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  };
  return { mainOrigin, aiOrigin, prefixes, isAiPath, originFor: (pathname) => (isAiPath(pathname) ? aiOrigin : mainOrigin) };
}
