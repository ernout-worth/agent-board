// Whose turn a ticket is, on cards the board itself makes from invented data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBoard } from '../src/board.mjs';
import { turnOf } from '../src/turns.mjs';
import { issue, pull } from './demo.mjs';

const card = ({ of = {}, pr = null, report = null, fix = null } = {}) =>
  buildBoard({ repo: 'example/demo', issues: [issue(1, 'T-1 · One', of)], prs: pr ? [pr] : [], sessions: [], reports: report ? { 7: report } : {}, fixes: fix ? { 7: fix } : {} }).cards[0];
const pr = (over) => pull(7, 'T-1 · One', { closes: [1], ...over });
const report = { headSha: 'a'.repeat(40), findings: [] };

test('every column has its turn', () => {
  const cases = [
    [card({ of: { labels: ['brief'] } }), 'brief', null],
    [card(), 'ready', null],
    [card({ of: { labels: ['building'] } }), 'building', 'coder'],
    [card({ pr: pr() }), 'prereview', 'reviewer'],
    [card({ pr: pr(), report }), 'review', 'you'],
    [card({ of: { state: 'CLOSED' } }), 'done', null],
  ];
  for (const [c, column, turn] of cases) assert.deepEqual([c.column, turnOf(c)], [column, turn]);
});

test('before the review a failing check is for the coder', () => {
  const failing = card({ pr: pr({ checks: [{ name: 'build', result: 'FAILURE', url: null }] }) });
  assert.deepEqual([failing.column, turnOf(failing)], ['prereview', 'coder']);
  const running = card({ pr: pr({ checks: [{ name: 'build', result: 'PENDING', url: null }] }) });
  assert.equal(turnOf(running), 'reviewer');
});

test('a fix that was asked for is for the coder; "My review is done" leaves it with you', () => {
  const asked = card({ pr: pr(), report, fix: { headSha: 'a'.repeat(40), status: 'new' } });
  assert.deepEqual([asked.column, turnOf(asked)], ['building', 'coder']);
  assert.equal(turnOf(card({ pr: pr(), report, fix: { kind: 'reviewed', headSha: 'a'.repeat(40) } })), 'you');
});
