// Chats in Claude desktop that wait for the user: reading the session file, which chat belongs to a project, and how Home shows it.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { WAIT_LINE, chatsByProject, projectOf, readSessions, sessionsOf, waitsForOf } from '../src/local.mjs';
import { waitingChatHtml, waitingHeadHtml, waitingOf } from '../public/decision.js';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

// An invented session file, as Claude desktop writes it. `over` changes a field; undefined removes it.
const file = (id, over = {}) => {
  const j = {
    sessionId: id, title: 'Invented chat', cwd: '/work/shop', model: 'claude-sonnet-5-5', createdAt: 1, lastActivityAt: 1000, lastAssistantUuid: 'answer-2',
    postTurnSummary: { status_category: 'blocked', needs_action: 'Choose the cheaper plan or the faster one.', summarizes_uuid: 'answer-2' }, ...over,
  };
  return Object.fromEntries(Object.entries(j).filter(([, v]) => v !== undefined));
};

test('a chat waits when the summary is blocked, has a line and is about the last answer', () => {
  assert.equal(waitsForOf(file('local_a')), 'Choose the cheaper plan or the faster one.');
});

test('everything else means the chat does not wait, without an error', () => {
  const summary = (o) => ({ postTurnSummary: { status_category: 'blocked', needs_action: 'x', summarizes_uuid: 'answer-2', ...o } });
  const nots = [
    summary({ summarizes_uuid: 'answer-1' }), // about an older answer
    summary({ status_category: 'review_ready' }),
    summary({ status_category: 'completed' }),
    summary({ status_category: 'something-new' }),
    summary({ needs_action: '' }),
    summary({ needs_action: '   ' }),
    summary({ needs_action: 7 }),
    summary({ needs_action: undefined }),
    { postTurnSummary: undefined },
    { postTurnSummary: 'blocked' },
    { postTurnSummary: [] },
    { postTurnSummary: null },
    { isArchived: true },
    { lastAssistantUuid: undefined },
    { lastAssistantUuid: 5, ...summary({ summarizes_uuid: 5 }) },
  ];
  for (const over of nots) assert.equal(waitsForOf(file('local_a', over)), null, JSON.stringify(over));
  assert.equal(waitsForOf(null), null);
  assert.equal(waitsForOf('text'), null);
});

test('the line is one line of plain text and has a limit', () => {
  const long = waitsForOf(file('local_a', { postTurnSummary: { status_category: 'blocked', needs_action: `Pick\n\n  one ${'word '.repeat(100)}`, summarizes_uuid: 'answer-2' } }));
  assert.ok(long.length <= WAIT_LINE);
  assert.match(long, /^Pick one word word/);
  assert.match(long, /…$/);
});

// What readSession keeps of a file, as sessionsOf takes it.
const kept = (id, over = {}) => {
  const j = file(id, over);
  return { id, title: j.title, cwd: j.cwd ?? '', originCwd: j.originCwd ?? j.cwd ?? '', lastActivityAt: j.lastActivityAt, link: `claude://x/${id}`, isArchived: Boolean(j.isArchived), spawnedBy: j.spawnedFrom?.sessionId ?? null, waitsFor: waitsForOf(j) };
};
const PROJECT = '/work/shop';

test('a chat in the project folder or a worktree of it waits there', () => {
  const { chats } = sessionsOf([kept('local_a'), kept('local_b', { cwd: '/work/shop/.claude/worktrees/x' }), kept('local_c', { cwd: '/work/shopping' })], PROJECT);
  assert.deepEqual(chats.map((c) => c.id).sort(), ['local_a', 'local_b']);
  assert.deepEqual(Object.keys(chats[0]).sort(), ['id', 'line', 'lastActivityAt', 'link', 'title'].sort());
});

test('a session that another session started never waits for the user, even when it waits', () => {
  const { chats, sessions } = sessionsOf([kept('local_coder', { spawnedFrom: { sessionId: 'local_lead' } })], PROJECT);
  assert.deepEqual(chats, []);
  assert.equal(sessions.length, 1, 'it still is a session of the project');
  assert.equal(sessions[0].waitsFor, undefined);
  assert.equal(sessions[0].spawnedBy, undefined);
});

test('a reviewer who stands by never waits for the user, also when you started it yourself', () => {
  const { chats } = sessionsOf([kept('local_r', { title: 'Reviewer standing by (ticket 3)' }), kept('local_a', { title: 'Review of PR #5' })], PROJECT);
  assert.deepEqual(chats.map((c) => c.id), ['local_a']);
});

