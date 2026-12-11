import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRAINING_OPEN } from './training-flag';

// De-slop guard. Spec: docs/superpowers/specs/2026-12-09-deslop-design.md.
// Each check names something the site used to show that told a reader nothing
// about where they are, what a thing is, or what to do next.

const PAGES = [
  '/',
  '/work/',
  '/writing/',
  '/about/',
  '/contact/',
  '/consulting/',
  '/colophon/',
  '/writing/six-ways-i-fooled-myself-benchmarking/',
  '/work/fyc-preguntale/',
];

// PR 1: status and stack text.
// "based in" is the old grid's first label; it appears nowhere else in site prose.
// "one-person practice" does not match /about's "one-person consulting practice".
const BANNED_TEXT = [
  'all systems nominal',
  'built with astro',
  'limited capacity',
  'deep red',
  'one-person practice',
  'seamless',
  'california · remote',
  'based in',
];

test.describe('no decorative status', () => {
  for (const path of PAGES) {
    test(`${path} shows no status or footer stack text and no footer dot`, async ({ page }) => {
      await page.goto(path);
      // innerText applies CSS text-transform, so compare in lower case.
      const body = (await page.locator('body').innerText()).toLowerCase();
      for (const s of BANNED_TEXT) {
        // The colophon documents the stack in its body, so "built with astro" is its own text there.
        if (path === '/colophon/' && s === 'built with astro') continue;
        expect(body, `"${s}" on ${path}`).not.toContain(s);
      }
      const footer = page.getByRole('contentinfo');
      await expect(footer).toHaveCount(1);
      await expect(footer.locator('.rounded-full')).toHaveCount(0);
    });
  }

  test('the hero states the location as text, with no dot', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('section[aria-labelledby="hero-heading"]');
    await expect(hero.getByText('California, remote', { exact: true })).toBeVisible();
    await expect(hero.locator('.rounded-full.bg-accent')).toHaveCount(0);
  });

  // The card now closes only the consulting home; the portfolio pages carry none (tests/home.spec.ts).
  for (const path of ['/consulting/']) {
    test(`the closing call to action on ${path} shows the address and no dot or grid`, async ({ page }) => {
      await page.goto(path);
      const cta = page.locator('section', { hasText: 'a few clients at a time' }).last();
      await expect(cta).toHaveCount(1);
      await expect(cta.getByRole('link', { name: /start a conversation/i })).toBeVisible();
      await expect(cta.getByText('info@bustamam.tech', { exact: true })).toBeVisible();
      await expect(cta.locator('.rounded-full')).toHaveCount(0);
      // The old grid's cell labels (based in / working / hours / contact / elsewhere).
      await expect(cta.locator('div.text-faint.text-12.uppercase.tracking-loose')).toHaveCount(0);
      await expect(cta).not.toContainText(/based in/i);
    });
  }
});

// PR 2: eyebrows, numbering and the fake window bar.
const FURNITURE_PAGES = [...PAGES, '/ai-guides/job-search/', '/ai-training/'];

test.describe('no tactical furniture', () => {
  for (const path of FURNITURE_PAGES) {
    test(`${path} has no section marks, no numero column, no prompt-prefixed controls`, async ({ page }) => {
      await page.goto(path);
      const body = await page.locator('#terminal-inert-siblings').innerText();
      expect(body, `section mark on ${path}`).not.toContain('§');
      expect(body, `numero on ${path}`).not.toContain('№');
      const names = await page
        .locator('#terminal-inert-siblings a, #terminal-inert-siblings button')
        .evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()));
      expect(names.filter((n) => n.startsWith('$ '))).toEqual([]);
    });
  }

  test('the window bar is gone and its two real controls live in the header', async ({ page }) => {
    await page.goto('/about/');
    await expect(page.getByText('rasheed@bustamam')).toHaveCount(0);
    await expect(page.locator('button[aria-label$="(unavailable)"]')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('limited availability');
    await expect(page.locator('header #terminal-expand-btn')).toBeVisible();
    await expect(page.locator('header #theme-picker-btn')).toBeVisible();
    await expect(page.locator('#theme-picker-btn')).not.toContainText(/inherit/i);
  });

  test('AI pages keep the letterhead and get no terminal toggle', async ({ page }) => {
    await page.goto('/ai-training/');
    await expect(page.locator('#terminal-expand-btn')).toHaveCount(0);
  });

  for (const width of [320, 375]) {
    test(`the header fits at ${width}px with both controls`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      for (const sel of ['#terminal-expand-btn', '#theme-picker-btn', '#site-nav-open']) {
        const box = await page.locator(sel).boundingBox();
        expect(box, sel).not.toBeNull();
        expect(box!.x, sel).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, sel).toBeLessThanOrEqual(width);
      }
    });
  }

  test('the header search is a link that lands on a focused search box', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/about/');
    await page.locator('#site-search-link').click();
    await expect(page).toHaveURL(/\/writing\/?$/);
    await expect(page.locator('#search-input')).toBeFocused();
  });

  test('the writing list has no static sort label, no number column and no word counts', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/writing/');
    const main = await page.locator('#terminal-inert-siblings').innerText();
    expect(main).not.toMatch(/sort:/i);
    expect(main).not.toMatch(/\d[\d,]*\s+w\b/);
    await expect(page.locator('.post-row__idx')).toHaveCount(0);
  });

  test('case studies and work entries carry no numbering', async ({ page }) => {
    await page.goto('/work/');
    expect(await page.locator('#terminal-inert-siblings').innerText()).not.toMatch(/^\s*0[1-9]\s*$/m);
    await page.goto('/work/salty/');
    await expect(page.locator('body')).not.toContainText(/case study \d/i);
  });
});

