// Specs: the drawing, and with a part where you land and what has the keyboard on the way in and out. On the demo project.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The switch is buttons when there is room and a list when there is none.
const control = (page, view) => page.viewportSize().width > 760 ? page.locator(`#view-${view}`) : page.locator('#specs-view');
const choose = async (page, view, name) => (page.viewportSize().width > 760 ? page.getByRole('button', { name }).click() : page.locator('#specs-view').selectOption(view));

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const panel = (page) => page.locator('.s-panel');
const narrow = (page) => page.viewportSize().width <= 760;
const middle = (page) => page.locator('#chosen-title');

const WAYS = {
  'the way back': (page) => page.getByRole('button', { name: '← The whole product' }).click(),
  'the small drawing': (page) => page.getByRole('button', { name: 'Show in the whole drawing' }).click(),
  Escape: (page) => page.keyboard.press('Escape'),
};

// Where every block stands among the others, in the drawing or the list, on the page it is on.
const layout = (page) => page.locator('.d-parts [data-choose-part]').evaluateAll((all) => {
  const from = all[0].closest('.d-parts').getBoundingClientRect();
  return all.map((e) => { const box = e.getBoundingClientRect(); return `${e.id} ${Math.round(box.x - from.x)},${Math.round(box.y - from.y)}`; });
});

test('from the whole product to a part, on to a neighbour, and back each way: every block where it was, the part marked', async ({ page }) => {
  await page.goto('/#/demo/specs');
  await expect(page.locator('#part-checkout')).toBeVisible();
  const stood = await layout(page);
  for (const [way, back] of Object.entries(WAYS)) {
    await page.locator('#part-checkout').click();
    await expect(middle(page)).toHaveText('Checkout');
    await expect(page.locator('.d-parts')).toHaveCount(0);
    await expect(page.locator('.io-in')).toContainText('Cart');
    await page.locator('.io-in').getByRole('button', { name: 'Cart', exact: true }).click();
    await expect(middle(page)).toHaveText('Cart');
    await expect(page).toHaveURL(/view=io&part=cart$/);
    await back(page);
    await expect(page, way).toHaveURL(/view=made&mark=cart$/);
    await expect(page.locator('#part-cart'), way).toHaveClass(/d-chosen/);
    await expect(page.locator('#part-cart .visually-hidden').first(), way).toContainText('marked');
    await expect(panel(page).getByRole('button', { name: 'Put Cart in the middle again' }), way).toBeVisible();
    expect(await layout(page), way).toEqual(stood);
    // A second Escape clears the mark.
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/view=made$/);
    await expect(panel(page).getByRole('button', { name: 'Show everything again' })).toHaveCount(0);
    await expect(page.locator('.d-chosen')).toHaveCount(0);
  }
});

