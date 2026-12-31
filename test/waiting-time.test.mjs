// How long tickets stood still and on whom (AB-130). Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LONGEST, stillWaiting, waitingNumbers } from '../src/waiting-time.mjs';

const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (hour, minute = 0) => Date.UTC(2026, 0, 5, hour, minute);
const iso = (hour, minute) => new Date(at(hour, minute)).toISOString();
const line = (hour, column, turn, more = {}) => ({ at: iso(hour), column, turn, ...more });
const ready = (hour, ...refs) => line(hour, 'ready', null, refs.length ? { for: refs } : {});
const building = (hour, turn = 'coder') => line(hour, 'building', turn);
const prereview = (hour, turn = 'reviewer') => line(hour, 'prereview', turn);
const review = (hour, turn = 'you') => line(hour, 'review', turn);
const ticket = (n, turns, mergedAt = at(20)) => ({ id: `issue-${n}`, number: n, key: `T-${n}`, prs: [n + 6], mergedAt, turns });
/** A session with one work after the other, each [about, hour it began], and the times it was at work. */
const session = (works, ...tens) => ({
  form: 2,
  work: works.map(([about, hour = 0]) => ({ role: 'x', job: 'x', about, since: iso(hour) })),
  tens: Object.fromEntries(tens.map((t) => [iso(...t), [1, 1]])),
});
const hours = (numbers) => Object.fromEntries(Object.entries(numbers.parties).map(([party, p]) => [party, p.ms / HOUR]));

test('every party, with an agent at work in Building and during Your review', () => {
  const turns = [ready(8, 2), ready(10), building(11), prereview(13), prereview(14, 'security'), review(15), building(18, 'you'), line(19, 'done', null)];
  const sessions = [
    session([[{ keys: ['T-1'] }]], [11, 0], [11, 10]),
    session([[{ pr: 7 }]], [15, 30]),
    session([[{ keys: ['T-9'] }]], [12, 0]),
  ];
  const numbers = waitingNumbers([ticket(1, turns, at(19))], sessions);
  // Coder: an hour in Ready and two in Building, less twenty minutes of work. Yours: all four hours, also with an agent at work.
  assert.deepEqual(hours(numbers), { you: 4, reviewer: 2, coder: 2 + 40 / 60, ticket: 2 });
  assert.deepEqual(numbers.parties.you.tickets, [{ id: 'issue-1', ms: 4 * HOUR }]);
  assert.deepEqual(numbers.parties.ticket.tickets, [{ id: 'issue-1', ms: 2 * HOUR, on: [{ for: [2], ms: 2 * HOUR }] }]);
  // A step is the whole time in the column, work and all.
  assert.deepEqual(numbers.steps, { ready: 3 * HOUR, building: 3 * HOUR, prereview: 2 * HOUR, review: 3 * HOUR });
});

test('time in Ready goes to the other ticket while it waits on one, and to a coder after that', () => {
  const numbers = waitingNumbers([ticket(1, [ready(8, 2), ready(11), building(12)], at(12))]);
  assert.deepEqual(hours(numbers), { you: 0, reviewer: 0, coder: 1, ticket: 3 });
});

test('a ticket that waited on two others names each with its own time, the first one first', () => {
  const one = waitingNumbers([ticket(1, [ready(8, 2), ready(11, 'example/other#4'), building(12)], at(12))]);
  assert.deepEqual(one.parties.ticket.tickets[0].on, [{ for: [2], ms: 3 * HOUR }, { for: ['example/other#4'], ms: HOUR }]);
  // At the same time they are named together, so no hour counts twice.
  const both = waitingNumbers([ticket(1, [ready(8, 2, 3), ready(10, 3), building(11)], at(11))]);
  assert.deepEqual(both.parties.ticket.tickets[0].on, [{ for: [2, 3], ms: 2 * HOUR }, { for: [3], ms: HOUR }]);
  assert.equal(both.parties.ticket.ms, 3 * HOUR);
});