// PR 3: mono is for code, the terminal and figures that line up.
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const MONO_EXEMPT = [/[\\/]components[\\/]terminal[\\/]/, /TerminalWidget\.astro$/, /[\\/]content[\\/]/];
// The number of mono uses left after the conversion. Lower it when you remove
// one; raising it needs a reason in the PR.
const MONO_CEILING = 31;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return /\.(astro|css|ts|mdx?)$/.test(e.name) ? [p] : [];
  });
}

function monoUses(): { total: number; byFile: [string, number][] } {
  const byFile: [string, number][] = [];
  for (const f of sourceFiles(SRC)) {
    if (MONO_EXEMPT.some((re) => re.test(f))) continue;
    const n = (readFileSync(f, 'utf8').match(/font-mono|var\(--font-mono\)/g) ?? []).length;
    if (n > 0) byFile.push([f.slice(SRC.length), n]);
  }
  byFile.sort((a, b) => b[1] - a[1]);
  return { total: byFile.reduce((s, [, n]) => s + n, 0), byFile };
}

test('mono is not the interface typeface', () => {
  const { total, byFile } = monoUses();
  expect(total, `mono uses by file: ${JSON.stringify(byFile.slice(0, 15))}`).toBeLessThanOrEqual(MONO_CEILING);
});

test('interface text renders in the sans face', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // The consulting home has the offers heading and the mailto link in its hero; the portfolio home has neither.
  await page.goto('/consulting/');
  const family = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).fontFamily);
  for (const sel of ['nav[aria-label="Primary"] a', '#offers-heading', 'footer a', 'section[aria-labelledby="hero-heading"] a[href^="mailto:"]']) {
    expect(await family(sel), sel).toMatch(/^"?Geist/);
  }
});

// PR 4: containers and motion.
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

