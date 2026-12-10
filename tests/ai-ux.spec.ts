import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { TRAINING_OPEN } from './training-flag';

const AI_PAGES = ['/ai-training/', '/ai-quiz/', '/ai-cohort/', '/ai-cohort/prompt/', '/ai-cohort/intake/', '/ai-cohort/waitlist/'];

test.describe('AI pages: letterhead and layout', () => {
  test('AI pages show the letterhead and no terminal toggle; other pages have the toggle', async ({ page }) => {
    for (const p of AI_PAGES) {
      await page.goto(p);
      await expect(page.locator('.ai-letterhead'), p).toBeVisible();
      await expect(page.locator('#terminal-expand-btn'), p).toHaveCount(0);
      await expect(page.locator('#theme-picker-btn'), p).toBeVisible();
      await expect(page.locator('body > div > footer'), p).not.toContainText('all systems nominal');
    }
    await page.goto('/about');
    await expect(page.locator('#terminal-expand-btn')).toBeVisible();
    await expect(page.locator('.ai-letterhead')).toHaveCount(0);
  });

  // protects=every built AI-host page (each page in dist/ with the letterhead) matches the training flag: closed pages promise no cohort, no curriculum and no placeholder that repeats the label; open pages keep the letterhead note;
  // fails_when=a closed page contains "taught live", "What the training covers" or "covers →", or a notify input has a placeholder; or, flag open, a page has the letterhead without its "taught live" note;
  // no_claim=reads built HTML, not the rendered page (the quiz's script-written link is covered in ai-quiz.spec.ts); says nothing about layout.
  test('every AI-host page follows the training flag: no "taught live" or curriculum links while closed', () => {
    const dist = fileURLToPath(new URL('../dist/', import.meta.url));
    const pages: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(dir + e.name + '/');
        else if (e.name === 'index.html') pages.push(dir + e.name);
      }
    };
    walk(dist);
    const aiPages = pages.filter((p) => readFileSync(p, 'utf8').includes('class="ai-letterhead"'));
    // Letterhead pages include /ai-training/, /ai-quiz/, /consulting/ and the guides: far more than 20.
    expect(aiPages.length, 'AI-host pages found in dist/').toBeGreaterThan(20);
    let notifyForms = 0;
    for (const p of aiPages) {
      const html = readFileSync(p, 'utf8');
      const rel = p.slice(dist.length);
      if (TRAINING_OPEN) {
        expect(html, `${rel} letterhead note`).toContain('taught live by Rasheed Bustamam');
      } else {
        expect(html, `${rel} says taught live`).not.toMatch(/taught live/i);
        expect(html, `${rel} promises a curriculum`).not.toMatch(/What the training covers|covers →/);
      }
      // NotifyForm only (the quiz's own contact fields are outside #250).
      for (const f of html.match(/<form class="notify"[\s\S]*?<\/form>/g) ?? []) {
        notifyForms += 1;
        expect(f, `${rel} notify form has a placeholder`).not.toContain('placeholder=');
      }
    }
    expect(notifyForms, 'notify forms read').toBeGreaterThan(10);
  });

  test('reading columns stay narrow on a wide screen', async ({ page }) => {
    // Was 1162px at 1280: .page-shell's max-width beat Tailwind's max-w-2xl.
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const p of ['/ai-cohort/', '/ai-cohort/never-paste/', '/ai-quiz/', '/ai-cohort/intake/']) {
      await page.goto(p);
      const width = await page.locator('.ai-shell').evaluate((el) => el.getBoundingClientRect().width);
      expect(width, `${p} column is ${width}px`).toBeLessThanOrEqual(760);
    }
  });

  test('the site header, footer and homepage link to the training page only while sign-ups are open', async ({ page }) => {
    await page.goto('/');
    const links = ['nav[aria-label="Primary"] a[href="/ai-training/"]', 'nav[aria-label="Mobile primary"] a[href="/ai-training/"]', 'footer a[href="/ai-training/"]', 'main a[href="/ai-training/"], section a[href="/ai-training/"]'];
    for (const sel of links) {
      if (TRAINING_OPEN) await expect(page.locator(sel).first(), sel).toBeAttached();
      else await expect(page.locator(sel), sel).toHaveCount(0);
    }
  });

  // The worked example and the track cards are the sign-up page; the closed notice has neither.
  if (TRAINING_OPEN) {
  test('the worked example steps through task, prompt and check', async ({ page }) => {
    await page.goto('/ai-training/');
    const wx = page.locator('[data-wx]');
    await expect(wx.locator('#wx-panel-0')).toBeVisible();
    await wx.locator('[data-wx-tab="2"]').click();
    await expect(wx.locator('#wx-panel-2')).toBeVisible();
    await expect(wx.locator('#wx-panel-0')).toBeHidden();
    await expect(wx.locator('[data-wx-tab="2"]')).toHaveAttribute('aria-selected', 'true');
    await expect(wx.locator('.wx-checks > li')).toHaveCount(3);
    await wx.locator('[data-wx-tab="2"]').press('ArrowLeft');
    await expect(wx.locator('#wx-panel-1')).toBeVisible();
  });

  test('with reduced motion the example rests on the last step and nothing is hidden', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto('/ai-training/');
    await expect(page.locator('#wx-panel-2')).toBeVisible();
    await expect(page.locator('h1')).toHaveCSS('opacity', '1');
    await context.close();
  });

  test('the three track cards line up and fit side by side on desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/ai-training/');
    const tops = await page.locator('.training-track').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    const feet = await page.locator('.track-foot').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(feet).size).toBe(1);
  });
  }

  test('cohort home: pre-work ticks persist on the device', async ({ page }) => {
    await page.goto('/ai-cohort/');
    const box = page.locator('#cohort-checklist input[data-check="pre-1"]');
    await box.check();
    await page.reload();
    await expect(box).toBeChecked();
  });
});
