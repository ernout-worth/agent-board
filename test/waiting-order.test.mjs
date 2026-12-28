// What holds up the most comes first under "Waiting for you", and nothing is cut off unseen (AB-200). Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issue, pull } from './demo.mjs';

// Just enough of a page: the elements by their id and what listens on them.
const elements = new Map();
const focused = [];
const element = (id) => {
  if (!elements.has(id)) {
    const at = {
      id, open: false, hidden: true, textContent: '', innerHTML: '', value: '', listeners: {},
      addEventListener: (type, fn) => (at.listeners[type] ??= []).push(fn),
      classList: { toggle() {} }, contains: () => false, querySelector: () => null, querySelectorAll: () => [], focus: () => focused.push(id), getBoundingClientRect: () => ({ top: 0, height: 0 }),
    };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, activeElement: null };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.location = { hash: '' };
globalThis.innerHeight = 800;
globalThis.localStorage = { getItem: () => null, setItem() {} };

const { buildBoard } = await import('../src/board.mjs');
const { overviewOf } = await import('../src/overview.mjs');
const { waitingOf, waitingReviewHtml } = await import('../public/decision.js');
const { homeHtml } = await import('../public/home.js');
const { boardHtml } = await import('../public/board.js');
const { overviewHtml } = await import('../public/overview.js');
const { hooks, state } = await import('../public/shared.js');

const sha = 'a'.repeat(40);
const ticket = (n, waitsFor = [], over = {}) => issue(n, `AB-${n} · Thing ${n}`, { body: waitsFor.length ? `**Depends on:** ${waitsFor.map((x) => `#${x}`).join(', ')}` : '', ...over });
const closed = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-01-01T00:00:00Z' };
/** A pull request with a review, so the tickets it closes are in "Your review". */
const review = (number, closes) => pull(number, `Pull ${number}`, { closes, headSha: sha });

/** `reviews`: pull request number -> the tickets it closes. `since`: the same number -> when its report came in. */
function build(issues, reviews, since = {}) {
  const prs = Object.entries(reviews).map(([n, closes]) => review(Number(n), closes));
  const reports = Object.fromEntries(prs.map((p) => [p.number, { pr: p.number, headSha: sha, createdAt: since[p.number] ?? '2026-01-02T00:00:00Z', summary: 'S', wouldMerge: true, findings: [] }]));
  return buildBoard({ repo: 'example/demo', issues, prs, sessions: [], reports });
}
const page = (board, over = {}) => ({ id: 'demo', name: 'Demo', repo: 'example/demo', ...board, epics: [], briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [], ...over });
const of = (board, n) => board.cards.find((c) => c.number === n);
const order = (d) => waitingOf(d).filter((x) => x.card).map((x) => x.card.number);
const home = (d) => homeHtml(d, { project: d.id, view: 'home', item: null });
/** The part of Home that is "Waiting for you". */
const waiting = (html) => /<section class="t tone you[\s\S]*?<\/section>/.exec(html)[0];
/** The tickets of its rows, by the link of each row. */
const rows = (html) => [...waiting(html).matchAll(/<li class="verdict"><a href="#\/demo\/home\/(\d+)">/g)].map((m) => Number(m[1]));

/** Five tickets with a review. #3 holds up #11 and, through it, #12 and #13. #5 holds up one open ticket, and one that is finished. */
const five = () =>
  build(
    [...[1, 2, 3, 4, 5].map((n) => ticket(n)), ticket(11, [3]), ticket(12, [11]), ticket(13, [12]), ticket(14, [4]), ticket(15, [4]), ticket(16, [5]), ticket(17, [5], closed)],
    { 101: [1], 102: [2], 103: [3], 104: [4], 105: [5] },
  );

test('the ticket that the most open tickets wait for comes first, also through another ticket', () => {
  const board = five();
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => of(board, n).holdsUp), [0, 0, 3, 2, 1]);
  assert.deepEqual(order(page(board)), [3, 4, 5, 1, 2]);
});

test('with the same number the one that waited longest is first, and a choice and a chat stay above the tickets', () => {
  const since = { 101: '2026-01-05T00:00:00Z', 102: '2026-01-03T00:00:00Z', 103: undefined, 104: '2026-01-04T00:00:00Z' };
  const board = build([1, 2, 3, 4].map((n) => ticket(n)), { 101: [1], 102: [2], 103: [3], 104: [4] }, { ...since, 103: '' });
  const d = page(board, { choices: [{ n: 1, at: '2026-01-06T00:00:00Z' }], chats: [{ id: 'local_a', title: 'T' }] });
  assert.deepEqual(order(d), [2, 4, 1, 3], 'a report that does not say when it came in goes last');
  assert.deepEqual(waitingOf(d).slice(0, 2).map((x) => Object.keys(x)[0]), ['choice', 'chat']);
});

test('tickets that wait for each other in a circle give a number, and the board still draws', () => {
  const board = build([ticket(1, [3]), ticket(2, [1]), ticket(3, [2])], { 101: [1] });
  assert.deepEqual([1, 2, 3].map((n) => of(board, n).holdsUp), [2, 2, 2]);
  assert.match(boardHtml(page(board), { project: 'demo', view: 'board', item: null }), /Thing 1/);
});

test('a pull request that closes two tickets holds up what either holds up, each ticket once and its own not', () => {
  const board = build([ticket(1), ticket(2, [1]), ticket(3, [1, 2]), ticket(4, [2]), ticket(5), ticket(6, [5]), ticket(7, [5]), ticket(8, [5])], { 101: [1, 2], 105: [5] });
  assert.equal(of(board, 1).holdsUp, 2, '#3 and #4, not #2 of the bundle');
  assert.equal(of(board, 2).holdsUp, 2);
  assert.deepEqual(order(page(board)), [5, 1], 'the bundle is one row');
});

test('a row says how many tickets wait for it, and nothing when none do', () => {
  const board = five();
  const row = (n) => waitingReviewHtml(of(board, n), '#');
  assert.match(row(5), /<span class="muted holds-up">1 ticket waits for this<\/span>/);
  assert.match(row(3), />3 tickets wait for this</);
  assert.doesNotMatch(row(1), /wait/);
});

const six = () => build([...[1, 2, 3, 4, 5, 6].map((n) => ticket(n)), ticket(11, [6])], Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [100 + n, [n]])));

