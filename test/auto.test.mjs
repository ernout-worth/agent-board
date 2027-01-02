// The switches for auto-fix and auto-merge: the module, the server's two routes, what the page draws and what `status` says.
// Everything here is invented and runs in a temporary folder: no test writes in the board's own data/.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import './no-github.mjs';
import { boardViewHtml } from '../public/board-view.js';
import { overviewHtml } from '../public/overview.js';
import { sinceText } from '../public/shared.js';
import { BUILT, CANT_TELL, CHANGED_OUTSIDE, RECORD, createSwitches, readMerges, readSensitive, readSwitches, remember } from '../src/auto.mjs';
import { ticketSays } from '../src/board.mjs';
import { ownRecord } from '../src/own-record.mjs';
import { waitingPart } from '../src/overview.mjs';
import { statusText } from '../src/team.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

const OPEN = { fix: true, merge: true };
const NONE = { fix: false, merge: false };
const inFolder = async (fn) => {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-auto-'));
  try { await fn(root); } finally { await removeTempDir(root); }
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
/** As the board left the file itself: with its own record of it. */
const own = async (root, value, id = 'shop') => {
  await put(root, value, id);
  await ownRecord(root).keep(id, RECORD, await readFile(fileOf(root, id), 'utf8'));
};
const AT = '2030-01-01T08:00:00.000Z';
/** What the board hands along for a project that isn't live (AB-259). */
const NOT_LIVE = { live: { is: 'not-live' } };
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
    await own(root, value, `p${i}`);
    assert.deepEqual(onOff(await createSwitches({ root, built: OPEN, atStart: [`p${i}`] }).look(`p${i}`)), [true, false], JSON.stringify(value));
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
  const view = await createSwitches({ root, built: OPEN, atStart: ['shop'] }).look('shop');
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
  const switches = createSwitches({ root, built: NONE });
  await assert.rejects(switches.set('shop', 'fix', true), /^Error: Auto-fix is coming later/);
  await assert.rejects(switches.set('shop', 'merge', true), /^Error: Auto-merge is coming later/);
  await assert.rejects(stat(fileOf(root)), { code: 'ENOENT' });
  assert.deepEqual((await switches.look('shop')).fix, { on: false, since: null, built: false });
  assert.equal(await switches.set('shop', 'fix', false), 'Auto-fix is off.');
}));

test('a file that says "on" for what is not built is saved as off, so a later release starts nothing', () => inFolder(async (root) => {
  await put(root, BOTH_ON);
  assert.deepEqual(onOff(await readSwitches(root, 'shop', NONE)), [false, false]);
  const view = await createSwitches({ root, built: NONE, atStart: ['shop'] }).look('shop');
  assert.deepEqual(onOff(view), [false, false]);
  // With nothing to turn on, the sentence does not ask for a click.
  assert.equal(view.notice, CHANGED_OUTSIDE.replace(' Turn them on here if you want them.', ''));
  // The later release, where both are built, finds them off.
  assert.deepEqual(onOff(await createSwitches({ root, built: OPEN, atStart: ['shop'] }).look('shop')), [false, false]);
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

test('a project that joins after the start gets no "on" from a file that is there already', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN, atStart: ['other'] });
  await put(root, BOTH_ON);
  const view = await switches.look('shop');
  assert.deepEqual(onOff(view), [false, false]);
  assert.equal(view.notice, CHANGED_OUTSIDE);
  const file = await saved(root);
  assert.deepEqual([file.fix.on, file.merge.on], [false, false]);
  // Also when the first it hears of the project is a click on the other switch.
  await put(root, BOTH_ON, 'late');
  await switches.set('late', 'fix', true);
  assert.deepEqual(onOff(await switches.look('late')), [true, false]);
}));

test('a project that leaves the board has both off, also when it was never looked at', () => inFolder(async (root) => {
  await put(root, BOTH_ON, 'unseen');
  const switches = createSwitches({ root, built: OPEN, atStart: ['shop', 'unseen', 'plain'] });
  await switches.set('shop', 'merge', true);
  for (const id of ['shop', 'unseen', 'plain']) await switches.leave(id);
  for (const id of ['shop', 'unseen']) {
    const file = await saved(root, id);
    assert.deepEqual([file.fix.on, file.merge.on], [false, false], id);
    assert.deepEqual(await switches.look(id), { fix: { on: false, since: null, built: true }, merge: { on: false, since: null, built: true }, notice: null }, id);
  }
  // Nothing was on, so nothing is written for it.
  await assert.rejects(stat(fileOf(root, 'plain')), { code: 'ENOENT' });
  // A file put there while it is away turns nothing on.
  await put(root, BOTH_ON, 'plain');
  assert.deepEqual(onOff(await switches.look('plain')), [false, false]);
}));

test('an "off" of a project that leaves, and can’t be saved, is saved when it is looked at again', readOnly, () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN });
  await switches.set('shop', 'merge', true);
  await chmod(dirOf(root), 0o500);
  try {
    await switches.leave('shop');
  } finally {
    await chmod(dirOf(root), 0o700);
  }
  assert.deepEqual(onOff(await switches.look('shop')), [false, false]);
  assert.equal((await saved(root)).merge.on, false);
}));

test('an "off" that could not be saved is saved at a later look, so a restart keeps it off', readOnly, () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: OPEN });
  await switches.set('shop', 'fix', true);
  await switches.set('shop', 'merge', true);
  await chmod(dirOf(root), 0o500);
  try {
    await assert.rejects(switches.set('shop', 'fix', false), /off now, but that could not be saved/);
    // Still not to be written: it stays off, and the file is as it was.
    assert.deepEqual(onOff(await switches.look('shop')), [false, true]);
    assert.equal((await saved(root)).fix.on, true);
  } finally {
    await chmod(dirOf(root), 0o700);
  }
  const view = await switches.look('shop');
  assert.deepEqual(onOff(view), [false, true]);
  assert.equal(view.notice, null, 'no change from outside');
  // Saved once: the next look writes nothing. (A save puts a new file in place.)
  const { ino } = await stat(fileOf(root));
  await switches.look('shop');
  assert.equal((await stat(fileOf(root))).ino, ino);
  assert.deepEqual(onOff(await createSwitches({ root, built: OPEN, atStart: ['shop'] }).look('shop')), [false, true]);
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

/* ---------- the server, run from a copy of the board in a temporary folder ---------- */
const HERE = fileURLToPath(new URL('..', import.meta.url));

