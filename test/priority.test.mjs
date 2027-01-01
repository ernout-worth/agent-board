// The one epic that goes first (AB-209): the choice on this computer, and which cards it puts first. The cards come from the
// board's own `buildBoard`, from invented tickets.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildBoard } from '../src/board.mjs';
import { placeCards, sequenceOf } from '../src/merge-order.mjs';
import { statusText } from '../src/team.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { runWatch } from './ports.mjs';
import { board } from './board-on-fake.mjs';
import { issue as ghIssue } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';
import './no-github.mjs';
import { priorityButtonHtml, waitingOf } from '../public/decision.js';
import { blocksHtml, epicsHtml, freeHtml, teamHtml } from '../public/home-blocks.js';
import { endedEpic, endedText, isFinished, markPriority, noteEnd, priorityEpic, priorityRequests, readPriority, recordEnd, tellPriority, removePriority, setPriority, takesPriority } from '../src/priority.mjs';
import { issue, pull } from './demo.mjs';

// The pages are not here: just enough for home.js and board-view.js to be read.
globalThis.document = { getElementById: () => ({ addEventListener() {}, querySelectorAll: () => [], focus() {} }) };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.location = { hash: '' };
const { homeHtml, priorityEndedHtml } = await import('../public/home.js');
const { boardViewHtml } = await import('../public/board-view.js');