test('with only the keyboard: to a part, on to a neighbour and back, on the name and then on the block; Back and a reload show the same', async ({ page }) => {
  await page.goto('/#/demo/specs');
  await page.locator('#part-checkout').press('Enter');
  await expect(middle(page)).toBeFocused();
  await expect(page.locator('#middle-says')).toHaveText('Checkout is in the middle');
  await page.locator('.io-in').getByRole('button', { name: 'Cart', exact: true }).press('Enter');
  await expect(middle(page)).toHaveText('Cart');
  await expect(middle(page)).toBeFocused();
  await expect(page.locator('#middle-says')).toHaveText('Cart is in the middle');
  await page.keyboard.press('Escape');
  await expect(page.locator('#part-cart')).toBeFocused();
  await expect(page).toHaveURL(/mark=cart$/);
  await page.getByRole('button', { name: 'Put Cart in the middle again' }).press('Enter');
  await expect(middle(page)).toBeFocused();
  await page.goBack();
  await expect(page.locator('#part-cart')).toHaveClass(/d-chosen/);
  await page.reload();
  await expect(page.locator('#part-cart')).toHaveClass(/d-chosen/);
  await page.goBack();
  await expect(middle(page)).toHaveText('Cart');
  await page.reload();
  await expect(middle(page)).toHaveText('Cart');
  await expect(page).toHaveURL(/view=io&part=cart$/);
  await page.getByRole('button', { name: 'Show in the whole drawing' }).press('Enter');
  await expect(page.locator('#part-cart')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.d-chosen')).toHaveCount(0);
  await expect(page.locator('#part-cart')).toBeFocused();
});

test('a step in words goes to the part that does it, at that step, also from the page of a part', async ({ page }) => {
  await page.goto('/#/demo/specs?view=io&part=checkout');
  const step = page.locator('.io button.io-at').first();
  const words = (await step.textContent()).split(': ').slice(1).join(': ');
  await step.click();
  for (const key of ['view=when', 'part=', 'flow=', 'step=']) await expect(page).toHaveURL(new RegExp(`[?&]${key}`));
  await expect(page.locator('#chosen-step')).toBeFocused();
  await expect(page.locator('#chosen-step')).toContainText(words);
  await page.goto('/#/demo/specs/checkout');
  const link = page.locator('.m-does a').first();
  const title = await link.textContent();
  await link.click();
  await expect(page.locator('#chosen-step')).toBeFocused();
  await expect(page.locator('#chosen-step')).toContainText(title);
});

test('with only the keyboard: from a part to the step after, to the whole flow and back', async ({ page }) => {
  await page.goto('/#/demo/specs?view=when&part=shop');
  await page.locator('.pw-after').getByRole('button', { name: 'Warehouse' }).first().press('Enter');
  await expect(middle(page)).toHaveText('Warehouse');
  await expect(page.locator('#chosen-step')).toBeFocused();
  await expect(page.locator('#chosen-step')).toContainText('Pack.');
  await page.getByRole('button', { name: 'When someone orders' }).press('Enter');
  await expect(page).toHaveURL(/view=when&flow=when-someone-orders&mark=warehouse$/);
  await expect(page.locator('#flow-title')).toBeFocused();
  await expect(page.locator('.d-cap')).toContainText('Warehouse does step 2');
  if (!narrow(page)) await expect(page.locator('#part-warehouse')).toHaveClass(/d-chosen/);
  await page.goBack();
  await expect(middle(page)).toHaveText('Warehouse');
  await page.goForward();
  // A step in the list puts its part in the middle, with the keyboard on that step.
  await page.locator('.wl-panel').getByRole('button', { name: 'Order.' }).press('Enter');
  await expect(middle(page)).toHaveText('Shop');
  await expect(page.locator('#chosen-step')).toBeFocused();
  await expect(page.locator('#chosen-step')).toContainText('Order.');
});

// Ten steps at one part, each with a name that takes room.
const tenSteps = (page) => page.route('**/api/projects/demo', async (route) => {
  const response = await route.fetch();
  const data = await response.json();
  const ids = Array.from({ length: 10 }, (_, i) => i + 11);
  const flow = `# When everything happens\n${ids.map((id) => `${id}. **Weigh the parcel number ${id}.** Text.`).join('\n')}\n\n`;
  const text = data.map.text.replace('# Parts', `${flow}# Parts`).replace('## Checkout\nTakes the order and the payment.\n', `## Checkout\nTakes the order and the payment.\n- steps: ${ids.join(', ')}\n`);
  await route.fulfill({ response, json: { ...data, map: { ...data.map, text } } });
});

test('ten steps at one part: every name is there, no text falls out of a block and the page does not scroll sideways', async ({ page }) => {
  await tenSteps(page);
  for (const [width, height] of [[1280, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/#/demo/specs?view=when&part=checkout');
    await expect(page.locator('.pw-own li')).toHaveCount(10);
    for (const n of [11, 20]) await expect(page.locator('.pw')).toContainText(`Weigh the parcel number ${n}.`);
    expect(await sideways(page)).toBe(0);
    await page.goto('/#/demo/specs?view=when&flow=when-everything-happens');
    await expect(page.locator('.wl-panel .v-steps > li')).toHaveCount(10);
    if (width > 960) {
      await expect(page.locator('#part-checkout')).toContainText('10 steps, named in the list');
      const spilled = await page.locator('.d-box').evaluateAll((all) => all.filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => e.id));
      expect(spilled).toEqual([]);
    } else {
      await expect(page.locator('.d-scroll')).toBeHidden();
    }
    expect(await sideways(page)).toBe(0);
  }
});

test('Escape in the field of an answer does nothing, and with a panel open it is the panel’s own', async ({ page }) => {
  await page.goto('/#/demo/specs?view=io&part=checkout');
  await page.locator('textarea[id^="specs-own-"]').first().focus();
  await page.keyboard.press('Escape');
  await expect(middle(page)).toBeVisible();
  // While a panel of the board is open, Escape is for that panel: it closes, and the part stays.
  // Only once the overview is read, the number at "Overview": the redraw that follows it closes a panel the address does not name.
  await expect(page.locator('#projects .bar-count')).toBeVisible();
  await page.evaluate(() => { document.activeElement.blur(); document.getElementById('panel').showModal(); });
  await page.keyboard.press('Escape');
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page).toHaveURL(/part=checkout/);
  await expect(middle(page)).toBeVisible();
});

test('Escape with the keyboard on a tab leaves it there', async ({ page }) => {
  await page.goto('/#/demo/specs?view=made&mark=checkout');
  await expect(panel(page)).toBeVisible();
  const tab = page.locator('#tabs a').first();
  await tab.focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#chosen-title')).toHaveCount(0);
  await expect(tab).toBeFocused();
});

test('a part the map does not have is nothing for Escape to clear', async ({ page }) => {
  await page.goto('/#/demo/specs?view=made&part=nope&mark=none');
  await expect(page.locator('#part-checkout')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/part=nope/);
});

test('the arrows of a marked part are coloured and thicker, also to the outside, and the others stand far back', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) return; // No lines are drawn on a phone.
  const look = (selector) => page.locator(selector).first().evaluate((e) => { const s = getComputedStyle(e); return [s.stroke, parseFloat(s.strokeWidth), Number(s.opacity)]; });
  const [plain, width] = await look('.d-road');
  await page.locator('#part-checkout').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.d-road[data-ends="checkout payment-provider"]')).toHaveClass(/d-strong/);
  const [own, ownWidth, ownOpacity] = await look('.d-road.d-strong');
  expect(own).not.toBe(plain);
  expect(ownWidth).toBeGreaterThanOrEqual(2 * width);
  expect(ownOpacity).toBe(1);
  // That the others stand far back is in the test of the groups below: in the demo every line inside is in one group.
});

