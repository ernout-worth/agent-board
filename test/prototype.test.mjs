// The stories of a prototype and `team.mjs check-prototype`. Everything here is invented.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { changeOf, checkStories, portsOf, prototypeView, readPrototype, readStories, storiesDir, storiesJob, storiesOfTicket, storiesProblems, storyState } from '../src/prototype.mjs';
import { lookInGit } from '../src/prototype-git.mjs';
import { fakeGh, issue, pull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const run = promisify(execFile);
const source = new URL('..', import.meta.url);
const template = JSON.parse(await readFile(new URL('team/templates/prototype-stories.json', source), 'utf8'));

/** What goes with the template: the files on its commit, the map and the tickets. */
const context = {
  name: '2.json',
  folder: 'prototype',
  files: ['prototype/data.js', 'prototype/orders/list.html', 'prototype/orders/new.html', 'prototype/orders/new.js', 'prototype/package.json', 'prototype/styles/a.css'],
  earlier: ['P1', 'P2'],
  parts: ['Shop'],
  issues: [12],
};
const problems = (data, over = {}) => storiesProblems(data, { ...context, ...over });
const changed = (change) => {
  const data = structuredClone(template);
  change(data, data.epics[0].stories, data.start);
  return data;
};
/** Exactly one line, and it says this. */
const one = (change, pattern, over) => {
  const found = problems(changed(change), over);
  assert.equal(found.length, 1, `${pattern}: ${JSON.stringify(found)}`);
  assert.match(found[0], pattern);
};

test('the template has nothing wrong, also without anything to compare with', () => {
  assert.deepEqual(problems(template), []);
  assert.deepEqual(storiesProblems(template), []);
});

test('the form is fixed: every field is there, no other one, and each of its kind', () => {
  assert.deepEqual(storiesProblems([], { name: '2.json' }), ['2.json: must be an object']);
  one((d) => { delete d.quiet; d.shared.push('prototype/package.json', 'prototype/styles/'); }, /^2\.json: "quiet" is missing/);
  one((d) => { d.url = 'http://localhost:4400'; }, /^2\.json: there is no field "url"/);
  one((d) => { d.commit = 'abc123'; }, /^2\.json: "commit" must be a full commit/);
  one((d) => { d.createdAt = 'today'; }, /^2\.json: "createdAt"/);
  one((d) => { d.model = ' '; }, /^2\.json: "model"/);
  one((d) => { d.note = null; }, /^2\.json: "note"/);
  one((d) => { d.epics[0].about = 'One.\nTwo.'; }, /^2\.json, epic 1: "about" must be one line/);
  one((d) => { d.epics[0].extra = 1; }, /^2\.json, epic 1: there is no field "extra"/);
  one((d, s) => { delete s[1].where; }, /^Story P2: "where" is missing/);
  one((d, s) => { s[0].screen = 'x'; }, /^Story P1: there is no field "screen"/);
  one((d, s) => { delete s[0].product.note; s[0].product.state = 'none'; }, /^Story P1, product: "note" is missing/);
  one((d, s) => { s[0].product.state = 'some'; }, /^Story P1, product: "state" must be none, part, all/);
  one((d, s) => { s[1].product.tickets = ['12']; }, /^Story P2, product: "tickets" must be a list of issue numbers/);
  one((d, s) => { s[1].gone = 'no'; }, /^Story P2: "gone" must be true or false/);
  one((d, s) => { s[0].part = ''; }, /^Story P1: "part"/);
});

test('an id is P1, P2 and so on, without a dash', () => {
  for (const id of ['P-1', 'P0', 'p1', 'P01', 1]) assert.ok(problems(changed((d, s) => { s[0].id = id; }), { earlier: null }).some((l) => /^2\.json, epic 1, story 1: "id" must be P1/.test(l)), String(id));
});

test('a title and the lines of "does" have a length, and no backtick', () => {
  one((d, s) => { s[0].title = 'a'.repeat(101); }, /^Story P1: "title" is 101 characters/);
  assert.deepEqual(problems(changed((d, s) => { s[0].title = 'a'.repeat(100); s[0].does = Array(8).fill('b'.repeat(200)); })), []);
  one((d, s) => { s[0].does = []; }, /^Story P1: "does" must have one to eight lines/);
  one((d, s) => { s[0].does = Array(9).fill('b'); }, /^Story P1: "does" must have one to eight lines/);
  one((d, s) => { s[0].does[1] = 'b'.repeat(201); }, /^Story P1: "does" line 2 is 201 characters/);
  one((d, s) => { s[0].does[0] = 'Run `this`.'; }, /^Story P1: "does" line 1 must be .* without a backtick/);
});

test('start: one to eight steps, a command without anything hidden, and a port that is a free number', () => {
  one((d) => { d.start.steps = []; }, /^2\.json, start: "steps" must have one to eight/);
  one((d, s, start) => { start.steps = Array(9).fill(start.steps[0]); }, /^2\.json, start: "steps" must have one to eight/);
  one((d, s, start) => { start.steps[0].text = ''; }, /^2\.json, start step 1: "text"/);
  for (const command of [
    'npm start\nrm -rf .', // a new line
    'npm start\r', // a carriage return
    'npm\tstart', // a tab
    'npm\u200Bstart', // a zero width space
    'npm start \u202Egnp.exe', // a character that turns the reading direction
    'npm start \u2067x', // an isolate
    'npm start\u2028x', // a line separator
    'npm\u00A0start', // a space that is not a space
    'npm start \u3164', // a letter that is drawn as nothing
    'npm start \uE000', // a character of private use
  ]) one((d, s, start) => { start.steps[1].command = command; }, /^2\.json, start step 2: "command" must be one line without hidden characters/);
  one((d, s, start) => { start.steps[1].command = 'a'.repeat(201); }, /^2\.json, start step 2: "command" is 201 characters/);
  one((d, s, start) => { start.steps[1].command = ''; }, /^2\.json, start step 2: "command" must be a command or null/);
  assert.deepEqual(problems(changed((d, s, start) => { start.steps[1].command = `echo "Order café" ${'a'.repeat(177)}`; })), []);
  for (const port of ['4400', 4400.5, 1023, 65536]) one((d, s, start) => { start.port = port; }, /^2\.json, start: "port" must be a whole number/);
  for (const port of [4317, 4318]) one((d, s, start) => { start.port = port; }, /is the board's or the demo's/);
  one((d, s, start) => { start.port = 5001; }, /is the board's or the demo's/, { ports: portsOf(5000) });
  for (const port of [null, 1024, 65535]) assert.deepEqual(problems(changed((d, s, start) => { start.port = port; })), []);
  one((d, s, start) => { start.url = 'http://localhost:4400/'; }, /^2\.json, start: there is no field "url"/);
});

test('an id is never there twice, never gone missing and never used again', () => {
  one((d, s) => { s[1].id = 'P1'; }, /^Story P1: this id is there twice/, { earlier: null });
  one((d, s) => { s.pop(); d.quiet.push('prototype/orders/list.html'); }, /^Story P2: it was in an earlier version and is not in 2\.json/);
  one((d, s) => { s[1].id = 'P4'; s.push({ ...s[1], id: 'P3' }); }, /^Story P3: a new id must be higher than P4/, { earlier: ['P1', 'P4'] });
});

test('every path is in the folder of the prototype and on the commit, and every file belongs somewhere', () => {
  one((d, s) => { s[0].files.push('src/order.js'); }, /^Story P1: "src\/order\.js" is not in the folder of the prototype/);
  one((d, s) => { s[0].files.push('prototype/orders/old.html'); }, /^Story P1: "prototype\/orders\/old\.html" is not there on the commit/);
  one((d) => { d.shared.push('prototype/none.js'); }, /^2\.json: "prototype\/none\.js" is not there/);
  one((d) => { d.quiet.push('prototype/none/'); }, /^2\.json: "prototype\/none\/" is not there/);
  for (const path of ['prototype/../x', '/prototype/a', 'prototype\\a', 'prototype//a', 'prototype/styles/']) {
    assert.ok(problems(changed((d, s) => { s[0].files.push(path); })).some((l) => /^Story P1: "files" line 3: .* is not a path/.test(l)), path);
  }
  one((d) => { d.shared = []; }, /^2\.json: 1 file\(s\) of the prototype belong to no story, "shared" or "quiet": prototype\/data\.js$/);
  const many = Array.from({ length: 12 }, (_, i) => `prototype/extra-${String(i).padStart(2, '0')}.js`);
  const [line] = problems(template, { files: [...context.files, ...many] });
  assert.match(line, /^2\.json: 12 file\(s\).*the first 10: prototype\/extra-00\.js/);
  assert.ok(line.endsWith('extra-09.js'), line);
});

test('"shared" and "quiet" don\'t list the whole folder of the prototype', () => {
  for (const field of ['shared', 'quiet']) one((d) => { d[field].push('prototype/'); }, new RegExp(`^2\\.json: "${field}" lists the whole folder of the prototype \\(prototype/\\)`));
});

test('a quiet file belongs to no story and not to "shared", by itself or through a folder', () => {
  one((d) => { d.quiet.push('prototype/orders/new.js'); }, /^2\.json: "prototype\/orders\/new\.js" is under "quiet" and also belongs to Story P1\./);
  one((d) => { d.quiet.push('prototype/data.js'); }, /^2\.json: "prototype\/data\.js" is under "quiet" and also belongs to "shared"\./);
  one((d) => { d.shared.push('prototype/styles/a.css'); }, /^2\.json: "prototype\/styles\/a\.css" is under "quiet" and also belongs to "shared"\./);
  one((d) => { d.shared.push('prototype/styles/'); }, /^2\.json: "prototype\/styles\/" is under "quiet" and also belongs to "shared"\./);
  // A quiet folder that holds the file of a story, and a quiet file in a folder that is shared.
  const found = problems(changed((d) => { d.quiet.push('prototype/orders/'); }));
  assert.deepEqual(found.map((l) => /"([^"]+)" is under/.exec(l)?.[1]), ['prototype/orders/new.html', 'prototype/orders/new.js', 'prototype/orders/list.html']);
  one((d, s) => { s.pop(); d.shared.push('prototype/orders/'); d.quiet.push('prototype/orders/list.html'); }, /^2\.json: "prototype\/orders\/list\.html" is under "quiet" and also belongs to "shared"/, { earlier: null });
});

test('a story that is gone keeps its place, and its files are not looked for and cover nothing', () => {
  assert.deepEqual(problems(changed((d, s) => { s[1].gone = true; s[1].files = ['prototype/removed.html']; d.quiet.push('prototype/orders/list.html'); })), []);
  one((d, s) => { s[1].gone = true; }, /belong to no story, "shared" or "quiet": prototype\/orders\/list\.html/);
});

test('what the product has is backed up, the tickets exist and the part is on the map', () => {
  one((d, s) => { s[1].product = { state: 'all', tickets: [], where: ' ', note: '' }; }, /^Story P2: the product has it all/);
  for (const product of [{ state: 'all', tickets: [12], where: '', note: '' }, { state: 'all', tickets: [], where: 'src/orders', note: '' }]) assert.deepEqual(problems(changed((d, s) => { s[1].product = product; })), []);
  one((d, s) => { s[0].product.note = ''; }, /^Story P1: the product has part of it/);
  one((d, s) => { s[0].product.tickets = [12, 99]; }, /^Story P1: there is no ticket #99/);
  one((d, s) => { s[0].part = 'Warehouse'; }, /^Story P1: there is no part "Warehouse" on the map/);
});

// ---------- with a real repository in Git ----------

let base;
let project;
let commit;
const git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: join(base, 'no-config'), GIT_CONFIG_NOSYSTEM: '1' } });
const put = async (path, text = 'x') => {
  await mkdir(join(project, path, '..'), { recursive: true });
  await writeFile(join(project, path), text);
};
/** Runs `check` while the object with this id is unreadable for Git. */
async function damaged(id, check) {
  const file = join(project, '.git', 'objects', id.slice(0, 2), id.slice(2));
  const whole = await readFile(file);
  await chmod(file, 0o644);
  await writeFile(file, 'damaged');
  try {
    await check();
  } finally {
    await writeFile(file, whole);
  }
}
before(async () => {
  base = await mkdtemp(join(tmpdir(), 'prototype-'));
  project = join(base, 'shop');
  for (const file of context.files) await put(file);
  await put('prototype/Order café.html');
  await put('src/app.js');
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-q', '-m', 'invented');
  commit = git('rev-parse', 'HEAD').trim();
});
after(() => removeTempDir(base));