const closed = { state: 'CLOSED', stateReason: 'COMPLETED' };
const ticket = (n, waitsFor = [], over = {}) => issue(n, `AB-${n} · Thing ${n}`, { body: waitsFor.length ? `**Depends on:** ${waitsFor.map((x) => `#${x}`).join(', ')}` : '', ...over });
const epic = (n, name, lists, over = {}) => issue(n, name, { labels: ['epic'], body: ['## Stories', ...lists.map((x) => `- [ ] #${x}`)].join('\n'), ...over });
const boardOf = (issues) => buildBoard({ repo: 'example/demo', issues, prs: [], sessions: [], reports: {} });

// Orders waits for 2, which waits for 3, which waits for 4: 3 and 4 belong to other epics or to none.
const shop = () => [
  epic(100, 'Orders', [1, 2, 6]),
  epic(200, 'Invented payments', [3, 5]),
  ticket(1, [2]),
  ticket(2, [3]),
  ticket(3, [4]),
  ticket(4),
  ticket(5),
  ticket(6, [5], closed),
];
const at = { epic: 100, at: '2026-01-02T00:00:00.000Z' };
const marks = (cards) => Object.fromEntries(cards.filter((c) => c.priority).map((c) => [c.number, c.priority]));

test('the open tickets of the epic have priority, and every open ticket one of them waits for, also through a third one', () => {
  const cards = markPriority(boardOf(shop()), at);
  assert.deepEqual(marks(cards), {
    1: 'Priority',
    2: 'Priority',
    3: 'Priority: Orders waits for this',
    4: 'Priority: Orders waits for this',
  });
  // 5 is only waited for by 6, which is done, and a done ticket has none itself.
  assert.equal(cards.find((c) => c.number === 6).column, 'done');
});

test('a ticket in the epic by its label counts too, as in the lanes of Board', () => {
  const cards = markPriority(boardOf([...shop(), ticket(7, [], { labels: ['build', 'epic:100'] })]), at);
  assert.equal(marks(cards)[7], 'Priority');
});

test('a ticket that the epic lists counts too, also when its card sits in another epic', () => {
  const cards = markPriority(boardOf([epic(100, 'Orders', [1]), epic(200, 'Invented payments', [1]), ticket(1)]), { epic: 200 });
  assert.equal(cards.find((c) => c.number === 1).epic, 100, 'the card sits in the first epic that lists it');
  assert.deepEqual(marks(cards), { 1: 'Priority' });
});

test('tickets that wait for each other in a circle give an answer, each once', () => {
  const cards = markPriority(boardOf([epic(100, 'Orders', [1]), ticket(1, [2]), ticket(2, [3]), ticket(3, [1])]), at);
  assert.deepEqual(marks(cards), { 1: 'Priority', 2: 'Priority: Orders waits for this', 3: 'Priority: Orders waits for this' });
});

test('a finished ticket that is waited for passes nothing on', () => {
  const cards = markPriority(boardOf([epic(100, 'Orders', [1]), ticket(1, [2]), ticket(2, [3], closed), ticket(3)]), at);
  assert.deepEqual(marks(cards), { 1: 'Priority' });
});

test('without a choice, or with an epic that is closed or gone, no card is touched', () => {
  for (const [why, choice, issues] of [
    ['no choice', null, shop()],
    ['gone', { epic: 900 }, shop()],
    ['not an epic', { epic: 1 }, shop()],
    ['closed', at, [epic(100, 'Orders', [1], closed), ticket(1)]],
  ]) {
    const board = boardOf(issues);
    const before = JSON.stringify(board.cards);
    assert.equal(JSON.stringify(markPriority(board, choice)), before, why);
    assert.equal(priorityEpic(board, choice), null, why);
  }
});

test('the choice ends when all tickets of the epic are done, also of a closed epic', () => {
  const done = [ticket(1, [], closed), ticket(2, [], closed)];
  for (const over of [{}, closed]) {
    const board = boardOf([epic(100, 'Orders', [1, 2], over), ...done]);
    assert.equal(endedEpic(board, at)?.number, 100);
    assert.equal(priorityEpic(board, at), null);
    assert.equal(endedText(endedEpic(board, at)), 'Orders is finished. No epic has priority now.');
  }
  assert.equal(endedEpic(boardOf([epic(100, 'Orders', [1, 2]), ticket(1, [], closed), ticket(2)]), at), null, 'one is open');
  assert.equal(endedEpic(boardOf(shop()), null), null, 'no choice');
  // A board that could not be read holds no epic: that ends nothing.
  assert.equal(endedEpic(boardOf([]), at), null);
  assert.equal(endedEpic(boardOf([epic(100, 'Orders', [])]), at), null, 'an epic without tickets is not finished');
});

test('a listed ticket without a card counts by what GitHub says of it, and a listed epic is no ticket', () => {
  const withOpen = { number: 100, state: 'OPEN', groups: [{ items: [{ number: null, ref: 'example/other#1', state: 'OPEN' }, { number: null, ref: 'example/other#2', state: 'CLOSED' }] }] };
  assert.equal(isFinished({ cards: [], epics: [withOpen] }, withOpen), false);
  const board = boardOf([epic(100, 'Orders', [1, 200]), epic(200, 'Invented payments', [3]), ticket(1, [], closed), ticket(3)]);
  assert.equal(isFinished(board, board.epics.find((e) => e.number === 100)), true);
});

const tempRoot = async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'priority-'));
  t.after(() => removeTempDir(root));
  return root;
};
const stored = async (root) => JSON.parse(await readFile(join(root, 'data', 'shop', 'priority.json'), 'utf8'));

test('a choice is saved, replaced by the next one and removed', async (t) => {
  const root = await tempRoot(t);
  const board = boardOf(shop());
  assert.deepEqual(await readPriority(root, 'shop'), { choice: null, notices: [] });
  await setPriority(root, 'shop', board, 100, new Date(at.at));
  assert.deepEqual(await stored(root), at);
  await setPriority(root, 'shop', board, 200, new Date(at.at));
  assert.deepEqual((await readPriority(root, 'shop')).choice, { epic: 200, at: at.at });
  assert.equal(await removePriority(root, 'shop'), true);
  assert.deepEqual(await readPriority(root, 'shop'), { choice: null, notices: [] });
  assert.equal(await removePriority(root, 'shop'), false);
});

test('an unknown, closed or finished epic is refused, and nothing is written', async (t) => {
  const root = await tempRoot(t);
  const board = boardOf([...shop(), epic(300, 'Old idea', [8], closed), ticket(8), epic(400, 'Invented mail', [9]), ticket(9, [], closed)]);
  await setPriority(root, 'shop', board, 100, new Date(at.at));
  await assert.rejects(setPriority(root, 'shop', board, 900), /not an epic/);
  await assert.rejects(setPriority(root, 'shop', board, 1), /not an epic/);
  await assert.rejects(setPriority(root, 'shop', board, 300), /Old idea is closed/);
  await assert.rejects(setPriority(root, 'shop', board, 400), /Invented mail is finished/);
  assert.deepEqual(await stored(root), at);
});