/** A copy of the board with one invented project that has no repository. Without `open` no switch is built, as in an earlier release. */
async function withBoard({ open = true }, fn) {
  const copy = await mkdtemp(join(tmpdir(), 'agent-board-switch-'));
  for (const f of ['server.mjs', 'team.mjs', 'package.json', 'src', 'public', 'team']) await cp(join(HERE, f), join(copy, f), { recursive: true });
  await writeFile(join(copy, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'shop', name: 'Shop', code: 'SH' }] }));
  const file = join(copy, 'src', 'auto.mjs');
  const source = await readFile(file, 'utf8');
  const says = 'BUILT = Object.freeze({ fix: true, merge: true, mergeAll: true })';
  assert.ok(source.includes(says));
  if (!open) await writeFile(file, source.replace(says, 'BUILT = Object.freeze({ fix: false, merge: false, mergeAll: false })'));
  // Its own home folder, so no chat of this computer is read.
  const env = { ...process.env, HOME: join(copy, 'home'), LOCALAPPDATA: join(copy, 'home'), APPDATA: join(copy, 'home'), AGENT_BOARD_RECORD_MS: '3600000' };
  const running = [];
  const start = async () => {
    const { server, port } = await startServer({ cwd: copy, env });
    running.push(server);
    const origin = `http://127.0.0.1:${port}`;
    const post = (which, body, { headers = {}, project = 'shop' } = {}) => new Promise((resolve, reject) => {
      // Not fetch: it does not let a test choose the Host header.
      const req = request({ host: '127.0.0.1', port, method: 'POST', path: `/api/projects/${project}/${which}`, headers: { origin, 'content-type': 'application/json', ...headers } }, (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve([res.statusCode, text]));
      }).on('error', reject);
      req.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
    const read = async (path = '/api/projects/shop') => (await fetch(`${origin}${path}`)).json();
    const stop = () => new Promise((resolve) => (server.exitCode !== null ? resolve() : server.once('close', resolve).kill()));
    return { post, read, stop, port };
  };
  try {
    await fn({ copy, start, env });
  } finally {
    for (const server of running) server.kill();
    await removeTempDir(copy);
  }
}

test('each route sets its own switch, leaves the other as it was, and writes the file', () => withBoard({}, async ({ copy, start }) => {
  const board = await start();
  assert.deepEqual(onOff((await board.read()).auto), [false, false]);
  const steps = [['auto-fix', true, [true, false], 'Auto-fix is on.'], ['auto-merge', true, [true, true], 'Auto-merge is on.'], ['auto-fix', false, [false, true], 'Auto-fix is off.'], ['auto-merge', false, [false, false], 'Auto-merge is off.']];
  for (const [route, on, want, sentence] of steps) {
    assert.deepEqual(await board.post(route, { on }), [200, JSON.stringify({ message: sentence })]);
    const { auto } = await board.read();
    assert.deepEqual(onOff(auto), want);
    assert.equal(auto.notice, null);
    const file = await saved(copy);
    assert.deepEqual([file.fix.on, file.merge.on], want);
  }
}));

test('a real project can turn auto-merge on with a click, and it is off until then, also after an update of the board', () => withBoard({}, async ({ copy, start }) => {
  assert.deepEqual(BUILT, { fix: true, merge: true, mergeAll: true });
  // As a board from before auto-merge left it: the user had auto-fix on, and auto-merge could not go on.
  const since = '2029-01-01T08:00:00.000Z';
  await own(copy, { fix: { on: true, changedAt: since }, merge: { on: false, changedAt: null } });
  let board = await start();
  let { auto } = await board.read();
  assert.deepEqual([auto.fix, auto.merge, auto.notice], [{ on: true, since, built: true }, { on: false, since: null, built: true, allBuilt: true }, null]);
  assert.deepEqual(await board.post('auto-merge', { on: true }), [200, JSON.stringify({ message: 'Auto-merge is on.' })]);
  await board.stop();
  board = await start();
  ({ auto } = await board.read());
  assert.deepEqual(onOff(auto), [true, true]);
}));

test('a POST that is not from the board’s own page, or does not say true or false, changes nothing', () => withBoard({}, async ({ copy, start }) => {
  const board = await start();
  for (const route of ['auto-fix', 'auto-merge']) {
    for (const headers of [{ origin: 'http://example.test' }, { origin: '' }, { host: 'example.test', origin: 'http://example.test' }, { host: `localhost.example.test:${board.port}`, origin: `http://localhost.example.test:${board.port}` }, { 'content-type': 'text/plain' }]) {
      const [status] = await board.post(route, { on: true }, { headers });
      assert.equal(status, 403, `${route} ${JSON.stringify(headers)}`);
    }
    for (const body of [{ on: 'yes' }, { on: 'true' }, { on: 1 }, {}, '[', 'null']) {
      const [status] = await board.post(route, body);
      assert.equal(status, 409, `${route} ${JSON.stringify(body)}`);
    }
    assert.equal((await board.post(route, { on: true }, { project: 'other' }))[0], 404);
  }
  await assert.rejects(stat(fileOf(copy)), { code: 'ENOENT' });
  assert.deepEqual(onOff((await board.read()).auto), [false, false]);
}));

test('the route takes one of the three positions, and the widest only as the board’s own questions send it (AB-259)', () => withBoard({}, async ({ copy, start }) => {
  const board = await start();
  const [status, text] = await board.post('auto-merge', { position: 'all' });
  assert.equal(status, 409, text);
  for (const position of ['wide', 'All', true, 1, null, ['all']]) assert.equal((await board.post('auto-merge', { position }))[0], 409, JSON.stringify(position));
  for (const headers of [{ origin: 'http://example.test' }, { 'content-type': 'text/plain' }]) assert.equal((await board.post('auto-merge', { position: 'ordinary' }, { headers }))[0], 403);
  await assert.rejects(stat(fileOf(copy)), { code: 'ENOENT' });
  // A position on the route of auto-fix is not looked at.
  assert.equal((await board.post('auto-fix', { position: 'ordinary' }))[0], 409);
  assert.deepEqual(await board.post('auto-merge', { position: 'ordinary' }), [200, JSON.stringify({ message: 'Auto-merge is on for ordinary tickets.' })]);
  const { auto } = await board.read();
  assert.deepEqual([auto.merge.on, auto.merge.all, auto.merge.allBuilt], [true, undefined, true]);
  assert.deepEqual(await board.post('auto-merge', { position: 'off' }), [200, JSON.stringify({ message: 'Auto-merge is off.' })]);
}));

test('while a switch is not built the route refuses to turn it on', () => withBoard({ open: false }, async ({ copy, start }) => {
  const board = await start();
  for (const route of ['auto-fix', 'auto-merge']) {
    const [status, text] = await board.post(route, { on: true });
    assert.equal(status, 409);
    assert.match(text, /is coming later/);
  }
  await assert.rejects(stat(fileOf(copy)), { code: 'ENOENT' });
  const { auto } = await board.read();
  assert.deepEqual([auto.fix.built, auto.merge.built], [false, false]);
}));