test('Git says what is in the folder on a commit, with spaces and accents as they are', async () => {
  const found = await lookInGit(project, 'prototype', commit);
  assert.equal(found.tracked, true);
  assert.equal(found.prefix, 'prototype');
  assert.deepEqual(found.files.map((f) => f.normalize('NFC')).sort(), ['prototype/Order café.html', ...context.files].sort());
  assert.equal((await lookInGit(project, 'prototype', 'f'.repeat(40))).files, null);
  assert.equal((await lookInGit(base, 'shop', null)).tracked, false);
  assert.match((await lookInGit(join(base, 'nowhere'), 'prototype', null)).failed, /./);
  // The id of a tree is not a commit; an error of Git on the way is not "not there".
  const tree = git('rev-parse', 'HEAD^{tree}').trim();
  assert.equal((await lookInGit(project, 'prototype', tree)).files, null);
  for (const object of [tree, commit]) {
    await damaged(object, async () => {
      const broken = await lookInGit(project, 'prototype', commit);
      assert.match(broken.failed, /./);
      assert.equal(broken.files, undefined);
    });
  }
});

/** A small repository of its own, with one commit unless `empty`; `at` runs Git in it. */
async function repository(t, { empty = false, files = ['proto/a.js'] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'prototype-git-'));
  t.after(() => removeTempDir(dir));
  const at = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: join(dir, 'no-config'), GIT_CONFIG_NOSYSTEM: '1' } }).trim();
  at('init', '-q');
  for (const file of files) {
    await mkdir(join(dir, file, '..'), { recursive: true });
    await writeFile(join(dir, file), 'x');
  }
  if (empty) return { dir, at };
  at('--literal-pathspecs', 'add', '.');
  at('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-q', '-m', 'invented');
  return { dir, at, commit: at('rev-parse', 'HEAD'), branch: at('symbolic-ref', 'HEAD') };
}
const couldNotLook = async (dir, commit, reason) => {
  const found = await lookInGit(dir, 'proto', commit);
  assert.match(found.failed ?? '', reason);
  assert.deepEqual([found.tracked, found.files], [undefined, undefined]);
};

