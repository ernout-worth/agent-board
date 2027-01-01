// Epic: Specs in één tekening
// The whole product on Specs, in the demo and with invented maps, on a wide and on a narrow screen.
import { expect } from '@playwright/test';
import { block, choose, contrast, drawing, enterOn, IO, keyboardView, layout, MADE, middle, narrow, newData, readMap, RUNS, sideways, stillThere, test, view, VIEWS, WHEN, withMap, WORK } from './specs-help.mjs';

const open = async (page, query = '') => {
  await page.goto(`/#/demo/specs${query}`);
  await expect(page.getByRole('heading', { name: 'What it is' })).toBeVisible();
};
// Invented parts of the demo, as the map names them.
const PARTS = ['Customer', 'Shop staff', 'Shop', 'Catalogue', 'Cart', 'Checkout', 'Accounts', 'Mail', 'Orders and stock', 'Warehouse', 'Payment provider'];

test('one walk through the five views: each block keeps its place, and what goes in and out has the product in the middle', async ({ page }) => {
  await open(page);
  for (const name of PARTS) await expect(block(page, name)).toBeVisible();
  const stood = await layout(page);
  expect(stood).toHaveLength(PARTS.length);
  for (const name of [WHEN, IO, RUNS, WORK, MADE]) {
    await choose(page, name);
    if (name === IO) {
      const io = view(page, IO);
      const [goesIn, product, goesOut] = await Promise.all([io.getByRole('region', { name: 'Goes in' }), io.getByText('The whole product.', { exact: true }), io.getByRole('region', { name: 'Goes out' })].map((l) => l.boundingBox()));
      const [from, to, size] = narrow(page) ? ['y', 'y', 'height'] : ['x', 'x', 'width'];
      expect(goesIn[from] + goesIn[size]).toBeLessThanOrEqual(product[from]);
      expect(product[to] + product[size]).toBeLessThanOrEqual(goesOut[to]);
      await expect(io).toContainText('Demo');
      continue;
    }
    // Narrow, what happens when, where it runs and where the work is are words: there is no drawing.
    if (narrow(page) && name !== MADE) await expect(drawing(page)).toBeHidden();
    else await stillThere(page, stood, name);
    await expect(page.getByRole('status').filter({ hasText: /./ }).first(), name).toBeVisible();
    expect(await sideways(page), name).toBe(0);
  }
});

test('with only the keyboard: a flow, a place and a part with work are each found and chosen', async ({ page }) => {
  await open(page);
  await keyboardView(page, WHEN);
  const flows = page.getByRole('complementary', { name: 'What happens when' });
  await enterOn(page, flows.getByRole('button', { name: 'When a customer sends something back' }));
  const title = flows.getByRole('heading', { name: 'When a customer sends something back, step by step' });
  await expect(title).toBeFocused();
  await expect(flows.getByRole('listitem').filter({ hasText: 'Step 1 of 2: Announce.' })).toBeVisible();
  await expect(flows.getByRole('listitem').filter({ hasText: 'Step 2 of 2: Receive.' })).toBeVisible();
  if (!narrow(page)) await expect(block(page, 'Shop')).toHaveAccessibleName(/Step 2 Receive\./);

  await keyboardView(page, RUNS);
  const places = page.getByRole('complementary', { name: 'Where it runs' });
  const server = places.getByRole('button', { name: /^Web server 3 parts/ });
  await enterOn(page, server);
  await expect(server).toHaveAttribute('aria-pressed', 'true');
  await expect(server).toBeFocused();
  if (!narrow(page)) {
    await expect(view(page, RUNS).getByRole('status')).toContainText('Web server');
    // What is not on the place is calm: its name is no longer bold.
    await expect(block(page, 'Cart').locator('strong')).toHaveCSS('font-weight', '400');
    await expect(block(page, 'Checkout').locator('strong')).not.toHaveCSS('font-weight', '400');
  }
  await enterOn(page, places.getByRole('button', { name: 'Checkout', exact: true }));
  await expect(middle(page)).toHaveText('Checkout');
  await expect(middle(page)).toBeFocused();
  // A neighbour on the same place comes in the middle, and you stay in "Where does it run?".
  await enterOn(page, view(page, RUNS).getByRole('button', { name: 'Accounts', exact: true }));
  await expect(middle(page)).toHaveText('Accounts');
  await expect(view(page, RUNS)).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(server).toHaveAttribute('aria-pressed', 'true');
  // Escape puts the place down.
  await server.focus();
  await page.keyboard.press('Escape');
  await expect(server).toHaveAttribute('aria-pressed', 'false');

  await keyboardView(page, WORK);
  const work = page.getByRole('complementary', { name: 'Where the work is' });
  await expect(work.getByRole('listitem').filter({ hasText: 'DEMO-2 Sign-in page' }).first()).toContainText('waits for you');
  await enterOn(page, work.getByRole('button', { name: 'Accounts', exact: true }));
  await expect(middle(page)).toHaveText('Accounts');
  await expect(middle(page)).toBeFocused();
});