test('a restart keeps the switches, and a change to the file while the board runs turns both off', () => withBoard({}, async ({ copy, start }) => {
  let board = await start();
  await board.post('auto-merge', { on: true });
  const { since } = (await board.read()).auto.merge;
  await board.stop();
  board = await start();
  assert.deepEqual((await board.read()).auto.merge, { on: true, since, built: true, allBuilt: true });
  await put(copy, BOTH_ON);
  const { auto } = await board.read();
  assert.deepEqual(onOff(auto), [false, false]);
  assert.equal(auto.notice, CHANGED_OUTSIDE);
  const file = await saved(copy);
  assert.deepEqual([file.fix.on, file.merge.on], [false, false]);
}));

test('a project taken off the list by hand and put back starts with both off', () => withBoard({}, async ({ copy, start }) => {
  let board = await start();
  await board.post('auto-merge', { on: true });
  await board.stop();
  const left = await readFile(fileOf(copy), 'utf8');
  await listOf(copy, 'other');
  board = await start();
  // The board takes the record away right after its start.
  for (let n = 0; n < 100 && (await ownRecord(copy).holds('shop', RECORD, left)); n++) await new Promise((resolve) => setTimeout(resolve, 50));
  await board.stop();
  await listOf(copy, 'shop');
  board = await start();
  const { auto } = await board.read();
  assert.deepEqual([onOff(auto), auto.notice], [[false, false], CANT_TELL]);
}));

test('the board reads the file at the start, so a change before the first page counts as one from outside', () => withBoard({}, async ({ copy, start }) => {
  await put(copy, '{}');
  const board = await start();
  // Another address first: it reads no project, and it is answered after the look at the start.
  await board.read('/api/projects');
  await new Promise((resolve) => setTimeout(resolve, 200));
  await put(copy, BOTH_ON);
  const { auto } = await board.read();
  assert.deepEqual(onOff(auto), [false, false]);
  assert.equal(auto.notice, CHANGED_OUTSIDE);
}));

/** A click in the projects window. */
const removeShop = async (board) => {
  const res = await fetch(`http://127.0.0.1:${board.port}/api/setup/remove`, { method: 'POST', headers: { origin: `http://127.0.0.1:${board.port}`, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'shop' }) });
  assert.equal(res.status, 200, await res.text());
};
const listOf = (copy, ...ids) => writeFile(join(copy, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: ids.map((id, i) => ({ id, name: id, code: `P${i}` })) }));

test('a project removed on the board and added again under the same name starts with both off', () => withBoard({}, async ({ copy, start }) => {
  const board = await start();
  await board.post('auto-merge', { on: true });
  await removeShop(board);
  assert.equal((await saved(copy)).merge.on, false, 'off at once, so a restart finds it off too');
  await listOf(copy, 'shop');
  const { auto } = await board.read();
  assert.deepEqual(onOff(auto), [false, false]);
  assert.equal(auto.notice, null);
}));

test('a project taken out of config.json and put back starts with both off', () => withBoard({}, async ({ copy, start }) => {
  const board = await start();
  await board.post('auto-merge', { on: true });
  await listOf(copy);
  await board.read('/api/overview');
  await listOf(copy, 'shop');
  assert.deepEqual(onOff((await board.read()).auto), [false, false]);
  assert.equal((await saved(copy)).merge.on, false);
}));

test('a file put there before its project is added to config.json turns nothing on', () => withBoard({}, async ({ copy, start }) => {
  const board = await start();
  await put(copy, BOTH_ON, 'later');
  await listOf(copy, 'shop', 'later');
  const { auto } = await board.read('/api/projects/later');
  assert.deepEqual(onOff(auto), [false, false]);
  assert.equal(auto.notice, CHANGED_OUTSIDE);
}));

test('the overview gets the switches of each project', () => withBoard({}, async ({ start }) => {
  const board = await start();
  await board.post('auto-fix', { on: true });
  const { projects } = await board.read('/api/overview');
  assert.deepEqual(onOff(projects[0].auto), [true, false]);
}));

test('`status` shows the switches and sets none: no command of team.mjs names them', () => withBoard({}, async ({ copy, env }) => {
  const run = (...args) => promisify(execFile)(process.execPath, ['team.mjs', ...args], { cwd: copy, env }).then((r) => r.stdout + r.stderr, (e) => e.stdout + e.stderr);
  assert.match(await run('status', 'shop'), /\nAuto-fix: off\nAuto-merge: off\n/);
  await own(copy, BOTH_ON);
  assert.match(await run('status', 'shop'), /\nAuto-fix: on since 1 Jan 2030 \d\d:00\nAuto-merge: ordinary tickets, on since 1 Jan 2030 \d\d:00\n/);
  // It only reads: the file is as it was.
  assert.deepEqual(await saved(copy), BOTH_ON);
  const usage = await run();
  assert.match(usage, /status/);
  assert.doesNotMatch(usage, /auto-fix|auto-merge|switch/i);
  const source = await readFile(join(HERE, 'team.mjs'), 'utf8');
  assert.doesNotMatch(source, /auto\.mjs|auto-merge|createSwitches/);
}));

/* ---------- what the page and `status` say ---------- */
const NOW = new Date(2030, 0, 2, 15, 0).getTime();
const at = (day, hour) => new Date(2030, 0, day, hour, 5).toISOString();
const view = (fix, merge, { built = true, notice = null } = {}) => ({ fix: { on: Boolean(fix), since: fix || null, built }, merge: { on: Boolean(merge), since: merge || null, built }, notice });
const boardOf = (auto, ui) => boardViewHtml({ id: 'shop', name: 'Shop <b>', cards: [], epics: [], briefs: [], choices: [], chats: [], columns: [{ id: 'ready', title: 'Ready', hint: 'Can start' }, { id: 'review', title: 'Your review', hint: 'Yours' }], auto }, { project: 'shop', view: 'board' }, { auto: ui, now: NOW });
// The column heads, and the panel right after them: what a switch asks and says. There are no cards here, so no lanes.
const headsOf = (html) => html.slice(html.indexOf('<div class="heads">')).split('<div class="sw-panel')[0];
const panelOf = (html) => html.split('<div class="sw-panel')[1] ?? '';
const switchOf = (html, which) => headsOf(html).match(new RegExp(`<button type="button" class="sw" id="auto-${which}".*?</button>`))[0];

test('the time since a switch is on: the clock today, the day before that', () => {
  assert.equal(sinceText(at(2, 9), NOW), '09:05');
  assert.equal(sinceText(at(1, 23), NOW), '1 Jan 23:05');
  assert.equal(sinceText(new Date(2029, 11, 31, 8, 5).toISOString(), NOW), '31 Dec 2029 08:05');
});

