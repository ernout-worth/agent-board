import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BUILT, CHANGED_OUTSIDE, createSwitches, readSwitches } from '../src/auto.mjs';

const OPEN = { fix: true, merge: true };
const inFolder = async (fn) => {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-auto-'));
  try { await fn(root); } finally { await rm(root, { recursive: true, force: true }); }
};
const dirOf = (root, id = 'shop') => join(root, 'data', id, 'auto-merge');
const fileOf = (root, id) => join(dirOf(root, id), 'switch.json');
const put = async (root, value, id) => {
  await mkdir(dirOf(root, id), { recursive: true });
  await writeFile(fileOf(root, id), typeof value === 'string' ? value : JSON.stringify(value));
};
const saved = async (root, id) => JSON.parse(await readFile(fileOf(root, id), 'utf8'));
const onOff = (view) => [view.fix.on, view.merge.on];
/** A clock that moves a minute each time it is asked. */
const clock = () => {
  let minute = 0;
  return () => new Date(Date.UTC(2030, 0, 1, 12, minute++));
};
const AT = '2030-01-01T08:00:00.000Z';
const BOTH_ON = { fix: { on: true, changedAt: AT }, merge: { on: true, changedAt: AT } };

test('with no file both switches are off, and looking writes nothing', () => inFolder(async (root) => {
  const view = await createSwitches({ root, built: OPEN }).look('shop');
  assert.deepEqual(view, { fix: { on: false, since: null, built: true }, merge: { on: false, since: null, built: true }, notice: null });
  await assert.rejects(stat(join(root, 'data')), { code: 'ENOENT' });
}));

test('a file that is broken or can’t be read gives both off, and says so', () => inFolder(async (root) => {
  for (const [i, text] of ['{ half', 'null', '[]', '"on"'].entries()) {
    await put(root, text, `p${i}`);
    for (const view of [await createSwitches({ root, built: OPEN }).look(`p${i}`), await readSwitches(root, `p${i}`, OPEN)]) {
      assert.deepEqual(onOff(view), [false, false], text);
      assert.match(view.notice, /could not read data\/p\d\/auto-merge\/switch\.json/, text);
    }
  }
  // A folder where the file should be: there, and not to be read.
  await mkdir(fileOf(root, 'folder'), { recursive: true });
  const view = await createSwitches({ root, built: OPEN }).look('folder');
  assert.deepEqual(onOff(view), [false, false]);
  assert.match(view.notice, /could not read/);
}));

test('a switch that is missing or not written as the board writes it is off', () => inFolder(async (root) => {
  const cases = [{ fix: { on: true, changedAt: AT } }, { fix: { on: true, changedAt: AT }, merge: { on: 'yes', changedAt: AT } }, { fix: { on: true, changedAt: AT }, merge: { on: true } }, { fix: { on: true, changedAt: AT }, merge: { on: true, changedAt: 'soon' } }];
  for (const [i, value] of cases.entries()) {
    await put(root, value, `p${i}`);
    assert.deepEqual(onOff(await createSwitches({ root, built: OPEN }).look(`p${i}`)), [true, false], JSON.stringify(value));
  }
}));

test('each switch goes on and off by itself, in all four combinations, and is saved', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN, now: clock() });
  const steps = [['fix', true, [true, false]], ['merge', true, [true, true]], ['fix', false, [false, true]], ['merge', false, [false, false]]];
  const said = [];
  for (const [which, on, want] of steps) {
    said.push(await switches.set('shop', which, on));
    const view = await switches.look('shop');
    assert.deepEqual(onOff(view), want);
    assert.equal(view.notice, null, 'the board’s own save is no change from outside');
    const file = await saved(root);
    assert.deepEqual([file.fix.on, file.merge.on], want);
  }
  assert.deepEqual(said, ['Auto-fix is on.', 'Auto-merge is on.', 'Auto-fix is off.', 'Auto-merge is off.']);
}));

test('"since" is when the switch was turned on, and stays when it is turned on again', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN, now: clock() });
  await switches.set('shop', 'fix', true);
  const { since } = (await switches.look('shop')).fix;
  assert.equal(since, '2030-01-01T12:00:00.000Z');
  await switches.set('shop', 'fix', true);
  await switches.set('shop', 'merge', true);
  assert.equal((await switches.look('shop')).fix.since, since);
}));

test('a new server that reads the same file has the same switches', () => inFolder(async (root) => {
  await createSwitches({ root, built: OPEN, now: clock() }).set('shop', 'merge', true);
  const view = await createSwitches({ root, built: OPEN }).look('shop');
  assert.deepEqual(onOff(view), [false, true]);
  assert.equal(view.merge.since, '2030-01-01T12:00:00.000Z');
  assert.deepEqual(await readSwitches(root, 'shop', OPEN), view);
}));

test('every project has its own switches', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN });
  await switches.set('shop', 'fix', true);
  assert.deepEqual(onOff(await switches.look('other')), [false, false]);
  await put(root, '{}', 'other');
  assert.equal((await switches.look('other')).notice, CHANGED_OUTSIDE);
  assert.deepEqual(onOff(await switches.look('shop')), [true, false]);
}));

