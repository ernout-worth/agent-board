// Epic: Eén onderdeel in beeld
// One part in the middle of Specs, in the demo and with invented maps, on a wide and on a narrow screen.
import { expect } from '@playwright/test';
import { block, choose, contrast, drawing, enterOn, IO, keyboardView, layout, MADE, middle, narrow, readMap, RUNS, sideways, stillThere, test, view, VIEWS, WHEN, withMap } from './specs-help.mjs';

const open = async (page, query = '') => {
  await page.goto(`/#/demo/specs${query}`);
  await expect(page.getByRole('heading', { name: 'What it is' })).toBeVisible();
};
const goesIn = (page) => view(page, IO).getByRole('region', { name: 'Goes in' });
const goesOut = (page) => view(page, IO).getByRole('region', { name: 'Goes out' });
/** The step you are looking at, of a part in the middle. */
const here = (page) => page.locator('[aria-current="step"]');
const back = (page) => page.getByRole('button', { name: '← The whole product' });
/** The part is marked in the whole product, and every block stands where it stood. */
const markedWhere = async (page, name, stood) => {
  await expect(block(page, name)).toHaveAccessibleName(/, marked\./);
  await stillThere(page, stood);
};

const WALKS = {
  'with the mouse': { press: (page, target) => target.click(), turn: choose },
  'with only the keyboard': { press: enterOn, turn: keyboardView },
};

for (const [how, { press, turn }] of Object.entries(WALKS)) {
  test(`${how}: a part, its three views, a neighbour, a step, a whole flow, and back to the whole product`, async ({ page }) => {
    await open(page);
    const stood = await layout(page);
    await press(page, block(page, 'Checkout'));
    await expect(middle(page)).toHaveText('Checkout');
    await expect(middle(page)).toBeFocused();
    // The part takes the place of the drawing.
    await expect(drawing(page)).toHaveCount(0);
    await expect(goesIn(page).getByRole('button', { name: 'Cart', exact: true })).toBeVisible();
    await expect(goesOut(page).getByRole('button', { name: 'Mail', exact: true })).toBeVisible();
    await turn(page, WHEN);
    await expect(view(page, WHEN).getByRole('heading', { name: 'When someone orders' })).toBeVisible();
    await turn(page, RUNS);
    await expect(view(page, RUNS)).toContainText('Checkout and 2 other parts run here');
    await turn(page, IO);
    await press(page, goesIn(page).getByRole('button', { name: 'Cart', exact: true }));
    await expect(middle(page)).toHaveText('Cart');
    await expect(middle(page)).toBeFocused();
    await expect(page.getByRole('status').filter({ hasText: 'Cart is in the middle' })).toBeAttached();
    await press(page, goesOut(page).getByRole('button', { name: 'When someone orders, step 1 of 2: Order.' }));
    await expect(middle(page)).toHaveText('Shop');
    await expect(here(page)).toBeFocused();
    await expect(here(page)).toContainText('Order.');
    // The part that does the step after comes in the middle, at that step.
    await press(page, view(page, WHEN).getByRole('listitem').getByRole('button', { name: 'Warehouse', exact: true }).first());
    await expect(middle(page)).toHaveText('Warehouse');
    await expect(here(page)).toBeFocused();
    await expect(here(page)).toContainText('Pack.');
    const wholeFlow = () => press(page, view(page, WHEN).getByRole('heading', { name: 'When someone orders' }).getByRole('button'));
    const flow = page.getByRole('complementary', { name: 'What happens when' });
    const title = flow.getByRole('heading', { name: 'When someone orders, step by step' });
    await wholeFlow();
    await expect(title).toBeFocused();
    await expect(view(page, WHEN).getByRole('status')).toContainText('Warehouse does step 2');
    // A step in the list of the whole flow puts its part in the middle, at that step.
    await press(page, flow.getByRole('button', { name: 'Order.' }));
    await expect(middle(page)).toHaveText('Shop');
    await expect(here(page)).toBeFocused();
    await wholeFlow();
    await expect(title).toBeFocused();
    await turn(page, MADE);
    await markedWhere(page, 'Shop', stood);
    await press(page, page.getByRole('button', { name: 'Put Shop in the middle again' }));
    await expect(middle(page)).toHaveText('Shop');
    await expect(middle(page)).toBeFocused();
  });
}

