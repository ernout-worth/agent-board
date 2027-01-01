// What the server gives the page for the tab Prototype (AB-112): the stories on this computer against the tickets on
// GitHub, and nothing about what is built when GitHub can't be read. Everything here is invented, gh is a stand-in.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFile, chmod, cp, mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FORM } from '../src/github-memory.mjs';
import { storiesDir } from '../src/prototype.mjs';
import { fakeGh, issue, pull } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import './no-github.mjs';
import { removeTempDir } from './temp-dir.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const template = JSON.parse(await readFile(join(here, 'team', 'templates', 'prototype-stories.json'), 'utf8'));
const shop = { id: 'shop', name: 'Shop', repo: 'example/shop', prototype: 'prototype' };

/**
 * A board with a project that has a prototype and one that has none, on a GitHub that answers with `issues` and `prs`,
 * or not at all. `saved` is what an earlier run of the board kept, `gh` takes the place of the stand-in.
 */
async function board(t, { issues = [], prs = [], broken = false, saved = null, gh = null, before = null, args = undefined } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'prototype-server-'));
  t.after(() => removeTempDir(root));
  for (const part of ['server.mjs', 'src', 'public', 'team', 'package.json', 'test']) await cp(join(here, part), join(root, part), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 4999, refreshSeconds: 60, projects: [{ ...shop, dir: root }, { id: 'plain', name: 'Plain', repo: 'example/plain', dir: root }] }));
  await mkdir(storiesDir(root, 'shop'), { recursive: true });
  await writeFile(join(storiesDir(root, 'shop'), '1.json'), JSON.stringify(template));
  if (saved) {
    await mkdir(join(root, 'data', 'shop', 'github'), { recursive: true });
    await writeFile(join(root, 'data', 'shop', 'github', 'last.json'), JSON.stringify({ form: FORM, repo: shop.repo, account: null, ...saved }));
  }
  const fake = await fakeGh({ isPrivate: true, issues, prs });
  t.after(() => removeTempDir(fake.bin));
  // A gh that only fails: the board has nothing of this project.
  const standIn = (code) => writeFile(join(fake.bin, 'gh'), `#!${process.execPath}\n${code}\n`);
  const fail = () => standIn("console.error('gh: invented (HTTP 502)'); process.exit(1);");
  if (broken) await fail();
  if (gh) await standIn(gh);
  const more = before ? await before(root, fake.bin) : {};
  const { server, port } = await startServer({ args, cwd: root, env: { PATH: fake.bin, HOME: root, CLAUDE_CONFIG_DIR: root, AGENT_BOARD_SESSIONS: join(root, 'no-sessions'), ...more } });
  t.after(() => server.kill());
  const read = async (id) => (await fetch(`http://127.0.0.1:${port}/api/projects/${id}`)).json();
  const post = async (id, what, body, headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/projects/${id}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}`, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return [res.status, await res.text()];
  };
  return Object.assign(read, { fail, post, root });
}

test('the page gets the stories with how far each one is by the tickets, only for a project with a prototype', async (t) => {
  const first = template.epics[0].stories[0].id;
  const read = await board(t, { issues: [issue(61, { body: `**Prototype:** ${first}` })] });
  const data = await read('shop');
  assert.equal(data.prototype, 'prototype');
  assert.equal(data.prototypeView.unread, false);
  assert.equal(data.prototypeView.asOf, null);
  const story = data.prototypeView.epics.flatMap((e) => e.stories).find((s) => s.id === first);
  assert.deepEqual([story.state, story.tickets.map((x) => x.number)], ['board', [61]]);
  const plain = await read('plain');
  assert.deepEqual([plain.prototype, plain.prototypeView], [null, null]);
});

test('without anything from GitHub the page gets no state and no count', async (t) => {
  const read = await board(t, { broken: true });
  const { prototypeView } = await read('shop');
  assert.deepEqual([prototypeView.unread, prototypeView.built], [true, null]);
  assert.deepEqual([...new Set(prototypeView.epics.flatMap((e) => e.stories).map((s) => s.state))], [null]);
});

test('a closed ticket with an open pull request keeps its story on the board', async (t) => {
  const first = template.epics[0].stories[0].id;
  const read = await board(t, { issues: [issue(61, { title: 'SH-1 · Invented', state: 'CLOSED', stateReason: 'COMPLETED', body: `**Prototype:** ${first}` })], prs: [pull(70, { title: 'SH-1 · Invented',  closingIssuesReferences: { nodes: [{ number: 61, repository: { nameWithOwner: shop.repo } }] } })] });
  const story = (await read('shop')).prototypeView.epics.flatMap((e) => e.stories).find((s) => s.id === first);
  assert.deepEqual([story.state, story.tickets[0].open], ['board', true]);
});

test('when GitHub fails after an answer, the numbers come with the time of that answer', async (t) => {
  const read = await board(t);
  assert.equal((await read('shop')).prototypeView.asOf, null);
  await read.fail();
  const data = await read('shop?refresh=1');
  assert.equal(data.prototypeView.unread, false);
  assert.ok(data.prototypeView.asOf > 0, `asOf is ${data.prototypeView.asOf}`);
});

test('a reading kept from an earlier run comes with its time while GitHub has not answered yet', async (t) => {
  const readAt = Date.parse('2026-05-01T10:00:00Z');
  const read = await board(t, { saved: { readAt, data: { isPrivate: true, issues: [], prs: [], docs: [] } }, gh: 'setTimeout(() => process.exit(1), 8000);' });
  assert.equal((await read('shop')).prototypeView.asOf, readAt);
});

/** Makes the folder of the board a repository with a prototype, and stories written on its commit. `git` notes each call. */
async function inGit(root, bin) {
  const git = execFileSync('which', ['git']).toString().trim();
  const run = (...args) => execFileSync(git, ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'maintenance.auto=false', ...args], { cwd: root, env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1' } }).toString().trim();
  await mkdir(join(root, 'prototype', 'orders'), { recursive: true });
  await writeFile(join(root, 'prototype', 'orders', 'list.html'), 'invented\n');
  run('init', '--quiet');
  run('add', 'prototype');
  run('commit', '--quiet', '-m', 'invented');
  await writeFile(join(storiesDir(root, 'shop'), '1.json'), JSON.stringify({ ...template, commit: run('rev-parse', 'HEAD') }));
  await appendFile(join(root, 'prototype', 'orders', 'list.html'), 'changed\n');
  run('commit', '--quiet', '-am', 'changed');
  await writeFile(join(bin, 'git'), `#!/bin/sh\necho "$@" >> '${join(root, 'git-calls')}'\nexec '${git}' "$@"\n`);
  await chmod(join(bin, 'git'), 0o755);
  return { GIT_CONFIG_NOSYSTEM: '1' };
}