test('a broken file gives no priority and is named, and a new choice replaces it', async (t) => {
  const root = await tempRoot(t);
  const file = join(root, 'data', 'shop', 'priority.json');
  await mkdir(join(root, 'data', 'shop'), { recursive: true });
  for (const text of ['{ not json', '{}', '{ "epic": "100" }', '{ "epic": 0 }', 'null']) {
    await writeFile(file, text);
    const { choice, notices } = await readPriority(root, 'shop');
    assert.equal(choice, null, text);
    assert.deepEqual(notices, ['The choice of priority in data/shop/priority.json can’t be read, so no epic has priority.'], text);
  }
  await setPriority(root, 'shop', boardOf(shop()), 100);
  assert.equal((await readPriority(root, 'shop')).choice.epic, 100);
});

/* The board that the pages get. */

const built = (priority, issues = shop()) => buildBoard({ repo: 'example/demo', issues, prs: [], sessions: [], reports: {}, priority });

test('a board that is built with a choice marks the cards, names the epic and says which epics take the button', () => {
  const board = built(at);
  assert.deepEqual(board.priority, { epic: 100, name: 'Orders' });
  assert.equal(marks(board.cards)[3], 'Priority: Orders waits for this');
  assert.deepEqual(board.epics.map((e) => [e.number, e.takesPriority]), [[100, true], [200, true]]);
});

test('without a choice the board has no mark, no priority and the cards in the order of now', () => {
  const board = built(null);
  assert.equal(board.priority, null);
  assert.equal(board.priorityEnded, undefined);
  assert.deepEqual(marks(board.cards), {});
  assert.deepEqual(board.cards.map((c) => c.number), built(undefined).cards.map((c) => c.number));
});

test('a ticket built together carries its mark also where its mate names it', () => {
  const pr = pull(11, 'Both', { closes: [1, 5] });
  const board = buildBoard({ repo: 'example/demo', issues: shop(), prs: [pr], sessions: [], reports: {}, priority: { epic: 200 } });
  const five = board.cards.find((c) => c.number === 5);
  const one = board.cards.find((c) => c.number === 1);
  assert.deepEqual(one.together.map((t) => t.priority), ['Priority'], 'the mate of 1 is 5');
  assert.equal(one.priority, undefined, 'only the ticket itself carries the word');
  assert.equal(five.priority, 'Priority');
});

test('an epic that only lists epics, is finished or is closed takes no priority', async (t) => {
  const issues = [epic(100, 'All of it', [200]), epic(200, 'Invented payments', [1]), ticket(1), epic(300, 'Done', [2]), ticket(2, [], closed), epic(400, 'Old', [3], closed), ticket(3)];
  const board = boardOf(issues);
  assert.deepEqual(board.epics.filter((e) => takesPriority(board, e)).map((e) => e.number), [200]);
  await assert.rejects(setPriority(await tempRoot(t), 'shop', board, 100), /All of it has no tickets of its own/);
});

test('a choice that ended gives no priority, also when a ticket is opened again, and the end is kept until it is removed', async (t) => {
  const done = [epic(100, 'Orders', [1]), ticket(1, [], closed)];
  assert.deepEqual(built(at, done).priorityEnded, { epic: 100, text: 'Orders is finished. No epic has priority now.' });
  const root = await tempRoot(t);
  await mkdir(join(root, 'data', 'shop'), { recursive: true });
  await recordEnd(root, 'shop', at, { name: 'Orders' }, new Date(at.at));
  const { choice } = await readPriority(root, 'shop');
  assert.deepEqual(choice, { ...at, ended: { name: 'Orders', at: at.at } });
  const again = built(choice, [epic(100, 'Orders', [1]), ticket(1)]);
  assert.equal(again.priority, null);
  assert.deepEqual(marks(again.cards), {});
  assert.equal(again.priorityEnded.text, 'Orders is finished. No epic has priority now.');
  await removePriority(root, 'shop');
  assert.equal((await readPriority(root, 'shop')).choice, null);
});

