// The brief of an epic (AB-198): the link in its lane and in its tickets, the panel it opens, and a brief whose line "Epic:" was
// forgotten. Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildBoard, withFoundEpics } from '../src/board.mjs';
import { readPlans } from '../src/start.mjs';
import { statusText, testerWaiting } from '../src/team.mjs';
import { removeTempDir } from './temp-dir.mjs';

/* Just enough of a page for the panel: its scripts listen at the top of the file. */
const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const at = { id, open: false, innerHTML: '', textContent: '', scrollTop: 0, style: {}, dataset: {}, addEventListener() {}, showModal: () => (at.open = true), close: () => (at.open = false), classList: { toggle() {} }, contains: () => false, querySelector: () => null, querySelectorAll: () => [], focus() {} };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null };
globalThis.location = { hash: '' };
globalThis.history = { pushState() {} };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.ResizeObserver = class { observe() {} disconnect() {} };

const { boardViewHtml } = await import('../public/board-view.js');
const { renderPanel } = await import('../public/panel.js');

const issue = (number, title, more = {}) => ({ number, title, body: '', labels: [], state: 'OPEN', url: `https://github.com/example/shop/issues/${number}`, updatedAt: '2026-07-01T10:00:00Z', ...more });
const closed = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-07-01T10:00:00Z' };
const epic = (number, numbers) => issue(number, `SHOP · Epic ${number}`, { labels: ['epic'], body: `## Tickets\n\n${numbers.map((n) => `- [ ] #${n}`).join('\n')}` });
const brief = (slug, more = {}) => ({ slug, name: slug, status: 'approved', epic: null, body: '## What it is\n\n- A shop.\n', path: `data/shop/briefs/${slug}.md`, files: [], updatedAt: '2026-07-01T10:00:00Z', ...more });
const plan = (slug, ...keys) => ({ slug, body: '# Plan', tickets: keys.length, keys });
const build = ({ issues, briefs = [], plans = [] }) => buildBoard({ repo: 'example/shop', issues, prs: [], sessions: [], reports: {}, briefs, plans });

const page = (board, briefs) => ({ id: 'shop', name: 'Shop', repo: 'example/shop', ...board, briefs: withFoundEpics(briefs, board.forgotten), plans: [], chats: [], choices: [], requests: [], problems: [], notices: [], docs: [] });
const here = { project: 'shop', view: 'board' };
const lanes = (d) => Object.fromEntries(boardViewHtml(d, here, { now: Date.parse('2026-07-02T10:00:00Z') }).split('<div class="lane">').slice(1).map((html) => [/<h3>(.*?)<\/h3>/.exec(html)[1], html]));

test('the lane of an epic with a brief has the link, also with every ticket done, and one without a brief has none', () => {
  const issues = [epic(10, [1]), epic(20, [2]), epic(30, [3]), issue(1, 'SHOP-1 · Cart'), issue(2, 'SHOP-2 · Pay', closed), issue(3, 'SHOP-3 · Mail'), issue(4, 'SHOP-4 · Loose')];
  const briefs = [brief('cart', { epic: 10 }), brief('pay', { epic: 20 })];
  const all = lanes(page(build({ issues, briefs }), briefs));
  const link = (slug) => `href="#/shop/board/brief-${slug}"`;
  assert.ok(all['SHOP · Epic 10'].includes(link('cart')));
  assert.ok(all['SHOP · Epic 20'].includes(link('pay')), 'also with every ticket done');
  assert.doesNotMatch(all['SHOP · Epic 30'], /epic-brief/);
  assert.doesNotMatch(all['Not in an epic'], /epic-brief/);
  // Outside the summary, so a click on it folds nothing.
  assert.match(all['SHOP · Epic 10'], /<\/summary><\/details><a class="epic-brief"/);
});

test('two briefs of one epic each have their own link, with their name', () => {
  const issues = [epic(10, [1]), issue(1, 'SHOP-1 · Cart')];
  const briefs = [brief('cart', { epic: 10 }), brief('later', { epic: 10 })];
  const lane = lanes(page(build({ issues, briefs }), briefs))['SHOP · Epic 10'];
  assert.match(lane, /brief-cart"[^>]*>Brief: cart<\/a><a [^>]*brief-later"[^>]*>Brief: later<\/a>/);
});

test('the name of a brief is made safe in the link and in its panel', () => {
  const issues = [epic(10, [1]), issue(1, 'SHOP-1 · Cart')];
  const briefs = [brief('cart', { epic: 10, name: '"><img src=x onerror=alert(1)>' })];
  const d = page(build({ issues, briefs }), briefs);
  renderPanel(d, { ...here, item: 'brief-cart' });
  for (const html of [lanes(d)['SHOP · Epic 10'], element('panel').innerHTML]) {
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&quot;&gt;&lt;img/);
  }
});

test('an opened ticket names its epic with the same link, and its link opens the brief', () => {
  const issues = [epic(10, [1]), issue(1, 'SHOP-1 · Cart')];
  const briefs = [brief('cart', { epic: 10, name: 'Cart' })];
  const d = page(build({ issues, briefs }), briefs);
  renderPanel(d, { ...here, item: '1' });
  assert.match(element('panel').innerHTML, /<p class="of-epic">Epic: SHOP · Epic 10 <a class="epic-brief" href="#\/shop\/board\/brief-cart"/);
  // The brief has no card: the panel is made from the brief itself, with what Home shows of it.
  assert.equal(d.cards.some((c) => c.id === 'brief-cart'), false);
  renderPanel(d, { ...here, item: 'brief-cart' });
  assert.match(element('panel').innerHTML, /<h2 id="panel-title">Cart<\/h2>[\s\S]*class="brief">[\s\S]*A shop\./);
  assert.ok(element('panel').open);
});

test('a brief with a forgotten epic leaves the column Brief and gets the epic of its tickets', () => {
  const issues = [epic(10, [1, 2]), issue(1, 'SHOP-1 · Cart'), issue(2, 'SHOP-2 · Pay', closed)];
  const briefs = [brief('cart')];
  const board = build({ issues, briefs, plans: [plan('cart', 'SHOP-1', 'SHOP-2')] });
  assert.equal(board.cards.some((c) => c.column === 'brief'), false);
  assert.deepEqual(withFoundEpics(briefs, board.forgotten).map((b) => b.epic), [10]);
  assert.ok(lanes(page(board, briefs))['SHOP · Epic 10'].includes('brief-cart'));
  // What goes by the epic of a brief finds it too.
  assert.ok(testerWaiting({ project: 'shop', cards: board.cards.map((c) => ({ ...c, column: 'done', movedAt: '2099-01-01T10:00:00Z', pr: { number: 9, state: 'MERGED', mergedAt: '2099-01-01T10:00:00Z' } })), briefs: withFoundEpics(briefs, board.forgotten), plans: [plan('cart', 'SHOP-1', 'SHOP-2')] }).length);
});

test('the board guesses no epic: tickets in two epics or in none leave the brief where it is', () => {
  const issues = [epic(10, [1]), epic(20, [2]), issue(1, 'SHOP-1 · Cart'), issue(2, 'SHOP-2 · Pay'), issue(3, 'SHOP-3 · Loose')];
  for (const keys of [['SHOP-1', 'SHOP-2'], ['SHOP-3'], ['SHOP-1', 'SHOP-3']]) {
    const briefs = [brief('cart')];
    const board = build({ issues, briefs, plans: [plan('cart', ...keys)] });
    assert.ok(board.cards.some((c) => c.id === 'brief-cart'), keys.join());
    assert.equal(board.forgotten[0].epic, null, keys.join());
    assert.equal(withFoundEpics(briefs, board.forgotten)[0].epic, null);
  }
});

test('nothing is found for a draft, for a brief that has its epic, or before the tickets are there', () => {
  const issues = [epic(10, [1]), issue(1, 'SHOP-1 · Cart')];
  const found = (b, ...keys) => build({ issues, briefs: [b], plans: [plan('cart', ...keys)] }).forgotten;
  assert.deepEqual(found(brief('cart', { status: 'draft' }), 'SHOP-1'), []);
  assert.deepEqual(found(brief('cart', { epic: 20 }), 'SHOP-1'), []);
  assert.deepEqual(found(brief('cart'), 'SHOP-9'), []);
  // A dropped ticket says nothing about the epic.
  const dropped = [...issues, issue(2, 'SHOP-2 · Pay', { ...closed, stateReason: 'NOT_PLANNED' })];
  assert.equal(build({ issues: dropped, briefs: [brief('cart')], plans: [plan('cart', 'SHOP-1', 'SHOP-2')] }).forgotten[0].epic, 10);
});

test('the keys of a plan come from the headings of its ticket files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brief-of-epic-'));
  try {
    const dir = join(root, 'data', 'shop', 'plans', 'cart');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'plan.md'), '# Plan: Cart');
    await writeFile(join(dir, '01-cart.md'), '# SHOP-1 · Cart\n\nText.');
    await writeFile(join(dir, '02-pay.md'), '\uFEFF# SHOP-2 · Pay\n');
    await writeFile(join(dir, '03-note.md'), 'No heading.');
    const [p] = await readPlans(root, 'shop');
    assert.deepEqual([p.keys.sort(), p.tickets], [['SHOP-1', 'SHOP-2'], 3]);
    // A ticket that can't be read (here a folder) could be in any epic: then no key counts.
    await mkdir(join(dir, '04-mail.md'));
    assert.deepEqual((await readPlans(root, 'shop'))[0].keys, []);
  } finally {
    await removeTempDir(root);
  }
});

