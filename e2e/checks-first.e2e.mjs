// A ticket whose checks still run is not asked of you; when they pass it is, without a reload (AB-275). Both widths.
import { expect, test } from '@playwright/test';

// DEMO-189 in PR 440: reviewed, nothing open, and its check runs. No other test uses it.
const ID = '189';
const WORDS = /^The checks are still running, since .*\d\d:\d\d/;

/** The answer about the demo, with the checks of that ticket passed once `done()` is called, as the server gives it then. */
async function checksOf(page) {
  let passed = false;
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const card = json.cards.find((c) => c.id === ID);
    if (passed) {
      delete card.checksWait;
      card.pr.checksState = 'pass';
      for (const check of card.pr.checks) check.result = 'SUCCESS';
      card.mergeBlocks = [];
      card.turn = { who: 'you', line: 'the review report is in', since: card.turn.since };
    }
    await route.fulfill({ response, json });
  });
  return async () => {
    passed = true;
    // The page reads again when it is looked at, as it does by itself after a while.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  };
}

const noSideways = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

test('a ticket whose checks run is not on Home, and is there with an open button when they pass', async ({ page }) => {
  const pass = await checksOf(page);
  await page.goto('/#/demo/home');
  const you = page.locator('.tiles .you');
  const row = you.locator('li.verdict').filter({ has: page.locator(`a[href="#/demo/home/${ID}"]`) });
  await expect(you.locator('li.verdict').first()).toBeVisible();
  await expect(page.locator(`#view a[href="#/demo/home/${ID}"]`)).toHaveCount(0);
  const loaded = await page.evaluate(() => (window.notReloaded = true));
  expect(loaded).toBe(true);

  await pass();
  // Home shows a few rows and the rest under "Show n more".
  await expect(async () => {
    const more = page.locator('#waiting-more[aria-expanded="false"]');
    if (await more.count()) await more.click();
    await expect(row).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(row.getByRole('button', { name: 'Approve and merge' })).toBeEnabled();
  expect(await page.evaluate(() => window.notReloaded)).toBe(true);
  await noSideways(page);
});

for (const colorScheme of ['light', 'dark']) {
  test(`the card and the panel say it in words, with the keyboard, in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/#/demo/board');
    const card = page.locator(`#view a[href="#/demo/board/${ID}"]`).first();
    await expect(card).toBeVisible();
    await expect(card.getByText(WORDS)).toBeVisible();
    await noSideways(page);
    await card.focus();
    await page.keyboard.press('Enter');
    const panel = page.locator('#panel');
    await expect(panel.locator('.panel-head').getByText('Your review')).toBeVisible();
    await expect(panel.getByText(WORDS).first()).toBeVisible();
    await expect(panel.locator('#approve')).toBeDisabled();
    await expect(panel.locator('#approve')).toHaveAccessibleDescription(/still running/);
    expect(await panel.evaluate((p) => p.scrollWidth - p.clientWidth)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(card).toBeFocused();
  });
}