test('a chat elsewhere belongs to the project when it started a session there, and not otherwise', () => {
  const lead = kept('local_lead', { cwd: '/work/lead-folder' });
  const other = kept('local_other', { cwd: '/work/lead-folder' });
  const coder = kept('local_coder', { cwd: '/work/shop/.claude/worktrees/y', spawnedFrom: { sessionId: 'local_lead' }, postTurnSummary: undefined });
  assert.deepEqual(sessionsOf([lead, other, coder], PROJECT).chats.map((c) => c.id), ['local_lead']);
  assert.deepEqual(sessionsOf([lead, other], PROJECT).chats, []);
  assert.deepEqual(sessionsOf([lead, other, coder], '/work/another').chats, []);
});

const kid = (id, cwd, of = 'local_lead', over = {}) => kept(id, { cwd, spawnedFrom: { sessionId: of }, postTurnSummary: undefined, ...over });
const DIRS = ['/work/shop', '/work/blog'];
const owners = (all, dirs = DIRS) => Object.fromEntries([...chatsByProject(all, dirs)].map(([d, l]) => [d, l.map((c) => c.id)]));

test('a chat that started sessions in two projects shows only at the one with the most', () => {
  const lead = kept('local_lead', { cwd: '/work/shop' });
  const all = [lead, kid('local_k1', '/work/blog'), kid('local_k2', '/work/blog/.claude/worktrees/a'), kid('local_k3', '/work/shop')];
  assert.deepEqual(owners(all), { '/work/shop': [], '/work/blog': ['local_lead'] });
  // Archived sessions count too.
  assert.deepEqual(owners([...all, kid('local_k4', '/work/shop', 'local_lead', { isArchived: true }), kid('local_k5', '/work/shop')]), { '/work/shop': ['local_lead'], '/work/blog': [] });
  // Through sessionsOf, each project sees only its own.
  assert.deepEqual(sessionsOf(all, '/work/shop', DIRS).chats, []);
  assert.deepEqual(sessionsOf(all, '/work/blog', DIRS).chats.map((c) => c.id), ['local_lead']);
});

test('equal counts: the project the chat runs in, if it is one of them, otherwise none', () => {
  const two = (cwd) => [kept('local_lead', { cwd }), kid('local_k1', '/work/shop'), kid('local_k2', '/work/blog')];
  assert.deepEqual(owners(two('/work/blog')), { '/work/shop': [], '/work/blog': ['local_lead'] });
  assert.deepEqual(owners(two('/work/shop/sub')), { '/work/shop': ['local_lead'], '/work/blog': [] });
  assert.deepEqual(owners(two('/work/elsewhere')), { '/work/shop': [], '/work/blog': [] });
});

test('a chat that started sessions in no project belongs to the project it runs in', () => {
  const all = [kept('local_lead', { cwd: '/work/blog' }), kid('local_k1', '/nowhere')];
  assert.deepEqual(owners(all), { '/work/shop': [], '/work/blog': ['local_lead'] });
});

test('a project folder inside another one: the deepest folder that holds the session wins', () => {
  const dirs = ['/work/board', '/work/board/apps/shop'];
  assert.equal(projectOf('/work/board/apps/shop/src', dirs), '/work/board/apps/shop');
  assert.equal(projectOf('/work/board/other', dirs), '/work/board');
  assert.equal(projectOf('/work/boardgame', dirs), null);
  const all = [kept('local_lead', { cwd: '/work/board' }), kid('local_k1', '/work/board/apps/shop/.claude/worktrees/a'), kid('local_k2', '/work/board/.claude/worktrees/b'), kid('local_k3', '/work/board/apps/shop')];
  assert.deepEqual(owners(all, dirs), { '/work/board': [], '/work/board/apps/shop': ['local_lead'] });
});

test('an archived chat, or one without a line, does not show up', () => {
  const lead = kept('local_lead', { cwd: '/elsewhere', isArchived: true });
  const quiet = kept('local_quiet', { cwd: '/work/shop', postTurnSummary: undefined });
  assert.deepEqual(sessionsOf([lead, quiet, kept('local_c', { cwd: '/x', spawnedFrom: { sessionId: 'local_lead' } })], PROJECT).chats, []);
});

test('the newest chat comes first, and a session seen twice counts once', () => {
  const a = kept('local_a', { lastActivityAt: 10 });
  const { chats } = sessionsOf([a, { ...a, lastActivityAt: 30 }, kept('local_b', { lastActivityAt: 20 })], PROJECT);
  assert.deepEqual(chats.map((c) => c.id), ['local_a', 'local_b']);
});