test('status names the brief with the forgotten epic and the line to write, or says why it stays', () => {
  const columns = [{ id: 'brief', title: 'Brief' }];
  const said = (issues, keys) => {
    const board = build({ issues, briefs: [brief('cart', { name: 'Cart' })], plans: [plan('cart', ...keys)] });
    return statusText({ name: 'Shop', ...board, columns });
  };
  const issues = [epic(10, [1]), epic(20, [2]), issue(1, 'SHOP-1 · Cart'), issue(2, 'SHOP-2 · Pay'), issue(3, 'SHOP-3 · Loose')];
  assert.match(said(issues, ['SHOP-1']), /- Cart: all its tickets are in epic #10\. Write the line "Epic: #10" in data\/shop\/briefs\/cart\.md/);
  assert.match(said(issues, ['SHOP-1', 'SHOP-2']), /- Cart: its tickets are in epics #10 and #20, so the board guesses nothing/);
  assert.match(said(issues, ['SHOP-3']), /- Cart: its tickets are in no epic, so/);
  assert.match(said(issues, ['SHOP-1', 'SHOP-3']), /- Cart: some of its tickets are in epic #10 and others in none, so/);
  assert.doesNotMatch(said(issues, ['SHOP-9']), /has no line/);
  // With its tickets there, it is not also said that it has none yet.
  assert.doesNotMatch(said(issues, ['SHOP-1', 'SHOP-2']), /it has no tickets yet/);
  assert.match(said(issues, ['SHOP-9']), /it has no tickets yet/);
});