test('marking a part moves no block and saves no new places, also from the address', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) return; // The list on a phone has no places.
  const places = () => page.evaluate(() => [localStorage.getItem('specs-places:demo'), ...[...document.querySelectorAll('.d-draw [data-choose-part]')].map((e) => `${e.id} ${e.getAttribute('style')}`)]);
  await expect(page.locator('#part-checkout')).toBeVisible();
  const before = await places();
  expect(before[0]).toBeTruthy();
  // Where the drawing stands on the page: a choice adds nothing above it.
  const top = () => page.locator('.d-draw').evaluate((e) => e.getBoundingClientRect().top + scrollY);
  const stood = await top();
  // Places that are kept stand as they were written: any new save would show.
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    window.saved = [];
    Storage.prototype.setItem = function (key, value) { window.saved.push(key); return set.call(this, key, value); };
  });
  await page.locator('#part-checkout').click();
  await expect(middle(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeVisible();
  expect(await places()).toEqual(before);
  expect(await top()).toBe(stood);
  await page.locator('#view-io').click();
  await page.locator('#view-made').click();
  expect(await places()).toEqual(before);
  expect(await page.evaluate(() => window.saved.filter((key) => key.startsWith('specs-places:')))).toEqual([]);
  await page.reload();
  await expect(page.locator('#part-checkout')).toHaveClass(/d-chosen/);
  expect(await places()).toEqual(before);
});