const WAYS = {
  'the way back': (page) => back(page).click(),
  'the small drawing': (page) => page.getByRole('button', { name: 'Show in the whole drawing' }).click(),
  Escape: (page) => page.keyboard.press('Escape'),
};

for (const [way, goBack] of Object.entries(WAYS)) {
  test(`back by ${way}: the part is marked where it stood; a second Escape, Back in the browser and a reload`, async ({ page }) => {
    await open(page);
    const stood = await layout(page);
    await block(page, 'Checkout').click();
    await goesIn(page).getByRole('button', { name: 'Cart', exact: true }).click();
    await expect(middle(page)).toHaveText('Cart');
    await goBack(page);
    await markedWhere(page, 'Cart', stood);
    await expect(block(page, 'Cart')).toBeFocused();
    const again = page.getByRole('button', { name: 'Put Cart in the middle again' });
    await expect(again).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(again).toHaveCount(0);
    await expect(block(page, 'Cart')).not.toHaveAccessibleName(/marked/);
    await expect(block(page, 'Cart')).toBeFocused();
    await page.goBack();
    await markedWhere(page, 'Cart', stood);
    await page.reload();
    await markedWhere(page, 'Cart', stood);
    await page.goBack();
    await expect(middle(page)).toHaveText('Cart');
    await page.reload();
    await expect(middle(page)).toHaveText('Cart');
  });
}

const KINDS = [
  {
    kind: 'a module', name: 'Checkout', says: 'Module in Shop',
    io: [['Goes in', 'what was picked'], ['Goes out', 'who ordered']],
    when: 'Does no step itself', runs: 'Checkout and 2 other parts run here',
  },
  {
    kind: 'a technical part', name: 'Orders and stock', says: 'Technical part in Shop',
    io: [['Goes in', 'the order'], ['Goes out', 'The map names nothing that comes out of Orders and stock.']],
    when: 'It takes part in no flow on the map.', runs: 'only Orders and stock runs here',
  },
  {
    // The demo has no group that is no module: the large map has.
    kind: 'a group', name: 'Lending', says: 'Group', map: 'large-map.md',
    io: [['Goes in', 'a loan made by hand'], ['Goes out', 'a book that left']],
    when: /Does \d+ steps?/, runs: 'The map does not say where Lending runs',
  },
  {
    kind: 'something outside', name: 'Customer', says: 'Outside',
    io: [['Goes in', 'The map names nothing that goes into Customer.'], ['Goes out', 'order']],
    when: 'Gives Shop: order', runs: 'Stands outside Demo, so it does not run on a place of ours.',
  },
];

for (const { kind, name, says, map, io, when, runs } of KINDS) {
  test(`${kind} in the middle: what it is, what goes in and out, its flows and its place, and back`, async ({ page }) => {
    if (map) await withMap(page, () => readMap(map));
    await open(page);
    const stood = await layout(page);
    await block(page, name).click();
    await expect(middle(page)).toHaveText(name);
    await expect(view(page, IO).getByText(says, { exact: true })).toBeVisible();
    for (const [side, words] of io) await expect(view(page, IO).getByRole('region', { name: side }).getByText(words, { exact: true }).first(), side).toBeVisible();
    if (kind === 'a group') {
      await expect(view(page, IO).getByRole('heading', { name: 'The parts in it' })).toBeVisible();
      for (const part of ['Loans', 'Returns', 'Reservations', 'Fines']) await expect(view(page, IO).getByRole('button', { name: part, exact: true }).first()).toBeVisible();
    }
    await choose(page, WHEN);
    await expect(view(page, WHEN)).toContainText(when);
    await choose(page, RUNS);
    await expect(view(page, RUNS)).toContainText(runs);
    expect(await sideways(page)).toBe(0);
    await back(page).click();
    await markedWhere(page, name, stood);
  });
}

