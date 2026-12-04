// Presets for the unlisted handout /ai-cohort/job-search-data-analyst/: the
// public job-search guide's method (src/consts/guides/jobSearchPresets.ts),
// rewritten for a data analyst. One invented person and one invented posting
// run through all six, and the page labels them as an illustration. Nobody
// real is named; the hiring manager is a placeholder (PERSON-1).
import type { PromptPreset } from '../../utils/promptBuilder';

/** The invented person's experience, as they would write it down. */
const EXPERIENCE =
  'My experience: operations analyst at a regional logistics company since 2022. I write SQL against our shipments database, keep the weekly on-time delivery report in Excel, and built a Power BI dashboard that the warehouse managers use every Monday. Before that, two years as a customer service lead, where I tracked complaint reasons in a spreadsheet.';

/** The posting, as the reader would paste it: only the lines that matter. */
const POSTING =
  'The posting (key lines): Data analyst at an online retailer. Write SQL to pull and join sales and customer data. Build and maintain dashboards in Tableau or Power BI. Explain findings to non-technical teams. Python is a plus. Experience with A/B test results is a plus.';

/** Before tailoring: draw out the real results, without the tool supplying any. */
export const FIND_NUMBERS: PromptPreset = {
  id: 'find-numbers',
  label: 'Find my real results',
  situation:
    'I am a data analyst applying for jobs. My résumé lists what I did but not what changed because of it. I know the results better than any tool, but I need help remembering them.',
  task:
    'Interview me about each project in my experience below, one project at a time. Ask what changed because of the work: time saved, errors caught, decisions made, who used it and how often. Wait for my answer before the next question. Do not suggest numbers or results. They have to come from me.',
  input: EXPERIENCE,
  format:
    'One question at a time. When we have covered every project, a list of one-line results in my own words, each marked with how I know it (I measured it, someone told me, or my estimate).',
  check:
    'Flag any result where I sounded unsure, so I can check it before it goes on my résumé.',
};

export const ANALYST_FIND_TITLES: PromptPreset = {
  id: 'analyst-find-titles',
  label: 'Find job titles to search for',
  situation:
    'I am an operations analyst looking for my next job in data. I am not sure which titles to type into the job boards besides "data analyst".',
  task:
    'Suggest six to eight job titles I could search for, based on my experience below. For each title, list the tools and keywords postings for that title often ask for. Do not look up or list open jobs. I will search the job boards myself.',
  input: EXPERIENCE,
  format:
    'A table with four columns: job title, tools and keywords postings use, the part of my experience that fits, and what I would need to learn first.',
  check: 'After the table, say which titles are a stretch for me and why.',
};

export const ANALYST_TAILOR_RESUME: PromptPreset = {
  id: 'analyst-tailor-resume',
  label: 'Tailor my résumé',
  situation:
    'I am applying for one job: data analyst at an online retailer. My résumé is attached. It is accurate, and I redacted my contact details, my references and my employer\'s internal figures from it.',
  task:
    'Make my résumé better for this one posting. Reorder and reword what is already there so the parts that match the posting come first. Name a tool only if my résumé already names it. Do not add any experience, tool, skill, qualification, number or date that is not in my résumé.',
  input: POSTING,
  format:
    'Plain text, one page: a three-line summary, a skills line with only the tools I listed, then each role with up to four bullet points that start with what I did and end with what changed. Keep my dates and job titles exactly as they are.',
  check:
    'After the résumé, list two things. First, anything in it that is not in my original. Second, tools or skills the posting asks for that my résumé does not show, so I can decide whether to learn them or leave them out. Do not add them to the résumé.',
};

export const ANALYST_COVER_LETTER: PromptPreset = {
  id: 'analyst-cover-letter',
  label: 'Write a cover letter',
  situation:
    'I am applying for data analyst at an online retailer. The hiring manager is PERSON-1. I want a cover letter that sounds like me, not like a template.',
  task:
    'Arrange my notes below into a short cover letter. Use my facts and my words wherever you can. Your job is the order and the structure, not new content.',
  input:
    'Why this job: I want to work closer to customers than shipments, and I already shop with them. What I bring: three years of SQL and reporting at a logistics company. The dashboard I built is the first thing the warehouse managers open every Monday. What I am still learning: Python, which I use for small scripts but not at work yet. One thing from the posting I can do on day one: explain a finding to people who do not read SQL, because that is my Monday meeting.',
  format:
    'Under 200 words, three short paragraphs, plain words. No stock opening such as "I am writing to express my interest", and no words I did not use, such as "passionate", "data-driven" or "leverage".',
  check:
    'After the letter, list every claim in it that is not in my notes. Then list any phrase that sounds like a template, so I can rewrite it in my own words.',
};

export const SQL_PRACTICE: PromptPreset = {
  id: 'sql-practice',
  label: 'Practice SQL questions',
  situation:
    'I have a technical interview for a data analyst job at an online retailer. The posting asks for SQL that joins sales and customer data. I want to practice writing queries without looking anything up.',
  task:
    'Give me one SQL question at a time, the way an interviewer would ask it out loud. Describe the tables first. Wait for my query. Then tell me whether it answers the question, what would break on messy data (nulls, duplicates, ties), and ask one follow-up that changes the question a little. Do not show me a solution until I ask for one.',
  input:
    'Use two invented tables: orders (order_id, customer_id, order_date, amount, status) and customers (customer_id, signup_date, region). Start with a join and a GROUP BY, then move to window functions and date logic.',
  format:
    'Five questions, each a little harder. Keep each question to three sentences or fewer. At the end, a short list: what I got right, and the one pattern to practice again.',
  check:
    'If you are not sure my query would run, say so instead of guessing. Tell me when your answer depends on which database it runs on.',
};

export const PROJECT_WALKTHROUGH: PromptPreset = {
  id: 'project-walkthrough',
  label: 'Explain a project out loud',
  situation:
    'I have an interview for data analyst at an online retailer. They will ask me to walk through a project. I want to practice explaining my weekly on-time delivery dashboard to someone who does not know logistics.',
  task:
    'Play the hiring manager. Ask me to walk through the project, then ask follow-ups the way a real interviewer would: where the data came from, how I cleaned it, what I would do differently, and what someone decided because of it. One question at a time, and wait for my answer.',
  input: POSTING,
  format:
    'Six questions in total. After each answer, tell me in two or three sentences what was clear and where I lost you. At the end, rewrite my answer to the first question as a 60-second version, using only what I said.',
  check:
    'Base your feedback only on what I actually said. Tell me when you are guessing what the employer wants.',
};

export const ANALYST_PRESETS: PromptPreset[] = [
  FIND_NUMBERS, ANALYST_FIND_TITLES, ANALYST_TAILOR_RESUME, ANALYST_COVER_LETTER, SQL_PRACTICE, PROJECT_WALKTHROUGH,
];

/** Tap-to-add Check lines for an analyst's job-search prompts. */
export const ANALYST_CHECK_LINES: string[] = [
  'List anything in the result that is not in my original.',
  'Name a tool only if I named it first.',
  'Keep every date, job title and employer name exactly as I gave them.',
  'Tell me when you are guessing what the employer wants.',
];