test('files of any shape are read without an error, and a broken file is skipped', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'board-chats-'));
  const folder = join(dir, 'a', 'b');
  await mkdir(folder, { recursive: true });
  const write = (name, j) => writeFile(join(folder, `local_${name}.json`), typeof j === 'string' ? j : JSON.stringify(j));
  await write('good', file('local_good', { cwd: PROJECT }));
  await write('odd', { sessionId: 'local_odd', cwd: 5, title: { x: 1 }, postTurnSummary: { status_category: ['blocked'] }, spawnedFrom: 'x' });
  await write('broken', '{ not json');
  await write('empty', {});
  const was = process.env.AGENT_BOARD_SESSIONS;
  process.env.AGENT_BOARD_SESSIONS = dir;
  try {
    const r = await readSessions(PROJECT);
    assert.equal(r.found, true);
    assert.deepEqual(r.chats.map((c) => c.id), ['local_good']);
    assert.ok(r.sessions.every((s) => !('waitsFor' in s) && !('spawnedBy' in s) && !('cwd' in s)));
  } finally {
    if (was === undefined) delete process.env.AGENT_BOARD_SESSIONS; else process.env.AGENT_BOARD_SESSIONS = was;
  }
});

const chat = { id: 'local_a', title: 'Plan the <b>release</b>', line: 'Pick <img src=x onerror=alert(1)> one **now**', link: 'claude://claude.ai/epitaxy/local_a', lastActivityAt: 1 };

test('Home shows a waiting chat as a row with its title, the line and the button, as plain text', () => {
  const html = waitingChatHtml(chat, '25 min ago');
  assert.match(html, /Plan the &lt;b&gt;release&lt;\/b&gt;/);
  assert.match(html, /Pick &lt;img src=x onerror=alert\(1\)&gt; one \*\*now\*\*/);
  assert.doesNotMatch(html, /<img|<b>|<strong>\*\*/);
  assert.match(html, /25 min ago/);
  assert.match(html, /<a class="button quiet" href="claude:\/\/claude.ai\/epitaxy\/local_a">Open in Claude/);
});

test('what waits is one list: chats, then reviews, then briefs; nothing waits when it is empty', () => {
  const cards = [{ id: 'b', column: 'brief' }, { id: 'r', column: 'review' }, { id: 'x', column: 'building' }];
  assert.deepEqual(waitingOf({ cards, chats: [chat] }).map((x) => x.chat?.id ?? x.card.id), ['local_a', 'r', 'b']);
  assert.deepEqual(waitingOf({ cards: [], chats: [] }), []);
  assert.deepEqual(waitingOf({ cards: [] }), []);
  assert.match(waitingHeadHtml(0, '<i></i>'), /Nothing is waiting for you/);
  assert.doesNotMatch(waitingHeadHtml(1), /Nothing/);
  assert.match(waitingHeadHtml(1), /Waiting for you/);
});

test('the line from a chat is kept out of the files the board writes and the requests to GitHub', async () => {
  for (const f of ['src/requests.mjs', 'src/answers.mjs', 'src/github.mjs', 'src/fixes.mjs', 'src/review-answers.mjs', 'src/order.mjs']) {
    assert.doesNotMatch(await readFile(new URL(`../${f}`, import.meta.url), 'utf8'), /waitsFor|\.chats\b|postTurnSummary/, f);
  }
});

// A session file as Claude desktop writes it, in a folder of invented sessions that the board is told to read.
async function sessionFolder(files) {
  const dir = await mkdtemp(join(tmpdir(), 'board-chats-files-'));
  const folder = join(dir, 'a', 'b');
  await mkdir(folder, { recursive: true });
  for (const [id, over] of files) await writeFile(join(folder, `${id}.json`), JSON.stringify(file(id, over)));
  return dir;
}

test('who started a session is read from the file itself: the session never waits, and its starter shows at the project it started it in', async () => {
  const dir = await sessionFolder([
    ['local_lead', { cwd: '/work/lead-folder' }],
    ['local_coder', { cwd: '/work/shop/.claude/worktrees/y', spawnedFrom: { sessionId: 'local_lead' } }],
    ['local_odd', { cwd: '/work/shop', spawnedFrom: 'local_lead' }],
  ]);
  const was = process.env.AGENT_BOARD_SESSIONS;
  process.env.AGENT_BOARD_SESSIONS = dir;
  try {
    // The coder waits too, but another session started it. A spawnedFrom that is no object means nobody started it.
    const dirs = [PROJECT, '/work/lead-folder'];
    const shop = await readSessions(PROJECT, dirs);
    assert.deepEqual(shop.chats.map((c) => c.id).sort(), ['local_lead', 'local_odd']);
    assert.equal(shop.sessions.length, 2);
    assert.deepEqual((await readSessions('/work/lead-folder', dirs)).chats.map((c) => c.id), []);
  } finally {
    if (was === undefined) delete process.env.AGENT_BOARD_SESSIONS; else process.env.AGENT_BOARD_SESSIONS = was;
    await removeTempDir(dir);
  }
});