test('each switch shows a sign and one word, and has its whole name, in every position', () => {
  const merge = (all) => ({ ...view(null, at(2, 9)), merge: { on: true, since: at(2, 9), built: true, allBuilt: true, ...(all && { all: true }) } });
  const cases = [
    [view(null, null), 'fix', 'Auto-fix: off', 'Off', false],
    [view(at(2, 9), null), 'fix', 'Auto-fix: on', 'On', true],
    [view(null, null), 'merge', 'Auto-merge: off', 'Off', false],
    [merge(false), 'merge', 'Auto-merge: ordinary tickets', 'Ordinary', true],
    [merge(true), 'merge', 'Auto-merge: almost all tickets', 'Almost all', true],
    // A switch that isn't there yet is off, and can still be pressed.
    [view(null, null, { built: false }), 'fix', 'Auto-fix: off', 'Off', false],
    [view(null, null, { built: false }), 'merge', 'Auto-merge: off', 'Off', false],
  ];
  for (const [auto, which, name, word, filled] of cases) {
    const button = switchOf(boardOf(auto), which);
    assert.ok(button.includes(`data-switch="${which}" aria-expanded="false" aria-label="${name}">`), button);
    assert.ok(button.endsWith(`<span>${word}</span></button>`), button);
    assert.equal(button.includes('class="go"'), filled, name);
    assert.equal(button.includes('fill="none"'), !filled, name);
    assert.doesNotMatch(button, /disabled|aria-pressed/);
  }
  // Two triangles only for the widest.
  const triangles = (auto) => switchOf(boardOf(auto), 'merge').match(/ d="([^"]+)"/)[1].split('z').filter(Boolean).length;
  assert.deepEqual([triangles(merge(false)), triangles(merge(true))], [1, 2]);
});

