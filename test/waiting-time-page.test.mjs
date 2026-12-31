// "What work waits on" on Team (AB-130): what the page says. Every ticket here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { timeText, WAITING_COUNTED, waitingHtml } from '../public/waiting-time.js';
import { waitingNumbers } from '../src/waiting-time.mjs';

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
const page = (more = {}, ui, d = {}) => waitingHtml({ id: 'lemon', repo: 'o/r', cards: [1, 2, 3, 4, 5, 6, 7].map(card), waiting: waiting(more), ...d }, ui);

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

test('no finished ticket, sessions that can’t be read, and nothing read yet are said in words', () => {
  const quiet = words(page({ last: numbers(), before: numbers(), still: { id: '7', ms: DAY, party: 'you', for: [] } }));
  assert.match(quiet, /No ticket was finished in these 14 days\. Still waiting now/);
  assert.match(words(page({ unreadSessions: 2 })), /2 sessions can’t be read, so work in them is not taken off and the waiting can look longer\./);
  assert.doesNotMatch(words(page()), /can’t be read/);
  assert.match(words(page({}, {}, { waiting: null })), /Not known\. GitHub has not been read yet/);
  assert.match(words(page({}, {}, { repo: null })), /no repository on GitHub/);
  assert.match(WAITING_COUNTED, /also when the lead answers it/);
  assert.match(WAITING_COUNTED, /nobody has the turn[\s\S]*in no line/);
});

test('the block takes what the counting gives', () => {
  const at = (h) => new Date(Date.UTC(2026, 0, 5, h)).toISOString();
  const turns = [{ at: at(1), column: 'ready', turn: null }, { at: at(3), column: 'review', turn: 'you' }];
  const last = waitingNumbers([{ id: '1', number: 1, key: 'LS-1', prs: [], mergedAt: Date.parse(at(9)), turns }]);
  assert.match(words(page({ last, before: waitingNumbers([]) })), /0 of 1 ticket waited more than a day\..*You 6 hours .*A coder 2 hours .*The reviewer none/);
});
