// The reading of Git for the prototype (AB-117), on real temporary repositories with invented files.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { removeTempDir } from './temp-dir.mjs';

// No settings of who runs the tests, and a short time limit.
const home = await mkdtemp(join(tmpdir(), 'git-home-'));
await writeFile(join(home, 'config'), '[user]\n\tname = Test\n\temail = test@example.test\n[init]\n\tdefaultBranch = main\n[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n');
Object.assign(process.env, { GIT_CONFIG_GLOBAL: join(home, 'config'), GIT_CONFIG_NOSYSTEM: '1', AGENT_BOARD_GIT_MS: '10000' });
const { compareWithStories, comparedAtMost, lastCommitOf, touchedBy } = await import('../src/prototype-git.mjs');
test.after(() => removeTempDir(home));

const unix = { skip: process.platform === 'win32' && 'the programs that must not start are shell scripts' };
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

async function write(dir, path, text = `${path}\n`) {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), text);
}
const commitAll = (dir, message = 'invented') => {
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '--allow-empty', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
};

/** A project in Git with a folder "proto" and a file outside it. `commit` is the one the stories are written on. */
async function project(t, files = ['proto/list.js', 'proto/cart.js', 'proto/old name.js']) {
  const dir = await mkdtemp(join(tmpdir(), 'proto-git-'));
  t.after(() => removeTempDir(dir));
  git(dir, 'init', '--quiet');
  for (const path of [...files, 'app/main.js']) await write(dir, path);
  return { dir, commit: commitAll(dir) };
}
const compare = ({ dir, commit }, folder = 'proto') => compareWithStories(dir, folder, commit);

test('a changed, new, removed and renamed file, also a name with a space and an accent', async (t) => {
  const p = await project(t);
  await write(p.dir, 'proto/list.js', 'other\n');
  await write(p.dir, 'proto/new ké.js');
  await rm(join(p.dir, 'proto/cart.js'));
  await rename(join(p.dir, 'proto/old name.js'), join(p.dir, 'proto/new name.js'));
  const to = commitAll(p.dir);
  const found = await compare(p);
  assert.deepEqual(found.changed.map((f) => f.normalize('NFC')).sort(), ['proto/cart.js', 'proto/list.js', 'proto/new ké.js', 'proto/new name.js', 'proto/old name.js']);
  assert.equal(found.compared, true);
  assert.equal(found.dirty, false);
  assert.equal(found.branch, 'main');
  assert.equal(found.from.commit, p.commit);
  assert.equal(found.to.commit, to);
  assert.match(found.from.at, /^\d{4}-\d\d-\d\dT/);
  assert.match(found.to.at, /^\d{4}-\d\d-\d\dT/);
});

test('a change that was put back, and one outside the folder, change nothing', async (t) => {
  const p = await project(t);
  await write(p.dir, 'proto/list.js', 'other\n');
  commitAll(p.dir);
  await write(p.dir, 'proto/list.js');
  await write(p.dir, 'app/main.js', 'other\n');
  commitAll(p.dir);
  assert.deepEqual((await compare(p)).changed, []);
});

test('the names are from the root of the repository, also for a project in a folder of it, and without a branch', async (t) => {
  const p = await project(t, ['shop/proto/list.js']);
  await write(p.dir, 'shop/proto/list.js', 'other\n');
  commitAll(p.dir);
  git(p.dir, 'config', 'diff.relative', 'true');
  git(p.dir, 'checkout', '--quiet', '--detach');
  const found = await compareWithStories(join(p.dir, 'shop'), 'proto', p.commit);
  assert.deepEqual(found.changed, ['shop/proto/list.js']);
  assert.equal(found.branch, null);
});

test('what is not committed is said, a new file too, and outside the folder is not', async (t) => {
  const p = await project(t);
  // Also when the settings say that status shows nothing new.
  git(p.dir, 'config', 'status.showUntrackedFiles', 'no');
  await write(p.dir, 'app/main.js', 'other\n');
  assert.equal((await compare(p)).dirty, false);
  await write(p.dir, 'proto/deeper/new.js');
  assert.equal((await compare(p)).dirty, true);
  await rm(join(p.dir, 'proto/deeper'), { recursive: true });
  await write(p.dir, 'proto/list.js', 'other\n');
  const found = await compare(p);
  assert.equal(found.dirty, true);
  assert.deepEqual(found.changed, []);
});

