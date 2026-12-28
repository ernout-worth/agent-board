// A row of "How far each epic is" goes to its epic on Stories, wide and 390 wide (playwright.config.mjs). The demo stands still.
import { expect, test } from '@playwright/test';

// Three epics, long enough that the middle one is far down and can still reach the top of the screen. All invented.
const filled = async (page) => {
  await page.route('**/api/projects/demo', async (route) => {
    const data = await (await route.fetch()).json();
    const items = (from) => Array.from({ length: 30 }, (_, i) => ({ number: from + i, ref: `#${from + i}`, key: null, name: `Invented story ${from + i}`, state: 'OPEN', url: 'https://github.com/example/demo/issues/1' }));
    data.epics = ['First', 'Middle', 'Last'].map((name, n) => ({ number: 901 + n, key: null, name, body: '', state: 'OPEN', url: 'https://github.com/example/demo/issues/1', groups: [{ title: 'Stories', items: items(1000 + n * 100) }] }));
    await route.fulfill({ json: data });
  });
  await page.goto('/#/demo/home');
  return page.getByRole('link', { name: /^Middle/ });
};
const arrived = async (page) => {
  await expect(page).toHaveURL(/#\/demo\/stories$/);
  const heading = page.getByRole('heading', { name: 'Middle' });
  await expect(heading).toBeFocused();
  const top = await heading.evaluate((h) => h.getBoundingClientRect().top);
  expect(top).toBeGreaterThan(-1); // a part of a pixel above the edge is at the edge
  expect(top).toBeLessThan(40);
};

test('a click on an epic that is far down on Stories brings its heading to the top, with the focus on it', async ({ page }) => {
  await (await filled(page)).click();
  await arrived(page);
  // The epic's own link on GitHub stands between its heading and its first story.
  await page.keyboard.press('Tab');
  await expect(page.locator('section.epic').nth(1).getByRole('link', { name: 'Epic on GitHub' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('a.story', { hasText: 'Invented story 1100' })).toBeFocused();
});

test('the same with the keyboard, and Back brings you to Home', async ({ page }) => {
  const row = await filled(page);
  await row.focus();
  await page.keyboard.press('Enter');
  await arrived(page);
  await page.goBack();
  await expect(page).toHaveURL(/#\/demo\/home$/);
  await expect(page.locator('.t.you')).toBeVisible();
});

test('an epic that is gone by now leaves you on Stories without an error', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/demo/home');
  await expect(page.locator('.t.you')).toBeVisible();
  // At the end of Home, so Home is scrolled down when it is clicked.
  await page.evaluate(() => document.querySelector('.tiles').insertAdjacentHTML('beforeend', '<a href="#/demo/stories" data-want-spot="epic-999999">A removed epic</a>'));
  await page.getByRole('link', { name: 'A removed epic' }).click();
  await expect(page.locator('section.epic').first()).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(errors).toEqual([]);
});

test('the keyboard stays on the heading when Stories is drawn again with new data', async ({ page }) => {
  await (await filled(page)).click();
  await arrived(page);
  await page.route('**/api/projects/demo', async (route) => {
    const data = await (await route.fetch()).json();
    data.epics = [{ number: 902, key: null, name: 'Middle', body: '', state: 'OPEN', url: 'https://github.com/example/demo/issues/1', groups: [{ title: 'Stories', items: [{ number: 1100, ref: '#1100', key: null, name: 'A story, renamed', state: 'OPEN', url: 'https://github.com/example/demo/issues/1' }] }] }];
    await route.fulfill({ json: data });
  });
  // What the page does when you come back to it.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#view')).toContainText('A story, renamed');
  await expect(page.getByRole('heading', { name: 'Middle' })).toBeFocused();
});
