// What the board writes down about a ticket, on cards the board itself makes. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitingOf } from '../public/decision.js';
import { buildBoard } from '../src/board.mjs';
import { sessionsOf, waitsForOf } from '../src/local.mjs';
import { updateTimes } from '../src/ticket-times.mjs';
import { turnOf } from '../src/turns.mjs';
import { issue, pull, session } from './demo.mjs';

const at = (hour, minute = 0) => Date.UTC(2026, 0, 1, hour, minute);
const iso = (hour, minute = 0) => new Date(at(hour, minute)).toISOString();
const head = 'a'.repeat(40);
const made = iso(8);

/** One look at the board: the card as `buildBoard` makes it, and what the recorder knows beside it. */
function look(file, { now, began = at(7), of = {}, others = [], pr = null, report = null, reportAt = null, fix = null, sessions = [] }) {
  const issues = [issue(1, 'T-1 · One', { createdAt: made, ...of }), ...others];
  const prs = pr ? [pr] : [];
  const onHead = fix && pr && fix.headSha === pr.headSha ? fix : null;
  const card = buildBoard({ repo: 'example/demo', issues, prs, sessions, reports: report ? { 7: report } : {}, fixes: onHead ? { 7: onHead } : {} }).cards.find((c) => c.number === 1);
  return { card, next: updateTimes(file, card, { now, began, issue: issues[0], prs, reportAt, fix }) };
}
const pr = (over) => pull(7, 'T-1 · One', { closes: [1], createdAt: iso(10), headSha: head, ...over });
const coder = (over) => session('c1', 'T-1: build it', { createdAt: at(9), ...over });
const report = { headSha: head, findings: [], createdAt: iso(1) };
const lines = (file) => file.turns.map((l) => [l.column, l.turn, l.at]);
const merged = { state: 'MERGED', mergedAt: iso(15) };
const closed = { state: 'CLOSED', closedAt: iso(15) };

test('from Ready to Done with a fix in between, seen at every step: the time of each event', () => {
  let file = null;
  const step = (facts) => {
    const { next } = look(file, facts);
    assert.ok(next, `nothing written at ${new Date(facts.now).toISOString()}`);
    file = next;
  };
  const fix = { pr: 7, headSha: head, requestedAt: iso(12), status: 'new' };
  step({ now: at(8, 5) });
  step({ now: at(9, 5), sessions: [coder()] });
  step({ now: at(10, 5), sessions: [coder()], pr: pr() });
  step({ now: at(11, 5), sessions: [coder()], pr: pr(), report, reportAt: at(11) });
  step({ now: at(12, 5), sessions: [coder()], pr: pr(), report, reportAt: at(11), fix });
  const fixed = pr({ headSha: 'b'.repeat(40) });
  step({ now: at(13, 5), sessions: [coder()], pr: fixed, report, reportAt: at(11), fix });
  step({ now: at(14, 5), sessions: [coder()], pr: fixed, report: { ...report, headSha: fixed.headSha }, reportAt: at(14), fix });
  step({ now: at(15, 5), of: closed, sessions: [coder()], pr: { ...fixed, ...merged }, report: { ...report, headSha: fixed.headSha }, reportAt: at(14), fix });
  assert.deepEqual(lines(file), [
    ['ready', null, iso(8)],
    ['building', 'coder', iso(9)],
    ['prereview', 'reviewer', iso(10)],
    ['review', 'you', iso(11)],
    ['building', 'coder', iso(12)],
    // Back to Pre-review: nothing says when, so it is when the board saw it, not when the pull request was opened.
    ['prereview', 'reviewer', iso(13, 5)],
    ['review', 'you', iso(14)],
    ['done', null, iso(15)],
  ]);
  assert.ok(file.turns.every((l) => !l.since));
});

test('from Ready to Done between two looks: the lines in between, with their own times', () => {
  const ready = look(null, { now: at(8, 30) }).next;
  const fix = { pr: 7, headSha: head, requestedAt: iso(12), status: 'sent' };
  const { next } = look(ready, { now: at(16), of: closed, sessions: [coder()], pr: pr(merged), report, reportAt: at(14), fix });
  assert.deepEqual(lines(next), [
    ['ready', null, iso(8)],
    ['building', 'coder', iso(9)],
    ['prereview', 'reviewer', iso(10)],
    ['building', 'coder', iso(12)],
    ['review', 'you', iso(14)],
    ['done', null, iso(15)],
  ]);
});

test('back in Pre-review between two looks: the review it had is still written down', () => {
  const ready = look(null, { now: at(8, 30) }).next;
  const pushed = pr({ headSha: 'b'.repeat(40) });
  const { next } = look(ready, { now: at(16), sessions: [coder()], pr: pushed, report, reportAt: at(11) });
  assert.deepEqual(lines(next), [
    ['ready', null, iso(8)],
    ['building', 'coder', iso(9)],
    ['prereview', 'reviewer', iso(10)],
    ['review', 'you', iso(11)],
    ['prereview', 'reviewer', iso(16)],
  ]);
});

test('a request to fix that is withdrawn: back in Your review since the board saw it, not since the report', () => {
  const facts = { sessions: [coder()], pr: pr(), report, reportAt: at(11) };
  const review = look(null, { now: at(11, 5), ...facts }).next;
  const asked = look(review, { now: at(12, 5), ...facts, fix: { pr: 7, headSha: head, requestedAt: iso(12), status: 'new' } }).next;
  const back = look(asked, { now: at(13), ...facts }).next;
  assert.deepEqual(lines(back).at(-1), ['review', 'you', iso(13)]);
});

