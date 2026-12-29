// When GitHub's limit is used up, or GitHub cannot be read: the board and `watch` wait, say so, and go on by themselves.
// Every `gh` here is a stand-in with an invented project.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeAnswer } from '../src/answers.mjs';
import { clock, limitUntil } from '../src/github.mjs';
import { createMemory, patient } from '../src/github-memory.mjs';
import { writeIdeaRequest } from '../src/idea-requests.mjs';
import { board, click, later, ready, report as writeReport, sleep } from './board-on-fake.mjs';
import { fakeGitHub, issue } from './fake-gh.mjs';
import { END_WITH_US } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

/** A fake GitHub on the PATH of this process, for as long as the test lasts. */
async function github(t, start) {
  const fake = await fakeGitHub(start);
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = was;
    await removeTempDir(fake.bin);
  });
  return fake;
}

/**
 * Another program that writes new files in `dir`, until half a second after the removal of the folder has begun: it sees
 * that on its first file, which it writes only once. So it is still writing then, however long the test takes to get there.
 * The folder holds many files by then, so a removal takes long enough for a new one to land in it. It stops by itself after
 * half a minute at the latest. Resolves once it writes.
 */
async function writing(dir) {
  const script = `const { existsSync, writeFileSync } = require('node:fs');
    const [dir] = process.argv.slice(1);
    const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
    let end = Date.now() + 30_000, seen = false;
    try {
      writeFileSync(dir + '/first', '');
      for (let i = 0; i < 2000; i++) writeFileSync(dir + '/early-' + i, '');
      process.stdout.write('writing');
      for (let i = 0; Date.now() < end; i++) {
        if (!seen && !existsSync(dir + '/first')) [seen, end] = [true, Date.now() + 500];
        writeFileSync(dir + '/late-' + i, '');
        pause();
      }
    } catch (e) { if (e.code !== 'ENOENT') throw e; }`;
  const writer = spawn(process.execPath, ['-e', script, dir]);
  await new Promise((resolve, reject) => {
    writer.stdout.once('data', resolve);
    writer.once('close', (code) => reject(new Error(`The writer stopped with ${code}`)));
  });
}

/**
 * Looks until `look` gives something, and gives that. A busy computer makes the board and its `gh` late, so a test waits
 * for what it checks and not for a fixed time. Not there after `limit` ms, then the test fails and says what is missing.
 */
async function seen(what, look, limit = 5000) {
  for (const end = Date.now() + limit; ; await sleep(50)) {
    const found = await look();
    if (found) return found;
    if (Date.now() > end) assert.fail(`not there after ${limit / 1000} seconds: ${what}`);
  }
}

test('the folders of a test go also while a program still writes in them', async (t) => {
  await t.test('the copy of a board', async (t) => writing((await board(t)).dir));
  await t.test('the stand-in of a board', async (t) => writing((await board(t)).fake.bin));
  await t.test('a stand-in alone', async (t) => writing((await github(t, {})).bin));
});

test('after "limit used up" the server asks nothing until that time, says so on the page, and then goes on by itself', async (t) => {
  const { fake, dir, get, post } = await board(t, { start: ready(), refreshSeconds: 1 });
  await writeReport(dir);
  await mkdir(join(dir, 'data', 'p', 'briefs'), { recursive: true });
  await writeFile(join(dir, 'data', 'p', 'briefs', 'returns.md'), '# Returns\nStatus: draft\n\n## Open questions\n- How long?\n  - Advies: 30 days.\n  - 14 days.\n');
  const first = await get();
  const readAt = first.readAt;
  const until = Math.ceil(Date.now() / 1000) * 1000 + 4000;
  await fake.set({ limitedUntil: until });
  await sleep(1100);
  // This one starts the reading that runs into the limit; the page does not wait for it.
  await get();
  await sleep(600);
  const limited = await seen('the line that the limit is used up', async () => {
    const page = await get();
    return page.problems.some((p) => /limit/i.test(p)) && page;
  });
  const said = `GitHub’s limit is used up: the board asks again at ${clock(until)}. What you see of GitHub was read at ${clock(readAt)}.`;
  assert.deepEqual(limited.problems.filter((p) => /limit/i.test(p)), [said]);
  assert.equal(limited.cards.length, first.cards.length);

  const asked = (await fake.calls()).length;
  await sleep(1100);
  await get();
  await get('?refresh');
  const merge = await post('prs/5/merge', click(first.cards[0]));
  assert.deepEqual([merge.status, /limit is used up/.test(merge.text)], [409, true], merge.text);
  // An answer on this computer still works.
  const answered = await post('briefs/returns/answer', { question: 'How long?', choice: '14 days.' });
  assert.equal(answered.status, 200, answered.text);
  // So does one to a question of a review, and taking a request back.
  const shown = (await get()).cards[0];
  const reviewed = await post('prs/5/answer', { ...click(shown), question: 'Which way?', choice: 'This way' });
  assert.equal(reviewed.status, 200, reviewed.text);
  const back = await post('prs/5/withdraw', click(shown));
  assert.equal(back.status, 200, back.text);
  assert.equal((await fake.calls()).length, asked, 'no question while the limit is used up');

  // It goes on by itself: the page only looks, as it does every few seconds.
  await sleep(until - Date.now() + 1100);
  const again = await seen('a new reading after the limit', async () => {
    const page = await get();
    return page.readAt > readAt && !page.problems.some((p) => /limit/i.test(p)) && page;
  });
  assert.ok((await fake.calls()).length > asked);
  assert.ok(again.readAt > readAt);
  assert.deepEqual(again.problems.filter((p) => /limit/i.test(p)), []);
});

