// Specs: the drawing, and with a part where you land and what has the keyboard on the way in and out. On the demo project.
import { readFileSync } from 'node:fs';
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

// The demo's project with the large invented map in place of its own.
const withLargeMap = async (page, change = (text) => text) => {
  const map = readFileSync(new URL('../test/large-map.md', import.meta.url), 'utf8');
  await page.route('**/api/projects/demo', async (route) => {
    // Asked again each time, so a test can change the map while the page is open.
    const text = change(map);
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({ response, json: { ...data, map: { ...data.map, text } } });
  });
};
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('in the drawing of a large map no text falls out of a block or the name of a frame', async ({ page }) => {
  // One first sentence that is far too long for a block.
  let extra = '';
  await withLargeMap(page, (text) => text.replace('Where a librarian helps a reader.', `Where a librarian helps a reader ${'and helps once more '.repeat(8)}all day.`).replace('## Reader\n', `${extra}## Reader\n`));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/demo/specs');
  await expect(page.locator('.d-box')).toHaveCount(22);
  await expect(page.locator('.d-name')).toHaveCount(3);
  const spilled = () => page.evaluate(() => {
    const over = [...document.querySelectorAll('.d-box')].filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => e.id);
    // A frame's name ends above what the frame holds.
    const low = [...document.querySelectorAll('.d-holder')].filter((li) => {
      const name = li.querySelector(':scope > .d-name').getBoundingClientRect();
      return [...li.querySelectorAll('.d-box')].some((box) => box.getBoundingClientRect().top < name.bottom);
    }).map((li) => li.querySelector('.d-name').id);
    return [...over, ...low];
  });
  expect(await spilled()).toEqual([]);
  // And from the places of last time: a new part with a long name, in a frame that has no empty place.
  extra = '## Returns and reservations correspondence\nWrites the letters about what is late or waiting.\n- place: middle, module, in Lending\n- to Loans: what is late\n\n';
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.d-box')).toHaveCount(23);
  expect(await spilled()).toEqual([]);
  expect(await sideways(page)).toBe(0);
});

test('on a phone every part is in the list with what it talks to, and the page does not scroll sideways', async ({ page }) => {
  await withLargeMap(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/demo/specs');
  await expect(page.locator('.d-parts a')).toHaveCount(25);
  for (const part of await page.locator('.d-parts a').all()) await expect(part).toBeVisible();
  await expect(page.locator('#part-loans .d-talks')).toContainText('Talks to: ');
  expect((await page.locator('#part-loans .d-talks').boundingBox()).width).toBeGreaterThan(100);
  await expect(page.locator('.d-svg')).toBeHidden();
  await page.locator('.d-words summary').click();
  expect(await sideways(page)).toBe(0);
});

test('a block opens its part, and back the keyboard is on that block', async ({ page }) => {
  await page.goto('/#/demo/specs');
  await page.locator('#part-orders-and-stock').click();
  await expect(page.locator('#detail-title')).toBeFocused();
  await page.locator('.m-back').click();
  await expect(page.locator('#part-orders-and-stock')).toBeFocused();
});

test('the button under the drawing opens what goes in and out, with the keyboard on the switch', async ({ page }) => {
  // Narrow, there is no drawing and no button under it.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#/demo/specs');
  await page.locator('.d-panel').getByRole('button', { name: 'What goes in and out?' }).click();
  await expect(control(page, 'io')).toBeFocused();
});

// Where each of these blocks stands among them: which row, and which column, whatever the room between them is.
const spots = (page, ids) => page.evaluate((all) => {
  const boxes = all.map((id) => document.getElementById(id).getBoundingClientRect());
  const ranks = (side) => {
    const at = [...new Set(boxes.map((box) => Math.round(box[side])))].sort((a, b) => a - b);
    return boxes.map((box) => at.indexOf(Math.round(box[side])));
  };
  const [x, y] = [ranks('x'), ranks('y')];
  return all.map((id, i) => `${id} ${x[i]},${y[i]}`);
}, ids);

test('when the map changes while the page is open the blocks stay where they stood, also after a reload', async ({ page }) => {
  let extra = '';
  await withLargeMap(page, (text) => text.replace('## Reader\n', `${extra}## Reader\n`));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/demo/specs');
  await expect(page.locator('.d-box')).toHaveCount(22);
  const ids = await page.locator('.d-box').evaluateAll((all) => all.map((box) => box.id));
  const before = await spots(page, ids);

  extra = '## Study room\nA room to read in.\n- place: middle\n- to Website: a free hour\n\n';
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.d-box')).toHaveCount(23);
  expect(await spots(page, ids)).toEqual(before);
  await page.reload();
  await expect(page.locator('.d-box')).toHaveCount(23);
  expect(await spots(page, ids)).toEqual(before);
  // Without what was kept, the same map is drawn another way.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.d-box')).toHaveCount(23);
  expect(await spots(page, ids)).not.toEqual(before);
});
