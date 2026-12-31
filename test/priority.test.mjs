// The one epic that goes first (AB-209): the choice on this computer, and which cards it puts first. The cards come from the
// board's own `buildBoard`, from invented tickets.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildBoard } from '../src/board.mjs';
import { endedEpic, endedText, isFinished, markPriority, priorityEpic, readPriority, removePriority, setPriority } from '../src/priority.mjs';
import { issue } from './demo.mjs';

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
  t.after(() => rm(root, { recursive: true, force: true }));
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