test('a branch without its commit is "could not look", with or without a commit to look for', async (t) => {
  const empty = await repository(t);
  await writeFile(join(empty.dir, '.git', empty.branch), '');
  const missing = await repository(t);
  await rm(join(missing.dir, '.git', 'objects', missing.commit.slice(0, 2), missing.commit.slice(2)));
  for (const commit of [null, empty.commit]) await couldNotLook(empty.dir, commit, /appears to be broken/);
  for (const commit of [null, missing.commit]) await couldNotLook(missing.dir, commit, /bad object HEAD/);
});

test('a damaged pack index is "could not look", also for a commit while HEAD can be read', async (t) => {
  const { dir, at, commit, branch } = await repository(t);
  at('-c', 'gc.writeCommitGraph=false', 'gc', '-q');
  const pack = join(dir, '.git', 'objects', 'pack');
  const damage = async () => {
    for (const name of (await readdir(pack)).filter((n) => n.endsWith('.idx'))) {
      await chmod(join(pack, name), 0o644);
      await writeFile(join(pack, name), 'broken');
    }
  };
  await damage();
  for (const c of [null, commit]) await couldNotLook(dir, c, /\.idx/);
  // HEAD on a branch without a commit: then only the look for the commit meets the damage, and exit 1 is not "no".
  at('symbolic-ref', 'HEAD', `${branch}-new`);
  await couldNotLook(dir, commit, /\.idx/);
});

test('a .git folder that Git does not recognise is "could not look", also inside another repository', async (t) => {
  const outer = await repository(t, { files: ['shop/proto/a.js'] });
  const { dir } = await repository(t);
  await writeFile(join(dir, '.git', 'HEAD'), '');
  await couldNotLook(dir, null, /there is a \.git in .* that Git does not recognise/);
  // Git passes over the empty one and answers from the repository around it, or from below its own folder.
  await mkdir(join(outer.dir, 'shop', '.git'));
  await couldNotLook(join(outer.dir, 'shop'), outer.commit, /does not recognise/);
  // With the path from the folder that holds that .git, so the paths of the stories are compared with the right one.
  await mkdir(join(dir, 'shop'));
  assert.equal((await lookInGit(join(dir, 'shop'), 'proto', null)).prefix, 'shop/proto');
});

test('a repository without a commit and a folder outside Git are not an error', async (t) => {
  const { dir } = await repository(t, { empty: true });
  assert.deepEqual(await lookInGit(dir, 'proto', null), { prefix: 'proto', tracked: false, files: null });
  assert.deepEqual(await lookInGit(dir, 'proto', 'f'.repeat(40)), { prefix: 'proto', tracked: false, files: null });
  const loose = await mkdtemp(join(tmpdir(), 'prototype-loose-'));
  t.after(() => removeTempDir(loose));
  assert.deepEqual(await lookInGit(loose, 'proto', null), { prefix: 'proto', tracked: false, files: null });
});

// A name that starts with ":" is a pattern to Git. Windows has no such names.
test('a folder whose name Git could read as a pattern is read as a name', { skip: process.platform === 'win32' }, async (t) => {
  const { dir, at } = await repository(t, { files: [':proto/a.js', 'keep'] });
  const commit = at('rev-parse', 'HEAD');
  assert.deepEqual(await lookInGit(dir, ':proto', commit), { prefix: ':proto', tracked: true, files: [':proto/a.js'] });
});