test('the page gets what changed in Git since the stories, asked once and only for a project with a prototype (AB-117)', { skip: process.platform === 'win32' && 'the stand-in for git is a shell script' }, async (t) => {
  let root;
  const read = await board(t, { before: (dir, bin) => inGit((root = dir), bin) });
  const calls = () => readFile(join(root, 'git-calls'), 'utf8').then((x) => x.split('\n').filter(Boolean).length, () => 0);
  await read('plain');
  assert.equal(await calls(), 0);
  const { change } = (await read('shop')).prototypeView;
  assert.deepEqual([change.compared, change.files.map((f) => f.path), change.stories.length > 0], [true, ['prototype/orders/list.html'], true]);
  const asked = await calls();
  assert.ok(asked > 0);
  await read('shop');
  assert.equal(await calls(), asked);
});

test('the demo brings its own change and starts no Git for it (AB-117)', { skip: process.platform === 'win32' && 'the stand-in for git is a shell script' }, async (t) => {
  let root;
  const read = await board(t, { args: ['server.mjs', '--demo'], before: (dir, bin) => inGit((root = dir), bin) });
  const { change } = (await read('demo')).prototypeView;
  assert.deepEqual([change.compared, change.branch], [true, 'main']);
  assert.equal(await readFile(join(root, 'git-calls'), 'utf8').then((x) => x.split('\n').filter((line) => /status|diff-tree|--show-prefix/.test(line)).length, () => 0), 0);
});

