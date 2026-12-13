import { test, expect } from '@playwright/test';
import { CONSULTING_TITLE, CONSULTING_DESCRIPTION } from '../src/consts';

// protects=/consulting/ and /consulting/contact/ build, are indexable with a canonical on the AI host, and are no longer copies of / and /contact/;
// fails_when=either page is missing, carries a robots meta, has a canonical off the AI host, loses its own title, description, h1 or availability card, or its visible text equals the portfolio page's;
// no_claim=does not check links (scripts/check-links.mjs does), and the sitemap is tested in scripts/ and the AI specs
const PAIRS: [consulting: string, original: string][] = [
  ['/consulting/', '/'],
  ['/consulting/contact/', '/contact/'],
];

// The page's own text, without the header, footer, letterhead and terminal chrome that differ by host.
async function mainText(page: import('@playwright/test').Page, path: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path);
  const text = await page.evaluate(() => {
    const root = document.getElementById('terminal-inert-siblings');
    const skip = new Set(['HEADER', 'FOOTER', 'SCRIPT', 'STYLE', 'BUTTON']);
    return Array.from(root?.children ?? [])
      .filter((el) => !skip.has(el.tagName) && !el.id.startsWith('site-nav-'))
      .map((el) => (el as HTMLElement).innerText)
      .join('\n');
  });
  return text.replace(/\s+/g, ' ').trim();
}

for (const [consulting, original] of PAIRS) {
  test.describe(consulting, () => {
    test('renders and is indexable', async ({ page }) => {
      const response = await page.goto(consulting);
      expect(response?.status()).toBe(200);
      await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://ai.bustamam.tech${consulting}`);
      await expect(page.locator('h1').first()).toBeVisible();
    });

    test(`is not a copy of ${original}`, async ({ page }) => {
      const a = await mainText(page, consulting);
      const b = await mainText(page, original);
      expect(a.length).toBeGreaterThan(200);
      expect(a).not.toBe(b);
    });
  });
}

