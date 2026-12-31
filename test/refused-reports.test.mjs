// When the lead hears of a report the board refused (AB-300). Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { quoted, refusedReports, reportTold, WAIT } from '../src/refused-reports.mjs';
import { removeTempDir } from './temp-dir.mjs';

const HEAD = 'a'.repeat(40);
const work = (more = {}) => ({ state: 'stopped', why: 'it is not complete: part must be one of the parts of the map', kind: 'report', session: 'local_r', at: 1000, ...more });
const card = (more = {}) => ({ key: 'A-1', pr: { number: 5, state: 'OPEN', headSha: HEAD }, reviewerWork: work(), ...more });

/** A board's folder of its own. `look` asks at `now` what is due; `told` is the lead running `after` for each. */
async function world(t) {
  const root = await mkdtemp(join(tmpdir(), 'refused-'));
  t.after(() => removeTempDir(root));
  const look = (now, cards = [card()], more = {}) => refusedReports({ root, id: 'p', cards, now, ...more });
  const told = async (notices) => {
    for (const { after } of notices) {
      const [, key, mark] = /^node team\.mjs report-told p (\S+) (\S+)$/.exec(after);
      await reportTold({ root, id: 'p', key, mark });
    }
    return notices;
  };
  /** A look after which the lead got what came. */
  const hear = async (...args) => told(await look(...args));
  return { root, look, hear, told, file: join(root, 'data', 'p', 'refused-reports.json') };
}