test('the switches stand under "Your review" in place of its hint, whatever is filtered; without them the hint stays', () => {
  const card = { id: 't1', key: 'S-1', name: 'T', number: 1, column: 'ready', place: 1, waitsOn: [], parts: null, together: [] };
  const d = { id: 'shop', name: 'Shop', cards: [card], epics: [], briefs: [], choices: [], chats: [], columns: [{ id: 'ready', title: 'Ready', hint: 'Can start' }, { id: 'review', title: 'Your review', hint: 'Yours' }], auto: view(null, null) };
  for (const filter of [{}, { column: 'ready' }, { needs: true }]) {
    const html = boardViewHtml(d, { project: 'shop', view: 'board' }, { ...filter, now: NOW });
    assert.match(html, /<div class="col-head head-review">.*?<p class="visually-hidden">Yours<\/p><div class="sws" role="group" aria-label="What the board does by itself">/, JSON.stringify(filter));
    assert.equal(html.split('data-switch=').length, 3);
    // "Your review" keeps room for the two, also when it is empty.
    assert.match(html, /--cols:minmax\(0,[\d.]+fr\) minmax\(13rem,[\d.]+fr\)/);
    assert.doesNotMatch(html, /sw-panel|data-merge|role="alert"/);
    const without = boardViewHtml({ ...d, auto: undefined }, { project: 'shop', view: 'board' }, { ...filter, now: NOW });
    assert.match(without, /<p class="hint">Yours<\/p>/);
    assert.doesNotMatch(without, /class="sw|data-switch|13rem/);
  }
});

test('the panel of auto-fix when it is on says since when and what it does, with "Turn off" and "Close"', () => {
  const panel = panelOf(boardOf(view(at(2, 9), null), { open: 'fix' }));
  assert.match(panel, /^ framed" id="switch-panel" tabindex="-1" role="group" aria-label="Auto-fix" aria-describedby="auto-fix-says"><p class="ask-title">Auto-fix is on<\/p><p id="auto-fix-says">Since 09:05\. The board sends important findings, conflicts and the minor findings the reviewer would fix now back to the coder by itself, at most twice per pull request and at most once for minor findings only\. Merging doesn’t change\.<\/p>/);
  assert.match(panel, /data-auto-off="fix">Turn off<\/button><button type="button" class="quiet" id="switch-close" data-switch-close>Close<\/button>/);
  assert.doesNotMatch(panel, /data-auto-yes/);
  // On without a known time: no "Since".
  const unknown = { ...view(null, null), fix: { on: true, since: null, built: true } };
  assert.match(panelOf(boardOf(unknown, { open: 'fix' })), /<p id="auto-fix-says">The board sends /);
});

test('the panel of auto-merge has the choice of three with its sentence, and "Close"', () => {
  const panel = panelOf(boardOf(view(null, at(2, 9)), { open: 'merge' }));
  assert.match(panel, /aria-label="Auto-merge"><div class="switches"><div class="three">/);
  assert.match(panel, /data-merge="ordinary" aria-pressed="true">Ordinary tickets[^]*Since 09:05\. Sensitive and large tickets wait for you\.[^]*Almost all tickets: coming later[^]*data-switch-close>Close/);
  assert.doesNotMatch(panel, /data-merge-yes/);
});

test('a switch that is not built opens a panel that says it comes later, with nothing to say OK to', () => {
  const none = view(null, null, { built: false });
  assert.match(panelOf(boardOf(none, { open: 'fix' })), /<p>Auto-fix is coming later\.<\/p>[^]*data-switch-close/);
  const merge = panelOf(boardOf(none, { open: 'merge' }));
  for (const position of ['ordinary', 'all']) assert.match(merge, new RegExp(`data-merge="${position}" aria-pressed="false" disabled`));
  for (const ui of [{ open: 'fix' }, { open: 'merge', asking: 'ordinary' }, { open: 'merge', asking: 'all' }]) assert.doesNotMatch(boardOf(none, ui), /data-auto-yes|data-merge-yes/);
  // The widest is not built on a real board, so nothing asks for it either.
  assert.doesNotMatch(boardOf(view(null, null), { open: 'merge', asking: 'all' }), /data-merge-yes/);
});

test('turning on asks its own question per switch', () => {
  const fix = boardOf(view(null, null), { open: 'fix' });
  assert.match(fix, /<strong>Turn on auto-fix for Shop &lt;b&gt;\?<\/strong> The board then sends important findings, conflicts and the minor findings the reviewer would fix now back to the coder by itself, at most twice per pull request and at most once for minor findings only\. This also goes for the pull requests that wait for you now\. The coder may commit and push these fixes to the pull request, and change the text of the pull request where the repair made it untrue or the report asks it\. Instead of sending a minor finding back, the lead may give it its own ticket on GitHub, without asking you first\. Merging doesn’t change\./);
  assert.match(fix, /data-auto-yes="fix">OK<\/button><button type="button" class="quiet" id="auto-fix-no" data-auto-no="fix">Cancel/);
  // The panel has the keyboard, so it says the question too.
  assert.match(fix, /id="switch-panel" tabindex="-1" role="group" aria-label="Auto-fix" aria-describedby="auto-ask-text">/);
  assert.match(boardOf(view(null, null), { open: 'merge', asking: 'ordinary' }), /Let the board merge ordinary tickets in Shop &lt;b&gt;\?[^]*data-merge-yes="ordinary">Turn on</);
  assert.match(boardOf(view(null, null), { open: 'merge', asking: 'ordinary', busy: 'merge' }), /data-merge-yes="ordinary" disabled>/);
});

/* A card in "Your review" for the question: `goes` says on which positions it would merge. */
const waiting = (n, goes) => ({ id: `t${n}`, key: `S-${n}`, name: `T ${n}`, number: n, column: 'review', place: 100 - n, pr: { number: 100 - n, url: `u${n}`, checks: [] }, autoMerge: { on: false, blocks: [], goes }, waitsOn: [], parts: null, together: [] });

test('the question names the tickets that go then, in the order the board merges them', () => {
  const cards = [waiting(1, { ordinary: true, all: true }), waiting(2, { ordinary: false, all: true }), waiting(3, { ordinary: false, all: false })];
  const d = { id: 'shop', name: 'Shop', cards, epics: [], briefs: [], choices: [], chats: [], columns: [{ id: 'review', title: 'Your review', hint: 'Yours' }], auto: { ...view(null, null), merge: { on: false, built: true, allBuilt: true } }, securityRole: false };
  const html = boardViewHtml(d, { project: 'shop', view: 'board' }, { auto: { open: 'merge', asking: 'all' }, now: NOW });
  const words = html.split('<div class="sw-panel')[1].replace(/<[^>]*>/g, '');
  assert.match(words, /2 are ready now, and the board merges them one by one: S-2 and S-1\. With only ordinary tickets that is S-1\./);
  assert.match(html, /This project has no security specialist/);
});

test('the question counts pull requests: tickets built together are one', () => {
  const cards = [waiting(1, { ordinary: true, all: true }), { ...waiting(2, { ordinary: true, all: true }), pr: waiting(1).pr, place: waiting(1).place }];
  const d = { id: 'shop', name: 'Shop', cards, epics: [], briefs: [], choices: [], chats: [], columns: [{ id: 'review', title: 'Your review', hint: 'Yours' }], auto: { ...view(null, null), merge: { on: false, built: true, allBuilt: true } }, securityRole: false };
  const html = boardViewHtml(d, { project: 'shop', view: 'board' }, { auto: { open: 'merge', asking: 'ordinary' }, now: NOW });
  assert.match(html.replace(/<[^>]*>/g, ''), /1 is ready now and goes at the next look: S-1 with S-2\./);
});

test('the question names the pull requests in the order they would merge in', () => {
  const cards = [{ ...waiting(1, { ordinary: true, all: true }), place: 2 }, { ...waiting(2, { ordinary: true, all: true }), place: 1 }];
  const d = { id: 'shop', name: 'Shop', cards, epics: [], briefs: [], choices: [], chats: [], columns: [{ id: 'review', title: 'Your review', hint: 'Yours' }], auto: { ...view(null, null), merge: { on: false, built: true, allBuilt: true } }, securityRole: false };
  const html = boardViewHtml(d, { project: 'shop', view: 'board' }, { auto: { open: 'merge', asking: 'ordinary' }, now: NOW });
  assert.match(html.replace(/<[^>]*>/g, ''), /S-2[^.]*S-1/);
});

test('the notice and a click that failed show without a press, as text', () => {
  const head = panelOf(boardOf(view(null, null, { notice: CHANGED_OUTSIDE }), { error: 'No <luck>.' }));
  assert.ok(head.includes(`<p class="notice" role="alert">${CHANGED_OUTSIDE}</p>`));
  assert.ok(head.includes('<p class="notice" role="alert">No &lt;luck&gt;.</p>'));
});

test('Overview marks only a switch that is on, also for a project where nothing waits', () => {
  const part = (id, auto) => waitingPart({ id, name: id, briefs: [], cards: [], chats: [], choices: [], columns: [], epics: [], problems: [], auto });
  const quiet = overviewHtml({ projects: [part('a', view(at(2, 9), null)), part('b', view(null, null)), part('c', view(null, at(2, 9)))] });
  const words = quiet.replace(/<span class="signs">.*?<\/span>/g, '');
  assert.match(words, />a<\/a> <span class="tag">Auto-fix on<\/span><\/li><li><a [^>]+>b<\/a><\/li><li><a [^>]+>c<\/a> <span class="tag">Auto-merge: ordinary tickets<\/span><\/li>/);
  assert.equal(quiet.match(/Auto-/g).length, 2);
  const widest = view(at(2, 9), at(2, 9));
  widest.merge.all = true;
  const busy = overviewHtml({ projects: [{ ...part('a', widest), specQuestions: 1 }] });
  assert.match(busy.replace(/<span class="signs">.*?<\/span>/g, ''), /<h2><a [^>]+>a<\/a> <span class="tag">Auto-fix on<\/span> <span class="tag">Auto-merge: almost all tickets<\/span> <span class="muted">1 waiting/);
  assert.doesNotMatch(busy, /data-auto|data-merge|<button[^>]*>Auto/);
  assert.match(statusText({ name: 'Shop', cards: [], columns: [], auto: widest, now: NOW }), /\nAuto-merge: almost all tickets, on since 09:05/);
});

test('`status` says both switches in its first lines, on and off', () => {
  const lines = statusText({ name: 'Shop', cards: [], columns: [{ id: 'ready', title: 'Ready' }], auto: view(at(2, 9), null), now: NOW }).split('\n');
  assert.deepEqual(lines.slice(0, 4), ['# Shop', 'Ready 0', 'Auto-fix: on since 09:05', 'Auto-merge: off']);
  assert.ok(statusText({ name: 'Shop', cards: [], columns: [], auto: view(null, null, { notice: CHANGED_OUTSIDE }), now: NOW }).includes(`Auto-merge: off\n${CHANGED_OUTSIDE}`));
});

/* ---------- the three positions of auto-merge (AB-258) ---------- */
const WIDE = { fix: true, merge: true, mergeAll: true };
const onAll = (all, on = true) => ({ fix: { on: false, changedAt: null }, merge: { on, changedAt: AT, all } });

test('a file from before is on ordinary tickets, and the widest counts only when it is exactly true and auto-merge is on', () => inFolder(async (root) => {
  const cases = { old: BOTH_ON, yes: onAll(true), word: onAll('true'), one: onAll(1), off: onAll(true, false) };
  for (const [id, value] of Object.entries(cases)) {
    await own(root, value, id);
    const { merge } = await createSwitches({ root, built: WIDE, atStart: [id] }).look(id);
    assert.deepEqual([merge.on, merge.all === true], { old: [true, false], yes: [true, true], word: [true, false], one: [true, false], off: [false, false] }[id], id);
  }
}));

test('all three positions survive a restart, and auto-fix changes nothing in them', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: WIDE, now: clock() });
  const said = { ordinary: 'Auto-merge is on for ordinary tickets.', all: 'Auto-merge is on for almost all tickets.', off: 'Auto-merge is off.' };
  for (const position of ['ordinary', 'all', 'off', 'all', 'ordinary']) {
    assert.equal(await switches.setPosition('shop', position, NOT_LIVE), said[position]);
    const before = (await saved(root, 'shop')).merge;
    await switches.set('shop', 'fix', true);
    await switches.set('shop', 'fix', false);
    assert.deepEqual((await saved(root, 'shop')).merge, before, position);
    const { merge } = await createSwitches({ root, built: WIDE, atStart: ['shop'] }).look('shop');
    assert.deepEqual([merge.on, merge.all === true], [position !== 'off', position === 'all'], position);
    // An older board reads `on` alone.
    assert.equal(before.on, position !== 'off');
  }
}));

