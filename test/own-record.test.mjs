// The board's own record of its switches (AB-330): at a start an "on" counts only when the board saved exactly that.
// Everything here is invented and stands in temporary folders: no test reads or writes in the user's own folder.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join, relative } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import './no-github.mjs';
import { MERGING_FILES } from '../src/merging-files.mjs';
import { CANT_TELL, createSwitches, readSwitches, RECORD } from '../src/auto.mjs';
import { ownRecord, recordDir, RECORD_ENV } from '../src/own-record.mjs';
import { removeTempDir } from './temp-dir.mjs';

// A folder of its own: these tests empty it and count what is in it, and the other test files of a run share one.
const GUARDED = process.env[RECORD_ENV];
process.env[RECORD_ENV] = await mkdtemp(join(tmpdir(), 'agent-board-own-record-'));
after(() => removeTempDir(recordDir()));

const WIDE = { fix: true, merge: true, mergeAll: true };
const AT = '2030-01-01T08:00:00.000Z';
const readOnly = { skip: (process.platform === 'win32' || process.getuid?.() === 0) && 'a read-only folder does not stop writing here' };

const inFolder = async (fn) => {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-record-'));
  try { await fn(root); } finally { await removeTempDir(root); }
};
const dirOf = (root, id = 'shop') => join(root, 'data', id, 'auto-merge');
const fileOf = (root, id) => join(dirOf(root, id), 'switch.json');
const start = (root) => createSwitches({ root, built: WIDE, atStart: ['shop'] });
const onOff = (view) => [view.fix.on, view.merge.on];
const shown = (view) => ({ on: onOff(view), all: view.merge.all === true, notice: view.notice });
/** Every record there is, whatever its name. */
const records = async () => {
  const found = [];
  for (const e of await readdir(recordDir(), { recursive: true, withFileTypes: true }).catch(() => [])) if (e.isFile()) found.push(join(e.parentPath, e.name));
  return found;
};
/** The record of the switches of `shop` in this copy. */
const recordOf = async (root) => {
  const before = new Set(await records());
  const record = ownRecord(root);
  await record.keep('where', RECORD, 'x');
  const [probe] = (await records()).filter((f) => !before.has(f));
  await record.forget('where', RECORD);
  const text = await readFile(fileOf(root), 'utf8');
  for (const file of await records()) if (file.startsWith(join(probe, '..')) && (await record.holds('shop', RECORD, text))) return file;
  return null;
};
/** Both switches on, saved by the board itself. */
const bothOn = async (root) => {
  const switches = start(root);
  await switches.set('shop', 'fix', true);
  await switches.set('shop', 'merge', true);
  return switches;
};
/**
 * A new start: `status` says what the page then says, both before the board looked and after, and writes nothing. Gives
 * what the page says.
 */
async function restarted(root) {
  const snapshot = async () => Promise.all([...(await records()), fileOf(root)].map((f) => readFile(f, 'utf8').catch((e) => e.code)));
  const before = await snapshot();
  const said = shown(await readSwitches(root, 'shop', WIDE));
  assert.deepEqual(await snapshot(), before, '`status` writes nothing');
  const page = shown(await start(root).look('shop'));
  assert.deepEqual(said, page);
  assert.deepEqual(shown(await readSwitches(root, 'shop', WIDE)), page);
  return page;
}
const OFF_AND_ASKS = { on: [false, false], all: false, notice: CANT_TELL };

test('each of the four combinations stands after a restart as it was, twice in a row', () => inFolder(async (root) => {
  for (const want of [[false, false], [true, false], [false, true], [true, true]]) {
    const switches = start(root);
    await switches.set('shop', 'fix', want[0]);
    await switches.set('shop', 'merge', want[1]);
    for (let n = 0; n < 2; n++) assert.deepEqual(await restarted(root), { on: want, all: false, notice: null }, String(want));
  }
  await start(root).setPosition('shop', 'all', { live: { is: 'not-live' } });
  assert.deepEqual(await restarted(root), { on: [true, true], all: true, notice: null });
}));