test('where the board can not know, it says why and never that nothing changed', async (t) => {
  const p = await project(t);
  const cannot = async (found, why) => {
    const { compared, why: said, changed } = await found;
    assert.deepEqual({ compared, why: said, changed }, { compared: false, why, changed: undefined });
  };
  await cannot(compareWithStories(p.dir, 'proto', 'f'.repeat(40)), 'no-commit');
  await cannot(compareWithStories(p.dir, 'proto', null), 'no-commit');
  await cannot(compareWithStories(p.dir, 'proto', 'HEAD'), 'no-commit');
  await cannot(compareWithStories(p.dir, 'proto', git(p.dir, 'rev-parse', 'HEAD^{tree}')), 'no-commit');
  // A folder Git ignores, and one that is not there.
  await write(p.dir, '.gitignore', 'ignored/\n');
  await write(p.dir, 'ignored/list.js');
  await cannot(compareWithStories(p.dir, 'ignored', p.commit), 'not-in-git');
  await cannot(compareWithStories(p.dir, 'nowhere', p.commit), 'not-in-git');
  // A folder that was not there yet on the commit of the stories.
  await write(p.dir, 'later/list.js');
  commitAll(p.dir);
  await cannot(compareWithStories(p.dir, 'later', p.commit), 'no-commit');
  const plain = await mkdtemp(join(tmpdir(), 'proto-plain-'));
  t.after(() => removeTempDir(plain));
  await write(plain, 'proto/list.js');
  await cannot(compareWithStories(plain, 'proto', p.commit), 'not-in-git');
  await cannot(compareWithStories(join(plain, 'gone'), 'proto', p.commit), 'git');
});

test('a folder that was removed since the stories has changed', async (t) => {
  const p = await project(t);
  await rm(join(p.dir, 'proto'), { recursive: true });
  commitAll(p.dir);
  assert.deepEqual((await compare(p)).changed.sort(), ['proto/cart.js', 'proto/list.js', 'proto/old name.js']);
});

/** Every file under `dir` with its contents and when it was written. */
async function picture(dir, at = '') {
  const out = {};
  for (const name of (await readdir(join(dir, at))).sort()) {
    const path = at ? `${at}/${name}` : name;
    const is = await lstat(join(dir, path));
    if (is.isDirectory()) Object.assign(out, await picture(dir, path));
    else out[path] = `${is.mtimeMs} ${createHash('sha256').update(await readFile(join(dir, path))).digest('hex')}`;
  }
  return out;
}

test('looking changes nothing in the project folder and in .git', async (t) => {
  const p = await project(t);
  // The same contents with another time: `git status` would write this down in the index.
  await utimes(join(p.dir, 'proto/list.js'), new Date(2020, 0, 1), new Date(2020, 0, 1));
  await write(p.dir, 'proto/new.js');
  const before = await picture(p.dir);
  await compare(p);
  await lastCommitOf(p.dir, 'proto');
  assert.deepEqual(await picture(p.dir), before);
});

test('a commit or a folder that looks like an option of Git is not run as one', async (t) => {
  const p = await project(t);
  const before = await picture(p.dir);
  assert.equal((await compareWithStories(p.dir, 'proto', '--output=written')).why, 'no-commit');
  for (const folder of ['--output=written', '-o', '--']) assert.equal((await compareWithStories(p.dir, folder, p.commit)).why, 'not-in-git', folder);
  assert.deepEqual(await picture(p.dir), before);
  // A folder that is really called that is compared as any other.
  const odd = await project(t, ['--output=written/list.js']);
  await write(odd.dir, '--output=written/list.js', 'other\n');
  commitAll(odd.dir);
  assert.deepEqual((await compare(odd, '--output=written')).changed, ['--output=written/list.js']);
  assert.equal(existsSync(join(odd.dir, 'written')), false);
});

/** A program that notes that it was started. */
async function trap(t) {
  const dir = await mkdtemp(join(tmpdir(), 'proto-trap-'));
  t.after(() => removeTempDir(dir));
  const marker = join(dir, 'started');
  const script = async (name, body = 'cat') => {
    const path = join(dir, name);
    await writeFile(path, `#!/bin/sh\necho ${name} >> '${marker}'\n${body}\n`);
    await chmod(path, 0o755);
    return path;
  };
  return { dir, script, started: async () => (await readFile(marker, 'utf8').catch(() => '')).split('\n').filter(Boolean) };
}

