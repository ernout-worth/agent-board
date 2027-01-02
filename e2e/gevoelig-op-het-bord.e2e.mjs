// Epic: Gevoelig op het bord
// What the epic promises, walked through the screens of the demo, at 1280 and 390 wide. Here: "Extra review" on Tests
// (AB-261). The other tickets of the epic (AB-191) add their tests below, each under a heading of its own.
import { expect, test as base } from './test.mjs';
import { startDemo } from '../test/ports.mjs';

// A tick changes what the demo remembers, so every test starts a demo of its own. No screen may give an error.
const test = base.extend({
  baseURL: async ({}, use) => {
    // The board of the demo merges twenty times as fast, for the last test.
    const { url, server } = await startDemo({ env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1', AGENT_BOARD_DEMO_PACE: '20' } });
    await use(url);
    server.kill();
  },
  consoleErrors: [async ({ page }, use) => {
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await use(errors);
    expect(errors).toEqual([]);
  }, { auto: true }],
});

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/* ---------- Extra review (AB-261) ---------- */

const review = (page) => page.locator('.extra-review');
const box = (page, ticket) => review(page).getByRole('checkbox', { name: `Looked at: ${ticket}` });
const row = (page, name) => review(page).locator('li').filter({ hasText: name });
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const ACCOUNT = 'DEMO-304 Create an account';
const ORDERS = 'DEMO-301 Show your past orders';

test('"Extra review" says how many you looked at, and a row says why it went by itself', async ({ page }) => {
  await page.goto('/#/demo/tests');
  await expect(review(page).getByRole('heading', { name: 'Extra review 1 of 4 looked at' })).toBeVisible();
  await expect(box(page, ACCOUNT)).toBeChecked();
  await expect(box(page, ORDERS)).not.toBeChecked();
  await expect(review(page)).not.toContainText('A colour on the order button');
  const orders = row(page, 'Show your past orders');
  await expect(orders).toContainText('· Sensitive · Large');
  const why = orders.getByText('Auto-merge was on “Almost all tickets”.');
  await expect(why).toBeHidden();
  await orders.locator('summary').click();
  await expect(why).toBeVisible();
  await expect(orders.getByRole('link', { name: 'What changed on GitHub' })).toHaveAttribute('href', /\/pull\/14$/);
  expect(await sideways(page)).toBe(0);
});

test('a tick counts, says today, stays after a reload and comes off again; the box does not open the row', async ({ page }) => {
  await page.goto('/#/demo/tests');
  const orders = row(page, 'Show your past orders');
  await box(page, ORDERS).click();
  await expect(review(page).getByRole('heading', { name: 'Extra review 2 of 4 looked at' })).toBeVisible();
  await expect(box(page, ORDERS)).toBeChecked();
  await expect(box(page, ORDERS)).toBeFocused();
  await expect(orders).toContainText(`Looked at ${today()}`);
  await expect(orders.locator('details')).not.toHaveAttribute('open', '');
  await page.reload();
  await expect(box(page, ORDERS)).toBeChecked();
  await orders.locator('summary').click();
  await orders.getByRole('button', { name: 'Not looked at after all' }).click();
  await expect(box(page, ORDERS)).not.toBeChecked();
  await expect(orders.getByRole('button', { name: 'I looked at it, tick it off' })).toBeFocused();
});

test('with the keyboard: the box and the row are two stops, and after a tick the keyboard is still there', async ({ page }) => {
  await page.goto('/#/demo/tests');
  await box(page, ORDERS).focus();
  await page.keyboard.press('Tab');
  await expect(row(page, 'Show your past orders').locator('summary')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  await expect(box(page, ORDERS)).toBeChecked();
  await expect(box(page, ORDERS)).toBeFocused();
});

test('a tick the board refuses leaves the box empty and says why', async ({ page, consoleErrors }) => {
  await page.goto('/#/demo/tests');
  await page.route('**/ticks/review/*', (route) => route.fulfill({ status: 409, body: 'That ticket is not on the list. Reload the page.' }));
  for (let click = 0; click < 2; click++) {
    await box(page, ORDERS).click();
    await expect(review(page).getByRole('alert')).toHaveText('That ticket is not on the list. Reload the page.');
    await expect(box(page, ORDERS)).not.toBeChecked();
  }
  // The refusal itself is an error in the console.
  consoleErrors.length = 0;
});

test('a second row can be ticked while the first is still being saved', async ({ page }) => {
  await page.goto('/#/demo/tests');
  let go;
  const held = new Promise((resolve) => (go = resolve));
  await page.route('**/ticks/review/14-301', async (route) => {
    await held;
    await route.continue();
  });
  await box(page, ORDERS).click();
  await box(page, 'DEMO-1 Project skeleton').click();
  await expect(box(page, 'DEMO-1 Project skeleton')).toBeChecked();
  go();
  await expect(review(page).getByRole('heading', { name: 'Extra review 3 of 4 looked at' })).toBeVisible();
});

// The demo merges one pull request at a time, ordinary ones first, and waits for the checks of the main branch in between.
test('a sensitive ticket that the board merges comes at the top of the list', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/#/demo/board');
  await page.locator('#auto-merge').click();
  await page.locator('#auto-merge-all').click();
  // The board first asks whether the project is in production, when its documents don't say.
  const [notYet, yes] = [page.locator('#auto-merge-not-yet'), page.locator('#auto-merge-yes-all')];
  await expect(notYet.or(yes).first()).toBeVisible();
  if (await notYet.isVisible()) await notYet.click();
  await yes.click();
  await expect(page.locator('#auto-merge')).toHaveAccessibleName(/almost all/i);
  await page.goto('/#/demo/tests');
  await expect.poll(async () => {
    await page.reload();
    await expect(review(page).locator('li').first()).toBeVisible();
    return review(page).locator('li').first().innerText();
  }, { timeout: 60_000, intervals: [500] }).toContain('Stay signed in for a week');
  await expect(review(page).getByRole('heading', { name: 'Extra review 1 of 5 looked at' })).toBeVisible();
});
