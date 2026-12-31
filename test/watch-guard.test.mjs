// A `watch` that runs for hours never keeps a request to itself (AB-305). Everything here is invented; nothing asks GitHub.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { WAITS } from '../src/github-memory.mjs';
import { clock } from '../src/github.mjs';
import { CODE, markOf } from '../src/version.mjs';
import { codeWatch, guardedLooks, StuckLook, timeLimit, waitingReader, watchUntil } from '../src/watch-guard.mjs';
import { removeTempDir } from './temp-dir.mjs';

const project = { id: 'p', name: 'Invented' };

test('a look that never ends is named, one that ends in time is not', async () => {
  const within = timeLimit({ limit: 60 });
  assert.deepEqual(await within('the quick reader of Invented', async () => [1]), [1]);
  await assert.rejects(within('the silent reader of Invented', () => new Promise(() => {})), (e) => e instanceof StuckLook && /^watch: the look at the silent reader of Invented has not ended .*start it again\.$/.test(e.message));
  await assert.rejects(within('a reader', async () => { throw new Error('invented bug'); }), /invented bug/);
});

test('after a look that did not end the others get little time, and the first one stays named', async () => {
  const looks = guardedLooks({ limit: 300, after: 20 });
  const never = () => new Promise(() => {});
  const slow = () => new Promise((r) => setTimeout(r, 100, 'slow'));
  assert.equal(await looks.run('a slow one', slow, 'left out'), 'slow');
  assert.equal(looks.stuck(), null);
  assert.equal(await looks.run('the first reader', never, 'left out'), 'left out');
  assert.equal(await looks.run('the second reader', never, 'left out'), 'left out');
  assert.equal(await looks.run('a slow one', slow, 'left out'), 'left out');
  assert.equal(await looks.run('a quick one', async () => 'quick', 'left out'), 'quick');
  assert.match(looks.stuck(), /the look at the first reader has not ended/);
});

test('changed code ends the looking with a line, unchanged code does not', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'watch-guard-'));
  t.after(() => removeTempDir(root));
  await mkdir(join(root, 'src'));
  await mkdir(join(root, 'public'));
  for (const file of ['server.mjs', 'team.mjs', 'src/a.mjs']) await writeFile(join(root, file), '1');
  let time = 0;
  const changed = await codeWatch(root, { every: 1000, now: () => time });
  const pages = await markOf(root);
  time = 1000;
  assert.equal(await changed(), null);
  await writeFile(join(root, 'team.mjs'), '2');
  // Not looked at again so soon.
  time = 1999;
  assert.equal(await changed(), null);
  time = 2000;
  assert.match(await changed(), /^watch: the code of the board changed on disk.*start it again\.$/);
  // The mark the pages get is of the same files as before.
  assert.ok(!CODE.includes('team.mjs'));
  assert.equal(await markOf(root), pages);
});

test('a file that can’t be read says nothing about the code', async () => {
  const marks = ['a', null];
  let time = 0;
  const changed = await codeWatch('.', { every: 1, now: () => time++, mark: async () => marks.shift() });
  assert.equal(await changed(), null);
});

test('a request that is there at the same moment as the change is given first', async () => {
  const looks = [[], ['a request']];
  let lines = 0;
  assert.deepEqual(await watchUntil({ look: async () => looks.shift(), changed: async () => (lines++ ? 'changed' : null), pause: async () => {} }), { found: ['a request'] });
  assert.deepEqual(await watchUntil({ look: async () => [], changed: async () => 'changed', pause: async () => {} }), { line: 'changed' });
});

/** A reader with a GitHub that is down until `up`, a clock, and the requests that lie on this computer. */
function world({ limit } = {}) {
  const w = { time: Date.parse('2026-06-01T10:00:00Z'), up: false, requests: [], asked: 0, lines: [], failed: 0 };
  const read = async () => {
    w.asked++;
    if (!w.up) throw Object.assign(new Error('invented outage'), { expected: true, ...(limit && { limitUntil: w.time + limit }) });
    return w.requests.map((r) => r.key);
  };
  w.look = waitingReader(read, { waiting: async () => w.requests, failed: () => w.failed++, expected: (e) => e.expected, say: (_, line) => w.lines.push(line), now: () => w.time });
  w.add = (key) => w.requests.push({ key, name: `the fix for PR #${key}`, since: w.time });
  return w;
}

test('a request that waits for GitHub is named once, and given as soon as GitHub answers', async () => {
  const w = world();
  w.add('5');
  const since = w.time;
  assert.deepEqual(await w.look(project), []);
  assert.deepEqual(w.lines, [`watch: Invented: the fix for PR #5 waits since ${clock(since)}, as GitHub can't be read. It tries again at ${clock(since + WAITS[0] * 1000)}.`]);
  for (let i = 0; i < 5; i++) {
    w.time += 60_000;
    await w.look(project);
  }
  assert.equal(w.lines.length, 1);
  assert.equal(w.failed, 1);
  w.time += 60_000;
  w.up = true;
  assert.deepEqual(await w.look(project), ['5']);
});

test('a new request is tried at once while the reader waits, and after it the wait goes on as before', async () => {
  const w = world();
  w.add('5');
  // Two failures: the wait is 10 seconds now.
  for (const wait of [0, WAITS[0]]) {
    w.time += wait * 1000;
    await w.look(project);
  }
  const until = w.time + WAITS[1] * 1000;
  w.time += 1000;
  await w.look(project);
  assert.equal(w.asked, 2);
  w.add('6');
  await w.look(project);
  assert.equal(w.asked, 3);
  assert.match(w.lines.at(-1), new RegExp(`PR #6 .* again at ${clock(until)}`));
  await w.look(project);
  assert.equal(w.asked, 3);
  w.time = until;
  await w.look(project);
  assert.equal(w.asked, 4);
  // The third failure in the row, not the fourth: the try for the new request did not count.
  w.time += WAITS[2] * 1000;
  await w.look(project);
  assert.equal(w.asked, 5);
});

test('a used up limit is kept also for a new request, which is named', async () => {
  const w = world({ limit: 20 * 60_000 });
  w.add('5');
  await w.look(project);
  const until = w.time + 20 * 60_000;
  w.time += 60_000;
  w.add('6');
  await w.look(project);
  assert.equal(w.asked, 1);
  assert.match(w.lines.at(-1), new RegExp(`PR #6 .* again at ${clock(until)}`));
  w.time = until;
  w.up = true;
  assert.deepEqual(await w.look(project), ['5', '6']);
});

test('an error that is not GitHub’s stops the reader', async () => {
  const look = waitingReader(async () => { throw new Error('invented bug'); }, { waiting: async () => [], failed: () => {}, expected: () => false, say: () => {} });
  await assert.rejects(look(project), /invented bug/);
});
