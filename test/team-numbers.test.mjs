// The numbers of "The last 14 days" on Team (AB-127). Every ticket and report here is invented.
process.env.TZ = 'Europe/Amsterdam';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { board, report as reportFile } from './board-on-fake.mjs';
import { issue as fakeIssue, pull as fakePull } from './fake-gh.mjs';
import { unreadOf } from '../public/decision.js';
import { buildBoard } from '../src/board.mjs';
import { finishedTickets, prsOfPeriods, teamNumbers } from '../src/team-numbers.mjs';

const now = new Date('2026-05-28T15:30').getTime();
const pr = (number, mergedAt, more = {}) => ({ number, state: 'MERGED', mergedAt, ...more });
const card = (id, mergedAt, more = {}) => ({ id: String(id), number: id, column: 'done', dropped: false, pr: pr(id + 100, mergedAt), otherPrs: [], ...more });
const report = (...kinds) => ({ findings: kinds.map((kind, i) => ({ title: `Point ${i}`, kind, status: 'open' })) });
const fix = (headSha) => ({ headSha, status: 'sent', note: 'Please' });
const ids = (list) => list.map((x) => x.id);

test('a finished ticket is on Done with a merged pull request, not dropped, and belongs to the day of the merge', () => {
  const issue = (number, more = {}) => ({ number, title: `LS-${number} · Invented`, url: '', state: 'CLOSED', stateReason: 'COMPLETED', body: '', labels: [], createdAt: '2026-04-01T10:00:00Z', updatedAt: '2026-05-27T10:00:00Z', closedAt: '2026-05-27T10:00:00Z', ...more });
  const pull = (number, closes, more = {}) => ({ number, title: 'Invented', url: '', body: '', branch: `b${number}`, headSha: 'a', closes: [closes], checks: [], files: [], state: 'MERGED', mergedAt: '2026-05-14T23:50:00+02:00', createdAt: '2026-05-01T10:00:00Z', updatedAt: '2026-05-14T23:50:00+02:00', ...more });
  const { cards } = buildBoard({
    repo: 'o/r',
    sessions: [],
    reports: {},
    issues: [issue(1), issue(2), issue(3, { stateReason: 'NOT_PLANNED' }), issue(4), issue(5)],
    prs: [pull(11, 1), pull(12, 2, { mergedAt: '2026-05-15T00:10:00+02:00' }), pull(13, 3), pull(14, 4), pull(15, 4, { state: 'OPEN', mergedAt: null }), pull(16, 99, { closes: [] })],
  });
  const got = teamNumbers({ cards, now });
  // 1 just before midnight, 2 just after; both closed two weeks later. 3 is dropped, 4 has an open pull request, 5 has
  // none, and pull request 16 has no ticket.
  assert.deepEqual(got.finished, { last: 1, before: 1 });
  assert.deepEqual(ids(finishedTickets(cards)).sort(), ['1', '2']);
});

test('a ticket counts its report and its security report, once as a ticket with two pull requests, and not without a report', () => {
  const two = card(2, '2026-05-20T10:00:00Z', { otherPrs: [pr(202, '2026-05-12T10:00:00Z'), pr(203, null, { state: 'CLOSED' })] });
  const cards = [card(1, '2026-05-20T10:00:00Z'), two, card(3, '2026-05-21T10:00:00Z'), card(4, '2026-05-22T10:00:00Z')];
  const got = teamNumbers({
    cards,
    now,
    reports: { 101: report('test', 'test'), 102: report('bug'), 202: report('bug', 'bug'), 203: report('docs'), 104: report() },
    security: { 101: report('security') },
  });
  const { last } = got.findings;
  assert.deepEqual([last.points, last.tickets, last.of, last.noReport], [6, 2, 3, 1]);
  assert.deepEqual(last.list, [{ id: '1', count: 3 }, { id: '2', count: 3 }]);
  assert.deepEqual(got.finished, { last: 4, before: 0 });
  assert.deepEqual(got.kinds.map((k) => [k.kind, k.last.points, k.last.tickets]), [['bug', 3, 1], ['test', 2, 1], ['security', 1, 1]]);
  assert.equal(got.comesBack, null);
});

