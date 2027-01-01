// Specs, on the demo project: what the two files per epic (specs-in-een-tekening, een-onderdeel-in-beeld) don't walk
// through: smaller things that went wrong before, and what a redraw, Escape and Back leave in place.
import { expect, test } from './test.mjs';

// The switch is buttons when there is room and a list when there is none.
const control = (page, view) => page.viewportSize().width > 760 ? page.locator(`#view-${view}`) : page.locator('#specs-view');
const choose = async (page, view, name) => (page.viewportSize().width > 760 ? page.getByRole('button', { name }).click() : page.locator('#specs-view').selectOption(view));

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const panel = (page) => page.locator('.s-panel');
const narrow = (page) => page.viewportSize().width <= 760;
const middle = (page) => page.locator('#chosen-title');

// Where every block stands among the others, in the drawing or the list, on the page it is on.
const layout = (page) => page.locator('.d-parts [data-choose-part]').evaluateAll((all) => {
  const from = all[0].closest('.d-parts').getBoundingClientRect();
  return all.map((e) => { const box = e.getBoundingClientRect(); return `${e.id} ${Math.round(box.x - from.x)},${Math.round(box.y - from.y)}`; });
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
  // The keyboard goes along to the text about the line (AB-354).
  await expect(panel(page).getByRole('heading')).toBeFocused();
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
  // The page has read and drawn the real data before this test changes what it gets.
  await expect(page.locator('.io button.io-at').first()).toBeVisible();
  let name;
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), name } });
  });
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
  for (const [address, name] of [['/#/demo/specs', 'Renamed shop'], ['/#/demo/specs/checkout', 'Another shop']]) {
    await page.goto(address);
    const field = page.locator('textarea[id^="specs-own-"]').first();
    await field.click();
    await page.keyboard.type('Thirty days, and');
    const before = await field.elementHandle();
    // Only new data is sure to draw the page again, with new fields: the typed text may be in the drawn page by now, such as after a late overview.
    await page.route('**/api/projects/demo', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), name } });
    });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#view')).toContainText(name);
    expect(await before.evaluate((el) => el.isConnected)).toBe(false);
    await page.keyboard.type(' free returns');
    await expect(field, address).toHaveValue('Thirty days, and free returns');
    await page.unroute('**/api/projects/demo');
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

const ownLine = (page) => page.locator('.d-road[data-ends="checkout payment-provider"]');

test('new data while you point leaves the keyboard on the block and its lines in colour', async ({ page }) => {
  await page.goto('/#/demo/specs');
  if (narrow(page)) return;
  await page.locator('#part-cart').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.locator('#part-checkout').focus();
  await expect(ownLine(page)).toHaveClass(/d-strong/);
  // Only now, with the page drawn from its own first read: see the next test.
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), name: 'Renamed shop' } });
  });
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

test('a block that scrolls under a resting mouse takes nothing from the keyboard, until the mouse moves', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/#/demo/specs');
  if (narrow(page)) return;
  const cart = page.locator('#part-cart');
  // The mouse comes to rest on Catalogue, just above where Cart is, and the keyboard is used after it.
  await cart.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = await cart.boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 - 100 };
  await page.mouse.move(at.x - 5, at.y);
  // Without the keyboard the page follows what a scroll puts under the mouse, as before.
  await page.evaluate(() => window.scrollBy(0, 100));
  await expect(page.locator('.d-point')).toHaveText(/^Cart talks to /);
  await page.evaluate(() => window.scrollBy(0, -100));
  await expect(page.locator('.d-point')).toHaveText(/^Catalogue talks to /);
  // A move within the same block: the browser says it only as a move.
  await page.mouse.move(at.x, at.y);
  await page.locator('#part-checkout').evaluate((el) => el.focus({ preventScroll: true, focusVisible: true }));
  await expect(page.locator('.d-point')).toHaveText(/^Checkout talks to /);
  await cart.evaluate((el) => el.addEventListener('pointerover', () => (window.cameUnder = true)));
  await page.evaluate(() => window.scrollBy(0, 100));
  await expect.poll(() => page.evaluate(() => window.cameUnder)).toBe(true);
  await expect(page.locator('.d-point')).toHaveText(/^Checkout talks to /);
  // A move within the same block is using the mouse again.
  await page.mouse.move(at.x + 3, at.y);
  await expect(page.locator('.d-point')).toHaveText(/^Cart talks to /);
  await page.evaluate(() => window.scrollBy(0, -100));
  await expect(page.locator('.d-point')).toHaveText(/^Catalogue talks to /);
  // Once no block has the keyboard, a scroll counts again, and the keyboard takes over as soon as it is back.
  const mail = page.locator('#part-mail');
  const focusMail = () => mail.evaluate((el) => el.focus({ preventScroll: true, focusVisible: true }));
  await focusMail();
  await expect(page.locator('.d-point')).toHaveText(/^Mail talks to /);
  await mail.evaluate((el) => el.blur());
  await page.evaluate(() => window.scrollBy(0, 100));
  await expect(page.locator('.d-point')).toHaveText(/^Cart talks to /);
  await focusMail();
  await expect(page.locator('.d-point')).toHaveText(/^Mail talks to /);
});

test('a mouse that moved after the keyboard keeps the lines through new data, and a scroll shows what it lies on then', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/#/demo/specs');
  if (narrow(page)) return;
  const cart = page.locator('#part-cart');
  await cart.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.locator('#part-checkout').evaluate((el) => el.focus({ preventScroll: true, focusVisible: true }));
  const box = await cart.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.d-point')).toHaveText(/^Cart talks to /);
  // Only now: on a busy computer the page has not read its data yet when goto returns.
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), name: 'Renamed shop' } });
  });
  const before = await cart.elementHandle();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => before.evaluate((el) => el.isConnected)).toBe(false);
  await expect(page.locator('#part-checkout')).toBeFocused();
  await expect(page.locator('.d-point')).toHaveText(/^Cart talks to /);
  // The keyboard still has Checkout, but the mouse was used last: a scroll shows what lies under it then.
  await page.evaluate(() => window.scrollBy(0, -100));
  await expect(page.locator('.d-point')).toHaveText(/^Catalogue talks to /);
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

test('what waits in a narrow group with a longer name stands on its edge, on one line and on no block', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const part = (name, ...lines) => `## ${name}\nDoes its thing.\n${lines.map((l) => `- ${l}\n`).join('')}`;
  const map = ['# Parts\n', part('Orders and stock', 'place: middle, module'), part('Till', 'place: in Orders and stock'), ...['A', 'B', 'C', 'D', 'E', 'F'].map((n) => part(`Part ${n}`, 'place: middle', 'to Till: x')),
    '# Open questions\n- Orders and stock: Which one?\n  - All.\n  - Few.\n'].join('\n');
  await page.route('**/api/projects/demo', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    data.map.text = map;
    await route.fulfill({ response: res, json: data });
  });
  await page.goto('/#/demo/specs?view=work');
  const note = page.locator('.d-low');
  await expect(note).toHaveText('For you');
  const box = await note.boundingBox();
  expect(box.height).toBeLessThan(20);
  for (const block of await page.locator('.d-box').all()) {
    const b = await block.boundingBox();
    expect(box.x < b.x + b.width && b.x < box.x + box.width && box.y < b.y + b.height - 1 && b.y < box.y + box.height).toBe(false);
  }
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
