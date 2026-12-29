import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { createJson, readJsonDir, saveJson, saveNext } from '../src/store.mjs';
import { readConfig } from '../src/setup.mjs';
import { removeTempDir } from './temp-dir.mjs';

const inFolder = async (fn) => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-store-'));
  try { await fn(dir); } finally { await removeTempDir(dir); }
};

test('saving twice at once to the same file leaves one whole file and no .tmp', () => inFolder(async (dir) => {
  const file = join(dir, 'a.json');
  await Promise.all(Array.from({ length: 30 }, (_, i) => saveJson(file, { i, pad: 'x'.repeat(5000) })));
  assert.ok(Number.isInteger(JSON.parse(await readFile(file, 'utf8')).i));
  assert.deepEqual(await readdir(dir), ['a.json']);
}));

test('saving under the next free number, with 1.json there, gives 2.json and replaces nothing', () => inFolder(async (dir) => {
  await writeFile(join(dir, '1.json'), '{"keep":true}');
  assert.equal(await saveNext(dir, 1, (n) => ({ n })), 2);
  assert.deepEqual(JSON.parse(await readFile(join(dir, '1.json'), 'utf8')), { keep: true });
  assert.deepEqual(JSON.parse(await readFile(join(dir, '2.json'), 'utf8')), { n: 2 });
  const numbers = await Promise.all(Array.from({ length: 10 }, () => saveNext(dir, 1, (n) => ({ n }))));
  assert.equal(new Set(numbers).size, 10);
  assert.deepEqual((await readdir(dir)).filter((n) => !/^\d+\.json$/.test(n)), []);
}));

test('createJson does not replace what is there, also not a broken link', () => inFolder(async (dir) => {
  assert.equal(await createJson(join(dir, 'c.json'), { a: 1 }), true);
  assert.equal(await createJson(join(dir, 'c.json'), { a: 2 }), false);
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'c.json'), 'utf8')), { a: 1 });
  await symlink(join(dir, 'nowhere'), join(dir, 'd.json'));
  assert.equal(await createJson(join(dir, 'd.json'), {}), false);
  assert.deepEqual((await readdir(dir)).sort(), ['c.json', 'd.json']);
}));

test('reading a folder skips what is not a JSON file the board can read', () => inFolder(async (dir) => {
  await writeFile(join(dir, '1.json'), '{"n":1}');
  await writeFile(join(dir, '2.json'), '{ half');
  await writeFile(join(dir, '3.json.1234.tmp'), '{"n":3}');
  await writeFile(join(dir, 'notes.json'), '{"n":4}');
  assert.deepEqual(await readJsonDir(dir), [{ name: '1.json', value: { n: 1 } }]);
  assert.deepEqual(await readJsonDir(join(dir, 'missing')), []);
}));

test('a temporary name is ignored by git, next to config.json and inside data/', () => {
  const names = ['config.json', 'data/p/fixes/3.json'].map((f) => `${f}.0b9d2c2e-7a41-4c4e-9a3e-1f2d3c4b5a69.tmp`);
  for (const name of names) execFileSync('git', ['check-ignore', '-q', '--no-index', name], { cwd: new URL('..', import.meta.url) });
});

test('a config.json that is a broken link gives one sentence within a second, and no hanging process', () => inFolder(async (dir) => {
  const file = join(dir, 'config.json');
  await symlink(join(dir, 'nowhere.json'), file);
  const started = Date.now();
  await assert.rejects(readConfig(file), /config\.json can't be made in/);
  assert.ok(Date.now() - started < 1000);
  assert.deepEqual(await readdir(dir), ['config.json']);
}));

test('a folder with more files than the computer opens at once is read whole', { skip: process.platform === 'win32' }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'board-store-many-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await Promise.all(Array.from({ length: 400 }, (_, n) => writeFile(join(dir, `${n}.json`), '{"n":1}')));
  const script = `import { readJsonDir } from ${JSON.stringify(new URL('../src/store.mjs', import.meta.url).href)};
const unread = [];
const found = await readJsonDir(${JSON.stringify(dir)}, { unread });
console.log(found.length, unread.length);`;
  // The shell lowers the number of open files for this one process only.
  const { stdout } = await promisify(execFile)('/bin/sh', ['-c', 'ulimit -n 64 && exec "$0" --input-type=module -e "$1"', process.execPath, script]);
  assert.equal(stdout.trim(), '400 0');
});
