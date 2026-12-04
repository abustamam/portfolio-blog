// Data for the "Or have the AI tool build it" part of /ai-guides/job-search/:
// what each app offers for a small tracker that keeps what you type into it.
//
// Every fact was read on the company's own page on its `checked` date and
// links that page as `source`. Nothing here is from memory or a third-party
// article. When the company's page did not say, `confirmed` is false and the
// page shows "Check the company's page" with the link instead of a claim.
//
// Re-check every quarter: open each `source`, update `text` and `checked`.
// The section's "last checked" date is the oldest `checked` in this file.
import type { Fact, ToolId } from './aiTools';

export { UNCONFIRMED, type Fact } from './aiTools';

export type TrackerKey = 'called' | 'plan' | 'start' | 'who' | 'lost';

export const TRACKER_LABELS: Record<TrackerKey, string> = {
  called: 'What it is called',
  plan: 'Which plans',
  start: 'Where to start',
  who: 'Who can see your entries',
  lost: 'What can lose them',
};

export const TRACKER_ORDER: TrackerKey[] = ['called', 'plan', 'start', 'who', 'lost'];

export interface TrackerApp {
  id: ToolId;
  name: string;
  facts: Record<TrackerKey, Fact>;
}

const CHECKED = '2026-12-04';

const CHATGPT_SITES = 'https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites';
const GEMINI_CANVAS = 'https://support.google.com/gemini/answer/16047321?hl=en';
const GEMINI_CANVAS_SAFETY = 'https://support.google.com/gemini/answer/16419134?hl=en';
const COPILOT_PAGES = 'https://support.microsoft.com/en-us/microsoft-365-copilot/get-started-with-microsoft-365-copilot-pages';
const COPILOT_PAGES_FAQ = 'https://support.microsoft.com/en-us/topic/frequently-asked-questions-about-microsoft-365-copilot-pages-aaffb2d7-cbd7-4b57-a69a-69a29bd03685';
const CLAUDE_ARTIFACTS = 'https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them';
const CLAUDE_SHARE = 'https://support.claude.com/en/articles/9547008-share-artifacts';

const fact = (text: string, source: string, confirmed: boolean): Fact => ({ text, source, checked: CHECKED, confirmed });
const unknown = (source: string): Fact => fact('(not stated)', source, false);

export const TRACKER_APPS: TrackerApp[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    facts: {
      called: fact('ChatGPT Sites: a small website or app with its own database.', CHATGPT_SITES, true),
      plan: fact('Plus and Pro, and Business and Enterprise workspaces. Not on Free or Go.', CHATGPT_SITES, true),
      start: fact('On the web, select Work, then describe it in the chat. Use the word “website”, or mention @Sites.', CHATGPT_SITES, true),
      who: fact('New Sites are private to you. The Share settings can open one to people you invite, your workspace, or the public.', CHATGPT_SITES, true),
      lost: fact('Deleting a Site is permanent. Restoring an earlier version brings back the code, not your entries. There is no built-in backup of the records.', CHATGPT_SITES, true),
    },
  },
  {
    id: 'gemini',
    name: 'Gemini',
    facts: {
      called: fact('An app made in Canvas. Gemini sets up a database for it when the app needs to save data.', GEMINI_CANVAS_SAFETY, true),
      plan: unknown(GEMINI_CANVAS),
      start: fact('At gemini.google.com, click Add Files below the text box, then Canvas, then describe the app.', GEMINI_CANVAS, true),
      who: fact('Before you share it, only the person using the app can see or edit its data. Anyone with the public link to a shared app that shares data can view and edit all of it.', GEMINI_CANVAS_SAFETY, true),
      lost: unknown(GEMINI_CANVAS_SAFETY),
    },
  },
  {
    id: 'copilot',
    name: 'Copilot',
    facts: {
      called: fact('Copilot Pages: an editable page, not an app. You keep the table up to date yourself, or ask Copilot to change it.', COPILOT_PAGES, true),
      plan: fact('Microsoft 365 Personal, Family, Premium or Pro, or a work account with SharePoint or OneDrive. The pages do not mention a free account.', COPILOT_PAGES_FAQ, true),
      start: fact('At copilot.cloud.microsoft, the + button left of the prompt box, then More, then Draft page or code. Or Edit in Pages under any answer.', COPILOT_PAGES, true),
      who: unknown(COPILOT_PAGES_FAQ),
      lost: fact('Pages stay until you delete them.', COPILOT_PAGES, true),
    },
  },
  {
    id: 'claude',
    name: 'Claude',
    facts: {
      called: fact('An artifact that stores data. Artifacts are on every plan, including Free.', CLAUDE_ARTIFACTS, true),
      plan: fact('Storing data is listed for Pro, Max, Ultra, Team and Enterprise. Free is not on the list.', CLAUDE_ARTIFACTS, true),
      start: fact('Describe it in a chat. Everything you make is saved to Artifacts, at claude.ai/artifacts.', CLAUDE_ARTIFACTS, true),
      who: fact('Artifacts start private to you. If you share one, “shared” storage shows everyone the same entries; “personal” storage keeps each person’s own.', CLAUDE_SHARE, true),
      lost: fact('Unpublishing a published artifact permanently deletes the data stored in it.', CLAUDE_SHARE, true),
    },
  },
];

/** Every fact the section shows. */
export const allTrackerFacts = (): Fact[] => TRACKER_APPS.flatMap((a) => TRACKER_ORDER.map((k) => a.facts[k]));

/** The section's "last checked" date: the oldest `checked` of any fact it shows. */
export const trackerOldestChecked = (): string =>
  allTrackerFacts()
    .map((f) => f.checked)
    .sort()[0];

/** Every source the section links, for the page's link allowlist test. */
export const trackerSources = (): string[] => [...new Set(allTrackerFacts().map((f) => f.source))];
