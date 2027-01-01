// "The last 14 days" on Team (AB-127), in the invented project with many finished tickets: with the keyboard only, wide
// and 390 wide.
import { expect, test } from './test.mjs';

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};

test('a row opens, and a ticket in it opens on top of Team and brings you back to it', async ({ page }) => {
  await page.goto('/#/lantern/team');
  const part = page.locator('.tm-days');
  await expect(part).toContainText('21 finished tickets');
  for (const fold of ['rounds', 'findings']) {
    const row = page.locator(`[data-fold-id="team/${fold}"]`);
    await press(page, row.locator('summary'));
    const link = row.locator('.tm-tickets a').first();
    await press(page, link);
    await expect(page).toHaveURL(/#\/lantern\/team\/[\w-]+$/);
    await expect(page.locator('#panel h2').first()).toContainText('Show the delivery cost before checkout');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/lantern\/team$/);
    await expect(link).toBeFocused();
  }
  // Also with both rows open, the page is not wider than the window.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('the tokens stand per step with their number, and the ticket that stands out opens and brings you back (AB-129)', async ({ page }) => {
  await page.goto('/#/lantern/team');
  const row = page.locator('.tk-steps li').filter({ hasText: 'Building' });
  await expect(row).toContainText(/\d\.\d M\s+before: \d\.\d M/);
  expect((await row.locator('.tk-bar i').first().boundingBox()).width).toBeGreaterThan(40);
  await expect(page.locator('.tk-steps li').filter({ hasText: 'Review' })).toContainText('1 session is gone, or not counted yet.');
  const link = page.locator('#team-tokens-out-1');
  await press(page, link);
  await expect(page.locator('#panel h2').first()).toContainText('Show the delivery cost before checkout');
  await page.keyboard.press('Escape');
  await expect(link).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('a party opens with the keyboard, and a ticket of it opens on top of Team and brings you back (AB-130)', async ({ page }) => {
  await page.goto('/#/lantern/team');
  const block = page.locator('.tm-waiting');
  await expect(block).toContainText('Still waiting now, so not counted yet: LS-41');
  const row = page.locator('[data-fold-id="team/wait-you"]');
  await press(page, row.locator('summary'));
  expect((await row.locator('.tm-bar i').first().boundingBox()).width).toBeGreaterThan(100);
  const link = row.locator('.tm-tickets a').first();
  await press(page, link);
  await expect(page).toHaveURL(/#\/lantern\/team\/[\w-]+$/);
  await page.keyboard.press('Escape');
  await expect(link).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('Home has no block "Reviews"', async ({ page }) => {
  await page.goto('/#/lantern/home');
  await expect(page.locator('#view summary').first()).toBeVisible();
  await expect(page.locator('#view summary').filter({ hasText: /^Reviews/ })).toHaveCount(0);
});

test('the bugs found after merging open with the keyboard, and each link goes to its place (AB-131)', async ({ page }) => {
  await page.goto('/#/lantern/team');
  const row = page.locator('[data-fold-id="team/bugs"]');
  await expect(row).toContainText('3 found after merging. Before: 1.');
  await press(page, row.locator('summary'));
  await expect(row.locator('li')).toHaveCount(3);
  // The browser says a moment later that the row is open, and only then does the board remember it. The test can follow a
  // link before that, and the row is then closed when it comes back (AB-135).
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lanes:lantern'))).toContain('"team/bugs":true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await press(page, row.getByRole('link', { name: 'The receipt mail shows the old address' }));
  await expect(page).toHaveURL(/#\/lantern\/feedback\/42$/);
  await expect(page.locator('#view, #panel').filter({ hasText: 'The receipt mail shows the old address' }).first()).toBeVisible();
  await page.goto('/#/lantern/team');
  await press(page, page.locator('[data-fold-id="team/bugs"]').getByRole('link', { name: 'Sorting by price puts sold-out products first' }));
  await expect(page).toHaveURL(/#\/lantern\/tests/);
  // The newest report stands open at the top of Tests.
  await expect(page.locator('#report-1')).toBeInViewport();
  await expect(page.locator('#view')).toContainText('Sorting by price puts sold-out products first');
});

test('the merge conflicts open with the keyboard, and a ticket opens on top of Team and brings you back (AB-128)', async ({ page }) => {
  await page.goto('/#/lantern/team');
  const row = page.locator('[data-fold-id="team/conflicts"]');
  await expect(row).toContainText('At least 10 tickets had one. Before: at least 2 of 19.');
  await press(page, row.locator('summary'));
  await expect(row.locator('.tm-tickets li').first()).toContainText('2 conflicts');
  await expect(row).toContainText('And 5 tickets with 1 conflict:');
  const link = row.locator('.tm-tickets a').first();
  await press(page, link);
  await expect(page).toHaveURL(/#\/lantern\/team\/[\w-]+$/);
  await page.keyboard.press('Escape');
  await expect(link).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await page.goto('/#/demo/team');
  await expect(page.locator('#team-conflicts')).toContainText('None seen.');
});

test('a line of "Next to the 14 days before" goes to its block and opens it, and the marks have their words (AB-132)', async ({ page }) => {
  await page.goto('/#/lantern/team');
  const list = page.locator('.tm-stands');
  await expect(list).toContainText('Work waits longer than before');
  await expect(list.locator('li').nth(0)).toContainText('▲ Clearly longer');
  await expect(list.locator('li').nth(2)).toContainText('▼ Clearly fewer');
  await press(page, list.locator('#team-to-conflicts'));
  await expect(page.locator('[data-fold-id="team/conflicts"]')).toHaveAttribute('open', '');
  await expect(page.locator('#team-conflicts')).toBeFocused();
  await expect(page.locator('#team-conflicts')).toBeInViewport();
  await press(page, list.locator('#team-to-waiting'));
  await expect(page.locator('#team-waiting')).toBeFocused();
  await expect(page).toHaveURL(/#\/lantern\/team$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await page.goto('/#/demo/team');
  await expect(page.locator('.tm-stands li').first()).toContainText('Too few to compare');
});

test('the line of Home goes to its block on Team with the keyboard, and the small project has none (AB-133)', async ({ page }) => {
  await page.goto('/#/lantern/home');
  await expect(page.locator('.tm-worse')).toContainText('Work waits longer than before and more tickets had a merge conflict.');
  await expect(page.locator('#view')).toContainText('Which agents are working right now stands on');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await press(page, page.locator('#home-worse'));
  await expect(page).toHaveURL(/#\/lantern\/team$/);
  await expect(page.locator('#team-waiting')).toBeFocused();
  await expect(page.locator('#team-waiting')).toBeInViewport();
  await page.goto('/#/demo/home');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('.tm-worse')).toHaveCount(0);
});

test('a plan is chosen with the keyboard, its ticket opens on top, and nothing scrolls sideways (AB-134)', async ({ page }) => {
  await page.goto('/#/lantern/team');
  await press(page, page.locator('#subtabs a', { hasText: 'Per plan' }));
  await expect(page.locator('#plan-name')).toHaveText('Order mails');
  await press(page, page.locator('#pp-pick-shop-on-a-phone'));
  await expect(page).toHaveURL(/#\/lantern\/plans\?plan=shop-on-a-phone$/);
  await expect(page.locator('#plan-name')).toHaveText('Shop on a phone');
  await expect(page.locator('.pp-numbers')).toContainText('Not measured: no session of this plan is left to count.');
  await press(page, page.locator('#plan-row-50'));
  await expect(page.locator('#panel')).toBeVisible();
  await expect(page).toHaveURL(/#\/lantern\/plans\/50\?plan=shop-on-a-phone$/);
  await expect(page.locator('#plan-name')).toHaveText('Shop on a phone');
  // Closing brings you back to the same plan, on the ticket you came from (AB-336).
  await page.keyboard.press('Escape');
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page).toHaveURL(/#\/lantern\/plans\?plan=shop-on-a-phone$/);
  await expect(page.locator('#plan-row-50')).toBeFocused();
  // Also after a reload with the ticket open.
  await press(page, page.locator('#plan-row-50'));
  await page.reload();
  await expect(page.locator('#panel')).toBeVisible();
  await press(page, page.locator('#panel [data-close]'));
  await expect(page).toHaveURL(/#\/lantern\/plans\?plan=shop-on-a-phone$/);
  await expect(page.locator('#plan-name')).toHaveText('Shop on a phone');
  await press(page, page.locator('#pp-pick-order-mails'));
  await expect(page.locator('.pp-learned')).toContainText('Built twice');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('Home links to a plan and its numbers, and "Open the plan" lands on that plan (AB-336)', async ({ page }) => {
  await page.goto('/#/lantern/home');
  await press(page, page.locator('#home-plan-order-mails'));
  await press(page, page.locator('#home-numbers-order-mails'));
  await expect(page).toHaveURL(/#\/lantern\/plans\?plan=order-mails$/);
  await expect(page.locator('#plan-name')).toBeFocused();
  await press(page, page.locator('#plan-open'));
  await expect(page).toHaveURL(/#\/lantern\/home$/);
  await expect(page.locator('#home-plan-order-mails')).toBeFocused();
  await expect(page.locator('#home-plan-order-mails')).toBeInViewport();
});