test('with less than a tenth of the limit left a page is read every five minutes, and as usual otherwise', async (t) => {
  for (const [remaining, readings] of [[499, 1], [501, 2]]) {
    const { fake, get } = await board(t, { start: { issues: [issue(1)], remaining }, refreshSeconds: 1 });
    await get();
    const one = (await fake.counted()).length;
    await sleep(1100);
    await get();
    // A reading that has to come is waited for. That none comes can only be seen by waiting a while.
    if (readings === 2) await seen(`a second reading, ${remaining} left`, async () => (await fake.counted()).length > one);
    else await sleep(200);
    assert.equal((await fake.counted()).length > one, readings === 2, `${remaining} left`);
  }
});

test('`watch` asks nothing while the limit is used up, and goes on by itself', async (t) => {
  const { fake, dir, env } = await board(t, { start: { issues: [issue(7, { title: 'Gift wrapping', labels: { nodes: [{ name: 'idea' }] } })] } });
  await writeIdeaRequest(dir, 'p', { number: 7, title: 'Gift wrapping', url: 'https://example.test/o/r/issues/7' });
  const until = Math.ceil(Date.now() / 1000) * 1000 + 6000;
  await fake.set({ limitedUntil: until });
  const watch = spawn(process.execPath, ['--import', END_WITH_US, 'team.mjs', 'watch', 'p'], { cwd: dir, env });
  t.after(() => watch.kill());
  let out = '';
  watch.stdout.on('data', (c) => (out += c));
  await new Promise((resolve, reject) => {
    watch.on('close', resolve);
    setTimeout(() => reject(new Error('watch did not pass on the idea')), 20_000).unref();
  });
  assert.equal(JSON.parse(out)[0].number, 7);
  const times = (await fake.calls()).filter((c) => c.a[1] !== 'rate_limit').map((c) => c.at);
  assert.equal(times.filter((at) => at < until).length, 2, 'one reading hit the limit (two lists side by side)');
  assert.ok(times.filter((at) => at >= until).length >= 2);
});

test('`watch` waits longer after each failure, and an answer on this computer comes through in the meantime', async (t) => {
  const { fake, dir, env } = await board(t, { start: { down: true } });
  await writeIdeaRequest(dir, 'p', { number: 7, title: 'Gift wrapping', url: 'https://example.test/o/r/issues/7' });
  const watch = spawn(process.execPath, ['--import', END_WITH_US, 'team.mjs', 'watch', 'p'], { cwd: dir, env });
  t.after(() => watch.kill());
  let out = '';
  watch.stdout.on('data', (c) => (out += c));
  // Asked at 0 and 2 seconds, and the next is at 12: after the second time it stays quiet for a while.
  await seen('the second reading of `watch`', async () => (await fake.calls()).length >= 4, 8000);
  await sleep(3000);
  const asked = (await fake.calls()).length;
  assert.equal(asked, 4, 'two readings of two lists each');
  await mkdir(join(dir, 'data', 'p', 'briefs'), { recursive: true });
  await writeFile(join(dir, 'data', 'p', 'briefs', 'returns.md'), '# Returns\nStatus: draft\n\n## Open questions\n- How long?\n  - 14 days.\n');
  await writeAnswer(dir, 'p', 'returns', { n: 1, question: 'How long?', choice: '14 days.', advised: false, own: '', at: later(), status: 'new' });
  await new Promise((resolve, reject) => {
    watch.on('close', resolve);
    setTimeout(() => reject(new Error('the answer did not come through')), 4000).unref();
  });
  assert.match(out, /How long\?/);
  assert.equal((await fake.calls()).length, asked);
});

test('the waits after failures in a row are 2, 10, 30 and 60 seconds, and start again after a success', async () => {
  let time = 0;
  let works = false;
  const asked = [];
  const said = [];
  const read = patient(async () => {
    asked.push(time / 1000);
    if (!works) throw new Error('GitHub could not be read: down');
    return ['found'];
  }, { now: () => time, expected: () => true, failed: () => said.push(time / 1000) });
  for (; time <= 175_000; time += 1000) await read({ id: 'p' });
  assert.deepEqual(asked, [0, 2, 12, 42, 102, 162]);
  assert.deepEqual(said, [0]);
  works = true;
  time = 222_000;
  assert.deepEqual(await read({ id: 'p' }), ['found']);
  works = false;
  await read({ id: 'p' });
  time += 2000;
  await read({ id: 'p' });
  assert.deepEqual(asked.slice(-3), [222, 222, 224]);
  // Never before the time a used up limit starts again.
  const spent = patient(async () => {
    asked.push(time);
    throw Object.assign(new Error('used up'), { limitUntil: 900_000 });
  }, { now: () => time, expected: () => true, failed: () => {} });
  time = 300_000;
  await spent({ id: 'p' });
  time = 899_000;
  await spent({ id: 'p' });
  assert.equal(asked.at(-1), 300_000);
});

test('a limit is kept for the account that used it up', async (t) => {
  const fake = await github(t, { limitedUntil: Math.ceil(Date.now() / 1000) * 1000 + 60_000 });
  await assert.rejects(createMemory().read({ id: 'a', repo: 'o/r', account: 'invented-a' }), (e) => e.limitUntil === fake.state.limitedUntil);
  assert.equal(limitUntil('invented-a'), fake.state.limitedUntil);
  assert.equal(limitUntil('invented-b'), null);
});
