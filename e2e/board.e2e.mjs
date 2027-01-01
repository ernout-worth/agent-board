// The filters of the Board with only the keyboard, wide and 390 wide (playwright.config.mjs). The demo stands still.
import { expect, test } from './test.mjs';

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};
const fits = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
// A ticket is a small card in "Your review" and a line elsewhere, as the board opens.
const refs = (where) => where.locator('a.card.slim .key, .lines .key').allTextContents().then((x) => x.sort());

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

test('Board opens compact; with the keyboard: a ticket from its line, an epic folded, and the view you chose after a refresh', async ({ page }) => {
  await page.goto('/#/demo/board');
  const compact = page.getByRole('button', { name: 'Compact' });
  const cards = page.getByRole('button', { name: 'Cards' });
  await expect(compact).toHaveAttribute('aria-pressed', 'true');
  await fits(page);
  // A folded epic still names what waits for you.
  const lane = page.locator('.lane').filter({ has: page.locator('.lines, .card.slim') }).filter({ has: page.locator('.card.slim') }).first();
  await press(page, lane.locator(':scope > details > summary'));
  await expect(lane.locator('.keep')).toContainText('Waits for you');
  await press(page, lane.locator(':scope > details > summary'));
  await expect(lane.locator('.keep')).toBeHidden();
  await press(page, page.locator('.lines a').filter({ hasText: 'DEMO-7 ' }));
  await expect(page).toHaveURL(/#\/demo\/board\/7$/);
  await expect(page.locator('dialog[open]')).toContainText('Audit log');
  await page.keyboard.press('Escape');
  await press(page, cards);
  await expect(cards).toBeFocused();
  await expect(page.locator('.lines')).toHaveCount(0);
  await page.reload();
  await expect(cards).toHaveAttribute('aria-pressed', 'true');
});

test('names that are long push no column wider', async ({ page }) => {
  await page.goto('/#/greenhouse/board');
  await expect(page.locator('.lines a').first()).toBeVisible();
  await fits(page);
  expect(await page.evaluate(() => [...document.querySelectorAll('.cell')].filter((c) => c.scrollWidth > c.clientWidth).length)).toBe(0);
});

test('a module chosen on ADR with the keyboard is chosen on Board and on Stories, and one button shows everything again', async ({ page }) => {
  await page.goto('/#/demo/adr');
  const part = page.getByLabel('Part', { exact: true });
  await expect(part).toBeVisible();
  await part.selectOption('m:Checkout');
  await page.goto('/#/demo/board');
  await expect(part).toHaveValue('m:Checkout');
  await expect(page.locator('.filter-line')).toContainText('Part: Checkout');
  await fits(page);
  const needs = page.getByRole('button', { name: /^Needs you/ });
  await press(page, needs);
  await expect(page.locator('.filter-line')).toContainText('only what needs you');
  await page.goto('/#/demo/stories');
  await expect(part).toHaveValue('m:Checkout');
  await fits(page);
  await page.goto('/#/demo/board');
  await press(page, page.getByRole('button', { name: 'Show everything', exact: true }).last());
  await expect(page.locator('.filter-line')).toHaveCount(0);
  await expect(part).toBeFocused();
  await expect(part).toHaveValue('');
});

test('long names of parts end in three dots on a line, and how many more there are stays in sight', async ({ page }) => {
  await page.goto('/#/demo/board');
  const head = page.locator('.lines .head', { has: page.locator('.part-tags .muted') }).first();
  await expect(head).toBeVisible();
  const measured = await head.evaluate((el) => {
    const tags = [...el.querySelectorAll('.tag.part')];
    for (const t of tags) t.textContent = 'Login and accounts of the customers';
    const box = el.getBoundingClientRect();
    const more = el.querySelector('.part-tags .muted').getBoundingClientRect();
    return {
      moreInSight: more.width > 0 && more.right <= box.right + 0.5,
      inside: tags.every((t) => t.getBoundingClientRect().right <= box.right + 0.5),
      cutWithDots: tags.every((t) => t.scrollWidth <= t.clientWidth || getComputedStyle(t).textOverflow === 'ellipsis'),
    };
  });
  expect(measured).toEqual({ moreInSight: true, inside: true, cutWithDots: true });
});

test('a finished epic is off the board until "all epics" is chosen with the keyboard, which is kept for that project only, also on Stories', async ({ page }) => {
  await page.goto('/#/demo/board');
  const lane = page.locator('.lane').filter({ has: page.getByRole('heading', { name: 'Invoices' }) });
  const list = page.locator('.tools').getByRole('combobox', { name: 'Show' });
  const chosen = list.locator('option:checked');
  await expect(chosen).toHaveText('active epics');
  await expect(lane).toHaveCount(0);
  await list.focus();
  // One letter: it goes to the next choice that starts with it, here from "active epics" to "all epics".
  await page.keyboard.press('a');
  await expect(chosen).toHaveText(/^all epics \(\d+ finished\)$/);
  await expect(list).toBeFocused();
  await expect(lane).toHaveCount(1);
  await expect(lane.locator(':scope > details')).not.toHaveAttribute('open');
  await fits(page);
  await page.reload();
  await expect(chosen).toHaveText(/^all epics \(\d+ finished\)$/);
  await expect(lane).toHaveCount(1);
  // The same choice on Stories, where it can be taken away again.
  await page.goto('/#/demo/stories');
  const heading = page.getByRole('heading', { name: 'Invoices' });
  await expect(chosen).toHaveText(/^all epics \(\d+ finished\)$/);
  await expect(list.locator('option')).toHaveCount(2);
  await expect(heading).toBeVisible();
  await fits(page);
  await list.focus();
  await page.keyboard.press('a');
  await expect(chosen).toHaveText('active epics');
  await expect(list).toBeFocused();
  await expect(heading).toHaveCount(0);
  // The other project gets a finished epic of its own here: its list still starts at "active epics".
  await page.keyboard.press('a');
  await expect(heading).toBeVisible();
  await page.route(/\/api\/projects\/greenhouse(\?|$)/, async (route) => {
    const response = await route.fetch();
    const d = await response.json();
    for (const c of d.cards.filter((c) => c.epic === 20)) Object.assign(c, { column: 'done', movedAt: '2020-01-01T00:00:00Z', pr: null });
    await route.fulfill({ response, json: d });
  });
  await page.goto('/#/greenhouse/board');
  await expect(chosen).toHaveText('active epics');
  await expect(page.locator('.lane').filter({ has: page.getByRole('heading', { name: 'Stocktaking' }) })).toHaveCount(0);
});
