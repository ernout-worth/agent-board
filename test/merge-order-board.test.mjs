// The order of the lead on the board (AB-278): the file, the cards, the lists, the command and auto-merge. Everything is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { mayMerge } from '../src/actions.mjs';
import { buildBoard } from '../src/board.mjs';
import { itemsOf, placeCards, readOrders, saveOrders, withOrder } from '../src/merge-order.mjs';
import { setAutoMerge } from '../src/merge-facts.mjs';
import { statusText } from '../src/team.mjs';
import { advicePairs, dependsPairs, holdWaits, waitFor } from '../src/waits.mjs';
import { demoProject, issue, pull, session } from './demo.mjs';
import { ready, running, rounds, until, issue as ghIssue, SHA } from './auto-merge-board.mjs';
import { sleep } from './board-on-fake.mjs';
import { removeTempDir } from './temp-dir.mjs';

globalThis.document = { addEventListener() {}, getElementById: () => ({ addEventListener() {} }), querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { unreadOf, waitingOf, waitingReviewHtml } = await import('../public/decision.js');
const { boardViewHtml } = await import('../public/board-view.js');
const { ticketHtml } = await import('../public/ticket.js');
const { state } = await import('../public/shared.js');

const HEAD = 'a'.repeat(40);
const report = (pr, createdAt = '2026-01-02T10:00:00Z') => ({ pr, headSha: HEAD, model: 'm', createdAt, summary: 'S', conventions: 'None.', checked: [], wouldMerge: true, part: 'Shop', about: ['One.', 'Two.'], verdictLine: 'V', findings: [] });
const ticket = (n, over = {}) => issue(n, `AB-${n} · Thing ${n}`, { body: '**Sensitive:** no', ...over });
/** A session whose last turn has ended. */
const quiet = (s) => ({ work: { turnEdgeAt: s.lastActivityAt, userAt: s.lastActivityAt - 5000 }, ...s });
/** The main branch, with its one check passed. */
const MAIN = { name: 'main', at: '2026-05-01T10:00:00Z', last: null, checks: [{ name: 'test', source: '/', result: 'SUCCESS', url: null }], came: true, usual: [], complete: true };
const { prove } = demoProject();
/** Pull request 50 + n of ticket n, each with its report and reviewer. `more` adds tickets. */
function build({ numbers = [1, 2, 3], more = [] } = {}) {
  const prs = numbers.map((n) => pull(50 + n, `AB-${n} · Thing ${n}`, { closes: [n], headSha: HEAD }));
  const board = buildBoard({
    repo: 'example/demo', issues: [...numbers.map((n) => ticket(n)), ...more], prs, sessions: numbers.map((n) => quiet(session(`r${n}`, `Review of PR #${50 + n}`))),
    reports: Object.fromEntries(numbers.map((n) => [50 + n, report(50 + n)])), securityRole: false,
  });
  // As in the demo: the board took the report of each reviewer itself.
  prove(board.cards);
  return board;
}
const order = (prs, reason = 'Same file') => ({ prs, reason, at: '2030-01-01T00:00:00.000Z' });
const of = (board, n) => board.cards.find((c) => c.number === n);
const page = (board) => ({ id: 'demo', name: 'Demo', repo: 'example/demo', ...board, briefs: [], choices: [], chats: [], plans: [], requests: [], problems: [], notices: [] });
/** The tickets as "Your review" lists them. */
const column = (d) => [...boardViewHtml(d, { project: 'demo', view: 'board' }, { folds: { 'board/cards': true } }).split('aria-label="Your review"')[1].split('</section>')[0].matchAll(/view-transition-name:card-(\d+)/g)].map((m) => Number(m[1]));
const homeOrder = (d) => waitingOf(d).map((x) => x.card.number);

test('Home, "Your review" and status list the same sequence, and each card says why', () => {
  const board = build({ more: [ticket(4, { body: '**Depends on:** #3\n**Sensitive:** no' })] });
  placeCards(board.cards, { orders: [order([53, 51])] });
  const d = page(board);
  // Ticket 3 holds up ticket 4, so it is on top; 51 has to stand behind it although its number is lower.
  assert.deepEqual(homeOrder(d), [3, 1, 2]);
  assert.deepEqual(column(d), [3, 1, 2]);
  const status = statusText({ name: 'Demo', ...d });
  assert.deepEqual([...status.matchAll(/^- AB-(\d) · .*review report is in/gm)].map((m) => Number(m[1])), [3, 1, 2]);
  assert.match(status, /Best before AB-1: Same file\./);
  assert.match(status, /Best after AB-3: Same file\./);
  const html = boardViewHtml(d, { project: 'demo', view: 'board' }, { folds: { 'board/cards': true } });
  assert.equal([...html.matchAll(/merge-order">Best /g)].length, 2);
});

test('the line stands on Home, on the small card and once under a bundle, and not on a finished ticket', () => {
  const lines = (html) => [...html.matchAll(/merge-order">([^<]*)/g)].map((m) => m[1]);
  const compact = (d) => boardViewHtml(d, { project: 'demo', view: 'board' }, { folds: {} });
  const board = build();
  placeCards(board.cards, { orders: [order([53, 51])] });
  assert.match(waitingReviewHtml(of(board, 1), '#'), /merge-order">Best after AB-3: Same file\.</);
  assert.doesNotMatch(waitingReviewHtml(of(board, 2), '#'), /merge-order/);
  assert.deepEqual(lines(compact(page(board))).sort(), ['Best after AB-3: Same file.', 'Best before AB-1: Same file.']);
  of(board, 1).column = 'done';
  assert.deepEqual(lines(boardViewHtml(page(board), { project: 'demo', view: 'board' }, { folds: { 'board/cards': true } })), ['Best before AB-1: Same file.']);

  // One pull request of two tickets: the line is told once, under the two.
  const bundle = buildBoard({
    repo: 'example/demo', issues: [ticket(1), ticket(2), ticket(3)], sessions: [], reports: {}, securityRole: false,
    prs: [pull(51, 'AB-1, AB-2 · Things', { closes: [1, 2], headSha: HEAD }), pull(53, 'AB-3 · Thing 3', { closes: [3], headSha: HEAD })],
  });
  bundle.cards.forEach((c) => (c.column = 'review'));
  placeCards(bundle.cards, { orders: [order([53, 51])] });
  assert.deepEqual(lines(boardViewHtml(page(bundle), { project: 'demo', view: 'board' }, { folds: { 'board/cards': true } })).sort(), ['Best after AB-3: Same file.', 'Best before AB-1 and AB-2: Same file.']);
});

test('without an order "Your review" follows the sequence too, and no card says anything new', () => {
  const board = build({ more: [ticket(4, { body: '**Depends on:** #3\n**Sensitive:** no' })] });
  placeCards(board.cards, { orders: [] });
  assert.deepEqual(column(page(board)), [3, 1, 2]);
  assert.deepEqual(homeOrder(page(board)), [3, 1, 2]);
  assert.ok(board.cards.every((c) => !c.mergeOrder && !c.orderHold));
});

test('one item per open pull request: a bundle is one, a second pull request of a ticket is one of its own, and a merged one none', () => {
  const card = (number, pr, more = {}) => ({ id: `${number}`, number, key: `AB-${number}`, pr: { number: pr, state: 'OPEN' }, otherPrs: [], heldUpBy: [], ...more });
  const items = itemsOf([
    card(2, 7, { report: report(7, '2026-01-01T00:00:00Z'), heldUpBy: [9] }), card(1, 7, { heldUpBy: [8] }),
    card(3, 6, { otherPrs: [{ number: 5, state: 'OPEN' }, { number: 4, state: 'MERGED' }] }),
    card(4, 3, { pr: { number: 3, state: 'MERGED' } }),
  ]);
  assert.deepEqual(items.map((i) => [i.pr, i.ref, i.tickets, i.waiting, i.since]), [
    [7, 'AB-2 and AB-1', [2, 1], [9, 8], Date.parse('2026-01-01T00:00:00Z')],
    [5, 'PR #5', [], [], null],
    [6, 'AB-3', [3], [], null],
  ]);
});

test('the advice to wait places a pull request, also through a ticket without one, and advice that goes round places nothing', () => {
  const board = build({ numbers: [1, 2], more: [ticket(3, { body: '**Depends on:** #2\n**Sensitive:** no' })] });
  const advice = (pr, what) => ({ pr, ticket: 'x', reason: 'r', at: '2026-01-01T00:00:00Z', ...what });
  assert.deepEqual(advicePairs(board.cards, { 51: advice(51, { on: 52 }) }), [{ pr: 51, on: 52 }]);
  assert.deepEqual(advicePairs(board.cards, { 51: advice(51, { issue: 3 }) }), [{ pr: 51, on: 52 }]);
  assert.deepEqual(advicePairs(board.cards, { 51: advice(51, { on: 52 }), 52: advice(52, { on: 51 }) }), []);
  const plain = build({ numbers: [1, 2] });
  placeCards(plain.cards, undefined, { 51: advice(51, { on: 52 }) });
  assert.deepEqual([of(plain, 2).place, of(plain, 1).place], [0, 1]);
  holdWaits(board.cards, { 51: advice(51, { issue: 3 }) });
  placeCards(board.cards, undefined, { 51: advice(51, { issue: 3 }) });
  assert.deepEqual([of(board, 2).place, of(board, 1).place], [0, 1]);
});

test('wait refuses a circle with the orders, and an order never releases an advice', () => {
  const board = build({ more: [ticket(4, { body: '**Depends on:** #3\n**Sensitive:** no' })] });
  const wait = (pr, target, orders) => waitFor({ cards: board.cards, waits: {}, pr, target: of(board, target), reason: 'r', orders });
  assert.equal(wait(51, 2, []).on, 52);
  const message = /By the orders of the lead and the advice to wait, PR #51 has to go before AB-2 \(PR #52\)/;
  assert.throws(() => wait(51, 2, [order([51, 52])]), { message });
  assert.throws(() => wait(51, 2, [order([51, 53, 52])]), { message });
  assert.throws(() => wait(51, 4, [order([51, 53])]), /PR #51 has to go before AB-4/);
  assert.equal(wait(52, 1, [order([51, 52])]).on, 51);
  // A merged one in the middle of an order does not break it.
  assert.throws(() => wait(51, 2, [order([51, 59, 52])]), { message });
  // The pull request on the way waits by its order and by an advice: both are followed.
  const through = (what) => () => waitFor({ cards: board.cards, waits: { 52: { pr: 52, reason: 'r', ...what } }, pr: 51, target: of(board, 2), reason: 'r', orders: [order([51, 52])] });
  assert.throws(through({ on: 53 }), { message });
  assert.throws(through({ issue: 4 }), { message });
  // Advice and order that contradict each other, as a file written by hand can: the advice stays.
  const waits = { 51: { pr: 51, on: 52, ticket: 'AB-2', reason: 'r', at: '2026-01-01T00:00:00Z' } };
  assert.deepEqual(holdWaits(board.cards, waits), []);
  placeCards(board.cards, { orders: [order([51, 52])] }, waits);
  assert.equal(of(board, 1).advisedWait.ref, 'AB-2');
  assert.equal(of(board, 2).orderHold, "The lead's order puts AB-1 first.");
});

test('an order against an open Depends on is refused, and one written later is held with the way out', () => {
  const depends = (n) => ({ body: `**Depends on:** #${n}\n**Sensitive:** no` });
  const dependent = (more) => buildBoard({
    repo: 'example/demo', issues: [ticket(1), ticket(2, depends(1)), ticket(3, depends(4)), ...more], sessions: [], reports: {}, securityRole: false,
    prs: [1, 2, 3].map((n) => pull(50 + n, `AB-${n} · Thing ${n}`, { closes: [n], headSha: HEAD })),
  });
  const tried = (board, prs, orders = []) => () => withOrder({ orders, items: itemsOf(board.cards), waits: dependsPairs(board.cards), prs, reason: 'r' });
  // Ticket 3 depends on 4, which has no pull request and itself depends on 2.
  const board = dependent([ticket(4, depends(2))]);
  assert.throws(tried(board, [52, 51]), { message: /AB-1 before AB-2 before AB-1, .*Depends on/ });
  assert.throws(tried(board, [53, 52]), { message: /AB-2 before AB-3 before AB-2,/ });
  assert.throws(tried(board, [53, 51], [order([51, 52])]), /go round/);
  assert.throws(tried(board, [53, 51]), /AB-1 before AB-2 before AB-3 before AB-1,/);
  assert.equal(tried(board, [51, 53])().orders.length, 1);
  // A dependency that is closed refuses nothing.
  const closed = dependent([ticket(4, { ...depends(2), state: 'CLOSED' })]);
  assert.equal(tried(closed, [53, 52])().orders.length, 1);
  // Also one that was closed while its pull request is still open.
  const early = buildBoard({
    repo: 'example/demo', issues: [ticket(1, { state: 'CLOSED' }), ticket(2, depends(1))], sessions: [], reports: {}, securityRole: false,
    prs: [1, 2].map((n) => pull(50 + n, `AB-${n} · Thing ${n}`, { closes: [n], headSha: HEAD })),
  });
  assert.equal(tried(early, [52, 51])().orders.length, 1);
  placeCards(board.cards, { orders: [order([52, 51])] });
  assert.equal(of(board, 1).orderHold, "The lead's order puts AB-2 first, but that goes round with a Depends on: ask the lead to take the order out.");
});

test('no order ever lets something merge that was held without it', () => {
  const numbers = [1, 2, 3];
  const sequences = [[51, 52], [52, 51], [53, 51], [51, 53], [52, 53], [53, 52], [51, 52, 53], [53, 52, 51], [52, 51, 53], [59, 51], [51, 59, 52]];
  const merging = (placed, waits) => {
    const board = build({ numbers });
    // One that is held without any order: its report would not merge it.
    of(board, 2).report = { ...report(52), wouldMerge: false };
    holdWaits(board.cards, waits);
    if (placed) placeCards(board.cards, placed, waits);
    setAutoMerge(board.cards, { on: true, position: 'ordinary', own: false, specialist: false, fixing: { send: new Map(), attempts: {}, broken: new Set() }, pause: {}, main: MAIN });
    return board.cards.filter((c) => c.column === 'review' && mayMerge(c)).map((c) => c.pr.number);
  };
  for (const waits of [{}, { 53: { pr: 53, on: 51, ticket: 'AB-1', reason: 'r', at: '2026-01-01T00:00:00Z' } }]) {
    const without = merging(null, waits);
    assert.ok(without.length >= 1);
    for (const prs of sequences) {
      for (const placed of [{ orders: [order(prs)] }, { orders: [], broken: true }]) {
        const given = merging(placed, waits);
        assert.ok(given.every((pr) => without.includes(pr)), `${prs} ${placed.broken}: ${given} beyond ${without}`);
      }
    }
  }
  // The later one is held, also when only the earlier one needs the user; after that merge it goes.
  assert.deepEqual(merging({ orders: [order([52, 51])] }, {}), [53]);
  assert.deepEqual(merging({ orders: [order([59, 51])] }, {}), [51, 53]);
});

test('no priority ever lets something merge that was held without it', () => {
  const wait = (pr, on, ref) => ({ pr, on, ticket: ref, reason: 'r', at: '2026-01-01T00:00:00Z' });
  const merging = (priority, placed, waits) => {
    const board = build({ numbers: [1, 2, 3] });
    of(board, 2).report = { ...report(52), wouldMerge: false };
    if (priority) of(board, priority).priority = 'Priority';
    holdWaits(board.cards, waits);
    placeCards(board.cards, placed, waits);
    setAutoMerge(board.cards, { on: true, position: 'ordinary', own: false, specialist: false, fixing: { send: new Map(), attempts: {}, broken: new Set() }, pause: {}, main: MAIN });
    return board.cards.filter((c) => c.column === 'review' && mayMerge(c)).map((c) => c.pr.number).sort();
  };
  const placings = [{ orders: [] }, { orders: [], broken: true }, ...[[51, 53], [53, 51], [52, 51], [51, 52, 53], [53, 52, 51]].map((prs) => ({ orders: [order(prs)] }))];
  // No advice, one, and two that go round.
  for (const waits of [{}, { 53: wait(53, 51, 'AB-1') }, { 53: wait(53, 51, 'AB-1'), 51: wait(51, 53, 'AB-3') }]) {
    for (const placed of placings) {
      const without = merging(0, placed, waits);
      for (const n of [1, 2, 3]) assert.deepEqual(merging(n, placed, waits), without, `${n}: ${JSON.stringify([placed, Object.keys(waits)])}`);
    }
  }
});

test('the orders are kept in one file, and one that can’t be read is named and holds', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'merge-order-'));
  t.after(() => removeTempDir(root));
  assert.deepEqual(await readOrders(root, 'p'), { orders: [], broken: false, notices: [] });
  await saveOrders(root, 'p', [order([1, 2])]);
  assert.deepEqual(await readOrders(root, 'p'), { orders: [order([1, 2])], broken: false, notices: [] });
  const line = 'The order of merging in data/p/merge-order.json can’t be read, so the board merges nothing by itself.';
  await writeFile(join(root, 'data', 'p', 'merge-order.json'), '{');
  assert.deepEqual(await readOrders(root, 'p'), { orders: [], broken: true, notices: [line] });
  // A folder in its place is no missing file.
  await mkdir(join(root, 'data', 'q', 'merge-order.json'), { recursive: true });
  assert.equal((await readOrders(root, 'q')).broken, true);
  // Such a file hides no work of the user.
  assert.equal(unreadOf({ notices: [line] }), null);
});

const titled = (n, over = {}) => ghIssue(n, { title: `T-${n} · Invented`, ...over });
/** Tickets 1 to 3 with pull requests 5 to 7; ticket 4 waits for ticket 3, so pull request 7 holds up the most. */
const three = () => ({ ...ready(5, 6, 7), issues: [titled(1), titled(2), titled(3), titled(4, { body: '**Depends on:** #3\n**Sensitive:** no' })] });
const file = (...orders) => ({ 'merge-order.json': { orders } });
const merged = async (b) => (await b.merges()).map((a) => Number(a[2]));

test('the timer takes the first in the sequence that Home, "Your review" and status show, one after the other', async (t) => {
  const paused = { 'auto-merge/pause.json': { paused: true, changedAt: '2026-06-01T10:00:00.000Z' } };
  const b = await running(t, { start: three(), files: { ...file(order([6, 5])), ...paused } });
  const d = await b.get();
  assert.deepEqual(homeOrder(d), [3, 2, 1]);
  assert.deepEqual(column(d), [3, 2, 1]);
  const { stdout } = await new Promise((done, fail) => execFile(process.execPath, [join(b.dir, 'team.mjs'), 'status', 'p'], { cwd: b.dir, env: b.env }, (e, stdout, stderr) => (e ? fail(new Error(stderr)) : done({ stdout }))));
  assert.deepEqual([...stdout.matchAll(/^- T-(\d) .*review report is in/gm)].map((m) => Number(m[1])), [3, 2, 1]);
  await b.post('pause', { paused: false });
  await until(async () => (await merged(b)).length === 3, 'three merges');
  assert.deepEqual(await merged(b), [7, 6, 5]);
});

test('the advice to wait reaches the sequence of the board', async (t) => {
  const advice = { pr: 5, on: 6, ticket: 'T-2', reason: 'r', at: '2026-06-01T10:00:00.000Z' };
  const b = await running(t, { start: ready(5, 6), auto: {}, files: { 'waits/5.json': advice } });
  assert.deepEqual([(await b.card(6)).place, (await b.card(5)).place], [0, 1]);
});

test('while the earlier one waits for the user the later one is held, and an order that can’t be read holds all', async (t) => {
  const b = await running(t, { start: ready(5, 6), files: file(order([6, 5])), reviewers: [5] });
  await rounds(b);
  assert.deepEqual(await merged(b), []);
  assert.deepEqual((await b.card(5)).autoMerge.blocks, [{ id: 'order', text: "The lead's order puts T-2 first." }]);
  const broken = await running(t, { start: ready(5), files: { 'merge-order.json': '{' } });
  await rounds(broken);
  assert.deepEqual(await merged(broken), []);
  assert.deepEqual((await broken.card()).autoMerge.blocks.map((x) => x.id), ['order']);
  assert.ok((await broken.get()).notices.some((n) => n.startsWith('The order of merging in ')));
});

test('an order that is written while a merge is being looked at holds it: the orders are read again just before', async (t) => {
  const b = await running(t, { start: { ...ready(5, 6), slowPull: 1500 }, reviewers: [5] });
  await until(async () => (await b.fake.calls()).some(({ a }) => a.join(' ').includes('pullRequest(number:$n)')), 'the look before the merge');
  await b.put('merge-order.json', { orders: [order([6, 5])] });
  await sleep(3000);
  await rounds(b);
  assert.deepEqual(await merged(b), []);
});

test('node team.mjs order writes the order down, says what stands in none any more, and takes it away', async (t) => {
  const start = { ...three(), issues: [titled(1), titled(2), titled(3, { body: '**Depends on:** #2\n**Sensitive:** no' })] };
  const b = await running(t, { start, auto: {} });
  const run = (...args) => new Promise((done) => execFile(process.execPath, [join(b.dir, 'team.mjs'), ...args], { cwd: b.dir, env: b.env, timeout: 30_000 }, (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout: stdout.trim(), stderr })));
  const saved = () => readFile(join(b.data, 'merge-order.json'), 'utf8').then((text) => JSON.parse(text).orders.map((o) => o.prs), () => null);
  for (const [args, message] of [
    [['7', '6', 'r'], /T-2 before T-3 before T-2, .*Depends on/], [['5', '9', 'r'], /PR #9 is not an open pull request/], [['5', '5', 'r'], /stands in the order twice/], [['5', 'r'], /at least two/],
    [['5', 'six', 'r'], /Use: node team\.mjs order/], [['5', '6'], /Use: node team\.mjs order/], [['off'], /Use: node team\.mjs order/], [['5', '6', 'off'], /Use: node team\.mjs order/],
  ]) {
    const refused = await run('order', 'p', ...args);
    assert.deepEqual([refused.code, message.test(refused.stderr), await saved()], [1, true, null], `${args}: ${refused.stderr}`);
  }
  assert.equal((await run('order', 'p', '5', '6', '7', 'Same file.')).stdout, 'On the board, the order is T-1 (PR #5), then T-2 (PR #6), then T-3 (PR #7).');
  assert.equal((await run('order', 'p', '6', '5', 'Other way.')).stdout, 'On the board, the order is T-2 (PR #6), then T-1 (PR #5). This takes the place of the order #5, #6, #7: Same file. Now in no order: T-3 (PR #7).');
  assert.deepEqual(await saved(), [[6, 5]]);
  // A circle with the advice to wait, from both sides.
  assert.match((await run('wait', 'p', '6', 'T-1', 'r')).stderr, /has to go before/);
  assert.equal((await run('wait', 'p', '7', 'T-1', 'r')).code, 0);
  assert.match((await run('order', 'p', '7', '5', 'r')).stderr, /would go round/);
  assert.equal((await run('order', 'p', '9', 'off')).stdout, 'PR #9 is in no order.');
  assert.equal((await run('order', 'p', '5', 'off')).stdout, 'PR #5 is out of its order. Now in no order: T-2 (PR #6).');
  assert.deepEqual(await saved(), []);
});

test('the opened ticket shows the order with its reason, and nothing without an order', () => {
  const board = build({ numbers: [1, 2, 3] });
  placeCards(board.cards, { orders: [order([52, 51], 'Same <file>')] });
  const d = page(board);
  state.data = d;
  const panel = (n) => ticketHtml(of(board, n), d, { project: 'demo', view: 'board' });
  assert.match(panel(1), /<p class="merge-order">Best after AB-2: Same &lt;file&gt;\.<\/p>/);
  assert.match(panel(2), /<p class="merge-order">Best before AB-1: Same &lt;file&gt;\.<\/p>/);
  assert.doesNotMatch(panel(3), /merge-order|Best /);
});
