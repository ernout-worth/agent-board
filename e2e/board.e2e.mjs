// The filters of the Board with only the keyboard, wide and 390 wide (playwright.config.mjs). The demo stands still.
import { expect, test } from '@playwright/test';

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};
const fits = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
const refs = (where) => where.locator('a.card .ref').allTextContents().then((x) => x.sort());

test('"Needs you" shows the tickets of Home, and the keyboard stays on it', async ({ page }) => {
  await page.goto('/#/demo/home');
  const you = page.locator('.t.you');
  await expect(you).toBeVisible();
  await page.goto('/#/demo/board');
  const needs = page.getByRole('button', { name: /^Needs you/ });
  const all = page.getByRole('button', { name: /^All tickets/ });
  await press(page, needs);
  await expect(needs).toHaveAttribute('aria-pressed', 'true');
  await expect(needs).toBeFocused();
  const shown = await refs(page.locator('#view'));
  expect(shown.length).toBeGreaterThanOrEqual(3);
  await expect(needs.locator('.count')).toHaveText(String(shown.length));
  await fits(page);
  await press(page, all);
  await expect(all).toBeFocused();
  expect((await refs(page.locator('#view'))).length).toBeGreaterThan(shown.length);
});

test('a column by its heading and by a total in an epic, and all columns back', async ({ page }) => {
  await page.goto('/#/demo/board');
  const ready = page.locator('#column-ready');
  await press(page, ready);
  await expect(ready).toHaveAttribute('aria-pressed', 'true');
  await expect(ready).toBeFocused();
  await expect(page.locator('.filter-line')).toContainText('Only the column Ready');
  await expect(page.locator('section.cell:not([aria-label="Ready"])')).toHaveCount(0);
  await expect(page.locator('.hides')).toContainText('wait for you');
  await fits(page);
  // Reading the board again keeps the keyboard where it is.
  await press(page, page.getByRole('button', { name: 'Refresh' }));
  await ready.focus();
  await page.keyboard.press('Enter'); // a second click
  await expect(page.locator('.filter-line')).toHaveCount(0);
  await expect(ready).toBeFocused();

  const total = page.locator('.total[data-board-total="ready"]').first();
  const id = await total.getAttribute('id');
  await press(page, total);
  await expect(page.locator(`#${id}`)).toBeFocused();
  await expect(page.locator('.filter-line')).toContainText('Only the column Ready');
  await expect(page.locator('.lane')).toHaveCount(1);
  await press(page, page.getByRole('button', { name: 'Show all columns' }));
  await expect(page.locator('.filter-line')).toHaveCount(0);
  await expect(ready).toBeFocused();
});

test('the filters are off again after another screen, and a link can ask for a column', async ({ page }) => {
  await page.goto('/#/demo/board');
  await press(page, page.locator('#column-ready'));
  const tabs = page.getByRole('navigation', { name: 'Views' });
  await tabs.getByRole('link', { name: 'Home' }).click();
  await expect(page.locator('.t.you')).toBeVisible();
  // No screen has such a link yet (AB-189 adds it), so the test puts one on Home.
  await page.evaluate(() => document.querySelector('.t.you').insertAdjacentHTML('afterbegin', '<a href="#/demo/board" data-want-spot="column-review">To your review</a>'));
  await press(page, page.getByRole('link', { name: 'To your review' }));
  await expect(page.locator('.filter-line')).toContainText('Only the column Your review');
  await expect(page.locator('#column-review')).toBeFocused();
  await tabs.getByRole('link', { name: 'Home' }).click();
  await tabs.getByRole('link', { name: 'Board' }).click();
  await expect(page.locator('#column-review')).toHaveAttribute('aria-pressed', 'false');
});

test('the keyboard stays on a filter when the board redraws with new data', async ({ page }) => {
  await page.goto('/#/demo/board');
  const needs = page.getByRole('button', { name: /^Needs you/ });
  await press(page, needs);
  await expect(needs).toBeFocused();
  await page.route('**/api/projects/demo', async (route) => {
    const data = await (await route.fetch()).json();
    // Another test merges in this demo, so it takes whichever ticket still waits for review.
    data.cards.find((c) => c.column === 'review').name = 'A ticket, renamed';
    await route.fulfill({ json: data });
  });
  // What the page does when you come back to it.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#view')).toContainText('A ticket, renamed');
  await expect(needs).toBeFocused();
});

test('epics folded under a filter stay folded at a redraw, and the cross after a total brings every epic back', async ({ page }) => {
  await page.goto('/#/demo/board');
  await expect(page.locator('.lane').first()).toBeVisible();
  const lanes = await page.locator('.lane').count();
  const needs = page.getByRole('button', { name: /^Needs you/ });
  await press(page, needs);
  await press(page, page.getByRole('button', { name: 'Collapse all' }));
  await expect(page.locator('.lane > details[open]')).toHaveCount(0);
  await page.route('**/api/projects/demo', async (route) => {
    const data = await (await route.fetch()).json();
    data.cards.find((c) => c.column === 'review').name = 'A ticket, renamed';
    await route.fulfill({ json: data });
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#view')).toContainText('A ticket, renamed');
  await expect(page.locator('.lane > details[open]')).toHaveCount(0);
  await press(page, needs);

  await press(page, page.locator('.total[data-board-total="ready"]').first());
  await expect(page.locator('.lane')).toHaveCount(1);
  await press(page, page.getByRole('button', { name: 'Show all columns' }));
  await expect(page.locator('.lane')).toHaveCount(lanes);
});
