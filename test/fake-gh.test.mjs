// The stand-ins of `gh` themselves: a test reads and changes them while a call of `gh` goes on. Everything is invented.
import assert from 'node:assert/strict';
import { appendFile, open } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeGh, fakeGitHub } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

test('a call that is only half written in the log is not read yet, and a broken line is still an error', async (t) => {
  for (const fake of [await fakeGh({}), await fakeGitHub()]) {
    t.after(() => removeTempDir(fake.bin));
    const log = join(fake.bin, 'calls.log');
    await appendFile(log, '{"a":["one"],"counts":true}\n{"a":["tw');
    assert.deepEqual((await fake.calls()).map((c) => c.a), [['one']]);
    await appendFile(log, 'o"],"counts":true}\n');
    assert.deepEqual((await fake.calls()).map((c) => c.a), [['one'], ['two']]);
    await appendFile(log, '{"a":\n{"a":["three"]}\n');
    await assert.rejects(fake.calls(), SyntaxError);
  }
});

// On Windows a file that is open can't be replaced, and the stand-in does not run there.
test('`set` puts a new file in the place of the old one, so a call that reads it gets one of the two whole', { skip: process.platform === 'win32' }, async (t) => {
  const fake = await fakeGitHub();
  t.after(() => removeTempDir(fake.bin));
  const file = join(fake.bin, 'state.json');
  const reader = await open(file);
  t.after(() => reader.close());
  await fake.set({ readme: '# Another, invented' });
  assert.equal(JSON.parse(await reader.readFile('utf8')).readme, '# Invented');
  const now = await open(file);
  t.after(() => now.close());
  assert.equal(JSON.parse(await now.readFile('utf8')).readme, '# Another, invented');
});
