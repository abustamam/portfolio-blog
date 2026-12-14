import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { HOME_FIGURES } from '../src/consts/homeFigures';

// Words that sell consulting. None may appear on a portfolio page.
const CONSULTING_WORDS = ['limited capacity', 'fractional', 'hire me', 'engagement', 'a few clients at a time', 'start a conversation'];

// protects=the home page has its five sections, in order, with the case studies in the order the issue gives;
// fails_when=a section is missing, reordered or renamed, or a case study is missing or out of order;
// no_claim=does not check what is inside a section beyond its heading and links, nor how it looks
test('the home page has five sections in order', async ({ page }) => {
  await page.goto('/');
  const labels = await page
    .locator('#terminal-inert-siblings > section')
    .evaluateAll((sections) =>
      sections.map((s) => document.getElementById(s.getAttribute('aria-labelledby') ?? '')?.textContent?.trim() ?? ''),
    );
  expect(labels).toEqual(['I build products and measure whether they worked.', 'Results', 'Career', 'Case studies', 'Contact']);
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
    ['salty', 'Salty / CDK Global', '/work/salty/'],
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

// protects=each headline number is stated once or twice on the whole home page outside the terminal (the strip, and at most one outcome sentence; 60% and 90% also in the hero subhead, so three), header and footer included;
// fails_when=a chart, caption or repeated sentence puts "81", "1,000 ms", "60%" or "90%" on the page past its limit, the terminal widget is missing, or the page text is empty so the count reads nothing;
// no_claim=does not check the terminal's own output, nor numbers other than these four
test('81 and 1,000 ms are not repeated outside the strip and one sentence', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#terminal-widget')).toHaveCount(1);
  const count = (text: string, re: RegExp) => text.match(re)?.length ?? 0;
  const pageText = await page.locator('body').innerText();
  const widgetText = await page.locator('#terminal-widget').innerText();
  // 60% and 90% are also in the hero subhead, so they may appear three times: hero, strip, one outcome sentence.
  for (const [re, max] of [[/\b81\b/g, 2], [/1,000 ms/g, 2], [/60%/g, 3], [/90%/g, 3]] as const) {
    const outside = count(pageText, re) - count(widgetText, re);
    expect(outside, `${re} outside the terminal`).toBeGreaterThanOrEqual(1);
    expect(outside, `${re} outside the terminal`).toBeLessThanOrEqual(max);
  }
});

// protects=each of the three numbers links to the case study it comes from, in the order edvo, salty, salty-ai, the Results section carries no $150M, and no tool count or skills list is on the home page (issue #282);
// fails_when=a number links to the wrong entry, a value changes or reorders, the $150M or S&P note returns to the Results section, a fourth figure returns, a 49 appears in the Results section, or the Stack list returns;
// no_claim=does not prove the numbers are true (scripts/home-figures.test.ts checks each against its work entry)
test('the three numbers link to their case studies', async ({ page }) => {
  await page.goto('/');
  const items = page.locator('[data-figure]');
  await expect(items).toHaveCount(HOME_FIGURES.length);
  const rows = await items.evaluateAll((els) =>
    els.map((el) => ({ entry: el.getAttribute('data-figure'), href: el.querySelector('a')?.getAttribute('href'), text: (el as HTMLElement).innerText.replace(/\s+/g, ' ') })),
  );
  expect(rows.map((r) => [r.entry, r.href])).toEqual([
    ['edvo', '/work/edvo/'],
    ['salty', '/work/salty/'],
    ['salty-ai', '/work/salty-ai/'],
  ]);
  expect(rows[0].text).toContain('1,000 ms → under 100 ms');
  expect(rows[1].text).toContain('60% → 90%');
  expect(rows[2].text).toContain('81 → 0');
  const results = await page.locator('section[aria-labelledby="numbers-heading"]').innerText();
  expect(results).not.toContain('$150M');
  expect(results).not.toContain('S&P');
  await expect(page.locator('[data-figure="gavelup"]')).toHaveCount(0);
  expect(results).not.toContain('49');
  await expect(page.locator('[aria-label="Most used skills"]')).toHaveCount(0);
  await expect(page.locator('#stack-heading')).toHaveCount(0);
});

// protects=the three figures sit in one row at 800px and at 1280px;
// fails_when=the Results grid has fewer than three columns at any width from 640px up (the old two-column layout wrapped the third figure at 800px), so a figure sits under the others;
// no_claim=does not check the figures' text or their widths, or the stacked layout below 640px
test('the three figures share one row at 800px and 1280px', async ({ page }) => {
  for (const width of [800, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const tops = await page.locator('[data-figure]').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
    expect(tops, `${width}px`).toHaveLength(HOME_FIGURES.length);
    expect(Math.max(...tops) - Math.min(...tops), `${width}px: figure tops ${tops}`).toBeLessThanOrEqual(2);
  }
});

// protects=the career chart at 1280px names six bars and the LayerOne marker, each one link to its work page, with acquisitions marked twice and nothing but names on the chart;
// fails_when=a bar or its link is missing or misdirected, a name or "acquired" is missing or doubled, an accessible name does not start with the shown name, the legend or a <title> returns, a link is under 24px, or the phone list shows;
// no_claim=does not check bar lengths or positions, hover styling, or that the takeaway reads in five seconds
test('the career chart at 1280px shows its bars, names and acquisitions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const chart = page.locator('[data-career-chart]');
  await expect(chart).toBeVisible();
  await expect(page.locator('[data-career-list]')).toBeHidden();
  await expect(chart.locator('[data-career-bar]')).toHaveCount(6);
  const barLinks = chart.locator('[data-career-link]:has([data-career-bar])');
  expect(await barLinks.evaluateAll((els) => els.map((e) => e.getAttribute('href')))).toEqual([
    '/work/conarrative/', '/work/xy-findables/', '/work/fullstack-labs/', '/work/salty/', '/work/salty-ai/', '/work/edvo/',
  ]);
  await expect(chart.locator('[data-career-link="layerone"]')).toHaveAttribute('href', '/work/layerone/');
  await expect(chart.locator('[data-career-link]')).toHaveCount(7);
  await expect(chart.locator('[data-career-link="layerone"] [data-career-marker]')).toHaveCount(1);
  const labels = await chart.locator('[data-career-label]').allInnerTexts();
  expect(labels.filter((l) => l !== 'acquired').sort()).toEqual(['CoNarrative', 'Edvo', 'FullStack Labs', 'LayerOne, acquired', 'Salty', 'XY']);
  expect(labels.filter((l) => /acquired/.test(l))).toHaveLength(2);
  const shown: Record<string, string> = { conarrative: 'CoNarrative', 'xy-findables': 'XY', 'fullstack-labs': 'FullStack Labs', salty: 'Salty', 'salty-ai': 'Salty', edvo: 'Edvo', layerone: 'LayerOne' };
  for (const link of await chart.locator('[data-career-link]').all()) {
    const id = (await link.getAttribute('data-career-link')) ?? '';
    const name = (await link.getAttribute('aria-label')) ?? '';
    expect(name.startsWith(shown[id]), id).toBe(true);
    expect((await link.boundingBox())?.height ?? 0, id).toBeGreaterThanOrEqual(24);
  }
  expect(await page.content()).not.toContain('Dark bars are jobs');
  await expect(chart.locator('title')).toHaveCount(0);
});

// protects=no chart label overlaps another label or a painted bar, and every label stays inside the chart, at 640px and 1280px;
// fails_when=two labels or a label and a bar intersect, or a label runs past the chart's left or right edge;
// no_claim=does not check the 375px layout (a list replaces the chart), label wording, or the diamonds
for (const width of [640, 1280]) {
  test(`career chart labels do not collide at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const boxes = await page.evaluate(() => {
      const rect = (el: Element) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, name: el.textContent ?? el.getAttribute('data-career-bar') ?? '' }; };
      const chart = document.querySelector('[data-career-chart]')!;
      return {
        chart: rect(chart),
        labels: [...chart.querySelectorAll('[data-career-label]')].map(rect),
        bars: [...chart.querySelectorAll('[data-career-bar]')].map(rect),
      };
    });
    const hit = (a: { l: number; r: number; t: number; b: number }, c: { l: number; r: number; t: number; b: number }) => a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b;
    expect(boxes.labels.length).toBe(7);
    for (const l of boxes.labels) {
      expect(l.l, l.name).toBeGreaterThanOrEqual(boxes.chart.l);
      expect(l.r, l.name).toBeLessThanOrEqual(boxes.chart.r);
      for (const b of boxes.bars) expect(hit(l, b), `${l.name} vs bar ${b.name}`).toBe(false);
    }
    for (let i = 0; i < boxes.labels.length; i++)
      for (let j = i + 1; j < boxes.labels.length; j++)
        expect(hit(boxes.labels[i], boxes.labels[j]), `${boxes.labels[i].name} vs ${boxes.labels[j].name}`).toBe(false);
  });
}

// protects=at 375px the chart is replaced by a list of seven links, newest first, with two acquisitions;
// fails_when=the chart shows on a phone, the list is hidden, a link is missing or out of order, or "acquired" is not on exactly two lines;
// no_claim=does not check the list's styling or the page's horizontal overflow (the phone test below)
test('the career list replaces the chart at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await expect(page.locator('[data-career-chart]')).toBeHidden();
  const list = page.locator('[data-career-list]');
  await expect(list).toBeVisible();
  expect(await list.locator('a').evaluateAll((els) => els.map((e) => e.getAttribute('href')))).toEqual([
    '/work/salty-ai/', '/work/salty/', '/work/edvo/', '/work/fullstack-labs/', '/work/xy-findables/', '/work/layerone/', '/work/conarrative/',
  ]);
  await expect(list.locator('li', { hasText: 'acquired' })).toHaveCount(2);
});

// protects=a visible "Full work history →" link to /work/ sits under the career chart at 1280px and under the list at 375px;
// fails_when=the link is missing, hidden at either width, or points elsewhere;
// no_claim=does not check its styling or that /work/ renders
for (const width of [375, 1280]) {
  test(`the career section links to the full work history at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const link = page.locator('section[aria-labelledby="career-heading"]').getByRole('link', { name: 'Full work history →' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', '/work/');
  });
}

// protects=a visitor reaches the résumé, GitHub and the email from the last section, and the home carries no consulting pitch;
// fails_when=the PDF, GitHub or LinkedIn link is missing or has another href, a mailto call to action appears outside contact, a consulting word comes back, or the contact section does not hold exactly four links;
// no_claim=does not check the PDF itself (scripts/check-resume.mjs) or the page at 375px ('the home fits 375x812 with its primary link above the fold')
test('the home has the résumé and contact links and no consulting text', async ({ page }) => {
  await page.goto('/');
  const contact = page.locator('section[aria-labelledby="contact-heading"]');
  await expect(contact.getByRole('link', { name: /Résumé/ })).toHaveAttribute('href', '/rasheed-bustamam-resume.pdf');
  await expect(contact.getByRole('link', { name: /GitHub/ })).toHaveAttribute('href', 'https://github.com/abustamam');
  await expect(contact.getByRole('link', { name: /LinkedIn/ })).toHaveAttribute('href', 'https://www.linkedin.com/in/abustamam');
  await expect(contact.locator('a[href="mailto:info@bustamam.tech"]')).toHaveCount(1);
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(1);
  const body = (await page.locator('body').innerText()).toLowerCase();
  for (const w of CONSULTING_WORDS) expect(body, w).not.toContain(w);
  await expect(contact.getByRole('link')).toHaveCount(4);
});

// protects=the four contact links sit in one row at 1280px and stack at 375px with no sideways scroll;
// fails_when=the row wraps at desktop width, the links stay in a column at 1280px, or they overflow the viewport at 375px;
// no_claim=does not check the links' targets (the test above does) or the page at other widths
test('the contact links share a row at 1280px and stack at 375px', async ({ page }) => {
  const tops = () => page.locator('section[aria-labelledby="contact-heading"] a').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const wide = await tops();
  expect(wide).toHaveLength(4);
  expect(Math.max(...wide) - Math.min(...wide)).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 375, height: 812 });
  const narrow = await tops();
  expect(new Set(narrow).size).toBe(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
          'Rasheed Bustamam is a product engineer in California: Senior Software Engineer at Salty, with 10+ years taking products from idea to production.',
        );
      } else {
        expect(body).not.toContain('consulting');
      }
    });
  }
});