// What someone sees of the lines and the blocks of the drawing: nothing that is hidden counts as there.
const seen = (page) => drawing(page).evaluate((draw) => ({
  lines: [...draw.querySelectorAll('path[data-ends]')].map((p) => {
    const s = getComputedStyle(p);
    return { ends: p.dataset.ends, shown: p.checkVisibility({ visibilityProperty: true, opacityProperty: true }), stroke: s.stroke, width: s.strokeWidth, opacity: s.opacity };
  }),
  blocks: [...draw.querySelectorAll('button')].map((b) => [b.querySelector('strong').textContent, getComputedStyle(b).borderTopWidth, getComputedStyle(b).opacity]),
}));
/** The lines that stand out: shown, and in another colour than a line at rest. */
const coloured = (now, rest) => {
  const plain = rest.lines.find((l) => l.shown).stroke;
  return now.lines.filter((l) => l.shown && l.stroke !== plain).map((l) => l.ends);
};

test('point at a block, and reach it with Tab: its lines are in colour, also to outside, and after it the drawing is as it was', async ({ page }) => {
  test.skip(narrow(page), 'No lines are drawn on a phone.');
  for (const query of ['', '?view=made&mark=cart']) {
    await open(page, query);
    const checkout = block(page, 'Checkout');
    await page.mouse.move(0, 0);
    const rest = await seen(page);
    const stood = await layout(page);
    const address = page.url();
    const above = view(page, MADE).getByRole('status');
    const says = await above.textContent();
    for (const reach of [() => checkout.hover(), async () => { await block(page, 'Cart').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab'); await checkout.focus(); }]) {
      await reach();
      await expect.poll(async () => coloured(await seen(page), rest)).toContain('checkout payment-provider');
      for (const ends of coloured(await seen(page), rest)) expect(ends.split(' ')).toContain('checkout');
      await expect(page.getByText(/^Checkout talks to \d+ parts · click to put it in the middle$/)).toBeVisible();
      // The block itself looks chosen, and neither the address nor the line above the drawing changes.
      await expect(checkout).toHaveCSS('border-top-width', '3px');
      await expect(above).toHaveText(says);
      expect(page.url()).toBe(address);
      await stillThere(page, stood);
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.activeElement.blur());
      await expect.poll(() => seen(page)).toEqual(rest);
    }
  }
});

// The parts of the group Lending in the large invented map, as they stand in the address.
const LENDING = ['lending', 'loans', 'returns', 'reservations', 'fines'];

test('point at a group: each of its lines shows in colour, and after it there is one arrow to each neighbour again', async ({ page }) => {
  test.skip(narrow(page), 'No lines are drawn on a phone.');
  await withMap(page, () => readMap('large-map.md'));
  await open(page);
  const lending = block(page, 'Lending');
  await page.mouse.move(0, 0);
  const rest = await seen(page);
  // At rest an arrow that stands for more than one line says how many.
  const counted = drawing(page).getByRole('listitem').filter({ hasText: /lines between/ }).first();
  await expect(counted.getByText(/^\d+ lines between /)).toBeAttached();
  await expect(counted.getByText(/^\d+$/)).toBeVisible();
  await expect(drawing(page).getByText(/^, \d+ lines inside$/).first()).toBeVisible();
  await lending.hover();
  await expect.poll(async () => coloured(await seen(page), rest).length).toBeGreaterThan(3);
  const now = await seen(page);
  for (const ends of coloured(now, rest)) expect(ends.split(' ').some((end) => LENDING.includes(end)), ends).toBe(true);
  expect(now.lines.filter((l) => l.shown).length).toBeGreaterThan(rest.lines.filter((l) => l.shown).length);
  // The lines of other parts go faint.
  expect(now.lines.filter((l) => l.shown).map((l) => l.opacity)).toContain('0.4');
  await page.mouse.move(0, 0);
  await expect.poll(() => seen(page)).toEqual(rest);
});

/** The lines and the names of the steps, read from the text of a map by hand: the page must say the same. */
function written(text) {
  const steps = new Map();
  const links = [];
  let flow;
  let part;
  for (const line of text.split('\n')) {
    const head = /^(##?) (.+)$/.exec(line);
    if (head) {
      flow = head[1] === '#' ? head[2] : flow;
      part = head[1] === '##' ? head[2] : undefined;
      continue;
    }
    const step = /^(\d+)\. \*\*(.+?)\*\*/.exec(line);
    if (step) steps.set(step[1], `${flow}: ${step[2]}`);
    const link = /^- (to|from) (.+?): (.+?)(?: \[(\d+)\])?$/.exec(line);
    if (link && part) links.push({ from: link[1] === 'to' ? part : link[2], to: link[1] === 'to' ? link[2] : part, text: link[3], step: link[4] });
  }
  return links.map((l) => ({ from: l.from, words: `to ${l.to}: ${l.text} · ${l.step ? steps.get(l.step) : 'in no flow'}` }));
}

test('every line of the map stands in the list in words, and nowhere is there a "+1" or a step without a name', async ({ page }) => {
  await open(page);
  const lines = written((await (await page.request.get('/api/projects/demo')).json()).map.text);
  expect(lines.length).toBeGreaterThan(10);
  await page.getByText(`All ${lines.length} lines in words`).click();
  const words = page.getByRole('group').filter({ hasText: `All ${lines.length} lines in words` });
  await expect(words.getByRole('listitem')).toHaveCount(lines.length);
  for (const { from, words: line } of lines) {
    await expect(words.locator('section').filter({ has: page.getByRole('heading', { name: `${from} gives`, exact: true }) }).getByRole('listitem').filter({ hasText: line }), `${from} ${line}`).toHaveCount(1);
  }
  for (const name of VIEWS) {
    await choose(page, name);
    expect(await page.getByRole('main').innerText(), name).not.toMatch(/(^|\s)\+\s?\d/);
  }
});

const without = (pattern) => (text) => text.replace(pattern, '');
const LACKS = {
  'no modules': {
    change: without(/, module/g),
    says: [[MADE, 'The map names no modules yet. The architect can mark them.'], [WORK, 'The map names no modules, so the board does not know which ticket is about which part.']],
  },
  'no flows': {
    change: (text) => text.slice(text.indexOf('# Parts')).replace(/ \[\d+\]/g, ''),
    says: [[WHEN, 'The map names no flows, so nothing says what happens when. The other views do have lines.']],
  },
  'no places': {
    change: without(/^- runs: .*\n/gm),
    says: [[RUNS, 'The map does not say where the parts run, so the board draws no places and no lines.']],
  },
  'a mistake': {
    change: (text) => text.replace('## Cart\n', '## Cart\n- to Nobody: a parcel\n'),
    says: [[MADE, 'The map’s text has 1 mistake. What could be read is drawn.'], [MADE, 'There is no part called "Nobody". This line is not drawn.']],
  },
};

for (const [lack, { change, says }] of Object.entries(LACKS)) {
  test(`a map with ${lack} says so`, async ({ page }) => {
    await withMap(page, change);
    await open(page);
    for (const [name, words] of says) {
      await choose(page, name);
      await expect(page.getByRole('main').getByText(words).first()).toBeVisible();
    }
    expect(await sideways(page)).toBe(0);
  });
}

/** Blocks and names of frames: whose text does not fit in it, and which two lie over each other. */
const trouble = (page) => drawing(page).getByRole('button').evaluateAll((all) => {
  const name = (e) => e.querySelector('strong').textContent;
  const spilled = all.filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map(name);
  const boxes = all.map((e) => [name(e), e.getBoundingClientRect()]);
  const over = boxes.flatMap(([a, x], i) => boxes.slice(i + 1)
    .filter(([, y]) => x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1)
    .map(([b]) => `${a} over ${b}`));
  return [...spilled, ...over];
});
const partsIn = (text) => (text.slice(text.indexOf('\n# Parts')).match(/^## /gm) ?? []).length;

for (const file of ['large-map.md', 'busy-map.md']) {
  test(`${file}: no text falls out of a block, no two blocks overlap, and the page does not scroll sideways`, async ({ page }) => {
    const map = readMap(file);
    await withMap(page, () => map);
    await open(page);
    await expect(drawing(page).getByRole('button')).toHaveCount(partsIn(map));
    for (const name of VIEWS) {
      await choose(page, name);
      if (name !== IO && await drawing(page).isVisible()) expect(await trouble(page), name).toEqual([]);
      expect(await sideways(page), name).toBe(0);
    }
    await choose(page, MADE);
    // Narrow it is a list: every part is there to see, with what it talks to, and no lines are drawn.
    if (narrow(page)) {
      for (const part of await drawing(page).getByRole('button').all()) await expect(part).toBeVisible();
      const talks = drawing(page).getByText(/^Talks to: /).first();
      await expect(talks).toBeVisible();
      expect((await talks.boundingBox()).width).toBeGreaterThan(100);
      await expect(drawing(page).locator('svg')).toBeHidden();
    }
    await page.getByText(/^All \d+ lines in words$/).click();
    expect(await sideways(page)).toBe(0);
  });
}

test('a first sentence that is far too long, and a new part with a long name in a full frame: still nothing falls out', async ({ page }) => {
  let text = readMap('large-map.md').replace('Where a librarian helps a reader.', `Where a librarian helps a reader ${'and helps once more '.repeat(8)}all day.`);
  await withMap(page, () => text);
  await open(page);
  await expect(drawing(page).getByRole('button')).toHaveCount(partsIn(text));
  expect(await trouble(page)).toEqual([]);
  text = text.replace('## Reader\n', '## Returns and reservations correspondence\nWrites the letters about what is late or waiting.\n- place: middle, module, in Lending\n- to Loans: what is late\n\n## Reader\n');
  await newData(page);
  await expect(block(page, 'Returns and reservations correspondence')).toBeVisible();
  expect(await trouble(page)).toEqual([]);
  expect(await sideways(page)).toBe(0);
});

// Which column and which row each block is in, whatever the room between them.
const spots = async (page) => {
  const all = (await layout(page)).map((line) => /^(.*) (-?\d+),(-?\d+)$/.exec(line).slice(1));
  const ranks = (side) => {
    const at = [...new Set(all.map((a) => Number(a[side])))].sort((a, b) => a - b);
    return (a) => at.indexOf(Number(a[side]));
  };
  const [x, y] = [ranks(1), ranks(2)];
  return Object.fromEntries(all.map((a) => [a[0], `${x(a)},${y(a)}`]));
};

test('a small change in the map leaves the other blocks where they are, also after a reload', async ({ page }) => {
  let extra = '';
  await withMap(page, () => readMap('large-map.md').replace('## Reader\n', `${extra}## Reader\n`));
  await open(page);
  await expect(block(page, 'Desk')).toBeVisible();
  // Narrow it is a list: there the others keep their order.
  const others = async () => {
    const { 'Study room': added, ...rest } = await spots(page);
    return narrow(page) ? Object.keys(rest) : rest;
  };
  const before = await others();
  extra = '## Study room\nA room to read in.\n- place: middle\n- to Website: a free hour\n\n';
  await newData(page);
  await expect(block(page, 'Study room')).toBeVisible();
  expect(await others()).toEqual(before);
  const grown = await spots(page);
  await page.reload();
  await expect(block(page, 'Study room')).toBeVisible();
  expect(await spots(page)).toEqual(grown);
  // Without what was kept, the same map is drawn another way. Narrow, the list keeps the order of the map anyway.
  if (narrow(page)) return;
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(block(page, 'Study room')).toBeVisible();
  expect(await spots(page)).not.toEqual(grown);
});

test('in dark mode the five views are dark and their words can be read', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  for (const name of VIEWS) {
    await choose(page, name);
    const words = name === IO ? view(page, IO).getByRole('heading', { name: 'Goes in' })
      : await drawing(page).isVisible() ? block(page, 'Checkout').locator('strong') : view(page, name).getByRole('heading').first();
    const { ratio, behind } = await contrast(words);
    expect(behind, name).toBeLessThan(0.2);
    expect(ratio, name).toBeGreaterThan(4.5);
  }
});

// "Show" behind a line takes you to it (AB-354): wide to its two parts, narrow to the text about it.
for (const [with_, press] of [['a click', (page, show) => show.click()], ['the keyboard', (page, show) => enterOn(page, show)]]) {
  test(`with ${with_}, "Show" behind the last line brings the line into view`, async ({ page }) => {
    await open(page);
    await page.getByText(/^All \d+ lines in words$/).click();
    const show = page.getByRole('button', { name: /^Show the line from / }).last();
    await show.scrollIntoViewIfNeeded();
    const [, from, to] = /from (.+) to (.+) in the drawing/.exec(await show.textContent());
    const panel = page.locator('.s-panel');
    await press(page, show);
    const title = panel.getByRole('heading');
    await expect(title).toBeFocused();
    if (narrow(page)) await expect(panel).toBeInViewport({ ratio: 1 });
    else for (const name of [from, to]) await expect(block(page, name)).toBeInViewport({ ratio: 1 });
    // The keyboard is at the text: Tab goes on from there.
    await page.keyboard.press('Tab');
    await expect(panel.getByRole('button', { name: from, exact: true })).toBeFocused();
    expect(await sideways(page)).toBe(0);
  });
}

// While the sentence about a merge shows, the page scrolls in its body and ends above that sentence.
test('"Show" also brings you there while the sentence about a merge shows, and jumps with less motion asked', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  // The sentence as a merge says it, without merging: the tests of both widths share one demo.
  await page.evaluate(async () => (await import('/merged.js')).sayMerged('demo', 'DEMO-1 was merged'));
  await page.evaluate(() => { location.hash = '#/demo/specs?view=made'; });
  await expect(page.locator('#merged')).toBeVisible();
  await page.getByText(/^All \d+ lines in words$/).click();
  const show = page.getByRole('button', { name: /^Show the line from / }).last();
  // At the top of the screen, so the drawing above it is out of view.
  await show.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(page.locator('#merged')).toBeVisible();
  // A jump is there at once, in the same turn as the click; a slide would not have started.
  const [before, at] = await show.evaluate((el) => {
    const was = document.body.scrollTop;
    el.click();
    return [was, document.body.scrollTop];
  });
  expect(at).toBeLessThan(before);
  await expect(page.locator('#merged')).toBeVisible();
  const heading = page.locator('.s-panel').getByRole('heading');
  await expect(heading).toBeInViewport({ ratio: 1 });
  const under = await page.locator('#merged').evaluate((el) => el.getBoundingClientRect().top);
  expect(await heading.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThan(under);
});
