// Small things you can run into on the screen (AB-286). The demo, with what each test needs answered here.
import { expect, test } from '@playwright/test';

const SHORT = 'Cart';
const LONG = 'A part with a very long name ok';

test('a short name of a part stays whole next to a long one, on a line of the compact board', async ({ page }) => {
  test.skip(test.info().project.name !== 'wide', 'the compact view is for a wide screen');
  // Invented: one ticket of the demo gets the two names.
  let changed;
  await page.route('**/api/projects/demo', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    const card = data.cards.find((c) => c.column === 'ready');
    card.parts = { parts: [SHORT, LONG], whole: false, unknown: [] };
    changed = card.id;
    await route.fulfill({ response: res, json: data });
  });
  await page.goto('/#/demo/board');
  await expect(page.getByText(LONG, { exact: true }).first()).toBeAttached();
  const line = page.locator('.lines li').filter({ has: page.locator(`a[href$="/${changed}"]`) });
  const whole = (name) => line.locator('.part-tags').getByText(name, { exact: true }).evaluate((e) => e.scrollWidth <= e.clientWidth);
  await expect(line).toBeVisible();
  expect(await whole(SHORT)).toBe(true);
  // The long one is the one that gives way.
  expect(await whole(LONG)).toBe(false);
});

test('a star that is refused on the last row: the message is within the window', async ({ page }) => {
  test.skip(test.info().project.name !== 'narrow', 'on a wide screen there is room under the row');
  await page.route('**/api/projects/demo/feedback/*/stars', (route) => route.fulfill({ status: 409, body: 'GitHub did not answer.' }));
  await page.goto('/#/demo/feedback');
  const row = page.locator('.in-row').filter({ has: page.getByRole('button', { name: '2 stars', exact: true }) }).last();
  const star = row.getByRole('button', { name: '2 stars', exact: true });
  // The button stands at the bottom edge, so what comes under it starts outside.
  await star.evaluate((e) => e.scrollIntoView({ block: 'end' }));
  await star.focus();
  await page.keyboard.press('Enter');
  await expect(row.getByRole('alert')).toContainText('The stars were not saved');
  await expect(row.getByRole('alert')).toBeInViewport({ ratio: 0.95 });
  await expect(star).toBeFocused();
});