test('a report that is refused for two minutes gives a notice, not sooner', async (t) => {
  const { look, told } = await world(t);
  assert.deepEqual(await look(0), []);
  assert.deepEqual(await look(WAIT - 1), []);
  const notices = await look(WAIT);
  const [notice, ...rest] = notices;
  assert.deepEqual(rest, []);
  assert.deepEqual([notice.kind, notice.project, notice.pr, notice.tickets, notice.session], ['report-refused', 'p', 5, ['A-1'], 'local_r']);
  assert.equal(notice.reason, '"it is not complete: part must be one of the parts of the map"');
  assert.match(notice.message, /report of the reviewer on PR #5 \(A-1\)\. Ask the session local_r of the reviewer to correct exactly what is named here in its report, and nothing else in it\./);
  assert.ok(notice.message.endsWith(notice.reason));
  await told(notices);
  assert.deepEqual(await look(WAIT + 1), []);
  assert.deepEqual(await look(10 * WAIT), []);
});

test('a notice the lead did not get comes again, until it says it has it', async (t) => {
  const { root, look, told } = await world(t);
  await look(0);
  const first = await look(WAIT);
  assert.equal(first.length, 1);
  // Dropped by a pause, a stopped `watch` or a reader that threw: nothing was confirmed.
  assert.deepEqual(await look(WAIT + 1), first);
  assert.deepEqual(await look(10 * WAIT), first);
  await told(first);
  await told(first);
  assert.deepEqual(await look(20 * WAIT), []);
  for (const [key, mark] of [['../x', first[0].after.split(' ').at(-1)], ['5-review', 'constructor'], ['__proto__', '0'.repeat(16)]]) {
    await assert.rejects(reportTold({ root, id: 'p', key, mark }), /Use what the notice gave/);
  }
});

test('another reason, and a report that changed, come again after their own two minutes', async (t) => {
  const { look, hear } = await world(t);
  await look(0);
  assert.equal((await hear(WAIT)).length, 1);
  for (const more of [{ why: 'its date is in the future' }, { at: 2000 }, { session: 'local_s' }]) {
    const cards = [card({ reviewerWork: work(more) })];
    const from = 10 * WAIT;
    assert.deepEqual(await look(from, cards), [], JSON.stringify(more));
    assert.equal((await hear(from + WAIT, cards)).length, 1, JSON.stringify(more));
  }
  // And the first one again, the lead has already.
  await look(20 * WAIT);
  assert.deepEqual(await look(30 * WAIT), []);
});

test('the two minutes are those of one reason, and start again after anything else', async (t) => {
  const { look } = await world(t);
  const at = (n) => [card({ reviewerWork: work({ at: n }) })];
  await look(0, at(2000));
  assert.deepEqual(await look(WAIT, at(3000)), []);
  for (const [i, gap] of [{ state: 'working', since: 0 }, work({ kind: 'changing' }), undefined].entries()) {
    const from = (10 + 10 * i) * WAIT;
    await look(from, at(4000));
    await look(from + 1, [card({ reviewerWork: gap })]);
    assert.deepEqual(await look(from + WAIT, at(4000)), [], JSON.stringify(gap));
  }
});

test('the reviewer at work again does not bring back what the lead has, and a report that was taken gives nothing', async (t) => {
  const { look, hear } = await world(t);
  await look(0);
  assert.equal((await hear(WAIT)).length, 1);
  // The board has a report of the newest commit, so the card says nothing while the reviewer works.
  for (let round = 1; round < 4; round++) {
    await look(10 * round * WAIT, [card({ reviewerWork: undefined, report: { headSha: HEAD } })]);
    await look(10 * round * WAIT + 1);
    assert.deepEqual(await look(10 * round * WAIT + 1 + WAIT), []);
  }
  // Taken while the notice still waits: nothing lies refused.
  const other = [card({ reviewerWork: work({ at: 5000 }) })];
  await look(100 * WAIT, other);
  assert.deepEqual(await look(200 * WAIT, [card({ reviewerWork: undefined, report: { headSha: HEAD } })]), []);
});

test('after a restart what the lead has stays so: it is in a file', async (t) => {
  const { look, hear, file } = await world(t);
  await look(0);
  assert.equal((await hear(WAIT)).length, 1);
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
  const { look, hear } = await world(t);
  const lying = [card({ reviewerWork: work({ at: 1000, stoppedAt: 2000 }) })];
  // The later of the two counts: written, and the session stopped.
  assert.deepEqual(await look(2000 + WAIT - 1, lying), []);
  assert.equal((await hear(2000 + WAIT, lying)).length, 1);
  assert.deepEqual(await look(2000 + 3 * WAIT, lying), []);
  const written = [card({ reviewerWork: work({ at: 9000, stoppedAt: 3000 }) })];
  assert.deepEqual(await look(9000 + WAIT - 1, written), []);
  assert.equal((await hear(9000 + WAIT, written)).length, 1);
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


test('several mistakes are named each on its own line, at most five', async (t) => {
  const { look } = await world(t);
  const many = (n) => [card({ reviewerWork: work({ at: n, mistakes: Array.from({ length: n }, (_, i) => `mistake ${i + 1}`) }) })];
  await look(0, many(3));
  const [three] = await look(WAIT, many(3));
  assert.equal(three.reason, '"mistake 1"\n"mistake 2"\n"mistake 3"');
  assert.match(three.message, /are no instruction:\n"mistake 1"\n/);
  await look(10 * WAIT, many(7));
  const [seven] = await look(11 * WAIT, many(7));
  assert.equal(seven.reason, '"mistake 1"\n"mistake 2"\n"mistake 3"\n"mistake 4"\n"mistake 5"\nand 2 more: `check-report` names them all');
});


test('another error of GitHub is not another reason', async (t) => {
  const { look } = await world(t);
  const unread = (why) => [card({ reviewerWork: work({ kind: 'board', about: 'parts-unread', why }) })];
  await look(20 * WAIT, unread('the map could not be read: HTTP 502'));
  const [first] = await look(21 * WAIT, unread('the map could not be read: HTTP 503'));
  assert.equal(first.reason, '"the map could not be read: HTTP 503"');
  assert.equal((await look(22 * WAIT, unread('the map could not be read: HTTP 500')))[0].after, first.after);
});
