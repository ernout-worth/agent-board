// Auto-fix on the server, against the fake GitHub: files and folders that can't be read or written, and a computer
// without chats.
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { HELD } from '../src/auto-fix.mjs';
import { sleep } from './board-on-fake.mjs';
import { test } from 'node:test';
import './no-github.mjs';
import { data, running, on, until, status, twoRounds, card, onePull, column, stays } from './auto-fix-on-fake.mjs';

test('an attempt file that can’t be read is said on the page and by status', async (t) => {
  const b = await running(t, { files: { 'auto-merge/fix-7-1.json': '{' } });
  assert.match((await b.get()).notices.join('\n'), /fix-7-1\.json/);
  assert.match(await status(b), /fix-7-1\.json/);
});

test('a broken report of another pull request holds nothing back', async (t) => {
  const b = await running(t, { files: { 'reviews/77.json': '{ half' } });
  await on(b);
  await until(() => b.fix(), 'the request of the pull request with a whole report');
  assert.equal((await b.made()).length, 1);
});

test('without the sessions of Claude desktop the card stays with the user', async (t) => {
  const b = await running(t);
  await rm(join(b.dir, 'sessions', 'local_x.json'));
  await on(b);
  await stays(b, HELD.unread);
  assert.equal(await b.fix(), null);
});

for (const folder of ['auto-merge', 'fixes']) {
  test(`a ${folder} folder that can’t be written leaves the card with the user, until it can`, { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async (t) => {
    const b = await running(t);
    await mkdir(join(b.data, folder), { recursive: true });
    t.after(() => chmod(join(b.data, folder), 0o755).catch(() => {}));
    // The folder closes while the board is asking GitHub, so the next thing it does is save.
    await b.get();
    await b.fake.set({ slowPull: 1500 });
    await on(b);
    await until(() => onePull(b), 'the board asks for the pull request');
    await chmod(join(b.data, folder), 0o555);
    await b.fake.set({ slowPull: 0 });
    await stays(b, HELD.failed);
    await chmod(join(b.data, folder), 0o755);
    await until(b.fix, 'a request once the folder can be written');
    assert.equal((await column(b)).shown.column, 'building');
  });
}

test('a look that has nothing to send forgets why the last one failed', async (t) => {
  const b = await running(t, { findings: [], files: { 'auto-fix-stuck.json': { 5: 'failed' } } });
  await on(b);
  await until(async () => Object.keys(await b.read('auto-fix-stuck.json')).length === 0, 'forgotten');
});

test('a damaged request on disk is never written over, and the page says so', async (t) => {
  const b = await running(t, { files: { 'fixes/5.json': '{ "pr": 5, "no' } });
  await on(b);
  await twoRounds();
  assert.equal(await readFile(join(b.data, 'fixes/5.json'), 'utf8'), '{ "pr": 5, "no');
  assert.deepEqual(await b.made(), []);
  const at = await column(b);
  assert.deepEqual([at.shown.column, at.waits], ['review', true]);
  assert.match(at.data.notices.join(' '), /can’t read data\/p\/fixes\/5\.json, so it sends PR #5 back no more/);
});

test('what stops everything by the time of the request stops it too', async (t) => {
  const b = await running(t);
  await b.get();
  await b.fake.set({ slowPull: 2000 });
  await on(b);
  await until(() => onePull(b), 'the board asks for the pull request');
  // Without a chat on this computer the board takes no click, so it sends nothing back either.
  await rm(join(b.dir, 'sessions', 'local_x.json'));
  await sleep(3000);
  assert.deepEqual([await b.made(), await b.fix()], [[], null]);
});