test('a line in words can be shown in the drawing, with its flow and step in the panel', async ({ page }) => {
  await page.goto('/#/demo/specs');
  await page.locator('.d-words summary').click();
  const show = page.getByRole('button', { name: 'Show the line from Cart to Checkout in the drawing' });
  await show.click();
  await expect(panel(page)).toContainText('what was picked');
  await expect(panel(page)).toContainText('Step 1 of 2: Order.');
  await expect(show).toBeFocused();
  await expect(page).toHaveURL(/line=cart\.checkout$/);
  // New data draws the page again: the keyboard stays on the button that shows the line, and in the panel.
  let name;
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), name } });
  });
  for (const [control, next] of [[show, 'Renamed shop'], [page.locator('#chosen-clear'), 'Another shop']]) {
    name = next;
    await control.focus();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('.screen-head')).toContainText(next);
    await expect(control).toBeFocused();
  }
});

test('the page of a part and back to the drawing', async ({ page }) => {
  await page.goto('/#/demo/specs?view=io&part=checkout');
  await page.getByRole('link', { name: 'Open the page of Checkout' }).click();
  await expect(page.locator('#detail-title')).toBeFocused();
  await page.getByRole('link', { name: 'Show it in the drawing' }).click();
  await expect(page.locator('#chosen-title')).toBeFocused();
  await expect(page.locator('#chosen-title')).toBeInViewport();
  await expect(page.locator('#part-checkout')).toHaveClass(/d-chosen/);
  // A part that is no module has a page too.
  await page.goto('/#/demo/specs/orders-and-stock');
  await expect(page.locator('.m-part-page h1')).toHaveText('Orders and stock');
});

test('at 390 wide the same facts are there, from top to bottom, and the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/demo/specs?view=made&part=checkout');
  await expect(page.getByRole('img', { name: 'The drawing of Demo, small. Checkout in the whole drawing.' })).toBeVisible();
  for (const text of ['Takes a cart to a paid order', 'Never: Store a card number', 'Payment provider']) await expect(page.locator('.pm')).toContainText(text);
  const top = (selector) => page.locator(selector).boundingBox().then((b) => b.y);
  expect(await top('.io-in')).toBeLessThan(await top('.io-mid'));
  expect(await top('.io-mid')).toBeLessThan(await top('.io-out'));
  expect(await sideways(page)).toBe(0);
  await page.getByRole('button', { name: '← The whole product' }).click();
  await expect(page.locator('.d-parts')).toBeVisible();
  await expect(page.locator('#part-checkout')).toHaveClass(/d-chosen/);
  await expect(page.locator('#part-checkout')).toBeFocused();
  // The short panel stands above the list.
  expect(await top('.s-panel')).toBeLessThan(await top('.d-scroll'));
  await page.locator('.d-words summary').click();
  expect(await sideways(page)).toBe(0);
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

test('a redraw with new data leaves the keyboard on a name and on a step of a part in the middle', async ({ page }) => {
  await page.goto('/#/demo/specs?view=io&part=checkout');
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), name } });
  });
  let name;
  for (const [control, next] of [[page.locator('.io-in').getByRole('button', { name: 'Cart', exact: true }), 'Renamed shop'], [page.locator('.io button.io-at').first(), 'Another shop']]) {
    name = next;
    await control.focus();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('.screen-head')).toContainText(next);
    await expect(control).toBeFocused();
  }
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
  await page.getByRole('button', { name: /^Show (it|them) in the drawing$/ }).click();
  await expect(page.locator('.wl-panel .m-plain').last()).toContainText(word);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('Back and Forward leave the keyboard on the block you came from, or on the name of the part in the middle', async ({ page }) => {
  await page.goto('/#/demo/specs');
  const block = page.locator('#part-checkout');
  await block.press('Enter');
  await expect(middle(page)).toBeFocused();
  await page.goBack();
  await expect(block).toBeFocused();
  await page.goForward();
  await expect(middle(page)).toBeFocused();
  // From the whole product with your part marked, where the panel has a name of its own.
  await page.keyboard.press('Escape');
  await expect(block).toBeFocused();
  await page.goBack();
  await expect(middle(page)).toBeFocused();
  await page.goForward();
  await expect(block).toBeFocused();
  // Who reads with the mouse is not moved.
  await page.evaluate(() => document.activeElement.blur());
  await page.goBack();
  await expect(middle(page)).toBeVisible();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('a long word in what goes in and out of the whole product does not push the page sideways', async ({ page }) => {
  // An invented address of 60 characters, on a line to outside and on one between two outside.
  const word = 'https://example.com/'.padEnd(60, 'a');
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const text = data.map.text.replace(/^## (Cart|Customer)$[\s\S]*?(?=^- )/gm, (head) => `${head}- to Warehouse: ${word}\n`);
    await route.fulfill({ response, json: { ...data, map: { ...data.map, text } } });
  });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#/demo/specs?view=io');
    await expect(page.locator('.io-block').filter({ hasText: word })).toHaveCount(1);
    await expect(page.locator('.io ~ .m-plain')).toContainText(word);
    expect(await sideways(page)).toBe(0);
  }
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
  await expect(page.locator('.d-parts button')).toHaveCount(25);
  for (const part of await page.locator('.d-parts button').all()) await expect(part).toBeVisible();
  await expect(page.locator('#part-loans .d-talks')).toContainText('Talks to: ');
  expect((await page.locator('#part-loans .d-talks').boundingBox()).width).toBeGreaterThan(100);
  await expect(page.locator('.d-svg')).toBeHidden();
  await page.locator('.d-words summary').click();
  expect(await sideways(page)).toBe(0);
});

