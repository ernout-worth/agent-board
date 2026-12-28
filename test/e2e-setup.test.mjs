// What `npm run e2e` relies on, checked without Playwright installed.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import { test } from 'node:test';
import config from '../playwright.config.mjs';
import { checkChrome, e2ePort, LOCAL_ONLY, NO_CHROME } from '../e2e/setup.mjs';
import { demoProject } from './demo.mjs';

test('the demo of the tests has a port of its own, never one of a board', () => {
  assert.equal(e2ePort({}), 4390);
  assert.equal(e2ePort({ AGENT_BOARD_E2E_PORT: '5001' }), 5001);
  for (const port of ['4317', '4318']) assert.throws(() => e2ePort({ AGENT_BOARD_E2E_PORT: port }), /belongs to the board/);
  for (const port of ['0', '80', '70000', 'abc']) assert.throws(() => e2ePort({ AGENT_BOARD_E2E_PORT: port }), /must be a port/);
});

test('the tests start a still demo of their own, on 127.0.0.1, in the installed Chrome', () => {
  const { webServer, use, projects } = config;
  const port = e2ePort(process.env);
  assert.equal(webServer.command, 'node server.mjs --demo');
  assert.deepEqual(webServer.env, { PORT: String(port), AGENT_BOARD_DEMO_STILL: '1' });
  assert.equal(webServer.reuseExistingServer, false);
  assert.equal(webServer.url, `http://127.0.0.1:${port}`);
  assert.equal(use.baseURL, webServer.url);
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