test('`team.mjs prototype` and `check-prototype` from the command line', async (t) => {
  const here = await mkdtemp(join(tmpdir(), 'prototype-cli-'));
  t.after(() => removeTempDir(here));
  for (const path of ['team.mjs', 'src', 'public', 'package.json']) await cp(new URL(path, source), join(here, path), { recursive: true });
  const config = { port: 5000, refreshSeconds: 45, own: { kept: true }, projects: [
    { id: 'shop', code: 'S2AB', name: 'Shop', repo: 'example/shop', dir: project, designs: 'ux' },
    { id: 'idea', code: 'I2AB', name: 'Idea' },
  ] };
  await writeFile(join(here, 'config.json'), JSON.stringify(config));
  const gh = await fakeGh({ isPrivate: true });
  t.after(() => removeTempDir(gh.bin));
  const team = (args, path = gh.path) => run(process.execPath, ['team.mjs', ...args], { cwd: here, env: { ...process.env, PATH: path } });
  const saved = async () => JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
  const refused = (args, pattern) => assert.rejects(team(args), (e) => (assert.match(e.stderr, pattern), true));

  await refused(['check-prototype', 'shop'], /has no folder for a prototype/);
  assert.match((await team(['prototype', 'S2AB', './prototype/'])).stdout, /is in "prototype"/);
  assert.deepEqual(await saved(), { ...config, projects: [{ ...config.projects[0], prototype: 'prototype' }, config.projects[1]] });
  await refused(['prototype', 'shop', '..'], /There is no folder "\.\."/);
  await refused(['prototype', 'shop', 'prototype/../..'], /There is no folder/);
  await refused(['prototype', 'shop', '.'], /There is no folder/);
  await refused(['prototype', 'shop', base], /There is no folder/);
  await refused(['prototype', 'shop', 'none-such'], /There is no folder "none-such" in Shop/);
  await refused(['prototype', 'shop', 'prototype/data.js'], /There is no folder/);
  await refused(['prototype', 'idea', 'prototype'], /Idea has no folder on this computer/);
  await refused(['prototype', 'shop'], /Use: node team\.mjs prototype/);
  assert.equal((await saved()).projects[0].prototype, 'prototype');
  await refused(['check-prototype', 'shop'], /has no stories yet/);

  const dir = join(here, 'data', 'shop', 'prototype', 'stories');
  await mkdir(dir, { recursive: true });
  const good = structuredClone(template);
  good.commit = commit;
  good.quiet.push('prototype/Order café.html');
  const save = (n, data) => writeFile(join(dir, `${n}.json`), typeof data === 'string' ? data : JSON.stringify(data));
  await writeFile(join(here, 'data', 'shop', 'map.md'), '# Parts\n\n## Shop\nThe shop.\n- place: middle\n');

  // The fake gh has no tickets and no map: the draft on this computer is the map.
  await save(1, { ...good, epics: [{ ...good.epics[0], stories: good.epics[0].stories.map((s) => ({ ...s, product: { ...s.product, tickets: [] } })) }] });
  assert.equal((await team(['check-prototype', 'shop'])).stdout.trim(), 'The stories in 1.json are right.');

  // A ticket that is not there, a file that belongs nowhere and an id that went missing, in the newest version.
  const second = structuredClone(good);
  second.quiet.pop();
  second.epics[0].stories.pop();
  second.quiet.push('prototype/orders/list.html');
  await save(2, second);
  await assert.rejects(team(['check-prototype', 'shop']), (e) => {
    assert.equal(e.code, 1);
    assert.match(e.stderr, /The stories in 2\.json are not right yet:\n/);
    assert.match(e.stderr, /^- Story P2: it was in an earlier version/m);
    assert.match(e.stderr, /^- 2\.json: 1 file\(s\).*prototype\/Order café\.html/m);
    assert.match(e.stderr, /^- Story P1: there is no ticket #12/m);
    return true;
  });
  // A file that is named is checked: 1.json against what came before it, which is nothing.
  assert.match((await team(['check-prototype', 'shop', join(dir, '1.json')])).stdout, /1\.json are right/);

  // An older file is compared with what came before it, not with what came after: a later id is not missing from it.
  const later = structuredClone(good);
  later.epics[0].stories.push({ ...later.epics[0].stories[1], id: 'P3' });
  await save(2, later);
  assert.match((await team(['check-prototype', 'shop', join(dir, '1.json')])).stdout, /1\.json are right/);

  // GitHub can't be read: what was not looked at is said, and the rest is checked.
  const noGh = await mkdtemp(join(tmpdir(), 'no-gh-'));
  t.after(() => removeTempDir(noGh));
  await writeFile(join(noGh, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  await save(2, good);
  const out = (await team(['check-prototype', 'shop'], `${noGh}:${process.env.PATH}`)).stdout;
  assert.match(out, /2\.json are right\.\nNot checked: the tickets: GitHub can't be read/);

  await save(3, { ...good, commit: null });
  await refused(['check-prototype', 'shop'], /3\.json: "commit" is null, but the folder of the prototype is in Git/);
  // A commit in the wrong form is one mistake: it is not also said to be null.
  await save(3, { ...good, commit: 'abc' });
  await assert.rejects(team(['check-prototype', 'shop']), (e) => (assert.match(e.stderr, /3\.json: "commit" must be a full commit/), assert.doesNotMatch(e.stderr, /"commit" is null/), true));
  await save(3, { ...good, commit: 'f'.repeat(40) });
  await refused(['check-prototype', 'shop'], /commit f{40} is not in Git/);
  await save(3, '{ not json');
  await refused(['check-prototype', 'shop'], /3\.json of Shop is not readable/);
  // A draft outside the folder is compared with every version.
  await writeFile(join(here, 'draft.json'), JSON.stringify(second));
  await refused(['check-prototype', 'shop', 'draft.json'], /Story P2: it was in an earlier version and is not in draft\.json[\s\S]*Not checked: the ids of 3\.json/);

  // GitHub can't give the map: the draft on this computer does not stand in for it, and the rest is still checked.
  await rm(join(here, 'draft.json'));
  await save(3, good);
  await writeFile(join(here, 'data', 'shop', 'map.md'), '# Parts\n\n## Till\nAn old draft, without the part of the stories.\n- place: middle\n');
  await assert.rejects(team(['check-prototype', 'shop']), (e) => (assert.match(e.stderr, /there is no part "Shop" on the map/), true));
  const down = await fakeGh({ isPrivate: true, map: 'HTTP 502' });
  t.after(() => removeTempDir(down.bin));
  const unread = await team(['check-prototype', 'shop'], down.path).catch((e) => e);
  assert.match(unread.stderr, /Story P1: there is no ticket #12[\s\S]*Not checked: the parts: Couldn’t read docs\/map\.md on GitHub: gh: invented \(HTTP 502\)\./);
  assert.doesNotMatch(unread.stderr, /there is no part/);

  // Git gives an error: that is said, and not that something is not in Git.
  const tree = git('rev-parse', 'HEAD^{tree}').trim();
  await damaged(tree, async () => {
    for (const data of [good, { ...good, commit: null }]) {
      await save(3, data);
      const found = await team(['check-prototype', 'shop'], down.path).catch((e) => e);
      const said = `${found.stdout}${found.stderr}`;
      assert.match(said, /Not checked: which files there are: Git can't be asked \(/);
      assert.doesNotMatch(said, /not in Git/);
    }
  });

  // A project that is a folder inside its repository: the stories name their files from the root of the repository.
  await rm(dir, { recursive: true });
  await mkdir(dir);
  await rm(join(here, 'data', 'shop', 'map.md'));
  const nested = { ...config, projects: [{ ...config.projects[0], dir: join(project, 'prototype'), prototype: 'styles' }] };
  await writeFile(join(here, 'config.json'), JSON.stringify(nested));
  const styles = { ...good, epics: [], shared: [], quiet: ['prototype/styles/a.css'] };
  await save(1, styles);
  assert.equal((await team(['check-prototype', 'shop'])).stdout.trim(), 'The stories in 1.json are right.');
  // There is no map, not on GitHub and no draft: that is said.
  await save(1, { ...good, shared: [], quiet: ['prototype/styles/a.css'], epics: [{ ...good.epics[0], stories: [{ ...good.epics[0].stories[0], files: [], product: { state: 'none', tickets: [], where: '', note: '' } }] }] });
  assert.match((await team(['check-prototype', 'shop']).catch((e) => e)).stdout, /Not checked: the parts: there is no map\./);
  await writeFile(join(here, 'config.json'), JSON.stringify(config));
  await team(['prototype', 'shop', 'prototype']);

  // A folder that is not in Git.
  await mkdir(join(project, 'loose'));
  await team(['prototype', 'shop', 'loose']);
  const loose = { ...good, commit: null, shared: [], quiet: [], epics: [] };
  await rm(dir, { recursive: true });
  await mkdir(dir);
  await save(1, loose);
  assert.match((await team(['check-prototype', 'shop'])).stdout, /right\.\nNot checked: whether the paths are there and every file belongs somewhere: the folder is not in Git\./);

  await team(['prototype', 'shop', 'none']);
  assert.deepEqual(await saved(), config);
});

test('readStories gives the newest version that is right of form', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'prototype-read-'));
  t.after(() => removeTempDir(root));
  assert.equal(await readStories(root, 'shop'), null);
  const dir = join(root, 'data', 'shop', 'prototype', 'stories');
  await mkdir(dir, { recursive: true });
  assert.equal(await readStories(root, 'shop'), null);
  const version = (note) => JSON.stringify({ ...template, note });
  await writeFile(join(dir, '2.json'), version('two'));
  await writeFile(join(dir, '10.json'), version('ten'));
  await writeFile(join(dir, 'draft.json'), version('draft'));
  assert.deepEqual(await readStories(root, 'shop'), { n: 10, stories: { ...template, note: 'ten' }, note: null });

  await writeFile(join(dir, '11.json'), '{ half');
  let read = await readStories(root, 'shop');
  assert.deepEqual([read.n, read.stories.note, read.note], [10, 'ten', '11.json is not right, so these are the stories of 10.json.']);
  await writeFile(join(dir, '11.json'), JSON.stringify({ ...template, model: '' }));
  assert.equal((await readStories(root, 'shop')).n, 10);
  // The board's own port, from config.json, is no port of a prototype.
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 4400 }));
  read = await readStories(root, 'shop');
  assert.deepEqual([read.n, read.stories], [null, null]);
  assert.match(read.note, /No version of the stories is right: check 11\.json/);
});

