// Specs with a part: where you land and what has the keyboard on the way in and out. On the demo project.
import { expect, test } from '@playwright/test';

// The switch is buttons when there is room and a list when there is none.
const control = (page, view) => page.viewportSize().width > 760 ? page.locator(`#view-${view}`) : page.locator('#specs-view');
const choose = async (page, view, name) => (page.viewportSize().width > 760 ? page.getByRole('button', { name }).click() : page.locator('#specs-view').selectOption(view));

test('a part that is no module opens without pushing the view away', async ({ page }) => {
  for (const width of [390, 900]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#/demo/specs/warehouse');
    await expect(page.locator('.m-detail')).toBeVisible();
    const view = await page.locator('.v-main > div').first().boundingBox();
    const panel = await page.locator('.m-detail').boundingBox();
    expect(view.width, `${width}`).toBeGreaterThan(width * 0.8);
    expect(panel.y, `${width}`).toBeGreaterThanOrEqual(view.y + view.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}`).toBe(0);
  }
});

test('"Open the whole map" on the page of a module ends at the map', async ({ page }) => {
  await page.goto('/#/demo/specs/checkout');
  await page.getByRole('link', { name: 'Open the whole map' }).click();
  await expect(page.locator('#whole-map')).toBeFocused();
  await expect(page.locator('#whole-map')).toBeInViewport();
  await expect(page.locator('.m-map')).toBeVisible();
});

test('a question that the filter keeps out is said, with the way to it', async ({ page }) => {
  await page.goto('/#/demo/specs');
  await page.locator('#part-filter').selectOption('m:Cart');
  await page.goto('/#/demo/home');
  await page.getByRole('link', { name: /^Specs: \d+ open question/ }).click();
  await expect(page.locator('#still-open')).toBeFocused();
  await expect(page.locator('.m-open')).toContainText('about other parts');
  await page.locator('.m-open').getByRole('button', { name: 'Show all parts' }).click();
  await expect(page.locator('#still-open')).toBeFocused();
  await expect(page.locator('#still-open')).toBeInViewport();
  await expect(page.locator('.m-open')).not.toContainText('about other parts');
});

test('back from a module that was opened from a step, the keyboard is on the view', async ({ page }) => {
  await page.goto('/#/demo/specs');
  await choose(page, 'when', 'What happens when?');
  await page.locator('.v-steps .part-link').filter({ hasText: 'Cart' }).or(page.locator('.v-steps .part-link').filter({ hasText: 'Shop' })).first().click();
  await expect(page.locator('#detail-title')).toBeFocused();
  await page.locator('.m-back').click();
  await expect(control(page, 'when')).toBeFocused();
});

test('a redraw with new data leaves the keyboard on the control of the view', async ({ page }) => {
  await page.goto('/#/demo/specs');
  await choose(page, 'when', 'What happens when?');
  await control(page, 'when').focus();
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({ response, json: { ...data, name: 'Renamed shop' } });
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.screen-head')).toContainText('Renamed shop');
  await expect(control(page, 'when')).toBeFocused();
});

test('an answer in your own words stays in order when the page is drawn again, on Specs and on a module', async ({ page }) => {
  for (const address of ['/#/demo/specs', '/#/demo/specs/checkout']) {
    await page.goto(address);
    const field = page.locator('textarea[id^="specs-own-"]').first();
    await field.click();
    await page.keyboard.type('Thirty days, and');
    // The typed text is part of the page, so the next read draws it again, with new fields.
    const before = await field.elementHandle();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => before.evaluate((el) => el.isConnected)).toBe(false);
    await page.keyboard.type(' free returns');
    await expect(field, address).toHaveValue('Thirty days, and free returns');
  }
});

test('a long word in a line that is in no step does not push the page sideways', async ({ page }) => {
  // An invented address of 60 characters with nothing to break it on.
  const word = 'https://example.com/'.padEnd(60, 'a');
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const text = data.map.text.replace(/^## Cart$[\s\S]*?(?=^- )/m, (head) => `${head}- to Shop: ${word}\n`);
    await route.fulfill({ response, json: { ...data, map: { ...data.map, text } } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/demo/specs');
  await choose(page, 'when', 'What happens when?');
  await expect(page.locator('.v-view .m-plain')).toContainText(word);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
