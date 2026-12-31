// The bugs that were found after merging (AB-131). Every report, issue and finding here is invented.
process.env.TZ = 'Europe/Amsterdam';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { bugsRowHtml } from '../public/bugs-row.js';
import { bugsFound } from '../src/bugs.mjs';
import { board } from './board-on-fake.mjs';
import { issue as fakeIssue } from './fake-gh.mjs';

const now = new Date('2026-05-28T15:30').getTime();
const issue = (number, labels = ['feedback', 'kind:bug'], more = {}) => ({ number, title: `FB-${number} · Report ${number}`, url: `https://example.test/${number}`, state: 'OPEN', stateReason: null, labels, body: '', createdAt: '2026-05-20T10:00:00Z', ...more });
const finding = (title, more = {}) => ({ kind: 'bug', sure: true, resolved: false, title, ...more });
const report = (n, at, ...findings) => ({ n, at, findings });
const tests = (...reports) => ({ reports, unread: false });
const found = (more) => bugsFound({ isPrivate: true, now, ...more });
const titles = (period) => period.list.map((x) => x.title);

test('a bug report of the app counts on the day it was made, unless it was rejected or is no bug', () => {
  const got = found({
    cards: [{ id: '2', number: 2 }],
    issues: [
      issue(1),
      issue(2, ['feedback', 'kind:bug', 'status:ticket'], { createdAt: '2026-05-02T10:00:00Z' }),
      issue(3, ['feedback', 'kind:bug', 'status:rejected']),
      issue(4, ['feedback', 'kind:bug'], { state: 'CLOSED', stateReason: 'NOT_PLANNED' }),
      issue(5, ['feedback']),
      issue(7, ['kind:bug']),
      issue(8, ['feedback', 'kind:bug'], { createdAt: '2026-04-01T10:00:00Z' }),
    ],
  });
  assert.deepEqual(got.last.list, [{ from: 'app', at: Date.parse('2026-05-20T10:00:00Z'), title: 'Report 1', number: 1, url: 'https://example.test/1', card: null, report: null }]);
  assert.deepEqual(got.before.list.map((x) => [x.number, x.card]), [[2, '2']]);
  assert.deepEqual([got.state, got.app, got.tester], ['counted', 'yes', false]);
});

test('a bug you typed on Input counts as yours, unless it was rejected, and only in a private repository', () => {
  const typed = (number, labels = ['idea', 'kind:bug'], more = {}) => issue(number, labels, { title: `Typed ${number}`, ...more });
  const issues = [typed(1), typed(2, ['idea', 'kind:bug', 'status:rejected']), typed(3, ['idea', 'kind:bug'], { state: 'CLOSED', stateReason: 'NOT_PLANNED' }), typed(4, ['idea']), typed(5, ['kind:bug']), typed(6, ['idea', 'kind:feedback'])];
  const got = found({ issues });
  assert.deepEqual(got.last.list, [{ from: 'you', at: Date.parse('2026-05-20T10:00:00Z'), title: 'Typed 1', number: 1, url: 'https://example.test/1', card: null, report: null }]);
  // Without a tester and without reports from an app, what you typed is how the board is told.
  assert.deepEqual([got.state, got.app, got.you, got.tester], ['counted', 'none', true, false]);
  assert.deepEqual([found({ issues: [typed(2, ['idea', 'kind:bug', 'status:rejected'])] }).state, found({ issues: [typed(4, ['idea'])] }).state], ['counted', 'not-measured']);
  for (const isPrivate of [false, null]) {
    const hidden = found({ isPrivate, issues });
    assert.deepEqual([hidden.last.list, hidden.you], [[], false]);
    assert.doesNotMatch(JSON.stringify(hidden), /Typed|example\.test/);
  }
});

test('a bug of the tester counts when the tester was sure or you picked it, not when you dropped it or it is no bug', () => {
  const got = found({
    tests: tests(report(1, '2026-05-20T10:00:00Z', finding('Sure'), finding('Unsure', { sure: false }), finding('Picked', { sure: false }), finding('Dropped'), finding('Solved', { resolved: true }), finding('Better', { kind: 'improvement' }), finding('Ticketed'))),
    saved: [{ report: 1, title: 'Picked', status: 'asked' }, { report: 1, title: ' Dropped ', status: 'dropped' }, { report: 1, title: 'Ticketed', status: 'posted', issue: 9, url: 'https://github.com/o/r/issues/9' }],
    // Another ticket stands first: a bug goes to its own.
    cards: [{ id: '1', number: 1 }, { id: '9', number: 9 }],
  });
  assert.deepEqual(titles(got.last), ['Sure', 'Picked', 'Solved', 'Ticketed']);
  assert.deepEqual(got.last.list[3], { from: 'tester', at: Date.parse('2026-05-20T10:00:00Z'), title: 'Ticketed', number: 9, url: 'https://github.com/o/r/issues/9', card: '9', report: 1 });
});

