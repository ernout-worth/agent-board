// A page that is still open goes along with a new version (AB-201). The demo's mark is changed on its way to the browser;
// the two tests of a page the browser brings back change the code of a demo of their own.
import { chromium, expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { END_WITH_US, freePort } from '../test/ports.mjs';
import { LOCAL_ONLY } from './setup.mjs';
import { removeTempDir } from '../test/temp-dir.mjs';

/** The pages of this test whose answers go through `boardWith`. */
const passingOn = [];
/** Gives every answer of the board the headers in `board`, as if the board got another version. */
async function boardWith(page, board) {
  passingOn.push(page);
  await page.route('**/api/**', async (route) => {
    const res = await route.fetch();
    const headers = { ...res.headers() };
    if (headers['x-board-version'] && board.mark) headers['x-board-version'] = board.mark;
    if (board.restart) headers['x-board-restart'] = '1';
    await route.fulfill({ response: res, headers });
  });
}
// The page asks on by itself, so on a busy computer one of the answers above is still being passed on when the test ends.
// No fixture here: it would open a browser for the test that opens its own.
test.afterEach(() => Promise.all(passingOn.splice(0).map((page) => page.unrouteAll({ behavior: 'wait' }))));
/** A mark on the window: it is gone when the page was loaded again. */
const markPage = (page) => page.evaluate(() => (window.stillThere = true));
const loadedAgain = (page) => page.waitForFunction(() => !window.stillThere);
const refresh = async (page) => {
  const answered = page.waitForResponse((res) => res.url().includes('/api/projects/demo'));
  await page.getByRole('button', { name: 'Refresh' }).click();
  await answered;
};

test('with nothing to lose the page loads the new version by itself, at the same place', async ({ page }) => {
  const board = {};
  await boardWith(page, board);
  await page.goto('/#/demo/home');
  await expect(page.locator('#view .home')).toBeVisible();
  await page.evaluate(() => scrollTo(0, 300));
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(0);
  await markPage(page);
  board.mark = 'new-mark';
  // As when you come back to the page: no click, so nothing moves.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await loadedAgain(page);
  await expect(page).toHaveURL(/#\/demo\/home$/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
  await expect(page.locator('#version')).toBeEmpty();
});

test('with a text typed in "Add" the page does not load by itself, and it does once the panel is closed', async ({ page }) => {
  const board = {};
  await boardWith(page, board);
  await page.goto('/#/demo/feedback');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('#add-text').fill('An invented idea');
  await markPage(page);
  board.mark = 'new-mark';
  // The panel lies over the page, so the page is read as when you come back to it.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#version')).toContainText('The board has a new version');
  expect(await page.evaluate(() => window.stillThere)).toBe(true);
  await expect(page.locator('#add-text')).toHaveValue('An invented idea');
  await page.keyboard.press('Escape');
  // Nothing is left to lose, so the next reading loads the page by itself. It may be doing that already.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))).catch(() => {});
  await loadedAgain(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('a board that has to be restarted says so, and the page stays', async ({ page }) => {
  const board = {};
  await boardWith(page, board);
  await page.goto('/#/demo/home');
  await expect(page.locator('#view .home')).toBeVisible();
  await markPage(page);
  board.restart = true;
  board.mark = 'new-mark';
  await refresh(page);
  await expect(page.locator('#version')).toContainText('The board was updated, but still runs the old version. Ask the lead to restart it.');
  expect(await page.evaluate(() => window.stillThere)).toBe(true);
});

/**
 * A demo on a copy of the code, so a test can change it. `update` stops it, puts `text` on the button "Refresh" and starts
 * it again on the same port.
 */
async function ownBoard() {
  const dir = await mkdtemp(join(tmpdir(), 'board-back-'));
  const root = fileURLToPath(new URL('..', import.meta.url));
  for (const f of ['server.mjs', 'src', 'public', 'test', 'GUIDE.md', 'team/settings.json']) await cp(join(root, f), join(dir, f), { recursive: true });
  const port = await freePort();
  let server;
  const start = () => new Promise((resolve, reject) => {
    // The demo asks GitHub nothing; with an empty PATH it could not either.
    server = spawn(process.execPath, ['--import', END_WITH_US, 'server.mjs', '--demo'], { cwd: dir, env: { ...process.env, PATH: '', PORT: String(port), AGENT_BOARD_DEMO_STILL: '1' } });
    server.stdout.on('data', (d) => /Agent board:/.test(d) && resolve());
    server.once('exit', (code) => reject(new Error(`The server stopped with ${code}`)));
  });
  const stop = () => new Promise((resolve) => (server.exitCode === null && server.signalCode === null ? server.once('exit', resolve).kill() : resolve()));
  const file = join(dir, 'public/index.html');
  await start();
  return {
    dir,
    url: `http://127.0.0.1:${port}/#/demo/home`,
    elsewhere: `http://127.0.0.1:${port}/icon.svg`,
    update: async (text) => {
      await stop();
      await writeFile(file, (await readFile(file, 'utf8')).replace('>Refresh<', `>${text}<`));
      await start();
    },
    close: async () => {
      await stop();
      await removeTempDir(dir);
    },
  };
}

test.describe('a page the browser brings back', () => {
  // The size of the window plays no part, and both tests start a server and a browser of their own.
  test.skip(({ viewport }) => viewport.width < 1000, 'once is enough');
  let board;
  test.beforeEach(async () => (board = await ownBoard()));
  test.afterEach(() => board?.close());

  test('with Back is the page of the board as it is now', async ({ page }) => {
    await page.goto(board.url);
    await expect(page.locator('#view .home')).toBeVisible();
    await page.goto(board.elsewhere);
    await board.update('Version two');
    await page.goBack();
    await expect(page.locator('#refresh')).toHaveText('Version two');
  });

  test('in a tab that Chrome reopens is the page of the board as it is now', async () => {
    const open = (args = []) => chromium.launchPersistentContext(join(board.dir, 'profile'), { channel: 'chrome', args: [...LOCAL_ONLY, ...args] });
    let context = await open();
    try {
      const page = context.pages()[0];
      await page.goto(board.url);
      await expect(page.locator('#view .home')).toBeVisible();
      await context.close();
      await board.update('Version two');
      context = await open(['--restore-last-session']);
      const restored = () => context.pages().find((p) => p.url() === board.url);
      await expect.poll(() => Boolean(restored())).toBe(true);
      await expect(restored().locator('#refresh')).toHaveText('Version two');
    } finally {
      await context.close();
    }
  });
});