test('a pull request of two tickets counts its findings once, and both tickets; the kind in most tickets comes back the most', () => {
  const together = (id) => card(id, '2026-05-20T10:00:00Z', { pr: pr(300, '2026-05-20T10:00:00Z') });
  const got = teamNumbers({
    cards: [together(1), together(2), card(3, '2026-05-21T10:00:00Z'), card(4, '2026-05-02T10:00:00Z')],
    now,
    reports: { 300: report('docs', undefined), 103: report('test', 'test', 'test', 'docs'), 104: report('test') },
  });
  assert.deepEqual([got.findings.last.points, got.findings.last.tickets, got.findings.last.shared, got.findings.before.shared], [6, 3, true, false]);
  assert.deepEqual(got.kinds.map((k) => [k.kind, k.last.points, k.last.tickets, k.before.points]), [['test', 3, 1, 1], ['docs', 2, 3, 0], ['none', 1, 2, 0]]);
  assert.deepEqual(got.comesBack, { kind: 'docs', tickets: 3 });
});

test('one shared pull request alone never makes a kind come back', () => {
  const together = (id) => card(id, '2026-05-20T10:00:00Z', { pr: pr(300, '2026-05-20T10:00:00Z') });
  const got = teamNumbers({ cards: [together(1), together(2), together(3)], now, reports: { 300: report('test') } });
  assert.deepEqual([got.findings.last.points, got.findings.last.tickets, got.comesBack], [1, 3, null]);
});

test('a ticket the board knows no review of says nothing about rounds', () => {
  const cards = [card(1, '2026-05-20T10:00:00Z'), card(2, '2026-05-21T10:00:00Z'), card(3, '2026-05-02T10:00:00Z')];
  const got = teamNumbers({ cards, now });
  assert.deepEqual([got.rounds.last.of, got.rounds.last.unreviewed, got.rounds.before.of], [0, 2, 0]);
  // A request to fix without a report is a round all the same, and a kept copy of a report is a review.
  const some = teamNumbers({ cards, now, byPr: { 101: { fixes: [fix('a')] }, 102: { reports: [report()] } } });
  assert.deepEqual([some.rounds.last.tickets, some.rounds.last.of], [1, 2]);
});

test('a report that can’t be read is not "no report": its ticket is not counted, and its rounds are "at least"', () => {
  const cards = [card(1, '2026-05-20T10:00:00Z'), card(2, '2026-05-21T10:00:00Z')];
  const got = teamNumbers({ cards, now, reports: { 101: report('bug'), 102: report('bug') }, unreadable: ['102'] });
  assert.deepEqual([got.findings.last.points, got.findings.last.of, got.findings.last.noReport, got.findings.last.unread], [1, 1, 0, 1]);
  assert.deepEqual([got.rounds.last.of, got.rounds.last.atLeast], [2, true]);
});

test('repair rounds are counted per ticket with a round, and say "at least" where the board knows no more', () => {
  const cards = [card(1, '2026-05-20T10:00:00Z'), card(2, '2026-05-21T10:00:00Z'), card(3, '2026-05-22T10:00:00Z'), card(4, '2026-05-02T10:00:00Z')];
  const byPr = { 101: { fixes: [fix('a')] }, 102: { fixes: [fix('a'), fix('b')] }, 104: { fixes: [fix('a')] } };
  const reports = { 101: report(), 102: report(), 103: report(), 104: report() };
  const got = teamNumbers({ cards, now, byPr, reports });
  assert.deepEqual(got.rounds.last, { tickets: 2, of: 3, unreviewed: 0, atLeast: false, list: [{ id: '2', rounds: 2, atLeast: false }, { id: '1', rounds: 1, atLeast: false }] });
  assert.equal(got.rounds.before.tickets, 1);
  // A file of a round that can't be read: there may have been one.
  assert.equal(teamNumbers({ cards, now, reports, byPr: { ...byPr, 103: { broken: true } } }).rounds.last.atLeast, true);
  const late = teamNumbers({ cards, now, byPr: { 101: { fixes: [{ ...fix('a'), late: true }] } } });
  assert.deepEqual(late.rounds.last.list, [{ id: '1', rounds: 1, atLeast: true }]);
});