test('from the page of a part, Back leaves the keyboard on the name of the part in the middle, or on its block', async ({ page }) => {
  await page.goto('/#/demo/specs?view=io&part=checkout');
  await page.getByRole('link', { name: 'Open the page of Checkout' }).click();
  await expect(page.locator('#detail-title')).toBeFocused();
  await page.locator('.m-back').click();
  await expect(middle(page)).toBeFocused();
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

test('at 1280 no text falls out of a block with a group of twelve in the middle, and every line runs straight to it', async ({ page }) => {
  await withLargeMap(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/demo/specs');
  await expect(page.locator('.d-name')).toHaveCount(3);
  const group = await page.locator('.d-name').evaluateAll((all) => {
    const inside = (e) => e.parentElement.querySelectorAll(':scope > ul .d-box').length;
    return all.sort((a, b) => inside(b) - inside(a))[0].id.slice('part-'.length);
  });
  await page.locator(`#part-${group}`).click();
  await expect(page.locator('.io-mid')).toBeVisible();
  // Every line of text is measured, not only its box: a long word sticks out of a box that stays inside. The text a
  // screen reader alone gets is clipped away, so it says nothing about what you see.
  const spilled = await page.locator('.io-block, .io-mid').evaluateAll((all) => all.flatMap((e) => {
    const own = e.getBoundingClientRect(), walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), out = [];
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (node.parentElement.closest('.visually-hidden')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some((r) => r.left < own.left - 1 || r.right > own.right + 1)) out.push(node.textContent);
    }
    return out;
  }));
  expect(spilled).toEqual([]);
  // Every line starts at its block and ends at the middle, which is as high as the longest side.
  const mid = await page.locator('.io-mid').boundingBox();
  for (const block of await page.locator('.io-block').all()) {
    const box = await block.boundingBox();
    expect(box.y + 18).toBeLessThan(mid.y + mid.height);
  }
  expect(await sideways(page)).toBe(0);
});

// What the drawing shows: the classes of every part and line, and what the line above it says.
const looks = (page) => page.evaluate(() => [
  ...[...document.querySelectorAll('.d-draw [data-choose-part], .d-road, .d-tip, .d-counts li')].map((e) => e.getAttribute('class')),
  document.querySelector('.d-point').textContent,
]);
const ownLine = (page) => page.locator('.d-road[data-ends="checkout payment-provider"]');

test('point at a block or reach it with Tab: its lines show, also to outside, and away it is as it was', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) return; // No lines are drawn on a phone.
  for (const [start, address] of [['/#/demo/specs', /\/specs$/], ['/#/demo/specs?view=made&mark=cart', /mark=cart$/]]) {
    await page.goto(start);
    await expect(page.locator('#part-checkout')).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(ownLine(page)).toBeHidden();
    const rest = await looks(page);
    const stood = await layout(page);
    const says = await page.locator('.d-cap').textContent();
    await page.locator('#part-checkout').hover();
    await expect(ownLine(page)).toBeVisible();
    await expect(ownLine(page)).toHaveClass(/d-strong/);
    await expect(page.locator('#part-checkout')).toHaveClass(/d-chosen/);
    await expect(page.locator('.d-point')).toHaveText(/^Checkout talks to \d+ parts · click to put it in the middle$/);
    await expect(page.locator('.d-cap')).toHaveText(says);
    expect(await layout(page)).toEqual(stood);
    await expect(page).toHaveURL(address);
    await page.mouse.move(0, 0);
    await expect(ownLine(page)).toBeHidden();
    expect(await looks(page)).toEqual(rest);
    // The same with the keyboard.
    await page.locator('#part-cart').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#part-cart')).toBeFocused();
    await expect(page.locator('.d-point')).toHaveText(/^Cart talks to /);
    await page.locator('#part-checkout').focus();
    await expect(ownLine(page)).toBeVisible();
    await expect(page).toHaveURL(address);
    expect(await layout(page)).toEqual(stood);
    await page.locator('#part-checkout').blur();
    expect(await looks(page)).toEqual(rest);
  }
});