test('a ticket the board did not follow from Ready on is not counted and is in the number of those not measured', () => {
  const unknown = ticket(1, [line(8, 'ready', null, { since: 'unknown' }), building(9)]);
  const late = ticket(2, [line(8, 'building', 'coder', { since: 'unknown' }), ready(9), building(10)]);
  const never = ticket(3, [building(8), prereview(9)]);
  const none = ticket(4, []);
  const numbers = waitingNumbers([unknown, late, never, none]);
  assert.deepEqual([numbers.measured, numbers.notMeasured, numbers.overDay], [0, 4, 0]);
  assert.deepEqual(hours(numbers), { you: 0, reviewer: 0, coder: 0, ticket: 0 });
  assert.deepEqual(numbers.longest, []);
  assert.deepEqual(numbers.steps, { ready: null, building: null, prereview: null, review: null });
  // The time of a brief comes before Ready and is not waiting.
  const brief = waitingNumbers([ticket(5, [line(6, 'brief', 'you', { since: 'unknown' }), ready(8), building(9)], at(9))]);
  assert.deepEqual([brief.measured, hours(brief).you, hours(brief).coder], [1, 0, 1]);
});

test('work counts for its ticket by key, pull request or number, only while the session was on it, and only once', () => {
  const turns = [ready(8), building(9), prereview(14)];
  const sessions = [
    // Stood by for ticket 1, then went on to another one at 10: its work at 10:30 is not ticket 1's.
    session([[{ ticket: 1 }], [{ pr: 99 }, 10]], [9, 0], [10, 30]),
    session([[{ pr: 7 }]], [11, 20]),
    session([[{ keys: ['T-4', 'T-1'] }]], [11, 0], [11, 10]),
    session([[{ mark: 'abc' }]], [12, 0]),
    session([[{ ticket: 2 }]], [13, 0]),
    { form: 2, work: [], tens: { [iso(13, 30)]: [1, 1] } },
  ];
  const numbers = waitingNumbers([ticket(1, turns, at(15))], sessions);
  assert.equal(numbers.parties.coder.ms, 6 * HOUR - 40 * MIN);
  // In Ready too: ten minutes off the coder's hour there.
  assert.equal(waitingNumbers([ticket(1, turns, at(15))], [session([[{ ticket: 1 }]], [8, 20])]).parties.coder.ms, 6 * HOUR - 10 * MIN);
});

test('the middle ticket per column, with one, an odd and an even number', () => {
  const lasting = (n, h) => ticket(n, [ready(8), building(8 + h)], at(8 + h + 1));
  const middleOf = (...list) => waitingNumbers(list.map((h, i) => lasting(i + 1, h))).steps.ready / HOUR;
  assert.equal(middleOf(3), 3);
  assert.equal(middleOf(9, 1, 2), 2);
  assert.equal(middleOf(9, 1, 2, 4), 3);
  // A ticket that was never in a column says nothing about it: not zero.
  const numbers = waitingNumbers([lasting(1, 1), ticket(2, [ready(8), building(9), review(10)], at(14))]);
  assert.equal(numbers.steps.review, 4 * HOUR);
});

test('more than a day is more than 24 hours together, and time after the merge is not counted', () => {
  const lasting = (n, ms) => ticket(n, [ready(0), line(48, 'done', null)], at(0) + ms);
  const numbers = waitingNumbers([lasting(1, 24 * HOUR), lasting(2, 24 * HOUR + MIN)]);
  assert.equal(numbers.overDay, 1);
  assert.equal(numbers.parties.coder.ms, 48 * HOUR + MIN);
});

test('the longest single waits: at most five tickets, one each, and work breaks a wait', () => {
  // Ticket n waits n hours for a coder and then an hour for a reviewer.
  const list = [1, 2, 3, 4, 5, 6].map((n) => ticket(n, [ready(1), prereview(1 + n)], at(2 + n)));
  const numbers = waitingNumbers(list);
  assert.equal(LONGEST, 5);
  assert.deepEqual(numbers.longest.map((w) => [w.id, w.ms / HOUR, w.party]), [6, 5, 4, 3, 2].map((n) => [`issue-${n}`, n, 'coder']));
  assert.deepEqual(numbers.parties.coder.tickets.map((t) => t.id), [6, 5, 4, 3, 2, 1].map((n) => `issue-${n}`));
  // Ready and then Building on the same coder is one wait. Work in the middle of it makes two.
  const whole = [ticket(1, [ready(8), building(10), prereview(13)], at(13))];
  assert.deepEqual(waitingNumbers(whole).longest, [{ id: 'issue-1', ms: 5 * HOUR, party: 'coder', for: [] }]);
  assert.equal(waitingNumbers(whole, [session([[{ keys: ['T-1'] }]], [11, 0])]).longest[0].ms, 3 * HOUR);
});