test('a file changed from outside turns both off and says so, also when it says "on"', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN, now: clock() });
  await switches.look('shop');
  for (const [what, change] of [
    ['a new file', () => put(root, BOTH_ON)],
    ['other words in it', () => put(root, { ...BOTH_ON, merge: { on: true, changedAt: '2030-01-02T08:00:00.000Z' } })],
    ['broken', () => put(root, '{ half')],
    ['gone', () => rm(fileOf(root))],
    ['not to be read', async () => { await rm(fileOf(root)); await mkdir(fileOf(root)); }],
  ]) {
    await switches.set('shop', 'fix', true);
    assert.equal((await switches.look('shop')).notice, null, what);
    await change();
    const view = await switches.look('shop');
    assert.deepEqual(onOff(view), [false, false], what);
    assert.ok(view.notice.startsWith(CHANGED_OUTSIDE), what);
    // It stays off, and the sentence stays until the user clicks.
    assert.deepEqual(await switches.look('shop'), view, what);
    if (what === 'not to be read') break; // nothing can be saved over a folder
    const file = await saved(root);
    assert.deepEqual([file.fix.on, file.merge.on], [false, false], `${what}: saved`);
  }
}));

test('a click that finds the file changed counts, and the other switch is off', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN });
  await switches.set('shop', 'merge', true);
  await put(root, BOTH_ON);
  assert.equal(await switches.set('shop', 'fix', true), 'Auto-fix is on.');
  let view = await switches.look('shop');
  assert.deepEqual(onOff(view), [true, false]);
  assert.equal(view.notice, CHANGED_OUTSIDE);
  await switches.set('shop', 'fix', false);
  view = await switches.look('shop');
  assert.equal(view.notice, null);
}));

test('no switch can be turned on before its work is built', () => inFolder(async (root) => {
  assert.deepEqual(BUILT, { fix: false, merge: false });
  const switches = createSwitches({ root });
  await assert.rejects(switches.set('shop', 'fix', true), /^Error: Auto-fix is coming later/);
  await assert.rejects(switches.set('shop', 'merge', true), /^Error: Auto-merge is coming later/);
  await assert.rejects(stat(fileOf(root)), { code: 'ENOENT' });
  assert.deepEqual((await switches.look('shop')).fix, { on: false, since: null, built: false });
  assert.equal(await switches.set('shop', 'fix', false), 'Auto-fix is off.');
}));

test('a file that says "on" for what is not built is saved as off, so a later release starts nothing', () => inFolder(async (root) => {
  await put(root, BOTH_ON);
  assert.deepEqual(onOff(await readSwitches(root, 'shop')), [false, false]);
  const view = await createSwitches({ root }).look('shop');
  assert.deepEqual(onOff(view), [false, false]);
  assert.equal(view.notice, CHANGED_OUTSIDE);
  // The later release, where both are built, finds them off.
  assert.deepEqual(onOff(await createSwitches({ root, built: OPEN }).look('shop')), [false, false]);
}));

test('only true and false are taken, for the two switches there are', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN });
  for (const on of ['yes', 'true', 1, 0, null, undefined, {}]) await assert.rejects(switches.set('shop', 'fix', on), /Say "on": true/, String(on));
  for (const which of ['both', 'notice', '__proto__', 'constructor']) await assert.rejects(switches.set('shop', which, true), /no such switch/, which);
  await assert.rejects(stat(fileOf(root)), { code: 'ENOENT' });
}));

test('two clicks and a page load at the same moment lose nothing and are no change from outside', () => inFolder(async (root) => {
  for (let i = 0; i < 20; i++) {
    const id = `p${i}`;
    const switches = createSwitches({ root, built: OPEN });
    await switches.look(id);
    const [, during, , after] = await Promise.all([switches.set(id, 'fix', true), switches.look(id), switches.set(id, 'merge', true), switches.look(id)]);
    assert.equal(during.notice, null);
    assert.deepEqual(onOff(after), [true, true]);
    assert.equal(after.notice, null);
    const file = await saved(root, id);
    assert.deepEqual([file.fix.on, file.merge.on], [true, true]);
    assert.deepEqual(await readdir(dirOf(root, id)), ['switch.json']);
  }
}));

// A folder that can't be written in stops no one who is root.
const readOnly = { skip: process.getuid?.() === 0 || process.platform === 'win32' };

test('when it can’t be saved, on stays off and off counts at once', readOnly, () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN });
  await switches.set('shop', 'fix', true);
  await chmod(dirOf(root), 0o500);
  try {
    await assert.rejects(switches.set('shop', 'merge', true), /Auto-merge stays off: it could not be saved \(EACCES\)/);
    assert.deepEqual(onOff(await switches.look('shop')), [true, false]);
    await assert.rejects(switches.set('shop', 'fix', false), /Auto-fix is off now, but that could not be saved/);
    assert.deepEqual(onOff(await switches.look('shop')), [false, false]);
  } finally {
    await chmod(dirOf(root), 0o700);
  }
}));

test('a change from outside that can’t be saved over is off all the same, and saved later', readOnly, () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN });
  await switches.look('shop');
  await put(root, BOTH_ON);
  await chmod(dirOf(root), 0o500);
  try {
    const view = await switches.look('shop');
    assert.deepEqual(onOff(view), [false, false]);
    assert.match(view.notice, /could not save that \(EACCES\)/);
  } finally {
    await chmod(dirOf(root), 0o700);
  }
  assert.deepEqual(onOff(await switches.look('shop')), [false, false]);
  const file = await saved(root);
  assert.deepEqual([file.fix.on, file.merge.on], [false, false]);
}));

test('the demo keeps the switches in memory only, and can turn both on', () => inFolder(async (root) => {
  const switches = createSwitches({ root, demo: true });
  assert.deepEqual(onOff(await switches.look('demo')), [false, false]);
  await switches.set('demo', 'fix', true);
  await switches.set('demo', 'merge', true);
  const view = await switches.look('demo');
  assert.deepEqual(onOff(view), [true, true]);
  assert.equal(view.fix.built, true);
  assert.equal(view.notice, null);
  await assert.rejects(stat(join(root, 'data')), { code: 'ENOENT' });
}));
