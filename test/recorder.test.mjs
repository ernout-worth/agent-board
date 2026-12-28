// The recorder writes what the board sees, and its clock reads the projects when no page is open. Every clock here is its own
// or short, every folder is temporary and GitHub is a stand-in that writes down each call: nothing reaches the real one.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildBoard } from '../src/board.mjs';
import { createRecorder, EVERY } from '../src/recorder.mjs';
import { issue, pull } from './demo.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const start = Date.UTC(2026, 0, 1, 8);
const minutes = (n) => start + n * 60_000;
const temp = async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'board-recorder-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
};
const reading = ({ of = {}, pr = null } = {}) => {
  const issues = [issue(1, 'T-1 · One', of)];
  const prs = pr ? [pr] : [];
  return { issues, prs, cards: buildBoard({ repo: 'example/demo', issues, prs, sessions: [], reports: {} }).cards };
};
const shop = { id: 'shop', name: 'Shop', repo: 'example/demo' };
const numbers = (root, id = 'shop') => join(root, 'data', id, 'numbers');
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const recorderIn = (root, clock, more = {}) => createRecorder({ root, now: () => clock.now, projects: () => [], read: () => {}, log: () => {}, ...more });

test('a look writes a file per ticket and when the board was looking', async (t) => {
  const root = await temp(t);
  const clock = { now: minutes(0) };
  const recorder = recorderIn(root, clock);
  assert.deepEqual(await recorder.look(shop, reading()), []);
  assert.equal((await json(join(numbers(root), 'tickets', '1.json'))).turns[0].column, 'ready');
  const looked = () => json(join(numbers(root), 'looked.json'));
  const iso = (n) => new Date(minutes(n)).toISOString();
  assert.deepEqual(await looked(), { began: iso(0), stretches: [{ from: iso(0), until: iso(0) }] });
  clock.now = minutes(30);
  await recorder.look(shop, reading());
  assert.deepEqual((await looked()).stretches, [{ from: iso(0), until: iso(30) }]);
  clock.now = minutes(61);
  await recorder.look(shop, reading());
  assert.deepEqual((await looked()).stretches, [{ from: iso(0), until: iso(30) }, { from: iso(61), until: iso(61) }]);
});

test('a pull request without an issue that is closed ends its conflict', async (t) => {
  const root = await temp(t);
  const clock = { now: minutes(0) };
  const recorder = recorderIn(root, clock);
  const lone = (over) => {
    const prs = [pull(9, 'Loose work', { mergeable: 'CONFLICTING', ...over })];
    return { issues: [], prs, cards: buildBoard({ repo: 'example/demo', issues: [], prs, sessions: [], reports: {} }).cards };
  };
  await recorder.look(shop, lone());
  clock.now = minutes(5);
  await recorder.look(shop, lone({ state: 'CLOSED' }));
  assert.equal((await json(join(numbers(root), 'tickets', 'pr-9.json'))).conflicts[0].until, new Date(minutes(5)).toISOString());
});

test('the times of the report file, the request to fix and the issue go into the file', async (t) => {
  const root = await temp(t);
  const clock = { now: minutes(0) };
  const recorder = recorderIn(root, clock);
  const iso = (n) => new Date(minutes(n)).toISOString();
  await recorder.look(shop, { issues: [], prs: [], cards: [] });
  // Made after the board began, and first seen when a fix was already asked for.
  const data = reading({ of: { createdAt: iso(1) }, pr: pull(7, 'T-1 · One', { closes: [1], createdAt: iso(2) }) });
  const head = 'a'.repeat(40);
  const fix = { pr: 7, headSha: head, requestedAt: iso(4), status: 'new' };
  // The coder pushed since: the card itself no longer knows about the request.
  data.prs[0].headSha = 'b'.repeat(40);
  const reports = join(root, 'data', 'shop', 'reviews');
  await mkdir(reports, { recursive: true });
  await mkdir(join(root, 'data', 'shop', 'fixes'), { recursive: true });
  await writeFile(join(reports, '7.json'), '{}');
  await utimes(join(reports, '7.json'), minutes(3) / 1000, minutes(3) / 1000);
  await writeFile(join(root, 'data', 'shop', 'fixes', '7.json'), JSON.stringify(fix));
  data.cards = buildBoard({ repo: 'example/demo', issues: data.issues, prs: data.prs, sessions: [], reports: { 7: { headSha: head, findings: [] } } }).cards;
  clock.now = minutes(10);
  await recorder.look(shop, data);
  const file = await json(join(numbers(root), 'tickets', '1.json'));
  assert.deepEqual(file.turns.map((l) => [l.column, l.at]), [['ready', iso(1)], ['prereview', iso(2)], ['review', iso(3)], ['building', iso(4)], ['prereview', iso(10)]]);
});