/* How far a story is, for the tab Prototype. */

const story = (product = {}, more = {}) => ({ id: 'P1', title: 'Make an order', does: ['You add products.'], where: 'Orders', files: ['prototype/a.html'], part: 'Shop', product: { state: 'none', tickets: [], where: '', note: '', ...product }, gone: false, ...more });
// As the board reads an issue: the labels and the sub-issues are lists.
const ticket = (number, more = {}) => issue(number, { labels: [], subIssues: [], ...more });
const names = (number, more = {}) => ticket(number, { body: '**Prototype:** P1', ...more });
const closed = { state: 'CLOSED', stateReason: 'COMPLETED' };
const notPlanned = { state: 'CLOSED', stateReason: 'NOT_PLANNED' };
const stands = (s, issues) => storyState(s, issues).state;

test('the line "**Prototype:**" counts only at the start of a line, and not what stands between backticks', () => {
  assert.deepEqual(storiesOfTicket('Intro\r\n**Prototype:** P12, P13 and P12\nOutro'), ['P12', 'P13']);
  assert.deepEqual(storiesOfTicket('See the line **Prototype:** P12 in the text.'), []);
  assert.deepEqual(storiesOfTicket('  **Prototype:** P12'), []);
  assert.deepEqual(storiesOfTicket('**Prototype:** `P12` and P13'), ['P13']);
  assert.deepEqual(storiesOfTicket('```\n**Prototype:** P12\n```\n<!--\n**Prototype:** P13\n-->'), []);
  assert.deepEqual(storiesOfTicket('**Prototype:** P0, P-12, XP12'), []);
  assert.deepEqual(storiesOfTicket(null), []);
});