test('a file that is not what the board saved last gives both off, and the sentence stays until a click', () => inFolder(async (root) => {
  const changes = {
    'an older file of the board': async (text, older) => older,
    'the position of auto-merge': async (text) => text.replace('"on": true,\n    "changedAt"', '"on": true,\n    "all": true,\n    "changedAt"'),
    'a field the board does not know': async (text) => text.replace('{', '{\n  "extra": 1,'),
    'only white space': async (text) => `${text}\n`,
  };
  for (const [what, change] of Object.entries(changes)) {
    await start(root).set('shop', 'fix', true);
    const older = await readFile(fileOf(root), 'utf8');
    await bothOn(root);
    const text = await readFile(fileOf(root), 'utf8');
    const other = await change(text, older);
    assert.notEqual(other, text, what);
    await writeFile(fileOf(root), other);
    assert.deepEqual(await restarted(root), OFF_AND_ASKS, what);
    // Saved off, and another restart still says it: it was not read yet.
    const saved = JSON.parse(await readFile(fileOf(root), 'utf8'));
    assert.deepEqual([saved.fix.on, saved.merge.on], [false, false], what);
    assert.deepEqual(await restarted(root), OFF_AND_ASKS, what);
    const switches = start(root);
    await switches.set('shop', 'fix', false);
    assert.equal((await switches.look('shop')).notice, null);
    assert.equal((await restarted(root)).notice, null);
  }
}));

test('with the record missing, broken, of another copy or not to be read, both are off with the sentence', () => inFolder(async (root) => inFolder(async (other) => {
  const ways = {
    missing: (file) => rm(file),
    broken: (file) => writeFile(file, '{ half'),
    empty: (file) => writeFile(file, 'null'),
    // A file without rights: not on Windows and not as root, where it can be read all the same.
    ...(!readOnly.skip && { 'not to be read': (file) => chmod(file, 0o000) }),
    'of another copy of the board': async (file) => {
      // The same switches, saved by a board in another folder.
      await mkdir(dirOf(other), { recursive: true });
      await cp(fileOf(root), fileOf(other));
      await ownRecord(other).keep('shop', RECORD, await readFile(fileOf(other), 'utf8'));
      const theirs = await recordOf(other);
      await cp(theirs, file);
    },
    'of another project of this copy': async (file) => {
      // The same switches, saved for another project.
      await ownRecord(root).keep('other', RECORD, await readFile(fileOf(root), 'utf8'));
      await cp(join(file, '..', `${createHash('sha256').update(`other\0${RECORD}`).digest('hex')}.json`), file);
    },
    'the board moved to another folder': async () => {},
  };
  for (const [what, spoil] of Object.entries(ways)) {
    await removeTempDir(recordDir());
    await removeTempDir(join(root, 'data'));
    await bothOn(root);
    const file = await recordOf(root);
    assert.ok(file, what);
    await spoil(file);
    let at = root;
    if (what === 'the board moved to another folder') {
      at = join(other, 'moved');
      await cp(join(root, 'data'), join(at, 'data'), { recursive: true });
    }
    assert.deepEqual(await restarted(at), OFF_AND_ASKS, what);
  }
})));

test('both off already: nothing is said, with or without a record', () => inFolder(async (root) => {
  await mkdir(dirOf(root), { recursive: true });
  await writeFile(fileOf(root), JSON.stringify({ fix: { on: false, changedAt: AT }, merge: { on: false, changedAt: AT }, extra: true }));
  assert.deepEqual(await restarted(root), { on: [false, false], all: false, notice: null });
}));

test('the record holds a fingerprint and a time, and no name and no path', () => inFolder(async (root) => {
  await removeTempDir(recordDir());
  await bothOn(root);
  const [file, ...more] = await records();
  assert.deepEqual(more, []);
  assert.match(relative(recordDir(), file).replaceAll('\\', '/'), /^[0-9a-f]{64}\/switches\/[0-9a-f]{64}\.json$/);
  // Only you can open the folders.
  if (process.platform !== 'win32') for (const folder of [recordDir(), join(file, '..', '..'), join(file, '..')]) assert.equal((await stat(folder)).mode & 0o777, 0o700);
  const value = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(Object.keys(value), ['fingerprint', 'at']);
  assert.match(value.fingerprint, /^[0-9a-f]{64}$/);
  assert.ok(!Number.isNaN(Date.parse(value.at)));
}));

