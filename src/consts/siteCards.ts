// Social cards for pages that have no card of their own (see BaseHead.astro).
// One source of text: src/pages/og/[...slug].png.ts renders each to /og/<id>.png.
import { AI_ORIGIN, MAIN_ORIGIN, isAiPath } from './hosts';

const bare = (origin: string) => origin.replace(/^https?:\/\//, '');

export interface SiteCard {
  id: 'default' | 'consulting' | 'automation' | 'demo';
  /** Footer host printed on the card. */
  host: string;
  eyebrow: string;
  title: string;
  subtitle: string;
}

export const SITE_CARDS: SiteCard[] = [
  {
    id: 'default',
    host: bare(MAIN_ORIGIN),
    eyebrow: 'Rasheed Bustamam',
    title: 'Product engineer for AI-native teams',
    subtitle: 'Senior Software Engineer at Salty · ex-Staff at CDK Global',
  },
  {
    id: 'consulting',
    host: bare(AI_ORIGIN),
    eyebrow: 'Rasheed Bustamam',
    title: 'Fractional founding engineer and technical advisor',
    subtitle: 'Four years as a founding engineer · two acquisitions',
  },
  {
    id: 'automation',
    host: bare(AI_ORIGIN),
    eyebrow: 'Automation for small businesses',
    title: 'Every new request sorted and answered in draft',
    subtitle: 'You press send',
  },
  {
    id: 'demo',
    host: 'ai-demo.bustamam.tech',
    eyebrow: 'Bustamam Technology',
    title: 'Client intake demo',
    subtitle: 'Fill in the form, see what the owner receives',
  },
];

/** The card for a page that has no card of its own. */
export function siteCardImage(pathname: string): string {
  const path = pathname.split(/[?#]/, 1)[0].replace(/\/?$/, '/');
  if (path.startsWith('/consulting/')) return '/og/consulting.png';
  if (path === '/automation/') return '/og/automation.png';
  if (isAiPath(path)) return '/og/ai/guides.png';
  return '/og/default.png';
}
