// What `npm run e2e` relies on, checked without Playwright installed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { register } from 'node:module';
import { connect, createServer } from 'node:net';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import config from '../playwright.config.mjs';
import { checkChrome, e2ePort, listening, LISTENING, LOCAL_ONLY, NO_CHROME, startSharedDemo } from '../e2e/setup.mjs';
import { demoProject } from './demo.mjs';

/** The config as a process with this environment reads it: the one that starts the demo, or a worker. */
let read = 0;
const NAMES = ['AGENT_BOARD_E2E_PORT', 'AGENT_BOARD_E2E_FOUND', 'CI'];
const OUTSIDE = NAMES.map((name) => [name, process.env[name]]);
async function configWith(t, env) {
  t.after(() => OUTSIDE.forEach(([name, value]) => (value === undefined ? delete process.env[name] : (process.env[name] = value))));
  NAMES.forEach((name) => delete process.env[name]);
  Object.assign(process.env, env);
  return (await import(`../playwright.config.mjs?${read++}`)).default;
}

/** A demo that only says which ports it was asked to start on; `taken` of them belong to another program. */
function demos(taken = 0) {
  const asked = [];
  return { asked, start: async (port) => (asked.push(port), asked.length > taken ? { port } : null) };
}

/** `ask` of the computer, with these ports in turn. */
const ports = (...list) => async () => list.shift();

test('a chosen port is used, never one of a board', async () => {
  assert.equal(e2ePort({}), null);
  assert.equal(e2ePort({ AGENT_BOARD_E2E_PORT: '5001' }), 5001);
  for (const port of ['4317', '4318']) assert.throws(() => e2ePort({ AGENT_BOARD_E2E_PORT: port }), /belongs to the board/);
  for (const port of ['0', '80', '70000', 'abc']) assert.throws(() => e2ePort({ AGENT_BOARD_E2E_PORT: port }), /must be a port/);
  const demo = demos();
  assert.equal((await startSharedDemo({ AGENT_BOARD_E2E_PORT: '5001' }, demo)).port, 5001);
  assert.deepEqual(demo.asked, [5001]);
});

test('without the variable a free port is found, not one of a board', async () => {
  const demo = demos();
  assert.equal((await startSharedDemo({}, { ...demo, ask: ports(4317, 4318, 5002) })).port, 5002);
  assert.deepEqual(demo.asked, [5002]);
});

test('a port that is taken just before the demo starts gives another try, three times at most', async () => {
  const demo = demos(3);
  assert.equal((await startSharedDemo({}, { ...demo, ask: ports(5001, 5002, 5003, 5004) })).port, 5004);
  const never = demos(9);
  await assert.rejects(startSharedDemo({}, { ...never, ask: ports(5001, 5002, 5003, 5004, 5005) }), /found no free port/);
  assert.deepEqual(never.asked, [5001, 5002, 5003, 5004]);
});

test('a chosen port that is in use gives one sentence, and no demo of someone else is used', async (t) => {
  const other = createServer();
  await new Promise((done) => other.listen(0, '127.0.0.1', done));
  t.after(() => other.close());
  const { port } = other.address();
  await assert.rejects(startSharedDemo({ ...process.env, AGENT_BOARD_E2E_PORT: String(port) }), (e) => e.message === `Port ${port} is in use. Choose another in AGENT_BOARD_E2E_PORT, or leave it out.`);
});

test('the demo starts on a free port of 127.0.0.1 and answers there', async (t) => {
  const { port, server } = await startSharedDemo({ ...process.env, AGENT_BOARD_E2E_PORT: '', AGENT_BOARD_DEMO_STILL: '1' });
  t.after(() => server.kill('SIGKILL'));
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
});

