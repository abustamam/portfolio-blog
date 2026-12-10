import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

// Words that sell consulting. None may appear on a portfolio page.
const CONSULTING_WORDS = ['limited capacity', 'fractional', 'hire me', 'engagement', 'a few clients at a time', 'start a conversation'];

// protects=the home page has its four sections, in order, with the case studies in the order the issue gives;
// fails_when=a section is missing, reordered or renamed, or a case study is missing or out of order;
// no_claim=does not check what is inside a section beyond its heading and links, nor how it looks
test('the home page has four sections in order', async ({ page }) => {
  await page.goto('/');
  const labels = await page
    .locator('#terminal-inert-siblings > section')
    .evaluateAll((sections) =>
      sections.map((s) => document.getElementById(s.getAttribute('aria-labelledby') ?? '')?.textContent?.trim() ?? ''),
    );
  expect(labels).toEqual(['Product engineer for AI-native teams.', 'Results', 'Case studies', 'Stack']);
  const cases = await page.locator('[data-case-study]').evaluateAll((els) => els.map((e) => e.getAttribute('data-case-study')));
  expect(cases).toEqual(['salty-ai', 'edvo', 'salty']);
  for (const id of cases) {
    const card = page.locator(`[data-case-study="${id}"]`);
    await expect(card.getByRole('link', { name: 'Read the case study →' })).toHaveAttribute('href', `/work/${id}/`);
  }
});

// protects=a case-study row says its result once, as a company heading linked to its page and the outcome sentence, with no chart and no problem sentence;
// fails_when=a row holds a figure, its h3 is not the company name linked to /work/<id>/, the "linear scale" caption returns, or the problem sentence is back;
// no_claim=does not check the outcome wording (the work entries own it) or how the row looks
test('a case-study row is the company, its role and dates, and the outcome', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-case-study] figure')).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toContain('linear scale');
  const rows = await page.locator('[data-case-study]').evaluateAll((els) =>
    els.map((el) => {
      const h3 = el.querySelector('h3');
      return { id: el.getAttribute('data-case-study'), heading: h3?.textContent?.trim(), href: h3?.querySelector('a')?.getAttribute('href'), text: (el as HTMLElement).innerText };
    }),
  );
  expect(rows.map((r) => [r.id, r.heading, r.href])).toEqual([
    ['salty-ai', 'Salty (formerly Embedded Insurance)', '/work/salty-ai/'],
    ['edvo', 'Edvo', '/work/edvo/'],
    ['salty', 'Salty', '/work/salty/'],
  ]);
  // every row must not repeat its own entry's problem sentence (read from the entry's frontmatter)
  for (const row of rows) {
    const file = fileURLToPath(new URL(`../src/content/work/${row.id}.md`, import.meta.url));
    expect(existsSync(file), `${file} exists`).toBe(true);
    const m = readFileSync(file, 'utf8').match(/^problem:\s*"(.+)"\s*$/m);
    expect(m, `${row.id} has a problem: field`).not.toBeNull();
    const lead = m![1].replace(/\s+/g, ' ').slice(0, 40);
    expect(lead.length, `${row.id} problem lead`).toBeGreaterThan(20);
    expect(row.text.replace(/\s+/g, ' '), `${row.id} row repeats its problem sentence`).not.toContain(lead);
  }
});

// protects=each headline number is stated once or twice on the whole home page outside the terminal (the strip, and at most one outcome sentence), header and footer included;
// fails_when=a chart, caption or repeated sentence puts "81" or "1,000 ms" on the page a third time, the terminal widget is missing, or the page text is empty so the count reads nothing;
// no_claim=does not check the terminal's own output, nor numbers other than these two
test('81 and 1,000 ms are not repeated outside the strip and one sentence', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#terminal-widget')).toHaveCount(1);
  const count = (text: string, re: RegExp) => text.match(re)?.length ?? 0;
  const pageText = await page.locator('body').innerText();
  const widgetText = await page.locator('#terminal-widget').innerText();
  for (const re of [/\b81\b/g, /1,000 ms/g]) {
    const outside = count(pageText, re) - count(widgetText, re);
    expect(outside, `${re} outside the terminal`).toBeGreaterThanOrEqual(1);
    expect(outside, `${re} outside the terminal`).toBeLessThanOrEqual(2);
  }
});

// protects=each of the four numbers links to the case study it comes from, and the sourced figure keeps its source note;
// fails_when=a number links to the wrong entry, a value changes, or the ~$150M note is dropped;
// no_claim=does not prove the numbers are true (scripts/home-figures.test.ts checks each against its work entry)
test('the four numbers link to their case studies', async ({ page }) => {
  await page.goto('/');
  const items = page.locator('[data-figure]');
  await expect(items).toHaveCount(4);
  const rows = await items.evaluateAll((els) =>
    els.map((el) => ({ entry: el.getAttribute('data-figure'), href: el.querySelector('a')?.getAttribute('href'), text: (el as HTMLElement).innerText.replace(/\s+/g, ' ') })),
  );
  expect(rows.map((r) => [r.entry, r.href])).toEqual([
    ['edvo', '/work/edvo/'],
    ['salty-ai', '/work/salty-ai/'],
    ['salty', '/work/salty/'],
    ['gavelup', '/work/gavelup/'],
  ]);
  expect(rows[0].text).toContain('1,000 ms → under 100 ms');
  expect(rows[1].text).toContain('81 → 0');
  expect(rows[2].text).toContain('~$150M');
  expect(rows[2].text).toContain('S&P Capital IQ');
  expect(rows[3].text).toContain('49');
});