// The consulting home is today's consulting home, moved as is: its own strings must be there.
test.describe('/consulting/ is the consulting home', () => {
  test('has its own title, description, headline and availability card', async ({ page }) => {
    await page.goto('/consulting/');
    await expect(page).toHaveTitle(CONSULTING_TITLE);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', CONSULTING_DESCRIPTION);
    await expect(page.locator('h1')).toHaveText('The founding-engineer work, a few hours a week.');
    await expect(page.locator('h1 > *')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://ai.bustamam.tech/consulting/');
    const card = page.locator('section', { hasText: 'a few clients at a time' }).last();
    await expect(card.getByRole('link', { name: 'Start a conversation' })).toHaveAttribute('href', 'mailto:info@bustamam.tech');
  });

  // protects=the consulting home and contact page lead with the offer, not an apology, and the availability card reads as plain text;
  // fails_when="day job" or "part-time" is back in the visible text of either page (the contact page checks the whole body), or the card's first paragraph changes or gains a child element;
  // no_claim=the meta descriptions (which keep "part-time"), the terminal's typed output, or any other page.
  test('does not call the work a side job', async ({ page }) => {
    await page.goto('/consulting/');
    const text = await page.locator('body').innerText();
    expect(text).not.toContain('day job');
    expect(text).not.toContain('part-time');
    const card = page.locator('section', { hasText: 'a few clients at a time' }).last();
    const first = card.locator('p').first();
    await expect(first).toHaveText('I take a few clients at a time.');
    await expect(first.locator('*')).toHaveCount(0);
    await page.goto('/consulting/contact/');
    expect(await page.locator('body').innerText()).not.toContain('day job');
  });

  test('/consulting/contact/ keeps the consulting contact copy', async ({ page }) => {
    await page.goto('/consulting/contact/');
    await expect(page).toHaveTitle('Contact — Rasheed Bustamam');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', 'Contact Rasheed Bustamam about part-time founding engineer or technical advisor work for your startup.');
    await expect(page.locator('h1')).toHaveText('Contact.');
  });

  test('lists the four offers in order and the proof strip', async ({ page }) => {
    await page.goto('/consulting/');
    const offers = page.locator('#offers-heading + ol h3');
    await expect(offers).toHaveText([
      'Fractional founding engineer',
      'Technical advisory',
      'Scoped zero-to-one builds',
      'AI coding tools that earn their keep',
    ]);
    const proof = page.getByRole('region', { name: 'Track record' });
    await expect(proof).toContainText('Edvo');
    await expect(proof).toContainText('CDK Global');
    await expect(proof).toContainText('XYO');
  });

  // protects=the hero terminal replays whoami and start-here, ends on the contact line with no "your turn: type help" hint, then hands the prompt over;
  // fails_when=the replay never finishes, the contact line is missing, the removed hint or the old "a few clients" copy comes back, or the prompt is not visible;
  // no_claim=does not check the typing speed or the replay's intermediate frames
  test('the hero terminal replays whoami and start-here, then hands over', async ({ page }) => {
    await page.goto('/consulting/');
    const widget = page.locator('#terminal-widget');
    await expect(widget).toHaveAttribute('data-intro-done', '', { timeout: 15_000 });
    const output = page.locator('#widget-output');
    await expect(output).toContainText('senior software engineer at salty');
    // The script now ends on the contact line; the removed hint stays removed.
    await expect(output).toContainText('contact   info@bustamam.tech');
    await expect(output).not.toContainText('your turn: type help');
    await expect(output).not.toContainText('a few clients at a time');
    await expect(page.locator('#widget-input')).toBeVisible();
  });
});

test.describe('/consulting/ hero results chip', () => {
  // protects=on the AI host the results chip prints the three figures as absolute links to the main host's case studies;
  // fails_when=a results link stays root-relative (it would 404 on ai.bustamam.tech) or the chip prints no rows;
  // no_claim=does not check the figures' wording (scripts/home-figures.test.ts)
  test('the results chip links to the main host', async ({ page }) => {
    await page.goto('/consulting/');
    await page.getByRole('group', { name: 'Run a command' }).getByRole('button', { name: 'results', exact: true }).click();
    const links = page.locator('#widget-output a[href*="/work/"]');
    await expect(links).toHaveCount(3 + 1); // the three figures and the start-here /work row
    const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    for (const h of hrefs) expect(h!.startsWith('https://bustamam.tech/work/')).toBe(true);
  });
});

test.describe('/consulting/ hero without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  // protects=with JavaScript off the hero shows the static start-here session, ending on the contact line and linking /work on the main host;
  // fails_when=the whoami or contact line is missing, the removed hint is rendered, or the /work link is not the absolute main-host URL;
  // no_claim=does not check the with-JavaScript replay, which the test above covers
  test('shows the static start-here session', async ({ page }) => {
    await page.goto('/consulting/');
    const output = page.locator('#widget-output');
    await expect(output.getByText('~ $ whoami')).toBeVisible();
    await expect(output.getByText('senior software engineer at salty')).toBeVisible();
    await expect(output.getByText('contact   info@bustamam.tech')).toBeVisible();
    await expect(output.getByText('your turn: type help')).toHaveCount(0);
    await expect(output.getByRole('link', { name: /\/work/ })).toHaveAttribute('href', 'https://bustamam.tech/work/'); // /work/ is on the other host, so the link is absolute
  });
});

// protects=the home page stays indexable while the /consulting/ copies are noindex;
// fails_when=/ gains a robots meta tag of any kind;
// no_claim=says nothing about the /consulting/ pages or the AI host
test('/ is still indexable', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
});

// protects=the letterhead bar on /consulting/ and /consulting/contact/ is styled (a flex row), not an unstyled block;
// fails_when=Letterhead.astro stops loading src/styles/ai.css itself, so a page that does not import it renders the bar as display:block;
// no_claim=does not check the bar's height, colours or the rest of the AI stylesheet
for (const [consulting] of PAIRS) {
  test(`${consulting} letterhead is styled`, async ({ page }) => {
    await page.goto(consulting);
    const display = await page.locator('.ai-letterhead').first().evaluate((el) => getComputedStyle(el).display);
    expect(display).toBe('flex');
  });
}