test('since when says when the position changed, and the same position again keeps it', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: WIDE, now: clock() });
  const since = async () => (await switches.look('shop')).merge.since;
  await switches.setPosition('shop', 'ordinary');
  const first = await since();
  await switches.setPosition('shop', 'ordinary');
  assert.equal(await since(), first);
  await switches.setPosition('shop', 'all', NOT_LIVE);
  const wide = await since();
  assert.notEqual(wide, first);
  // The click of before, which only knows "on", takes the widest away.
  await switches.set('shop', 'merge', true);
  const { merge } = await switches.look('shop');
  assert.equal(merge.all, undefined);
  assert.notEqual(merge.since, wide);
}));

test('“Not yet” counts from the reading the board went by, and is refused over a `live` line it can’t read', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: WIDE, now: () => new Date('2030-02-02T10:00:00Z') });
  await assert.rejects(switches.notYet('shop', { is: 'unsure', why: 'line', unread: false }), /“live” line/);
  await switches.notYet('shop', UNSURE, '2030-02-02T09:00:00.000Z');
  assert.equal((await switches.look('shop')).notLive, '2030-02-02T09:00:00.000Z');
  // A reading said to be from later than now counts as now.
  await switches.notYet('shop', UNSURE, '2030-02-03T09:00:00.000Z');
  assert.equal((await switches.look('shop')).notLive, '2030-02-02T10:00:00.000Z');
}));

test('going back over a `live` line that can’t be read is kept with that reason over a restart', () => inFolder(async (root) => {
  const switches = board(root);
  await switches.notYet('shop', UNSURE);
  await switches.setPosition('shop', 'all', { live: STILL });
  await switches.followLive('shop', { is: 'unsure', why: 'line', unread: false });
  assert.equal((await board(root).look('shop')).back.why, 'line');
}));

test('an environment the board can’t read: “Not yet” is refused with the line, and the widest position goes back (AB-259)', () => inFolder(async (root) => {
  const switches = board(root);
  const item = { is: 'unsure', why: 'item', unread: false, line: '1. `production`' };
  await assert.rejects(switches.notYet('shop', item), /the line “1\. `production`” under “Environments”/);
  await switches.notYet('shop', UNSURE);
  await switches.setPosition('shop', 'all', { live: STILL });
  await switches.followLive('shop', item);
  const view = await board(root).look('shop');
  assert.deepEqual([view.merge.all, view.merge.on, view.back.why], [undefined, true, 'item']);
}));

test('where the widest position is not built it is refused, and so is another value than the three', () => inFolder(async (root) => {
  const built = { fix: true, merge: true, mergeAll: false };
  const switches = createSwitches({ root, built });
  await assert.rejects(switches.setPosition('shop', 'all'), /almost all tickets is coming later/);
  for (const value of ['wide', 'All', true, undefined, null, ['all']]) await assert.rejects(switches.setPosition('shop', value), /Say "off", "ordinary" or "all"/, String(value));
  const view = await switches.look('shop');
  assert.deepEqual(view.merge, { on: false, since: null, built: true });
  await switches.setPosition('shop', 'ordinary');
  assert.equal((await switches.look('shop')).merge.on, true);
  // A file with the widest position that this board would never have saved came from outside.
  await put(root, onAll(true), 'other');
  const other = await createSwitches({ root, built, atStart: ['other'] }).look('other');
  assert.deepEqual([other.merge.on, other.notice], [false, CHANGED_OUTSIDE]);
  // Next to "off" it counts for nothing, so it turns nothing off either.
  await own(root, { fix: { on: true, changedAt: AT }, merge: { on: false, changedAt: AT, all: true } }, 'stale');
  const stale = await createSwitches({ root, built, atStart: ['stale'] }).look('stale');
  assert.deepEqual([stale.fix.on, stale.notice], [true, null]);
}));

test('a click on a narrower position that comes first stops the merge', () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: WIDE });
  const merge = (position) => switches.whileOn('shop', 'merge', async () => 'merged', position);
  await switches.setPosition('shop', 'all', NOT_LIVE);
  assert.deepEqual(await merge('all'), { value: 'merged' });
  await switches.setPosition('shop', 'ordinary');
  assert.deepEqual(await merge('all'), { held: true });
  // What is not known is taken as the widest, which holds most.
  assert.deepEqual(await merge('wide'), { held: true });
  assert.deepEqual(await merge('ordinary'), { value: 'merged' });
  // No position at all holds too.
  assert.deepEqual(await merge(), { held: true });
  assert.deepEqual(await switches.whileOn('shop', 'fix', async () => 1), { held: true });
  await switches.setPosition('shop', 'off');
  assert.deepEqual(await merge('ordinary'), { held: true });
}));

test('a narrower position counts at once when it cannot be saved, a wider one only once it is', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => inFolder(async (root) => {
  const switches = createSwitches({ root, built: WIDE });
  await switches.setPosition('shop', 'all', NOT_LIVE);
  await chmod(dirOf(root), 0o500);
  try {
    await assert.rejects(switches.setPosition('shop', 'ordinary'), /on for ordinary tickets now, but that could not be saved/);
    assert.equal((await switches.look('shop')).merge.all, undefined);
    await assert.rejects(switches.setPosition('shop', 'all', NOT_LIVE), /stays as it was: it could not be saved/);
    assert.equal((await switches.look('shop')).merge.all, undefined);
  } finally {
    await chmod(dirOf(root), 0o700);
  }
}));