/* The orders. */

const item = (pr, over = {}) => ({ pr, ref: `AB-${pr}`, tickets: [pr], waiting: [], since: pr, ...over });

test('in the one sequence what has priority goes before what holds up the most, and the order of the lead and advice win', () => {
  const items = [item(1, { waiting: [8, 9] }), item(2), item(3, { priority: true })];
  assert.deepEqual(sequenceOf({ items }), [3, 1, 2]);
  // 2 has to be merged before the one with priority, so it goes along to the front.
  assert.deepEqual(sequenceOf({ items, orders: [{ prs: [2, 3], reason: 'x' }] }), [2, 3, 1]);
  assert.deepEqual(sequenceOf({ items, waits: [{ pr: 3, on: 1 }] }), [1, 3, 2]);
  assert.deepEqual(sequenceOf({ items: items.map((i) => ({ ...i, priority: false })) }), [1, 2, 3]);
});

const open = (number) => ({ number, state: 'OPEN' });
const review = (number, over = {}) => ({ id: String(number), number, key: `AB-${number}`, name: `Thing ${number}`, column: 'review', pr: open(number + 10), dependsOn: [], waitsOn: [], together: [], ...over });

test('a pull request has priority as soon as one of its tickets has', () => {
  const both = { number: 30, state: 'OPEN' };
  const cards = [review(1, { heldUpBy: [7, 8] }), review(2, { pr: both }), review(3, { pr: both, priority: 'Priority' })];
  placeCards(cards);
  assert.deepEqual(cards.map((c) => c.place), [1, 0, 0]);
});

test('"Waiting for you" puts choices first, then the reviews with priority, then those that hold up the most', () => {
  const d = { choices: [{ n: 1 }], chats: [], briefs: [], specQuestions: 0, cards: [review(1, { holdsUp: 3 }), review(2), review(3, { priority: 'Priority' })] };
  const rows = (cards) => waitingOf({ ...d, cards }).map((x) => x.card?.number ?? 'choice');
  assert.deepEqual(rows(d.cards), ['choice', 3, 1, 2]);
  assert.deepEqual(rows(d.cards.map((c) => ({ ...c, priority: undefined }))), ['choice', 1, 2, 3]);
});

const ready = (number, over = {}) => review(number, { column: 'ready', pr: null, ...over });

test('"Good to start next" puts priority first and says why', () => {
  const d = { id: 'shop', cards: [ready(1, { holdsUp: 2 }), ready(2), ready(3, { priority: 'Priority: Orders waits for this' })] };
  const html = freeHtml(d);
  assert.deepEqual([...html.matchAll(/AB-(\d)</g)].map((m) => m[1]), ['3', '1', '2']);
  assert.match(html, /Thing 3 <span class="tag priority">Priority: Orders waits for this<\/span>/);
  assert.equal(html.split('tag priority').length, 2);
});

const page = (over = {}) => ({
  id: 'shop', columns: [{ id: 'ready', title: 'Ready', hint: '' }, { id: 'done', title: 'Done', hint: '' }], briefs: [], chats: [], choices: [], specQuestions: 0,
  epics: [{ number: 100, name: 'Orders', body: '', state: 'OPEN', takesPriority: true, groups: [{ items: [{ number: 1 }] }] }, { number: 200, name: 'Invented payments', body: '', state: 'OPEN', takesPriority: true, groups: [{ items: [{ number: 2 }] }] }],
  cards: [ready(1, { epic: 100, sessions: [] }), ready(2, { epic: 200, sessions: [] })],
  ...over,
});
const lanesOn = (d) => [...boardViewHtml(d, { project: 'shop', view: 'board' }).matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1]);
const chosenPage = () => page({ priority: { epic: 200, name: 'Invented payments' }, cards: [ready(1, { epic: 100, sessions: [] }), ready(2, { epic: 200, sessions: [], priority: 'Priority' })] });