test('a pull request without an issue that is closed without merging is done from when the board saw it', async (t) => {
  const root = await temp(t);
  const clock = { now: minutes(0) };
  const recorder = recorderIn(root, clock);
  const lone = (over) => {
    const prs = [pull(9, 'Loose work', over)];
    return { issues: [], prs, cards: buildBoard({ repo: 'example/demo', issues: [], prs, sessions: [], reports: {} }).cards };
  };
  const file = () => json(join(numbers(root), 'tickets', 'pr-9.json'));
  await recorder.look(shop, lone());
  clock.now = minutes(5);
  await recorder.look(shop, lone({ state: 'CLOSED' }));
  const closed = await file();
  assert.deepEqual(closed.turns.at(-1), { at: new Date(minutes(5)).toISOString(), column: 'done', turn: null });
  assert.deepEqual(closed.turns.map((l) => l.column), ['prereview', 'done']);
  clock.now = minutes(10);
  await recorder.look(shop, lone({ state: 'CLOSED' }));
  assert.deepEqual(await file(), closed);
});

test('a broken file stays as it is and gives one notice; the other tickets go on', async (t) => {
  const root = await temp(t);
  await mkdir(join(numbers(root), 'tickets'), { recursive: true });
  await writeFile(join(numbers(root), 'tickets', '1.json'), '{ half');
  const clock = { now: minutes(0) };
  const recorder = recorderIn(root, clock);
  const data = reading({ pr: pull(7, 'T-1 · One', { closes: [1] }) });
  data.issues.push(issue(2, 'T-2 · Two'));
  data.cards = buildBoard({ repo: 'example/demo', issues: data.issues, prs: data.prs, sessions: [], reports: {} }).cards;
  const notices = await recorder.look(shop, data);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /tickets\/1\.json/);
  assert.equal(await readFile(join(numbers(root), 'tickets', '1.json'), 'utf8'), '{ half');
  assert.ok((await readdir(join(numbers(root), 'tickets'))).includes('2.json'));

  await writeFile(join(numbers(root), 'looked.json'), '[]');
  clock.now = minutes(5);
  const both = await recorder.look(shop, data);
  assert.equal(both.length, 2);
  assert.equal(await readFile(join(numbers(root), 'looked.json'), 'utf8'), '[]');
});

test('a report that can’t be read writes nothing for that ticket', async (t) => {
  const root = await temp(t);
  await mkdir(join(root, 'data', 'shop', 'reviews'), { recursive: true });
  await writeFile(join(root, 'data', 'shop', 'reviews', '7.json'), '{ half');
  const recorder = recorderIn(root, { now: minutes(0) });
  await recorder.look(shop, reading({ pr: pull(7, 'T-1 · One', { closes: [1] }) }));
  assert.deepEqual(await readdir(join(numbers(root), 'tickets')), []);
});