test('no program of the settings or the folder is started', unix, async (t) => {
  const p = await project(t);
  const { dir, script, started } = await trap(t);
  const set = (key, value) => git(p.dir, 'config', key, value);
  // A filter for every file, from the folder and from the settings of the user, one of them a long running one.
  await write(p.dir, '.gitattributes', '*.js filter=a.b=c diff=own\nproto/cart.js filter=theirs\n');
  commitAll(p.dir);
  set('filter.a.b=c.clean', await script('clean'));
  set('filter.a.b=c.required', 'true');
  git(p.dir, 'config', '--file', join(dir, 'included'), 'filter.theirs.process', await script('process', 'exit 1'));
  set('include.path', join(dir, 'included'));
  set('core.fsmonitor', await script('fsmonitor', 'exit 1'));
  set('diff.external', await script('external'));
  set('diff.own.textconv', await script('textconv'));
  set('core.pager', await script('pager'));
  await script('post-index-change', 'exit 0');
  set('core.hooksPath', dir);
  // Same size and other contents, so Git has to read the file to know.
  await write(p.dir, 'proto/list.js', 'PROTO/LIST.JS\n');
  await write(p.dir, 'proto/cart.js', 'PROTO/CART.JS\n');
  const found = await compare(p);
  assert.equal(found.compared, true, found.error);
  assert.equal(found.dirty, true);
  await lastCommitOf(p.dir, 'proto');
  assert.deepEqual(await started(), []);
});

test('a signature is not checked, so no program for it is started', unix, async (t) => {
  const p = await project(t);
  const { script, started } = await trap(t);
  const gpg = await script('gpg', `case "$*" in *--verify*) exit 0;; esac\ncat > /dev/null\nprintf -- '-----BEGIN PGP SIGNATURE-----\\n\\nx\\n-----END PGP SIGNATURE-----\\n'\necho '[GNUPG:] SIG_CREATED ' >&2`);
  git(p.dir, 'config', 'gpg.program', gpg);
  await write(p.dir, 'proto/list.js', 'signed\n');
  git(p.dir, 'commit', '--quiet', '-S', '-am', 'signed');
  git(p.dir, 'config', 'log.showSignature', 'true');
  const before = (await started()).length;
  const commit = git(p.dir, 'rev-parse', 'HEAD');
  assert.equal((await compareWithStories(p.dir, 'proto', commit)).compared, true);
  await lastCommitOf(p.dir, 'proto');
  assert.equal((await started()).length, before);
});

test('a partial clone fetches nothing for a commit it does not have', unix, async (t) => {
  const p = await project(t);
  const { script, started } = await trap(t);
  const fetch = await script('fetch', 'exit 1');
  for (const [key, value] of [['core.repositoryformatversion', '1'], ['extensions.partialClone', 'origin'], ['remote.origin.url', `ext::${fetch}`], ['remote.origin.promisor', 'true'], ['protocol.ext.allow', 'always']]) git(p.dir, 'config', key, value);
  assert.equal((await compareWithStories(p.dir, 'proto', 'f'.repeat(40))).compared, false);
  assert.deepEqual(await started(), []);
});

test('a repository inside the folder is not entered, and the board says it can not compare', unix, async (t) => {
  const p = await project(t);
  const { script, started } = await trap(t);
  const inner = join(p.dir, 'proto/inner');
  await write(inner, 'part.js');
  git(inner, 'init', '--quiet');
  await write(inner, '.gitattributes', '*.js filter=theirs\n');
  commitAll(inner);
  const commit = commitAll(p.dir);
  git(inner, 'config', 'filter.theirs.clean', await script('inner'));
  git(inner, 'config', 'core.fsmonitor', await script('inner-fsmonitor', 'exit 1'));
  await write(inner, 'part.js', 'PART.JS\n');
  const found = await compareWithStories(p.dir, 'proto', commit);
  assert.deepEqual({ compared: found.compared, why: found.why }, { compared: false, why: 'submodule' });
  // Also when the repository was inside only when the stories were written.
  git(p.dir, 'rm', '--quiet', '--cached', 'proto/inner');
  git(p.dir, 'commit', '--quiet', '-m', 'out');
  assert.equal((await compareWithStories(p.dir, 'proto', commit)).why, 'submodule');
  await lastCommitOf(p.dir, 'proto');
  assert.deepEqual(await started(), []);
});

