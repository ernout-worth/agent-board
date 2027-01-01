import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitingOf } from '../public/decision.js';

// board.js and app.js's page are not here: just enough to keep what board.js listens to, so a test can click.
const listeners = {};
const stored = new Map();
// board.js listens more than once to some events: a test reaches all of them, as the page does.
const view = { querySelector: () => null, addEventListener: (name, fn) => { const before = listeners[name]; listeners[name] = before ? (e) => { before(e); return fn(e); } : fn; }, querySelectorAll: () => [] };
const onScreen = { focus() {}, getBoundingClientRect: () => ({ top: 0, bottom: 0, height: 0 }), scrollIntoView() {} };
globalThis.document = { getElementById: (id) => (id === 'view' ? view : id === 'merged' ? null : onScreen) };
globalThis.innerHeight = 900;
globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)) };
globalThis.location = { hash: '' };
const windowListeners = {};
globalThis.addEventListener = (name, fn) => (windowListeners[name] = fn);
const { boardViewHtml } = await import('../public/board-view.js');
const { boardHtml } = await import('../public/board.js');
const { spot, state, wantSpot } = await import('../public/shared.js');

const NOW = Date.parse('2026-05-10T12:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 86_400_000).toISOString();
const COLUMNS = ['brief', 'ready', 'building', 'prereview', 'review', 'done'].map((id) => ({ id, title: { prereview: 'Pre-review', review: 'Your review' }[id] ?? id[0].toUpperCase() + id.slice(1), hint: '' }));
const card = (number, column, over = {}) => ({ id: String(number), number, key: `A-${number}`, name: `Ticket ${number}`, column, epic: null, sessions: [], reviewers: [], securitySessions: [], otherPrs: [], waitsOn: [], reviewAnswers: [], outcomes: [], movedAt: daysAgo(0), ...over });
const epic = (number, name, items = []) => ({ number, name, state: 'OPEN', groups: [{ title: '', items: items.map((n) => ({ number: n })) }] });
const project = (over = {}) => ({ id: 'demo', columns: COLUMNS, epics: [], cards: [], briefs: [], chats: [], choices: [], specQuestions: 0, ...over });
const r = { project: 'demo', view: 'board' };
const view_ = (d, over) => boardViewHtml(d, r, { now: NOW, ...over });
/** The keys of the tickets on the page, on a card or a line, in order. */
const keys = (html) => [...html.replace(/<ul class="keep">.*?<\/ul>/g, '').matchAll(/<span class="(?:ref|key)">([^<]*)<\/span>/g)].map((m) => m[1]).sort();
const pressed = (html, id) => new RegExp(`id="${id}"[^>]*aria-pressed="true"`).test(html);

test('"Needs you" shows the cards of waitingOf and no other, and its number is theirs', () => {
  const brief = (slug, status) => ({ slug, status, body: '## Why\n\nx', answers: [] });
  const d = project({
    cards: [card(1, 'review'), card(2, 'ready'), card(3, 'building'), card(4, 'review'), card(5, 'done'), { ...card(6, 'brief'), id: 'brief-x', key: 'B-X' }, { ...card(7, 'brief'), id: 'brief-y', key: 'B-Y' }],
    // The approved brief waits for the lead, so it is not the user's.
    briefs: [brief('x', 'draft'), brief('y', 'approved')],
  });
  const waiting = waitingOf(d).filter((x) => x.card).map((x) => x.card.key).sort();
  assert.deepEqual(waiting, ['A-1', 'A-4', 'B-X']);
  const html = view_(d, { needs: true });
  assert.deepEqual(keys(html), waiting);
  assert.match(html, /Needs you <span class="count">3</);
  assert.match(html, /All tickets <span class="count">7</);
  assert.ok(pressed(html, 'show-needs'));
  assert.ok(pressed(view_(d), 'show-all'));
  assert.equal(keys(view_(d)).length, 7);
});

test('"Needs you" shows every ticket of a bundle, and counts no ticket of it as something else', () => {
  const together = (...numbers) => numbers.map((n) => ({ id: String(n), number: n, key: `A-${n}` }));
  const d = project({ cards: [card(1, 'review', { together: together(2, 3) }), card(2, 'review', { together: together(1, 3) }), card(3, 'review', { together: together(1, 2) }), card(4, 'ready')], choices: [{ n: 1 }] });
  // Home has one row for the three.
  assert.equal(waitingOf(d).filter((x) => x.card).length, 1);
  const html = view_(d, { needs: true });
  assert.deepEqual(keys(html), ['A-1', 'A-2', 'A-3']);
  assert.match(html, /Needs you <span class="count">3</);
  assert.match(html, /1 more thing waits for you that is not a ticket/);
  // The three stand in one group, with one line above them.
  assert.match(html, />Built together · 3 tickets</);
});

test('a card shows the verdict about its pull request, red for an important security finding', () => {
  const red = card(1, 'review', { reportCurrent: true, securityCurrent: true, report: { wouldMerge: true, findings: [] }, securityReport: { findings: [{ severity: 'important', title: 'x' }] } });
  assert.match(view_(project({ cards: [red] })), /verdict-no">Would not merge yet</);
});

test('"Needs you" does not say that nothing needs you when something could not be read', () => {
  const html = view_(project({ cards: [card(1, 'ready')], problems: ['A report could not be read.'] }), { needs: true });
  assert.match(html, /Can’t tell if anything on this board needs you\./);
  assert.doesNotMatch(html, /Nothing on this board/);
});

test('what waits and is no ticket gets one line with the way to Home', () => {
  const cards = [card(1, 'review')];
  const choice = view_(project({ cards, choices: [{ n: 1 }] }), { needs: true });
  assert.match(choice, /1 more thing waits for you that is not a ticket\. <a href="#\/demo\/home">See it on Home<\/a>/);
  const both = view_(project({ cards, choices: [{ n: 1 }], chats: [{ id: 'c' }] }), { needs: true });
  assert.match(both, /2 more things wait for you that are not tickets\./);
  // Break: nothing else waits, or the filter is off.
  assert.doesNotMatch(view_(project({ cards }), { needs: true }), /not a ticket|Home/);
  assert.doesNotMatch(view_(project({ cards, choices: [{ n: 1 }] })), /not a ticket/);
});

test('"Needs you" with nothing waiting says so', () => {
  const html = view_(project({ cards: [card(1, 'ready')] }), { needs: true });
  assert.match(html, /Nothing on this board needs you\./);
  assert.deepEqual(keys(html), []);
});

test('with one column chosen only that column has cards, the line says which, and the hidden tickets of Your review are named', () => {
  const d = project({ cards: [card(1, 'review'), card(2, 'ready'), card(3, 'building'), card(4, 'review')] });
  const html = view_(d, { column: 'ready' });
  assert.deepEqual(keys(html), ['A-2']);
  assert.deepEqual([...html.matchAll(/<section class="cell[^"]*" aria-label="([^"]+)"/g)].map((m) => m[1]), ['Ready']);
  assert.match(html, /Only the column Ready <button [^>]*aria-label="Show all columns"/);
  assert.match(html, /This filter hides 2 tickets that wait for you:<\/strong> A-1, A-4\./);
  assert.match(html, /data-board-hidden="review">Show “Your review”/);
  assert.ok(pressed(html, 'column-ready'));
  // All six headings stay, so another column is one click away.
  assert.equal((html.match(/data-board-column=/g) ?? []).length, 6);
  assert.doesNotMatch(view_(d, { column: 'review' }), /This filter hides/);
});

test('a hidden brief is named by its name', () => {
  const brief = { ...card(6, 'brief'), id: 'brief-x', key: null, number: null, name: 'Returns' };
  const html = view_(project({ cards: [brief, card(2, 'ready')], briefs: [{ slug: 'x', status: 'draft', body: '## Why\n\nx' }] }), { column: 'ready' });
  assert.match(html, /for you:<\/strong> Returns\./);
});

test('a chosen epic that hides a ticket that waits says so too', () => {
  const d = project({ epics: [epic(10, 'One'), epic(11, 'Two')], cards: [card(1, 'review', { epic: 10 }), card(2, 'ready', { epic: 11 })] });
  const html = view_(d, { epic: '11' });
  assert.match(html, /hides 1 ticket that waits for you:<\/strong> A-1\./);
  assert.match(html, /data-board-hidden="review" data-board-clear>/);
});

test('a chosen epic that is closed is named in the list, with the way back to the others, also when the page is loaded again', () => {
  // "Show them on Board" on Designs chooses the epic of a finished design.
  const d = project({ epics: [{ ...epic(10, 'Finished'), state: 'CLOSED' }, epic(11, 'Running')], cards: [card(1, 'done', { epic: 10, movedAt: daysAgo(3) }), card(2, 'review', { epic: 11 })] });
  stored.set('epic:demo', '10');
  state.data = d;
  for (const html of [view_(d, { epic: '10' }), boardHtml(d, r)]) {
    assert.match(html, /<option value="">active epics<\/option><option value="all">all epics \(1 finished\)<\/option><option value="10" selected>Finished<\/option>/);
    assert.match(html, /hides 1 ticket that waits for you:<\/strong> A-2\./);
  }
  stored.delete('epic:demo');
});

test('a total in the head of an epic is a button outside the fold', () => {
  const d = project({ epics: [epic(10, 'One'), epic(11, 'Two')], cards: [card(1, 'ready', { epic: 10 }), card(2, 'ready', { epic: 10 }), card(3, 'ready', { epic: 11 })] });
  const html = view_(d);
  assert.doesNotMatch(html.match(/<summary>.*?<\/summary>/g).join(''), /button/);
  assert.match(html, /<\/details><div class="totals"><button type="button" class="total" id="total-10-ready" data-board-total="ready" data-board-lane="10" aria-pressed="false"><span>2 ready<\/span>/);
});

test('Done lists a ticket of yesterday and folds one of last week under "older"', () => {
  const d = project({ cards: [card(1, 'done', { movedAt: daysAgo(1) }), card(2, 'done', { movedAt: daysAgo(7) }), card(3, 'done', { movedAt: daysAgo(9), pr: { mergedAt: daysAgo(1), checksState: 'pass' } })] });
  const html = view_(d);
  const [listed, older] = html.split('<details class="more"');
  // The third was closed long ago and merged yesterday: it came to Done yesterday.
  assert.deepEqual(keys(listed), ['A-1', 'A-3']);
  assert.deepEqual(keys(older), ['A-2']);
  assert.match(older, /data-fold-id="none\/older"><summary>1 older</);
  assert.match(html, /id="column-done"[^>]*>Done <span class="count">2</);
  assert.match(html, /2 from the last 2 days are listed/);
  // What you opened stays open.
  assert.match(view_(d, { folds: { 'none/older': true } }), /data-fold-id="none\/older" open>/);
});

/* ---------- what board.js keeps ---------- */
const click = (dataset, id = 'x') => listeners.click({ target: { closest: (s) => (s === '[data-fold]' ? null : { id, dataset }) } });
const data = (id) => project({ id, cards: [card(1, 'review'), card(2, 'ready')] });
const draw = (id) => {
  state.data = data(id);
  return boardHtml(state.data, { project: id, view: 'board' });
};
const go = (hash) => {
  location.hash = hash;
  windowListeners.hashchange();
};
/** Comes to the Board from another screen, so nothing of an earlier test is chosen. */
const arrive = () => {
  go('#/demo/home');
  go('#/demo/board');
};
state.projects = [{ id: 'demo' }, { id: 'other' }];

test('the filter of one project is not on in another project', () => {
  go('#/demo/board');
  draw('demo');
  click({ boardShow: 'needs' });
  click({ boardColumn: 'ready' });
  const on = draw('demo');
  assert.ok(pressed(on, 'show-needs') && pressed(on, 'column-ready'));
  go('#/other/board');
  const other = draw('other');
  assert.ok(pressed(other, 'show-all'));
  assert.doesNotMatch(other, /Only the column/);
  // Nor after coming back, also when the other project was never drawn.
  click({ boardShow: 'needs' });
  go('#/demo/board');
  assert.ok(pressed(draw('demo'), 'show-all'));
});

test('a second click, and the cross, bring all columns back', () => {
  go('#/demo/board');
  draw('demo');
  click({ boardColumn: 'ready' });
  click({ boardColumn: 'ready' });
  assert.doesNotMatch(draw('demo'), /Only the column/);
  click({ boardColumn: 'ready' });
  click({ boardAll: 'ready' }, 'all-cross');
  assert.doesNotMatch(draw('demo'), /Only the column/);
});

test('leaving the screen puts both filters off', () => {
  go('#/demo/board');
  draw('demo');
  click({ boardShow: 'needs' });
  click({ boardColumn: 'ready' });
  go('#/demo/board/1');
  assert.ok(pressed(draw('demo'), 'show-needs'), 'a ticket opened on the board is still the board');
  go('#/demo/home');
  go('#/demo/board');
  const back = draw('demo');
  assert.ok(pressed(back, 'show-all'));
  assert.doesNotMatch(back, /Only the column/);
});

test('a total chooses its column and its epic, and a second click lets go of the column', () => {
  const two = project({ epics: [epic(10, 'One'), epic(11, 'Two')], cards: [card(1, 'ready', { epic: 10 }), card(2, 'ready', { epic: 11 }), card(3, 'building', { epic: 11 })] });
  state.data = two;
  arrive();
  const show = () => boardHtml(two, r);
  show();
  click({ boardTotal: 'ready', boardLane: '11' });
  assert.deepEqual(keys(show()), ['A-2']);
  assert.ok(pressed(show(), 'total-11-ready'));
  assert.match(show(), /Only the column Ready of Two </);
  // The epic of a total is not remembered: the browser keeps only what is picked in the list.
  assert.equal(stored.get('epic:demo'), undefined);
  click({ boardTotal: 'ready', boardLane: '11' });
  assert.deepEqual(keys(show()), ['A-1', 'A-2', 'A-3']);
});

test('after a total, the cross shows every epic again, and so does leaving the screen', () => {
  const two = project({ epics: [epic(10, 'One'), epic(11, 'Two')], cards: [card(1, 'ready', { epic: 10 }), card(2, 'ready', { epic: 11 })] });
  state.data = two;
  arrive();
  const show = () => boardHtml(two, r);
  show();
  click({ boardTotal: 'ready', boardLane: '11' });
  click({ boardAll: 'ready' }, 'all-cross');
  assert.deepEqual(keys(show()), ['A-1', 'A-2']);
  click({ boardTotal: 'ready', boardLane: '11' });
  click({ boardColumn: 'ready' });
  assert.deepEqual(keys(show()), ['A-1', 'A-2']);
  click({ boardTotal: 'ready', boardLane: '11' });
  go('#/demo/home');
  arrive();
  assert.deepEqual(keys(show()), ['A-1', 'A-2']);
});

test('the epic picked in the list stays after the cross', () => {
  const two = project({ epics: [epic(10, 'One'), epic(11, 'Two')], cards: [card(1, 'ready', { epic: 10 }), card(2, 'ready', { epic: 11 })] });
  state.data = two;
  arrive();
  const show = () => boardHtml(two, r);
  show();
  listeners.change({ target: { id: 'epic', value: '11' } });
  click({ boardColumn: 'ready' });
  assert.match(show(), /Only the column Ready </);
  click({ boardAll: 'ready' }, 'all-cross');
  assert.deepEqual(keys(show()), ['A-2']);
  stored.delete('epic:demo');
});

test('a total of the tickets in no epic, and the list says so', () => {
  const d = project({ epics: [epic(10, 'One'), epic(11, 'Two')], cards: [card(1, 'ready', { epic: 10 }), card(2, 'ready')] });
  state.data = d;
  arrive();
  boardHtml(d, r);
  click({ boardTotal: 'ready', boardLane: 'none' });
  const html = boardHtml(d, r);
  assert.deepEqual(keys(html), ['A-2']);
  assert.match(html, /<option value="none" selected>not in an epic</);
  assert.match(html, /Only the column Ready, not in an epic </);
});

/** What the button of the "hides" line holds, as the page would hand it to a click. */
const hiddenButton = (html) => {
  const [, column, clear] = html.match(/data-board-hidden="([^"]+)"( data-board-clear)?/);
  return { boardHidden: column, ...(clear ? { boardClear: '' } : {}) };
};

test('the button of the "hides" line shows the hidden tickets, and lets go of the epic that hides them', () => {
  const d = project({ epics: [epic(10, 'One'), epic(11, 'Two')], cards: [card(1, 'review', { epic: 10 }), card(2, 'ready', { epic: 11 })] });
  state.data = d;
  arrive();
  const show = () => boardHtml(d, r);
  show();
  click({ boardColumn: 'ready' });
  click(hiddenButton(show()), 'show-hidden');
  assert.deepEqual(keys(show()), ['A-1']);
  assert.match(show(), /Only the column Your review/);
  click({ boardColumn: 'review' });
  listeners.change({ target: { id: 'epic', value: '11' } });
  click(hiddenButton(show()), 'show-hidden');
  assert.deepEqual(keys(show()), ['A-1']);
  assert.equal(stored.get('epic:demo'), '');
  stored.delete('epic:demo');
});

test('a lane folded while a filter is on stays folded until the filter changes', () => {
  const d = project({ cards: [card(1, 'review')] });
  state.data = d;
  arrive();
  const show = () => boardHtml(d, r);
  const open = /<details data-filter-fold="none" open>/;
  // Folded without a filter: a filter opens it, so what you asked for is in sight.
  stored.set('lanes:demo', '{"none":false}');
  assert.match(show(), /<details data-fold-id="none">/);
  click({ boardShow: 'needs' });
  assert.match(show(), open);
  listeners.toggle({ target: { dataset: { filterFold: 'none' }, open: false } });
  assert.match(show(), /<details data-filter-fold="none">/);
  click({ boardColumn: 'review' });
  assert.match(show(), open);
  stored.delete('lanes:demo');
});

test('with the map unread, "Needs you" says the specs may hold questions too', () => {
  const unread = view_(project({ cards: [card(1, 'review')], mapUnread: 'Forbidden' }), { needs: true });
  assert.match(unread, /The specs could not be read/);
  assert.doesNotMatch(view_(project({ cards: [card(1, 'review')] }), { needs: true }), /could not be read/);
});

test('a link that asks for the column "Your review" opens only that column, a plain link opens all', () => {
  go('#/demo/home');
  // As app.js does on a click on such a link.
  wantSpot({ target: { closest: () => ({ dataset: { wantSpot: 'column-review' }, hash: '#/demo/board' }) } });
  arrive();
  const asked = draw('demo');
  assert.deepEqual(keys(asked), ['A-1']);
  assert.match(asked, /Only the column Your review/);
  spot.id = null; // the page gave the heading the keyboard
  go('#/demo/home');
  arrive();
  const plain = draw('demo');
  assert.deepEqual(keys(plain), ['A-1', 'A-2']);
  assert.doesNotMatch(plain, /Only the column/);
});

/* ---------- the compact view (AB-147) ---------- */
const CARDS = { folds: { 'board/cards': true } };
const lines = (html) => [...html.matchAll(/<li[^>]*><a href="[^"]*" title="[^"]*"><span class="key">[^<]*<\/span>[^<]*<\/a>(?:<span class="marks">.*?<\/span><\/li>|<\/li>)/g)].map((m) => m[0]);
const lineOf = (html, key) => lines(html).find((l) => l.includes(`>${key}<`));
const slimOf = (html, key) => html.match(new RegExp(`<a class="card slim[^"]*" href="[^"]*"><span class="name"><span class="key">${key}</span>.*?</a>`))?.[0];
const pr = (over = {}) => ({ number: 1, url: 'u', state: 'OPEN', checksState: 'pass', ...over });

test('compact gives a line per ticket with key and name, no model or time; "Your review" keeps small cards with the verdict', () => {
  const report = { wouldMerge: true, findings: [{ severity: 'minor', title: 'x', status: 'open' }] };
  const d = project({ cards: [card(1, 'building', { sessions: [{ model: 'claude-sonnet-5-5', lastActivityAt: NOW }] }), card(2, 'review', { reportCurrent: true, report, pr: pr() })] });
  const html = view_(d);
  assert.match(lineOf(html, 'A-1'), /<a href="#\/demo\/board\/1" title="Ticket 1"><span class="key">A-1<\/span> Ticket 1<\/a><\/li>/);
  assert.doesNotMatch(html, /Sonnet|No own session|class="foot"/);
  assert.match(slimOf(html, 'A-2'), /verdict-yes">Would merge<.*1 minor · /);
  assert.equal(lineOf(html, 'A-2'), undefined);
  assert.match(html, /class="board compact"/);
  assert.match(html, /data-title="Building · 1"/);
  // "Cards" is the board as it was.
  const cards = view_(d, CARDS);
  assert.equal(lines(cards).length, 0);
  assert.match(cards, /<span class="ref">A-1<\/span>[\s\S]*?Sonnet 5\.5/);
  assert.doesNotMatch(cards, /class="board compact"|data-title="Building ·/);
  // A column chosen with its heading shows as cards.
  assert.equal(lines(view_(d, { column: 'building' })).length, 0);
  assert.match(view_(d, { column: 'building' }), /<span class="ref">A-1</);
});

test('a line keeps its mark for a conflict, a failing check, what it waits on and what waits for you', () => {
  const d = project({ cards: [
    card(1, 'building', { pr: pr({ mergeable: 'CONFLICTING', baseRefName: 'main' }) }),
    card(2, 'prereview', { pr: pr({ checksState: 'fail' }) }),
    card(3, 'ready', { waitsOn: [{ key: 'A-1' }] }),
    card(4, 'building', { noLead: 'No lead has picked it up' }),
    card(5, 'ready'),
  ] });
  const html = view_(d);
  assert.match(lineOf(html, 'A-1'), /tag open">.*Conflicts with main</);
  assert.match(lineOf(html, 'A-2'), /tag open">.*Checks fail</);
  assert.match(lineOf(html, 'A-3'), /class="is-blocked".*tag later">Waits on A-1</);
  assert.match(lineOf(html, 'A-4'), /tag waits">No lead has picked it up</);
  assert.doesNotMatch(lineOf(html, 'A-5'), /class="marks"/);
});

test('the heading of a closed epic names what waits for you, a conflict, a failing check and what waits on another', () => {
  const d = project({ epics: [epic(10, 'One')], cards: [
    card(1, 'review', { epic: 10, pr: pr({ checksState: 'fail' }) }),
    card(2, 'building', { epic: 10, pr: pr({ mergeable: 'CONFLICTING', baseRefName: 'main' }) }),
    card(3, 'ready', { epic: 10, waitsOn: [{ key: 'A-2' }] }),
    card(4, 'ready', { epic: 10 }),
  ] });
  const keep = view_(d, { folds: { 10: false } }).match(/<ul class="keep">.*?<\/ul>/)[0];
  assert.match(keep, /tag waits">Waits for you<\/span>.*Checks fail<.*<span class="key">A-1<\/span> Ticket 1/);
  assert.match(keep, /Conflicts with main<.*<span class="key">A-2</);
  assert.match(keep, /Waits on A-2<.*<span class="key">A-3</);
  assert.doesNotMatch(keep, /A-4/);
  assert.doesNotMatch(view_(d, CARDS), /class="keep"/);
});

test('without a choice the board is compact; the choice of one project does not change another', () => {
  stored.clear();
  state.data = data('demo');
  arrive();
  const show = (id) => draw(id);
  assert.match(show('demo'), /id="view-compact" data-board-view="compact" aria-pressed="true"/);
  stored.set('lanes:demo', '{"none":false}');
  click({ boardView: 'cards' }, 'view-cards');
  // What was folded is still folded.
  assert.deepEqual(JSON.parse(stored.get('lanes:demo')), { none: false, 'board/cards': true });
  assert.match(show('demo'), /id="view-cards" data-board-view="cards" aria-pressed="true"/);
  go('#/other/board');
  assert.ok(pressed(show('other'), 'view-compact'));
  go('#/demo/board');
  assert.ok(pressed(show('demo'), 'view-cards'));
  click({ boardView: 'compact' }, 'view-compact');
  assert.ok(pressed(show('demo'), 'view-compact'));
  stored.clear();
});

test('a brief is one line with who has the turn', () => {
  const brief = (id, turn) => ({ ...card(1, 'brief'), id, key: null, number: null, name: id, turn, brief: {} });
  const html = view_(project({ cards: [brief('brief-a', { who: 'architect' }), brief('brief-b', { who: 'you', line: 'your turn: 2 open questions' })], briefs: [{ slug: 'a', status: 'approved', body: '' }, { slug: 'b', status: 'draft', body: '## Why\n\nx' }] }));
  const [a, b] = lines(html);
  assert.match(a, /<span class="key">Brief<\/span> brief-a<\/a><span class="marks"><span class="tag turn">With the architect<\/span><\/span>/);
  assert.match(b, /tag waits">Your turn: 2 open questions</);
  // A ticket is on someone's turn too, but its line says only what is in the list.
  const ticket = view_(project({ cards: [card(1, 'ready', { turn: { who: null, line: 'x' } })] }));
  assert.doesNotMatch(lineOf(ticket, 'A-1'), /class="marks"/);
});

/* ---------- the filter Part (AB-153) ---------- */
const MODULES = ['Checkout', 'Cart', 'Mail', 'Accounts'];
const MAP = `# Parts\n\n## Shop\nSells.\n- place: middle\n\n${MODULES.map((m) => `## ${m}\nDoes.\n- place: in Shop, module\n`).join('\n')}`;
const parts = (...names) => ({ parts: names, whole: false, unknown: [] });
const shop = (cards, over = {}) => project({ map: { text: MAP }, cards, ...over });

test('a chosen module shows its tickets, also those of two modules; with "Needs you" only what fits both', () => {
  const d = shop([
    card(1, 'review', { parts: parts('Cart') }), card(2, 'ready', { parts: parts('Checkout', 'Cart') }),
    card(3, 'review', { parts: parts('Mail') }), card(4, 'ready', { parts: parts() }),
  ]);
  const html = view_(d, { part: 'm:Cart' });
  assert.deepEqual(keys(html), ['A-1', 'A-2']);
  assert.match(html, /id="part-filter"/);
  assert.ok(html.indexOf('id="part-filter"') < html.indexOf('id="show-all"'));
  assert.match(html, /<span class="chip">Part: Cart <button/);
  assert.match(html, /id="column-ready"[^>]*>Ready <span class="count">1</);
  const both = view_(d, { part: 'm:Cart', needs: true });
  assert.deepEqual(keys(both), ['A-1']);
  assert.match(both, /Part: Cart, only what needs you/);
  assert.match(view_(d, { part: 'm:Cart', column: 'ready' }), /Part: Cart, only the column Ready/);
});

test('what the part hides and waits for you is counted, and so is a brief that is not shown', () => {
  const brief = { ...card(5, 'brief'), id: 'brief-x', key: 'B-X', number: null };
  const d = shop([card(1, 'review', { parts: parts('Mail') }), card(2, 'ready', { parts: parts('Cart') }), brief], { briefs: [{ slug: 'x', status: 'draft', body: '## Why\n\nx' }] });
  const html = view_(d, { part: 'm:Cart' });
  assert.match(html, /This filter hides 2 tickets that wait for you:<\/strong> A-1, B-X\./);
  // The keyboard goes to the column, not back to the list Part.
  assert.match(html, /data-board-hidden="review" data-part-show="" data-then="column-review">/);
  assert.match(html, /1 brief is not shown\./);
  assert.doesNotMatch(view_(d), /not shown|This filter hides/);
});

test('a line and a card show two tags and how many more', () => {
  const d = shop([card(1, 'ready', { parts: parts('Checkout', 'Cart', 'Mail', 'Accounts') })]);
  for (const html of [lines(view_(d).replace(/<span class="head">/g, ''))[0] ?? view_(d), view_(d, CARDS)]) {
    assert.match(html, /tag part">Checkout<\/span><span class="tag part">Cart<\/span><span class="muted">\+2</);
    assert.doesNotMatch(html, /tag part">Mail/);
  }
});

test('a project without modules has no filter and no tag, and its board is as before', () => {
  const d = project({ cards: [card(1, 'ready'), card(2, 'review')] });
  for (const over of [{}, CARDS]) {
    const without = view_({ ...d, map: { text: '# Parts\n\n## Shop\nSells.\n- place: middle\n' } }, { ...over, part: 'm:Cart' });
    assert.equal(without, view_(d, over));
    assert.doesNotMatch(without, /part-filter|tag part|class="head"/);
  }
});

test('the choice of Context holds on Board, and "Show everything" lets go of the other filters too', () => {
  stored.clear();
  const d = shop([card(1, 'review', { parts: parts('Mail') }), card(2, 'ready', { parts: parts('Cart') })], { id: 'demo' });
  state.data = d;
  arrive();
  stored.set('part:demo', 'm:Cart');
  const show = () => boardHtml(d, r);
  show();
  click({ boardShow: 'needs' });
  assert.match(show(), /Part: Cart, only what needs you/);
  // docs-tab.js hears the same click and empties the choice of the part.
  stored.set('part:demo', '');
  click({ boardEverything: '' }, 'all-everything');
  assert.deepEqual(keys(show()), ['A-1', 'A-2']);
  assert.ok(pressed(show(), 'show-all'));
  stored.clear();
});

test('a small card in "Your review" says that auto-fix sends it back, and why it stays with you', () => {
  const d = project({ cards: [card(1, 'review', { goesBack: true }), card(2, 'review', { autoHeld: 'Auto-fix tried twice' })] });
  assert.match(slimOf(view_(d), 'A-1'), /Goes back to the coder/);
  assert.match(slimOf(view_(d), 'A-2'), /Auto-fix tried twice/);
});

test('a small card in "Your review" keeps its conflict, its failing check and what it waits on', () => {
  const d = project({ cards: [card(1, 'review', { pr: pr({ checksState: 'fail', mergeable: 'CONFLICTING', baseRefName: 'main' }), waitsOn: [{ ref: '#9', key: 'A-9' }] })] });
  const slim = slimOf(view_(d), 'A-1');
  assert.match(slim, /Conflicts with main</);
  assert.match(slim, /Checks fail</);
  assert.match(slim, />Waits on A-9</);
});

test('a line has its whole name for the pointer', () => {
  const d = project({ cards: [card(1, 'ready', { name: 'A "long" name' })] });
  assert.match(view_(d), / title="A &quot;long&quot; name"><span class="key">A-1</);
});

test('"Show everything" lets go of the epic picked in the list, and the line names it until then', () => {
  state.data = shop([card(1, 'ready', { epic: 8, parts: parts('Cart') }), card(2, 'ready', { parts: parts('Cart') })], { id: 'every', epics: [epic(8, 'First release', [1])] });
  stored.set('part:every', 'm:Cart');
  stored.set('epic:every', '8');
  const before = boardHtml(state.data, { ...r, project: 'every' });
  assert.match(before, /<span class="chip">Part: Cart, only First release /);
  assert.deepEqual(keys(before), ['A-1']);
  click({ boardEverything: '' }, 'all-everything');
  assert.equal(stored.get('epic:every'), '');
});

test('the lanes folded while a filter is on open again when another part is chosen', () => {
  const d = shop([card(1, 'ready', { parts: parts('Cart', 'Mail') })], { id: 'folded' });
  stored.set('part:folded', 'm:Cart');
  const draw = () => boardHtml(d, { ...r, project: 'folded' });
  draw();
  listeners.toggle({ target: { dataset: { filterFold: 'none' }, open: false } });
  assert.doesNotMatch(draw(), /data-filter-fold="none" open/);
  stored.set('part:folded', 'm:Mail');
  assert.match(draw(), /data-filter-fold="none" open/);
});

/* "Sensitive" and "Large" after the number (D257). */

const flagged = [
  card(1, 'ready', { sensitive: true }),
  card(2, 'building', { large: true }),
  card(3, 'review', { sensitive: true, large: true }),
  card(4, 'ready', { unsaidMark: true, sensitiveUnsaid: true }),
  card(5, 'ready'),
];
const words = (key, text) => new RegExp(`<span class="(?:ref|key)">${key}<span class="flags"> · ${text}</span></span>`);
const UNSAID = '<span class="tag later">Not clear if sensitive</span>';

for (const [name, folds] of [['Compact', {}], ['Cards', { 'board/cards': true }]]) {
  test(`${name}: the words stand after the number, and the mark on a ticket that does not say it`, () => {
    const html = view_(project({ cards: flagged }), { folds });
    assert.match(html, words('A-1', 'Sensitive'));
    assert.match(html, words('A-2', 'Large'));
    assert.match(html, words('A-3', 'Sensitive · Large'));
    assert.match(html, /<span class="(?:ref|key)">A-5<\/span>/);
    assert.equal(html.split(UNSAID).length, 2);
    // The mark stands with the ticket that does not say it, and with no other.
    assert.match(html.split('<li').find((x) => x.includes('item=4') || x.includes('/4"')) ?? '', /Not clear if sensitive/);
    assert.doesNotMatch(html, /None of the/);
  });
}

test('the lines under a folded group say the words too', () => {
  const d = project({ epics: [epic(9, 'Sign-in', [1])], cards: [card(1, 'review', { epic: 9, sensitive: true, noLead: 'Waits for you' })] });
  assert.match(view_(d, { folds: { 9: false } }), /<ul class="keep">.*A-1<span class="flags"> · Sensitive<\/span>/s);
});

test('when no open ticket says it, one line above the columns says so', () => {
  const one = (n) => view_(project({ cards: [card(1, 'ready', { sensitiveUnsaid: true })], noneSays: n }));
  assert.match(one(15), /<p class="none-line">None of the 15 open tickets says whether it is sensitive, so auto-merge leaves them all to you\.<\/p>/);
  assert.match(one(1), /The one open ticket doesn’t say whether it is sensitive, so auto-merge leaves it to you\./);
  assert.doesNotMatch(one(1), /Not clear if sensitive/);
});

test('the small cards of "Your review", its bundles and a folded group keep the mark', () => {
  const unsaid = { unsaidMark: true, sensitiveUnsaid: true };
  const mates = (...n) => n.map((x) => ({ id: String(x), number: x, key: `A-${x}` }));
  const marked = (cards) => view_(project({ cards })).split('<li').filter((x) => x.includes('card slim') && x.includes(UNSAID)).length;
  assert.equal(marked([card(1, 'review', unsaid)]), 1);
  assert.equal(marked([card(1, 'review', { ...unsaid, together: mates(2) }), card(2, 'review', { together: mates(1) })]), 1);
  // One pull request for both: the small cards share what it says, and each keeps its own mark.
  const pr = { number: 5, state: 'OPEN', url: 'https://github.com/example/demo/pull/5', checksState: 'pass' };
  assert.equal(marked([card(1, 'review', { ...unsaid, pr, together: mates(2) }), card(2, 'review', { pr, together: mates(1) })]), 1);
  const folded = project({ epics: [epic(9, 'Sign-in', [1])], cards: [card(1, 'review', { epic: 9, noLead: 'Waits for you', ...unsaid })] });
  assert.match(view_(folded, { folds: { 9: false } }).match(/<ul class="keep">.*?<\/ul>/s)[0], /Not clear if sensitive/);
});

/* Finished epics (AB-339), chosen in the list of epics (AB-344). */

/** The choices of the list of epics, as [value, text, chosen]; null when there is no list. */
const list = (html) => {
  const found = /<select id="epic">(.*?)<\/select>/.exec(html);
  return found && [...found[1].matchAll(/<option value="([^"]*)"( selected)?>([^<]*)</g)].map((m) => [m[1], m[3], Boolean(m[2])]);
};
const lanesIn = (html) => [...html.matchAll(/<div class="lane"><details [^=]+="([^"]+)"( open)?>/g)].map((m) => `${m[1]}${m[2] ? ' open' : ''}`);
const old = (number, over = {}) => card(number, 'done', { movedAt: daysAgo(3), ...over });
/** Epic 10 is finished, epic 11 has work. */
const withFinished = (cards = [old(1, { epic: 10 }), old(2, { epic: 10, movedAt: daysAgo(30) })]) => project({ epics: [epic(10, 'Long done'), epic(11, 'At work')], cards: [...cards, card(3, 'building', { epic: 11 })] });
/** The first two choices, with "active epics" or "all epics" chosen, or neither while an epic is. */
const first = (chosen) => [['', 'active epics', chosen === ''], ['all', 'all epics (1 finished)', chosen === 'all']];

test('with a finished epic "active epics" is chosen at first, and an epic whose last ticket was done three days ago is not drawn', () => {
  const html = view_(withFinished());
  assert.deepEqual(lanesIn(html), ['11 open']);
  assert.deepEqual(list(html), [...first(''), ['10', 'Long done', false], ['11', 'At work', false]]);
  // The count of Done stays what it was: nothing of the last two days.
  assert.match(html, /id="column-done"[^>]*>Done <span class="count">0</);
});

test('an epic with a ticket finished yesterday, or one in Ready, is drawn, and there is no "active epics"', () => {
  // Without that ticket it is off the board.
  assert.deepEqual(lanesIn(view_(withFinished([old(1, { epic: 10 })]))), ['11 open']);
  for (const other of [card(2, 'done', { epic: 10, movedAt: daysAgo(1) }), card(2, 'ready', { epic: 10 }), card(2, 'ready', { epic: 10, movedAt: daysAgo(9) })]) {
    const html = view_(withFinished([old(1, { epic: 10 }), other]));
    assert.ok(lanesIn(html).some((l) => l.startsWith('10')), other.column);
    assert.deepEqual(list(html)[0], ['', 'all epics', true]);
    assert.equal(list(html).some(([value]) => value === 'all'), false);
  }
});

test('with "all epics" the finished epics stand last and closed', () => {
  // The epic with the merge of yesterday only has finished tickets too, and comes before the long finished one.
  const d = project({ epics: [epic(10, 'Long done'), epic(11, 'Just done')], cards: [old(1, { epic: 10 }), card(2, 'done', { epic: 11, movedAt: daysAgo(1) }), card(3, 'done')] });
  const html = view_(d, { epic: 'all' });
  assert.deepEqual(lanesIn(html), ['11 open', 'none open', '10']);
  assert.deepEqual(list(html).slice(0, 2), first('all'));
});

test('the list stands at the top, with the other filters, in Compact and in Cards', () => {
  for (const folds of [{}, { 'board/cards': true }]) {
    const [tools, board] = view_(withFinished(), { folds }).split('<div class="board');
    assert.ok(list(tools), JSON.stringify(folds));
    assert.equal(list(board), null);
  }
});

test('with one active and one finished epic the list is there, also when only one epic is left to choose', () => {
  const d = withFinished();
  d.epics[0].state = 'CLOSED';
  assert.deepEqual(list(view_(d)), [...first(''), ['11', 'At work', false]]);
});

test('a listed ticket of another repository that is open keeps the epic on the board', () => {
  const d = withFinished();
  d.epics[0].groups[0].items = [{ ref: 'example/other#4', state: 'OPEN' }];
  assert.deepEqual(lanesIn(view_(d)), ['11 open', '10']);
  d.epics[0].groups[0].items[0].state = 'CLOSED';
  assert.deepEqual(lanesIn(view_(d)), ['11 open']);
});

test('an epic, the column Done, a part or "Needs you" show a finished epic while "active epics" is the choice, and both choices stay', () => {
  const d = withFinished();
  for (const [over, chosen] of [[{ epic: '10' }, null], [{ column: 'done' }, '']]) {
    const html = view_(d, over);
    assert.deepEqual(keys(html.split('class="more"')[1] ?? ''), ['A-1', 'A-2'], JSON.stringify(over));
    assert.deepEqual(list(html).slice(0, 2), first(chosen), JSON.stringify(over));
  }
  const byPart = shop([old(1, { epic: 10, parts: parts('Cart') }), card(3, 'building', { epic: 11, parts: parts('Cart') })], { epics: [epic(10, 'Long done'), epic(11, 'At work')] });
  assert.deepEqual(lanesIn(view_(byPart, { part: 'm:Cart' })), ['11 open', '10 open']);
  assert.deepEqual(list(view_(byPart, { part: 'm:Cart' })).slice(0, 2), first(''));
  // A ticket in Done never waits for you, so "Needs you" has none of the finished epic to show; the list keeps its choices.
  assert.deepEqual(list(view_(d, { needs: true })).slice(0, 2), first(''));
});

test('a finished epic and a new one without tickets: Board shows both and has no "active epics", as Stories does', () => {
  const d = project({ epics: [epic(10, 'Long done'), epic(12, 'New')], cards: [old(1, { epic: 10 }), card(2, 'ready')] });
  const html = view_(d);
  // Drawn, under the others and closed, as a finished lane is.
  assert.deepEqual(lanesIn(html), ['none open', '10']);
  assert.equal(list(html), null);
});

test('with only finished epics nothing is hidden and there is no "active epics", also next to tickets in no epic', () => {
  const d = project({ epics: [epic(10, 'Long done')], cards: [old(1, { epic: 10 })] });
  assert.deepEqual(lanesIn(view_(d)), ['10 open']);
  assert.equal(list(view_(d)), null);
  const loose = view_({ ...d, cards: [...d.cards, old(2)] });
  assert.deepEqual(lanesIn(loose).map((l) => l.split(' ')[0]).sort(), ['10', 'none']);
  assert.equal(list(loose), null);
});

test('the choice of the list is kept for that project, and "all epics" without finished epics keeps none for them', () => {
  stored.clear();
  state.data = data('demo');
  arrive();
  listeners.change({ target: { id: 'epic', value: 'all' } });
  assert.equal(stored.get('epic:demo'), 'all');
  assert.equal(stored.get('epic:other'), undefined);
  listeners.change({ target: { id: 'epic', value: '' } });
  assert.equal(stored.get('epic:demo'), '');
  // The only choice of a list without finished epics is the empty one: the first epic that finishes is left out.
  const before = project({ epics: [epic(11, 'At work'), epic(12, 'Next')], cards: [card(3, 'building', { epic: 11 }), card(4, 'ready', { epic: 12 })] });
  assert.deepEqual(list(boardHtml(before, r))[0], ['', 'all epics', true]);
  assert.deepEqual(lanesIn(boardHtml(withFinished(), r)), ['11 open']);
  stored.clear();
});

test('what the tick box of before kept is taken out, and what is folded stays', () => {
  stored.clear();
  stored.set('lanes:demo', '{"11":false,"board/finished":true}');
  const html = boardHtml(withFinished(), r);
  assert.deepEqual(JSON.parse(stored.get('lanes:demo')), { 11: false });
  assert.deepEqual(list(html).slice(0, 2), first(''));
  stored.clear();
});

/* The buttons of priority (AB-209). */

const press = (dataset) => listeners.click({ target: { closest: (s) => (s.includes('data-priority') ? { dataset } : null) } });

test('a click gives or removes priority at once, and asks first while another epic has it', async () => {
  const sent = [];
  globalThis.fetch = async (url, options) => {
    sent.push([url, options.method, JSON.parse(options.body).epic]);
    return { ok: true };
  };
  const { priorityUi } = await import('../public/shared.js');
  const settle = () => new Promise((done) => setImmediate(done));
  state.data = data('demo');
  press({ priorityGive: '10' });
  await settle();
  assert.deepEqual(sent.at(-1), ['/api/projects/demo/priority', 'POST', 10]);
  state.data = { ...data('demo'), priority: { epic: 11, name: 'At work' } };
  press({ priorityGive: '10' });
  await settle();
  assert.equal(sent.length, 1, 'nothing is sent before the answer');
  assert.equal(priorityUi.asking, 'demo/10');
  press({ priorityNo: '10' });
  assert.equal(priorityUi.asking, null);
  press({ priorityYes: '10' });
  await settle();
  press({ priorityRemove: '11' });
  await settle();
  press({ prioritySeen: '11' });
  await settle();
  assert.deepEqual(sent.slice(1).map((s) => s[2]), [10, null, null]);
});

test('a refusal or a server that does not answer is kept for the epic, and another screen lets the question go', async () => {
  const { priorityUi } = await import('../public/shared.js');
  const settle = () => new Promise((done) => setImmediate(done));
  state.data = data('demo');
  globalThis.fetch = async () => ({ ok: false, text: async () => 'Orders is closed.' });
  press({ priorityGive: '10' });
  await settle();
  assert.deepEqual(priorityUi.failed, { at: 'demo/10', why: 'Orders is closed.' });
  globalThis.fetch = async () => { throw new TypeError('no'); };
  press({ priorityRemove: '10' });
  await settle();
  assert.match(priorityUi.failed.why, /did not answer/);
  priorityUi.asking = 'demo/10';
  go('#/demo/home');
  assert.deepEqual([priorityUi.asking, priorityUi.failed, priorityUi.busy], [null, null, false]);
});

test('after a click the board reads again, draws, and gives the keyboard to what the click was about', async (t) => {
  const { hooks, priorityUi } = await import('../public/shared.js');
  const settle = () => new Promise((done) => setImmediate(done));
  const before = { ...hooks, get: document.getElementById };
  t.after(() => {
    Object.assign(hooks, { render: before.render, load: before.load });
    document.getElementById = before.get;
  });
  const seen = [];
  // Everything with an id stands on the screen, until a test puts it elsewhere.
  let top = 100;
  const moved = [];
  document.getElementById = (id) => (id === 'view' ? view : id === 'merged' ? null : { focus: () => seen.push(`focus ${id}`), getBoundingClientRect: () => ({ top, bottom: top + 20, height: 20 }), scrollIntoView: ({ block }) => moved.push(block) });
  Object.assign(hooks, { render: () => seen.push('draw'), load: async () => seen.push('read') });
  const drawn = () => seen.splice(0);

  state.data = { ...data('demo'), priority: { epic: 11, name: 'At work' } };
  press({ priorityGive: '10' });
  assert.deepEqual(drawn(), ['draw', 'focus priority-no']);
  press({ priorityNo: '10' });
  assert.deepEqual(drawn(), ['draw', 'focus priority-10']);

  // In sight, the page stays where it is. A lane that went to the top takes the page along, and so does one under the names
  // of the columns, which stick there.
  assert.deepEqual(moved, []);
  top = -2000;
  press({ priorityNo: '10' });
  assert.deepEqual(moved.splice(0), ['nearest']);
  top = 30;
  view.querySelector = (at) => (at === '.heads' ? { getBoundingClientRect: () => ({ bottom: 60 }) } : null);
  press({ priorityNo: '10' });
  assert.deepEqual(moved.splice(0), ['center']);
  view.querySelector = () => null;
  top = 100;
  drawn();

  // While one click is on its way, the next one does nothing, and what was said before is gone.
  let answer;
  let sent = 0;
  globalThis.fetch = () => (sent++, new Promise((done) => (answer = done)));
  Object.assign(priorityUi, { asking: 'demo/10', failed: { at: 'demo/10', why: 'old' } });
  press({ priorityYes: '10' });
  press({ priorityRemove: '11' });
  assert.deepEqual([sent, priorityUi.busy, priorityUi.asking, priorityUi.failed], [1, true, null, null]);
  answer({ ok: true });
  await settle();
  assert.deepEqual(drawn(), ['read', 'draw', 'focus priority-10']);

  // Another project by then: nothing is drawn over it.
  press({ priorityRemove: '11' });
  state.data = data('other');
  answer({ ok: true });
  await settle();
  assert.deepEqual(drawn(), ['read']);
  assert.equal(priorityUi.busy, false);

  // The line "finished" is gone after "OK": the keyboard goes to the next thing of priority.
  state.data = data('demo');
  globalThis.fetch = async () => ({ ok: true });
  const byId = document.getElementById;
  document.getElementById = (id) => (id === 'priority-9' ? null : byId(id));
  view.querySelector = (at) => (at === '.heads' ? null : { focus: () => seen.push('focus next'), getBoundingClientRect: () => ({ top: 100, bottom: 120, height: 20 }), scrollIntoView() {} });
  press({ prioritySeen: '9' });
  await settle();
  assert.deepEqual(drawn(), ['read', 'draw', 'focus next']);
  view.querySelector = () => null;
  press({ prioritySeen: '9' });
  await settle();
  assert.deepEqual(drawn(), ['read', 'draw', 'focus home-at-work']);
  document.getElementById = byId;

  // What is not a server that does not answer is a mistake of the page, and stays one.
  globalThis.fetch = async () => { throw new RangeError('a mistake'); };
  await assert.rejects(press({ priorityRemove: '11' }), /a mistake/);
  priorityUi.busy = false;
});
