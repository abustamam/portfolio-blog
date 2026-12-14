import { test, expect, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { badgeWords } from '../src/lib/work-badges';
import { LOGO_SQUARE, WIDE_RATIO, slotWidth } from '../src/lib/work-logo';

const FLAGSHIPS = ['salty-ai', 'edvo', 'salty'];
const RECENT = ['nuema', 'breezy', 'milken-cic'];
const MARKETSCREENER = 'https://www.marketscreener.com/quote/stock/CDK-GLOBAL-INC-18052701/news/CDK-Global-Inc-completed-the-acquisition-of-Salty-Dot-Inc-for-approximately-150-million-37150175/';
const BUSINESSWIRE = 'https://www.businesswire.com/news/home/20180719005086/en/Blockchain-Levels-Up-with-Another-Mega-Deal-XYO-Announces-Acquisition-of-LayerOne-and-Will-Be-Open-Sourcing-Its-Geospatial-Technology';

test.describe('/work/ index', () => {
  test('leads with the three flagships, then recent engagements, then the timeline', async ({ page }) => {
    await page.goto('/work/');

    const flagshipIds = await page.locator('[data-flagship]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-flagship')),
    );
    expect(flagshipIds).toEqual(FLAGSHIPS);

    const recentIds = await page.locator('[data-recent-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-recent-card')),
    );
    expect(recentIds).toEqual(RECENT);

    const timelineIds = await page.locator('[data-timeline-row]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-timeline-row')),
    );
    expect(timelineIds.length).toBeGreaterThan(0);
    for (const id of [...FLAGSHIPS, ...RECENT]) expect(timelineIds).not.toContain(id);
    expect(timelineIds).toContain('layerone');
    expect(timelineIds).not.toContain('embedded-insurance');
    expect(timelineIds).not.toContain('cdk-global');

    // Section order on the page: case studies, then recent, then timeline.
    const tops = await Promise.all(
      ['[data-flagships]', '[data-recent]', '[data-work-timeline]'].map((s) =>
        page.locator(s).evaluate((el) => el.getBoundingClientRect().top),
      ),
    );
    expect(tops[0]).toBeLessThan(tops[1]);
    expect(tops[1]).toBeLessThan(tops[2]);
  });

  test('shows the sourced acquisition figure with its source link', async ({ page }) => {
    await page.goto('/work/');
    const salty = page.locator('[data-flagship="salty"]');
    await expect(salty).toContainText('about $150M');
    await expect(salty.locator(`a[href="${MARKETSCREENER}"]`)).toBeVisible();
  });

  test('LayerOne keeps its acquired badge in the timeline', async ({ page }) => {
    await page.goto('/work/');
    await expect(page.locator('[data-timeline-row="layerone"]')).toContainText(/acquired/i);
  });

  test('CoNarrative no longer carries the acquired badge', async ({ page }) => {
    await page.goto('/work/');
    await expect(page.locator('[data-timeline-row="conarrative"]')).not.toContainText(/acquired/i);
    await page.goto('/work/conarrative/');
    await expect(page.locator('aside')).not.toContainText(/acquired/i);
  });
});