const asksIn = (root) => readdir(join(root, 'data', 'shop', 'prototype', 'asks')).catch(() => []);
const storiesOf = async (read) => (await read('shop')).prototypeView.epics.flatMap((e) => e.stories);

test('a click on "Make a plan" saves one choice, and the page then says "in a plan"', async (t) => {
  const read = await board(t);
  assert.deepEqual((await storiesOf(read)).map((s) => [s.id, s.state]), [['P1', 'todo'], ['P2', 'todo']]);
  assert.deepEqual(await read.post('shop', 'prototype-plan', { stories: ['P2'], version: 1 }), [200, '{"message":"Asked."}']);
  assert.deepEqual(await asksIn(read.root), ['1.json']);
  const [, second] = await storiesOf(read);
  assert.deepEqual([second.state, second.plan.n], ['plan', 1]);
});

test('a click that no longer holds is refused with a sentence, and saves nothing', async (t) => {
  const read = await board(t, { issues: [issue(61, { body: '**Prototype:** P1' })] });
  const no = async (id, body, sentence) => {
    const [status, text] = await read.post(id, 'prototype-plan', body);
    assert.equal(status, 409, text);
    assert.match(text, sentence);
  };
  await no('shop', { stories: ['P2'], version: 7 }, /^There is a newer version of the stories\./);
  await no('shop', { stories: ['P1'], version: 1 }, /^Story P1 is on the board already\.$/);
  await no('shop', { stories: ['P9'], version: 1 }, /^There is no story P9\.$/);
  await no('shop', { stories: [], version: 1 }, /^No story is chosen\.$/);
  await no('shop', { stories: 'P2', version: 1 }, /^The request is not valid\./);
  await no('shop', { stories: [['P2']], version: 1 }, /^The request is not valid\./);
  await no('shop', { stories: ['P2'] }, /^The request is not valid\./);
  await no('plain', { stories: ['P2'], version: 1 }, /^Plain has no prototype\.$/);
  assert.equal((await read.post('nowhere', 'prototype-plan', { stories: ['P2'], version: 1 }))[0], 404);
  assert.deepEqual(await asksIn(read.root), []);
});

test('both routes are for the page of the board only', async (t) => {
  const read = await board(t);
  for (const what of ['prototype-plan', 'prototype-keep', 'prototype-left-out', 'prototype-update']) {
    const body = { stories: ['P2'], story: 'P2', out: true, version: 1 };
    assert.equal((await read.post('shop', what, body, { origin: 'http://elsewhere.test' }))[0], 403);
    assert.equal((await read.post('shop', what, body, { 'content-type': 'text/plain' }))[0], 403);
  }
  assert.deepEqual(await readdir(join(read.root, 'data', 'shop', 'prototype')).then((x) => x.sort()), ['stories']);
});

test('a story is left out and brought back by a click, and the count goes along', async (t) => {
  const read = await board(t);
  assert.deepEqual(await read.post('shop', 'prototype-left-out', { story: 'P2', out: true, version: 7 }), [409, 'There is a newer version of the stories. Read them again and choose again.']);
  assert.deepEqual(await read.post('shop', 'prototype-left-out', { story: 'P2', out: true, version: 1 }), [200, '{"message":"Story P2 is left out."}']);
  let view = (await read('shop')).prototypeView;
  assert.deepEqual([view.total, view.leftOut, view.epics.flatMap((e) => e.leftOut).map((s) => s.id)], [1, 1, ['P2']]);
  // Only true and false: a word would count as true.
  assert.match((await read.post('shop', 'prototype-left-out', { story: 'P1', out: 'false', version: 1 }))[1], /^The request is not valid\./);
  assert.deepEqual(await read.post('plain', 'prototype-left-out', { story: 'P2', out: false }), [409, 'Plain has no prototype.']);
  assert.deepEqual(await read.post('shop', 'prototype-left-out', { story: 'P2', out: false }), [200, '{"message":"Story P2 is back."}']);
  view = (await read('shop')).prototypeView;
  assert.deepEqual([view.total, view.leftOut], [2, 0]);
});