// At this width a sentence of the group just fits its line, also with the fonts of this computer: a mark that takes room
// beside the text pushes everything below it down.
test('a marked group in a narrow list: its sentence keeps its lines, so nothing below it moves', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await withMap(page, () => readMap('large-map.md'));
  await open(page);
  const stood = await layout(page);
  await block(page, 'Lending').click();
  await expect(middle(page)).toHaveText('Lending');
  await back(page).click();
  await markedWhere(page, 'Lending', stood);
  expect(await sideways(page)).toBe(0);
});

/** Lines of text that stick out of the block they are in, on either side. What a screen reader alone gets is clipped away. */
const spilled = (blocks) => blocks.evaluateAll((all) => all.flatMap((e) => {
  const own = e.getBoundingClientRect();
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  const out = [];
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (node.parentElement.closest('.visually-hidden')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if ([...range.getClientRects()].some((r) => r.left < own.left - 1 || r.right > own.right + 1)) out.push(node.textContent);
  }
  return out;
}));

test('a group of twelve in the middle: all are named, the lines between them counted, and no text falls out', async ({ page }) => {
  await withMap(page, () => readMap('busy-map.md'));
  await open(page);
  await block(page, 'Back office').click();
  await expect(middle(page)).toHaveText('Back office');
  const io = view(page, IO);
  await expect(io.getByRole('heading', { name: 'The parts in it' })).toBeVisible();
  const inside = io.getByRole('heading', { name: 'The parts in it' }).locator('..');
  await expect(inside.getByRole('listitem')).toHaveCount(12);
  await expect(inside).toContainText(/\d+ lines between them\./);
  for (const side of [goesIn(page), goesOut(page)]) {
    const blocks = side.locator(':scope > ul > li');
    await expect(blocks.first()).toBeVisible();
    expect(await spilled(blocks)).toEqual([]);
    // Every block has its line to the middle, which is as high as the longest side.
    if (!narrow(page)) {
      const mid = await inside.locator('..').boundingBox();
      for (const one of await blocks.all()) expect((await one.boundingBox()).y + 18).toBeLessThan(mid.y + mid.height);
    }
  }
  expect(await spilled(inside.locator('..'))).toEqual([]);
  expect(await sideways(page)).toBe(0);
});

/** A flow of `count` steps, numbered from 21, of which Checkout does those in `own` (places in the flow, from 1). */
const withSteps = (page, count, own) => withMap(page, (text) => {
  const flow = `# When a parcel is weighed\n${Array.from({ length: count }, (_, i) => `${i + 21}. **Weigh the parcel number ${i + 1}.** Text.`).join('\n')}\n\n`;
  return text.replace('# Parts', `${flow}# Parts`).replace('## Checkout\nTakes the order and the payment.\n', `## Checkout\nTakes the order and the payment.\n- steps: ${own.map((n) => n + 20).join(', ')}\n`);
});

test('ten steps at one part: every name is there, no text falls out and the page does not scroll sideways', async ({ page }) => {
  await withSteps(page, 10, Array.from({ length: 10 }, (_, i) => i + 1));
  await open(page, '?view=when&part=checkout');
  const rows = view(page, WHEN);
  await expect(rows.getByText('Does 10 steps')).toBeVisible();
  for (let n = 1; n <= 10; n++) await expect(rows.getByRole('button', { name: `Weigh the parcel number ${n}.`, exact: true })).toBeVisible();
  expect(await sideways(page)).toBe(0);
  await open(page, '?view=when&flow=when-a-parcel-is-weighed');
  const steps = page.getByRole('complementary', { name: 'What happens when' }).getByRole('list').first();
  await expect(steps.getByRole('listitem')).toHaveCount(10);
  if (!narrow(page)) {
    await expect(block(page, 'Checkout')).toContainText('10 steps, named in the list');
    expect(await drawing(page).getByRole('button').evaluateAll((all) => all.filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))).toEqual([]);
  }
  expect(await sideways(page)).toBe(0);
});

