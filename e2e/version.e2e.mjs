// A page that is still open goes along with a new version (AB-201). The demo's mark is changed on its way to the browser.
import { expect, test } from '@playwright/test';

/** Gives every answer of the board the headers in `board`, as if the board got another version. */
async function boardWith(page, board) {
  await page.route('**/api/**', async (route) => {
    const res = await route.fetch();
    const headers = { ...res.headers() };
    if (headers['x-board-version'] && board.mark) headers['x-board-version'] = board.mark;
    if (board.restart) headers['x-board-restart'] = '1';
    await route.fulfill({ response: res, headers });
  });
}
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

test('with a typed idea the line with "Load it" shows, and the page loads when you click it', async ({ page }) => {
  const board = {};
  await boardWith(page, board);
  await page.goto('/#/demo/feedback');
  await page.locator('#idea-text').fill('An invented idea');
  await markPage(page);
  board.mark = 'new-mark';
  await refresh(page);
  await expect(page.locator('#version')).toContainText('The board has a new version');
  expect(await page.evaluate(() => window.stillThere)).toBe(true);
  await expect(page.locator('#idea-text')).toHaveValue('An invented idea');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await page.getByRole('button', { name: 'Load it' }).click();
  await loadedAgain(page);
  await expect(page.locator('#idea-text')).toHaveValue('');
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
