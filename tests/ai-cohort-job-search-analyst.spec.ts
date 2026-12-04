import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { PROMPT_FIELDS, assemblePrompt } from '../src/utils/promptBuilder';
import {
  ANALYST_CHECK_LINES, ANALYST_PRESETS, ANALYST_TAILOR_RESUME, FIND_NUMBERS, SQL_PRACTICE,
} from '../src/consts/guides/jobSearchAnalystPresets';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const PAGE = '/ai-cohort/job-search-data-analyst/';
const B = '#analyst-builder';
const html = () => readFileSync(`${DIST}${PAGE.slice(1)}index.html`, 'utf8');
const unescape = (s: string) => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

test.describe('data analyst job-search presets', () => {
  test('six presets, each with all five parts', () => {
    expect(ANALYST_PRESETS).toHaveLength(6);
    for (const p of ANALYST_PRESETS) {
      for (const f of PROMPT_FIELDS) expect(p[f].trim(), `${p.id}.${f}`).not.toBe('');
    }
  });

  test('the prompts keep the tool from supplying results, tools or answers', () => {
    expect(FIND_NUMBERS.task).toMatch(/Do not suggest numbers or results/);
    expect(ANALYST_TAILOR_RESUME.task).toMatch(/Name a tool only if my résumé already names it/);
    expect(ANALYST_TAILOR_RESUME.check).toMatch(/not in my original/);
    expect(ANALYST_TAILOR_RESUME.check).toMatch(/Do not add them to the résumé/);
    expect(SQL_PRACTICE.task).toMatch(/Do not show me a solution until I ask/);
  });
});

test.describe('data analyst job-search page', () => {
  test('is unlisted: noindex, out of the sitemap and the cohort nav', () => {
    expect(html()).toContain('<meta name="robots" content="noindex">');
    const sitemap = readFileSync(`${DIST}sitemap-0.xml`, 'utf8');
    expect(sitemap).not.toContain('job-search-data-analyst');
    const nav = html().match(/<nav class="cohort-nav"[\s\S]*?<\/nav>/)![0];
    expect(nav).not.toContain(PAGE);
  });

  test('each section prompt is its preset, in order', () => {
    const pres = [...html().matchAll(/<pre[^>]*><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => unescape(m[1]));
    expect(pres).toEqual(ANALYST_PRESETS.map((p) => assemblePrompt(p)));
  });

  test('the builder has the six chips and the check lines, and each section button fills it', async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator(`${B} [data-pb-chip]`)).toHaveCount(6);
    const checks = await page.locator(`${B} [data-pb-check]`).evaluateAll((bs) => bs.map((b) => b.getAttribute('data-pb-check')));
    expect(checks).toEqual(ANALYST_CHECK_LINES);
    for (const p of ANALYST_PRESETS) {
      await page.locator(`button[data-prompt-fill="${p.id}"]`).click();
      for (const f of PROMPT_FIELDS) await expect(page.locator(`${B} [data-pb-field="${f}"]`), `${p.id}.${f}`).toHaveValue(p[f]);
    }
  });

  test('links back to the public guide and carries no email address or phone number', async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator('.cohort-prose a[href="/ai-guides/job-search/"]').first()).toBeVisible();
    await expect(page.locator('.cohort-prose a[href="/ai-guides/job-search/#or-have-the-ai-tool-build-it"]')).toHaveCount(1);
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.\w+/);
    expect(text).not.toMatch(/\+?\d[\d\s().-]{7,}\d/);
  });
});