test('a part with almost nothing says in each view what the map does not say', async ({ page }) => {
  await withMap(page, (text) => text.replace('## Warehouse\n', '## Cellar\n- place: in Shop\n\n## Warehouse\n'));
  await open(page);
  await block(page, 'Cellar').click();
  await expect(middle(page)).toHaveText('Cellar');
  for (const words of ['The map names nothing that goes into Cellar.', 'The map names nothing that comes out of Cellar.', 'The map does not say what it does and never does.']) {
    await expect(view(page, IO).getByText(words)).toBeVisible();
  }
  await choose(page, WHEN);
  await expect(view(page, WHEN)).toContainText('It takes part in no flow on the map. The architect names the steps on the map; you don’t have to do anything.');
  await choose(page, RUNS);
  await expect(view(page, RUNS)).toContainText('The map does not say where Cellar runs, so the board draws no other parts here.');
});

test('a screen reader gets which part is in the middle, the headings, the text of each line and "Step 3 of 8", and no drawn lines', async ({ page }) => {
  await withSteps(page, 8, [3]);
  await open(page);
  // The drawn lines of the whole product are hidden.
  if (!narrow(page)) await expect(drawing(page).locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await block(page, 'Checkout').click();
  await expect(page.getByRole('status').filter({ hasText: 'Checkout is in the middle' })).toBeAttached();
  await expect(page.getByRole('heading', { level: 2, name: 'Checkout', exact: true })).toBeVisible();
  for (const name of ['Goes in', 'Goes out']) await expect(page.getByRole('heading', { level: 3, name, exact: true })).toBeVisible();
  await expect(goesIn(page).getByRole('listitem').filter({ hasText: 'what was picked' }).first()).toBeVisible();
  await expect(goesOut(page).getByRole('listitem').filter({ hasText: 'who ordered' }).first()).toBeVisible();
  // The only picture is the small drawing, which says in words where the part is.
  await expect(view(page, IO).getByRole('img')).toHaveCount(1);
  await expect(view(page, IO).getByRole('img', { name: 'The drawing of Demo, small. Checkout in the whole drawing.' })).toBeVisible();
  await choose(page, WHEN);
  expect(await view(page, WHEN).ariaSnapshot()).toContain('Step 3 of 8');
});

test('1280 and 390 wide give the same facts', async ({ page }) => {
  test.skip(narrow(page), 'It sets both widths itself.');
  for (const [name, query] of [[IO, 'io'], [WHEN, 'when'], [RUNS, 'runs']]) {
    const read = async (width) => {
      await page.setViewportSize({ width, height: 844 });
      await open(page, `?view=${query}&part=checkout`);
      await expect(middle(page)).toHaveText('Checkout');
      expect(await sideways(page), `${name} at ${width}`).toBe(0);
      return view(page, name).ariaSnapshot();
    };
    expect(await read(390), name).toEqual(await read(1280));
  }
});

test('narrow, a part is read from top to bottom, and the panel of the marked part stands above the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '?view=io&part=checkout');
  const top = (locator) => locator.boundingBox().then((b) => b.y);
  expect(await top(goesIn(page))).toBeLessThan(await top(view(page, IO).getByRole('list').filter({ hasText: 'Does: ' })));
  expect(await top(view(page, IO).getByRole('list').filter({ hasText: 'Does: ' }))).toBeLessThan(await top(goesOut(page)));
  await back(page).click();
  await expect(block(page, 'Checkout')).toBeFocused();
  expect(await top(page.getByRole('complementary', { name: 'Checkout' }))).toBeLessThan(await top(drawing(page)));
  expect(await sideways(page)).toBe(0);
});

test('in dark mode a part and its three views are dark and their words can be read', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page, '?view=io&part=checkout');
  for (const name of VIEWS.slice(1, 4)) {
    await choose(page, name);
    const { ratio, behind } = await contrast(middle(page));
    expect(behind, name).toBeLessThan(0.2);
    expect(ratio, name).toBeGreaterThan(4.5);
  }
});