/** A click on "Show n more" or "Show fewer", as the page's own listeners get it. */
function press(first) {
  const button = { dataset: { waitingMore: String(first) } };
  for (const listen of element('view').listeners.click) listen({ target: { closest: (s) => (s === '[data-waiting-more]' ? button : null) } });
}

test('Home shows four and opens the rest in place, and the list stays open when the page is drawn again', () => {
  const d = page(six());
  state.data = d;
  let drawn = 0;
  hooks.render = () => drawn++;
  const closedList = home(d);
  assert.deepEqual(rows(closedList), [6, 1, 2, 3]);
  assert.match(closedList, /<button type="button" class="quiet" id="waiting-more" data-waiting-more="4" aria-expanded="false">Show 2 more<\/button>/);

  // The keyboard goes to the first row that was opened.
  const list = { children: [0, 1, 2, 3, 4, 5].map((i) => ({ querySelector: () => ({ focus: () => focused.push(`row ${i}`) }) })) };
  element('view').querySelector = (s) => (s === '.you .rows' ? list : null);
  press(4);
  assert.equal(drawn, 1);
  assert.deepEqual(focused.splice(0), ['row 4']);
  const opened = home(d);
  assert.deepEqual(rows(opened), [6, 1, 2, 3, 4, 5]);
  assert.equal(opened.match(/data-home-merge=/g).length, 6, 'every row has its buttons');
  assert.match(opened, /aria-expanded="true">Show fewer</);
  assert.deepEqual(rows(home(page(six()))), [6, 1, 2, 3, 4, 5], 'still open after new data');
  assert.deepEqual(rows(home(page(six(), { id: 'other' }))).length, 0, 'the other project has its own links');
  assert.match(home(page(six(), { id: 'other' })), />Show 2 more</);

  press(4);
  assert.deepEqual(focused.splice(0), ['waiting-more']);
  assert.deepEqual(rows(home(d)), [6, 1, 2, 3]);
});

