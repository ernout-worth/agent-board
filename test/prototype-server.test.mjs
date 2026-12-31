// What the server gives the page for the tab Prototype (AB-112): the stories on this computer against the tickets on
// GitHub, and nothing about what is built when GitHub can't be read. Everything here is invented, gh is a stand-in.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFile, chmod, cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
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
  return Object.assign(read, { fail });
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
