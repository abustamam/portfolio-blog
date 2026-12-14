import { test, expect, type Page } from '@playwright/test';

async function clearTerminalState(page: Page) {
  await page.evaluate(() => {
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

  // protects=a reload never lands a visitor in full-screen mode, and a stale terminal:open key is cleared;
  // fails_when=the shell is open after a reload, or terminal:open is still in localStorage after load;
  // no_claim=says nothing about terminal:cwd or terminal:theme, which still persist
  test('a reload never restores full-screen mode and clears the legacy key', async ({ page }) => {
    await page.goto('/');
    await clearTerminalState(page);
    await page.reload();

    const shell = page.locator('#terminal-mode-shell');
    await expect(shell).toHaveClass(/hidden/);

    await page.keyboard.press('Control+Shift+T');
    await expect(shell).not.toHaveClass(/hidden/);
    expect(await page.evaluate(() => localStorage.getItem('terminal:open'))).toBeNull();

    await page.reload();
    await expect(shell).toHaveClass(/hidden/);
    expect(await page.evaluate(() => localStorage.getItem('terminal:open'))).toBeNull();

    await page.evaluate(() => localStorage.setItem('terminal:open', '1'));
    await page.reload();
    await expect(shell).toHaveClass(/hidden/);
    expect(await page.evaluate(() => localStorage.getItem('terminal:open'))).toBeNull();
  });

  // protects=Escape exits full-screen mode and drops the terminal-mode class from <html>;
  // fails_when=Escape leaves the shell visible or the class on <html>;
  // no_claim=does not cover the minimize or close buttons, which have their own tests
  test('Escape exits full-screen mode', async ({ page }) => {
    await page.goto('/');
    await clearTerminalState(page);
    await page.reload();
    const shell = page.locator('#terminal-mode-shell');
    await page.keyboard.press('Control+Shift+T');
    await expect(shell).not.toHaveClass(/hidden/);
    await expect(page.locator('html')).toHaveClass(/terminal-mode/);
    await page.keyboard.press('Escape');
    await expect(shell).toHaveClass(/hidden/);
    await expect(page.locator('html')).not.toHaveClass(/terminal-mode/);
  });

  // protects=with the pager open, the first Escape closes only the pager and the second exits the mode;
  // fails_when=the first Escape also hides the shell, or the second does not;
  // no_claim=does not check pager paging keys
  test('Escape closes the pager first, then exits full-screen mode', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 360 });
    await page.goto('/');
    await clearTerminalState(page);
    await page.reload();
    const shell = page.locator('#terminal-mode-shell');
    await page.keyboard.press('Control+Shift+T');
    const input = page.locator('#terminal-input');
    await input.fill('cd writing');
    await input.press('Enter');
    await input.fill('cd url-shortener-phase-1-baseline');
    await input.press('Enter');
    await input.fill('cat');
    await input.press('Enter');
    const pager = page.locator('#terminal-pager');
    await expect(pager).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pager).toBeHidden();
    await expect(shell).not.toHaveClass(/hidden/);
    await page.keyboard.press('Escape');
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

// Like runInShell, but returns what the command printed as rows of cells: a two-cell row is [left, right], any other row is [text].
async function runInShellRows(page: Page, command: string): Promise<string[][]> {
  await runInShell(page, command);
  return page.locator('#terminal-output').evaluate((out, cmd) => {
    const kids = Array.from(out.children) as HTMLElement[];
    let start = -1;
    kids.forEach((k, i) => { if ((k.textContent ?? '').includes(`$ ${cmd}`)) start = i; });
    return kids.slice(start + 1).map((k) =>
      k.classList.contains('grid') ? Array.from(k.children).map((c) => c.textContent ?? '') : [k.textContent ?? ''],
    );
  }, command);
}

test.describe('terminal commands', () => {
  // protects=a visitor who types a retired command is told it does not exist;
  // fails_when=offers, capacity or coffee still print anything but "command not found";
  // no_claim=says nothing about the homepage hero script, which home-hero.spec.ts covers
  for (const gone of ['offers', 'capacity', 'coffee']) {
    test(`${gone} is not a command`, async ({ page }) => {
      const text = await runInShell(page, gone);
      expect(text).toContain(`command not found: ${gone}`);
    });
  }

  // protects=hint and man easter-eggs no longer advertise the removed coffee command;
  // fails_when=either output still contains "coffee";
  // no_claim=says nothing about what else hint or the man page lists
  test('hint and man easter-eggs omit coffee', async ({ page }) => {
    expect((await runInShell(page, 'hint')).toLowerCase()).not.toContain('coffee');
    expect((await runInShell(page, 'man easter-eggs')).toLowerCase()).not.toContain('coffee');
  });

  // protects=work lists the flagship entries in `order`, each as a company cell and a role-and-path cell;
  // fails_when=a non-flagship entry appears, the order changes, or the slug path is missing;
  // no_claim=does not check the cell widths or every field of the work collection
  test('work lists the flagship entries in order with their paths', async ({ page }) => {
    const rows = await runInShellRows(page, 'work');
    expect(rows).toEqual([
      ['Salty (formerly Embedded Insurance)', 'Senior Software Engineer  /work/salty-ai/'],
      ['Edvo', 'Founding Engineer  /work/edvo/'],
      ['Salty', 'Staff Software Engineer  /work/salty/'],
    ]);
  });

  // protects=stack prints the 12 most common skills as a skill cell and a count cell, highest count first, ties alphabetical ignoring case;
  // fails_when=there are not 12 rows, a count rises down the list, or a tie is out of case-insensitive alphabetical order (tRPC before Web3);
  // no_claim=does not recompute the counts from the content files
  test('stack prints 12 skills by count, ties alphabetical', async ({ page }) => {
    const rows = (await runInShellRows(page, 'stack')).map(([skill, count]) => ({ skill, count: Number(count) }));
    expect(rows).toHaveLength(12);
    for (let i = 1; i < rows.length; i++) {
      const [a, b] = [rows[i - 1], rows[i]];
      expect(a.count).toBeGreaterThanOrEqual(b.count);
      if (a.count === b.count) expect(a.skill.toLowerCase() < b.skill.toLowerCase()).toBe(true);
    }
  });

  // protects=resume points at the PDF, and help lists the command set including results and contact, and tab completion offers results;
  // fails_when=resume prints another path, help omits results, or still names offers/capacity, or completing "resu" does not offer results;
  // no_claim=does not check that the PDF exists, which check-resume and the build do
  test('resume prints the PDF path and help lists the new commands', async ({ page }) => {
    expect(await runInShell(page, 'resume')).toContain('résumé  /rasheed-bustamam-resume.pdf');
    const help = await runInShell(page, 'help');
    expect(help).toContain('whoami, work, results, stack, resume, start-here, contact');
    expect(help).not.toMatch(/offers|capacity/);
    const input = page.locator('#terminal-input');
    await input.fill('resu');
    await input.press('Tab');
    await expect(page.locator('#terminal-output')).toContainText('results');
  });
});

test.describe('terminal widget buttons', () => {
  // Skip the scripted intro with a click on the output, then run commands so
  // the session has a cwd, a theme and output worth keeping.
  async function startSession(page: Page) {
    await page.goto('/');
    const widget = page.locator('#terminal-widget');
    await page.locator('#widget-output').click();
    await expect(widget).toHaveAttribute('data-intro-done', '');
    const input = page.locator('#widget-input');
    await input.fill('cd work');
    await input.press('Enter');
    await input.fill('theme green');
    await input.press('Enter');
    await expect(page.locator('#widget-cwd')).toContainText('~/work');
    return widget;
  }

  // protects=the three title-bar dots are real controls with names that say what they do, and a 24px pointer target;
  // fails_when=a dot is disabled, a name says unavailable, a dot's box is under 24px, or its drawn dot is not 8px;
  // no_claim=does not check what the dots do, which the tests below cover
  test('the three dots are enabled, named, and 24px targets around an 8px dot', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#terminal-widget button:disabled')).toHaveCount(0);
    for (const name of ['Close terminal', 'Minimize terminal', 'Open terminal in full-screen mode']) {
      const btn = page.locator('#terminal-widget').getByRole('button', { name });
      await expect(btn).toBeEnabled();
      const box = await btn.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(24);
      expect(box!.height).toBeGreaterThanOrEqual(24);
      const dot = await btn.locator('.widget-dot').boundingBox();
      expect([dot!.width, dot!.height]).toEqual([8, 8]);
    }
    await expect(page.getByRole('button', { name: /unavailable/i })).toHaveCount(0);
  });

  // protects=minimize collapses the widget to its bar and restore brings it back, by pointer and by keyboard, with state exposed and focus kept on the button;
  // fails_when=the body stays visible, the name or aria-expanded does not flip, focus leaves the button, or Enter/Space does not activate it;
  // no_claim=does not check the intro playback while minimized, which the PR body describes
  test('minimize and restore work with the pointer and the keyboard', async ({ page }) => {
    const widget = await startSession(page);
    const output = page.locator('#widget-output');
    const heightOpen = (await widget.boundingBox())!.height;

    await widget.getByRole('button', { name: 'Minimize terminal' }).click();
    const restore = widget.getByRole('button', { name: 'Restore terminal' });
    await expect(restore).toHaveAttribute('aria-expanded', 'false');
    await expect(restore).toBeFocused();
    await expect(output).toBeHidden();
    await expect(page.locator('#widget-input')).toBeHidden();
    expect((await widget.boundingBox())!.height).toBeLessThan(heightOpen / 2);

    await restore.click();
    const minimize = widget.getByRole('button', { name: 'Minimize terminal' });
    await expect(minimize).toHaveAttribute('aria-expanded', 'true');
    await expect(minimize).toBeFocused();
    await expect(output).toBeVisible();
    // 1px of sub-pixel difference is allowed.
    expect(Math.abs((await widget.boundingBox())!.height - heightOpen)).toBeLessThanOrEqual(1);

    // Keyboard: Enter minimizes, Space restores.
    await minimize.focus();
    await page.keyboard.press('Enter');
    await expect(widget.getByRole('button', { name: 'Restore terminal' })).toBeFocused();
    await expect(output).toBeHidden();
    await page.keyboard.press('Space');
    await expect(widget.getByRole('button', { name: 'Minimize terminal' })).toBeFocused();
    await expect(output).toBeVisible();
  });

  // protects=close hides the widget behind an Open terminal button, focus never rests on a hidden control, and reopening keeps output, cwd and theme;
  // fails_when=the widget stays visible, focus is not on Open terminal after close or inside the widget after reopen, or the session's output, cwd or theme is lost;
  // no_claim=does not check storage across a reload, which the next test covers
  test('close leaves Open terminal, and reopen keeps the session; keyboard works', async ({ page }) => {
    const widget = await startSession(page);
    const output = page.locator('#widget-output');
    await expect(widget).toHaveAttribute('data-theme', 'green');
    const before = await output.innerText();
    expect(before).toContain('theme green');
    const heightOpen = (await widget.boundingBox())!.height;

    // Pointer close, then keyboard reopen.
    await widget.getByRole('button', { name: 'Close terminal' }).click();
    const reopen = page.getByRole('button', { name: 'Open terminal', exact: true });
    await expect(widget).toBeHidden();
    await expect(reopen).toBeVisible();
    await expect(reopen).toBeFocused();
    expect((await reopen.boundingBox())!.height).toBeLessThan(heightOpen / 2);
    await page.keyboard.press('Enter');

    await expect(widget).toBeVisible();
    await expect(reopen).toBeHidden();
    await expect(widget.getByRole('button', { name: 'Close terminal' })).toBeFocused();
    expect(await output.innerText()).toBe(before);
    await expect(page.locator('#widget-cwd')).toContainText('~/work');
    await expect(widget).toHaveAttribute('data-theme', 'green');

    // Keyboard close, from a minimized widget; reopening shows it expanded.
    await widget.getByRole('button', { name: 'Minimize terminal' }).click();
    await widget.getByRole('button', { name: 'Close terminal' }).focus();
    await page.keyboard.press('Space');
    await expect(reopen).toBeFocused();
    await reopen.click();
    await expect(output).toBeVisible();
    await expect(widget.getByRole('button', { name: 'Minimize terminal' })).toHaveAttribute('aria-expanded', 'true');
    // The prompt still takes commands.
    const input = page.locator('#widget-input');
    await input.fill('help');
    await input.press('Enter');
    await expect(output).toContainText('whoami, work, results, stack, resume, start-here, contact');
  });

  // protects=minimized and closed are page-view state: a reload shows the widget open and nothing is stored for it;
  // fails_when=a reload leaves the widget minimized or closed, or the dots write to localStorage or sessionStorage;
  // no_claim=says nothing about the cwd and theme storage the shell already uses
  test('a reload shows the widget open and nothing is stored', async ({ page }) => {
    await page.goto('/');
    const widget = page.locator('#terminal-widget');
    await expect(widget).toHaveAttribute('data-intro-done', '', { timeout: 15_000 });
    const snapshot = () =>
      page.evaluate(() => [localStorage, sessionStorage].map((s) =>
        Object.fromEntries(Object.keys(s).sort().map((k) => [k, s.getItem(k)]))));
    const before = await snapshot();
    await widget.getByRole('button', { name: 'Minimize terminal' }).click();
    await widget.getByRole('button', { name: 'Close terminal' }).click();
    await expect(widget).toBeHidden();
    expect(await snapshot()).toEqual(before);
    await page.reload();
    await expect(widget).toBeVisible();
    await expect(page.locator('#widget-output')).toBeVisible();
    await expect(widget.getByRole('button', { name: 'Minimize terminal' })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('button', { name: 'Open terminal', exact: true })).toBeHidden();
  });

  // protects=full-screen terminal mode still opens from the widget with the session, after a minimize+restore and after a close+reopen;
  // fails_when=the full-screen button stops working after either round trip, or the hand-off loses the session's output;
  // no_claim=does not check terminal mode's own title bar
  test('full-screen still works after restore and after reopen', async ({ page }) => {
    const widget = await startSession(page);
    const shell = page.locator('#terminal-mode-shell');
    const expand = widget.getByRole('button', { name: 'Open terminal in full-screen mode' });

    await widget.getByRole('button', { name: 'Minimize terminal' }).click();
    await widget.getByRole('button', { name: 'Restore terminal' }).click();
    await expand.click();
    await expect(shell).not.toHaveClass(/hidden/);
    await expect(page.locator('#terminal-output')).toContainText('theme green');
    await page.keyboard.press('Control+Shift+T');
    await expect(shell).toHaveClass(/hidden/);

    await widget.getByRole('button', { name: 'Close terminal' }).click();
    await page.getByRole('button', { name: 'Open terminal', exact: true }).click();
    await expand.click();
    await expect(shell).not.toHaveClass(/hidden/);
    await expect(page.locator('#terminal-output')).toContainText('theme green');
  });

  // protects=full-screen opened from a MINIMIZED widget shows the session's output, and leaving it leaves the widget still minimized (the code does not restore it) with aria-expanded="false", the "Restore terminal" name, and focus on a visible control;
  // fails_when=the full-screen shell opens without the session's output, the widget is half-restored (attribute and aria-expanded disagree), or focus is left on a hidden control or the body;
  // no_claim=does not say which visible control must hold focus, only that it is visible and in the widget's title bar or the page
  test('full-screen from a minimized widget keeps a consistent state on exit', async ({ page }) => {
    const widget = await startSession(page);
    const shell = page.locator('#terminal-mode-shell');
    await widget.getByRole('button', { name: 'Minimize terminal' }).click();
    await widget.getByRole('button', { name: 'Open terminal in full-screen mode' }).click();
    await expect(shell).not.toHaveClass(/hidden/);
    await expect(page.locator('#terminal-output')).toContainText('theme green');
    await page.keyboard.press('Control+Shift+T');
    await expect(shell).toHaveClass(/hidden/);

    await expect(widget).toHaveAttribute('data-minimized', '');
    const restore = widget.getByRole('button', { name: 'Restore terminal' });
    await expect(restore).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#widget-output')).toBeHidden();
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return { tag: el?.tagName, id: el?.id, visible: !!el && el !== document.body && el.getClientRects().length > 0 };
    });
    expect(focus, JSON.stringify(focus)).toMatchObject({ visible: true });
    // Restoring afterwards still works.
    await restore.click();
    await expect(page.locator('#widget-output')).toBeVisible();
  });

  // protects=the widget's labels are not repeated: one "simulated" and at most two "type help" on / and /consulting/, and help still runs;
  // fails_when=the title-bar SIMULATED label or the script's "your turn: type help" line comes back, or help stops printing;
  // no_claim=does not check the caption wording beyond those two phrases
  for (const path of ['/', '/consulting/']) {
    test(`${path} says simulated once and type help at most twice`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('#terminal-widget')).toHaveAttribute('data-intro-done', '', { timeout: 15_000 });
      const text = await page.locator('body').innerText();
      expect(text.match(/simulated/gi)).toHaveLength(1);
      const placeholder = await page.locator('#widget-input').getAttribute('placeholder');
      const mentions = (text.match(/type help/gi) ?? []).length + (placeholder?.includes('type help') ? 1 : 0);
      expect(mentions).toBeLessThanOrEqual(2);
      const input = page.locator('#widget-input');
      await input.fill('help');
      await input.press('Enter');
      await expect(page.locator('#widget-output')).toContainText('whoami, work, results, stack, resume, start-here, contact');
    });
  }

  // protects=minimized and closed states fit a 375px screen;
  // fails_when=the page scrolls sideways in the open, minimized or closed state at 375px;
  // no_claim=says nothing about the layout at other widths
  for (const path of ['/', '/consulting/']) {
    test(`${path} has no horizontal overflow at 375px open, minimized or closed`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(path);
      const widget = page.locator('#terminal-widget');
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(await overflow()).toBe(false);
      await widget.getByRole('button', { name: 'Minimize terminal' }).click();
      expect(await overflow()).toBe(false);
      await widget.getByRole('button', { name: 'Close terminal' }).click();
      await expect(page.getByRole('button', { name: 'Open terminal', exact: true })).toBeVisible();
      expect(await overflow()).toBe(false);
    });
  }
});