test('tickets that name the story: one open is "on the board", all done is "built"', () => {
  assert.equal(stands(story({ state: 'all', where: 'src' }), [names(1, closed), names(2)]), 'board');
  assert.equal(stands(story(), [names(1, closed), names(2, closed)]), 'built');
  // A ticket that was closed as not planned does not count: alone it leaves the word to the architect.
  assert.equal(stands(story(), [names(1, notPlanned)]), 'todo');
  assert.equal(stands(story(), [names(1, closed), names(2, notPlanned)]), 'built');
  assert.deepEqual(storyState(story(), [names(1, closed), names(2, notPlanned)]).tickets.map((t) => t.number), [1]);
  // A line that does not count leaves the story as the architect has it.
  assert.equal(stands(story(), [ticket(3, { body: 'the line **Prototype:** P1' })]), 'todo');
});

test('without a ticket that names it, what the architect saw in the product counts', () => {
  assert.equal(stands(story({ state: 'part', tickets: [5], note: 'No total.' }), [ticket(5)]), 'board');
  assert.deepEqual(storyState(story({ state: 'all', where: 'src/orders' }), []), { state: 'built', tickets: [], seen: 'src/orders', missing: null });
  // With a ticket of its own that is done, the ticket says it.
  assert.equal(storyState(story({ state: 'all', tickets: [5], where: 'src/orders' }), [ticket(5, closed)]).seen, null);
  assert.deepEqual(storyState(story({ state: 'part', note: 'No total.' }), []), { state: 'todo', tickets: [], seen: null, missing: 'No total.' });
  assert.equal(storyState(story({ state: 'none' }), []).missing, null);
  assert.equal(stands(story({ state: 'part', tickets: [5], note: 'x' }), [ticket(5, closed)]), 'todo');
});

const found = (stories, note = null) => ({ folder: 'prototype', dir: '/shop', there: true, read: { n: 2, note, stories } });
const file = () => ({
  commit: 'a'.repeat(40), createdAt: '2026-12-16T10:00:00Z', start: template.start, note: 'Mail was not seen.',
  epics: [{ name: 'Orders', about: 'Taking orders.', stories: [story({ state: 'all', where: 'src' }), story({}, { id: 'P2' }), story({}, { id: 'P3', gone: true })] }],
});

test('the view counts the built stories per epic and in all, without those that are gone', () => {
  const view = prototypeView(found(file()), { issues: [] });
  assert.deepEqual([view.built, view.total, view.epics[0].built, view.epics[0].total], [1, 2, 1, 2]);
  assert.deepEqual(view.epics[0].stories.map((s) => [s.id, s.state]), [['P1', 'built'], ['P2', 'todo']]);
  assert.deepEqual(view.gone.map((s) => s.id), ['P3']);
  assert.equal(view.unseen, 'Mail was not seen.');
  const ticket = prototypeView(found(file()), { issues: [names(7, { title: 'SH-7 · Show the total' })] }).epics[0].stories[0].tickets[0];
  assert.deepEqual(ticket, { number: 7, key: 'SH-7', name: 'Show the total', url: 'https://example.test/o/r/issues/7', open: true });
});

test('without GitHub the view says of no story how far it is, and counts nothing', () => {
  const view = prototypeView(found(file()), { issues: [], unread: true });
  assert.deepEqual([view.built, view.total, view.epics[0].built], [null, 2, null]);
  assert.deepEqual(view.epics[0].stories.map((s) => s.state), [null, null]);
});

test('a pull request says nothing about a story: only issues are looked at', () => {
  const read = found(file());
  const issues = [ticket(9)];
  const prs = [pull(10, { body: '**Prototype:** P2' })];
  assert.equal(prs.length, 1);
  assert.equal(prototypeView(read, { issues }).epics[0].stories[1].state, 'todo');
});

test('what this computer has of a prototype: its folder, whether it is there, and the stories', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'prototype-view-'));
  t.after(() => removeTempDir(root));
  const project = { id: 'shop', name: 'Shop', dir: root, prototype: 'prototype' };
  assert.equal(await readPrototype(root, { id: 'shop' }), null);
  assert.deepEqual(await readPrototype(root, project), { folder: 'prototype', dir: root, there: false, read: null, since: {} });
  await mkdir(join(root, 'prototype'), { recursive: true });
  assert.equal((await readPrototype(root, project)).there, true);
});

test('when something is missing the view says which: no prototype, no stories, no version that is right, an older one', () => {
  assert.equal(prototypeView(null), null);
  const base = { folder: 'prototype', dir: '/shop', there: false };
  const none = prototypeView({ ...base, read: null });
  assert.deepEqual(none, { ...base, unread: false, asOf: null, version: null, note: null, epics: null, gone: [], built: null, total: null });
  assert.deepEqual([prototypeView(found(file()), { asOf: 5 }).asOf, prototypeView(found(file())).version], [5, 2]);
  const broken = prototypeView({ ...base, read: { n: null, stories: null, note: 'No version is right.' } });
  assert.deepEqual([broken.note, broken.epics], ['No version is right.', null]);
  const older = prototypeView(found(file(), '3.json is not right.'));
  assert.deepEqual([older.note, older.epics.length], ['3.json is not right.', 1]);
});

