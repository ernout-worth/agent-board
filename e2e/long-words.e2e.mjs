// A long word never pushes the page sideways: on every screen of the demo at 390 wide, a word that fits nowhere is
// put in every piece of text, and nothing may stick out. The one rule for it is in public/style.css.
import { expect, test } from '@playwright/test';
import { tabsOf } from '../public/tabs.js';
import { VIEWS } from '../public/specs-views.js';
import { sideways } from './specs-help.mjs';

/** 70 characters without a place to break of their own. Invented. */
const LONG = 'Lantern'.repeat(10);
const TABS = '#projects, #tabs, #subtabs';

/** The words on buttons, marks and tabs, and the numbers, that are cut over two lines. Asked before any long word is in. */
const cut = (page) => page.evaluate((tabs) => {
  const found = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const whole = node.parentElement.closest(`${tabs}, button, .button, .tag, .turn-when, .lvl b`);
    // A drawn box is a button too, and its words are names from the map: those break as all text does.
    const words = whole && !whole.matches('.d-box, .d-name, .opt') ? /\S+/g : /\d+([.,:]\d+)*/g;
    for (const { 0: word, index } of node.data.matchAll(words)) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const tops = new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top)));
      // A word with a hyphen or a slash may break there.
      if (tops.size > 1 && !/[-/—]/.test(word)) found.push(`${word} in ${node.parentElement.tagName}.${node.parentElement.className}`);
    }
  }
  return found;
}, TABS);

/** Puts the long word behind every piece of text, and says what then sticks out of the window or of the panel. */
const sticksOut = (page) => page.evaluate(({ long, tabs }) => {
  for (const fold of document.querySelectorAll('details')) fold.open = true;
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node);
  let count = 0;
  for (const node of texts) {
    const parent = node.parentElement;
    // Numbers stay as they are, and so does what has no room of its own for words: a list to pick from, a drawing.
    if (!/\p{L}/u.test(node.data) || parent.closest(`script, style, select, textarea, .visually-hidden, ${tabs}`)) continue;
    if (parent.closest('svg') && !parent.closest('foreignObject')) continue;
    // Words of the board itself that are kept whole: a button or a mark that never wraps or never shrinks, a time, a level.
    const own = parent.closest('button, .button, .tag');
    if (own && (getComputedStyle(own).whiteSpace === 'nowrap' || getComputedStyle(own).flexShrink === '0')) continue;
    if (parent.closest('.turn-when, .lvl b, .sync a, .filter label, .dmn, .phase, table.kinds')) continue;
    node.data = `${node.data} ${long}`;
    count += 1;
  }
  const out = [];
  const width = document.documentElement.clientWidth;
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${[...e.classList].map((c) => `.${c}`).join('')}`;
  /** Inside a box that scrolls or cuts by itself nothing reaches the window. The page and the panel do not count. */
  const boxed = (e) => {
    for (let at = e; at && !at.matches('body, dialog'); at = at.parentElement) if (getComputedStyle(at).overflowX !== 'visible') return true;
    return false;
  };
  for (const node of texts) {
    const parent = node.parentElement;
    if (boxed(parent) || parent.closest('.visually-hidden, svg')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const panel = parent.closest('dialog')?.getBoundingClientRect();
    const right = Math.max(0, ...[...range.getClientRects()].map((r) => r.right));
    if (right > Math.min(width, panel?.right ?? width) + 0.5) out.push(`${name(parent.parentElement)} > ${name(parent)} by ${Math.round(right - width)}: ${node.data.slice(0, 30)}`);
  }
  for (const box of [document.documentElement, ...document.querySelectorAll('dialog[open]')]) {
    if (box.scrollWidth > box.clientWidth) out.push(`${name(box)} scrolls sideways by ${box.scrollWidth - box.clientWidth}`);
  }
  return { count, out: [...new Set(out)] };
}, { long: LONG, tabs: TABS });

/** One ticket of each kind of panel: opening them all would take minutes. */
const kinds = (cards) => [...new Map(cards.map((c) => [[c.column, c.fix?.kind, Boolean(c.pr), Boolean(c.report), Boolean(c.securityReport), Boolean(c.bundle), Boolean(c.fixMessage)].join(), c])).values()];

test('a word that fits nowhere breaks, on every screen of the demo, in a ticket, a decision and a part', async ({ page, request }, info) => {
  test.skip(info.project.name !== 'narrow', 'only at 390 wide');
  test.setTimeout(180_000);
  const data = await (await request.get('/api/projects/demo')).json();
  const screens = [
    'overview',
    // From the table of tabs, so a new screen is in here by itself.
    ...tabsOf(data).flatMap((tab) => tab.screens.map((s) => `demo/${s.id}`)),
    ...VIEWS.map(([view]) => `demo/specs?view=${view}`),
    // A part, a decision, a design and a brief that is opened, and a ticket of each kind.
    'demo/specs/checkout',
    'demo/adr/0001-use-email-for-sign-in.md',
    'demo/designs/checkout',
    'demo/home/brief-returns',
    // Two projects that are still being set up: their Home shows the steps.
    'library/home',
    'planner/home',
    ...kinds(data.cards).map((card) => `demo/board/${encodeURIComponent(card.id)}`),
  ];
  const found = [];
  for (const screen of [...screens, 'guide.html']) {
    const own = await page.context().newPage();
    await own.goto(screen.endsWith('.html') ? `/${screen}` : `/#/${screen}`);
    await own.waitForLoadState('networkidle');
    await expect(own.locator(screen.endsWith('.html') ? '#guide > *' : '#view > *').first()).toBeAttached();
    if (/^demo\/(board|home)\//.test(screen)) await expect(own.locator('dialog[open]'), screen).toBeVisible();
    found.push(...(await cut(own)).map((line) => `${screen} cut: ${line}`));
    const { count, out } = await sticksOut(own);
    expect(count, `${screen} has text`).toBeGreaterThan(0);
    found.push(...out.map((line) => `${screen}: ${line}`));
    await own.close();
  }
  expect(found).toEqual([]);
});

