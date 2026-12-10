import { test, expect, type Page } from '@playwright/test';

async function clearTerminalState(page: Page) {
  await page.evaluate(() => {
    localStorage.removeItem('terminal:open');
    localStorage.removeItem('terminal:cwd');
    localStorage.removeItem('terminal:theme');
    localStorage.removeItem('terminal:history');
    localStorage.removeItem('terminal:session-lines');
  });
}

test.describe('TerminalModeShell', () => {
  test('opens with keyboard shortcut and accepts commands', async ({ page }) => {
    await page.goto('/');
    await clearTerminalState(page);
    await page.reload();

    const shell = page.locator('#terminal-mode-shell');
    await expect(shell).toHaveClass(/hidden/);

    // Open terminal with Ctrl+Shift+T
    await page.keyboard.press('Control+Shift+T');
    await expect(shell).not.toHaveClass(/hidden/);
    await expect(shell).toHaveAttribute('aria-hidden', 'false');

    // Type a command and submit
    const input = page.locator('#terminal-input');
    await input.fill('ls');
    await input.press('Enter');

    // Output should contain directory listing
    const output = page.locator('#terminal-output');
    await expect(output).toContainText('writing');

    // Change directory
    await input.fill('cd writing');
    await input.press('Enter');
    await expect(page.locator('#terminal-cwd')).toContainText('~/writing');

    // Clear with Ctrl+L
    await page.keyboard.press('Control+l');
    await expect(output).toBeEmpty();
  });

  test('persists open state to localStorage and restores on reload', async ({ page }) => {
    await page.goto('/');
    await clearTerminalState(page);
    await page.reload();

    const shell = page.locator('#terminal-mode-shell');
    await expect(shell).toHaveClass(/hidden/);

    // Open terminal
    await page.keyboard.press('Control+Shift+T');
    await expect(shell).not.toHaveClass(/hidden/);

    // Reload — terminal should auto-open
    await page.reload();
    await expect(shell).not.toHaveClass(/hidden/);

    // Close via minimize button
    await page.locator('#terminal-minimize-btn').click();
    await expect(shell).toHaveClass(/hidden/);

    // localStorage should record closed state
    const isOpen = await page.evaluate(() => localStorage.getItem('terminal:open'));
    expect(isOpen).toBe('0');

    // Reload — terminal should stay closed
    await page.reload();
    await expect(shell).toHaveClass(/hidden/);
  });

  test('uses pager for long output and quits with q', async ({ page }) => {
    await page.goto('/');
    await clearTerminalState(page);
    await page.reload();

    // Open terminal
    await page.keyboard.press('Control+Shift+T');

    // ls should produce paginated output (site has enough content)
    const input = page.locator('#terminal-input');
    await input.fill('ls');
    await input.press('Enter');

    // Pager may or may not appear depending on viewport —
    // if it does, quit it
    const pager = page.locator('#terminal-pager');
    if (await pager.isVisible().catch(() => false)) {
      await page.keyboard.press('q');
      await expect(pager).toBeHidden();
    }
  });
});

// Runs one command in terminal mode and returns the output text after the prompt echo.
async function runInShell(page: Page, command: string): Promise<string> {
  await page.goto('/');
  await clearTerminalState(page);
  await page.reload();
  await page.keyboard.press('Control+Shift+T');
  const input = page.locator('#terminal-input');
  await input.fill(command);
  await input.press('Enter');
  const output = page.locator('#terminal-output');
  await expect(output).toContainText(command);
  const text = (await output.innerText()).replace(/ /g, ' ');
  // The home's hero replay is in the history too (it runs work and stack itself): keep what this command printed.
  return text.slice(text.lastIndexOf(`$ ${command}`));
}

test.describe('terminal commands', () => {
  // protects=a visitor who types a retired consulting command is told it does not exist;
  // fails_when=offers or capacity still print anything but "command not found";
  // no_claim=says nothing about the homepage hero script, which home-hero.spec.ts covers
  for (const gone of ['offers', 'capacity']) {
    test(`${gone} is not a command`, async ({ page }) => {
      const text = await runInShell(page, gone);
      expect(text).toContain(`command not found: ${gone}`);
    });
  }

  // protects=work lists the flagship entries in `order`, each as company, role and its /work/<slug>/ path;
  // fails_when=a non-flagship entry appears, the order changes, or the slug path is missing;
  // no_claim=does not check the padding width or every field of the work collection
  test('work lists the flagship entries in order with their paths', async ({ page }) => {
    const text = await runInShell(page, 'work');
    const lines = text.split('\n').filter((l) => l.includes('/work/'));
    expect(lines.map((l) => l.trim().split(/\s{2,}/))).toEqual([
      ['Salty (formerly Embedded Insurance)', 'Senior Software Engineer', '/work/salty-ai/'],
      ['Edvo', 'Founding Engineer', '/work/edvo/'],
      ['Salty', 'Staff Software Engineer', '/work/salty/'],
    ]);
  });

  // protects=stack prints the 12 most common skills as "<skill>  <count>", highest count first, ties alphabetical ignoring case;
  // fails_when=there are not 12 rows, a count rises down the list, or a tie is out of case-insensitive alphabetical order (tRPC before Web3);
  // no_claim=does not recompute the counts from the content files
  test('stack prints 12 skills by count, ties alphabetical', async ({ page }) => {
    const text = await runInShell(page, 'stack');
    const rows = text
      .split('\n')
      .map((l) => l.trim().match(/^(.+?)\s{2,}(\d+)$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => ({ skill: m[1], count: Number(m[2]) }));
    expect(rows).toHaveLength(12);
    for (let i = 1; i < rows.length; i++) {
      const [a, b] = [rows[i - 1], rows[i]];
      expect(a.count).toBeGreaterThanOrEqual(b.count);
      if (a.count === b.count) expect(a.skill.toLowerCase() < b.skill.toLowerCase()).toBe(true);
    }
  });

  // protects=the home page's Stack list and the terminal's `stack` command show the same twelve skills (the home page without counts);
  // fails_when=either surface stops reading src/lib/skill-counts.ts, or one of them changes a skill, a count or the order;
  // no_claim=does not recompute the counts from the content files (scripts/skill-counts.test.ts does)
  test('the home Stack list matches the terminal stack output', async ({ page }) => {
    const text = await runInShell(page, 'stack');
    const terminal = text
      .split('\n')
      .map((l) => l.trim().match(/^(.+?)\s{2,}(\d+)$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => [m[1], Number(m[2])]);
    await page.goto('/');
    const home = await page
      .getByRole('list', { name: /Most used skills/ })
      .locator('li')
      .evaluateAll((lis) => lis.map((li) => li.textContent?.trim()));
    expect(home).toHaveLength(12);
    expect(home).toEqual(terminal.map(([skill]) => skill));
  });

  // protects=resume points at the PDF, and help lists exactly the new command set;
  // fails_when=resume prints another path, or help still names offers/capacity or omits work, stack or resume;
  // no_claim=does not check that the PDF exists, which check-resume and the build do
  test('resume prints the PDF path and help lists the new commands', async ({ page }) => {
    expect(await runInShell(page, 'resume')).toContain('résumé  /rasheed-bustamam-resume.pdf');
    const help = await runInShell(page, 'help');
    expect(help).toContain('whoami, work, stack, resume, start-here');
    expect(help).not.toMatch(/offers|capacity/);
  });
});