test.describe('no unmotivated motion or boxes', () => {
  test('no built page fades or slides in on load or on scroll', () => {
    const htmlFiles = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = join(dir, e.name);
        if (e.isDirectory()) return htmlFiles(p);
        return e.name.endsWith('.html') ? [p] : [];
      });
    const files = htmlFiles(DIST);
    expect(files.length, 'built pages found in dist/').toBeGreaterThan(20);
    const offenders: string[] = [];
    for (const f of files) {
      const html = readFileSync(f, 'utf8');
      // data-rise is the load fade; data-reveal is the scroll reveal. SpotTheMistake's
      // answer reveal (class stm-reveal) is a state change the reader asks for.
      if (/\sdata-rise(=|\s|>)/.test(html)) offenders.push(`${f.slice(DIST.length)}: data-rise`);
      for (const tag of html.match(/<[^>]*\sdata-reveal[^>]*>/g) ?? []) {
        if (!/stm-reveal/.test(tag)) offenders.push(`${f.slice(DIST.length)}: ${tag.slice(0, 80)}`);
      }
    }
    expect(offenders).toEqual([]);
    const css = readdirSync(join(DIST, '_astro'))
      .filter((f) => f.endsWith('.css'))
      .map((f) => readFileSync(join(DIST, '_astro', f), 'utf8'))
      .join('\n');
    expect(css).not.toContain('reveal-up');
    expect(css).not.toContain('shimmer');
  });

  test('hovering a list item changes color, not position', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const [path, sel] of [
      ['/consulting/', 'a[data-work-card]'],
      ['/ai-guides/', '.hub-card'],
    ] as const) {
      await page.goto(path);
      const el = page.locator(sel).first();
      await el.scrollIntoViewIfNeeded();
      await el.hover();
      await page.waitForTimeout(400);
      const style = await el.evaluate((e) => {
        const s = getComputedStyle(e);
        return { transform: s.transform, translate: s.translate, shadow: s.boxShadow };
      });
      expect(style, `${sel} on ${path}`).toEqual({ transform: 'none', translate: 'none', shadow: 'none' });
    }
  });

  test('selected work is a list, not a grid of boxes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/consulting/'); // the selected-work list moved off the portfolio home with the consulting copy
    const rows = page.locator('a[data-work-card]');
    expect(await rows.count()).toBeGreaterThan(1);
    const boxes = await rows.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y) })));
    expect(new Set(boxes.map((b) => b.x)).size).toBe(1);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].y).toBeGreaterThan(boxes[i - 1].y);
    await expect(rows.first()).toHaveCSS('border-top-width', '0px');
    await expect(rows.first()).toHaveCSS('border-left-width', '0px');
  });

  test('recent engagements and projects are rows, not boxes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/work/');
    for (const sel of ['a[data-recent-card]', 'a[data-project-card]']) {
      const rows = page.locator(sel);
      expect(await rows.count(), sel).toBeGreaterThan(0);
      const xs = await rows.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x)));
      expect(new Set(xs).size, sel).toBe(1);
      await expect(rows.first(), sel).toHaveCSS('border-top-width', '0px');
    }
  });

  test('the contact page is ruled sections, not boxes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/contact/');
    const blocks = page.locator('#terminal-inert-siblings section');
    expect(await blocks.count()).toBeGreaterThanOrEqual(2); // email and elsewhere; the consulting section moved to /consulting/contact/
    const ys: number[] = [];
    for (const b of await blocks.all()) {
      await expect(b).toHaveCSS('border-left-width', '0px');
      await expect(b).toHaveCSS('border-right-width', '0px');
      await expect(b).toHaveCSS('border-top-width', '1px');
      await expect(b).toHaveCSS('border-top-left-radius', '0px');
      await expect(b).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      ys.push(Math.round((await b.boundingBox())!.y));
    }
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1]);
  });

  test('a case study uses the same badge words as the work list', async ({ page }) => {
    await page.goto('/work/salty/');
    expect(await page.locator('body').innerText()).not.toContain('0→1');
    // protects: a case study writes its badge in the shared words ("acquired"), on the one
    //   summary line, and not as a separate pill.
    // fails_when: the word leaves the summary line, or a pill span carrying it returns.
    // no_claim: the other entries, or what else the summary line holds.
    await expect(page.locator('[data-work-summary]')).toContainText('acquired');
    await expect(page.locator('[data-work-meta] dd span', { hasText: /^acquired$/ })).toHaveCount(0);
  });

  test('the training hero has a flat background', async ({ page }) => {
    await page.goto('/ai-training/');
    await expect(page.locator('.training-hero')).toHaveCSS('background-image', 'none');
  });
  // protects=the guide hub lists guides as ruled rows (no card box or fill) and never prints a guide's `tool` component name;
  // fails_when=a hub row regains a border, fill or radius at 375px or 1280px in light or dark (the site toggles dark with the `dark` class on <html>), a row contains any guide's `tool` frontmatter value, one of the four built pages is missing, or one of the removed strings (four on the hub, four on guide pages) returns;
  // no_claim=does not check the row layout beyond the box styles, the guide bodies, the OS colour-scheme preference, or that the `tool` field exists in the frontmatter.
  test('the guide hub is ruled rows with no component names', async ({ page }) => {
    const GUIDES = fileURLToPath(new URL('../src/content/guides/', import.meta.url));
    const tools = readdirSync(GUIDES)
      .filter((f) => f.endsWith('.mdx'))
      .map((f) => readFileSync(join(GUIDES, f), 'utf8').match(/^tool:\s*(.+?)\s*$/m)?.[1]?.replace(/^['"]|['"]$/g, ''))
      .filter((t): t is string => !!t);
    expect(tools.length).toBeGreaterThan(5);
    for (const vp of [{ width: 375, height: 812 }, { width: 1280, height: 900 }]) {
      for (const theme of ['light', 'dark']) {
        await page.setViewportSize(vp);
        await page.goto('/ai-guides/');
        // The site reads localStorage 'theme' and toggles .dark on <html> (BaseHead.astro, ThemePicker.astro).
        await page.evaluate((t) => localStorage.setItem('theme', t), theme);
        await page.reload();
        const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
        expect(isDark, `${theme} at ${vp.width}px`).toBe(theme === 'dark');
        const rows = page.locator('.hub-list > li');
        expect(await rows.count()).toBeGreaterThanOrEqual(10);
        for (const row of await rows.all()) {
          const text = await row.innerText();
          for (const t of tools) expect(text, `${t} in a hub row`).not.toContain(t);
          const card = row.locator('.hub-card');
          for (const side of ['top', 'left', 'right', 'bottom'])
            await expect(card).toHaveCSS(`border-${side}-width`, '0px');
          await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
          await expect(card).toHaveCSS('border-top-left-radius', '0px');
          await expect(row).toHaveCSS('border-top-width', '1px');
        }
      }
    }
    const read = (path: string) => readFileSync(join(DIST, path, 'index.html'), 'utf8');
    const hub = read('ai-guides');
    for (const gone of ['Track finder', 'See what it covers', 'Tool picker', 'Four questions']) expect(hub, gone).not.toContain(gone);
    // TRAINING.open is a build-time flag; the closed line exists only while it is false.
    if (!TRAINING_OPEN) expect(hub).toContain('Closed while I rework it. Leave your contact to hear when it reopens.');
    for (const [path, gone] of [
      ['ai-guides/which-tool', 'Tool picker'],
      ['ai-guides/which-tool', 'Four questions'],
      ['ai-guides/what-is-ai', 'Press the button to add the next word.'],
      ['ai-guides/examples', "haven't put a number"],
    ]) {
      expect(existsSync(join(DIST, path, 'index.html')), `${path} is built (run \`bun run build\` first)`).toBe(true);
      expect(read(path), `${path}: ${gone}`).not.toContain(gone);
    }
  });
});

// protects=the colophon credits who is responsible for the output, not a list of tool names, and carries no em dash as a separator;
// fails_when=an em dash is in the colophon's text or meta description, the AI tooling paragraph differs from the two sentences or links anywhere but the repo, or Superpowers, gstack or Claude Design is named;
// no_claim=the page <title>, whose em dash separator is a site-wide convention, or any other page.
test('the colophon has no em dash and credits the output, not the tools', async ({ page }) => {
  await page.goto('/colophon/');
  expect(await page.locator('body').innerText()).not.toContain('\u2014');
  expect(await page.locator('meta[name="description"]').getAttribute('content')).not.toContain('\u2014');
  const para = page.locator('p', { has: page.getByRole('link', { name: 'the repo' }) });
  await expect(para).toHaveText('I direct AI coding agents to build this site and review what they ship. The tests they have to pass are in the repo.');
  await expect(para.locator('a')).toHaveCount(1);
  await expect(para.locator('a')).toHaveAttribute('href', 'https://github.com/abustamam/portfolio-blog');
  const body = await page.locator('body').innerText();
  for (const name of ['Superpowers', 'gstack', 'Claude Design']) expect(body).not.toContain(name);
});

// protects=AI-host and consulting headlines are one run of plain text, with no accented phrase;
// fails_when=an em appears in an h1 or h2 on /consulting/, /automation/ or /ai-training/, or an h1 child computes to italic;
// no_claim=says nothing about headline wording, or about em used as ordinary emphasis in body text.
test('headlines carry no accented phrase', async ({ page }) => {
  for (const path of ['/consulting/', '/automation/', '/ai-training/']) {
    await page.goto(path);
    await expect(page.locator('h1 em, h2 em'), path).toHaveCount(0);
    const italic = await page.evaluate(() =>
      [...document.querySelectorAll('h1 *')].filter((e) => getComputedStyle(e).fontStyle === 'italic').length);
    expect(italic, path).toBe(0);
  }
});

// protects=the availability card's sentence is plain text;
// fails_when=an em returns inside the card's first paragraph;
// no_claim=says nothing about the card's wording.
test('the availability card has no accented phrase', async ({ page }) => {
  await page.goto('/consulting/');
  const card = page.locator('p', { hasText: 'a few clients at a time' }).first();
  await expect(card).toHaveCount(1);
  await expect(card.locator('em')).toHaveCount(0);
});
