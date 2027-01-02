// What the user ticks off (AB-261). Invented data only.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readTicks, tick, untick } from '../src/ticks.mjs';
import { removeTempDir } from './temp-dir.mjs';

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ab-ticks-'));
  t.after(() => removeTempDir(dir));
  return dir;
}
const NOW = new Date('2027-03-06T10:00:00Z');
const file = (root, name, kind = 'review') => join(root, 'data', 'p', 'ticks', kind, `${name}.json`);
const saved = async (root, name) => JSON.parse(await readFile(file(root, name), 'utf8'));
const ticked = async (root, kind = 'review') => [...(await readTicks(root, 'p', kind)).ticks].filter(([, v]) => v.at).map(([n]) => n);

test('a folder that is not there holds no ticks; a tick makes it, and a second click takes it off again', async (t) => {
  const root = await folder(t);
  assert.deepEqual(await readTicks(root, 'p', 'review'), { ticks: new Map(), notices: [] });
  await untick(root, 'p', 'review', '5-1');
  assert.deepEqual((await readTicks(root, 'p', 'review')).ticks, new Map());
  await tick(root, 'p', 'review', '5-1', { pr: 5, ticket: 1 }, NOW);
  assert.deepEqual(await saved(root, '5-1'), { pr: 5, ticket: 1, at: NOW.toISOString() });
  assert.deepEqual(await ticked(root), ['5-1']);
  await untick(root, 'p', 'review', '5-1');
  assert.deepEqual(await ticked(root), []);
});

test('two pull requests of one ticket have a tick each', async (t) => {
  const root = await folder(t);
  await tick(root, 'p', 'review', '5-1', { pr: 5, ticket: 1 }, NOW);
  assert.deepEqual(await ticked(root), ['5-1']);
  await tick(root, 'p', 'review', '6-1', { pr: 6, ticket: 1 }, NOW);
  await untick(root, 'p', 'review', '5-1');
  assert.deepEqual(await ticked(root), ['6-1']);
});

test('what a tick holds that no function knows stays, through ticking and taking it off', async (t) => {
  const root = await folder(t);
  await mkdir(join(root, 'data', 'p', 'ticks', 'review'), { recursive: true });
  await writeFile(file(root, '5-1'), JSON.stringify({ pr: 5, ticket: 1, note: 'Invented.', at: null }));
  await tick(root, 'p', 'review', '5-1', { pr: 5, ticket: 1 }, NOW);
  assert.equal((await saved(root, '5-1')).note, 'Invented.');
  await untick(root, 'p', 'review', '5-1');
  assert.deepEqual(await saved(root, '5-1'), { pr: 5, ticket: 1, note: 'Invented.', at: null });
});

test('a tick that can’t be read counts as not ticked, with a line, and a click writes it anew', async (t) => {
  const root = await folder(t);
  await tick(root, 'p', 'review', '6-2', {}, NOW);
  for (const broken of ['{ half', '[]', 'null', '{}', '{"at":"yesterday"}', '{"at":0}']) {
    await writeFile(file(root, '5-1'), broken);
    const { ticks, notices } = await readTicks(root, 'p', 'review');
    assert.deepEqual([...ticks.keys()], ['6-2'], broken);
    assert.deepEqual(notices, ['The board can’t read data/p/ticks/review/5-1.json, so it counts as not ticked.'], broken);
    await untick(root, 'p', 'review', '5-1');
    assert.equal(await readFile(file(root, '5-1'), 'utf8'), broken, 'taking a tick off leaves it');
  }
  await tick(root, 'p', 'review', '5-1', { pr: 5 }, NOW);
  assert.deepEqual(await saved(root, '5-1'), { pr: 5, at: NOW.toISOString() });
});

test('the same functions keep two kinds apart', async (t) => {
  const root = await folder(t);
  await tick(root, 'p', 'review', '5-1', {}, NOW);
  await tick(root, 'p', 'try', 'basket', {}, NOW);
  assert.deepEqual(await ticked(root), ['5-1']);
  assert.deepEqual(await ticked(root, 'try'), ['basket']);
  await untick(root, 'p', 'try', '5-1');
  assert.deepEqual(await ticked(root), ['5-1']);
});

test('a kind or a name that would leave the folder is refused', async (t) => {
  const root = await folder(t);
  for (const [kind, name] of [['..', '5-1'], ['re/view', '5-1'], ['review', '../5-1'], ['review', 'a/b'], ['review', '']]) {
    await assert.rejects(tick(root, 'p', kind, name, {}, NOW), /kind of tick|can't be named/, `${kind} ${name}`);
    await assert.rejects(untick(root, 'p', kind, name), /kind of tick|can't be named/);
  }
});
