import { test, expect } from '@playwright/test';
import { TRAINING_OPEN } from './training-flag';

// Which primary-nav item is marked as the section the page belongs to.
// null: the page belongs to none of them, so nothing is marked.
const CASES: [path: string, label: string | null, exact: boolean][] = [
  ['/', null, false],
  ['/colophon/', null, false],
  ['/writing/', 'writing', true],
  ['/series/', 'writing', false],
  ['/work/', 'work', true],
  ['/about/', 'about', true],
  ['/contact/', 'contact', true],
  ['/ai-guides/', 'ai guides', true],
  ['/ai-guides/prompt/', 'ai guides', false],
  // While sign-ups are closed the nav has no training item, so these pages mark nothing.
  ['/ai-training/', TRAINING_OPEN ? 'ai training' : null, true],
  ['/ai-quiz/', TRAINING_OPEN ? 'ai training' : null, false],
  ['/ai-cohort/', TRAINING_OPEN ? 'ai training' : null, false],
];

test.describe('site header: current section', () => {
  for (const [path, label, exact] of CASES) {
    test(`${path} marks ${label ?? 'nothing'}`, async ({ page }) => {
      await page.goto(path);
      for (const nav of ['Primary', 'Mobile primary']) {
        const current = page.locator(`nav[aria-label="${nav}"] a[aria-current]`);
        if (label === null) {
          await expect(current, nav).toHaveCount(0);
          continue;
        }
        await expect(current, nav).toHaveCount(1);
        expect((await current.textContent())?.trim(), nav).toBe(label);
        // "page" only on the link to this very page; a section ancestor is "true".
        await expect(current, nav).toHaveAttribute('aria-current', exact ? 'page' : 'true');
      }
      // The desktop nav inks the current item and mutes the rest.
      const inked = await page
        .locator('nav[aria-label="Primary"] a')
        .evaluateAll((as) => as.filter((a) => a.classList.contains('text-ink')).map((a) => a.textContent?.trim()));
      expect(inked).toEqual(label === null ? [] : [label]);
      // The drawer links are all ink, so the current one is set in a heavier weight.
      const heavier = await page.locator('nav[aria-label="Mobile primary"] a').evaluateAll((as) => {
        const weight = (a: Element) => Number(getComputedStyle(a).fontWeight);
        const base = Math.min(...as.map(weight));
        return as.filter((a) => weight(a) > base).map((a) => a.textContent?.trim());
      });
      expect(heavier).toEqual(label === null ? [] : [label]);
    });
  }
});

// protects=on an AI page the links to writing, work and about are absolute main-host URLs and the AI links stay root-relative, in the header, the drawer and the footer;
// fails_when=a nav or footer link to /writing, /work or /about is root-relative on an AI page (it would 404 on the AI host), or an AI link is made absolute;
// no_claim=does not follow the links, and does not cover the brand logo link
test.describe('AI host header and footer', () => {
  for (const path of ['/ai-guides/', '/ai-guides/prompt/', '/consulting/', '/consulting/contact/']) {
    test(`${path} links back to the main host with absolute URLs`, async ({ page }) => {
      await page.goto(path);
      for (const nav of ['Primary', 'Mobile primary']) {
        const hrefs = await page.locator(`nav[aria-label="${nav}"] a`).evaluateAll((as) => as.map((a) => a.getAttribute('href')));
        expect(hrefs, nav).toEqual([
          '/ai-guides/',
          ...(TRAINING_OPEN ? ['/ai-training/'] : []),
          '/consulting/',
          'https://bustamam.tech/writing',
          'https://bustamam.tech/work',
          'https://bustamam.tech/about',
          ...(nav === 'Primary' ? ['https://bustamam.tech/writing'] : []),
        ]);
      }
      const footer = await page.locator('footer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      expect(footer).toEqual([
        ...(TRAINING_OPEN ? ['/ai-training/'] : []),
        '/consulting/',
        '/consulting/contact/',
        'https://bustamam.tech/about',
      ]);
      await expect(page.locator('footer')).not.toContainText('taught by');
    });
  }
});

// protects=the portfolio nav and footer are unchanged by the AI-host work;
// fails_when=a portfolio page gets the AI nav or an absolute link, or loses contact, rss, json feed or colophon;
// no_claim=does not cover the AI pages, which the block above does
test.describe('portfolio header and footer', () => {
  test('/writing/ keeps the portfolio nav and footer', async ({ page }) => {
    await page.goto('/writing/');
    const hrefs = await page.locator('nav[aria-label="Primary"] a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs).toEqual([
      '/writing',
      '/work',
      '/about',
      '/contact',
      '/writing',
    ]);
    const footer = await page.locator('footer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(footer).toEqual(['/rss.xml', '/feed.json', '/colophon']);
  });

  // protects=a visitor on a portfolio page is not offered the AI guides, training or consulting, in the header, the drawer or the footer;
  // fails_when=any nav or footer link on a portfolio page points at an AI path or the AI host, or a nav label says ai or consulting;
  // no_claim=says nothing about links in page bodies (scripts/check-links.mjs covers those)
  for (const path of ['/', '/writing/', '/work/', '/about/', '/contact/']) {
    test(`${path} has no AI links in its nav or footer`, async ({ page }) => {
      await page.goto(path);
      const links = await page.locator('header a, footer a, nav a').evaluateAll((as) =>
        as.map((a) => ({ href: a.getAttribute('href') ?? '', text: (a.textContent ?? '').trim().toLowerCase() })),
      );
      for (const { href, text } of links) {
        expect(href, `link "${text}"`).not.toMatch(/\/(ai-guides|ai-training|ai-quiz|ai-cohort|automation|consulting)(\/|$)|ai\.bustamam\.tech/);
        expect(text).not.toMatch(/\bai (guides|training)\b|consulting/);
      }
    });
  }
});