test('since when a story is gone comes from the saved versions, and only when an earlier one still had it', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'prototype-gone-'));
  t.after(() => removeTempDir(root));
  const project = { id: 'shop', name: 'Shop', dir: root, prototype: 'prototype' };
  const dir = storiesDir(root, 'shop');
  await mkdir(dir, { recursive: true });
  // Version by version, whether P1, P2 and P3 are gone. P2 comes back and goes again; P3 was gone from the start.
  const versions = [[false, false, true], [true, true, true], [true, false, true], [true, true, true]];
  for (const [i, gone] of versions.entries()) {
    const data = structuredClone(template);
    const [first] = data.epics[0].stories;
    data.createdAt = `2026-12-1${i + 1}T10:00:00Z`;
    data.epics = [{ ...data.epics[0], stories: gone.map((g, at) => ({ ...structuredClone(first), id: `P${at + 1}`, gone: g })) }];
    await writeFile(join(dir, `${i + 1}.json`), JSON.stringify(data));
  }
  const found = await readPrototype(root, project);
  assert.equal(found.read.note, null);
  assert.deepEqual(found.since, { P1: '2026-12-12T10:00:00Z', P2: '2026-12-14T10:00:00Z' });
  assert.deepEqual(prototypeView(found).gone.map((s) => s.since), [found.since.P1, found.since.P2, null]);
});

test('an epic, a report and an idea are no tickets, until a report or an idea is made one', () => {
  for (const labels of [['epic'], ['feedback'], ['idea']]) {
    assert.equal(stands(story(), [names(1, { labels })]), 'todo', `${labels} open`);
    assert.equal(stands(story(), [names(1, { labels, ...closed })]), 'todo', `${labels} closed`);
    assert.equal(stands(story({ tickets: [1] }), [names(1, { labels })]), 'todo', `${labels} in product`);
  }
  for (const labels of [['feedback', 'status:ticket'], ['idea', 'status:ticket']]) assert.equal(stands(story(), [names(1, { labels })]), 'board', `${labels}`);
});

test('a ticket closed as duplicate made nothing, as one closed as not planned', () => {
  assert.equal(stands(story(), [names(1, { state: 'CLOSED', stateReason: 'DUPLICATE' })]), 'todo');
});

test('a closed ticket with a pull request that is still open is not done yet, as on Board', () => {
  const shut = names(1, closed);
  assert.equal(stands(story(), [shut]), 'built');
  assert.equal(storyState(story(), [shut], new Set([1])).state, 'board');
  assert.equal(storyState(story({ state: 'all', tickets: [2] }), [ticket(2, closed)], new Set([2])).state, 'board');
});

test('the line in the ticket template is the one the board reads, and names no story as it stands', async () => {
  const ticketTemplate = await readFile(new URL('team/templates/ticket.md', source), 'utf8');
  assert.deepEqual(storiesOfTicket(ticketTemplate), []);
  const line = /^\*\*Prototype:\*\* <[^>\n]*>$/m;
  assert.match(ticketTemplate, line);
  assert.deepEqual(storiesOfTicket(ticketTemplate.replace(line, '**Prototype:** P12, P13')), ['P12', 'P13']);
});

test('what the page gets of a change: the stories it touches, the first files and how many more (AB-117)', () => {
  const stories = template;
  assert.equal(changeOf(stories, null), null);
  assert.deepEqual(changeOf(stories, { compared: false, why: 'git', error: 'invented' }), { compared: false, why: 'git', commit: stories.commit });
  const changedFiles = Array.from({ length: 203 }, (_, i) => `prototype/invented-${i}.js`);
  const found = changeOf(stories, { compared: true, branch: 'main', from: 1, to: 2, dirty: true, changed: changedFiles });
  assert.deepEqual([found.compared, found.branch, found.from, found.to, found.dirty, found.added, found.files.length, found.more], [true, 'main', 1, 2, true, 203, 200, 3]);
});

// AB-118: what changed, per story, and what an update reads.
const changedStory = (id, more = {}) => ({ id, title: `Invented ${id}`, does: [`Does a thing of ${id}.`], where: 'Screen', files: [], part: null, product: { state: 'none', tickets: [], where: '', note: '' }, gone: false, ...more });
const versionOf = (stories, commit = 'a'.repeat(40)) => ({ commit, createdAt: '2026-01-02T00:00:00Z', model: 'm', start: { steps: [{ text: 'Start it.', command: null }], port: null, note: '' }, epics: [{ name: 'Orders', about: 'Invented.', stories }], shared: [], quiet: [], note: '' });
const line = (more = {}) => ({ in: 2, kind: 'prototype', was: ['As it was.'], now: ['As it is.'], ...more });
const against = (before, after) => storiesProblems(versionOf(after, 'b'.repeat(40)), { previous: versionOf(before), number: 2 });

test('a new version with the same stories and another commit is right', () => {
  assert.deepEqual(against([changedStory('P1')], [changedStory('P1')]), []);
  assert.deepEqual(against([changedStory('P1', { changes: [line({ in: 1 })] })], [changedStory('P1', { changes: [line({ in: 1 })] })]), []);
});

test('what does something else, or went, says so in "changes"', () => {
  const other = { does: ['Does something else.'] };
  assert.match(against([changedStory('P1')], [changedStory('P1', other)]).join(), /Story P1: "does" is different, so "changes" gets a line with "in": 2/);
  assert.match(against([changedStory('P1')], [changedStory('P1', { gone: true })]).join(), /it is gone since this version, so "changes"/);
  assert.deepEqual(against([changedStory('P1')], [changedStory('P1', { ...other, changes: [line()] })]), []);
  assert.deepEqual(against([changedStory('P1')], [changedStory('P1', { gone: true, changes: [line({ now: [] })] })]), []);
  assert.match(against([changedStory('P1')], [changedStory('P1', { ...other, changes: [line({ in: 1 })] })]).join(), /a new line of "changes" has "in": 2/);
});

test('an old line of "changes" stays as it was', () => {
  const old = [changedStory('P1', { changes: [line({ in: 1 })] })];
  for (const changes of [[], [line({ in: 1, now: ['Rewritten.'] })], [line(), line({ in: 1 })]]) {
    assert.match(against(old, [changedStory('P1', { changes })]).join(), /an earlier version is gone or different/);
  }
  assert.deepEqual(against(old, [changedStory('P1', { does: ['Else.'], changes: [line({ in: 1 }), line()] })]), []);
});

