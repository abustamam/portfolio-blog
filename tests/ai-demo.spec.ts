import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page, type Request } from '@playwright/test';

// The ai-demo, moved from bustamam-tech-agency (#194). In production nginx
// serves it at https://ai-demo.bustamam.tech/; the preview serves it at /ai-demo/.
const PATH = '/ai-demo/?v=coffee';
const ENDPOINT = '**/api/ai-quiz/demo';
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
// Words that explain how the demo is built; a visitor should never read them (#253).
const BANNED_WORDS = ['real workflow', 'simulation', 'mock', 'vertical', 'not watching', 'send this reply'];

async function fill(page: Page) {
  await page.goto(PATH);
  await page.locator('#c-first').fill('Jordan');
  await page.locator('#c-email').fill('jordan@example.com');
  await page.locator('#c-brew').selectOption({ index: 1 });
  await page.locator('#c-roast').selectOption({ index: 1 });
}

test.describe('ai-demo', () => {
  test('the built page posts to the intake route on its own host, not the old Worker route', () => {
    const html = readFileSync(`${DIST}ai-demo/index.html`, 'utf8');
    expect(html).toContain("fetch('/api/ai-quiz/demo'");
    expect(html).not.toContain('/api/demo-intake');
    expect(html).toContain('href="/ai-demo/favicon.svg"');
    // Every root-relative asset must exist under the root that nginx serves for ai-demo.*.
    for (const [, path] of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
      expect(path.startsWith('/_astro/') || path === '/ai-demo/favicon.svg', path).toBe(true);
    }
  });

  test('the form says how long requests are kept and that the text goes to Anthropic', async ({ page }) => {
    await page.goto(PATH);
    const note = page.locator('#intake-form #data-note');
    await expect(note).toBeVisible();
    await expect(note).toContainText('deleted after 90 days');
    await expect(note).toContainText("sent to Anthropic's Claude model");
  });

  test('a submission sends name, email, message, vertical and the honeypot, then shows the result', async ({ page }) => {
    let sent: Request | undefined;
    await page.route(ENDPOINT, (route) => {
      sent = route.request();
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await fill(page);
    await page.locator('#btn-submit').click();
    await expect(page.locator('#view-result')).toBeVisible();
    expect(sent!.method()).toBe('POST');
    expect(sent!.headers()['content-type']).toBe('application/json');
    const body = sent!.postDataJSON();
    expect(Object.keys(body).sort()).toEqual(['email', 'message', 'name', 'vertical', 'website']);
    expect(body).toMatchObject({ email: 'jordan@example.com', vertical: 'coffee', website: '' });
    expect(body.name).toContain('Jordan');
  });

  // protects: the result screen states three facts, each once, in its own element (#result-sent: the
  //   submission emails the owner and the address typed; #result-example: the summary is an example;
  //   #result-nothing-sent: the draft reply goes nowhere); no pending item, no disabled button, and the
  //   draft is labelled "Example draft reply".
  // fails_when: an id is missing, duplicated or outside the visible result screen, or lacks its key phrase;
  //   the key phrases appear anywhere else on the screen; a timeline dot is pending; a disabled button is
  //   back; or visible text uses a word from BANNED_WORDS.
  // no_claim: does not check the exact sentences (any wording that keeps the key phrase passes), the posted
  //   payload (the test above does), or what is really mailed; the network is stubbed, nothing is sent.
  test('the result screen states the three facts once, with nothing pending and no disabled button', async ({ page }) => {
    await page.route(ENDPOINT, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
    await fill(page);
    await page.locator('#btn-submit').click();
    const result = page.locator('#view-result');
    await expect(result).toBeVisible();
    await expect(page.locator('#timeline .tl-item')).toHaveCount(2);
    await expect(page.locator('#email-mock .em-draft-block')).toContainText('Example draft reply');
    const text = await result.innerText();
    expect(text.length).toBeGreaterThan(200);
    // Each fact: one element, inside the visible result screen, carrying its key phrase; the phrase is
    // found once in the whole screen's text, so it is not repeated elsewhere.
    const facts: [string, RegExp][] = [
      ['#result-sent', /address you typed/i],
      ['#result-example', /summary below is an example/i],
      ['#result-nothing-sent', /not sent to anyone/i],
    ];
    for (const [id, phrase] of facts) {
      await expect(page.locator(id), id).toHaveCount(1);
      await expect(result.locator(id), id).toBeVisible();
      await expect(result.locator(id), id).toContainText(phrase);
      expect(text.match(new RegExp(phrase.source, 'gi'))?.length, id).toBe(1);
    }
    // No completed-delivery claim: the 200 comes back before anything is mailed.
    expect(text).not.toMatch(/\bsent two\b|emails? (was|were|has been|have been) sent|\bwas sent\b|\bwere sent\b/i);
    // The visitor plays the customer, so nothing may say nothing goes to a customer.
    expect(text).not.toMatch(/nothing is sent to (a|any) customer/i);
    await expect(result.locator('.tl-dot.pending')).toHaveCount(0);
    await expect(result.locator('button:disabled')).toHaveCount(0);
    await expect(result.locator('#btn-reset')).toHaveText('Try another business type');
    for (const word of BANNED_WORDS) {
      expect(text.toLowerCase(), word).not.toContain(word);
    }
  });

  test('the picker heading and copy use plain words', async ({ page }) => {
    // protects: the first screen's heading is the plain statement of the page.
    // fails_when: the heading reverts, or the picker screen shows "vertical" or "mock".
    // no_claim: nothing about the result screen.
    await page.goto('/ai-demo/');
    await expect(page.locator('#view-pick h1')).toHaveText('Try the intake form as a customer');
    const text = (await page.locator('#view-pick').innerText()).toLowerCase();
    expect(text.length).toBeGreaterThan(50);
    for (const word of BANNED_WORDS) expect(text, word).not.toContain(word);
  });

  test('a 429 says nothing was sent and keeps the form', async ({ page }) => {
    await page.route(ENDPOINT, (route) => route.fulfill({ status: 429, contentType: 'application/json', body: '{"ok":false}' }));
    await fill(page);
    await page.locator('#btn-submit').click();
    await expect(page.locator('#form-error')).toContainText('Too many demo submissions');
    await expect(page.locator('#view-result')).toBeHidden();
    await expect(page.locator('#c-first')).toHaveValue('Jordan');
  });

  test('a 503 (intake not configured) is an error, never a success', async ({ page }) => {
    await page.route(ENDPOINT, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"not available"}' }));
    await fill(page);
    await page.locator('#btn-submit').click();
    await expect(page.locator('#form-error')).toContainText('Nothing was sent');
    await expect(page.locator('#view-result')).toBeHidden();
  });
});

test.describe('ai-demo hand-off from the concept sites', () => {
  test('choice fields in the URL prefill the form; personal fields and unknown values do not', async ({ page }) => {
    await page.goto('/ai-demo/?v=electrical&service=EV+charger+installation&urgency=soon&first_name=Eve&email=eve%40example.com&phone=555');
    await expect(page.locator('#e-service')).toHaveValue('EV charger installation');
    await expect(page.locator('#e-urgency')).toHaveValue('soon');
    await expect(page.locator('#e-first')).toHaveValue('');
    await expect(page.locator('#e-email')).toHaveValue('');
    await expect(page.locator('#e-phone')).toHaveValue('');
    // The address bar drops the hand-off fields once the form is shown.
    expect(new URL(page.url()).search).toBe('?v=electrical');

    await page.goto('/ai-demo/?v=dental&service=Invisalign&new_patient=yes');
    await expect(page.locator('#d-service')).toHaveValue('Invisalign');
    await expect(page.locator('input[name="new_patient"][value="yes"]')).toBeChecked();

    await page.goto('/ai-demo/?v=coffee&brew_method=Espresso&roast_pref=not-a-roast');
    await expect(page.locator('#c-brew')).toHaveValue('Espresso');
    await expect(page.locator('#c-roast')).toHaveValue('');
  });
});

test.describe('ai-demo: no decoration, site palette, self-hosted fonts', () => {
  const html = () => readFileSync(`${DIST}ai-demo/index.html`, 'utf8');

  test('the built page has no emoji icons, status pill or eyebrow', () => {
    const h = html();
    // Pictographs, miscellaneous technical (hourglass), miscellaneous symbols (coffee, bolt), and the envelope. Check marks are fine.
    expect(h).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2300}-\u{23FF}\u{2600}-\u{26FF}\u{2709}]/u);
    for (const s of ['live-pill', 'live-dot', 'pick-eyebrow', 'v-icon']) expect(h, s).not.toContain(s);
    expect(h).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });

  test('it requests nothing from another host and sets the heading in the site serif', async ({ page, baseURL }) => {
    const external: string[] = [];
    const origin = new URL(baseURL!).origin;
    page.on('request', (r) => {
      if (!r.url().startsWith('data:') && new URL(r.url()).origin !== origin) external.push(r.url());
    });
    await page.goto('/ai-demo/');
    await page.waitForLoadState('networkidle');
    expect(external).toEqual([]);
    const h1 = page.locator('#view-pick h1');
    expect(await h1.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^"?Newsreader/);
    // The computed string is true even when the font never loads; require a loaded face.
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'Newsreader Variable' && f.status === 'loaded').length;
    });
    expect(loaded).toBeGreaterThan(0);
  });

  test('nothing blurs, glows or animates at rest', async ({ page }) => {
    await page.goto('/ai-demo/');
    await expect(page.locator('nav')).toHaveCSS('backdrop-filter', 'none');
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    // The old cards lifted, filled and recoloured their border on hover. Turn transitions off so
    // the hover state is read at once, then check none of that is left.
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
    const card = page.locator('.v-card').first();
    await card.hover();
    await expect(card).toHaveCSS('transform', 'none');
    await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(card).toHaveCSS('box-shadow', 'none');
  });

  for (const [scheme, bg] of [
    ['light', 'rgb(245, 244, 239)'],
    ['dark', 'rgb(10, 12, 16)'],
  ] as const) {
    test(`it uses the site's ${scheme} background when the reader prefers ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/ai-demo/');
      await expect(page.locator('body')).toHaveCSS('background-color', bg);
    });
  }
});
