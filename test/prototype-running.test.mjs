// Whether something runs on the port of a prototype (AB-121), and that the board asks that and nothing else. All invented.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { portsOf, storiesDir } from '../src/prototype.mjs';
import { createLooker } from '../src/prototype-running.mjs';
import { demoProject } from './demo.mjs';
import { PROTOTYPE_PORT } from './demo-prototype.mjs';
import { fakeGh } from './fake-gh.mjs';
import { freePort, startServer } from './free-port.mjs';
import './no-github.mjs';
import { removeTempDir } from './temp-dir.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));

/** A server on one address that takes every connection, never answers, and counts what comes in. */
async function listen(t, host, port = 0) {
  const seen = { connections: 0, bytes: 0, closed: 0 };
  const open = new Set();
  const server = createServer((socket) => {
    seen.connections++;
    open.add(socket);
    socket.on('data', (d) => (seen.bytes += d.length));
    socket.on('error', () => {});
    socket.on('close', () => seen.closed++);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, host, resolve));
  t.after(() => {
    for (const socket of open) socket.destroy();
    server.close();
  });
  return { port: server.address().port, seen };
}

const page = (port, more = {}) => ({ id: 'shop', prototypeView: { there: true, start: { port }, ...more } });
const looker = (more = {}) => createLooker({ ownPorts: () => [], ...more });
const running = async (withRunning, data) => (await withRunning(data)).prototypeView.running;
const until = async (is) => {
  for (const end = Date.now() + 5000; !is() && Date.now() < end;) await new Promise((r) => setTimeout(r, 10));
  assert.ok(is());
};

for (const host of ['127.0.0.1', '::1']) {
  test(`something on ${host} alone is seen; it gets no byte, and the connection is closed at once`, async (t) => {
    const { port, seen } = await listen(t, host);
    assert.equal(await running(looker(), page(port)), port);
    await until(() => seen.closed === 1);
    assert.deepEqual(seen, { connections: 1, bytes: 0, closed: 1 });
  });
}

test('a port on which nothing runs gives no link, and the page as it was', async () => {
  const data = page(await freePort());
  assert.equal(await looker()(data), data);
});

/** A connection that stays hanging: it never connects and never fails. */
const hangs = (made) => () => {
  const socket = Object.assign(new EventEmitter(), { destroyed: false, destroy: () => (socket.destroyed = true) });
  made.push(socket);
  return socket;
};

test('a connection that stays hanging gives no link within the time limit, and is given up', { timeout: 5000 }, async () => {
  const made = [];
  const data = page(4400);
  const before = Date.now();
  assert.equal(await looker({ open: hangs(made) })(data), data);
  const took = Date.now() - before;
  assert.ok(took >= 250 && took < 1500, `${took} ms`);
  assert.deepEqual(made.map((s) => s.destroyed), [true, true]);
});

test('a connection that got the port itself connected to itself: nothing runs', async () => {
  const open = ({ port }) => {
    const socket = Object.assign(new EventEmitter(), { localPort: port, destroy: () => {} });
    queueMicrotask(() => socket.emit('connect'));
    return socket;
  };
  assert.equal(await running(looker({ open }), page(50000)), undefined);
});

test('no prototype, no folder, no port, a port that is not right and the board’s own port make no connection', async () => {
  const asked = [];
  const withRunning = createLooker({ ownPorts: () => [5000, 4317], open: (to) => { asked.push(to); return hangs([])(); }, ms: 1 });
  for (const data of [
    { id: 'shop', prototypeView: null }, page(null), page(undefined), { id: 'shop', prototypeView: { there: true } }, page(4400, { there: false }),
    page(80), page(1023), page(65536), page(4400.5), page('4400'), page(5000), page(4317),
  ]) assert.equal(await withRunning(data), data, JSON.stringify(data));
  assert.deepEqual(asked, []);
  await withRunning(page(4400));
  assert.deepEqual(asked, [{ host: '127.0.0.1', port: 4400 }, { host: '::1', port: 4400 }]);
});

test('a project is looked at once in 5 seconds; in between the answer of the same port holds, another port is asked', async () => {
  let at = 0;
  let up = true;
  const asked = [];
  const open = ({ port }) => {
    asked.push(port);
    const socket = Object.assign(new EventEmitter(), { destroy: () => {} });
    const what = up ? 'connect' : 'error';
    queueMicrotask(() => socket.emit(what, new Error('invented')));
    return socket;
  };
  const withRunning = looker({ open, now: () => at });
  // Two reads at the same moment share one look.
  assert.deepEqual(await Promise.all([running(withRunning, page(4400)), running(withRunning, page(4400))]), [4400, 4400]);
  up = false;
  at = 4999;
  assert.equal(await running(withRunning, page(4400)), 4400);
  assert.equal(asked.length, 2);
  // Another project has its own five seconds.
  assert.equal(await running(withRunning, { ...page(4400), id: 'other' }), undefined);
  assert.equal(asked.length, 4);
  assert.equal(await running(withRunning, page(4401)), undefined);
  assert.equal(asked.length, 6);
  up = true;
  at = 4999 + 5000;
  assert.equal(await running(withRunning, page(4401)), 4401);
  assert.equal(asked.length, 8);
});