// protects=/about carries the 60% to 90% result and the Rust engine, and no longer calls the author a product engineer in its prose;
// fails_when=the CDK sentence or the Rust and WebAssembly clause is missing, or "product engineer" is in the page body;
// no_claim=does not check the page's meta description or the rest of the prose
test('/about/ states the quote success result and the Rust engine', async ({ page }) => {
  await page.goto('/about/');
  const body = await page.locator('.about-prose').innerText();
  expect(body).toContain('from 60% to 90% in two months');
  expect(body).toContain('Rust and WebAssembly');
  expect(body).toContain('a software engineer in California');
  expect(body).toContain('were failing at carrier sites');
  expect((await page.locator('#terminal-inert-siblings').innerText()).toLowerCase()).not.toContain('product engineer');
  expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('ai-native');
});

// protects=/about leads with the work (case-study links, a PDF résumé, an email link), stays at reading width, and /contact offers the résumé;
// fails_when=an about link goes missing, .about-prose is wider than 672px at 1280x900, the page says open to / available for / hire me, or the contact page loses the résumé link or says collaborations;
// no_claim=does not check the wording of the prose beyond those phrases, or the pages at other viewport widths
test.describe('about and contact read for an employer', () => {
  test('/about/ links the work and stays at reading width', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/about/');
    const prose = page.locator('.about-prose');
    for (const href of ['/work/salty-ai/', '/work/salty/', '/work/edvo/', '/rasheed-bustamam-resume.pdf', 'mailto:info@bustamam.tech']) {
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
// fails_when=LinkedIn is missing or the page ships an empty <pre> (the `stack` command is checked in terminal.spec.ts);
// no_claim=does not check how a particular reader or crawler converts the page
test('the home links LinkedIn and reads cleanly as plain text', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: /LinkedIn/ })).toHaveAttribute('href', 'https://www.linkedin.com/in/abustamam');
  expect(await page.locator('pre').evaluateAll((ps) => ps.filter((p) => !p.textContent?.trim()).length)).toBe(0);
});
