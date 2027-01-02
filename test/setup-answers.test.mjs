// Your answers about what a project has set up, in a folder of our own.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readSetupAnswers, removeSetupAnswer, saveSetupAnswer } from '../src/setup-answers.mjs';
import { removeTempDir } from './temp-dir.mjs';

const temps = [];
const temp = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'setup-answers-'));
  temps.push(dir);
  return dir;
};
after(() => Promise.all(temps.map((d) => removeTempDir(d))));

test('an answer is saved with its time and moment, replaced, and taken away; the other points keep theirs', async () => {
  const root = await temp();
  assert.deepEqual(await readSetupAnswers(root, 'p'), { answers: {}, broken: {} });
  await saveSetupAnswer(root, 'p', 'designs', 'later', 'repository', new Date('2026-01-01T10:00:00Z'));
  await saveSetupAnswer(root, 'p', 'security', 'no', null);
  assert.deepEqual((await readSetupAnswers(root, 'p')).answers.designs, { answer: 'later', at: '2026-01-01T10:00:00.000Z', moment: 'repository' });
  await saveSetupAnswer(root, 'p', 'designs', 'yes', 'finished');
  assert.equal((await readSetupAnswers(root, 'p')).answers.designs.answer, 'yes');
  assert.deepEqual((await readdir(join(root, 'data', 'p', 'setup'))).sort(), ['designs.json', 'security.json']);
  await removeSetupAnswer(root, 'p', 'designs');
  await removeSetupAnswer(root, 'p', 'designs'); // nothing there is fine
  assert.deepEqual(Object.keys((await readSetupAnswers(root, 'p')).answers), ['security']);
});

test('that a point was answered at the start stays when it is answered again, until the answer is taken away', async () => {
  const root = await temp();
  const saved = async () => (await readSetupAnswers(root, 'p')).answers.security;
  await saveSetupAnswer(root, 'p', 'security', 'later', 'start');
  for (const moment of ['repository', 'finished']) {
    await saveSetupAnswer(root, 'p', 'security', 'later', moment);
    assert.deepEqual([(await saved()).moment, (await saved()).start], [moment, true]);
  }
  await removeSetupAnswer(root, 'p', 'security');
  await saveSetupAnswer(root, 'p', 'security', 'later', 'repository');
  assert.equal((await saved()).start, undefined);
  // A broken file is replaced, as before.
  await writeFile(join(root, 'data', 'p', 'setup', 'security.json'), '{ broken');
  await saveSetupAnswer(root, 'p', 'security', 'no', 'finished');
  assert.equal((await saved()).answer, 'no');
});

test('a file that can’t be read is said, and is not "no answer"', async () => {
  const root = await temp();
  const dir = join(root, 'data', 'p', 'setup');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'designs.json'), '{ broken');
  await writeFile(join(dir, 'security.json'), '{ "answer": "perhaps" }');
  await mkdir(join(dir, 'prototype.json'));
  const { answers, broken } = await readSetupAnswers(root, 'p');
  assert.deepEqual(answers, {});
  assert.deepEqual(Object.keys(broken).sort(), ['designs', 'prototype', 'security']);
  assert.match(broken.designs, /data\/p\/setup\/designs\.json could not be read/);
});

test('an unknown point and an unknown answer are refused, and nothing is saved', async () => {
  const root = await temp();
  await assert.rejects(saveSetupAnswer(root, 'p', 'tests', 'yes', null), /There is no point "tests"\. Choose from security, baselines, tester, language, designs, prototype, modules, environments, try-yourself\./);
  await assert.rejects(saveSetupAnswer(root, 'p', '../x', 'yes', null), /no point/);
  await assert.rejects(removeSetupAnswer(root, 'p', 'tests'), /no point/);
  await assert.rejects(saveSetupAnswer(root, 'p', 'designs', 'maybe', null), /yes, later, no or open, not "maybe"/);
  await assert.rejects(saveSetupAnswer(root, 'p', 'designs', 'open', null), /not saved/);
  await assert.rejects(readdir(join(root, 'data')), { code: 'ENOENT' });
});

test('the file is JSON that ends in a newline', async () => {
  const root = await temp();
  await saveSetupAnswer(root, 'p', 'designs', 'no', 'start');
  assert.match(await readFile(join(root, 'data', 'p', 'setup', 'designs.json'), 'utf8'), /\}\n$/);
});
