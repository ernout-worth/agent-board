// Specs: the drawing, and with a part where you land and what has the keyboard on the way in and out. On the demo project.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The switch is buttons when there is room and a list when there is none.
const control = (page, view) => page.viewportSize().width > 760 ? page.locator(`#view-${view}`) : page.locator('#specs-view');
const choose = async (page, view, name) => (page.viewportSize().width > 760 ? page.getByRole('button', { name }).click() : page.locator('#specs-view').selectOption(view));

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const panel = (page) => page.locator('.s-panel');
const narrow = (page) => page.viewportSize().width <= 760;

test('a click on a block lights it up, Back brings the choice before, and a reload shows the same', async ({ page }) => {
  await page.goto('/#/demo/specs');
  await page.locator('#part-checkout').click();
  await expect(panel(page)).toContainText('Never: Store a card number');
  // Narrow the list gives way to the small drawing, so the next part is chosen in the panel.
  const next = narrow(page) ? panel(page).getByRole('button', { name: 'Cart', exact: true }) : page.locator('#part-cart');
  await next.click();
  await expect(panel(page).getByRole('heading', { name: 'Cart' })).toBeVisible();
  await expect(page).toHaveURL(/\?view=made&part=cart$/);
  await page.goBack();
  await expect(panel(page).getByRole('heading', { name: 'Checkout' })).toBeVisible();
  await page.reload();
  await expect(panel(page).getByRole('heading', { name: 'Checkout' })).toBeVisible();
  await expect(page.locator('#part-checkout')).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('#part-checkout')).toHaveAttribute('aria-pressed', 'false');
});

test('with only the keyboard you choose a part, change the view, clear it with Escape, and stay where you were', async ({ page }) => {
  await page.goto('/#/demo/specs');
  await page.locator('#part-checkout').focus();
  await page.keyboard.press('Enter');
  // Wide the block stays in sight; narrow it gives way to the panel, which gets the keyboard.
  await expect(narrow(page) ? page.locator('#chosen-title') : page.locator('#part-checkout')).toBeFocused();
  if (narrow(page)) {
    await page.locator('#specs-view').focus();
    await page.locator('#specs-view').selectOption('when');
  } else {
    await page.locator('#view-when').focus();
    await page.keyboard.press('Enter');
  }
  await expect(control(page, 'when')).toBeFocused();
  await expect(panel(page).getByRole('heading', { name: 'Checkout' })).toBeVisible();
  // A name in the panel chooses that part, and the keyboard goes to what the panel says of it.
  await panel(page).getByRole('button', { name: 'Cart', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { name: 'Cart' })).toBeVisible();
  await page.locator('#chosen-page').focus();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\?view=when$/);
  // What had the keyboard is gone with the panel, so the view's own button has it.
  await expect(control(page, 'when')).toBeFocused();
});

test('Escape keeps the keyboard where it was, and in the field of an answer it clears nothing', async ({ page }) => {
  await page.goto('/#/demo/specs?view=made&part=checkout');
  await page.locator('textarea[id^="specs-own-"]').first().focus();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeVisible();
  // While a panel of the board is open, Escape is for that panel: it closes, and the part stays chosen.
  // Only once the overview is read, the number at "Overview": the redraw that follows it closes a panel the address does not name.
  await expect(page.locator('#projects .bar-count')).toBeVisible();
  await page.evaluate(() => { document.activeElement.blur(); document.getElementById('panel').showModal(); });
  await page.keyboard.press('Escape');
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page).toHaveURL(/part=checkout/);
  await expect(panel(page)).toBeVisible();
  await page.locator('.d-words summary').click();
  // The fold is kept once the browser has said that it opened; a redraw before that would close it again.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lanes:demo'))).toContain('specs/lines');
  const name = page.locator('#part-w-0');
  await name.focus();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(name).toBeFocused();
});

test('a name in the panel takes the keyboard to what the panel then says', async ({ page }) => {
  await page.goto('/#/demo/specs?view=made&part=checkout');
  await panel(page).getByRole('button', { name: 'Cart', exact: true }).press('Enter');
  await expect(panel(page).getByRole('heading', { name: 'Cart' })).toBeFocused();
});

test('Escape with the keyboard nowhere or on a tab leaves it there, and what you read in place', async ({ page }) => {
  await page.goto('/#/demo/specs?view=made&part=checkout');
  await expect(panel(page)).toBeVisible();
  const bottom = () => page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, document.body.scrollHeight); return scrollY; });
  expect(await bottom()).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#chosen-title')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.goBack();
  await expect(panel(page)).toContainText('Takes a cart');
  const tab = page.locator('#tabs a').first();
  await tab.focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#chosen-title')).toHaveCount(0);
  await expect(tab).toBeFocused();
});

