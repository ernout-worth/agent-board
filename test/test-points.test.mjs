// The points that stand on Input from a test report (AB-69). Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { testsOfPage } from '../src/test-reports.mjs';
import { dropRecord, MAX_REASON, readTestPoints, testPoints } from '../src/test-points.mjs';
import { removeTempDir } from './temp-dir.mjs';

const finding = (title, more = {}) => ({
  kind: 'bug', sure: true, status: 'open', title, plain: `${title}.`, why: 'Invented.', source: 'The brief.', steps: ['Open the shop', 'Open the cart'],
  expected: 'It works.', seen: 'It does not.', width: 390, ...more,
});
/** Reports as the board hands them over: what `testsOfPage` makes of the files. */
const pageReports = (...reports) => testsOfPage({ project: { id: 'shop' }, tests: { reports, problems: [] } }).reports;
const reports = () => pageReports(
  { n: 2, createdAt: '2026-05-04T12:00:00Z', brief: 'Vouchers', findings: [finding('The voucher is not taken off')] },
  {
    n: 1,
    createdAt: '2026-05-03T12:00:00Z',
    brief: 'Gift-Cards',
    findings: [
      finding('The pay button is cut off'),
      finding('The total jumps', { sure: false }),
      finding('A larger button', { kind: 'improvement' }),
      finding('Should an empty cart show more?', { kind: 'question', sure: undefined }),
    ],
  },
);
const briefs = [{ slug: 'gift-cards', epic: 12 }, { slug: 'vouchers', epic: 13 }];
const epics = [{ number: 12, name: 'Gift cards', url: 'https://example.test/12', state: 'OPEN' }, { number: 13, name: 'Vouchers', url: 'https://example.test/13', state: 'CLOSED' }];
const titles = (points) => points.map((p) => p.title);
const record = (report, title, more = {}) => ({ report, title, status: 'dropped', reason: '', at: '2026-05-05T12:00:00.000Z', ...more });

test('the sure bugs of two reports stand on Input, each under its epic or under none', () => {
  const { points, dropped, problems } = testPoints({ reports: reports(), briefs, epics });
  assert.deepEqual(titles(points), ['The pay button is cut off', 'The voucher is not taken off']);
  assert.deepEqual(points.map((p) => p.epic), [{ number: 12, name: 'Gift cards', url: 'https://example.test/12' }, null], 'a closed epic is no epic');
  assert.deepEqual(dropped, []);
  assert.deepEqual(problems, []);
});

test('a sure bug that its report calls solved is not on Input, and can’t be dropped', () => {
  const solved = pageReports({ n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('One', { status: 'resolved' }), finding('', { status: 'resolved' }), finding('Two')] });
  const { points, problems } = testPoints({ reports: solved });
  assert.deepEqual(titles(points), ['Two']);
  assert.deepEqual(problems, [], 'nothing is left to do with a solved bug, so no line about it');
  assert.throws(() => drop({ reports: solved, title: 'One' }), /This point is not on Input\./);
});

test('a point holds what the opened point shows, and says where it comes from', () => {
  const [point] = testPoints({ reports: reports(), briefs, epics }).points;
  assert.deepEqual({ ...point, epic: null }, {
    from: 'test', kind: 'bug', report: 1, title: 'The pay button is cut off', at: '2026-05-03T12:00:00Z', epic: null, plain: 'The pay button is cut off.',
    source: 'The brief.', steps: ['Open the shop', 'Open the cart'], expected: 'It works.', seen: 'It does not.', width: 390,
  });
});

test('a report without a brief, or with a brief without an epic, gives points under no epic', () => {
  const two = pageReports({ n: 1, createdAt: '2026-05-03T12:00:00Z', asked: 'the cart', findings: [finding('One')] }, { n: 2, createdAt: '2026-05-04T12:00:00Z', brief: 'unknown', findings: [finding('Two')] });
  assert.deepEqual(testPoints({ reports: two, briefs, epics }).points.map((p) => p.epic), [null, null]);
});

test('a dropped point is not on Input, and the same title of another report stays', () => {
  const same = pageReports(...[1, 2].map((n) => ({ n, createdAt: '2026-05-03T12:00:00Z', findings: [finding('The pay button is cut off ')] })));
  const saved = [record(1, ' The pay button is cut off', { reason: 'Meant so' })];
  const { points, dropped } = testPoints({ reports: same, saved });
  assert.deepEqual(points.map((p) => p.report), [2]);
  assert.deepEqual(dropped, saved, 'Tests says why it was dropped');
});

test('a dropped point hides only itself, not another one of its report', () => {
  const two = pageReports({ n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('One'), finding('Two')] });
  assert.deepEqual(titles(testPoints({ reports: two, saved: [record(1, 'One')] }).points), ['Two']);
});

