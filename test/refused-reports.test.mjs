// When the lead hears of a report the board refused (AB-300). Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { quoted, refusedReports, WAIT } from '../src/refused-reports.mjs';
import { removeTempDir } from './temp-dir.mjs';

const HEAD = 'a'.repeat(40);
const work = (more = {}) => ({ state: 'stopped', why: 'it is not complete: part must be one of the parts of the map', kind: 'report', session: 'local_r', at: 1000, ...more });
const card = (more = {}) => ({ key: 'A-1', pr: { number: 5, state: 'OPEN', headSha: HEAD }, reviewerWork: work(), ...more });

/** A board's folder of its own. `look` asks at `now` what is due for these cards. */
async function world(t) {
  const root = await mkdtemp(join(tmpdir(), 'refused-'));
  t.after(() => removeTempDir(root));
  const look = (now, cards = [card()], more = {}) => refusedReports({ root, id: 'p', cards, now, ...more });
  return { root, look, file: join(root, 'data', 'p', 'refused-reports.json') };
}

test('a report that is refused for two minutes gives one notice, not sooner and not twice', async (t) => {
  const { look } = await world(t);
  assert.deepEqual(await look(0), []);
  assert.deepEqual(await look(WAIT - 1), []);
  const [notice, ...rest] = await look(WAIT);
  assert.deepEqual(rest, []);
  assert.deepEqual([notice.kind, notice.project, notice.pr, notice.tickets, notice.session], ['report-refused', 'p', 5, ['A-1'], 'local_r']);
  assert.equal(notice.reason, '"it is not complete: part must be one of the parts of the map"');
  assert.match(notice.message, /report of the reviewer on PR #5 \(A-1\)\. Ask the session local_r of the reviewer to correct exactly this in its report, and nothing else in it\./);
  assert.ok(notice.message.endsWith(notice.reason));
  assert.deepEqual(await look(WAIT + 1), []);
  assert.deepEqual(await look(10 * WAIT), []);
});

test('another reason, and a report that changed, come again after their own two minutes', async (t) => {
  const { look } = await world(t);
  await look(0);
  assert.equal((await look(WAIT)).length, 1);
  for (const more of [{ why: 'its date is in the future' }, { at: 2000 }, { session: 'local_s' }]) {
    const cards = [card({ reviewerWork: work(more) })];
    const from = 10 * WAIT;
    assert.deepEqual(await look(from, cards), [], JSON.stringify(more));
    assert.equal((await look(from + WAIT, cards)).length, 1, JSON.stringify(more));
  }
  // And the first one again was said already.
  await look(20 * WAIT);
  assert.deepEqual(await look(30 * WAIT), []);
});

test('the two minutes are those of one reason, and start again after anything else', async (t) => {
  const { look } = await world(t);
  await look(0);
  const other = [card({ reviewerWork: work({ at: 2000 }) })];
  assert.deepEqual(await look(WAIT, other), []);
  for (const gap of [{ state: 'working', since: 0 }, work({ kind: 'changing' }), undefined]) {
    await look(2 * WAIT, other);
    await look(3 * WAIT - 1, [card({ reviewerWork: gap })]);
    assert.deepEqual(await look(10 * WAIT, other.map((c) => ({ ...c, reviewerWork: work({ at: 3000 }) }))), []);
    assert.deepEqual(await look(10 * WAIT + 1, [card({ reviewerWork: gap })]), []);
    assert.deepEqual(await look(20 * WAIT, other.map((c) => ({ ...c, reviewerWork: work({ at: 3000 }) }))), [], JSON.stringify(gap));
    await look(20 * WAIT, [card({ reviewerWork: undefined, report: { headSha: HEAD } })]);
  }
});

test('a report that is taken after all ends it', async (t) => {
  const { look, file } = await world(t);
  await look(0);
  await look(WAIT);
  await look(2 * WAIT, [card({ reviewerWork: undefined, report: { headSha: HEAD } })]);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {});
  // The same refusal afterwards is a new one.
  await look(3 * WAIT);
  assert.equal((await look(4 * WAIT)).length, 1);
});