test('a column where nobody has the turn is in no party, and still part of the time together', () => {
  const numbers = waitingNumbers([ticket(1, [ready(0), prereview(1), review(2, null), line(30, 'done', null)], at(30))]);
  assert.deepEqual(hours(numbers), { you: 0, reviewer: 1, coder: 1, ticket: 0 });
  assert.equal(numbers.overDay, 1);
  assert.equal(numbers.longest[0].ms, HOUR);
});

test('a time in Done before a second, later merge is no waiting', () => {
  // Finished after five hours, and a second pull request merged five days later.
  const later = at(13) + 5 * 24 * HOUR;
  const numbers = waitingNumbers([ticket(1, [ready(8), building(9), line(13, 'done', null)], later)]);
  assert.deepEqual([numbers.overDay, hours(numbers).coder, numbers.longest[0].ms], [0, 5, 5 * HOUR]);
});

test('the longest wait of a ticket can be a later one, and the longest stands first however early it was merged', () => {
  // One hour for a coder, then five for the reviewer.
  const second = ticket(1, [ready(8), prereview(9)], at(14));
  assert.deepEqual(waitingNumbers([second]).longest, [{ id: 'issue-1', ms: 5 * HOUR, party: 'reviewer', for: [] }]);
  const early = ticket(2, [ready(8)], at(15));
  const late = ticket(3, [ready(8)], at(10));
  const late2 = ticket(4, [ready(16)], at(18));
  const numbers = waitingNumbers([late, early, late2]);
  assert.deepEqual(numbers.longest.map((w) => w.id), ['issue-2', 'issue-4', 'issue-3']);
  assert.deepEqual(numbers.parties.coder.tickets.map((t) => t.id), ['issue-2', 'issue-4', 'issue-3']);
});

test('two waits on the same ticket with another one between them are added up', () => {
  const numbers = waitingNumbers([ticket(1, [ready(8, 2), ready(9, 3), ready(11, 2), building(14)], at(14))]);
  assert.deepEqual(numbers.parties.ticket.tickets[0].on, [{ for: [2], ms: 4 * HOUR }, { for: [3], ms: 2 * HOUR }]);
});

test('the started ticket that still waits and has waited longest, on whom and how long', () => {
  const open = (n, turns) => ticket(n, turns, null);
  const list = [
    open(1, [ready(8), building(9), review(12)]),
    open(2, [ready(5), building(6)]),
    open(3, [line(1, 'ready', null, { since: 'unknown' }), building(2)]),
    open(4, [ready(0), building(1), line(2, 'done', null)]),
    open(5, [ready(0), review(1, null)]),
    // Never started, though they have stood longest: on a coder, or on another ticket.
    open(6, [ready(0)]),
    open(7, [ready(0, 9)]),
  ];
  assert.deepEqual(stillWaiting(list, [], at(14)), { id: 'issue-2', ms: 9 * HOUR, party: 'coder', for: [] });
  // An agent at work on it now: that one waits for nobody. On your turn it still waits for you.
  const sessions = [session([[{ keys: ['T-2'] }]], [14, 0]), session([[{ keys: ['T-1'] }]], [14, 0])];
  assert.deepEqual(stillWaiting(list, sessions, at(14, 5)), { id: 'issue-1', ms: 2 * HOUR, party: 'you', for: [] });
  assert.equal(stillWaiting(list.slice(5), [], at(14)), null);
  // Under an hour is what an agent at work looks like until its work is counted: not named. The time is in whole hours.
  assert.equal(stillWaiting([list[0]], [], at(12, 59)), null);
  assert.equal(stillWaiting([list[0]], [], at(13, 40)).ms, 2 * HOUR);
});
