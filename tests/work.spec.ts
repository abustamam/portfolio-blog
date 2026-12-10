import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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
    expect(body).not.toMatch(/promoted/i);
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

test.describe('work entry sidebar', () => {
  const WORK_DIR = join(process.cwd(), 'src/content/work');
  const ENTRY_IDS = readdirSync(WORK_DIR)
    .filter((f) => /\.mdx?$/.test(f))
    .map((f) => f.replace(/\.mdx?$/, ''));

  // Every entry writes `skills: [a, b, c]` on one line; anything else throws rather than reading as empty.
  const skillsOf = (id: string): string[] => {
    const file = readdirSync(WORK_DIR).find((f) => f.replace(/\.mdx?$/, '') === id)!;
    const m = readFileSync(join(WORK_DIR, file), 'utf8').match(/^skills:\s*\[(.*)\]\s*$/m);
    if (!m) throw new Error(`no inline skills list in ${file}`);
    return m[1].split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
  };

  test('the entry list is read from disk and is not empty', () => {
    // protects: the per-entry loop below reads every entry, not nothing.
    // fails_when: the content directory moves or empties and the loop would pass on zero entries.
    // no_claim: which entries exist.
    expect(ENTRY_IDS.length).toBeGreaterThanOrEqual(10);
  });

  for (const id of ENTRY_IDS) {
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
      const box = await meta.locator('dl').evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          border: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].join(' '),
          bg: cs.backgroundColor,
        };
      });
      expect(box.border).toBe('0px 0px 0px 0px');
      expect(box.bg).toBe('rgba(0, 0, 0, 0)');
      const expected = skillsOf(id);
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

  test('one line carries the period, the type and the badge words', async ({ page }) => {
    // protects: "<period> · <type> · <badge>" in the sidebar, as the issue words it.
    // fails_when: the type or badge words leave that line or the separators change.
    // no_claim: capitalisation, which CSS controls.
    await page.goto('/work/salty/');
    const line = (await page.locator('[data-work-summary]').innerText()).replace(/\s+/g, ' ').trim();
    expect(line.toLowerCase()).toBe('sep 2021 – jul 2023 · employment · acquired');
  });
});