test('with four tickets there is no button', () => {
  const html = home(page(build([1, 2, 3, 4].map((n) => ticket(n)), { 101: [1], 102: [2], 103: [3], 104: [4] })));
  assert.equal(rows(html).length, 4);
  assert.doesNotMatch(html, /data-waiting-more/);
});

test('Home and Overview give the same order for a project', async () => {
  const d = page(five());
  const o = await overviewOf([{ id: 'demo', name: 'Demo' }], async () => d);
  const there = [...overviewHtml(o).matchAll(/<li class="verdict"><a href="#\/demo\/home\/(\d+)">/g)].map((m) => Number(m[1]));
  assert.deepEqual(there, [3, 4, 5, 1, 2]);
  assert.deepEqual(rows(home(d)), there.slice(0, 4));
  assert.match(overviewHtml(o), />3 tickets wait for this</);
});

test('"Good to start next" counts the same way', () => {
  const d = page(build([ticket(1), ticket(2), ticket(3, [2]), ticket(4, [3])], {}));
  const next = /<h2>Good to start next<\/h2>[\s\S]*?<\/section>/.exec(home(d))[0];
  assert.match(next, /Thing 2<\/a><span class="muted">2 other tickets wait for it<\/span>[\s\S]*Thing 1/);
});

/* ---------- the number of a row, in the ticket (AB-207) ---------- */

const { renderPanel } = await import('../public/panel.js');

/** The "Unblocks" part of the panel of ticket `n`, or ''. */
function unblocks(board, n) {
  const d = page(board);
  const panel = element('panel');
  panel.querySelector = () => null;
  panel.querySelectorAll = () => [];
  panel.showModal = () => (panel.open = true);
  panel.close = () => (panel.open = false);
  state.data = d;
  location.hash = `#/demo/home/${of(board, n).id}`;
  renderPanel(d, { project: 'demo', view: 'home', item: of(board, n).id });
  const at = panel.innerHTML.indexOf('>Unblocks<');
  return at < 0 ? '' : panel.innerHTML.slice(at, panel.innerHTML.indexOf('</section>', at));
}
const named = (html) => [...html.matchAll(/AB-(\d+) · Thing/g)].map((m) => Number(m[1]));
const more = (html) => Number(/and (\d+) more through these/.exec(html)?.[1] ?? 0);

test('the direct tickets and the "more through these" together are the number of the row', () => {
  // #2 and #3 wait for #1, #4 for #2, and #2 for #4: a circle. #5 is finished and waited for #1, and #6 for #5.
  const board = build([ticket(1), ticket(2, [1, 4]), ticket(3, [1]), ticket(4, [2]), ticket(5, [1], closed), ticket(6, [5])], { 101: [1] });
  const html = unblocks(board, 1);
  assert.deepEqual(named(html), [2, 3], 'not the finished one');
  assert.equal(more(html), 1);
  assert.equal(named(html).length + more(html), of(board, 1).holdsUp);
  const row = waitingReviewHtml(of(board, 1), '#');
  assert.match(row, />3 tickets wait for this</);
});

test('for a bundle they count what waits for any of its tickets, and not its own', () => {
  const board = build([ticket(1), ticket(2, [1]), ticket(3, [1]), ticket(4, [2]), ticket(5, [4])], { 101: [1, 2] });
  for (const n of [1, 2]) {
    const html = unblocks(board, n);
    assert.deepEqual(named(html).sort(), [3, 4]);
    assert.equal(more(html), 1);
    assert.equal(named(html).length + more(html), of(board, n).holdsUp);
  }
});

test('with nothing more there is no line', () => {
  const board = build([ticket(1), ticket(2, [1])], { 101: [1] });
  const html = unblocks(board, 1);
  assert.deepEqual(named(html), [2]);
  assert.doesNotMatch(html, /through these/);
});

test('a finished ticket still says what it unblocked', () => {
  const board = build([ticket(1, [], closed), ticket(2, [1], closed)], {});
  assert.deepEqual(named(unblocks(board, 1)), [2]);
});