test('GitHub is read again for a click: a ticket made meanwhile refuses it, and GitHub failing saves nothing', async (t) => {
  const read = await board(t);
  await read('shop');
  await read.fail();
  for (const [what, body] of [['prototype-plan', { stories: ['P2'], version: 1 }], ['prototype-left-out', { story: 'P2', out: true, version: 1 }]]) {
    const [status, text] = await read.post('shop', what, body);
    assert.equal(status, 409);
    assert.match(text, /^GitHub can't be read/);
  }
  assert.deepEqual(await readdir(join(read.root, 'data', 'shop', 'prototype')), ['stories']);
});

test('a ticket of someone else does not count, also not for a click', async (t) => {
  const read = await board(t, { issues: [issue(61, { body: '**Prototype:** P1', author: { __typename: 'User', login: 'someone-else' } })] });
  assert.equal((await storiesOf(read))[0].state, 'todo');
  assert.equal((await read.post('shop', 'prototype-plan', { stories: ['P1'], version: 1 }))[0], 200);
});

test('a choice that can not be written is said in words of the board', async (t) => {
  const read = await board(t);
  await mkdir(join(read.root, 'data', 'shop', 'prototype'), { recursive: true });
  // A file where the folder of the choices belongs.
  await writeFile(join(read.root, 'data', 'shop', 'prototype', 'asks'), '');
  assert.deepEqual(await read.post('shop', 'prototype-plan', { stories: ['P2'], version: 1 }), [409, 'The board could not save it on this computer.']);
});

test('a broken file of decisions is named, and not written over', async (t) => {
  const read = await board(t);
  await mkdir(join(read.root, 'data', 'shop', 'prototype'), { recursive: true });
  const file = join(read.root, 'data', 'shop', 'prototype', 'decisions.json');
  await writeFile(file, '{ broken');
  const data = await read('shop');
  assert.ok([...data.problems, ...data.notices ?? []].some((line) => /decisions\.json.*no story counts as left out/.test(line)), JSON.stringify(data));
  assert.equal((await read.post('shop', 'prototype-left-out', { story: 'P2', out: true, version: 1 }))[0], 409);
  assert.equal(await readFile(file, 'utf8'), '{ broken');
});

test('the demo takes the same clicks, keeps them in memory and writes nothing', async (t) => {
  const { server, port } = await startServer({ args: ['server.mjs', '--demo'], cwd: here });
  t.after(() => server.kill());
  const url = `http://127.0.0.1:${port}/api/projects/demo`;
  const view = async () => (await (await fetch(url)).json()).prototypeView;
  const post = async (what, body) => (await fetch(`${url}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}` }, body: JSON.stringify(body) })).status;
  const todo = (await view()).epics.flatMap((e) => e.stories).filter((s) => s.state === 'todo').map((s) => s.id);
  const [first, second] = todo;
  const { version } = await view();
  assert.equal(await post('prototype-plan', { stories: [first], version: version + 1 }), 409);
  assert.equal(await post('prototype-plan', { stories: [first], version }), 200);
  assert.equal(await post('prototype-plan', { stories: [first], version }), 409);
  assert.equal(await post('prototype-left-out', { story: second, out: true, version }), 200);
  const after = await view();
  assert.equal(after.epics.flatMap((e) => e.stories).find((s) => s.id === first).state, 'plan');
  assert.equal(after.leftOut, 1);
  assert.equal(await post('prototype-left-out', { story: second, out: false }), 200);
  assert.equal(await post('prototype-left-out', { story: second, out: false }), 409);
  assert.equal((await view()).leftOut, 0);
});

