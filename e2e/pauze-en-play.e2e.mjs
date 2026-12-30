// Epic: Pauze en play
// What the user clicks through for AB-236 and AB-237, by what is read on the screen, wide and 390 wide. Each width has a demo
// of its own, without AGENT_BOARD_DEMO_STILL: the invented agents finish, and nothing one width presses is seen by the other.
import { spawn } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { END_WITH_US, freePort } from '../test/ports.mjs';

let server;
let base;
test.beforeAll(async () => {
  const port = await freePort();
  const { AGENT_BOARD_DEMO_STILL: _, ...env } = process.env;
  server = spawn(process.execPath, ['--import', END_WITH_US, 'server.mjs', '--demo'], { env: { ...env, PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (c) => String(c).includes('Agent board:') && resolve());
    server.once('exit', (code) => reject(new Error(`the demo stopped with ${code}`)));
  });
  server.stdout.resume();
});
test.afterAll(() => server?.kill());

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};
const fits = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

test('pause with the keyboard, the agents finish, it stands still, and after Play what to paste stands until the lead has it', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(`${base}/#/demo/board`);
  const line = page.locator('#paused');
  const held = page.locator('#view').getByText('On pause: the board sends this back after Play.');
  await expect(page.locator('#auto-fix')).toHaveText('Auto-fix: off');
  await expect(line).toBeEmpty();

  await press(page, page.getByRole('button', { name: /^Pause/ }));
  await expect(line).toContainText(/On pause since \d\d:\d\d/);
  await expect(line).toContainText('Nothing new starts.');
  await expect(line).toContainText('2 are finishing their step: DEMO-2: Sign-in page, DEMO-5: Search in orders.');
  await expect(line.getByRole('link', { name: 'DEMO-2: Sign-in page' })).toBeVisible();
  await fits(page);

  // Auto-fix may go on during a pause: what it would send back stays, and says so.
  await press(page, page.locator('#auto-fix'));
  await press(page, page.locator('#auto-fix-yes'));
  await expect(held.first()).toBeVisible();
  await expect(line).toContainText('Auto-fix waits too.');

  // Another tab has the line too, another project has none.
  await page.goto(`${base}/#/demo/home`);
  await expect(line).toContainText('Nothing new starts.');
  await page.goto(`${base}/#/greenhouse/home`);
  await expect(line).toBeEmpty();

  // You can still merge.
  await page.goto(`${base}/#/demo/home`);
  const mergeable = page.locator('.tiles .you li.verdict:visible').filter({ has: page.locator('button:enabled', { hasText: 'Approve and merge' }) }).first();
  await mergeable.getByRole('button', { name: 'Approve and merge' }).click();
  await page.locator('#panel').getByRole('button', { name: 'Merge now' }).click();
  await expect(page.locator('#merged')).toHaveText(/^DEMO-\d+ was merged$/);

  // The agents finish one after the other, within the minute.
  await expect(line).toContainText('Stands still: nobody is at work.', { timeout: 60_000 });
  await page.goto(`${base}/#/overview`);
  // The head of the shop's block: its mark, what it says of the agents and its button. Its rows have titles of their own.
  const shop = page.locator('#view h2').filter({ has: page.locator('#pause-demo') });
  await expect(shop).toContainText('On pause');
  await expect(shop).toContainText('Stands still');
  await expect(shop).not.toContainText('Sign-in page');
  await fits(page);

  await press(page, page.getByRole('button', { name: /^Play Demo/ }));
  await expect(page.getByRole('button', { name: /^Pause Demo/ })).toBeVisible();
  await page.goto(`${base}/#/demo/board`);
  // First only that it is on its way, then that the lead is busy, and only then what to paste (AB-267).
  await expect(line).toHaveText('Play is on. The lead hears it within a minute or two.');
  await expect(line.getByRole('button')).toHaveCount(0);
  await fits(page);
  await expect(line).toHaveText('Play is on. The lead is busy and hears it after this step.', { timeout: 40_000 });
  await expect(line.getByRole('button')).toHaveCount(0);
  await fits(page);
  await expect(line).toContainText('The lead has not picked up Play yet.', { timeout: 40_000 });
  await expect(line).toContainText('/team');
  const copy = line.getByRole('button', { name: /^Copy the line: \/team/ });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await press(page, copy);
  await expect(copy).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^\/team /);
  // The tickets go back to the coder, and auto-fix is still on.
  await expect(held).toHaveCount(0);
  await expect(page.locator('#auto-fix')).toHaveText(/^Auto-fix: on since /);
  await fits(page);
  await expect(line).toBeEmpty({ timeout: 45_000 });
});

test('a project where nobody is at work stands still at once, and after Play no lead is called busy', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(`${base}/#/library/home`);
  await press(page, page.getByRole('button', { name: /^Pause/ }));
  await expect(page.locator('#paused')).toContainText('Stands still: nobody is at work.');
  await press(page, page.getByRole('button', { name: /^Play/ }));
  await expect(page.locator('#paused')).toHaveText('Play is on. The lead hears it within a minute or two.');
  await expect(page.locator('#paused')).toContainText('The lead has not picked up Play yet.', { timeout: 40_000 });
});