test('new data while you point leaves the keyboard on the block and its lines in colour', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) return;
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), name: 'Renamed shop' } });
  });
  await page.locator('#part-cart').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.locator('#part-checkout').focus();
  await expect(ownLine(page)).toHaveClass(/d-strong/);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.screen-head')).toContainText('Renamed shop');
  await expect(page.locator('#part-checkout')).toBeFocused();
  await expect(ownLine(page)).toHaveClass(/d-strong/);
  await expect(ownLine(page)).toBeVisible();
  await expect(page.locator('.d-point')).toHaveText(/^Checkout talks to /);
});

test('new data while you point leaves the lines in colour under a mouse that rests', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) return;
  await page.locator('#part-checkout').hover();
  await expect(ownLine(page)).toHaveClass(/d-strong/);
  // Only now: on a busy computer the page has not read its data yet when goto returns, and that first read must not be renamed already.
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), name: 'Renamed shop' } });
  });
  const before = await page.locator('#part-checkout').elementHandle();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => before.evaluate((el) => el.isConnected)).toBe(false);
  // Looked at once, not waited for: the colours are there as soon as the new page is, and they stay.
  for (const wait of [0, 100, 600]) {
    await page.waitForTimeout(wait);
    expect(await ownLine(page).getAttribute('class'), `after ${wait} ms`).toMatch(/d-strong/);
  }
  await page.mouse.move(0, 0);
  await expect(ownLine(page)).toBeHidden();
});

test('a group has one arrow to each neighbour with its number, and pointing at its name shows each line', async ({ page }) => {
  await withLargeMap(page);
  await page.goto('/#/demo/specs');
  if (narrow(page)) return;
  await expect(page.locator('.d-inside').first()).toHaveText(/^, \d+ lines inside$/);
  const count = page.locator('.d-counts li').first();
  await expect(count.locator('[aria-hidden]')).toHaveText(/^\d+$/);
  await expect(count.locator('.visually-hidden')).toHaveText(/^\d+ lines between /);
  const shown = () => page.locator('.d-road:visible').count();
  const rest = await shown();
  await page.locator('#part-lending').hover();
  await expect.poll(shown).toBeGreaterThan(rest);
  await expect(page.locator('.d-road.d-calm').first()).toHaveCSS('opacity', '0.4');
  await page.mouse.move(0, 0);
  await expect.poll(shown).toBe(rest);
});

test('after Escape a block shows again once you come back to it, and the keyboard goes before a resting mouse', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) return;
  await page.locator('#part-checkout').hover();
  await expect(ownLine(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ownLine(page)).toBeHidden();
  await page.mouse.move(0, 0);
  await page.locator('#part-checkout').hover();
  await expect(ownLine(page)).toBeVisible();
  // The mouse stays where it is, and the keyboard goes to another block.
  await page.locator('#part-cart').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#part-cart')).toBeFocused();
  await expect(page.locator('.d-point')).toHaveText(/^Cart talks to /);
});