test('a reading that started before the one that was written is left out', async (t) => {
  const root = await temp(t);
  const clock = { now: minutes(5) };
  const recorder = recorderIn(root, clock);
  await recorder.look(shop, { startedAt: minutes(4), ...reading() });
  await recorder.look(shop, { startedAt: minutes(3), ...reading({ of: { labels: ['building'] } }) });
  assert.equal((await json(join(numbers(root), 'tickets', '1.json'))).turns.length, 1);
  // The page that asked with the older reading still hears about a broken file.
  await writeFile(join(numbers(root), 'tickets', '1.json'), 'nope');
  assert.equal((await recorder.look(shop, { startedAt: minutes(5), ...reading() })).length, 1);
  assert.equal((await recorder.look(shop, { startedAt: minutes(3), ...reading() })).length, 1);
});

test('the clock reads only what nobody read in ten minutes, and one failure does not stop the others', async () => {
  const clock = { now: minutes(0) };
  const read = [];
  const projects = [{ id: 'broken', repo: 'a/b' }, { id: 'fine', repo: 'a/c' }, { id: 'local' }];
  let timer;
  const recorder = createRecorder({
    root: '/nowhere', now: () => clock.now, projects: () => projects, log: () => {},
    read: async (p) => {
      read.push(p.id);
      if (p.id === 'broken') throw new Error('no');
    },
    setTimer: (fn, ms) => (timer = { fn, ms }),
    clearTimer: () => (timer = null),
  });
  recorder.start();
  assert.ok(timer.ms <= EVERY);
  await timer.fn();
  assert.deepEqual(read, ['broken', 'fine']);
  clock.now = minutes(9);
  await timer.fn();
  assert.equal(read.length, 2);
  clock.now = minutes(10);
  await timer.fn();
  assert.equal(read.length, 4);
  recorder.stop();
  assert.equal(timer, null);
});

test('a project that a page read is not read again by the clock', async (t) => {
  const root = await temp(t);
  const clock = { now: minutes(0) };
  const read = [];
  const recorder = recorderIn(root, clock, { projects: () => [shop], read: (p) => read.push(p.id) });
  await recorder.look(shop, reading());
  clock.now = minutes(9);
  await recorder.round();
  assert.deepEqual(read, []);
  clock.now = minutes(10);
  await recorder.round();
  assert.deepEqual(read, ['shop']);
});

test('a second round does not start while one is running', async () => {
  let release;
  let reads = 0;
  const recorder = createRecorder({ root: '/nowhere', projects: () => [shop, { id: 'b', repo: 'a/b' }], read: () => (reads++, new Promise((r) => (release = r))), log: () => {} });
  const first = recorder.round();
  await new Promise(setImmediate);
  await recorder.round();
  assert.equal(reads, 1);
  release();
  await new Promise(setImmediate);
  release();
  await first;
  assert.equal(reads, 2);
});

/**
 * The board's own server on a copy in a temporary folder, with a stand-in for gh. The copy has two projects, and reading
 * the one with the repository x/bad fails; `calls` gives every gh call.
 *
 * The stand-in is the only thing on the server's PATH, so even a server that outlives its folder can't find the real gh.
 */