test('a project that was removed and added again starts with both off, also after a restart', () => inFolder(async (root) => {
  const switches = await bothOn(root);
  const older = await readFile(fileOf(root), 'utf8');
  await switches.leave('shop');
  assert.deepEqual(await restarted(root), { on: [false, false], all: false, notice: null });
  // Nor does the file from before turn them on again.
  await writeFile(fileOf(root), older);
  assert.deepEqual(await restarted(root), OFF_AND_ASKS);
  // Removed while the sentence is shown: it goes too.
  await start(root).leave('shop');
  assert.deepEqual(await restarted(root), { on: [false, false], all: false, notice: null });
}));

test('a start that shows both off leaves no "on" for a later start', () => inFolder(async (root) => {
  const bad = {
    gone: () => rm(fileOf(root)),
    broken: () => writeFile(fileOf(root), '{ half'),
    'both off': () => writeFile(fileOf(root), JSON.stringify({ fix: { on: false, changedAt: AT }, merge: { on: false, changedAt: AT } })),
    ...(!readOnly.skip && { 'not to be read': () => chmod(fileOf(root), 0o000) }),
  };
  for (const [what, spoil] of Object.entries(bad)) {
    await removeTempDir(join(root, 'data'));
    await bothOn(root);
    const older = await readFile(fileOf(root), 'utf8');
    await spoil();
    assert.deepEqual(onOff(await start(root).look('shop')), [false, false], what);
    await chmod(fileOf(root), 0o600).catch(() => {});
    await writeFile(fileOf(root), older);
    assert.deepEqual(await restarted(root), OFF_AND_ASKS, what);
  }
}));

test('a record that could not be taken away at the start is taken away at a later look', readOnly, () => inFolder(async (root) => {
  await bothOn(root);
  const file = await recordOf(root);
  await rm(fileOf(root));
  const switches = start(root);
  await chmod(join(file, '..'), 0o500);
  try {
    await switches.look('shop');
    await readFile(file);
  } finally {
    await chmod(join(file, '..'), 0o700);
  }
  await switches.look('shop');
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  // And a click after that is kept like any other.
  await switches.set('shop', 'fix', true);
  await switches.look('shop');
  assert.deepEqual((await restarted(root)).on, [true, false]);
}));

test('a click that is saved after that is not taken away by the second try', readOnly, () => inFolder(async (root) => {
  await bothOn(root);
  const folder = join(await recordOf(root), '..');
  await rm(fileOf(root));
  const switches = start(root);
  await chmod(folder, 0o500);
  try {
    await switches.look('shop');
  } finally {
    await chmod(folder, 0o700);
  }
  // Changed from outside before the next look: the click then saves both off first, and after that its own choice.
  await writeFile(fileOf(root), '{}');
  await switches.set('shop', 'fix', true);
  await switches.look('shop');
  assert.deepEqual((await restarted(root)).on, [true, false]);
}));

test('a project that is not on the list at a start loses its record, and no other does', () => inFolder(async (root) => {
  await bothOn(root);
  const record = ownRecord(root);
  await record.keep('other', RECORD, 'theirs');
  await record.keep('shop', 'another-kind', 'kept');
  await record.keep('other', 'another-kind', 'kept too');
  await createSwitches({ root, built: WIDE, atStart: ['other'] }).forgetOthers(['other']);
  assert.equal(await record.holds('other', RECORD, 'theirs'), true);
  assert.equal(await record.holds('shop', 'another-kind', 'kept'), true);
  assert.equal(await record.holds('other', 'another-kind', 'kept too'), true);
  // Back on the list: the file is still there and says on.
  assert.deepEqual(await restarted(root), OFF_AND_ASKS);
  await createSwitches({ root, demo: true }).forgetOthers([]);
  assert.equal(await record.holds('other', RECORD, 'theirs'), true);
}));

/* ---------- saving that fails halfway: off is what remains ---------- */

/** Saving with the file, the record or both not to be written. */
async function failing(root, which, fn) {
  const dirs = { file: [dirOf(root)], record: [join((await recordOf(root)), '..')] }[which];
  for (const d of dirs) await chmod(d, 0o500);
  try {
    await fn();
  } finally {
    for (const d of dirs) await chmod(d, 0o700);
  }
}

test('"on" counts only when the file and the record are both saved', readOnly, () => inFolder(async (root) => {
  for (const which of ['file', 'record']) {
    await removeTempDir(join(root, 'data'));
    const switches = start(root);
    await switches.set('shop', 'fix', true);
    await failing(root, which, async () => {
      await assert.rejects(switches.set('shop', 'merge', true), /Auto-merge stays off: it could not be saved \(EACCES\)/);
      assert.deepEqual(onOff(await switches.look('shop')), [true, false], which);
    });
    assert.deepEqual(await restarted(root), { on: [true, false], all: false, notice: null }, which);
  }
}));