/** `node e2e/setup.mjs`, as Playwright starts it; it ends with the test. */
function script(t, env) {
  const run = spawn(process.execPath, [fileURLToPath(new URL('../e2e/setup.mjs', import.meta.url))], { env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1', AGENT_BOARD_E2E_PORT: '', ...env } });
  t.after(() => run.kill('SIGKILL'));
  const said = { out: '', err: '' };
  run.stdout.on('data', (d) => (said.out += d));
  run.stderr.on('data', (d) => (said.err += d));
  return { run, said, ended: new Promise((done) => run.once('close', done)) };
}

/** Is somebody listening there? */
const answers = (port) => new Promise((done) => {
  const socket = connect(port, '127.0.0.1').once('connect', () => done(true)).once('error', () => done(false));
  socket.once('connect', () => socket.destroy());
});

test('for a port that is in use the start says one sentence, without a stack', { timeout: 60_000 }, async (t) => {
  const other = createServer();
  await new Promise((done) => other.listen(0, '127.0.0.1', done));
  t.after(() => other.close());
  const { port } = other.address();
  const { said, ended } = script(t, { AGENT_BOARD_E2E_PORT: String(port) });
  assert.equal(await ended, 1);
  assert.equal(said.err, `Port ${port} is in use. Choose another in AGENT_BOARD_E2E_PORT, or leave it out.\n`);
  assert.equal(said.out, '');
});

test('the demo ends with the program that started it, also when that one is killed', { timeout: 60_000 }, async (t) => {
  const { run, said, ended } = script(t, {});
  while (!LISTENING.test(said.out) && run.exitCode === null) await sleep(50);
  const port = Number(LISTENING.exec(said.out).groups.agent_board_e2e_found);
  assert.equal(await answers(port), true);
  run.kill('SIGKILL');
  for (let i = 0; i < 200 && (await answers(port)); i++) await sleep(50);
  assert.equal(await answers(port), false);
});

// Stands for Playwright: it starts the script with a pipe as input, in a group of its own, and passes on what it says.
const STARTER = `
  const { spawn } = require('node:child_process');
  const run = spawn(process.execPath, [process.argv[1]], { stdio: 'pipe', detached: process.platform !== 'win32' });
  console.log('pid ' + run.pid);
  run.stdout.pipe(process.stdout);
  run.stderr.pipe(process.stderr);
`;

/** Does the process still run? Signal 0 only asks. */
const runs = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e.code !== 'ESRCH') throw e;
    return false;
  }
};