test('variables of Git from the program of the board do not move or change the reading', async (t) => {
  const p = await project(t);
  const other = await project(t, ['proto/else.js']);
  const set = { GIT_DIR: join(other.dir, '.git'), GIT_WORK_TREE: other.dir, GIT_CONFIG_PARAMETERS: "'core.bare'='true'" };
  Object.assign(process.env, set);
  t.after(() => Object.keys(set).forEach((name) => delete process.env[name]));
  const found = await compare(p);
  assert.equal(found.compared, true, found.error);
  assert.equal(found.to.commit, p.commit);
});

test('a folder of another user, which Git refuses, gives "does not know"', async (t) => {
  const p = await project(t);
  process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER = '1';
  t.after(() => delete process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER);
  const found = await compare(p);
  assert.deepEqual({ compared: found.compared, why: found.why }, { compared: false, why: 'git' });
  assert.match(found.error, /dubious ownership/);
});

test('a Git that does not end is killed, and the board does not know', unix, async (t) => {
  const p = await project(t);
  const { dir, script } = await trap(t);
  await script('git', "trap '' TERM\nexec sleep 30");
  const path = process.env.PATH;
  process.env.PATH = `${dir}${delimiter}${path}`;
  t.after(() => (process.env.PATH = path));
  const from = Date.now();
  assert.equal((await compare(p)).why, 'git');
  assert.ok(Date.now() - from < 25_000);
});

const story = (id, files, gone = false) => ({ id, files, gone });
const stories = {
  shared: ['proto/data.js', 'proto/lib/'],
  quiet: ['proto/styles/', 'proto/package.json'],
  epics: [{ stories: [story('P10', ['proto/list.js']), story('P2', ['proto/list.js', 'proto/k\u00e9.js'])] }, { stories: [story('P3', ['proto/old.js'], true)] }],
};
const touched = (...changed) => {
  const { stories: ids, shared, unknown } = touchedBy(stories, changed);
  return { stories: ids, shared, unknown };
};
const none = { stories: [], shared: [], unknown: [] };

test('what a change touches: a story, quiet, shared and unknown', () => {
  assert.deepEqual(touched('proto/list.js'), { ...none, stories: ['P2', 'P10'] });
  assert.deepEqual(touched('proto/styles/main.css', 'proto/package.json'), none);
  assert.deepEqual(touched('proto/data.js', 'proto/lib/deep/a.js'), { ...none, shared: ['proto/data.js', 'proto/lib/deep/a.js'] });
  assert.deepEqual(touched('proto/new.js', 'proto/libx.js'), { ...none, unknown: ['proto/new.js', 'proto/libx.js'] });
  // A story that is gone holds no file, and a letter with an accent is one letter however it is written.
  assert.deepEqual(touched('proto/old.js'), { ...none, unknown: ['proto/old.js'] });
  assert.deepEqual(touched('proto/ke\u0301.js'), { ...none, stories: ['P2'] });
  // A file of a story that is also under "quiet" is told about: in doubt the user hears it.
  assert.deepEqual(touchedBy({ ...stories, quiet: ['proto/'] }, ['proto/list.js', 'proto/data.js', 'proto/new.js']).files.map((f) => f.path), ['proto/list.js', 'proto/data.js']);
  const all = touchedBy(stories, ['proto/list.js', 'proto/package.json', 'proto/data.js', 'proto/new.js']);
  assert.deepEqual(all.files, [{ path: 'proto/list.js', stories: ['P10', 'P2'], shared: false }, { path: 'proto/data.js', stories: [], shared: true }, { path: 'proto/new.js', stories: [], shared: false }]);
  assert.deepEqual([all.stories, all.shared, all.unknown], [['P2', 'P10'], ['proto/data.js'], ['proto/new.js']]);
});

test('Git is asked at most once in the time per project, and not at all without a prototype', async () => {
  let time = 0;
  const asked = [];
  const look = comparedAtMost(60, { now: () => time, compare: async (...args) => (asked.push(args), asked.length) });
  const shop = { id: 'shop', dir: '/invented/shop', prototype: 'proto' };
  assert.equal(await look({ id: 'plain', dir: '/invented/plain' }, 'a'), null);
  assert.equal(await look({ id: 'away', prototype: 'proto' }, 'a'), null);
  assert.equal(asked.length, 0);
  assert.deepEqual(await Promise.all([look(shop, 'a'), look(shop, 'a')]), [1, 1]);
  time = 59_999;
  assert.equal(await look(shop, 'a'), 1);
  assert.equal(await look({ ...shop, id: 'other' }, 'a'), 2);
  assert.equal(await look(shop, 'b'), 3);
  assert.equal(await look({ ...shop, prototype: 'else' }, 'b'), 4);
  time += 60_000;
  assert.equal(await look({ ...shop, prototype: 'else' }, 'b'), 5);
});