test('the memory keeps for good that a reason once named the rules for merging', () => {
  const said = (body) => [[7, ticketSays({ body })]];
  const first = remember({}, said('**Sensitive:** yes, it changes the **rules for merging**.'));
  assert.equal(first[7].rules, true);
  const later = remember(first, said('**Sensitive:** no'));
  assert.equal(later[7].rules, true);
  assert.equal(remember(later, said('**Sensitive:** yes, sign-in'))[7].rules, true);
  // A large ticket is not remembered as sensitive on top of that.
  assert.deepEqual(remember({}, said('**Large:** yes, the rules for merging and 20 files'))[7], { large: 'the rules for merging and 20 files', rules: true });
  assert.equal(remember({}, [[7, { ...ticketSays({ body: '' }), rules: true }]])[7].rules, true);
  assert.equal(remember({}, said('**Sensitive:** yes, sign-in'))[7].rules, undefined);
  // Words that came later count as much as words that are gone.
  assert.equal(remember(remember({}, said('**Sensitive:** yes, sign-in')), said('**Sensitive:** yes, the rules for merging'))[7].rules, true);
  // Written down before AB-258: the reason has the words and there is no flag yet.
  for (const field of ['sensitive', 'large']) {
    const older = { 7: { [field]: 'the rules for merging' } };
    for (const body of ['**Sensitive:** yes, sign-in\n**Large:** yes, 20 files', '**Sensitive:** no', '']) assert.equal(remember(older, said(body))[7].rules, true, `${field}: ${body}`);
    assert.equal(remember(older, [])[7].rules, true);
  }
});

test('a try to merge with tickets that are no list of tickets is a file the board cannot read', () => inFolder(async (root) => {
  await mkdir(dirOf(root), { recursive: true });
  const sha = (n) => String(n).repeat(40);
  const kinds = { 1: undefined, 2: [{ number: 1 }], 3: {}, 4: 'x', 5: [null] };
  for (const [pr, tickets] of Object.entries(kinds)) await writeFile(join(dirOf(root), `${pr}-${sha(pr)}.json`), JSON.stringify({ pr: Number(pr), headSha: sha(pr), at: AT, result: 'merged', tickets }));
  const { merges, broken } = await readMerges(root, 'shop');
  assert.deepEqual([Object.keys(merges), [...broken].sort()], [['1', '2'], [3, 4, 5]]);
}));

test('a memory with the rules for merging can be read again', () => inFolder(async (root) => {
  await mkdir(dirOf(root), { recursive: true });
  const saved = { 7: { rules: true }, 8: { sensitive: '', rules: true } };
  await writeFile(join(dirOf(root), 'sensitive.json'), JSON.stringify(saved));
  assert.deepEqual(await readSensitive(root, 'shop'), { saved, unread: null });
}));

test('"Sensitive: no" that names the rules for merging is remembered for those words only, not as sensitive', () => {
  const body = '**Sensitive:** no, it does not touch the rules for merging';
  assert.deepEqual(remember({}, [[7, { ...ticketSays({ body }), rules: true }]]), { 7: { rules: true } });
});

/* ---------- a project that is or may be live (AB-259) ---------- */

const UNSURE = { is: 'unsure', why: null, unread: false };
const DOCUMENT = { is: 'live', why: 'document', unread: false };
const BUILD = { is: 'unsure', why: 'build', unread: false };
const STILL = { is: 'not-live', why: null, unread: false };
const posOf = async (switches) => {
  const { merge } = await switches.look('shop');
  return !merge.on ? 'off' : merge.all ? 'all' : 'ordinary';
};
const board = (root, now = clock()) => createSwitches({ root, built: WIDE, atStart: ['shop'], now });

test('the widest position is refused while the board isn’t sure, and for a live project without the tick', () => inFolder(async (root) => {
  const switches = board(root);
  const ask = (told) => switches.setPosition('shop', 'all', told);
  for (const told of [undefined, {}, { live: UNSURE }, { live: BUILD }, { accepted: 'true', live: UNSURE }]) await assert.rejects(ask(told), /can’t tell whether this project is in production/, JSON.stringify(told));
  await assert.rejects(ask({ live: { ...STILL, unread: true } }), /can’t read whether/);
  await assert.rejects(ask({ live: DOCUMENT }), /tick that you read it/);
  await assert.rejects(ask({ live: DOCUMENT, accepted: 1 }), /tick that you read it/);
  assert.equal(await posOf(switches), 'off');
  await ask({ live: DOCUMENT, accepted: true });
  assert.equal(await posOf(switches), 'all');
}));

test('after “Not yet” the widest position works, and what was said is kept over a restart', () => inFolder(async (root) => {
  const switches = board(root);
  await assert.rejects(switches.notYet('shop', DOCUMENT), /says this project is in production/);
  await assert.rejects(switches.notYet('shop'), /can’t tell/);
  await switches.notYet('shop', UNSURE);
  const { notLive } = await switches.look('shop');
  assert.ok(Date.parse(notLive));
  // With both switches off, and over a restart.
  assert.equal((await board(root).look('shop')).notLive, notLive);
  assert.equal((await readSwitches(root, 'shop', WIDE)).notLive, notLive);
  await switches.setPosition('shop', 'all', { live: STILL });
  assert.equal((await board(root).look('shop')).merge.all, true);
  await assert.rejects(createSwitches({ root, built: { ...WIDE, mergeAll: false } }).notYet('shop', UNSURE), /coming later/);
}));

test('after accepting for live the next look changes nothing, and leaving the widest position ends it', () => inFolder(async (root) => {
  const switches = board(root);
  await switches.notYet('shop', UNSURE);
  // The tick is for a live project only.
  for (const live of [STILL, UNSURE, BUILD, undefined]) await assert.rejects(switches.setPosition('shop', 'all', { live, accepted: true }), /nothing to accept/);
  await assert.rejects(switches.setPosition('shop', 'all', { live: STILL, accepted: true, saidLive: 'true' }), /nothing to accept/);
  await switches.setPosition('shop', 'all', { live: STILL, accepted: true, saidLive: true });
  // Accepting it for live takes back “not live”.
  assert.equal((await switches.look('shop')).notLive, undefined);
  for (const live of [DOCUMENT, BUILD, UNSURE]) await switches.followLive('shop', live);
  assert.deepEqual([await posOf(switches), (await switches.look('shop')).back], ['all', undefined]);
  assert.equal((await board(root).look('shop')).merge.forLive, true);
  await switches.set('shop', 'fix', true);
  assert.equal((await switches.look('shop')).merge.forLive, true);
  await switches.setPosition('shop', 'ordinary');
  await assert.rejects(switches.setPosition('shop', 'all', { live: DOCUMENT }), /tick that you read it/);
}));

