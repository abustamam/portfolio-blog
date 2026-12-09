// Which host serves which path. nginx.conf repeats AI_PREFIXES in its
// "# hosts:ai-prefixes" locations; scripts/check-hosts.mjs fails when they differ.
export const MAIN_ORIGIN = 'https://bustamam.tech';
export const AI_ORIGIN = 'https://ai.bustamam.tech';

/** Path prefixes served on AI_ORIGIN. Everything else is served on MAIN_ORIGIN. */
export const AI_PREFIXES = ['/ai-guides', '/ai-training', '/ai-quiz', '/ai-cohort', '/automation', '/consulting'];

export function isAiPath(pathname: string): boolean {
  const path = pathname.split(/[?#]/, 1)[0];
  return AI_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function originFor(pathname: string): string {
  return isAiPath(pathname) ? AI_ORIGIN : MAIN_ORIGIN;
}

/** `to` as a link from the page at `from`: root-relative on the same host, absolute across hosts. Anything that is not a root-relative path is returned as it is. */
export function hrefFrom(from: string, to: string): string {
  if (!to.startsWith('/') || to.startsWith('//')) return to;
  return isAiPath(from) === isAiPath(to) ? to : `${originFor(to)}${to}`;
}