test('a saved file that says something else than dropped hides nothing', () => {
  // Room for what is noted with a point later, such as the number of its issue. A point of the user has no report.
  const saved = [record(1, 'The pay button is cut off', { status: 'asked', issue: 7 }), { title: 'The pay button is cut off', status: 'dropped' }];
  assert.equal(testPoints({ reports: reports(), saved }).points.length, 2);
});

test('a title that stands twice in one report is one point', () => {
  const twice = pageReports({ n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('One'), finding('One ')] });
  assert.deepEqual(titles(testPoints({ reports: twice }).points), ['One']);
});

test('what keeps a bug off Input gets a line, and the rest stands', () => {
  const broken = pageReports(
    { n: 1, createdAt: '2026-05-03T12:00:00Z', findings: 'none' },
    { n: 2, createdAt: '2026-05-04T12:00:00Z', findings: [finding('  '), finding('Two')] },
  );
  const { points, problems } = testPoints({ reports: broken });
  assert.deepEqual(titles(points), ['Two']);
  assert.deepEqual(problems, ['The findings of test report 1 can’t be read, so none of its bugs is on Input.', 'Test report 2 has a sure bug without a title, so it is not on Input.']);
});

/** The folder data/shop/test-points/ with these files. */
async function folder(t, files) {
  const base = await mkdtemp(join(tmpdir(), 'test-points-'));
  t.after(() => removeTempDir(base));
  const dir = join(base, 'data', 'shop', 'test-points');
  await mkdir(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
  return dir;
}

test('a broken file gives one line and hides no other one', async (t) => {
  const kept = record(2, 'The voucher is not taken off', { issue: 7 });
  const dir = await folder(t, { '1.json': '{', '2.json': JSON.stringify(kept) });
  const { saved, problems } = await readTestPoints(dir);
  assert.deepEqual(saved, [kept], 'a file keeps every field it has');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^The board can’t read data\/shop\/test-points\/1\.json \(it is not valid JSON: .*\), so a point you dropped can be on Input again\.$/);
  assert.deepEqual(titles(testPoints({ reports: reports(), saved }).points), ['The pay button is cut off']);
});

test('a file without a title, a status or a right report number gets its line', async (t) => {
  const files = [{ report: 1, status: 'dropped' }, { report: 1, title: 'One' }, { report: '1', title: 'One', status: 'dropped' }, null];
  const dir = await folder(t, Object.fromEntries(files.map((value, i) => [`${i + 1}.json`, JSON.stringify(value)])));
  const { saved, problems } = await readTestPoints(dir);
  assert.deepEqual(saved, []);
  assert.equal(problems.length, 4);
  assert.match(problems[2], /3\.json \(it has a "report" that is no number of a test report\)/);
});

test('a point that does not come from a report is read without a complaint', async (t) => {
  const own = { title: 'The list of vouchers', status: 'open' };
  assert.deepEqual(await readTestPoints(await folder(t, { '1.json': JSON.stringify(own) })), { saved: [own], problems: [] });
});

test('no folder is no point saved, and a folder that can’t be opened says so', async (t) => {
  const dir = await folder(t, {});
  assert.deepEqual(await readTestPoints(join(dir, 'none')), { saved: [], problems: [] });
  await writeFile(join(dir, 'file'), '');
  const { problems } = await readTestPoints(join(dir, 'file'));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /can’t read the folder .*test-points \(ENOTDIR\)/);
});

const drop = (more) => dropRecord({ reports: reports(), saved: [], report: 1, title: 'The pay button is cut off', now: new Date('2026-05-05T12:00:00Z'), ...more });

test('a good click on Drop gives the file to save', () => {
  assert.deepEqual(drop({ title: ' The pay button is cut off ', reason: '  Meant so  ' }), record(1, 'The pay button is cut off', { reason: 'Meant so' }));
  assert.equal(drop().reason, '', 'the reason may be left empty');
  assert.equal(drop({ saved: [record(1, 'The pay button is cut off', { status: 'asked' })] }).status, 'dropped', 'only a drop takes a point away');
  assert.equal(drop({ reason: 'x'.repeat(MAX_REASON) }).reason.length, MAX_REASON);
});

test('Drop is refused for a point that is not on Input', () => {
  const not = /This point is not on Input\./;
  for (const more of [{ title: 'No such point' }, { report: 2 }, { report: '1' }, { title: 'The total jumps' }, { title: 'A larger button' }, { title: undefined }]) assert.throws(() => drop(more), not, JSON.stringify(more));
});

test('Drop is refused for a point that is gone already', () => {
  assert.throws(() => drop({ saved: [record(1, 'The pay button is cut off')] }), /This point was dropped already\./);
});

test('Drop is refused for a reason that is too long or no text', () => {
  assert.throws(() => drop({ reason: 'x'.repeat(MAX_REASON + 1) }), /Keep the reason under 300 characters\. It is 301 now\./);
  assert.throws(() => drop({ reason: 5 }), /Give the reason as text\./);
});