test('the lane of the epic with priority is the first one, and its ticket says so', () => {
  assert.deepEqual(lanesOn(page()), ['Orders', 'Invented payments']);
  assert.deepEqual(lanesOn(chosenPage()), ['Invented payments', 'Orders']);
  for (const folds of [{}, { 'board/cards': true }]) {
    const [, first, second] = boardViewHtml(chosenPage(), { project: 'shop', view: 'board' }, { folds }).split('<div class="lane">');
    assert.match(first, /class="tag priority">Priority<\/span>[^]*class="(?:card|name|key)/);
    assert.match(first.slice(first.indexOf('class="row"')), /tag priority/, 'on the ticket itself, not only at the head of the lane');
    assert.doesNotMatch(second, /tag priority/);
  }
});

test('an epic has its button on Home and at the head of its lane; the chosen one says "Priority" with "Remove"', () => {
  for (const html of [epicsHtml(chosenPage(), { project: 'shop' }), boardViewHtml(chosenPage(), { project: 'shop', view: 'board' })]) {
    assert.match(html, /data-priority-give="100">Give priority<span class="visually-hidden"> to Orders</);
    assert.match(html, /<span class="tag priority">Priority<\/span> <button[^>]*data-priority-remove="200">Remove</);
  }
  const without = page({ epics: page().epics.map((e) => ({ ...e, takesPriority: undefined })) });
  assert.doesNotMatch(epicsHtml(without, { project: 'shop' }) + boardViewHtml(without, { project: 'shop', view: 'board' }), /data-priority/);
});

test('while another epic has priority the button asks first, and a refusal is said at its epic', () => {
  const d = chosenPage();
  const [orders] = d.epics;
  assert.match(priorityButtonHtml(d, orders, { asking: 'shop/100' }), /Give Orders priority instead of Invented payments\?[^]*data-priority-yes="100"[^]*data-priority-no="100"/);
  assert.doesNotMatch(priorityButtonHtml(d, orders, { asking: 'other/100' }), /instead of/);
  assert.doesNotMatch(priorityButtonHtml(page(), orders, { asking: 'shop/100' }), /instead of/);
  assert.match(priorityButtonHtml(d, orders, { failed: { at: 'shop/100', why: 'Orders is <closed>.' } }), /role="alert">Orders is &lt;closed&gt;\./);
  assert.match(blocksHtml(d, { project: 'shop' }, { waiting: '', priorityUi: { asking: 'shop/100' } }), /instead of/);
});

test('Home says that the epic with priority is finished, with a button to put it away', () => {
  const d = { ...page(), name: 'Shop', repo: 'example/shop', plans: [], priorityEnded: { epic: 100, text: 'Orders is finished. No epic has priority now.' } };
  const html = homeHtml(d, { project: 'shop', view: 'home' });
  assert.match(html, /Orders is finished\. No epic has priority now\.<\/span><button[^>]*id="priority-seen" data-priority-seen="100">OK</);
  // Why "OK" did nothing is said in the line itself: a finished epic has no button that could.
  assert.match(priorityEndedHtml(d, { failed: { at: 'shop/100', why: 'No answer.' } }), /role="alert">No answer\./);
  assert.doesNotMatch(priorityEndedHtml(d, { failed: { at: 'shop/200', why: 'No answer.' } }), /role="alert"/);
  assert.doesNotMatch(homeHtml({ ...d, priorityEnded: undefined }, { project: 'shop', view: 'home' }), /data-priority-seen/);
});

test('a ticket without a key says it too in "With the team"', () => {
  const card = review(7, { key: null, column: 'building', priority: 'Priority', turn: { who: 'coder', line: 'writing it', since: null } });
  assert.match(teamHtml(page({ cards: [card] })), /class="key">#7<\/span> Thing 7 <span class="tag priority">Priority<\/span>/);
});

test('a choice made since the board was read is not written over with the end of the old one', async (t) => {
  const root = await tempRoot(t);
  const board = { priorityEnded: {}, epics: [{ number: 100, name: 'Orders' }, { number: 200, name: 'Invented payments' }] };
  const read = await setPriority(root, 'shop', boardOf(shop()), 100, new Date('2026-01-02T00:00:00Z'));
  await setPriority(root, 'shop', boardOf(shop()), 200);
  await noteEnd(root, 'shop', board, read);
  const { choice } = await readPriority(root, 'shop');
  assert.deepEqual([choice.epic, choice.ended], [200, undefined]);
  // The same epic given again is a new choice too.
  await setPriority(root, 'shop', boardOf(shop()), 100);
  await noteEnd(root, 'shop', board, read);
  assert.equal((await readPriority(root, 'shop')).choice.ended, undefined);
});

/* What the lead hears. */

test('the lead is told a new choice once, and again when it is gone', async (t) => {
  const root = await tempRoot(t);
  const asked = async () => (await priorityRequests(root, 'shop')).requests;
  assert.deepEqual(await asked(), []);
  await setPriority(root, 'shop', boardOf(shop()), 100);
  const [first] = await asked();
  assert.deepEqual([first.kind, first.epic, first.after], ['priority', 100, 'node team.mjs priority-told shop 100']);
  assert.match(first.message, /epic #100 priority/);
  await tellPriority(root, 'shop', 100);
  assert.deepEqual(await asked(), []);
  await recordEnd(root, 'shop', at, { name: 'Orders' });
  assert.equal((await asked())[0].after, 'node team.mjs priority-told shop none');
  await tellPriority(root, 'shop', null);
  await removePriority(root, 'shop');
  assert.deepEqual(await asked(), []);
});

test('a choice that can not be read is named, and is not told as gone', async (t) => {
  const root = await tempRoot(t);
  await tellPriority(root, 'shop', 100);
  await writeFile(join(root, 'data', 'shop', 'priority.json'), '{ half');
  const { requests, notices } = await priorityRequests(root, 'shop');
  assert.deepEqual(requests, []);
  assert.match(notices[0], /can’t be read/);
});

test('`status` names the epic with priority in its first lines and starts "Can start now" with its tickets', () => {
  const plain = (number, over = {}) => ready(number, { unblocks: [], sessions: [], ...over });
  const cards = [plain(1, { unblocks: [{ id: '4' }] }), plain(2, { priority: 'Priority' }), plain(3, { priority: 'Priority', waitsOn: [{ number: 9, key: 'AB-9' }] }), plain(4, { column: 'building', priority: 'Priority: Orders waits for this' }), plain(5, { column: 'done', priority: 'Priority' })];
  const said = (more) => statusText({ name: 'Shop', cards, columns: [{ id: 'ready', title: 'Ready' }], ...more });
  const text = said({ priority: { epic: 100, name: 'Orders' } });
  assert.match(text.split('## ')[0], /Priority: epic #100 Orders\. Can start 1, being made 1, waiting 1 \(for AB-9\)\./);
  assert.match(text, /## Can start now\n- AB-2[^\n]*\. Priority\n- AB-1/);
  assert.doesNotMatch(said({}), /Priority: epic/);
});

test('`watch` gives the choice once, until `priority-told`', async (t) => {
  const b = await board(t, { start: { issues: [], prs: [] } });
  const dir = join(b.dir, 'data', 'p');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'priority.json'), JSON.stringify(at));
  const watch = async (timeout) => {
    try {
      return JSON.parse((await runWatch(['p'], { cwd: b.dir, env: b.env, timeout })).stdout);
    } catch (e) {
      if (e.killed) return null;
      throw e;
    }
  };
  const given = await watch(60_000);
  assert.deepEqual(given?.map((g) => [g.kind, g.epic]), [['priority', 100]]);
  await promisify(execFile)(process.execPath, ['team.mjs', ...given[0].after.split(' ').slice(2)], { cwd: b.dir, env: b.env, timeout: 30_000 });
  assert.equal(await watch(4000), null);
  await assert.rejects(promisify(execFile)(process.execPath, ['team.mjs', 'priority-told', 'p', 'soon'], { cwd: b.dir, env: b.env, timeout: 30_000 }), /as printed/);
});

test('`status` writes down that a choice ended, also when no page was open', async (t) => {
  const done = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-01-02T00:00:00Z' };
  const b = await board(t, { start: { issues: [ghEpic(300, [3]), ghIssue(3, done)], prs: [] } });
  const dir = join(b.dir, 'data', 'p');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'priority.json'), JSON.stringify({ epic: 300, at: at.at }));
  await promisify(execFile)(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env, timeout: 60_000 });
  assert.equal(JSON.parse(await readFile(join(dir, 'priority.json'), 'utf8')).ended?.name, 'Epic 300');
});