test('with only the keyboard: to a place, to a part on it and back', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) await control(page, 'runs').selectOption('runs');
  else await control(page, 'runs').press('Enter');
  const place = page.getByRole('button', { name: /^Web server 3 parts/ });
  await place.press('Enter');
  await expect(place).toHaveAttribute('aria-pressed', 'true');
  await expect(place).toBeFocused();
  await expect(page).toHaveURL(/view=runs&place=Web\+server$/);
  await page.locator('.pr-list').getByRole('button', { name: 'Checkout' }).press('Enter');
  await expect(middle(page)).toHaveText('Checkout');
  await expect(middle(page)).toBeFocused();
  await expect(page.locator('.pr-mid')).toContainText('Web server');
  await page.locator('.pr-mid').getByRole('button', { name: 'Accounts' }).press('Enter');
  await expect(middle(page)).toHaveText('Accounts');
  await expect(page).toHaveURL(/view=runs&part=accounts$/);
  await page.goBack();
  await page.goBack();
  await expect(place).toHaveAttribute('aria-pressed', 'true');
  // Escape puts the place down, from anywhere but a field or a list.
  await place.focus();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/view=runs$/);
});

test('a question at a part is named above it and brings you to the buttons that answer it', async ({ page }) => {
  await page.goto('/#/demo/specs?view=work');
  const found = page.locator('.pr-panel').getByRole('button', { name: 'Shop', exact: true });
  await found.click();
  await expect(middle(page)).toHaveText('Shop');
  await expect(page).toHaveURL(/view=io&part=shop$/);
  await page.locator('.pr-above').getByRole('button', { name: /question waits for you/ }).press('Enter');
  await expect(page.locator('.m-open [data-answer-choice]').first()).toBeFocused();
});

test('where it runs and where the work is say the same at 390 wide, without a page that scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/demo/specs?view=runs');
  await expect(page.locator('.pr-panel')).toBeVisible();
  await expect(page.locator('.d-scroll')).toBeHidden();
  for (const text of ['Web server', 'Mail server', 'Not known', 'Shop – Checkout']) await expect(page.locator('.pr-panel')).toContainText(text);
  await page.locator('.pr-other summary').click();
  await expect(page.locator('.pr-other')).toContainText('Payment provider');
  expect(await sideways(page)).toBe(0);
  await page.goto('/#/demo/specs?view=work');
  for (const text of ['waits for you', 'being made', 'name no part']) await expect(page.locator('.pr-panel')).toContainText(text);
  await page.locator('.pr-other summary').click();
  await expect(page.locator('.pr-other')).toContainText('No ticket or question');
  expect(await sideways(page)).toBe(0);
  await page.goto('/#/demo/specs?view=runs&part=checkout');
  const top = (selector) => page.locator(selector).boundingBox().then((b) => b.y);
  expect(await top('.pr-from')).toBeLessThan(await top('.pr-mid'));
  expect(await top('.pr-mid')).toBeLessThan(await top('.pr-to'));
  expect(await sideways(page)).toBe(0);
});

test('with fifteen other parts on one place no text falls out of a block, and no block moves between the views', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const names = Array.from({ length: 16 }, (_, i) => `Service number ${i + 1}`);
  const text = `# Parts\n\n${names.map((n) => `## ${n}\nDoes its thing.\n- place: middle, module\n- runs: The server of the whole library\n- to Service number 1: what it has\n`).join('\n')}`;
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({ response, json: { ...data, map: { ...data.map, text } } });
  });
  const spilled = () => page.locator('.d-box, .d-name').evaluateAll((all) => all.filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => e.id));
  await page.goto('/#/demo/specs?view=made');
  await expect(page.locator('#part-service-number-16')).toBeVisible();
  const stood = await layout(page);
  for (const view of ['runs', 'work']) {
    await page.goto(`/#/demo/specs?view=${view}`);
    await expect(page.locator('#part-service-number-16 .d-note'), view).toBeVisible();
    expect(await spilled(), view).toEqual([]);
    expect(await layout(page), view).toEqual(stood);
  }
  await page.goto('/#/demo/specs?view=runs&part=service-number-1');
  await expect(page.locator('.pr-mid')).toContainText('and 15 other parts run here');
  expect(await sideways(page)).toBe(0);
});
