// The helpers that give a test its port and start a program, and the check that every test uses them.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { END_WITH_US, freePort, startServer } from './free-port.mjs';
import { startDemo } from './ports.mjs';
import { removeTempDir } from './temp-dir.mjs';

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
  t.after(() => removeTempDir(dir));
  await writeFile(join(dir, 'server.mjs'), "console.error('config.json is not there'); process.exit(7);\n");
  const { pick, given } = picker();
  await assert.rejects(startServer({ cwd: dir, pick }), /The server stopped with 7: config\.json is not there/);
  assert.equal(given.length, 1);
});

/** A server that writes a line, says who it is, and then neither starts nor stops. It is killed when the test ends, if the helper did not. */
async function hanging(t) {
  const dir = await mkdtemp(join(tmpdir(), 'board-hanging-'));
  await writeFile(join(dir, 'server.mjs'), `
    import { writeFileSync } from 'node:fs';
    process.on('SIGTERM', () => {});
    setInterval(() => {}, 1000);
    console.error('still reading the store');
    console.log('almost there');
    writeFileSync('pid', String(process.pid));
  `);
  const pid = () => readFile(join(dir, 'pid'), 'utf8').then(Number, () => 0);
  t.after(async () => {
    const id = await pid();
    if (id) try { process.kill(id, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
    await removeTempDir(dir);
  });
  return { dir, pid };
}

test('a server that neither starts nor stops fails within the limit, with what it wrote, and is stopped', { timeout: 10_000 }, async (t) => {
  const { dir, pid } = await hanging(t);
  const { pick, given } = picker();
  await assert.rejects(startServer({ cwd: dir, pick, limit: 2000 }), (e) => {
    assert.match(e.message, /did not start within 2 seconds/);
    assert.match(e.message, /almost there/);
    assert.match(e.message, /still reading the store/);
    return true;
  });
  assert.equal(given.length, 1, 'no second try');
  const id = await pid();
  assert.ok(id > 0);
  assert.throws(() => process.kill(id, 0), { code: 'ESRCH' });
});

test('without a limit of its own a server gets 15 seconds', { timeout: 10_000 }, async (t) => {
  const { dir, pid } = await hanging(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let failed = null;
  const started = startServer({ cwd: dir }).catch((e) => (failed = e));
  while (!(await pid())) await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(14_999);
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(failed, null);
  t.mock.timers.tick(1);
  await started;
  assert.match(failed.message, /did not start within 15 seconds/);
});

const alive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch (e) {
    if (e.code !== 'ESRCH') throw e;
    return false;
  }
};

/** A copy of the board with one project and nothing that waits, so `watch` in it keeps waiting. */
async function quietBoard(t) {
  const dir = await mkdtemp(join(tmpdir(), 'board-left-'));
  t.after(() => removeTempDir(dir));
  for (const n of ['team.mjs', 'src', 'public', 'team/settings.json']) await cp(join(here, n), join(dir, n), { recursive: true });
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0' }] }));
  return dir;
}

// How a test run of its own starts each kind of program. `program` is what it started.
const STARTS = {
  // Also with an input the caller would close: then `watch` would end at once.
  spawnWatch: (dir) => `const program = ports.spawnWatch(['demo'], { cwd: ${JSON.stringify(dir)}, stdio: ['ignore', 'pipe', 'pipe'] });`,
  runWatch: (dir) => `const program = ports.runWatch(['demo'], { cwd: ${JSON.stringify(dir)} }).child;`,
  startDemo: () => 'const { server: program } = await ports.startDemo();',
};

for (const [name, start] of Object.entries(STARTS)) {
  test(`what ${name} started is gone soon after the test run that started it is killed`, { timeout: 30_000 }, async (t) => {
    const script = `const ports = await import(${JSON.stringify(new URL('./ports.mjs', import.meta.url).href)});
      ${start(await quietBoard(t))}
      console.log(program.pid);
      setInterval(() => {}, 1000);`;
    const env = { ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions') };
    const run = spawn(process.execPath, ['--import', END_WITH_US, '--input-type=module', '-e', script], { cwd: here, env });
    t.after(() => run.kill('SIGKILL'));
    let wrote = '';
    run.stderr.on('data', (c) => (wrote += c));
    const pid = await new Promise((resolve, reject) => {
      run.stdout.once('data', (c) => resolve(Number(c)));
      run.once('close', (code) => reject(new Error(`the test run stopped with ${code}: ${wrote}`)));
    });
    // Its own process id, so only what this test started can be stopped here.
    t.after(() => alive(pid) && process.kill(pid, 'SIGKILL'));
    await sleep(1000);
    assert.ok(alive(pid), `it runs while the test run does: ${wrote}`);
    run.kill('SIGKILL');
    for (let i = 0; i < 100 && alive(pid); i++) await sleep(50);
    assert.ok(!alive(pid), 'still running 5 seconds after the test run was killed');
  });
}

test('a demo that stops before it listens fails with what it wrote', { timeout: 30_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'board-no-demo-'));
  t.after(() => removeTempDir(dir));
  await writeFile(join(dir, 'server.mjs'), "console.log('half way'); console.error('config.json is not there'); process.exitCode = 7;\n");
  const { pick, given } = picker();
  const started = startDemo({ cwd: dir, pick });
  await assert.rejects(started, (e) => {
    assert.match(e.message, /^The demo stopped with 7\. It wrote: /);
    assert.match(e.message, /half way/);
    assert.match(e.message, /config\.json is not there/);
    return true;
  });
  assert.equal(given.length, 1, 'no second try');
});

test('a demo that never listens is stopped after the limit, with what it wrote', { timeout: 10_000 }, async (t) => {
  const { dir, pid } = await hanging(t);
  await assert.rejects(startDemo({ cwd: dir, limit: 2000 }), (e) => {
    assert.match(e.message, /^The demo did not start within 2 seconds\. It wrote: /);
    assert.match(e.message, /still reading the store/);
    return true;
  });
  assert.equal(alive(await pid()), false);
});

test('with the first port taken, the demo starts on another one and gives that address', { timeout: 30_000 }, async (t) => {
  const busy = await taken(t);
  const { pick, given } = picker(busy);
  const { server, port, url } = await startDemo({ cwd: here, env: { ...process.env, PATH: '' }, pick });
  t.after(() => server.kill());
  assert.equal(given.length, 2);
  assert.notEqual(port, busy);
  assert.deepEqual([port, url], [given[1], `http://127.0.0.1:${given[1]}`]);
  assert.equal((await fetch(`${url}/api/projects`)).status, 200);
});

test('after three more tries with a taken port the demo stops trying and says why', { timeout: 30_000 }, async (t) => {
  const busy = await taken(t);
  const { pick, given } = picker(busy, busy, busy, busy);
  const started = startDemo({ cwd: here, env: { ...process.env, PATH: '' }, pick });
  t.after(() => started.then(({ server }) => server.kill(), () => {}));
  await assert.rejects(started, /^Error: The demo stopped with 1\. It wrote: [^]*Port \d+ is in use/);
  assert.equal(given.length, 4);
});

/**
 * A demo that says its port is taken, `times` times, and starts after that. It stays a moment longer than its words, and
 * writes down how often it was started and whether an earlier one still ran then.
 */
async function busyDemo(t, times) {
  const dir = await mkdtemp(join(tmpdir(), 'board-busy-demo-'));
  t.after(() => removeTempDir(dir));
  await writeFile(join(dir, 'server.mjs'), `
    import { appendFileSync, existsSync, readFileSync } from 'node:fs';
    const before = existsSync('starts') ? readFileSync('starts', 'utf8').trim().split('\\n').map(Number) : [];
    for (const id of before) try { process.kill(id, 0); appendFileSync('overlap', 'x'); } catch {}
    appendFileSync('starts', process.pid + '\\n');
    if (before.length < ${times}) {
      console.error('Port ' + process.env.PORT + ' is in use.');
      process.exitCode = 1;
      setTimeout(() => {}, 300);
    } else {
      console.log('Agent board: here');
      setInterval(() => {}, 1000);
    }
  `);
  const starts = async () => (await readFile(join(dir, 'starts'), 'utf8')).trim().split('\n').length;
  return { dir, starts, overlap: () => existsSync(join(dir, 'overlap')) };
}

test('a demo that tries again has ended before the next one begins', { timeout: 30_000 }, async (t) => {
  const demo = await busyDemo(t, 2);
  const { server } = await startDemo({ cwd: demo.dir });
  t.after(() => server.kill());
  assert.equal(await demo.starts(), 3);
  assert.equal(demo.overlap(), false);
});

test('a demo that got its port from the test doesn’t try another one', { timeout: 30_000 }, async (t) => {
  const demo = await busyDemo(t, 1);
  const { pick, given } = picker();
  const port = await freePort();
  const started = startDemo({ cwd: demo.dir, port, pick });
  t.after(() => started.then(({ server }) => server.kill(), () => {}));
  await assert.rejects(started, new RegExp(`Port ${port} is in use`));
  assert.equal(await demo.starts(), 1);
  assert.equal(given.length, 0);
});

test('a demo that hangs is not tried again, also when it said that its port is taken', { timeout: 30_000 }, async (t) => {
  const { dir, pid } = await hanging(t);
  const server = await readFile(join(dir, 'server.mjs'), 'utf8');
  await writeFile(join(dir, 'server.mjs'), server.replace('still reading the store', 'Port 5000 is in use.'));
  const { pick, given } = picker();
  await assert.rejects(startDemo({ cwd: dir, pick, limit: 2000 }), /did not start within 2 seconds\. It wrote: [^]*Port 5000 is in use/);
  assert.equal(given.length, 1);
  assert.equal(alive(await pid()), false);
});

/** Why a test may not stand as it is, as "file, line n: ...", or null: `team.mjs watch` is started by the helpers of ports.mjs only. */
function watchTrouble(text, file) {
  const found = /(?<=[[(,]\s*)(['"`])watch\1(?=\s*[,\])])|\b(spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\s*\([^;]*?team\.mjs\s+watch\b/.exec(text);
  return found && `${file}, line ${text.slice(0, found.index).split('\n').length}: start \`team.mjs watch\` with spawnWatch or runWatch from ports.mjs`;
}

test('the check on `watch` refuses one that is not started by a helper, and names the line', () => {
  const refused = [
    "spawn('node', ['team.mjs', 'watch', 'demo'], { cwd });",
    "spawn(process.execPath, ['--import', END_WITH_US, 'team.mjs', 'watch'], { cwd });",
    "execFile(\n  'node',\n  ['team.mjs', 'watch'],\n);",
    "await team('watch', 'demo');",
    "await b.team(null, 'watch', 'p');",
    "await run(['watch', 'demo']);",
    "execSync('node team.mjs watch demo');",
  ];
  for (const text of refused) assert.ok(watchTrouble(text, 'a.mjs'), text);
  const fine = [
    "spawnWatch(['demo'], { cwd });",
    "await runWatch([], { cwd });",
    "assert.match(text, /node team\\.mjs watch/);",
    "await team('status', 'demo');",
  ];
  for (const text of fine) assert.equal(watchTrouble(text, 'a.mjs'), null, text);
  assert.match(watchTrouble("const a = 1;\n\nawait team('watch');", 'test/a.test.mjs'), /^test\/a\.test\.mjs, line 3: /);
});

/**
 * Why a test file may not stand as it is, or null. It looks at the port itself: a `PORT` a test sets is refused, however it starts
 * the server. Only `ownPort` files may set one. A call that starts server.mjs is refused also when it takes several lines.
 */
function portTrouble(text, { ownPort = false } = {}) {
  if (/Math\.random|\brandomInt\b/.test(text)) return 'take the port from free-port.mjs';
  if (/\b(spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\s*\([^;]*?server\.mjs/.test(text)) return 'start the server with startServer from free-port.mjs';
  // `PORT=(\d` is a pattern that reads a port out of a document, not a port that is set.
  if (!ownPort && /\bPORT\b['"`]?\]?\s*(:|=(?![=>]|\(\\d))|[{,]\s*PORT\s*[,}]/.test(text)) return 'set no PORT: startServer from free-port.mjs gives one';
  return null;
}

test('the check on ports refuses a port a test picks or sets, however it starts the server', () => {
  const refused = [
    "spawn(process.execPath, args, { env: { ...process.env, PORT: '5000' } });",
    'const env = { PORT: 5000 };',
    'process.env.PORT = 5000;',
    "env['PORT'] = String(port);",
    'const env = { ...process.env, PORT };',
    'const line = `PORT=5000 node ${script}`;',
    'const port = randomInt(4000, 5000);',
    'const port = 4000 + Math.random() * 1000;',
    "spawn(process.execPath, [\n  join(dir, 'server.mjs'),\n  '--demo',\n], { cwd: dir });",
    "execFile(\n  'node',\n  ['server.mjs'],\n);",
  ];
  for (const text of refused) assert.ok(portTrouble(text), text);
  const fine = [
    "await startServer({ args: ['server.mjs', '--demo'], cwd });",
    "spawn('git', ['init']);\nawait cp('server.mjs', to);",
    'const [, port] = start.match(/^PORT=(\\d+) node server\\.mjs/m);',
    'if (env.PORT === undefined) return;',
    'const report = FIX_REPORT();',
  ];
  for (const text of fine) assert.equal(portTrouble(text), null, text);
  assert.equal(portTrouble("{ PORT: '5001' }", { ownPort: true }), null);
});

test('no test picks a port or starts a server by itself', async () => {
  const folder = join(here, 'test');
  // This file holds examples of what is refused, and ports.mjs is where the programs are started.
  const files = (await readdir(folder)).filter((f) => f.endsWith('.mjs') && !['free-port.test.mjs', 'ports.mjs'].includes(f));
  assert.ok(files.length > 1);
  for (const file of files) {
    const ownPort = ['free-port.mjs', 'e2e-setup.test.mjs'].includes(file);
    assert.equal(portTrouble(await readFile(join(folder, file), 'utf8'), { ownPort }), null, file);
  }
});

test('no test starts `watch` by itself, the browser tests neither', async () => {
  for (const folder of ['test', 'e2e']) {
    const files = (await readdir(join(here, folder))).filter((f) => f.endsWith('.mjs') && !['free-port.test.mjs', 'ports.mjs'].includes(f));
    assert.ok(files.length > 1);
    for (const file of files) {
      const found = watchTrouble(await readFile(join(here, folder, file), 'utf8'), `${folder}/${file}`);
      assert.equal(found, null, found ?? file);
    }
  }
});