/* The server's route, on a board of its own. */

const ghEpic = (number, list, more = {}) => ghIssue(number, { title: `Epic ${number}`, body: `## Tickets\n\n${list.map((n) => `- [ ] #${n}`).join('\n')}`, labels: { nodes: [{ name: 'epic' }] }, ...more });

test('an old reading of GitHub ends no choice', async (t) => {
  const done = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-01-02T00:00:00Z' };
  const b = await board(t, { start: { issues: [ghEpic(300, [3]), ghIssue(3, done)], prs: [] }, refreshSeconds: 1 });
  await b.get();
  await b.fake.set({ down: true });
  // The choice only comes once the reading is old: a good one may write the end down.
  let page = await b.get();
  for (let i = 0; i < 40 && !page.asOf; i++) page = await new Promise((next) => setTimeout(next, 250)).then(() => b.get());
  assert.ok(page.asOf, 'the board shows an older reading');
  const file = join(b.dir, 'data', 'p', 'priority.json');
  await mkdir(join(b.dir, 'data', 'p'), { recursive: true });
  await writeFile(file, JSON.stringify({ epic: 300, at: at.at }));
  page = await b.get();
  assert.ok(page.priorityEnded, 'and that reading says all its tickets are done');
  assert.equal(JSON.parse(await readFile(file, 'utf8')).ended, undefined);
});

test('the board gives, replaces and removes priority, refuses what can’t have it, and keeps the end until "OK"', async (t) => {
  const done = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-01-02T00:00:00Z' };
  const b = await board(t, { start: { issues: [ghEpic(100, [1]), ghIssue(1), ghEpic(200, [2]), ghIssue(2), ghEpic(300, [3]), ghIssue(3, done)], prs: [] }, refreshSeconds: 1 });
  const file = join(b.dir, 'data', 'p', 'priority.json');
  const saved = async () => JSON.parse(await readFile(file, 'utf8'));

  assert.equal((await b.post('priority', { epic: 100 })).status, 200);
  assert.equal((await saved()).epic, 100);
  assert.deepEqual((await b.get()).priority, { epic: 100, name: 'Epic 100' });
  assert.equal((await b.post('priority', { epic: 200 })).status, 200);
  assert.equal((await saved()).epic, 200);
  for (const [epic, why] of [[900, /not an epic/], [300, /Epic 300 is finished/], ['100', /not an epic/], [undefined, /not an epic/]]) {
    const { status, text } = await b.post('priority', { epic });
    assert.equal(status, 409, String(epic));
    assert.match(text, why);
  }
  const foreign = await fetch(`${b.base}/api/projects/p/priority`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://example.test' }, body: '{"epic":100}' });
  assert.equal(foreign.status, 403);
  assert.equal((await saved()).epic, 200);
  const { stdout } = await promisify(execFile)(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env, timeout: 60_000 });
  assert.match(stdout, /Priority: epic #200 Epic 200\. Can start 1/);

  assert.equal((await b.post('priority', { epic: null })).status, 200);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  assert.equal((await b.get()).priority, null);

  // A choice whose tickets are all done: the board writes the end down once, and "OK" takes it away.
  await writeFile(file, JSON.stringify({ epic: 300, at: at.at }));
  let page = await b.get();
  for (let i = 0; i < 40 && !page.priorityEnded; i++) page = await new Promise((next) => setTimeout(next, 250)).then(() => b.get());
  assert.equal(page.priorityEnded.text, 'Epic 300 is finished. No epic has priority now.');
  assert.equal((await saved()).ended.name, 'Epic 300');
  await b.post('priority', { epic: null });
  assert.equal((await b.get()).priorityEnded, undefined);
});