/** The words in `selector` that are cut over two lines. */
const split = (page, selector) => page.locator(selector).first().evaluate((element) => {
  const found = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest('select')) continue;
    for (const { 0: word, index } of node.data.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      if (new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top))).size > 1) found.push(word);
    }
  }
  return found;
});

// A box may get narrower than a word, so a short word next to a long text could be cut where nothing is too long for it.
test('a short word next to a long text stays whole', async ({ page }, info) => {
  test.skip(info.project.name !== 'narrow', 'only at 390 wide');
  const SENTENCE = 'and then the board said what it could not read from there today '.repeat(3);
  const open = async (screen) => {
    await page.goto(`/#/demo/${screen}`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#view > *').first()).toBeAttached();
  };

  await open('home');
  await page.locator('#sync').evaluate((e, text) => (e.textContent = text), SENTENCE);
  expect(await split(page, '.sync a'), 'the link to the guide').toEqual([]);

  await open('board');
  // The list takes the width of its longest choice, as with a long name of an epic.
  await page.locator('#epic').evaluate((list, text) => list.add(new Option(text, 'long', true, true)), SENTENCE);
  expect(await split(page, '.filter label'), 'the word before the filter').toEqual([]);

  await open('adr');
  const group = page.locator('.docs-group > summary').first();
  await group.evaluate((summary, text) => {
    summary.querySelector('h2').textContent = text;
    summary.querySelector('.count').textContent = '12';
  }, SENTENCE);
  expect(await split(page, '.docs-group > summary .count'), 'the number behind a group').toEqual([]);

  // The demo has no file with a table of decisions, so one is drawn as public/diagrams.js does.
  await page.locator('#view').evaluate((view) => {
    const cells = '<th scope="col">Delivery window</th>'.repeat(9);
    view.innerHTML = `<div class="table dmn"><table><thead><tr>${cells}</tr></thead></table></div>`;
  });
  expect(await split(page, '.dmn'), 'the words in a table of decisions').toEqual([]);
  expect(await page.locator('.dmn').evaluate((box) => box.scrollWidth > box.clientWidth), 'the table scrolls in its box').toBe(true);
  expect(await sideways(page)).toBe(0);
});

// Words that a box is a little too narrow for without any long text: a step of a project that is being set up, and
// the table of findings on a phone that is narrower still.
test('the steps of a new project and the table of findings keep their words whole', async ({ page }, info) => {
  test.skip(info.project.name !== 'narrow', 'only on a phone');
  const cutAt = async (screen, selector, width) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/#/${screen}`);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.querySelectorAll('details').forEach((fold) => (fold.open = true)));
    await expect(page.locator(selector).first()).toBeVisible();
    return split(page, selector);
  };
  for (const project of ['library', 'planner']) {
    for (const width of [390, 320]) expect(await cutAt(`${project}/home`, '.phase', width), `the steps of ${project} at ${width}`).toEqual([]);
  }
  for (const width of [360, 320]) expect(await cutAt('lantern/team', 'table.kinds', width), `the findings at ${width}`).toEqual([]);
});
