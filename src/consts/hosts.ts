// Which host serves which path. nginx.conf repeats AI_PREFIXES in its
// "# hosts:ai-prefixes" locations; scripts/check-hosts.mjs fails when they differ.
export const MAIN_ORIGIN = 'https://bustamam.tech';
export const AI_ORIGIN = 'https://ai.bustamam.tech';

/** Path prefixes served on AI_ORIGIN. Everything else is served on MAIN_ORIGIN. */
export const AI_PREFIXES = ['/ai-guides', '/ai-training', '/ai-quiz', '/ai-cohort', '/automation', '/consulting'];

export function isAiPath(pathname: string): boolean {
  return AI_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function originFor(pathname: string): string {
  return isAiPath(pathname) ? AI_ORIGIN : MAIN_ORIGIN;
}

/** The href for a link on the page at `from` to the path `to`: root-relative on one host, absolute across hosts. */
export function hrefFrom(from: string, to: string): string {
  return isAiPath(from) === isAiPath(to) ? to : `${originFor(to)}${to}`;
}