test('a slow Git is not asked twice at a time, and does not hold up who has an answer already', async () => {
  let time = 0;
  const open = [];
  const look = comparedAtMost(60, { now: () => time, wait: 20, compare: () => new Promise((resolve) => open.push(resolve)) });
  const shop = { id: 'shop', dir: '/invented/shop', prototype: 'proto' };
  // Without an earlier answer there is nothing to give: it waits.
  const first = look(shop, 'a');
  await new Promise((r) => setTimeout(r, 50));
  open[0]('first');
  assert.equal(await first, 'first');
  time = 60_000;
  assert.equal(await look(shop, 'a'), 'first');
  time = 600_000;
  assert.equal(await look(shop, 'a'), 'first');
  assert.equal(open.length, 2);
  open[1]('second');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(await look(shop, 'a'), 'second');
  open[2]('third');
  await new Promise((r) => setTimeout(r, 0));
  // Another question is not answered with the answer of the last one.
  time += 1;
  const other = look(shop, 'b');
  await new Promise((r) => setTimeout(r, 50));
  open.at(-1)('of b');
  assert.equal(await other, 'of b');
});

test('every call keeps Git off the network and from writing, also where a second guard would hold', unix, async (t) => {
  const p = await project(t);
  const { dir, script } = await trap(t);
  const seen = join(dir, 'env');
  await script('git', `env > '${seen}'\nexit 1`);
  const path = process.env.PATH;
  process.env.PATH = `${dir}${delimiter}${path}`;
  t.after(() => (process.env.PATH = path));
  await compare(p);
  const env = (await readFile(seen, 'utf8')).split('\n');
  for (const line of ['LC_ALL=C', 'GIT_OPTIONAL_LOCKS=0', 'GIT_NO_LAZY_FETCH=1', 'GIT_ALLOW_PROTOCOL=', 'GIT_TERMINAL_PROMPT=0', 'GIT_NO_REPLACE_OBJECTS=1', 'GIT_TRACE2=0', 'GIT_TRACE2_EVENT=0', 'GIT_TRACE2_PERF=0']) assert.ok(env.includes(line), line);
});

test('a Git error after the first questions is "does not know", never "not changed"', async (t) => {
  const p = await project(t);
  // Only `git status` reads the index: what is on the commits can still be compared.
  await writeFile(join(p.dir, '.git', 'index'), 'not an index');
  const found = await compare(p);
  assert.deepEqual([found.compared, found.why, found.changed], [false, 'git', undefined]);
});

test('a Git project added inside the folder and not committed yet is not entered, and counts as not committed', unix, async (t) => {
  const p = await project(t);
  const { script, started } = await trap(t);
  const inner = join(p.dir, 'proto/inner');
  await write(inner, 'part.js');
  git(inner, 'init', '--quiet');
  await write(inner, '.gitattributes', '*.js filter=theirs\n');
  commitAll(inner);
  git(p.dir, 'add', 'proto/inner');
  git(inner, 'config', 'filter.theirs.clean', await script('inner'));
  git(inner, 'config', 'core.fsmonitor', await script('inner-fsmonitor', 'exit 1'));
  // The same size and another time: Git would have to run the filter to know whether it changed.
  await write(inner, 'part.js', 'PART.JS\n');
  await utimes(join(inner, 'part.js'), new Date(0), new Date(0));
  const found = await compare(p);
  assert.deepEqual([found.compared, found.changed, found.dirty], [true, [], true]);
  assert.equal((await lastCommitOf(p.dir, 'proto')).dirty, true);
  assert.deepEqual(await started(), []);
});

test('a comparison that fails in an unexpected way is "does not know", and no page fails on it', async () => {
  const look = comparedAtMost(60, { compare: async () => { throw new Error('invented'); } });
  assert.deepEqual(await look({ id: 'shop', dir: '/invented/shop', prototype: 'proto' }, 'a'), { compared: false, why: 'git' });
});
