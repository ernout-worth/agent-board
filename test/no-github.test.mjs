// No test reaches GitHub or reads your chats, and no server is left behind. Each case runs as a test file of its own, the way `npm test` does.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import './no-github.mjs';
import { removeTempDir } from './temp-dir.mjs';

const run = promisify(execFile);
const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs `body` as a test file of its own, the way `npm test` does. */
async function inATestRun(t, body, over = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'board-guard-'));
  t.after(() => removeTempDir(dir));
  const file = join(dir, 'x.test.mjs');
  await writeFile(file, `import assert from 'node:assert/strict';\nimport { execFileSync } from 'node:child_process';\nimport { writeFileSync } from 'node:fs';\nimport { test } from 'node:test';\nimport { startServer } from ${JSON.stringify(pathToFileURL(join(here, 'test', 'free-port.mjs')).href)};\nconst dir = ${JSON.stringify(dir)};\n${body}`);
  // A value of undefined is left out of the environment.
  const env = { ...process.env, NODE_TEST_CONTEXT: undefined, ...over };
  const guard = pathToFileURL(join(here, 'test', 'no-github.mjs')).href;
  try {
    const { stdout } = await run(process.execPath, ['--import', guard, '--test', '--test-timeout=20000', '--test-reporter=tap', file], { env, timeout: 30_000 });
    return { code: 0, out: stdout, dir };
  } catch (e) {
    return { code: e.code, out: e.stdout, dir };
  }
}

test('a question a test did not prepare makes that test fail', async (t) => {
  const { code, out } = await inATestRun(t, `test('asks', () => { try { execFileSync('gh', ['api', 'invented'], { stdio: 'ignore' }); } catch {} });\ntest('does not', () => {});`);
  assert.equal(code, 1, out);
  assert.match(out, /^not ok 1 - asks[\s\S]*A question to GitHub that no test prepared/m);
  assert.match(out, /^ok 2 - does not/m);
});

test('a test has no folder of Claude Code, also when one was set outside the run', async (t) => {
  const { code, out } = await inATestRun(t, `test('looks', () => { assert.match(process.env.CLAUDE_CONFIG_DIR, /no-claude$/); });`, { AGENT_BOARD_GH_GUARD: undefined, CLAUDE_CONFIG_DIR: '/invented/claude' });
  assert.equal(code, 0, out);
});

test('no server is left after a test that fails or hangs', async (t) => {
  // A server that only says it is there and writes down its process.
  const server = "require('node:fs').writeFileSync(process.argv[1], String(process.pid)); console.log('Agent board:'); setInterval(() => {}, 1000);";
  const start = (name) => `await startServer({ args: ['-e', ${JSON.stringify(server)}, dir + '/${name}'], cwd: dir });`;
  const alive = (pid) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  // The second test looks, so the server of the first is gone while the run goes on.
  const { code, out, dir } = await inATestRun(t, `test('fails', async () => { ${start('one')} assert.fail('invented'); });\ntest('looks', async () => { await new Promise((r) => setTimeout(r, 500)); assert.throws(() => process.kill(Number(require_(dir + '/one')), 0)); });\ntest('hangs', { timeout: 500 }, async () => { ${start('two')} await new Promise((r) => setTimeout(r, 3000)); });\ntest('looks again', async () => { await new Promise((r) => setTimeout(r, 500)); assert.throws(() => process.kill(Number(require_(dir + '/two')), 0)); });\nfunction require_(f) { return execFileSync('cat', [f]).toString(); }`);
  assert.equal(code, 1, out);
  assert.match(out, /^ok 2 - looks/m);
  assert.match(out, /^ok 4 - looks again/m);
  for (const name of ['one', 'two']) {
    const pid = Number(await readFile(join(dir, name), 'utf8'));
    await sleep(200);
    const left = alive(pid);
    if (left) process.kill(pid);
    assert.ok(!left, `the server of the test that ${name === 'one' ? 'failed' : 'hung'} is still there`);
  }
});

// Claude desktop's folder of the user who runs this. Only its name is used here: nothing lists or opens it.
const theirs = join(userInfo().homedir, 'Library', 'Application Support', 'Claude', 'claude-code-sessions');
/** For the inner file: an invented `team.mjs` that only says which chat folder it got, and ways to start it. */
const program = `writeFileSync(dir + '/team.mjs', 'process.stdout.write(String(process.env.AGENT_BOARD_SESSIONS))');
const home = ${JSON.stringify(userInfo().homedir)};
const bare = { ...process.env, HOME: home, USERPROFILE: home };
delete bare.AGENT_BOARD_SESSIONS;
const start = (env, ...more) => execFileSync(process.execPath, [dir + '/team.mjs', ...more], { env }).toString();
const line = JSON.stringify(process.execPath) + ' ' + JSON.stringify(dir + '/team.mjs') + ' status';
const empty = /no-github-[^/\\\\]+[/\\\\]no-chats$/;
`;

