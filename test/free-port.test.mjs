// The helper that gives a test its port and starts a server, and the check that every test uses it.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { freePort, startServer } from './free-port.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));

/** Takes a port the way another test run would, until the test ends. */
async function taken(t) {
  const s = createServer();
  await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve));
  t.after(() => s.close());
  return s.address().port;
}

/** A `pick` that gives these ports first and free ones after that, and notes each one it gave. */
function picker(...first) {
  const given = [];
  const pick = async () => (given[given.length] = first.length ? first.shift() : await freePort());
  return { given, pick };
}

test('a free port is never 4317', async () => {
  const offers = [4317, 4317, 5000];
  assert.equal(await freePort(async () => offers.shift()), 5000);
});

test('with the first port taken, the server starts on another one', { timeout: 30_000 }, async (t) => {
  const busy = await taken(t);
  const { pick, given } = picker(busy);
  // The demo asks GitHub nothing; with an empty PATH it could not either.
  const { server, port } = await startServer({ args: ['server.mjs', '--demo'], cwd: here, env: { ...process.env, PATH: '' }, pick });
  t.after(() => server.kill());
  assert.equal(given.length, 2);
  assert.notEqual(port, busy);
  assert.equal(port, given[1]);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/projects`)).status, 200);
});

test('after three more tries with a taken port it stops trying', { timeout: 30_000 }, async (t) => {
  const busy = await taken(t);
  const { pick, given } = picker(busy, busy, busy, busy);
  const started = startServer({ args: ['server.mjs', '--demo'], cwd: here, env: { ...process.env, PATH: '' }, pick });
  t.after(() => started.then(({ server }) => server.kill(), () => {})); // started after all: not left running
  await assert.rejects(started, /Port \d+ is in use/);
  assert.equal(given.length, 4);
});

test('a server that stops for another reason fails at once and says why', { timeout: 30_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'board-free-port-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'server.mjs'), "console.error('config.json is not there'); process.exit(7);\n");
  const { pick, given } = picker();
  await assert.rejects(startServer({ cwd: dir, pick }), /The server stopped with 7: config\.json is not there/);
  assert.equal(given.length, 1);
});

test('no test picks a port at random or starts a server by itself', async () => {
  const folder = join(here, 'test');
  const files = (await readdir(folder)).filter((f) => f.endsWith('.mjs') && f !== 'free-port.test.mjs');
  assert.ok(files.length > 1);
  for (const file of files) {
    const text = await readFile(join(folder, file), 'utf8');
    assert.doesNotMatch(text, /Math\.random/, `${file}: take the port from free-port.mjs`);
    assert.doesNotMatch(text, /\b(spawn|execFile|fork)\([^\n]*server\.mjs/, `${file}: start the server with startServer from free-port.mjs`);
  }
});
