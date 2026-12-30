// `npm run untested`, on a small invented project.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import './no-github.mjs';
import { removeTempDir } from './temp-dir.mjs';
import { changedLines, report, testsThatLoad, untested } from './untested.mjs';

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=A', '-c', 'user.email=a@example.com', '-c', 'maintenance.auto=false', '-c', 'gc.auto=0', ...args], { cwd: dir, encoding: 'utf8' });
const write = async (dir, files) => {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), text);
  }
};

const SHOP = `export function price(n) {
  let sum = n * 2;
  if (n > 10) sum -= 1;
  const unused = 'spare';
  return Math.max(
    sum,
    0);
}
export function never(n) {
  return n + 1;
}
export function last(
  n,
) {
  return n;
}
`;
const SHOP_TEST = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { price } from '../src/shop.mjs';
test('a price', () => assert.equal(price(3), 6));
`;

/** A project whose main branch is empty, with the shop as an uncommitted change. */
async function project(t, files = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'untested-project-')));
  t.after(() => removeTempDir(dir));
  await write(dir, { 'package.json': '{"type":"module"}', '.gitignore': 'data/\n', 'src/shop.mjs': '', 'data/own.json': '{}' });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'start');
  await write(dir, { 'src/shop.mjs': SHOP, 'test/shop.test.mjs': SHOP_TEST, ...files });
  return dir;
}

/** Every file of the folder with its text, also what Git keeps. */
async function snapshot(dir) {
  const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort();
  return Promise.all(files.map(async (f) => [relative(dir, f), await readFile(f, 'base64')]));
}

const lines = (list) => list.map((l) => l.line);

/**
 * A temporary folder for one test alone, so the copy of a run that goes on next to it is not taken for one it left behind.
 * `env` points the command there, and `copies` are the copies that are in it. Its name is one of a project of these tests.
 */
async function ownTmp(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'untested-project-tmp-')));
  t.after(async () => {
    // A test that fails can leave a locked folder behind, which nothing can be removed from.
    const inside = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
    for (const path of [dir, ...inside.filter((e) => e.isDirectory()).map((e) => join(e.parentPath, e.name))]) chmodSync(path, 0o700);
    await removeTempDir(dir);
  });
  return { env: { TMPDIR: dir, TEMP: dir, TMP: dir }, copies: () => readdirSync(dir).filter((n) => n.startsWith('untested-')) };
}

test('a line with a test is not named, one without is, and one that cannot be taken out is skipped', { timeout: 110_000 }, async (t) => {
  const dir = await project(t);
  const before = await snapshot(dir);
  const r = await untested({ dir, base: 'main', jobs: 2 });
  // Line 2 is noticed; 3 and 4 run and nothing notices; the functions from line 9 run in no test.
  assert.deepEqual(lines(r.unnoticed), [3, 4]);
  assert.deepEqual(lines(r.notRun).slice(0, 3), [9, 10, 12]);
  // `sum,` alone leaves valid code, `0);` alone does not.
  assert.ok(r.skipped >= 1, `skipped: ${r.skipped}`);
  assert.equal(r.lines, r.noticed + r.skipped + r.unnoticed.length + r.notRun.length);
  assert.deepEqual(r.notLooked, []);
  assert.match(report(r), /src\/shop\.mjs:3 {2}if \(n > 10\) sum -= 1;/);
  assert.doesNotMatch(report(r), /A test notices each line/);
  assert.deepEqual(await snapshot(dir), before);
});

test('a command that is stopped halfway leaves the work folder as it was, and no copy behind', { timeout: 110_000 }, async (t) => {
  const dir = await project(t);
  const before = await snapshot(dir);
  const tmp = await ownTmp(t);
  // The command runs in this process, so the folder is set here; the tests of a file run one after the other.
  const had = Object.keys(tmp.env).map((name) => [name, process.env[name]]);
  t.after(() => had.forEach(([name, value]) => (value === undefined ? delete process.env[name] : (process.env[name] = value))));
  Object.assign(process.env, tmp.env);
  const stop = new AbortController();
  let during;
  const r = await untested({ dir, base: 'main', jobs: 1, signal: stop.signal, log: (l) => /src\/shop\.mjs:\d+/.test(l) && !during && ((during = tmp.copies()), stop.abort()) });
  assert.ok(r.notLooked.length > 0);
  assert.deepEqual(await snapshot(dir), before);
  assert.equal(during?.length, 1, 'the copy was made in the folder of this test');
  assert.deepEqual(tmp.copies(), []);
});

test('when the time is up it says how many lines it did not look at, and never that all is well', { timeout: 110_000 }, async (t) => {
  const dir = await project(t);
  const r = await untested({ dir, base: 'main', minutes: 0 });
  assert.equal(r.notLooked.length, r.lines);
  assert.ok(r.lines > 5);
  assert.match(report(r), new RegExp(`${r.lines} lines were not looked at`));
  assert.doesNotMatch(report(r), /A test notices each line/);
});

test('a test file that fails before anything is changed is named, and its lines count as not known', { timeout: 110_000 }, async (t) => {
  const dir = await project(t, { 'test/broken.test.mjs': "import '../src/shop.mjs';\nthrow new Error('no');\n" });
  const r = await untested({ dir, base: 'main', jobs: 2 });
  assert.deepEqual(r.failing, ['test/broken.test.mjs']);
  // Lines 3 and 4 were noticed by no other file: whether the broken one would have, nobody knows.
  assert.deepEqual(lines(r.unnoticed), []);
  assert.deepEqual(lines(r.notRun), []);
  assert.deepEqual(lines(r.unknown).slice(0, 3), [3, 4, 9]);
  assert.ok(r.noticed > 0);
  assert.match(report(r), /Not known: a test file that loads these could not be used/);
  assert.match(report(r), /fail or take too long before anything is changed.*test\/broken\.test\.mjs/);
  assert.doesNotMatch(report(r), /A test notices each line/);
});

test('a test file loads a file by import, through another file, or by starting the program by name', async (t) => {
  const dir = await project(t, {
    'server.mjs': "import './src/shop.mjs';\n",
    'test/help.mjs': "export const start = ['server.mjs'];\n",
    'test/started.test.mjs': "import './help.mjs';\n",
    'test/other.test.mjs': "import assert from 'node:assert';\n",
  });
  assert.deepEqual(testsThatLoad(dir, ['src/shop.mjs']).sort(), ['test/shop.test.mjs', 'test/started.test.mjs']);
});

test('a line that runs in a copy a test made of the program elsewhere counts as run', { timeout: 110_000 }, async (t) => {
  const elsewhere = `import assert from 'node:assert/strict';