test.describe('flagship case studies', () => {
  for (const id of FLAGSHIPS) {
    test(`${id} renders problem, what I did and outcome, and no empty quote`, async ({ page }) => {
      await page.goto(`/work/${id}/`);
      await expect(page.locator(`[data-case-study="${id}"]`)).toBeVisible();
      for (const section of ['problem', 'what-i-did', 'outcome']) {
        const el = page.locator(`[data-section="${section}"]`);
        await expect(el).toBeVisible();
        expect((await el.innerText()).trim().length).toBeGreaterThan(30);
      }
      // Quotes are not approved yet, so the slot must not render.
      await expect(page.locator('[data-section="quote"]')).toHaveCount(0);
      // Stat tiles were removed: figures live in the prose, sources in a footnote.
      await expect(page.locator('[data-metric]')).toHaveCount(0);
      const body = await page.locator('main').innerText();
      expect(body).not.toMatch(/lorem|TODO|placeholder/i);
    });
  }

  for (const id of FLAGSHIPS) {
    test(`${id} at 375px puts the title above the metadata box`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`/work/${id}/`);
      const top = (sel: string) =>
        page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
      const titleTop = await top('h1');
      const metaTop = await top('[data-work-meta]');
      expect(titleTop).toBeLessThan(metaTop);
    });
  }

  test('Salty.ai gives results and leaves out how the internal tools are built', async ({ page }) => {
    await page.goto('/work/salty-ai/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('within a few months');
    expect(body).toContain('from 81 to zero');
    expect(body).toContain('about 3% of leads');
    expect(body).toContain('about 10,000 warm leads');
    expect(body).not.toMatch(/innovative|seamless|leverag/i);
    // Tool names and build details stay out of the prose. The skills list may still name the stack.
    const prose = await page.locator('[data-section="problem"], [data-section="what-i-did"], [data-section="outcome"]').allInnerTexts();
    expect(prose.join('\n')).not.toMatch(/\bStudio\b|TanStack|FlexSearch|Cmd-K|prefetch|worktree|model routing|write tools|kept out of the prompt/i);
  });

  // protects=/work/salty-ai/ carries the specialist count, the warm-lead definition and the reached-submission sentence from issue #298;
  // fails_when=one of those sentences is missing or reworded, or "close to instant" returns;
  // no_claim=does not check the copy's truth, the figures (scripts/home-figures.test.ts) or the page layout
  test('Salty.ai states the specialist count and what a warm lead is', async ({ page }) => {
    await page.goto('/work/salty-ai/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('25 fulfillment specialists work about 10,000 leads a month from it.');
    expect(body).toContain('A warm lead is one who has engaged in the last 30 days.');
    expect(body).toContain('About 3% of leads that reached submission were failing at carrier sites because of duplicate drivers.');
    expect(body).not.toContain('close to instant');
  });

  // protects=/work/edvo/ carries the four rendering-engine paragraphs from issue #298 word for word and Rust in Skills;
  // fails_when=a paragraph is missing or reworded, "Graph traversal was the performance-critical part" returns, or Rust leaves Skills;
  // no_claim=does not check the copy's truth, the latency figures (scripts/home-figures.test.ts) or the page layout
  test('Edvo shows the rendering engine decisions and Rust', async ({ page }) => {
    await page.goto('/work/edvo/');
    const body = await page.locator('main').innerText();
    for (const text of [
      'Before the engine, React drew the workspace in the DOM, and on large workspaces an interaction took over a second. We wrote our own rendering engine in Rust, compiled to WebAssembly and drawing to canvas, so we had direct control over rendering. The engine and the UI layer shared one view model. Latency on large workspaces went from over 1,000 ms to under 100 ms at 120 fps.',
      'Drawing to canvas meant the browser no longer handled stacking for us. A canvas has no z-index, so we wrote our own occlusion computation to decide what sits on top of what. Portals also went wrong: a portal’s contents would sometimes draw outside its node.',
      'Preact did not buy us much and caused a lot of trouble. If I did it again I would render everything in the WASM engine instead of splitting rendering between a UI framework and the engine.',
      'With LLMs available now, I would do that migration instead of fighting the rendering engine.',
    ]) expect(body).toContain(text);
    expect(body).not.toContain('Graph traversal was the performance-critical part');
    await expect(page.locator('dt', { hasText: 'Skills' }).locator('xpath=following-sibling::dd[1]')).toContainText('WebAssembly, Rust, Electron');
  });

  // protects=/work/salty/ carries the two auto-fix paragraphs from issue #298 word for word, its outcome states 60% to 90% and the $150M figure, and the MarketScreener source stays linked;
  // fails_when=a paragraph is missing or reworded, either phrase is not in the outcome section, or the source link goes;
  // no_claim=does not check the copy's truth or the figures (scripts/home-figures.test.ts)
  test('CDK Global shows auto-fix and the 60% to 90% outcome with its source', async ({ page }) => {
    await page.goto('/work/salty/');
    const body = await page.locator('main').innerText();
    for (const text of [
      'I set up a daily process we called auto-fix. Every day we tallied that day’s errors by class. A dashboard showed the most frequent classes, the exact page each one happened on, and what was supposed to happen there. The three of us split the list, working closely with the quoting team.',
      'Quote success went from 60% to 90% in two months. That process is what I was promoted to Staff Software Engineer for.',
    ]) expect(body).toContain(text);
    const outcome = await page.locator('[data-section="outcome"]').innerText();
    expect(outcome).toContain('from 60% to 90% in two months');
    expect(outcome).toContain('about $150M');
    await expect(page.locator(`a[href="${MARKETSCREENER}"]`)).not.toHaveCount(0);
  });

  test('Edvo carries the WebAssembly latency figures', async ({ page }) => {
    await page.goto('/work/edvo/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('WebAssembly');
    expect(body).toContain('over 1,000 ms to under 100 ms');
    expect(body).toContain('120 fps');
    expect(body).toContain('Playwright');
  });

  test('CDK Global describes the trace spans and the learning sessions', async ({ page }) => {
    await page.goto('/work/salty/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('its own trace span');
    expect(body).toContain('learning sessions');
  });

  test('Salty never claims an early or founding role', async ({ page }) => {
    await page.goto('/work/salty/');
    const body = await page.locator('main').innerText();
    expect(body).not.toMatch(/found(ing|er)|early (member|employee|engineer)/i);
    await expect(page.locator(`[data-section="sources"] a[href="${MARKETSCREENER}"]`)).toBeVisible();
  });

  test('LayerOne links the acquisition source and prints no price', async ({ page }) => {
    await page.goto('/work/layerone/');
    await expect(page.locator(`a[href="${BUSINESSWIRE}"]`).first()).toBeVisible();
    expect(await page.locator('main').innerText()).not.toContain('$');
  });
});

test.describe('titles match the résumé', () => {
  test('timeline rows carry the résumé titles', async ({ page }) => {
    await page.goto('/work/');
    await expect(page.locator('[data-timeline-row="xy-findables"]')).toContainText('Senior Front-End Engineer');
    await expect(page.locator('[data-timeline-row="conarrative"]')).toContainText('Junior Front-End Engineer');
    await expect(page.locator('[data-timeline-row="conarrative"]')).toContainText('2015–18');
  });

  test('the CDK Global case study says Staff Software Engineer', async ({ page }) => {
    await page.goto('/work/');
    await expect(page.locator('[data-flagship="salty"]')).toContainText('Staff Software Engineer');
    await page.goto('/work/conarrative/');
    await expect(page.locator('[data-work-meta]')).toContainText('Dec 2015');
  });

  test('the CDK Global case study shows one title', async ({ page }) => {
    await page.goto('/work/salty/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('Staff Software Engineer');
    expect(body).not.toMatch(/front-end engineer/i);
    expect(body).not.toMatch(/senior/i);
  });

  test('FullStack Labs states the six engagements and the Procore team', async ({ page }) => {
    await page.goto('/work/fullstack-labs/');
    const body = await page.locator('main').innerText();
    expect(body).toContain('six client engagements');
    expect(body).toContain('sole engineer on five');
    expect(body).toContain('Procore');
    expect(body).not.toMatch(/demonstrated expertise|diverse industries/i);
  });
});

test.describe('renamed and merged entries', () => {
  test('Salty.ai replaces Embedded Insurance', async ({ page }) => {
    await page.goto('/work/salty-ai/');
    await expect(page.locator('h1')).toContainText('Salty (formerly Embedded Insurance)');
    await expect(page.locator('main')).not.toContainText('Embedded Insurance, Inc.');
  });

  for (const [from, to] of [
    ['/work/cdk-global/', '/work/salty/'],
    ['/work/embedded-insurance/', '/work/salty-ai/'],
  ]) {
    test(`${from} redirects to ${to}`, async ({ page }) => {
      await page.goto(from);
      await expect(page).toHaveURL(new RegExp(`${to}$`));
    });
  }
});

// The selected-work cards moved from the portfolio homepage to /consulting/.
test('/consulting/ selected work shows exactly the three flagships', async ({ page }) => {
  await page.goto('/consulting/');
  const ids = await page.locator('[data-work-card]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-work-card')),
  );
  expect(ids).toEqual(FLAGSHIPS);
});

test.describe('projects', () => {
  test('/work/ lists GavelUp under Projects, between recent engagements and the timeline', async ({ page }) => {
    await page.goto('/work/');
    const ids = await page.locator('[data-project-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-project-card')),
    );
    expect(ids).toEqual(['gavelup']);
    await expect(page.locator('[data-project-card="gavelup"]')).toContainText('49 tools');
    await expect(page.locator('[data-timeline-row="gavelup"]')).toHaveCount(0);

    const tops = await Promise.all(
      ['[data-recent]', '[data-projects]', '[data-work-timeline]'].map((s) =>
        page.locator(s).evaluate((el) => el.getBoundingClientRect().top),
      ),
    );
    expect(tops[0]).toBeLessThan(tops[1]);
    expect(tops[1]).toBeLessThan(tops[2]);
  });

  test('the GavelUp page links to the live app and says how it was built', async ({ page }) => {
    await page.goto('/work/gavelup/');
    await expect(page.locator('h1')).toContainText('GavelUp');
    const link = page.locator('[data-work-meta] a[href="https://gavelup.app"]');
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('rel', /noopener/);
    // The type is lowercase in the markup and capitalized with CSS.
    await expect(page.locator('[data-work-meta]')).toContainText(/\bproject\b/i);
    const body = await page.locator('main').innerText();
    expect(body).toContain('OAuth 2.1');
    expect(body).toContain('previewed before it applies');
    expect(body).toContain('directing AI agents');
  });
});