// protects=the search hints name only what the search does, in plain words, on both hosts;
// fails_when=the drawer placeholder is not "Search post titles" on a portfolio or AI page, or the /writing/ placeholder offers tags or years the title-only filter does not match;
// no_claim=does not type into the search, and does not claim the filter matches anything but titles
test.describe('search hints', () => {
  for (const path of ['/writing/', '/ai-guides/']) {
    test(`${path} drawer search says "Search post titles"`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('#nav-search-input')).toHaveAttribute('placeholder', 'Search post titles');
    });
  }

  test('/writing/ placeholder offers titles only', async ({ page }) => {
    await page.goto('/writing/');
    await expect(page.locator('#search-input')).toHaveAttribute('placeholder', 'Search titles');
  });
});

// protects=the theme control is drawn with an SVG, not a font glyph, in the header and the menu rows, and keeps its words;
// fails_when=the header button holds no svg at 375px, shows a moon or sun character, or loses the Dark/Light label above the sm breakpoint;
// no_claim=does not check the icon's pixels or that the menu switches the theme (slop.spec.ts covers the toggle)
test.describe('theme control icon', () => {
  test('375px: the button is an SVG with no glyph character', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/writing/');
    const btn = page.locator('#theme-picker-btn');
    await expect(btn.locator('svg')).toBeVisible();
    await expect(btn.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(await btn.textContent()).not.toMatch(/[☾☀]/);
    await btn.click();
    const rows = page.locator('[data-brightness]');
    await expect(rows).toHaveCount(2);
    for (const opt of await rows.all()) {
      await expect(opt.locator('svg')).toHaveCount(1);
      expect(await opt.textContent()).not.toMatch(/[☾☀]/);
    }
  });

  test('1280px: the words stay beside the icon', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/writing/');
    await expect(page.locator('#theme-picker-btn')).toContainText(/Light|Dark/);
    await expect(page.locator('#theme-picker-btn svg')).toBeVisible();
  });
});

// protects=the portfolio page headings carry no trailing period, and the filler phrases stay out of the pages;
// fails_when=an h1 on /writing/, /about/, /contact/, /colophon/ or /series/ ends in a period, or any of those pages, /work/ or the consulting contact page shows deep dives, "just to say hello" or "think across the full stack";
// no_claim=does not cover /consulting/contact/'s own h1, which tests/consulting.spec.ts pins, or post titles (issue 255)
test.describe('page copy', () => {
  for (const path of ['/writing/', '/about/', '/contact/', '/colophon/', '/series/']) {
    test(`${path} heading has no period`, async ({ page }) => {
      await page.goto(path);
      const h1 = (await page.locator('h1').first().textContent())?.trim() ?? '';
      expect(h1.length).toBeGreaterThan(0);
      expect(h1.endsWith('.'), h1).toBe(false);
    });
  }

  for (const path of ['/writing/', '/work/', '/about/', '/contact/', '/series/', '/consulting/contact/']) {
    test(`${path} has none of the filler phrases`, async ({ page }) => {
      await page.goto(path);
      const text = await page.locator('body').innerText();
      expect(text).not.toMatch(/deep dives|just to say hello|think across the full stack/i);
    });
  }
});

// protects=every subject the /writing/ lead names is a tag of a published post, read from the tag pills the page renders;
// fails_when=the lead names a subject (AI, infrastructure, startups...) that is not one of the rendered tag pills, or the page renders fewer than two tag pills;
// no_claim=does not check the meta description or the systems-design series claim, and does not parse subjects the lead lists in a form other than "Posts on A, B and C."
test.describe('writing lead matches the published tags', () => {
  test('every subject in the lead is a rendered tag', async ({ page }) => {
    await page.goto('/writing/');
    const pills = (await page.locator('#tag-filters [data-tag]').allTextContents())
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t && t !== 'all');
    expect(pills.length, 'tag pills rendered').toBeGreaterThanOrEqual(2);

    const lead = ((await page.locator('h1 + p').first().textContent()) ?? '').trim();
    const match = lead.match(/^Posts on (.+?)\.?$/i);
    expect(match, `lead "${lead}" should read "Posts on A and B."`).not.toBeNull();
    const subjects = match![1].split(/,\s*(?:and\s+)?|\s+and\s+/i).map((s) => s.trim().toLowerCase()).filter(Boolean);
    expect(subjects.length, 'subjects named in the lead').toBeGreaterThanOrEqual(1);
    for (const subject of subjects) {
      expect(pills, `lead names "${subject}", which is not a published tag`).toContain(subject);
    }
  });
});
