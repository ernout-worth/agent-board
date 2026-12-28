// No test reaches GitHub, and no server is left behind. Each case runs as a test file of its own, the way `npm test` does.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs `body` as a test file of its own, the way `npm test` does. */
async function inATestRun(t, body) {
  const dir = await mkdtemp(join(tmpdir(), 'board-guard-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'x.test.mjs');
  await writeFile(file, `import assert from 'node:assert/strict';\nimport { execFileSync } from 'node:child_process';\nimport { writeFileSync } from 'node:fs';\nimport { test } from 'node:test';\nimport { startServer } from ${JSON.stringify(pathToFileURL(join(here, 'test', 'free-port.mjs')).href)};\nconst dir = ${JSON.stringify(dir)};\n${body}`);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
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