async function board(t, { demo = false, every = 500, refreshSeconds = 60 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'board-recorder-'));
  let server = null;
  // In this order: a server that is still writing keeps its folder from being removed.
  t.after(async () => {
    if (server) {
      server.kill();
      await new Promise((resolve) => (server.exitCode !== null || server.signalCode ? resolve() : server.once('close', resolve)));
    }
    await rm(dir, { recursive: true, force: true });
  });
  for (const f of ['server.mjs', 'src', 'public', 'team', 'test']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
  const issues = JSON.stringify({ data: { repository: { isPrivate: true, issues: page([{ number: 1, title: 'T-1 · One', url: 'https://example.test/1', state: 'OPEN', stateReason: null, body: '', createdAt: new Date(Date.now() + 3600_000).toISOString(), updatedAt: '2026-01-01T00:00:00Z', closedAt: null, labels: { nodes: [] }, subIssues: { nodes: [] } }]) } } });
  const prs = JSON.stringify({ data: { repository: { pullRequests: page([{ number: 5, title: 'Loose work', url: 'https://example.test/pull/5', state: 'OPEN', isDraft: false, body: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', mergedAt: null, mergeable: 'CONFLICTING', baseRefName: 'main', headRefName: 'loose', headRefOid: 'a'.repeat(40), mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, closingIssuesReferences: { nodes: [] }, commits: { nodes: [] } }]) } } });
  await mkdir(join(dir, 'bin'));
  await mkdir(join(dir, 'sessions'));
  // The stand-in uses require, whatever the package around it says.
  await writeFile(join(dir, 'bin', 'package.json'), '{"type":"commonjs"}');
  await writeFile(join(dir, 'bin', 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2);\nrequire('node:fs').appendFileSync(${JSON.stringify(join(dir, 'calls.log'))}, JSON.stringify(a) + '\\n');\nif (a.includes('name=bad') || require('node:fs').existsSync(${JSON.stringify(join(dir, 'down'))})) process.exit(1);\n// While the file "slow" is there, the answer takes a second.\nif (require('node:fs').existsSync(${JSON.stringify(join(dir, 'slow'))})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);\nconst q = a.find((x) => x.startsWith('query=')) ?? '';\nif (q.includes('issues(first')) console.log(${JSON.stringify(issues)});\nelse if (q.includes('pullRequests(first')) console.log(${JSON.stringify(prs)});\nelse process.exit(1);\n`);
  await chmod(join(dir, 'bin', 'gh'), 0o755);
  const port = 6100 + Math.floor(Math.random() * 400);
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port, refreshSeconds, projects: [{ id: 'bad', name: 'Bad', repo: 'x/bad', dir: join(dir, 'code-bad') }, { id: 'shop', name: 'Shop', repo: 'x/shop', dir: join(dir, 'code') }] }));
  const env = { ...process.env, PORT: String(port), PATH: join(dir, 'bin'), GH_CONFIG_DIR: join(dir, 'no-gh-config'), GH_TOKEN: 'invented', AGENT_BOARD_SESSIONS: join(dir, 'sessions'), AGENT_BOARD_RECORD_MS: String(every) };
  // A test run that is killed runs no `t.after`. The server's input closes with it then, and that ends the server.
  const endWithUs = "data:text/javascript,process.stdin.on('end',()=>process.exit()).resume()";
  server = spawn(process.execPath, ['--import', endWithUs, 'server.mjs', ...(demo ? ['--demo'] : [])], { cwd: dir, env });
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', (code) => reject(new Error(`The server stopped with ${code}`)));
  });
  return { dir, port, calls: async () => (await readFile(join(dir, 'calls.log'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}

/** Waits until `path` is there, for at most ten seconds. */
async function waitFor(path) {
  for (let i = 0; i < 100; i++) {
    const found = await readFile(path, 'utf8').catch(() => null);
    if (found) return JSON.parse(found);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${path} was not written`);
}

test('the server reads GitHub with no page open; a failed reading writes nothing and only questions are asked', async (t) => {
  const { dir, calls } = await board(t);
  const file = await waitFor(join(numbers(dir), 'tickets', '1.json'));
  assert.equal(file.turns[0].column, 'ready');
  // The issue is newer than the board's first look, so it is known since when the ticket is there.
  assert.equal(file.turns[0].since, undefined);
  await waitFor(join(numbers(dir), 'looked.json'));
  assert.equal((await waitFor(join(numbers(dir), 'tickets', 'pr-5.json'))).conflicts[0].pr, 5);
  // A project that is added to config.json while no page is open is read too.
  const config = JSON.parse(await readFile(join(dir, 'config.json'), 'utf8'));
  config.projects.push({ id: 'late', name: 'Late', repo: 'x/late', dir: join(dir, 'code-late') });
  await writeFile(join(dir, 'config.json'), JSON.stringify(config));
  await waitFor(join(numbers(dir, 'late'), 'tickets', '1.json'));
  // "bad" comes first in the list: it was tried, and it has no column, conflict or look.
  assert.ok((await calls()).some((a) => a.includes('name=bad')));
  assert.deepEqual(await readdir(numbers(dir, 'bad')).catch(() => []), []);
  for (const a of await calls()) {
    assert.ok(a[0] === 'api' || a[0] === 'auth', `not a question: ${a.join(' ')}`);
    assert.doesNotMatch(a.join(' '), /\bmutation\b|--method|-X /i);
  }
});

test('the clock asks GitHub no more often than a page does, also after a reading that failed', async (t) => {
  // The clock is far quicker than `refreshSeconds` here.
  const { dir, calls } = await board(t, { every: 200 });
  await waitFor(join(numbers(dir), 'tickets', '1.json'));
  await new Promise((r) => setTimeout(r, 1500));
  for (const repo of ['shop', 'bad']) assert.equal((await calls()).filter((a) => a.includes(`name=${repo}`) && a.join(' ').includes('issues(first')).length, 1, repo);
});

test('the clock writes nothing from the data of before a reading that fails', async (t) => {
  const { dir } = await board(t, { every: 2500, refreshSeconds: 1 });
  const file = join(numbers(dir), 'tickets', '1.json');
  await waitFor(file);
  await writeFile(join(dir, 'down'), '');
  // With this session the ticket would be in Building.
  await writeFile(join(dir, 'sessions', 'local_c.json'), JSON.stringify({ sessionId: 'local_c', title: 'T-1: build', cwd: join(dir, 'code') }));
  await new Promise((r) => setTimeout(r, 4000));
  assert.deepEqual((await json(file)).turns.map((l) => l.column), ['ready']);
});

test('a reading for an open page is written down, and a broken file gives one line in the notices of the project', async (t) => {
  // The clock stays away here: only the page's reading writes.
  const { dir, port } = await board(t, { every: 600_000 });
  await mkdir(join(numbers(dir), 'tickets'), { recursive: true });
  await writeFile(join(numbers(dir), 'tickets', '1.json'), 'nope');
  const get = async () => (await fetch(`http://127.0.0.1:${port}/api/projects/shop`)).json();
  const data = await get();
  assert.equal(data.notices.filter((n) => n.includes('tickets/1.json')).length, 1);
  assert.equal((await get()).notices.filter((n) => n.includes('tickets/1.json')).length, 1);
  assert.ok((await waitFor(join(numbers(dir), 'looked.json'))).began);
});

test('a slow reading that started first does not undo what a later one wrote down', async (t) => {
  const { dir, port } = await board(t, { every: 600_000 });
  const get = async (query = '') => (await fetch(`http://127.0.0.1:${port}/api/projects/shop${query}`)).json();
  const turns = async () => (await json(join(numbers(dir), 'tickets', '1.json'))).turns.map((l) => l.turn);
  // A session on the ticket, at work: the ticket is in Building.
  const session = (extra) => writeFile(join(dir, 'sessions', 'local_c.json'), JSON.stringify({ sessionId: 'local_c', title: 'T-1: build', cwd: join(dir, 'code'), ...extra }));
  await session({});
  await get();
  assert.equal((await turns()).at(-1), 'coder');
  await writeFile(join(dir, 'slow'), '');
  const slow = get('?refresh');
  await new Promise((r) => setTimeout(r, 400));
  // The coder ends with a question, and another page reads while GitHub is still answering the first one.
  await session({ lastAssistantUuid: 'u', postTurnSummary: { status_category: 'blocked', needs_action: 'Which?', summarizes_uuid: 'u' } });
  await get();
  await slow;
  // Before the coder's line stands Ready, which is nobody's turn.
  assert.deepEqual((await turns()).filter(Boolean), ['coder', 'you']);
});

test('the demo writes no file and asks GitHub nothing', async (t) => {
  const { dir, port, calls } = await board(t, { demo: true });
  const projects = await (await fetch(`http://127.0.0.1:${port}/api/projects`)).json();
  await (await fetch(`http://127.0.0.1:${port}/api/projects/${projects[0].id}`)).json();
  await new Promise((r) => setTimeout(r, 800));
  assert.deepEqual(await readdir(join(dir, 'data')).catch(() => []), []);
  assert.deepEqual(await calls(), []);
});