// protects=the career timeline is hidden from the home page, in the rendered page, until issue 248 restores it;
// fails_when=the career section or its heading renders, or its markup or legend text appears in the rendered page;
// no_claim=does not check the other sections or that the component still builds
test('the career timeline is not on the home page', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#career-heading')).toHaveCount(0);
  expect(await page.content()).not.toContain('Dark bars are jobs');
  expect(await page.content()).not.toContain('career-heading');
});

// protects=a visitor reaches the résumé, GitHub and the email from the last section, and the home carries no consulting pitch;
// fails_when=the PDF or GitHub link is missing, a mailto call to action appears outside contact, or a consulting word comes back;
// no_claim=does not check the PDF itself (scripts/check-resume.mjs) or the page at 375px (the next test)
test('the home has the résumé and contact links and no consulting text', async ({ page }) => {
  await page.goto('/');
  const contact = page.locator('section[aria-labelledby="stack-heading"]');
  await expect(contact.getByRole('link', { name: /Résumé/ })).toHaveAttribute('href', '/rasheed-bustamam-resume.pdf');
  await expect(contact.getByRole('link', { name: /GitHub/ })).toHaveAttribute('href', 'https://github.com/abustamam');
  await expect(contact.locator('a[href="mailto:admin@bustamam.tech"]')).toHaveCount(1);
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(1);
  const body = (await page.locator('body').innerText()).toLowerCase();
  for (const w of CONSULTING_WORDS) expect(body, w).not.toContain(w);
  // The stack list is the twelve most common skills, each with a count.
  await expect(contact.getByRole('list', { name: /Most used skills/ }).locator('li')).toHaveCount(12);
});

// protects=the home fits a phone: no sideways scroll and the primary link is above the fold;
// fails_when=any element is wider than the viewport at 375px, or "See my work" starts below 812px;
// no_claim=does not check the pages other than the home
test('the home fits 375x812 with its primary link above the fold', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await page.getByRole('link', { name: 'See my work' }).boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(812);
});

// protects=/about, /contact and a post carry no consulting pitch, and /about points to the AI host for the practice;
// fails_when=a consulting word returns on any of them, or the about page loses its one link to Bustamam Technology;
// no_claim=does not check the AI host's own pages, which keep their consulting copy
test.describe('portfolio pages carry no consulting text', () => {
  for (const path of ['/about/', '/contact/', '/writing/six-ways-i-fooled-myself-benchmarking/']) {
    test(`${path}`, async ({ page }) => {
      await page.goto(path);
      const body = (await page.locator('#terminal-inert-siblings').innerText()).toLowerCase();
      for (const w of CONSULTING_WORDS) expect(body, w).not.toContain(w);
      if (path === '/about/') {
        await expect(page.getByRole('link', { name: 'Bustamam Technology', exact: true })).toHaveAttribute('href', 'https://ai.bustamam.tech/consulting/');
        await expect(page.locator('meta[name="description"]')).toHaveAttribute(
          'content',
          'Rasheed Bustamam is a senior software engineer at Salty (formerly Embedded Insurance), working remotely from California.',
        );
      } else {
        expect(body).not.toContain('consulting');
      }
    });
  }
});

// protects=/about leads with the work (case-study links, a PDF résumé, an email link), stays at reading width, and /contact offers the résumé;
// fails_when=an about link goes missing, .about-prose is wider than 672px at 1280x900, the page says open to / available for / hire me, or the contact page loses the résumé link or says collaborations;
// no_claim=does not check the wording of the prose beyond those phrases, or the pages at other viewport widths
test.describe('about and contact read for an employer', () => {
  test('/about/ links the work and stays at reading width', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/about/');
    const prose = page.locator('.about-prose');
    for (const href of ['/work/salty-ai/', '/work/salty/', '/work/edvo/', '/rasheed-bustamam-resume.pdf', 'mailto:admin@bustamam.tech']) {
      await expect(prose.locator(`a[href="${href}"]`), href).not.toHaveCount(0);
    }
    const box = await prose.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(672);
    const body = (await page.locator('#terminal-inert-siblings').innerText()).toLowerCase();
    for (const w of ['open to', 'available for', 'hire me']) expect(body, w).not.toContain(w);
  });

  test('/contact/ links the résumé and drops collaborations', async ({ page }) => {
    await page.goto('/contact/');
    await expect(page.locator('a[href="/rasheed-bustamam-resume.pdf"]')).not.toHaveCount(0);
    const body = (await page.locator('#terminal-inert-siblings').innerText()).toLowerCase();
    expect(body).not.toContain('collaborations');
  });
});

// protects=the contact list links LinkedIn, and the page ships no empty code block;
// fails_when=LinkedIn is missing or the page ships an empty <pre> (the Stack list is checked in terminal.spec.ts);
// no_claim=does not check how a particular reader or crawler converts the page
test('the home links LinkedIn and reads cleanly as plain text', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: /LinkedIn/ })).toHaveAttribute('href', 'https://www.linkedin.com/in/abustamam');
  expect(await page.locator('pre').evaluateAll((ps) => ps.filter((p) => !p.textContent?.trim()).length)).toBe(0);
});