test('a point you sent to Input counts, unless you dropped it after that or it is no bug', () => {
  const unsure = (title) => finding(title, { sure: false });
  const got = found({
    tests: tests(report(1, '2026-05-20T10:00:00Z', unsure('Sent'), unsure('Sent, then dropped'), finding('Sent improvement', { kind: 'improvement' }), finding('Sent question', { kind: 'question' }))),
    saved: [{ report: 1, title: 'Sent', status: 'picked' }, { report: 1, title: 'Sent, then dropped', status: 'dropped' }, { report: 1, title: 'Sent improvement', status: 'picked' }, { report: 1, title: 'Sent question', status: 'picked' }],
  });
  assert.deepEqual(titles(got.last), ['Sent']);
});

test('every click is a file of its own, so what you did last decides, also over two reports', () => {
  const two = tests(report(1, '2026-05-02T10:00:00Z', finding('Unsure', { sure: false }), finding('Sure')), report(2, '2026-05-20T10:00:00Z', finding('Unsure', { sure: false }), finding('Sure')));
  const did = (n, title, status, day, more) => ({ report: n, title, status, at: `2026-05-${day}T10:00:00Z`, ...more });
  const after = (...saved) => titles(found({ tests: two, saved }).before).sort();
  assert.deepEqual(after(did(1, 'Unsure', 'picked', '03'), did(1, 'Unsure', 'dropped', '04')), ['Sure']);
  assert.deepEqual(after(did(1, 'Unsure', 'picked', '06'), did(2, 'Unsure', 'dropped', '21')), ['Sure']);
  assert.deepEqual(after(did(1, 'Unsure', 'dropped', '06'), did(2, 'Unsure', 'picked', '21')), ['Sure', 'Unsure']);
  // The order of the files says nothing, and at one and the same time the drop wins.
  assert.deepEqual(after(did(1, 'Sure', 'picked', '04'), did(1, 'Sure', 'dropped', '04')), []);
  // A click on a report that doesn't name the finding is about another point.
  assert.deepEqual(after(did(3, 'Sure', 'dropped', '21')), ['Sure']);
  // A ticket that is there stays.
  assert.deepEqual(after(did(1, 'Sure', 'posted', '03', { issue: 4 }), did(2, 'Sure', 'dropped', '21')), ['Sure']);
});

test('capitals, spaces and a full stop at the end make no other finding', () => {
  const got = found({
    tests: tests(report(1, '2026-05-02T10:00:00Z', finding('Total is wrong')), report(2, '2026-05-20T10:00:00Z', finding('total is  wrong.')), report(3, '2026-05-21T10:00:00Z', finding('Total is not right'))),
    saved: [],
  });
  assert.deepEqual([titles(got.last), titles(got.before)], [['Total is not right'], ['Total is wrong']]);
  assert.deepEqual(titles(found({ tests: tests(report(2, '2026-05-20T10:00:00Z', finding('Total is wrong.'))), saved: [{ report: 2, title: 'total is wrong', status: 'dropped' }] }).last), []);
});

test('a report without a readable date is said, and takes no dated bug away', () => {
  const got = found({ tests: tests(report(1, 'yesterday', finding('Both'), finding('Only here')), report(2, '2026-05-20T10:00:00Z', finding('Both'))) });
  assert.deepEqual(got.last.list.map((x) => [x.title, x.report]), [['Both', 2]]);
  assert.deepEqual([got.unreadReports, got.last.atLeast, got.before.atLeast], [true, true, true]);
});

test('the same finding in two reports counts once, on the first day, and dropping it anywhere drops it', () => {
  const two = tests(report(2, '2026-05-20T10:00:00Z', finding('Again'), finding('Later sure'), finding('Gone')), report(1, '2026-05-02T10:00:00Z', finding('Again'), finding('Later sure', { sure: false }), finding('Gone')));
  const got = found({ tests: two, saved: [{ report: 2, title: 'Gone', status: 'dropped' }] });
  assert.deepEqual([titles(got.last), titles(got.before)], [[], ['Again', 'Later sure']]);
  assert.equal(got.before.list[0].report, 1);
  // Dropped in the first report and picked from the second: you picked it after all.
  assert.deepEqual(titles(found({ tests: two, saved: [{ report: 1, title: 'Gone', status: 'dropped' }, { report: 2, title: 'Gone', status: 'posted', issue: 4, url: 'javascript:alert(1)' }] }).before), ['Again', 'Later sure', 'Gone']);
  assert.equal(found({ tests: two, saved: [{ report: 2, title: 'Gone', status: 'posted', issue: 4, url: 'javascript:alert(1)' }] }).before.list[2].url, null);
  // Without a title two findings can't be told to be the same.
  assert.equal(found({ tests: tests(report(1, '2026-05-20T10:00:00Z', finding(null), finding(null))) }).last.list.length, 2);
});