// AB-118: "Update the stories".
test('a click on "Update the stories" asks Git again, saves one ask, and the page then says it is being updated', { skip: process.platform === 'win32' && 'git is linked next to the stand-in for gh' }, async (t) => {
  const git = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  let at;
  const read = await board(t, {
    before: async (root, bin) => {
      await symlink(git, join(bin, 'git'));
      at = (...args) => execFileSync(git, ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: join(root, 'no-config'), GIT_CONFIG_NOSYSTEM: '1' } }).trim();
      at('init', '-q');
      await mkdir(join(root, 'prototype'), { recursive: true });
      await writeFile(join(root, 'prototype', 'a.html'), 'x');
      at('add', 'prototype');
      at('commit', '-q', '-m', 'invented');
      await writeFile(join(storiesDir(root, 'shop'), '1.json'), JSON.stringify({ ...template, commit: at('rev-parse', 'HEAD') }));
    },
  });
  const click = (id = 'shop') => read.post(id, 'prototype-update', {});
  // The page has its answer of Git now, and keeps it for a while.
  assert.equal((await read('shop')).prototypeView.updating, undefined);
  assert.deepEqual(await click(), [409, 'The prototype has not changed since the stories were written.']);
  assert.deepEqual(await click('plain'), [409, 'Plain has no prototype.']);
  assert.deepEqual(await asksIn(read.root), []);
  await writeFile(join(read.root, 'prototype', 'new.html'), 'new');
  at('add', 'prototype');
  at('commit', '-q', '-m', 'invented');
  assert.deepEqual(await click(), [200, '{"message":"Asked."}']);
  assert.deepEqual(await click(), [409, 'The stories are being updated already.']);
  assert.deepEqual(await asksIn(read.root), ['1.json']);
  assert.ok((await read('shop')).prototypeView.updating.at);
  await writeFile(join(storiesDir(read.root, 'shop'), '2.json'), await readFile(join(storiesDir(read.root, 'shop'), '1.json')));
  assert.equal((await read('shop')).prototypeView.updating, undefined);
});

test('the demo shows what changed and takes the click on "Update the stories"', async (t) => {
  const { server, port } = await startServer({ args: ['server.mjs', '--demo'], cwd: here });
  t.after(() => server.kill());
  const url = `http://127.0.0.1:${port}/api/projects/demo`;
  const view = async () => (await (await fetch(url)).json()).prototypeView;
  const stories = (await view()).epics.flatMap((e) => e.stories);
  assert.deepEqual(['P1', 'P4'].map((id) => stories.find((s) => s.id === id).changes.map((c) => [c.kind, c.at])), [[['prototype', '2026-12-21T09:00:00Z']], [['text', '2026-12-21T09:00:00Z']]]);
  const res = await fetch(`${url}/prototype-update`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}` }, body: '{}' });
  assert.equal(res.status, 200);
  assert.ok((await view()).updating.at);
});

test('a built story that changed: "keep" and "change" save on this computer, and the page says so (AB-119)', async (t) => {
  const read = await board(t, { issues: [issue(61, { state: 'CLOSED', stateReason: 'COMPLETED', body: '**Prototype:** P1, P2' })] });
  const changes = [{ in: 2, kind: 'prototype', was: ['Old.'], now: ['New.'] }];
  const second = structuredClone(template);
  for (const s of second.epics[0].stories.slice(0, 2)) s.changes = changes;
  await writeFile(join(storiesDir(read.root, 'shop'), '2.json'), JSON.stringify(second));
  const of = async (id) => (await read('shop')).prototypeView.epics[0].stories.find((s) => s.id === id);
  assert.ok((await of('P1')).change);

  assert.deepEqual(await read.post('shop', 'prototype-keep', { story: 'P1', version: 1 }), [409, 'There is a newer version of the stories. Read them again and choose again.']);
  assert.deepEqual(await read.post('shop', 'prototype-keep', { story: 'P1', version: 2 }), [200, '{"message":"Story P1 stays as it is."}']);
  assert.ok((await of('P1')).keptAt, 'what was kept reaches the page');
  assert.deepEqual(await read.post('shop', 'prototype-keep', { story: 'P1', version: 2 }), [409, 'Story P1 has no change to choose about.']);
  assert.deepEqual(await read.post('shop', 'prototype-plan', { stories: ['P2'], version: 2 }), [200, '{"message":"Asked."}']);
  assert.ok((await of('P2')).changing);
  assert.equal((await of('P2')).state, 'built');
});