test('after a restart what was said stays said: it is in a file', async (t) => {
  const { look, file } = await world(t);
  await look(0);
  assert.equal((await look(WAIT)).length, 1);
  assert.match(await readFile(file, 'utf8'), /local_r/);
  // Every look reads the file anew, so this is what a new `watch` does.
  assert.deepEqual(await look(10 * WAIT), []);
  await writeFile(file, 'not json');
  await look(20 * WAIT);
  assert.equal((await look(21 * WAIT)).length, 1, 'a broken file counts as none');
  await writeFile(file, '[]');
  await look(30 * WAIT);
  assert.equal((await look(31 * WAIT)).length, 1, 'and so does one of the wrong shape');
});

test('a report that lay refused for two minutes already comes at the first look, and once', async (t) => {
  const { look } = await world(t);
  const lying = [card({ reviewerWork: work({ at: 1000, stoppedAt: 2000 }) })];
  // The later of the two counts: written, and the session stopped.
  assert.deepEqual(await look(2000 + WAIT - 1, lying), []);
  assert.equal((await look(2000 + WAIT, lying)).length, 1);
  assert.deepEqual(await look(2000 + 3 * WAIT, lying), []);
  const written = [card({ reviewerWork: work({ at: 9000, stoppedAt: 3000 }) })];
  assert.deepEqual(await look(9000 + WAIT - 1, written), []);
  assert.equal((await look(9000 + WAIT, written)).length, 1);
});

test('what stands on the board’s side counts from when it was seen, and so does a report without its times', async (t) => {
  const { look } = await world(t);
  for (const more of [{ kind: 'board', at: 1000, stoppedAt: 2000 }, { at: undefined, stoppedAt: 2000 }, { at: 3000, stoppedAt: undefined }]) {
    const cards = [card({ reviewerWork: work(more) })];
    assert.deepEqual(await look(100 * WAIT, cards), [], JSON.stringify(more));
    assert.equal((await look(101 * WAIT, cards)).length, 1, JSON.stringify(more));
  }
});

test('on pause nothing is given or written down, so it comes after Play', async (t) => {
  const { look, file } = await world(t);
  await look(0);
  const saved = await readFile(file, 'utf8');
  assert.deepEqual(await look(WAIT, [card()], { paused: true }), []);
  assert.equal(await readFile(file, 'utf8'), saved);
  assert.equal((await look(WAIT)).length, 1);
});

test('no report, a reviewer at work, an older commit, an older file and a file that just changed give no notice', async (t) => {
  const { root, look } = await world(t);
  const quiet = [
    { state: 'stopped', why: null },
    { state: 'stopped', why: 'its session has no folder of its own' },
    { state: 'working', since: 0 },
    work({ kind: 'older-commit' }),
    work({ kind: 'earlier-file' }),
    work({ kind: 'changing' }),
    work({ kind: 'toString' }),
    undefined,
  ];
  const cards = quiet.map((reviewerWork, i) => card({ reviewerWork, pr: { number: i + 1, state: 'OPEN', headSha: HEAD } }));
  const closed = card({ pr: { number: 99, state: 'MERGED', headSha: HEAD } });
  await look(0, [...cards, closed, { key: 'A-2' }]);
  assert.deepEqual(await look(10 * WAIT, [...cards, closed, { key: 'A-2' }]), []);
  // Nothing to remember, so nothing was written.
  await assert.rejects(readFile(join(root, 'data', 'p', 'refused-reports.json')), { code: 'ENOENT' });
});

test('the security specialist, a bundle and the other kinds each get their own words', async (t) => {
  const { look } = await world(t);
  const bundle = ['A-1', 'A-2'].map((key) => card({ key, reviewerWork: work({ kind: 'session' }), securityWork: work({ kind: 'board', session: 'local_x' }) }));
  await look(0, bundle);
  const notices = await look(WAIT, bundle);
  assert.equal(notices.length, 2);
  assert.match(notices[0].message, /report of the reviewer on PR #5 \(A-1, A-2\)\. Correcting the report won’t help: the session local_r can’t give it\. Start a new reviewer for this pull request\./);
  assert.match(notices[1].message, /report of the security specialist on PR #5 \(A-1, A-2\)\. There is nothing for the security specialist to correct/);
});

test('what comes from a report is a quote on one line, cut short', () => {
  assert.equal(quoted('one\ntwo\u2028three\u0007\u202e four\t"five" \\'), JSON.stringify('one two three four "five" \\'));
  const long = quoted('é'.repeat(400));
  assert.equal(long, JSON.stringify(`${'é'.repeat(300)}…`));
  assert.equal(quoted('é'.repeat(300)), JSON.stringify('é'.repeat(300)));
  assert.equal(quoted(null), '""');
});