test('"was" and "now" are there, and "now" is empty only for a story that is gone since this version', () => {
  const p1 = [changedStory('P1')];
  assert.match(against(p1, [changedStory('P1', { changes: [line({ now: [] })] })]).join(), /"now" of "changes" is empty/);
  const went = [changedStory('P1', { gone: true })];
  assert.match(against(went, [changedStory('P1', { gone: true, changes: [line({ now: [] })] })]).join(), /"now" of "changes" is empty/);
  const form = (change) => storiesProblems(versionOf([changedStory('P1', { changes: [change] })])).join('; ');
  assert.match(form(line({ was: [] })), /"was" must have one to five lines/);
  assert.match(form(line({ now: Array(6).fill('x') })), /"now" must have one to five lines/);
  assert.match(form({ in: 2, kind: 'prototype', was: ['x'] }), /"now" is missing/);
  assert.match(form(line({ was: ['a\nb'] })), /"was" line 1 must be one line/);
  assert.match(form(line({ now: ['x'.repeat(201)] })), /use at most 200/);
  assert.match(form(line({ kind: 'other' })), /"kind" must be prototype or text/);
  assert.match(form(line({ in: 0 })), /"in" must be the number of a version/);
});

test('the job of an update has both commits and only the touched stories, and everything without them', async (t) => {
  const { dir, at, commit } = await repository(t, { files: ['proto/a.js', 'proto/b.js', 'proto/data.js'] });
  const root = await mkdtemp(join(tmpdir(), 'prototype-job-'));
  t.after(() => removeTempDir(root));
  const shop = { id: 'shop', name: 'Shop', dir, prototype: 'proto' };
  assert.equal((await storiesJob(root, shop)).changed, undefined);

  await mkdir(storiesDir(root, 'shop'), { recursive: true });
  const write = (on) => writeFile(join(storiesDir(root, 'shop'), '1.json'), JSON.stringify({ ...versionOf([changedStory('P1', { files: ['proto/a.js'] }), changedStory('P2', { files: ['proto/b.js'] })], on), shared: ['proto/data.js'] }));
  await write(commit);
  await writeFile(join(dir, 'proto/a.js'), 'else');
  await writeFile(join(dir, 'proto/new.js'), 'new');
  await writeFile(join(dir, 'proto/data.js'), 'else');
  at('add', '.');
  at('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-q', '-m', 'invented');
  assert.deepEqual((await storiesJob(root, shop)).changed, { from: commit, to: at('rev-parse', 'HEAD'), stories: ['P1'], added: ['proto/new.js'], shared: ['proto/data.js'] });

  // Nothing changed since the stories: the architect is there to correct one, and reads everything.
  await write(at('rev-parse', 'HEAD'));
  assert.equal((await storiesJob(root, shop)).changed, undefined);

  await write('f'.repeat(40));
  assert.equal((await storiesJob(root, shop)).changed, undefined);
  await write(null);
  assert.equal((await storiesJob(root, shop)).changed, undefined);
});

test('the page gets what changed per story, with the day of the version that says so', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'prototype-days-'));
  t.after(() => removeTempDir(root));
  await mkdir(storiesDir(root, 'shop'), { recursive: true });
  const put1 = (n, createdAt, changes) => writeFile(join(storiesDir(root, 'shop'), `${n}.json`), JSON.stringify({ ...versionOf([changedStory('P1', changes && { changes })]), createdAt }));
  await put1(2, '2026-02-02T00:00:00Z', [line()]);
  await put1(3, '2026-03-03T00:00:00Z', [line(), line({ in: 3, kind: 'text' }), line({ in: 9 })]);
  const view = prototypeView(await readPrototype(root, { id: 'shop', prototype: 'proto' }));
  assert.deepEqual(view.epics[0].stories[0].changes.map((c) => [c.kind, c.at]), [['prototype', '2026-02-02T00:00:00Z'], ['text', '2026-03-03T00:00:00Z'], ['prototype', null]]);
});

test('`checkStories` holds a new version against the last one before it, also for a file outside the folder', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'prototype-check-'));
  t.after(() => removeTempDir(root));
  const shop = { id: 'shop', name: 'Shop', dir: root, prototype: 'proto' };
  await mkdir(join(root, 'proto'), { recursive: true });
  await mkdir(storiesDir(root, 'shop'), { recursive: true });
  const put1 = (file, stories) => writeFile(file, JSON.stringify(versionOf(stories, null)));
  const inside = (n) => join(storiesDir(root, 'shop'), `${n}.json`);
  const said = async (file) => (await checkStories(root, shop, file)).problems.filter((p) => p.includes('"changes"')).join('; ');
  const first = line({ in: 1 });
  await put1(inside(1), [changedStory('P1', { changes: [first] }), changedStory('P2')]);
  await put1(inside(2), [changedStory('P1'), changedStory('P2', { does: ['Else.'] })]);
  assert.match(await said(), /Story P1: a line of "changes" from an earlier version is gone.*Story P2: "does" is different/);

  const second = line();
  await put1(inside(2), [changedStory('P1', { does: ['Else.'], changes: [first, second] }), changedStory('P2')]);
  assert.equal(await said(), '');
  await put1(inside(3), [changedStory('P1', { does: ['Else.'], changes: [first] }), changedStory('P2')]);
  assert.match(await said(), /Story P1: a line of "changes" from an earlier version is gone/);

  // A file elsewhere counts as the version after the last one.
  await rm(inside(3));
  const elsewhere = join(root, 'next.json');
  await put1(elsewhere, [changedStory('P1', { does: ['Else.'], changes: [first, second] }), changedStory('P2', { does: ['Else.'], changes: [line({ in: 3 })] })]);
  assert.equal(await said(elsewhere), '');
});

test('another title or place of a story says so in "changes" too', () => {
  for (const [field, value] of [['title', 'Another'], ['where', 'Elsewhere']]) {
    assert.match(against([changedStory('P1')], [changedStory('P1', { [field]: value })]).join(), new RegExp(`Story P1: "${field}" is different`));
    assert.deepEqual(against([changedStory('P1')], [changedStory('P1', { [field]: value, changes: [line({ kind: 'text' })] })]), []);
  }
});