test('a command started with your own chat folder makes that test fail, and gets an empty one', async (t) => {
  const { code, out } = await inATestRun(t, `${program}
test('without a folder', () => assert.match(start(bare), empty));
test('with yours', async () => { const { spawnSync } = await import('node:child_process'); assert.match(spawnSync(process.execPath, [dir + '/team.mjs'], { env: { ...bare, AGENT_BOARD_SESSIONS: ${JSON.stringify(theirs)} } }).stdout.toString(), empty); });
test('with a folder that holds yours', () => assert.match(start({ ...bare, AGENT_BOARD_SESSIONS: home }), empty));
test('without any home, not waited for', async () => { const { execFile } = await import('node:child_process'); const said = await new Promise((r) => execFile(process.execPath, [dir + '/team.mjs'], { env: {} }, (e, out) => r(out))); assert.match(said, empty); });
test('as one line', async () => { const { execSync } = await import('node:child_process'); assert.match(execSync(line, { env: bare }).toString(), empty); });
test('as one line, not waited for', async () => { const { exec } = await import('node:child_process'); const said = await new Promise((r) => exec(line, { env: bare }, (e, out) => r(out))); assert.match(said, empty); });`);
  assert.equal(code, 1, out);
  for (const [n, name] of ['without a folder', 'with yours', 'with a folder that holds yours', 'without any home, not waited for', 'as one line', 'as one line, not waited for'].entries()) {
    assert.match(out, new RegExp(`^not ok ${n + 1} - ${name}\\n(  .*\\n)*?.*No test reads your chats`, 'm'));
  }
  // The program ran with the empty folder: nothing else went wrong in these tests.
  assert.doesNotMatch(out, /AssertionError|ERR_ASSERTION/);
});

test('a folder of its own, another home, the demo and no folder named at all are fine', async (t) => {
  const { code, out } = await inATestRun(t, `${program}
test('inherited', () => assert.match(start(process.env), empty));
test('its own', () => assert.equal(start({ ...bare, AGENT_BOARD_SESSIONS: dir }), dir));
test('another home', () => assert.equal(start({ ...bare, HOME: dir, USERPROFILE: dir }), 'undefined'));
test('the demo', () => assert.equal(start(bare, '--demo'), 'undefined'));
test('arguments left out or given as nothing', async () => {
  const { spawnSync } = await import('node:child_process');
  const options = { input: 'process.stdout.write("read")', env: {} };
  for (const none of [undefined, null]) assert.equal(execFileSync(process.execPath, none, options).toString(), 'read');
  assert.equal(execFileSync(process.execPath, options).toString(), 'read');
  assert.equal(spawnSync(process.execPath, undefined, options).stdout.toString(), 'read');
});`);
  assert.equal(code, 0, out);
});

test('a test that takes the folder away fails, and the next one has it again', async (t) => {
  const { code, out } = await inATestRun(t, `test('takes', () => { delete process.env.AGENT_BOARD_SESSIONS; });
test('next', () => assert.ok(process.env.AGENT_BOARD_SESSIONS));`);
  assert.equal(code, 1, out);
  assert.match(out, /^not ok 1 - takes[\s\S]*No test reads your chats/m);
  assert.match(out, /^ok 2 - next/m);
  // Taken away after the last test, the run still fails.
  const last = await inATestRun(t, `const { after } = await import('node:test');\nafter(() => { delete process.env.AGENT_BOARD_SESSIONS; });\ntest('passes', () => {});`);
  assert.equal(last.code, 1, last.out);
});

test('a run starts with an empty chat folder, also when one was set outside it', async (t) => {
  const { code, out, dir } = await inATestRun(t, `test('looks', () => writeFileSync(dir + '/got', process.env.AGENT_BOARD_SESSIONS + '\\n' + (execFileSync('ls', ['-A', process.env.AGENT_BOARD_SESSIONS]).toString())));`, { AGENT_BOARD_GH_GUARD: undefined, AGENT_BOARD_SESSIONS: theirs });
  assert.equal(code, 0, out);
  const [folder, ...inside] = (await readFile(join(dir, 'got'), 'utf8')).split('\n');
  assert.match(folder, /no-github-[^/\\]+[/\\]no-chats$/);
  assert.deepEqual(inside, ['']);
});

/**
 * Does a test file start the board or a command without seeing to the chats when it is run by itself? It does when it
 * starts programs, names one of the two and loads no-github.mjs in no way: `free-port.mjs` loads it, and `board-on-fake.mjs`
 * loads that. A folder of its own on one start says nothing about the next, so that does not count.
 */
function missesChats(text) {
  const starts = /['"]node:child_process['"]/.test(text) && /\b(team|server)\.mjs['"`]/.test(text);
  const loads = /^import (?:[^;]* from )?'\.\/(?:no-github|free-port|board-on-fake)\.mjs';$/m.test(text);
  return starts && !loads;
}

test('a test file run by itself does the same where it starts the board or a command', async () => {
  const uses = "import { execFile } from 'node:child_process';\n";
  const starts = `${uses}execFile('node', ['team.mjs']);`;
  assert.ok(missesChats(starts));
  assert.ok(missesChats(`${starts}\nexecFile('node', ['team.mjs'], { env: { AGENT_BOARD_SESSIONS: dir } });`));
  for (const load of ["import './no-github.mjs';", "import { startServer } from './free-port.mjs';", "import { board } from './board-on-fake.mjs';"]) assert.ok(!missesChats(`${load}\n${starts}`), load);
  const folder = join(here, 'test');
  for (const name of (await readdir(folder)).filter((f) => f.endsWith('.test.mjs') && f !== 'no-github.test.mjs')) {
    assert.ok(!missesChats(await readFile(join(folder, name), 'utf8')), `${name}: add import './no-github.mjs'`);
  }
});
