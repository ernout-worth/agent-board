// "What work waits on" on Team (AB-130): what the page says. Every ticket here is invented.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { numbersHtml } from '../public/team-numbers.js';
import { teamHtml } from '../public/team-tab.js';
import { timeText, WAITING_COUNTED, waitingHtml } from '../public/waiting-time.js';
import { ticketsForWaiting, waitingPeriods } from '../src/team-numbers.mjs';
import { waitingNumbers } from '../src/waiting-time.mjs';
import { board } from './board-on-fake.mjs';
import { issue as fakeIssue, pull as fakePull } from './fake-gh.mjs';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,:])/g, '$1').trim();
const card = (n) => ({ id: String(n), number: n, key: `LS-${n}`, name: `Ticket ${n}` });
const none = () => ({ ms: 0, tickets: [] });
const numbers = (more = {}) => ({ measured: 0, notMeasured: 0, overDay: 0, parties: { you: none(), reviewer: none(), coder: none(), ticket: none() }, longest: [], steps: { ready: null, building: null, prereview: null, review: null }, ...more });
const full = () => numbers({
  measured: 9,
  notMeasured: 4,
  overDay: 6,
  parties: {
    you: { ms: 28 * DAY, tickets: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), ms: (n === 7 ? 1 : n === 6 ? 2 : 4) * DAY })) },
    reviewer: { ms: 3 * DAY, tickets: [{ id: '1', ms: 9 * HOUR }] },
    coder: { ms: 7 * DAY, tickets: [{ id: '2', ms: 7 * DAY }] },
    ticket: { ms: 14 * DAY, tickets: [{ id: '3', ms: 3 * DAY, on: [{ for: [1], ms: 3 * DAY }] }, { id: '4', ms: 4 * DAY, on: [{ for: [1], ms: 3 * DAY }, { for: [2, 'o/x#5'], ms: DAY }] }] },
  },
  longest: [{ id: '1', ms: 5 * DAY, party: 'you', for: [] }, { id: '3', ms: 3 * DAY, party: 'ticket', for: [1, 99] }, { id: '2', ms: 2 * DAY, party: 'coder', for: [] }, { id: '4', ms: HOUR, party: 'reviewer', for: [] }],
  steps: { ready: 7 * HOUR, building: 3 * HOUR, prereview: null, review: 27 * HOUR },
});
const earlier = () => numbers({ measured: 5, overDay: 2, parties: { you: { ms: 56 * DAY, tickets: [] }, reviewer: none(), coder: { ms: 4 * DAY, tickets: [] }, ticket: none() }, steps: { ready: 6 * HOUR, building: null, prereview: 2 * HOUR, review: 8 * HOUR } });
const waiting = (more = {}) => ({ last: full(), before: earlier(), still: null, began: '2026-12-20T12:00:00.000Z', unreadSessions: 0, ...more });
const link = (d, fold, id, short) => `<a id="team-${fold}-${id}" href="#/${d.id}/team/${id}">LS-${id}${short ? '' : ` Ticket ${id}`}</a>`;
const page = (more = {}, ui) => waitingHtml({ id: 'lemon', cards: [1, 2, 3, 4, 5, 6, 7].map(card) }, waiting(more), link, ui);

test('times are hours under a day and whole days from a day on', () => {
  assert.deepEqual(
    [20 * 60_000, HOUR, 9 * HOUR + 60_000, 23 * HOUR, 23.8 * HOUR, DAY, 27 * HOUR, 36 * HOUR, 5 * DAY].map(timeText),
    ['under an hour', '1 hour', '9 hours', '23 hours', '1 day', '1 day', '1 day', '2 days', '5 days'],
  );
});