test('a project where nothing was ever finished says so', () => {
  assert.equal(teamNumbers({ cards: [], now }).any, false);
  assert.equal(teamNumbers({ cards: [card(1, '2026-01-02T10:00:00Z')], now }).any, true);
});

test('the server gives the numbers of the merged tickets, with the rounds and reports of this computer, also which it can\u2019t read', async (t) => {
  const merged = new Date(Date.now() - 86_400_000).toISOString();
  const closes = (n) => ({ state: 'MERGED', mergedAt: merged, closingIssuesReferences: { pageInfo: { hasNextPage: false }, nodes: [{ number: n, repository: { nameWithOwner: 'o/r' } }] } });
  const b = await board(t, {
    start: { issues: [1, 2, 3].map((n) => fakeIssue(n, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: merged })), prs: [fakePull(5, closes(1)), fakePull(6, closes(2)), fakePull(7, closes(3))] },
    prepare: async (dir) => {
      await reportFile(dir);
      await writeFile(join(dir, 'data', 'p', 'reviews', '6.json'), 'not json');
      await writeFile(join(dir, 'data', 'p', 'reviews', '7-security.json'), 'not json');
      await mkdir(join(dir, 'data', 'p', 'reviews', 'rounds'), { recursive: true });
      await writeFile(join(dir, 'data', 'p', 'reviews', 'rounds', '5-abc.json'), 'not json');
    },
  });
  const { numbers, asOf, notices } = await b.get();
  assert.deepEqual([numbers.finished.last, numbers.findings.last.points, numbers.findings.last.of, numbers.findings.last.unread], [3, 2, 1, 2]);
  // An old copy that can't be read is said, and leaves Home and Overview sure of what waits (D49).
  const copy = notices.filter((n) => n.startsWith('The board can\u2019t read an earlier review round'));
  assert.equal(copy.length, 1);
  assert.equal(unreadOf({ notices: copy }), null);
  assert.equal(asOf, undefined);
});

test('the server still gives the page when the folder of kept review rounds can\u2019t be opened, and says so', async (t) => {
  const merged = new Date(Date.now() - 86_400_000).toISOString();
  const b = await board(t, {
    start: { issues: [fakeIssue(1, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: merged })], prs: [fakePull(5, { state: 'MERGED', mergedAt: merged, closingIssuesReferences: { pageInfo: { hasNextPage: false }, nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] },
    prepare: async (dir) => {
      await mkdir(join(dir, 'data', 'p', 'reviews'), { recursive: true });
      await writeFile(join(dir, 'data', 'p', 'reviews', 'rounds'), 'a file where a folder belongs');
    },
  });
  const { numbers, notices } = await b.get();
  assert.equal(numbers.finished.last, 1);
  assert.equal(numbers.rounds, null);
  const lines = notices.filter((n) => n.startsWith('The board can\u2019t read the kept review rounds: '));
  assert.equal(lines.length, 1);
  assert.equal(unreadOf({ notices: lines }), null);
});

test('only the pull requests of the finished tickets of the two periods are asked for their rounds', () => {
  const cards = [card(1, '2026-05-27T10:00:00'), card(2, '2026-05-10T10:00:00'), card(3, '2026-03-01T10:00:00'), card(4, '2026-05-27T10:00:00', { dropped: true })];
  assert.deepEqual([...prsOfPeriods(cards, now)], [101, 102]);
});