test.describe('flagship sidebar summary', () => {
  // protects=a flagship case study's sidebar summary prints the period and badges but not the engagement type;
  // fails_when=the text differs from the expected line, or contains consulting or employment in any case;
  // no_claim=non-flagship entries still show their type (the GavelUp test above)
  const EXPECTED: Record<string, string> = {
    edvo: 'Aug 2020 – Jul 2024 · 4 yrs · zero to one',
    'salty-ai': 'Aug 2023 – Present',
    salty: 'Sep 2021 – Jul 2023 · acquired',
  };
  for (const [slug, text] of Object.entries(EXPECTED)) {
    test(`/work/${slug}/ summary has no type word`, async ({ page }) => {
      await page.goto(`/work/${slug}/`);
      const summary = (await page.locator('[data-work-summary]').innerText()).trim();
      expect(summary).toBe(text);
      expect(summary).not.toMatch(/consulting|employment/i);
    });
  }
});

test.describe('work entry sidebar', () => {
  const WORK_DIR = join(process.cwd(), 'src/content/work');
  const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, '');

  // The frontmatter block of one entry. A line-based reader, not a YAML parser: it reads the
  // single-line forms every entry uses and throws on a block-style list rather than reading it as empty.
  const frontmatter = (text: string) => text.split(/^---\s*$/m)[1] ?? '';
  const scalar = (fm: string, key: string): string | undefined => {
    const m = fm.match(new RegExp(`^${key}:[ \\t]*(.+?)[ \\t]*$`, 'm'));
    return m ? unquote(m[1]) : undefined;
  };
  // A missing key is an empty list (the content schema defaults skills and badges to []).
  const listOf = (fm: string, key: string): string[] => {
    const m = fm.match(new RegExp(`^${key}:[ \\t]*(.*?)[ \\t]*$`, 'm'));
    if (!m) return [];
    const inline = m[1].match(/^\[(.*)\]$/);
    if (!inline) throw new Error(`${key}: is not an inline list: "${m[1]}"`);
    return inline[1].split(',').map(unquote).filter(Boolean);
  };

  // Listed once. Drafts are not built (getStaticPaths drops `draft: true`), so they are not visited.
  const ENTRIES = readdirSync(WORK_DIR)
    .filter((f) => /\.mdx?$/.test(f))
    .map((f) => {
      const fm = frontmatter(readFileSync(join(WORK_DIR, f), 'utf8'));
      return {
        id: f.replace(/\.mdx?$/, ''),
        draft: /^draft:\s*true\s*$/m.test(fm),
        flagship: /^flagship:\s*true\s*$/m.test(fm),
        period: scalar(fm, 'period')!,
        type: scalar(fm, 'type')!,
        badges: listOf(fm, 'badges'),
        skills: listOf(fm, 'skills'),
      };
    })
    .filter((e) => !e.draft);

  test('the entry list is read from disk and is not empty', () => {
    // protects: the per-entry loops below read every entry, not nothing.
    // fails_when: the content directory moves or empties and a loop would pass on zero entries,
    //   or an entry loses its period or type so the summary check would compare against undefined.
    // no_claim: which entries exist.
    expect(ENTRIES.length).toBeGreaterThanOrEqual(10);
    for (const e of ENTRIES) {
      expect(e.period, e.id).toBeTruthy();
      expect(e.type, e.id).toBeTruthy();
    }
  });

  for (const { id, skills: expected } of ENTRIES) {
    test(`${id}: sidebar has no field names, no box and no skill pills`, async ({ page }) => {
      // protects: the meta block reads as plain text rows: no "Badges" or "Type" label, no
      //   border or fill on the dl, skills as one comma-separated line.
      // fails_when: a Badges or Type row returns, the dl regains a border or background, or
      //   skills render as separate elements, differ from the entry's frontmatter list, or show
      //   a Skills row for an entry with none.
      // no_claim: the other values, the order of rows, or the page layout elsewhere.
      await page.goto(`/work/${id}/`);
      const meta = page.locator('[data-work-meta]');
      await expect(meta).toHaveCount(1);
      const text = await meta.innerText();
      expect(text).not.toMatch(/\bBadges\b/i);
      expect(text).not.toMatch(/\bType\b/i);
      // An entry with no location, link or skills renders no dl at all.
      for (const box of await meta.locator('dl').evaluateAll((els) => els.map((el) => {
        const cs = getComputedStyle(el);
        return {
          border: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].join(' '),
          bg: cs.backgroundColor,
        };
      }))) {
        expect(box.border).toBe('0px 0px 0px 0px');
        expect(box.bg).toBe('rgba(0, 0, 0, 0)');
      }
      const skills = meta.locator('dt', { hasText: /^Skills$/ });
      if (expected.length === 0) {
        await expect(skills).toHaveCount(0);
      } else {
        await expect(skills).toHaveCount(1);
        const dd = skills.locator('xpath=following-sibling::dd[1]');
        await expect(dd.locator('*')).toHaveCount(0);
        expect((await dd.innerText()).trim()).toBe(expected.join(', '));
      }
    });
  }

  for (const e of ENTRIES) {
    test(`${e.id}: one line carries the period, the type (not on flagships) and the badge words`, async ({ page }) => {
      // protects: "<period> · <type> · <badge words>" on the one summary line of every entry, the
      //   values read from the entry's frontmatter and the words from lib/work-badges.ts; a flagship
      //   entry omits the type (issue #296), the rest of the line unchanged.
      // fails_when: an entry's period, type or any badge word leaves that line, or a ` · `
      //   separator changes (the text is compared exactly, trimmed at the ends only).
      // no_claim: capitalization (CSS controls it; textContent is read), or the other rows.
      await page.goto(`/work/${e.id}/`);
      const line = ((await page.locator('[data-work-summary]').textContent()) ?? '').trim();
      const expected = [e.period, ...(e.flagship ? [] : [e.type]), ...e.badges.map((b) => badgeWords[b] ?? b)].join(' · ');
      expect(line).toBe(expected);
    });
  }

  for (const e of ENTRIES.filter((x) => !x.flagship)) {
    test(`${e.id} at 375px keeps the metadata above the article`, async ({ page }) => {
      // protects: an ordinary entry puts [data-work-meta] above the article and its h1 on a phone,
      //   as on main (order-[-1] below 700px). Case studies are covered above.
      // fails_when: the meta block drops below the article's title for a non-flagship entry.
      // no_claim: the 1280px layout, or the distance between the two.
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`/work/${e.id}/`);
      const top = (sel: string) =>
        page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
      expect(await top('[data-work-meta]')).toBeLessThan(await top('h1'));
    });
  }
});