import { cp, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { removeTempDir } from '${new URL('./temp-dir.mjs', import.meta.url).href}';
// The copy is of src/shop.mjs.
test('a copy', async () => {
  const to = await mkdtemp(join(tmpdir(), 'shop-'));
  await cp(new URL('../src/', import.meta.url), join(to, 'src'), { recursive: true });
  const { never } = await import(join(to, 'src/shop.mjs'));
  assert.equal(never(1), 2);
  await removeTempDir(to);
});
`;
  // It names the file by import for the search of test files too.
  const dir = await project(t, { 'test/elsewhere.test.mjs': `${elsewhere}export const load = () => import('../src/shop.mjs');\n` });
  const r = await untested({ dir, base: 'main', jobs: 2 });
  assert.ok(!lines(r.notRun).includes(10), `not run: ${lines(r.notRun)}`);
  assert.deepEqual(lines(r.unnoticed), [3, 4]);
});

test('the test runs have low priority', { timeout: 110_000 }, async (t) => {
  const nice = "import assert from 'node:assert';\nimport { getPriority } from 'node:os';\nimport { test } from 'node:test';\nimport '../src/shop.mjs';\ntest('low', () => assert.ok(getPriority() >= 10, String(getPriority())));\n";
  const dir = await project(t, { 'test/nice.test.mjs': nice });
  const r = await untested({ dir, base: 'main', jobs: 2 });
  assert.deepEqual(r.failing, []);
});

// Ctrl+C, and the terminal that is closed.
for (const sent of ['SIGINT', 'SIGHUP']) test(`the command looks at the folder it is started in, and stopped by ${sent} it says what it did not look at`, { timeout: 110_000 }, async (t) => {
  // Each line takes a while, so the signal is there long before the last one.
  const slow = "import { test } from 'node:test';\nimport '../src/shop.mjs';\ntest('slow', () => new Promise((done) => setTimeout(done, 1500)));\n";
  const dir = await project(t, { 'test/slow.test.mjs': slow });
  const before = await snapshot(dir);
  const tmp = await ownTmp(t);
  const env = { ...process.env, ...tmp.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawn(process.execPath, [fileURLToPath(new URL('./untested.mjs', import.meta.url))], { cwd: dir, env });
  t.after(() => run.kill('SIGKILL'));
  let out = '';
  let told = '';
  let during;
  run.stdout.on('data', (c) => (out += c));
  run.stderr.on('data', (c) => {
    told += c;
    if (!/shop\.mjs:\d+/.test(told)) return;
    during ??= tmp.copies();
    run.kill(sent);
  });
  const code = await new Promise((done) => run.on('close', done));
  assert.equal(code, 0, told);
  assert.match(out, /\d+ lines were not looked at/);
  assert.deepEqual(await snapshot(dir), before);
  assert.equal(during?.length, 1, 'the copy was made in the folder of this test');
  assert.deepEqual(tmp.copies(), []);
});

// A test file that takes a while and notices nothing, whatever is taken out.
const SLOW = "import { test } from 'node:test';\nimport * as shop from '../src/shop.mjs';\ntest('slow', () => new Promise((done) => { try { shop.price(20); } catch {} setTimeout(done, 4000); }));\n";

test('a line whose test run was stopped with the command does not count as noticed', { timeout: 110_000 }, async (t) => {
  const dir = await project(t, { 'test/shop.test.mjs': SLOW });
  const stop = new AbortController();
  const r = await untested({ dir, base: 'main', jobs: 1, signal: stop.signal, log: (l) => /ran once/.test(l) && setTimeout(() => stop.abort(), 2000) });
  assert.equal(r.noticed, 0);
  assert.ok(r.notLooked.length > 0);
});

test('the changed lines are found whatever Git is set to call the two sides', async (t) => {
  const dir = await project(t);
  for (const setting of ['diff.mnemonicPrefix', 'diff.noprefix']) {
    git(dir, 'config', setting, 'true');
    assert.ok(changedLines(dir, 'main').get('src/shop.mjs')?.includes(3), setting);
    git(dir, 'config', '--unset', setting);
  }
});

test('the temporary folders of a test run are gone afterwards, also those it did not remove', { timeout: 110_000 }, async (t) => {
  const dir = await project(t);
  const told = join(dir, 'data', 'left.txt');
  await write(dir, { 'test/leaves.test.mjs': `import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import '../src/shop.mjs';
test('leaves a folder', () => writeFileSync(${JSON.stringify(told)}, mkdtempSync(join(tmpdir(), 'left-'))));
` });
  await untested({ dir, base: 'main', jobs: 1 });
  assert.equal(existsSync(await readFile(told, 'utf8')), false);
});

test('without a main branch the command says so, and names no option it does not have', async (t) => {
  const dir = await project(t);
  git(dir, 'branch', '-m', 'trunk');
  await assert.rejects(untested({ dir }), (e) => /no origin\/main or main branch/.test(e.message) && !/--/.test(e.message));
});

/** A test file that is fast the first time and too slow from then on, whatever is taken out. */
const slowLater = (mark, options) => `import { existsSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import '../src/shop.mjs';
test('slow later', ${options}() => {
  if (!existsSync(${JSON.stringify(mark)})) return writeFileSync(${JSON.stringify(mark)}, '');
  return new Promise((done) => setTimeout(done, 60_000));
});
`;

// Stopped by its own limit, which Node reports as a failure, and by the limit of the command.
for (const [how, options] of [['the limit of the test itself', '{ timeout: 1000 }, '], ['the limit of the command', '']]) {
  test(`a test that only runs out of time, by ${how}, has not noticed the line`, { timeout: 110_000 }, async (t) => {
    const dir = await project(t, { 'src/shop.mjs': 'export const unused = 1;\n' });
    await write(dir, { 'test/shop.test.mjs': slowLater(join(dir, 'data', 'ran'), options) });
    const r = await untested({ dir, base: 'main', jobs: 1 });
    assert.deepEqual(r.failing, []);
    assert.equal(r.noticed, 0);
    assert.deepEqual(lines(r.slow), [1]);
    assert.match(report(r), /1 not known/);
    assert.match(report(r), /Not known: a test took too long without these/);
    assert.doesNotMatch(report(r), /A test notices each line/);
  });
}

test('the test runs stay away from GitHub the way the tests of the project do', { timeout: 110_000 }, async (t) => {
  const dir = await project(t, {
    'test/no-github.mjs': "process.env.SHOP_GUARD = 'on';\n",
    'test/guarded.test.mjs': "import assert from 'node:assert';\nimport { test } from 'node:test';\nimport '../src/shop.mjs';\ntest('guarded', () => assert.equal(process.env.SHOP_GUARD, 'on'));\n",
  });
  const r = await untested({ dir, base: 'main', jobs: 2 });
  assert.deepEqual(r.failing, []);
});

test('the first run of a test file has five minutes, also by the limit of Node itself', { timeout: 110_000 }, async (t) => {
  const dir = await project(t, { 'src/shop.mjs': 'export const unused = 1;\n' });
  const told = join(dir, 'data', 'limit');
  await write(dir, { 'test/shop.test.mjs': `import { existsSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import '../src/shop.mjs';
test('limit', () => { if (!existsSync(${JSON.stringify(told)})) writeFileSync(${JSON.stringify(told)}, process.execArgv.join(' ')); });
` });
  await untested({ dir, base: 'main', jobs: 1 });
  assert.match(await readFile(told, 'utf8'), /--test-timeout=300000/);
});

// Folders without the right to write: Windows has none of that kind, and root may do anything.
const noLocks = process.platform === 'win32' || process.getuid?.() === 0;

test('a copy with a folder in it that a test left read-only is removed', { timeout: 110_000, skip: noLocks }, async (t) => {
  const locks = `import { chmodSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import '../src/shop.mjs';
test('leaves a locked folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'locked-'));
  mkdirSync(join(dir, 'inside'));
  chmodSync(dir, 0o500);
});
`;
  const dir = await project(t, { 'test/locks.test.mjs': locks });
  const tmp = await ownTmp(t);
  const env = { ...process.env, ...tmp.env };
  delete env.NODE_TEST_CONTEXT;
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('./untested.mjs', import.meta.url))], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  assert.doesNotMatch(out, /could not be removed/);
  assert.deepEqual(tmp.copies(), []);
});

test('a copy that can’t be removed still gives the whole summary, ends as usual, and names the folder that stayed', { timeout: 110_000, skip: noLocks }, async (t) => {
  const dir = await project(t);
  const tmp = await ownTmp(t);
  // A test locks the folder around the copy, which the command does not touch: so the copy can't be taken out of it.
  await write(dir, { 'test/locks.test.mjs': `import { chmodSync } from 'node:fs';
import { test } from 'node:test';
import '../src/shop.mjs';
test('locks', () => chmodSync(${JSON.stringify(tmp.env.TMPDIR)}, 0o500));
` });
  const env = { ...process.env, ...tmp.env };
  delete env.NODE_TEST_CONTEXT;
  // It throws when the command ends with another code than 0.
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('./untested.mjs', import.meta.url))], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  assert.match(out, /changed lines of code: \d+ noticed/);
  assert.match(out, /src\/shop\.mjs:3 {2}if \(n > 10\) sum -= 1;/);
  const [left] = tmp.copies();
  assert.ok(left && out.includes(join(tmp.env.TMPDIR, left)), out);
  assert.match(out, /You can remove it yourself\./);
});

/** The command as a program of its own, started with `spy` in it: what it does with `os.setPriority`. */
function withPriority(dir, spy, start = []) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const code = `import os from 'node:os'; import { syncBuiltinESMExports } from 'node:module'; ${spy}; syncBuiltinESMExports();`;
  const [program, ...args] = [...start, process.execPath, '--import', `data:text/javascript,${encodeURIComponent(code)}`, fileURLToPath(new URL('./untested.mjs', import.meta.url))];
  // It throws when the command ends with another code than 0.
  return execFileSync(program, args, { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

// `nice` stops at the lowest priority there is: 20 on macOS, 19 on Linux. Windows has no `nice`.
const has20 = process.platform !== 'win32' && execFileSync('nice', ['-n', '40', process.execPath, '-p', "require('node:os').getPriority()"], { encoding: 'utf8' }).trim() === '20';

test('a run at the lowest priority gives its summary, and never asks for more than 19', { timeout: 110_000, skip: !has20 && 'this system has no priority 20' }, async (t) => {
  const dir = await project(t);
  const asked = join(dir, 'data', 'asked.txt');
  const out = withPriority(dir, `import { appendFileSync } from 'node:fs'; const set = os.setPriority; os.setPriority = (pid, n) => { appendFileSync(${JSON.stringify(asked)}, n + '\\n'); set(pid, n); }`, ['nice', '-n', '40']);
  assert.match(out, /changed lines of code: \d+ noticed/);
  const values = (await readFile(asked, 'utf8')).trim().split('\n').map(Number);
  assert.deepEqual([...new Set(values)], [19]);
});

test('a priority that can’t be set does not stop the run', { timeout: 110_000 }, async (t) => {
  const dir = await project(t);
  const out = withPriority(dir, "os.setPriority = () => { throw Object.assign(new Error('not allowed'), { code: 'ERR_SYSTEM_ERROR', info: { code: 'EPERM' } }); }");
  assert.match(out, /changed lines of code: \d+ noticed/);
  assert.match(out, /src\/shop\.mjs:3 {2}if \(n > 10\) sum -= 1;/);
});