test('every party with its days, the days before, a bar and its tickets, the most first', () => {
  const html = page();
  const text = words(html);
  assert.match(text, /6 of 9 tickets waited more than a day\. Before: 2 of 5\. 4 not measured, from before the board kept times\./);
  assert.match(text, /You 28 days before: 56 days .*Another ticket 14 days before: none .*A coder 7 days before: 4 days .*The reviewer 3 days before: none /);
  assert.match(html, /<i class="is-you" style="width:50%"><\/i><i class="is-before" style="width:100%">/);
  assert.match(text, /LS-1 Ticket 1 4 days LS-2 Ticket 2 4 days .* And 2 tickets that waited between 1 day and 2 days: LS-6 · LS-7/);
  assert.match(text, /LS-3 Ticket 3 3 days, for LS-1 LS-4 Ticket 4 4 days: 3 days for LS-1, 1 day for LS-2 and o\/x#5/);
  assert.match(html, /<details class="tm-row" data-fold-id="team\/wait-you"><summary id="team-wait-you">/);
  assert.match(html, /<a id="team-wait-you-1" href="#\/lemon\/team\/1">/);
  assert.match(page({}, { folds: { 'team/wait-coder': true, 'team/steps': true } }), /data-fold-id="team\/wait-coder" open[\s\S]*data-fold-id="team\/steps" open/);
});

test('a party that nothing waited on says "none" and has nothing to open', () => {
  const last = full();
  last.parties.reviewer = none();
  const html = page({ last });
  assert.match(html, /<p class="tm-row" id="team-wait-reviewer">/);
  assert.match(words(html), /The reviewer none before: none/);
});

test('the longest waits say on whom, and no tag is amber', () => {
  const html = page();
  assert.match(words(html), /Stood still the longest LS-1 Ticket 1 You 5 days LS-3 Ticket 3 LS-1 and #99 3 days LS-2 Ticket 2 A coder 2 days LS-4 Ticket 4 The reviewer 1 hour/);
  assert.doesNotMatch(html, /tag waits/);
});

test('the ticket that still waits has one line, and without one there is none', () => {
  const said = (still) => words(page({ still }));
  assert.match(said({ id: '7', ms: 5 * DAY, party: 'you', for: [] }), /Still waiting now, so not counted yet: LS-7, 5 days so far, for you\./);
  assert.match(said({ id: '7', ms: HOUR, party: 'reviewer', for: [] }), /1 hour so far, for the reviewer\./);
  assert.match(said({ id: '7', ms: HOUR, party: 'coder', for: [] }), /so far, for a coder\./);
  assert.match(said({ id: '7', ms: HOUR, party: 'ticket', for: [2] }), /so far, for LS-2\./);
  assert.doesNotMatch(said(null), /Still waiting/);
});

test('the step table has the middle ticket of both periods', () => {
  assert.match(words(page()), /The middle ticket: half took longer, half was quicker Step Last 14 days Before Ready 7 hours 6 hours Building 3 hours none With the reviewer none 2 hours Your review 1 day 8 hours/);
});

test('"Not measured" with since when, and never a 0 in its place', () => {
  const last = numbers({ notMeasured: 8 });
  const said = words(page({ last, before: numbers({ notMeasured: 3 }) }));
  assert.match(said, /Not measured The board keeps these times since 20 December, and no finished ticket of these 14 days was followed from Ready on\./);
  assert.doesNotMatch(said, /0 of|All waiting|Step Last/);
  assert.doesNotMatch(words(page({ last, began: null })), /since/);
  // The days before can be known while these are not.
  assert.match(words(page({ last })), /Not measured .* Ready not measured 6 hours/);
  assert.match(words(page({ before: numbers({ notMeasured: 3 }) })), /Before: not measured\./);
  assert.doesNotMatch(words(page({ before: numbers({ notMeasured: 3 }) })), /before:/);
  assert.match(words(page({ before: numbers() })), /Before: no ticket was finished\./);
  assert.match(words(page({ before: { ...earlier(), notMeasured: 2 } })), /Before: 2 of 5, and 2 not measured\./);
});

test('no finished ticket leaves only what there is to say', () => {
  const nothing = { last: numbers(), before: numbers() };
  assert.equal(page(nothing), '');
  assert.equal(waitingHtml({ cards: [] }, undefined, link), '');
  const still = words(page({ ...nothing, still: { id: '7', ms: DAY, party: 'you', for: [] } }));
  assert.match(still, /What work waits on Still waiting now/);
  assert.doesNotMatch(still, /tickets? waited|Step Last/);
});

test('what can make the waiting look longer is said', () => {
  assert.match(words(page({ unreadSessions: 2 })), /2 sessions can’t be read, so work in them is not taken off and the waiting can look longer\./);
  assert.match(words(page({ unreadSessions: 1 })), /1 session can’t be read, so work in it /);
  assert.match(words(page({ unreadSessions: null })), /can’t read the sessions it counted, so no work is taken off/);
  assert.match(words(page({ counting: true })), /still counting the sessions/);
  assert.doesNotMatch(words(page()), /can’t be read|sessions it counted|still counting/);
  assert.match(WAITING_COUNTED, /also when the lead answers it/);
  assert.match(WAITING_COUNTED, /nobody has the turn[\s\S]*in no line/);
});

test('the block takes what the counting gives', () => {
  const at = (h) => new Date(Date.UTC(2026, 0, 5, h)).toISOString();
  const turns = [{ at: at(1), column: 'ready', turn: null }, { at: at(3), column: 'review', turn: 'you' }];
  const last = waitingNumbers([{ id: '1', number: 1, key: 'LS-1', prs: [], mergedAt: Date.parse(at(9)), turns }]);
  assert.match(words(page({ last, before: waitingNumbers([]) })), /0 of 1 ticket waited more than a day\..*You 6 hours .*A coder 2 hours .*The reviewer none/);
});

test('the cards and the written times give both periods and the one that still waits, on Team above "What goes wrong" (AB-130)', () => {
  const now = Date.UTC(2026, 0, 30, 12);
  const at = (days, hours = 0) => new Date(now - days * DAY - hours * HOUR).toISOString();
  const done = (n, days) => ({ ...card(n), column: 'done', pr: { number: 100 + n, mergedAt: at(days) } });
  const cards = [done(1, 2), done(2, 20), done(3, 40), { ...card(4), column: 'building' }, { ...card(5), column: 'building', dropped: true }];
  const lines = (days, first) => [{ at: at(days, 30), column: 'ready', turn: 'coder' }, { at: at(days, first), column: 'review', turn: 'you' }];
  const turns = { 1: lines(2, 10), 2: lines(20, 5), 3: lines(40, 5), 4: [{ at: at(9), column: 'ready', turn: 'coder' }, { at: at(3), column: 'building', turn: 'you' }], 5: [{ at: at(9), column: 'ready', turn: 'coder' }, { at: at(8), column: 'building', turn: 'you' }] };
  const got = waitingPeriods({ cards, turns, began: at(50), counted: { sessions: [], unreadable: ['x'], counting: false }, now });
  assert.deepEqual([got.last.measured, got.before.measured, got.still.id, got.still.ms, got.began, got.unreadSessions, got.counting], [1, 1, '4', 3 * DAY, at(50), 1, false]);
  assert.equal(got.last.parties.you.ms, 10 * HOUR);
  assert.equal(got.before.parties.you.ms, 5 * HOUR);
  assert.equal(waitingPeriods({ cards, now }).unreadSessions, null);
  assert.equal(waitingPeriods({ cards, counted: { sessions: [], unreadable: [], counting: true }, now }).counting, true);
  // Only the times of the two periods are read, and of what is open.
  assert.deepEqual(Object.values(ticketsForWaiting(cards, now)).map((list) => list.map((c) => c.id)), [['1', '2'], ['4']]);
  // An agent works on an open ticket now: it waits for nobody, though it would have waited longest.
  const busy = { ...card(6), column: 'building' };
  const at6 = { ...turns, 6: [{ at: at(9), column: 'ready', turn: 'coder' }, { at: at(8), column: 'building', turn: 'coder' }] };
  const working = { form: 2, work: [{ role: 'coder', job: 'ticket', about: { ticket: 6 }, since: at(9) }], tens: { [at(0, 1 / 6)]: [1, 0] } };
  const still = (sessions) => waitingPeriods({ cards: [...cards, busy], turns: at6, counted: { sessions, unreadable: [] }, now }).still.id;
  assert.deepEqual([still([]), still([working])], ['6', '4']);
  // A review of a pull request that was closed without a merge is work on the ticket too.
  const tried = { ...cards[0], otherPrs: [{ number: 7, mergedAt: null }] };
  const review = { form: 2, work: [{ role: 'reviewer', job: 'review', about: { pr: 7 }, since: at(3) }], tens: { [at(2, 12)]: [1, 0] } };
  const worked = waitingPeriods({ cards: [tried], turns, counted: { sessions: [review], unreadable: [] }, now });
  assert.equal(worked.last.parties.coder.ms, 20 * HOUR - 10 * 60_000);
  assert.match(WAITING_COUNTED, /gone before the board counted it is not known/);
  const section = (finished) => numbersHtml({ id: 'lemon', repo: 'o/r', cards, numbers: { any: true, periods: { last: { from: now, to: now }, before: { from: now, to: now } }, finished: { last: finished, before: 1 }, rounds: null, findings: { last: { of: 0, list: [] }, before: { of: 0 } }, kinds: [], waiting: got } }, { now });
  assert.match(words(section(1)), /What work waits on .*Still waiting now.*What goes wrong/);
  assert.match(section(1), /<a id="team-wait-you-1" /);
  const d = { id: 'lemon', name: 'Lemon', repo: 'o/r', cards, numbers: { any: false, waiting: got } };
  assert.match(teamHtml(d), /<h3>What work waits on<\/h3>/);
  const shown = { ...d, numbers: { any: true, periods: { last: { from: now, to: now }, before: { from: now, to: now } }, finished: { last: 1, before: 1 }, rounds: null, findings: { last: { of: 0, list: [], points: 0 }, before: { of: 0 } }, kinds: [], waiting: got } };
  assert.match(numbersHtml(shown, { now, folds: { 'team/wait-you': true } }), /data-fold-id="team\/wait-you" open/);
  assert.match(words(section(0)), /No ticket was finished in these 14 days\. What work waits on/);
});

const closes = (number) => ({ nodes: [{ number, repository: { nameWithOwner: 'o/r' } }] });

test('the server gives the page the waiting times from what the board wrote down', async (t) => {
  const now = Math.floor(Date.now() / HOUR) * HOUR;
  const at = (days) => new Date(now - days * DAY).toISOString();
  let file;
  const b = await board(t, {
    start: {
      issues: [fakeIssue(1, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: at(1) }), fakeIssue(2)],
      prs: [fakePull(5, { state: 'MERGED', mergedAt: at(1), closingIssuesReferences: closes(1) }), fakePull(6, { closingIssuesReferences: closes(2) })],
    },
    prepare: async (dir) => {
      const numbers = join(dir, 'data', 'p', 'numbers');
      await mkdir(join(numbers, 'tickets'), { recursive: true });
      await writeFile(join(numbers, 'looked.json'), JSON.stringify({ began: at(20), stretches: [] }));
      file = join(numbers, 'tickets', '1.json');
      const turns = [{ at: at(4), column: 'ready', turn: 'coder' }, { at: at(3), column: 'review', turn: 'you' }, { at: at(1), column: 'done', turn: null }];
      await writeFile(file, JSON.stringify({ turns, conflicts: [] }));
      // One that is open, with the reviewer since three days.
      const open = [{ at: at(9), column: 'ready', turn: 'coder' }, { at: at(3), column: 'prereview', turn: 'reviewer' }];
      await writeFile(join(numbers, 'tickets', '2.json'), JSON.stringify({ turns: open, conflicts: [] }));
      // Ten minutes of work on the first ticket while it was with a coder.
      await mkdir(join(numbers, 'sessions'));
      await writeFile(join(numbers, 'sessions', 'local_coder.json'), JSON.stringify({ form: 2, work: [{ role: 'coder', job: 'ticket', about: { ticket: 1 }, since: at(5) }], tens: { [at(3.5)]: [1, 0] }, transcripts: {} }));
    },
  });
  const got = (await b.get('?refresh')).numbers.waiting;
  assert.deepEqual([got.last.measured, got.last.parties.coder.ms, got.last.parties.you.ms, got.began], [1, DAY - 10 * 60_000, 2 * DAY, at(20)]);
  assert.deepEqual([got.still?.id, got.still?.party], ['2', 'reviewer']);
  // The recorder leaves a file it can't read as it is; the ticket then counts as not measured.
  await writeFile(file, 'no times');
  const broken = (await b.get('?refresh')).numbers.waiting;
  assert.deepEqual([broken.last.measured, broken.last.notMeasured], [0, 1]);
  assert.equal(await readFile(file, 'utf8'), 'no times');
});