test('a step without a time of its own is left out, not guessed', () => {
  const ready = look(null, { now: at(8, 30) }).next;
  const { next } = look(ready, { now: at(16), of: closed, pr: pr(merged) });
  assert.deepEqual(lines(next).map(([c]) => c), ['ready', 'prereview', 'done']);
});

test('the first look at a ticket from before the board kept times says it does not know since when', () => {
  const old = look(null, { now: at(20), began: at(20) }).next;
  assert.deepEqual(old.turns, [{ at: iso(20), column: 'ready', turn: null, since: 'unknown' }]);
  const born = look(null, { now: at(20) }).next;
  assert.deepEqual(born.turns, [{ at: made, column: 'ready', turn: null }]);
  // Made while the board was off and seen first in Pre-review: it is filled in from where it started.
  const late = look(null, { now: at(20), sessions: [coder()], pr: pr() }).next;
  assert.deepEqual(late.turns.map((l) => l.column), ['ready', 'building', 'prereview']);
});

test('a ticket that was finished before the board began gets no file', () => {
  assert.equal(look(null, { now: at(20), began: at(19), of: closed, pr: pr(merged) }).next, null);
  const after = look(null, { now: at(20), began: at(14), of: { ...closed, createdAt: made } }).next;
  assert.deepEqual(after.turns, [{ at: iso(15), column: 'done', turn: null, since: 'unknown' }]);
});

test('two looks without a change write nothing, and a dependency that closes gives a new line', () => {
  const of = { body: '**Depends on:** #2' };
  const other = (over) => [issue(2, 'T-2 · Two', over)];
  const first = look(null, { now: at(9), of, others: other() }).next;
  assert.deepEqual(first.turns, [{ at: made, column: 'ready', turn: null, for: [2] }]);
  assert.equal(look(first, { now: at(10), of, others: other() }).next, null);
  const free = look(first, { now: at(11), of, others: other({ state: 'CLOSED' }) }).next;
  assert.deepEqual(free.turns.at(-1), { at: iso(11), column: 'ready', turn: null });
  // And the same for a ticket in Pre-review with a report file that is older than the line.
  const open = look(null, { now: at(12), sessions: [coder()], pr: pr() }).next;
  assert.equal(look(open, { now: at(13), sessions: [coder()], pr: pr() }).next, null);
});

test('a coder with a question gives a line with you, also when a lead started the session; Home does not change', () => {
  const raw = {
    ...coder(), cwd: '/work/shop', originCwd: '/work/shop', spawnedBy: 'local_lead',
    waitsFor: waitsForOf({ lastAssistantUuid: 'u', postTurnSummary: { status_category: 'blocked', needs_action: 'Which colour?', summarizes_uuid: 'u' } }),
  };
  const { sessions, chats } = sessionsOf([raw], '/work/shop');
  assert.equal(sessions[0].waiting, true);
  assert.doesNotMatch(JSON.stringify(sessions), /Which colour/);
  const { card, next } = look(null, { now: at(10), sessions });
  assert.equal(card.column, 'building');
  assert.equal(next.turns.at(-1).turn, 'you');
  assert.equal(turnOf(card), 'coder');
  assert.deepEqual(waitingOf({ cards: [card], briefs: [], chats, choices: [] }), []);
  // The answer came: the turn goes back to the coder, at the time the board sees it.
  const answered = look(next, { now: at(11), sessions: sessionsOf([{ ...raw, waitsFor: null }], '/work/shop').sessions }).next;
  assert.deepEqual(lines(answered).at(-1), ['building', 'coder', iso(11)]);
});

test('a report that says it was written before the pull request gives no time before the line above it', () => {
  const open = look(null, { now: at(10, 5), sessions: [coder()], pr: pr() }).next;
  // `createdAt` in the report (01:00) is typed by the reviewer and is not used; the file is what counts, and it is older still.
  const { next } = look(open, { now: at(11), sessions: [coder()], pr: pr(), report, reportAt: at(2) });
  assert.deepEqual(lines(next).at(-1), ['review', 'you', iso(10)]);
  const times = next.turns.map((l) => Date.parse(l.at));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
});

test('a time after now is now', () => {
  const open = look(null, { now: at(10, 5), sessions: [coder()], pr: pr() }).next;
  const { next } = look(open, { now: at(11), sessions: [coder()], pr: pr(), report, reportAt: at(23) });
  assert.deepEqual(lines(next).at(-1), ['review', 'you', iso(11)]);
});

/** The conflicts after a look at each state of the pull request, an hour apart. */
function conflictsAfter(...states) {
  let file = null;
  states.forEach((state, i) => {
    const merge = state === 'MERGED';
    file = look(file, { now: at(11 + i), sessions: [coder()], ...(merge ? { of: { state: 'CLOSED', closedAt: iso(11 + i) } } : {}), pr: pr(merge ? { state, mergedAt: iso(11 + i), mergeable: 'UNKNOWN' } : { mergeable: state }) }).next ?? file;
  });
  return file.conflicts;
}

test('CONFLICTING, UNKNOWN, CONFLICTING is one conflict', () => {
  assert.deepEqual(conflictsAfter('CONFLICTING', 'UNKNOWN', 'CONFLICTING'), [{ pr: 7, from: iso(11), until: null }]);
});

test('with MERGEABLE in between it is two, and a merge ends an open one', () => {
  assert.deepEqual(conflictsAfter('CONFLICTING', 'MERGEABLE', 'CONFLICTING', 'MERGED'), [
    { pr: 7, from: iso(11), until: iso(12) },
    { pr: 7, from: iso(13), until: iso(14) },
  ]);
  assert.deepEqual(conflictsAfter('UNKNOWN', 'MERGEABLE'), []);
});