test('"off" counts at once, and no restart turns it on again', readOnly, () => inFolder(async (root) => {
  for (const which of ['file', 'record']) {
    await removeTempDir(join(root, 'data'));
    const switches = await bothOn(root);
    const older = await readFile(fileOf(root), 'utf8');
    await failing(root, which, async () => {
      // The record can't be taken away in a folder that can't be written, so only the file case takes it first.
      await assert.rejects(switches.set('shop', 'merge', false), /Auto-merge is off now, but that could not be saved/);
      assert.equal((await switches.look('shop')).merge.on, false, which);
    });
    const after = shown(await start(root).look('shop'));
    assert.equal(after.on[1], false, which);
    // And the file from before does not come back to life.
    await writeFile(fileOf(root), older);
    if (which === 'file') assert.deepEqual(await restarted(root), OFF_AND_ASKS);
  }
}));

test('a stop between the file and the record leaves off, for "on" and for "off"', () => inFolder(async (root) => {
  // What a board that stopped halfway leaves: the new file, and the record of before (for "on") or none (for "off").
  for (const to of [true, false]) {
    await removeTempDir(join(root, 'data'));
    const switches = start(root);
    await switches.set('shop', 'fix', true);
    await switches.set('shop', 'merge', !to);
    const file = await recordOf(root);
    const before = await readFile(file, 'utf8');
    await switches.set('shop', 'merge', to);
    if (to) await writeFile(file, before);
    else await rm(file);
    assert.deepEqual(await restarted(root), OFF_AND_ASKS, String(to));
  }
}));

test('a narrower choice takes the record away before it writes the file', readOnly, () => inFolder(async (root) => {
  const switches = await bothOn(root);
  const file = await recordOf(root);
  await chmod(dirOf(root), 0o500);
  try {
    await assert.rejects(switches.set('shop', 'fix', false), /After a restart both may be off\./);
    await assert.rejects(readFile(file), { code: 'ENOENT' });
  } finally {
    await chmod(dirOf(root), 0o700);
  }
}));

test('when the board cannot save that it turned them off, it keeps saying that it cannot tell', readOnly, () => inFolder(async (root) => {
  await bothOn(root);
  await rm(await recordOf(root));
  await chmod(dirOf(root), 0o500);
  try {
    const switches = start(root);
    for (let n = 0; n < 2; n++) assert.deepEqual(shown(await switches.look('shop')), { ...OFF_AND_ASKS, notice: `${CANT_TELL} The board could not save that (EACCES).` });
  } finally {
    await chmod(dirOf(root), 0o700);
  }
}));

/* ---------- not in the user's folder ---------- */

test('no test reads or writes the record in the user’s own folder, and the demo writes none at all', () => inFolder(async (root) => {
  assert.ok(GUARDED, 'test/no-github.mjs sets it');
  for (const home of [homedir(), userInfo().homedir]) assert.ok(!GUARDED.startsWith(join(home, '.agent-board')));
  await removeTempDir(recordDir());
  const demo = createSwitches({ root, demo: true });
  await demo.set('shop', 'fix', true);
  await demo.look('shop');
  await demo.leave('shop');
  assert.deepEqual(await records(), []);
  // A program a test starts inherits the folder.
  const said = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `import { recordDir } from ${JSON.stringify(new URL('../src/own-record.mjs', import.meta.url).href)}; process.stdout.write(recordDir());`], { env: { ...process.env } });
  assert.equal(said.stdout, recordDir());
  assert.equal(recordDir({}), join(homedir(), '.agent-board'));
}));

test('every test file that keeps switches loads the guard', async () => {
  const here = fileURLToPath(new URL('.', import.meta.url));
  for (const name of await readdir(here)) {
    if (!name.endsWith('.test.mjs')) continue;
    const text = await readFile(join(here, name), 'utf8');
    if (/createSwitches|readSwitches/.test(text)) assert.match(text, /no-github\.mjs/, name);
  }
});

test('the record is one of the files that decide about merging', () => {
  assert.ok(MERGING_FILES.includes('src/own-record.mjs'));
});