const run = promisify(execFile);
const here = new URL('..', import.meta.url).pathname;
const element = () => ({ addEventListener() {}, click() {}, focus() {}, value: '', textContent: '' });

test('the server hands over the chats of each project, weighed against the folders of the other projects, and Home lists them under "Waiting for you"', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-chats-server-'));
  const folders = { shop: join(root, 'shop'), blog: join(root, 'blog') };
  const sessions = await sessionFolder([
    // The lead runs in the shop's folder, but started two sessions in the blog's and one in the shop's: it belongs to the blog.
    ['local_lead', { title: 'Plan the blog', cwd: folders.shop }],
    ['local_k1', { cwd: folders.blog, spawnedFrom: { sessionId: 'local_lead' }, postTurnSummary: undefined }],
    ['local_k2', { cwd: join(folders.blog, '.claude', 'worktrees', 'a'), spawnedFrom: { sessionId: 'local_lead' }, postTurnSummary: undefined }],
    ['local_k3', { cwd: folders.shop, spawnedFrom: { sessionId: 'local_lead' }, postTurnSummary: undefined }],
    ['local_plain', { title: 'Shop question', cwd: folders.shop }],
  ]);
  let server;
  try {
    for (const n of ['server.mjs', 'src', 'public', 'team']) await cp(join(here, n), join(root, n), { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'shop', name: 'Shop', dir: folders.shop }, { id: 'blog', name: 'Blog', dir: folders.blog }] }));
    // The projects have no repository, so nothing asks GitHub. A gh that fails and writes down every call would show it.
    await mkdir(join(root, 'bin'));
    await writeFile(join(root, 'bin', 'gh'), `#!/bin/sh\necho "$@" >> "${join(root, 'gh-calls.txt')}"\nexit 1\n`);
    await chmod(join(root, 'bin', 'gh'), 0o755);
    const env = { ...process.env, AGENT_BOARD_SESSIONS: sessions, PATH: `${join(root, 'bin')}:${process.env.PATH}` };
    const started = await startServer({ cwd: root, env });
    server = started.server;
    const { port } = started;
    const get = async (id) => (await fetch(`http://localhost:${port}/api/projects/${id}`)).json();
    const [shop, blog] = [await get('shop'), await get('blog')];
    assert.deepEqual(shop.chats.map((c) => c.id), ['local_plain']);
    assert.deepEqual(blog.chats.map((c) => c.id), ['local_lead']);
    assert.deepEqual(Object.keys(blog.chats[0]).sort(), ['id', 'lastActivityAt', 'line', 'link', 'title']);
    assert.equal(blog.chats[0].line, 'Choose the cheaper plan or the faster one.');
    // Home draws them as rows under the heading "Waiting for you", before anything else that waits.
    globalThis.document = { getElementById: element };
    const { homeHtml } = await import('../public/home.js');
    // A project without a ticket on GitHub shows its start page on Home, so these two are given a running project's Home: `steps` is null then.
    const home = (d) => homeHtml({ ...d, steps: null }, { project: d.id, view: 'home', item: null });
    const page = home(blog);
    const box = page.slice(page.indexOf('Waiting for you'));
    assert.ok(page.includes('<h2>Waiting for you</h2>'));
    assert.doesNotMatch(page, /Nothing is waiting for you/);
    assert.match(box.slice(0, box.indexOf('</section>')), /<li class="verdict chat">[\s\S]*Plan the blog[\s\S]*Choose the cheaper plan or the faster one\.[\s\S]*Open in Claude/);
    assert.match(home(shop), /<h2>Waiting for you<\/h2>[\s\S]*Shop question/);
    assert.doesNotMatch(home(shop), /Plan the blog/);
    // Home must know when nobody can tell who has the turn: without one readable session the server says so, and only then.
    assert.equal(blog.sessionsUnread, undefined);
    await rm(sessions, { recursive: true, force: true });
    assert.equal((await get('blog')).sessionsUnread, true);
    assert.equal(await readFile(join(root, 'gh-calls.txt'), 'utf8').catch(() => ''), '');
  } finally {
    delete globalThis.document;
    if (server) {
      server.kill();
      await new Promise((resolve) => (server.exitCode !== null ? resolve() : server.once('close', resolve)));
    }
    await removeTempDir(sessions);
    await removeTempDir(root);
  }
});