test('the widest position goes back by the document or a build, once, before anything merges, until OK', () => inFolder(async (root) => {
  for (const [live, why] of [[DOCUMENT, 'document'], [BUILD, 'build'], [UNSURE, 'unsure']]) {
    const switches = board(root);
    await switches.setPosition('shop', 'all', { live: STILL });
    await switches.followLive('shop', STILL);
    assert.equal(await posOf(switches), 'all');
    await switches.followLive('shop', live);
    assert.equal(await posOf(switches), 'ordinary', why);
    assert.deepEqual(await switches.whileOn('shop', 'merge', async () => 'merged', 'all'), { held: true });
    const { back } = await switches.look('shop');
    assert.equal(back.why, why);
    await switches.followLive('shop', live);
    assert.deepEqual((await switches.look('shop')).back, back, 'not again at each look');
    const restarted = board(root);
    assert.deepEqual([(await restarted.look('shop')).back, await posOf(restarted)], [back, 'ordinary']);
    await restarted.seenBack('shop');
    assert.equal((await restarted.look('shop')).back, undefined);
    assert.equal((await board(root).look('shop')).back, undefined);
    assert.equal((await saved(root)).back, undefined);
  }
}));

test('a click on auto-merge takes the notice about going back away, one on auto-fix does not', () => inFolder(async (root) => {
  const switches = board(root);
  await switches.setPosition('shop', 'all', { live: STILL });
  await switches.followLive('shop', BUILD);
  await switches.set('shop', 'fix', true);
  assert.ok((await switches.look('shop')).back);
  await switches.setPosition('shop', 'off');
  assert.equal((await switches.look('shop')).back, undefined);
}));

test('what can’t be read turns nothing back, and ordinary tickets stay as they were', () => inFolder(async (root) => {
  const switches = board(root);
  await switches.setPosition('shop', 'all', { live: STILL });
  for (const live of [{ ...STILL, unread: true }, { ...UNSURE, unread: true }, null, undefined]) await switches.followLive('shop', live);
  assert.deepEqual([await posOf(switches), (await switches.look('shop')).back], ['all', undefined]);
  await switches.setPosition('shop', 'ordinary');
  for (const live of [DOCUMENT, BUILD, UNSURE]) await switches.followLive('shop', live);
  assert.deepEqual([await posOf(switches), (await switches.look('shop')).back], ['ordinary', undefined]);
}));

test('a document that says live ends what the user said, also when the line goes away later', () => inFolder(async (root) => {
  const switches = board(root);
  await switches.notYet('shop', UNSURE);
  await switches.followLive('shop', BUILD);
  assert.ok((await switches.look('shop')).notLive, 'a build alone keeps it');
  await switches.followLive('shop', DOCUMENT);
  assert.equal((await switches.look('shop')).notLive, undefined);
  assert.equal((await board(root).look('shop')).notLive, undefined);
}));

test('“not live” or the widest position written by something else turns both switches off', () => inFolder(async (root) => {
  const switches = board(root);
  await switches.set('shop', 'fix', true);
  await switches.setPosition('shop', 'ordinary');
  const text = await readFile(fileOf(root), 'utf8');
  const changes = {
    'not live': (v) => ({ ...v, notLive: AT }),
    'the widest position': (v) => ({ ...v, merge: { ...v.merge, all: true } }),
    'not live with both off': () => ({ fix: { on: false, changedAt: AT }, merge: { on: false, changedAt: AT }, notLive: AT }),
    'a notice': () => ({ fix: { on: false, changedAt: AT }, merge: { on: false, changedAt: AT }, back: { at: AT, why: 'build' } }),
  };
  for (const [what, change] of Object.entries(changes)) {
    for (const how of ['at a start', 'while it runs']) {
      await switches.set('shop', 'fix', true);
      const running = board(root);
      if (how === 'while it runs') await running.look('shop');
      await put(root, change(JSON.parse(text)));
      const view = await (how === 'at a start' ? board(root) : running).look('shop');
      assert.deepEqual([onOff(view), view.notLive, view.back], [[false, false], undefined, undefined], `${what} ${how}`);
      assert.equal((await saved(root)).notLive, undefined);
    }
  }
  // A project that joins after the start gets no word about live from a file that is there already.
  await own(root, changes['not live with both off']());
  assert.equal((await createSwitches({ root, built: WIDE }).look('shop')).notLive, undefined);
  // Nor does a board on which the widest position is not built.
  await own(root, changes['not live with both off']());
  await createSwitches({ root, built: { ...WIDE, mergeAll: false }, atStart: ['shop'] }).look('shop');
  assert.equal((await saved(root)).notLive, undefined);
}));

test('a project that leaves the board loses what was said about live', () => inFolder(async (root) => {
  const switches = board(root);
  await switches.notYet('shop', UNSURE);
  await switches.leave('shop');
  assert.equal((await board(root).look('shop')).notLive, undefined);
  assert.equal((await saved(root)).notLive, undefined);
}));

test('going back counts at once when it can’t be saved, and “Not yet” only once it is', { skip: (process.platform === 'win32' || process.getuid?.() === 0) && 'a read-only folder does not stop writing here' }, () => inFolder(async (root) => {
  const switches = board(root);
  await switches.setPosition('shop', 'all', { live: STILL });
  await chmod(dirOf(root), 0o500);
  try {
    await switches.followLive('shop', DOCUMENT);
    assert.equal(await posOf(switches), 'ordinary');
    await assert.rejects(switches.notYet('shop', UNSURE), /could not be saved/);
    assert.equal((await switches.look('shop')).notLive, undefined);
  } finally {
    await chmod(dirOf(root), 0o700);
  }
  await switches.look('shop');
  assert.equal((await saved(root)).merge.all, undefined);
  assert.equal((await saved(root)).back.why, 'document');
}));

test('status says that auto-merge went back, until it was seen (AB-259)', () => {
  const auto = { fix: { on: false, built: true }, merge: { on: true, since: AT, built: true } };
  const say = (back) => statusText({ name: 'Shop', cards: [], columns: [], auto: { ...auto, ...(back && { back }) } });
  assert.match(say({ at: AT, why: 'document' }), /Auto-merge is back on “Ordinary tickets” since [^\n]+: Shop is in production\./);
  assert.doesNotMatch(say(), /is back on/);
  // A line under “Environments” that isn't read stands there too, as long as it is there.
  assert.match(statusText({ name: 'Shop', cards: [], columns: [], auto, live: { line: '1. more' } }), /the line “1\. more” under “Environments”/);
});