test('the five seconds are not those of the computer’s clock, which can be set back or forward', async (t) => {
  let asked = 0;
  const open = () => {
    asked++;
    const socket = Object.assign(new EventEmitter(), { destroy: () => {} });
    queueMicrotask(() => socket.emit('connect'));
    return socket;
  };
  let clock = 0;
  t.mock.method(Date, 'now', () => (clock += 3_600_000));
  const withRunning = looker({ open });
  await withRunning(page(4400));
  await withRunning(page(4400));
  assert.equal(asked, 2);
});

test('the invented prototype starts also from a checkout behind a linked folder', { timeout: 20_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'prototype-linked-'));
  t.after(() => removeTempDir(dir));
  await symlink(here, join(dir, 'board'), 'junction');
  const child = spawn(process.execPath, [join(dir, 'board', 'test', 'demo-prototype.mjs')]);
  t.after(() => child.kill());
  let said = '';
  // Its port is a fixed one: when something has it already, the error about that shows just as well that it tried.
  await new Promise((resolve) => {
    for (const out of [child.stdout, child.stderr]) out.on('data', (d) => /localhost:4411|EADDRINUSE/.test((said += d)) && resolve());
    child.once('close', resolve);
  });
  assert.match(said, /localhost:4411|EADDRINUSE/);
});

test('the invented prototype of the demo runs on the port its stories name, which is not the board’s', () => {
  assert.equal(demoProject().prototype('demo').read.stories.start.port, PROTOTYPE_PORT);
  assert.ok(!portsOf().includes(PROTOTYPE_PORT));
});

/** A board with one project with a prototype, on a stand-in for gh. `stories(port)` writes a next version that names `port`. */
async function board(t) {
  const root = await mkdtemp(join(tmpdir(), 'prototype-running-'));
  t.after(() => removeTempDir(root));
  for (const part of ['server.mjs', 'src', 'public', 'team', 'package.json', 'test']) await cp(join(here, part), join(root, part), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  await mkdir(join(root, 'prototype'));
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 4999, refreshSeconds: 60, projects: [{ id: 'shop', name: 'Shop', repo: 'example/shop', prototype: 'prototype', dir: root }] }));
  await mkdir(storiesDir(root, 'shop'), { recursive: true });
  const template = JSON.parse(await readFile(join(here, 'team', 'templates', 'prototype-stories.json'), 'utf8'));
  let n = 0;
  const stories = (port) => writeFile(join(storiesDir(root, 'shop'), `${++n}.json`), JSON.stringify({ ...template, start: { ...template.start, port } }));
  const fake = await fakeGh({ isPrivate: true, issues: [], prs: [] });
  t.after(() => removeTempDir(fake.bin));
  await stories(null);
  const { server, port } = await startServer({ cwd: root, env: { PATH: fake.bin, HOME: root, CLAUDE_CONFIG_DIR: root, AGENT_BOARD_SESSIONS: join(root, 'no-sessions') } });
  t.after(() => server.kill());
  const get = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
  return { port, stories, overview: () => get('/api/overview'), read: async () => (await get('/api/projects/shop')).prototypeView };
}

test('the server looks only for the page of the project, once per address, and never at its own port', async (t) => {
  const { port: own, stories, overview, read } = await board(t);
  const port = await freePort();
  const four = await listen(t, '127.0.0.1', port);
  const six = await listen(t, '::1', port);
  const counts = () => [four.seen.connections, six.seen.connections];

  assert.equal((await read()).running, undefined, 'no port');
  await stories(port);
  await overview();
  assert.deepEqual(counts(), [0, 0], 'Overview looks at nothing');
  assert.equal((await read()).running, port);
  assert.equal((await read()).running, port);
  await until(() => four.seen.closed + six.seen.closed === 2);
  assert.deepEqual([counts(), four.seen.bytes + six.seen.bytes], [[1, 1], 0]);

  // The settings say another port: the one the board really listens on is its own too.
  await stories(own);
  const view = await read();
  assert.equal(view.start.port, own);
  assert.equal(view.running, undefined);
});