test('the start and its demo end when the program that started them is killed hard', { timeout: 60_000 }, async (t) => {
  const starter = spawn(process.execPath, ['-e', STARTER, fileURLToPath(new URL('../e2e/setup.mjs', import.meta.url))], { env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1', AGENT_BOARD_E2E_PORT: '' } });
  let out = '';
  let err = '';
  starter.stdout.on('data', (d) => (out += d));
  starter.stderr.on('data', (d) => (err += d));
  const started = () => Number(/^pid (\d+)$/m.exec(out)?.[1]);
  t.after(() => {
    starter.kill('SIGKILL');
    // The script this test started, when it did not end by itself; its demo ends with it.
    if (started() && runs(started())) process.kill(started(), 'SIGKILL');
  });
  while (!LISTENING.test(out) && starter.exitCode === null) await sleep(50);
  assert.match(out, LISTENING, err);
  const pid = started();
  const port = Number(LISTENING.exec(out).groups.agent_board_e2e_found);
  assert.deepEqual([runs(pid), await answers(port)], [true, true]);
  starter.kill('SIGKILL');
  for (let i = 0; i < 100 && (runs(pid) || (await answers(port))); i++) await sleep(50);
  assert.deepEqual([runs(pid), await answers(port)], [false, false]);
});

test('every worker gets the port the demo said it has', async (t) => {
  const said = LISTENING.exec(listening(5007)).groups;
  assert.deepEqual({ ...said }, { agent_board_e2e_found: '5007' });
  // Playwright gives the name in capitals.
  const env = Object.fromEntries(Object.entries(said).map(([name, value]) => [name.toUpperCase(), value]));
  for (const worker of [await configWith(t, env), await configWith(t, env)]) assert.equal(worker.use.baseURL, 'http://127.0.0.1:5007');
  assert.equal((await configWith(t, { AGENT_BOARD_E2E_PORT: '5001' })).use.baseURL, 'http://127.0.0.1:5001');
});

test('a test is never tried again, and only on GitHub one left alone is refused and a failed one keeps its trace and a screenshot', async (t) => {
  const here = await configWith(t, {});
  const there = await configWith(t, { CI: 'true' });
  assert.deepEqual([there.use.trace, there.use.screenshot], [{ mode: 'retain-on-failure', snapshots: false }, 'only-on-failure']);
  assert.deepEqual([here.use.trace, here.use.screenshot], [undefined, undefined]);
  assert.deepEqual([there.forbidOnly, here.forbidOnly], [true, false]);
  for (const each of [here, there]) assert.deepEqual([each.retries, each.use.retries, ...each.projects.map((p) => p.retries)], [undefined, undefined, undefined, undefined]);
});

test('the tests start a still demo of their own, on 127.0.0.1, in the installed Chrome', () => {
  const { webServer, use, projects } = config;
  // No `url` and no reuse: Playwright takes only what its own program says.
  assert.deepEqual(webServer, { command: 'node e2e/setup.mjs', wait: { stdout: LISTENING }, env: { AGENT_BOARD_DEMO_STILL: '1' } });
  assert.match(use.baseURL, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(use.channel, 'chrome');
  // The whole list, written out: the other tests compare with LOCAL_ONLY itself.
  assert.deepEqual(use.launchOptions.args, ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--no-proxy-server']);
  assert.deepEqual(projects.map((p) => [p.name, p.use.viewport.width, p.use.viewport.height]), [['wide', 1280, 800], ['narrow', 390, 844]]);
});

test('without Chrome one sentence says so', async () => {
  const launch = async () => { throw new Error("browserType.launch: Chromium distribution 'chrome' is not found at /x\nRun \"npx playwright install chrome\""); };
  await assert.rejects(checkChrome(launch), (e) => e.message === NO_CHROME && e.stack === NO_CHROME && !e.message.includes('\n'));
});

test('another failure to start Chrome is passed on, and a browser that starts is closed', async () => {
  await assert.rejects(checkChrome(async () => { throw new Error('crashed'); }), /crashed/);
  let closed = false;
  await checkChrome(async (options) => (assert.deepEqual(options, { channel: 'chrome', args: LOCAL_ONLY }), { close: async () => (closed = true) }));
  assert.ok(closed);
});

test('a still demo moves no card after 20 seconds; the ordinary demo does', (t) => {
  const start = Date.now();
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const before = process.env.AGENT_BOARD_DEMO_STILL;
  t.after(() => (before === undefined ? delete process.env.AGENT_BOARD_DEMO_STILL : (process.env.AGENT_BOARD_DEMO_STILL = before)));
  const demo = demoProject();
  const moved = () => demo.github().prs.some((p) => p.number === 30);
  now = start + 25_000;
  delete process.env.AGENT_BOARD_DEMO_STILL;
  assert.equal(moved(), true);
  process.env.AGENT_BOARD_DEMO_STILL = '1';
  assert.equal(moved(), false);
});

test('npm run e2e runs Playwright, and npm installs exact versions, runs no install scripts and looks for no update', async () => {
  const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  const { scripts } = JSON.parse(await read('package.json'));
  assert.equal(scripts.e2e, 'playwright test');
  assert.deepEqual((await read('.npmrc')).trim().split(/\r?\n/), ['save-exact=true', 'ignore-scripts=true', 'update-notifier=false']);
});

test('the check before the tests starts Chrome with the settings that keep it on this computer', async (t) => {
  assert.equal(config.globalSetup, './e2e/chrome.mjs');
  // Playwright is not installed for `npm test`, so an invented one stands in and writes down how it was started.
  const stub = 'export const chromium = { launch: async (options) => (globalThis.launched.push(options), { close: async () => {} }) };';
  const hook = `export const resolve = (name, context, next) => (name === '@playwright/test' ? { url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(stub)}`)}, shortCircuit: true } : next(name, context));`;
  register(`data:text/javascript,${encodeURIComponent(hook)}`);
  globalThis.launched = [];
  t.after(() => delete globalThis.launched);
  await (await import('../e2e/chrome.mjs')).default();
  assert.deepEqual(globalThis.launched, [{ channel: 'chrome', args: LOCAL_ONLY }]);
});

test('every test through the screens takes `test` from e2e/test.mjs, which ends its requests (AB-328)', async () => {
  const dir = new URL('../e2e/', import.meta.url);
  const own = [];
  for (const name of (await readdir(dir)).filter((n) => n.endsWith('.mjs') && n !== 'test.mjs')) {
    const text = await readFile(new URL(name, dir), 'utf8');
    // `test` straight from Playwright, under its own name or another, or all of Playwright at once.
    if (/^import\b[^;'"]*(\btest\b|\*)[^;'"]*\bfrom\s*['"]@playwright\/test['"]/m.test(text)) own.push(name);
  }
  assert.deepEqual(own, []);
});