test.describe('work logos', () => {
  // Square per list: the markup passes these same constants to logoBox, and the cap on a
  // logo's width is slotWidth(square).
  const SQUARES: Record<string, number> = {
    '[data-flagship]': LOGO_SQUARE.flagship,
    '[data-recent-card]': LOGO_SQUARE.recent,
    '[data-timeline-row]': LOGO_SQUARE.timeline,
    '[data-work-card]': LOGO_SQUARE.consulting,
    'article': LOGO_SQUARE.caseStudy,
  };

  const logosOn = (page: Page) =>
    page.locator('img.work-logo').evaluateAll((imgs, squares) =>
      imgs.filter((el) => el.getBoundingClientRect().width > 0).map((el) => {
        const img = el as HTMLImageElement;
        const r = img.getBoundingClientRect();
        const sel = Object.keys(squares).find((s) => img.closest(s));
        return {
          alt: img.alt, w: r.width, h: r.height, nw: img.naturalWidth, nh: img.naturalHeight,
          square: sel ? squares[sel] : 0,
        };
      }), SQUARES);

  const expectSized = (rows: Awaited<ReturnType<typeof logosOn>>) => {
    for (const l of rows) {
      expect(l.square, `${l.alt} sits in a known list`).toBeGreaterThan(0);
      expect(l.h, `${l.alt} height`).toBeGreaterThanOrEqual(14);
      const cap = slotWidth(l.square);
      expect(l.w, `${l.alt} width`).toBeLessThanOrEqual(cap + 0.5);
      const capped = Math.abs(l.w - cap) <= 0.5;
      if (l.nw / l.nh > WIDE_RATIO && !capped) {
        expect(Math.abs(l.w / l.h - l.nw / l.nh) / (l.nw / l.nh), `${l.alt} ratio`).toBeLessThan(0.05);
      }
    }
  };

  // protects=a wordmark is drawn at its own ratio, large enough to read, inside its list's cap;
  // fails_when=a logo box is under 14px tall, wider than its cap, or (below the cap) its ratio is not the picture's, so object-contain shrinks it;
  // no_claim=does not check colour, the dark-mode filter, or how the picture looks
  test('every /work/ logo is readable and not squeezed into a square', async ({ page }) => {
    await page.goto('/work/');
    await page.waitForLoadState('load');
    const rows = await logosOn(page);
    expect(rows.length).toBeGreaterThan(10);
    expectSized(rows);
  });

  // protects=the consulting cards size a wordmark like the work lists do;
  // fails_when=a consulting card logo is under 14px tall, wider than 2.4 x 40, or squeezed into the square;
  // no_claim=does not check the cards' text
  test('every /consulting/ card logo is readable and not squeezed into a square', async ({ page }) => {
    await page.goto('/consulting/');
    await page.waitForLoadState('load');
    const rows = await logosOn(page);
    expect(rows.length).toBeGreaterThan(0);
    for (const l of rows) expect(l.square, `${l.alt} is a consulting card`).toBe(LOGO_SQUARE.consulting);
    expectSized(rows);
  });

  // protects=the case-study page header draws its logo at its own ratio, flagship or not;
  // fails_when=a case-study logo is under 14px tall, wider than 2.4 x 56, or squeezed into the square;
  // no_claim=does not check the heading beside it
  for (const id of ['salty-ai', 'nuema']) {
    test(`/work/${id}/ logo is readable and not squeezed into a square`, async ({ page }) => {
      await page.goto(`/work/${id}/`);
      await page.waitForLoadState('load');
      const rows = await page.locator('article img.work-logo').evaluateAll((imgs) =>
        imgs.filter((el) => el.getBoundingClientRect().width > 0).map((el) => {
          const img = el as HTMLImageElement;
          const r = img.getBoundingClientRect();
          return { alt: img.alt, w: r.width, h: r.height, nw: img.naturalWidth, nh: img.naturalHeight, square: 0 };
        }));
      expect(rows.length).toBe(1);
      expectSized(rows.map((l) => ({ ...l, square: LOGO_SQUARE.caseStudy })));
    });
  }

  // protects=a work entry with a dark-mode picture shows exactly one logo per theme, the right file, unfiltered, in the same box;
  // fails_when=FullStack Labs, XY or Nuema shows both pictures, the wrong file, a CSS filter, or a box that moves with the theme;
  // no_claim=does not check the other entries or how the picture looks
  const THEMED: Record<string, { light: RegExp; dark: RegExp }> = {
    'FullStack Labs': { light: /fullstack-logo\.[^/]*\.svg/, dark: /fullstack-logo-dark\.[^/]*\.svg/ },
    'XY | The Findables Company': { light: /xy-logo-light\.[^/]*\.svg/, dark: /xy-logo\.[^/]*\.svg/ },
    Nuema: { light: /nuema-logo-light\.[^/]*\.svg/, dark: /nuema-logo\.[^/]*\.svg/ },
    'FYC Labs': { light: /fyc-logo\.[^/]*\.svg/, dark: /fyc-logo-dark\.[^/]*\.svg/ },
    Udacity: { light: /udacity\.[^/]*\.svg/, dark: /udacity-dark\.[^/]*\.svg/ },
  };
  for (const [company, files] of Object.entries(THEMED)) {
    test(`${company} shows one unfiltered logo per theme, in one box`, async ({ page }) => {
      await page.goto('/work/');
      const visible = () => page.locator(`img.work-logo[alt="${company} logo"]`).evaluateAll((imgs) =>
        imgs.filter((el) => el.getBoundingClientRect().width > 0).map((el) => {
          const r = el.getBoundingClientRect();
          return { src: el.getAttribute('src') ?? '', filter: getComputedStyle(el).filter, w: r.width, h: r.height, x: r.left, y: r.top };
        }));
      const light = await visible();
      await page.evaluate(() => document.documentElement.classList.add('dark'));
      const dark = await visible();
      expect(light).toHaveLength(1);
      expect(dark).toHaveLength(1);
      expect(light[0].src).toMatch(files.light);
      expect(dark[0].src).toMatch(files.dark);
      expect(light[0].filter).toBe('none');
      expect(dark[0].filter).toBe('none');
      expect([dark[0].w, dark[0].h, dark[0].x, dark[0].y]).toEqual([light[0].w, light[0].h, light[0].x, light[0].y]);
    });
  }

  // protects=toggling the theme moves no timeline row: the title column keeps its x and the rows keep their y;
  // fails_when=a dark-mode logo changes its box, so a company name or a row shifts between themes;
  // no_claim=does not check the year column or the right-hand badges
  test('toggling the theme moves no timeline title column', async ({ page }) => {
    await page.goto('/work/');
    const pos = () => page.locator('[data-timeline-row] [data-work-company]').evaluateAll((els) =>
      els.map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top]; }));
    const light = await pos();
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    const dark = await pos();
    expect(light.length).toBeGreaterThan(5);
    expect(dark).toEqual(light);
  });

  for (const width of [1280, 390]) {
    // protects=every timeline row's title column starts at one x, whatever the logo's width;
    // fails_when=a row's logo or fallback box changes the column the company name starts in;
    // no_claim=does not check the year column or the right-hand badges
    test(`timeline company names share one left edge at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await page.goto('/work/');
      const lefts = await page.locator('[data-timeline-row] [data-work-company]').evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().left),
      );
      expect(lefts.length).toBeGreaterThan(5);
      for (const left of lefts) expect(Math.abs(left - lefts[0])).toBeLessThanOrEqual(1);
    });
  }

  // protects=a role title wraps on a phone instead of being cut with an ellipsis;
  // fails_when=a timeline role line is clipped (scrollWidth > clientWidth) or "Senior Software Engineer / Project Lead" is not all shown;
  // no_claim=does not check the company line, which keeps its single-line truncation
  test('timeline role lines are not truncated at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 812 });
    await page.goto('/work/');
    const roles = await page.locator('[data-timeline-row] .ui-meta').evaluateAll((els) =>
      els.map((el) => ({
        text: el.textContent ?? '',
        clipped: el.scrollWidth > el.clientWidth || getComputedStyle(el).textOverflow === 'ellipsis',
      })),
    );
    expect(roles.length).toBeGreaterThan(5);
    expect(roles.filter((r) => r.clipped).map((r) => r.text)).toEqual([]);
    expect(roles.some((r) => r.text.includes('Senior Software Engineer / Project Lead'))).toBe(true);
  });

  // protects=the work and consulting pages do not scroll sideways on a small phone;
  // fails_when=a widened logo slot pushes either page wider than a 375px viewport;
  // no_claim=does not check other pages or widths
  for (const path of ['/work/', '/consulting/']) {
    test(`${path} has no horizontal overflow at 375px`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