test('a part the map does not have is nothing for Escape to clear', async ({ page }) => {
  await page.goto('/#/demo/specs?view=made&part=nope');
  await expect(page.locator('#part-checkout')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/part=nope/);
});

test('the arrows of a chosen part are coloured and thicker, also to the outside, and the others stand far back', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) return; // No lines are drawn on a phone.
  const look = (selector) => page.locator(selector).first().evaluate((e) => { const s = getComputedStyle(e); return [s.stroke, parseFloat(s.strokeWidth), Number(s.opacity)]; });
  const [plain, width] = await look('.d-road');
  await page.locator('#part-checkout').click();
  await expect(page.locator('.d-road[data-ends="checkout payment-provider"]')).toHaveClass(/d-strong/);
  const [own, ownWidth, ownOpacity] = await look('.d-road.d-strong');
  expect(own).not.toBe(plain);
  expect(ownWidth).toBeGreaterThanOrEqual(2 * width);
  expect(ownOpacity).toBe(1);
  const [, , other] = await look('.d-road.d-calm');
  expect(other).toBeLessThan(0.5);
  expect(other).toBeGreaterThan(0.2);
});

test('choosing a part moves no block and saves no new places, also from the address', async ({ page }) => {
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
  await expect(page.locator('#chosen-title')).toBeVisible();
  expect(await places()).toEqual(before);
  expect(await top()).toBe(stood);
  await page.locator('#view-io').click();
  await page.locator('#view-made').click();
  expect(await places()).toEqual(before);
  expect(await page.evaluate(() => window.saved.filter((key) => key.startsWith('specs-places:')))).toEqual([]);
  await page.reload();
  await expect(page.locator('#part-checkout')).toHaveAttribute('aria-pressed', 'true');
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
  await page.goto('/#/demo/specs?view=made&part=checkout');
  await page.getByRole('link', { name: 'Open the page of Checkout' }).click();
  await expect(page.locator('#detail-title')).toBeFocused();
  await page.getByRole('link', { name: 'Show it in the drawing' }).click();
  await expect(page.locator('#chosen-title')).toBeFocused();
  await expect(page.locator('#chosen-title')).toBeInViewport();
  await expect(page.locator('#part-checkout')).toHaveAttribute('aria-pressed', 'true');
  // A part that is no module has a page too.
  await page.goto('/#/demo/specs/orders-and-stock');
  await expect(page.locator('.m-part-page h1')).toHaveText('Orders and stock');
});

test('narrow, the small drawing, the panel and the fold with the other parts say the same', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/demo/specs?view=made&part=checkout');
  await expect(page.getByRole('img', { name: 'The drawing of Demo, small. Checkout is marked.' })).toBeVisible();
  await expect(panel(page)).toContainText('Takes a cart to a paid order');
  await expect(panel(page)).toContainText('Never: Store a card number');
  await expect(panel(page)).toContainText('Payment provider');
  await expect(page.locator('.d-scroll')).toBeHidden();
  await page.locator('.s-more summary').click();
  await page.locator('#part-more-cart').click();
  await expect(panel(page).getByRole('heading', { name: 'Cart' })).toBeVisible();
  await expect(page.locator('#chosen-title')).toBeFocused();
  await expect(page.locator('#chosen-title')).toBeInViewport();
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

test('the panel stands next to a list, and a redraw with new data leaves the keyboard on a name in it', async ({ page }) => {
  await page.goto('/#/demo/specs?view=io&part=checkout');
  await expect(page.locator('.v-io')).toBeVisible();
  if (!narrow(page)) {
    const list = await page.locator('.d-wrap > .d-main').boundingBox();
    expect((await panel(page).boundingBox()).x).toBeGreaterThanOrEqual(list.x + list.width);
  }
  const name = panel(page).getByRole('button', { name: 'Cart', exact: true });
  await name.focus();
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({ response, json: { ...data, name: 'Renamed shop' } });
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.v-top, .screen-head').first()).toContainText('Renamed shop');
  await expect(name).toBeFocused();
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

test('from the page of a part, Back leaves the keyboard on that block, or on the view where the block is not shown', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) {
    // With a part chosen there is no drawing on a phone, so no block to stand on.
    await page.goto('/#/demo/specs?view=made&part=checkout');
    await page.getByRole('link', { name: 'Open the page of Checkout' }).click();
    await expect(page.locator('#detail-title')).toBeFocused();
    await page.locator('.m-back').click();
    await expect(page.locator('#specs-view')).toBeFocused();
    return;
  }
  await page.locator('#part-orders-and-stock').click();
  await page.getByRole('link', { name: 'Open the page of Orders and stock' }).click();
  await expect(page.locator('#detail-title')).toBeFocused();
  await page.locator('.m-back').click();
  await expect(page.locator('#part-orders-and-stock')).toBeFocused();
  await expect(page.locator('#part-orders-and-stock')).toHaveAttribute('aria-pressed', 'true');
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