test('a public repository gives no title and no number of its reports from the app', () => {
  for (const isPrivate of [false, null, undefined, 'true']) {
    const got = found({ isPrivate, issues: [issue(1)], tests: tests(report(1, '2026-05-20T10:00:00Z', finding('From the tester'))) });
    assert.deepEqual(got.last.list.map((x) => x.from), ['tester'], String(isPrivate));
    assert.doesNotMatch(JSON.stringify(got), /Report 1|example\.test/);
  }
  assert.equal(found({ isPrivate: false, issues: [issue(1)] }).app, 'public');
});

test('no tester and no bug reports is "not measured", one of the two with nothing found is "counted"', () => {
  assert.equal(found({}).state, 'not-measured');
  assert.equal(found({ isPrivate: false }).state, 'not-measured');
  assert.equal(found({ hasRepo: false, isPrivate: null }).state, 'not-measured');
  assert.equal(found({ tester: true }).state, 'counted');
  const app = found({ issues: [issue(1, ['feedback'])] });
  assert.deepEqual([app.state, app.app, app.last.list], ['counted', 'yes', []]);
  // GitHub not read: it can't be told whether reports come in.
  assert.deepEqual([found({ isPrivate: null }).state, found({ isPrivate: null }).app], ['unknown', 'unknown']);
  const tester = found({ isPrivate: null, tester: true });
  assert.deepEqual([tester.state, tester.last.atLeast], ['counted', true]);
});

test('nothing tested, a report that can’t be read and a dropped file that can’t be read stay apart', () => {
  const none = found({ tester: true, tests: tests(report(1, '2026-05-20T10:00:00Z')) });
  assert.deepEqual([none.last.testReports, none.before.testReports, none.last.atLeast, none.unreadReports, none.unreadDropped], [1, 0, false, false, false]);
  const unread = found({ tests: { reports: [], unread: true } });
  assert.deepEqual([unread.state, unread.unreadReports, unread.last.atLeast, unread.before.atLeast], ['counted', true, true, true]);
  assert.equal(found({ tests: tests({ n: 1, at: '2026-05-20T10:00:00Z', findings: null }) }).unreadReports, true);
  assert.equal(found({ tester: true, savedUnread: true }).unreadDropped, true);
});

test('the server hands the page the bugs: of the app only for a private repository, and of the tester with your clicks and its ticket', async (t) => {
  const at = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const app = fakeIssue(7, { title: 'A report of the app', createdAt: at, labels: { nodes: [{ name: 'feedback' }, { name: 'kind:bug' }] } });
  const found = (title) => ({ kind: 'bug', sure: true, status: 'open', title, plain: 'Invented.', why: 'Invented.' });
  const prepare = async (dir) => {
    const data = join(dir, 'data', 'p');
    await mkdir(join(data, 'tests'), { recursive: true });
    await writeFile(join(data, 'tests', '1.json'), JSON.stringify({ createdAt: at, commit: 'a'.repeat(40), findings: [found('Found by walking through'), found('Dropped by you')] }));
    await mkdir(join(data, 'test-points'), { recursive: true });
    await writeFile(join(data, 'test-points', '1.json'), '{"half');
    await writeFile(join(data, 'test-points', '2.json'), JSON.stringify({ report: 1, title: 'Dropped by you', status: 'dropped' }));
    await writeFile(join(data, 'test-points', '3.json'), JSON.stringify({ report: 1, title: 'Found by walking through', status: 'posted', issue: 3 }));
  };
  for (const isPrivate of [true, false]) {
    // Another ticket stands first: the bug goes to its own.
    const b = await board(t, { start: { isPrivate, issues: [fakeIssue(1), fakeIssue(3), app] }, prepare });
    const page = await b.get('?refresh');
    const { bugs } = page.numbers;
    assert.deepEqual([bugs.app, bugs.unreadDropped], [isPrivate ? 'yes' : 'public', true]);
    assert.deepEqual(bugs.last.list.map((x) => x.from).sort(), isPrivate ? ['app', 'tester'] : ['tester']);
    assert.equal(page.cards.find((c) => c.id === bugs.last.list.find((x) => x.from === 'tester').card)?.number, 3);
    assert.equal(JSON.stringify(bugs).includes('A report of the app'), isPrivate);
  }
});

test('the server says of a tester who has not tested yet that there is one, also when the settings can’t be read', async (t) => {
  const b = await board(t, { start: { isPrivate: true, issues: [fakeIssue(1)] }, roles: ['tester'] });
  const bugs = async () => (await b.get('?refresh')).numbers.bugs;
  const first = await bugs();
  assert.deepEqual([first.state, first.tester, first.last.testReports], ['counted', true, 0]);
  assert.match(bugsRowHtml({ id: 'p', cards: [] }, first), /Nobody looked/);
  // A settings file that can’t be read takes nothing with it.
  await writeFile(join(b.dir, 'team', 'settings.json'), '{"half');
  assert.equal((await bugs()).tester, true);
});
