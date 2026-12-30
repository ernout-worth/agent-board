// The agents and the pause (AB-237): `next`, who is at work, the one request after Play, the prompts and what the page says.
// Everything here is invented and runs in a temporary folder: no test writes in the board's own data/.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { overviewHtml } from '../public/overview.js';
import { pauseLineHtml } from '../public/pause.js';
import { QUIET_AFTER, workByProject } from '../src/local.mjs';
import { pauseWithTeam, playStage, standOf, STEP_MAX } from '../src/pause.mjs';
import { runWatch, spawnWatch } from './ports.mjs';
import { startInstructions } from '../src/team.mjs';
import { board, later, sleep } from './board-on-fake.mjs';
import { issue } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const run = promisify(execFile);
const settings = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));

/** A board on a copy of the code, with session files of its own. `team` runs a command as the session `session`. */
async function running(t) {
  const b = await board(t, { start: { issues: [issue(1)], prs: [] }, refreshSeconds: 1 });
  const sessions = await mkdtemp(join(tmpdir(), 'agent-board-sessions-'));
  t.after(() => removeTempDir(sessions));
  const data = join(b.dir, 'data', 'p');
  const env = (session) => {
    const { CLAUDE_CODE_HOST_SESSION_ID: _, ...rest } = b.env;
    return { ...rest, AGENT_BOARD_SESSIONS: sessions, ...(session && { CLAUDE_CODE_HOST_SESSION_ID: session }) };
  };
  return {
    ...b, data, sessions, env,
    notes: async () => Promise.all((await readdir(join(data, 'waiting-for-play')).catch(() => [])).sort().map(async (f) => JSON.parse(await readFile(join(data, 'waiting-for-play', f), 'utf8')))),
    pause: async (paused) => assert.equal((await b.post('pause', { paused })).status, 200),
    team: (session, ...args) => run(process.execPath, ['team.mjs', ...args], { cwd: b.dir, env: env(session), timeout: 30_000 }),
  };
}
const fails = (words) => (e) => {
  assert.equal(e.code, 1);
  assert.match(e.stderr, words);
  return true;
};

test('`next` says "Go on." while it plays, and on pause leaves one note per session that goes after Play', async (t) => {
  const b = await running(t);
  assert.equal((await b.team('local_one', 'next', 'p', 'write the test')).stdout, 'Go on.\n');
  await b.pause(true);
  await assert.rejects(b.team('local_one', 'next', 'p', 'write the test'), fails(/Do not begin this: save what you have and end your turn\. The lead tells you when it goes on\./));
  await assert.rejects(b.team('local_one', 'next', 'p', `open the\npull request ${'x'.repeat(300)}`), fails(/Invented is on pause/));
  await assert.rejects(b.team(null, 'next', 'p', 'review it'), fails(/Name your next step in your report\./));
  const notes = await b.notes();
  assert.deepEqual(notes.map((n) => n.session), ['local_one']);
  assert.ok(notes[0].step.startsWith('open the pull request x') && notes[0].step.length === STEP_MAX && notes[0].at, JSON.stringify(notes));
  await writeFile(join(b.data, 'auto-merge', 'pause.json'), '{ half');
  await assert.rejects(b.team('local_two', 'next', 'p', 'build'), fails(/Do not begin this/));
  await b.get();
  await b.pause(false);
  assert.equal((await b.team('local_one', 'next', 'p', 'open the pull request')).stdout, 'Go on.\n');
  assert.deepEqual((await b.notes()).map((n) => n.session), ['local_two']);
});

test('`next` refuses in a linked copy of the board and names the board’s own folder', async (t) => {
  const b = await running(t);
  await writeFile(join(b.dir, '.git'), 'gitdir: /invented/board/.git/worktrees/one\n');
  await assert.rejects(b.team('local_one', 'next', 'p', 'build'), fails(/linked copy of the board.*node "\/invented\/board\/team\.mjs" next/s));
});

const NOW = Date.parse('2030-01-01T12:00:00Z');
const MINUTE = 60_000;
/** A session in the folder `cwd`, in a turn unless `ended`. */
const session = (id, cwd, { ended = false, quiet = MINUTE, ...more } = {}) => ({
  id, title: `Title ${id}`, link: `claude://claude.ai/epitaxy/${id}`, cwd, originCwd: cwd, lastActivityAt: NOW - quiet, isArchived: false, spawnedBy: null,
  work: ended ? { turnEdgeAt: NOW - quiet, userAt: NOW - quiet - 10_000 } : { turnEdgeAt: NOW - quiet - 20_000, userAt: NOW - quiet - 19_000 }, ...more,
});

test('who is at work: every role and the chat of the lead, each under one project', () => {
  const dirs = ['/code/board', '/code/shop', '/code/cart'];
  const all = [
    session('lead', '/code/board'),
    session('coder', '/code/shop/.claude/worktrees/one', { spawnedBy: 'lead' }),
    session('reviewer', '/code/shop/.claude/worktrees/two', { spawnedBy: 'lead' }),
    session('cart', '/code/cart', { spawnedBy: 'lead', ended: true }),
    session('old', '/code/cart', { isArchived: true }),
    session('silent', '/code/cart', { quiet: QUIET_AFTER + MINUTE }),
    session('elsewhere', '/code/other'),
  ];
  const by = workByProject(all, dirs, NOW);
  assert.deepEqual(dirs.map((d) => by.get(d).map((s) => `${s.id} ${s.state}`)), [[], ['lead work', 'coder work', 'reviewer work'], ['silent silent']]);
});

test('"stands still" is only said when nobody is at work and nothing could hide a session', () => {
  const pause = { paused: true, since: new Date(NOW).toISOString() };
  const at = (quiet, state) => ({ id: 'a', title: 'DEMO-1: One', link: 'x', state, lastActivityAt: NOW - quiet });
  assert.deepEqual(standOf({ found: true, inTurn: [at(MINUTE, 'work')] }, pause), { kind: 'work', at: [{ id: 'a', title: 'DEMO-1: One', link: 'x' }] });
  assert.deepEqual(standOf({ found: true, inTurn: [] }, pause), { kind: 'still' });
  assert.equal(standOf({ found: false, inTurn: [] }, pause).kind, 'unknown');
  assert.deepEqual(standOf({ found: true, inTurn: [at(10 * MINUTE, 'silent')] }, pause), { kind: 'unknown', why: 'DEMO-1: One went silent without ending its turn' });
  assert.deepEqual(standOf({ found: true, inTurn: [at(7 * 24 * 60 * MINUTE, 'silent')] }, pause), { kind: 'still' });
  assert.equal(standOf({ found: true, inTurn: [], unreadAt: NOW - MINUTE }, pause).kind, 'unknown');
  assert.equal(standOf({ found: true, inTurn: [], unreadAt: NOW - 24 * 60 * MINUTE }, pause).kind, 'still');
  // Without a time since when, nobody's silence is old news.
  assert.equal(standOf({ found: true, inTurn: [at(7 * 24 * 60 * MINUTE, 'silent')] }, { paused: true, since: null }).kind, 'unknown');
});

/** Starts `watch` and gives what it printed once it ends, or null when it is still waiting after a while. */
async function watched(t, b, wait = 20_000) {
  const watch = spawnWatch(['p'], { cwd: b.dir, env: b.env(null) });
  t.after(() => watch.kill());
  let out = '';
  watch.stdout.on('data', (c) => (out += c));
  const ended = new Promise((resolve) => watch.on('close', () => resolve(true)));
  const done = await Promise.race([ended, sleep(wait).then(() => false)]);
  if (!done) watch.kill();
  return done ? JSON.parse(out) : null;
}

test('after Play `watch` gives one request with every note, first, until `play-taken`; and again after the next Play', async (t) => {
  const b = await running(t);
  const file = (id, more) => writeFile(join(b.sessions, `${id}.json`), JSON.stringify({ sessionId: id, cwd: '/nowhere', lastActivityAt: Date.now(), ...more }));
  await file('local_one', { title: 'DEMO-1: One' });
  await file('local_two', { title: 'Two' });
  await mkdir(join(b.data, 'briefs'), { recursive: true });
  await writeFile(join(b.data, 'briefs', 'shop.md'), '# Shop\nStatus: draft\n');
  await b.pause(true);
  await assert.rejects(b.team(null, 'play-taken', 'p'), fails(/There is no Play to take/));
  await assert.rejects(b.team('local_one', 'next', 'p', 'open the pull request'));
  await assert.rejects(b.team('local_two', 'next', 'p', 'write the report'));
  await mkdir(join(b.data, 'answers', 'shop'), { recursive: true });
  await writeFile(join(b.data, 'answers', 'shop', '1.json'), JSON.stringify({ n: 1, question: 'Which colour?', choice: 'Green', status: 'new', at: later() }));
  await b.pause(false);
  const status = (await b.team(null, 'status', 'p')).stdout;
  assert.match(status, /## Waits to go on after the pause\n- DEMO-1: One: open the pull request\n- Two: write the report/);

  const given = await watched(t, b);
  assert.equal(given.length, 2, JSON.stringify(given));
  const after = `node team.mjs play-taken p ${(await b.get()).pause.changedAt}`;
  assert.deepEqual(given[0], {
    kind: 'play', project: 'p', after,
    notes: [
      { to: 'local_one', title: 'DEMO-1: One', message: 'The project plays again. Run `next` first, then go on with: open the pull request' },
      { to: 'local_two', title: 'Two', message: 'The project plays again. Run `next` first, then go on with: write the report' },
    ],
  });
  assert.match(JSON.stringify(given[1]), /Which colour/);
  await b.team(null, ...after.split(' ').slice(2));
  await b.team(null, 'brief-done', 'p', 'shop', '1');
  assert.equal(await watched(t, b, 5000), null);
  await b.pause(true);
  await b.pause(false);
  assert.equal((await watched(t, b))[0].kind, 'play');
});

test('`play-taken` takes the Play the lead was handed, and drops the notes of sessions that are archived or gone', async (t) => {
  const b = await running(t);
  const file = (id, more) => writeFile(join(b.sessions, `${id}.json`), JSON.stringify({ sessionId: id, title: id, cwd: '/nowhere', lastActivityAt: Date.now(), ...more }));
  await file('local_open');
  await file('local_shut', { isArchived: true });
  await b.pause(true);
  for (const id of ['local_open', 'local_shut', 'local_gone']) await assert.rejects(b.team(id, 'next', 'p', 'build'));
  await b.pause(false);
  const [first] = await watched(t, b);
  await b.pause(true);
  await b.pause(false);
  // The command of the earlier Play: the later one is still to be taken, and no note is dropped.
  await b.team(null, ...first.after.split(' ').slice(2));
  assert.equal((await b.notes()).length, 3);
  const [second] = await watched(t, b);
  assert.notEqual(second.after, first.after);
  await b.team(null, ...second.after.split(' ').slice(2));
  assert.deepEqual((await b.notes()).map((n) => n.session), ['local_open']);
  assert.equal(await watched(t, b, 5000), null);
});

test('`open` says who is at work and who waits, also for a project without tickets', async (t) => {
  const b = await board(t, { start: { issues: [], prs: [] }, refreshSeconds: 1 });
  const open = async () => (await run(process.execPath, ['team.mjs', 'open', 'p'], { cwd: b.dir, env: b.env, timeout: 30_000 })).stdout;
  assert.doesNotMatch(await open(), /nobody is at work|Waits to go on/);
  assert.equal((await b.post('pause', { paused: true })).status, 200);
  await assert.rejects(run(process.execPath, ['team.mjs', 'next', 'p', 'draw the map'], { cwd: b.dir, env: { ...b.env, CLAUDE_CODE_HOST_SESSION_ID: 'local_x' } }));
  const said = await open();
  assert.match(said, /Stands still: nobody is at work\./);
  assert.match(said, /## Waits to go on after the pause\n- Invented: draw the map/);
});

test('`status` says who is at work, and names a note that can’t be read', async (t) => {
  const b = await running(t);
  await mkdir(join(b.data, 'waiting-for-play'), { recursive: true });
  await writeFile(join(b.data, 'waiting-for-play', 'local_bad.json'), '{ half');
  await b.pause(true);
  const status = (await b.team(null, 'status', 'p')).stdout;
  // No session file at all: the board does not know.
  assert.match(status, /Can’t tell whether it stands still: the sessions on this computer could not be read\./);
  assert.match(status, /## Could not be read\n- The board can’t read data\/p\/waiting-for-play\/local_bad\.json/);
  const page = (await b.get()).pause;
  // The server of the test has a session file of its own, which is not at work in this project.
  assert.deepEqual([page.stands.kind, page.unread.length], ['still', 1]);
});

test('the prompt of every role names team/pause.md and the full command, and every role file points to it', async () => {
  const project = { id: 'shop', name: 'Shop', repo: 'o/r', roles: ['security', 'tester'] };
  const card = { id: '1', key: 'AB-1', name: 'Thing', number: 1, url: 'u', column: 'ready', pr: { number: 2, url: 'u2', headSha: 'a', branch: 'b' }, report: { headSha: 'a', findings: [] }, reportCurrent: true, dependsOn: [], waitsOn: [] };
  for (const role of Object.keys(settings.roles).filter((r) => r !== 'lead')) {
    const target = ['designer', 'architect'].includes(role) ? { brief: { slug: 'x', name: 'X', status: 'approved', path: '/b', body: '' } } : role === 'tester' ? {} : { card };
    const started = startInstructions({ role, project, target, settings, boardDir: '/board', securityDoc: true });
    // A role that is stronger than the lead waits first; its brief follows.
    const prompt = started.then?.message ?? started.prompt;
    assert.match(prompt, new RegExp(`/board/team/roles/${role}\\.md\`\n- \`/board/team/pause\\.md\`: before each step, run \`node "/board/team\\.mjs" next shop "<what you do next>"\``), role);
  }
  for (const role of Object.keys(settings.roles)) assert.match(await readFile(new URL(`../team/roles/${role}.md`, import.meta.url), 'utf8'), /before each step, also when you know of no pause, do what `team\/pause\.md` says/, role);
});

const AT = { kind: 'work', at: [{ id: 'a', title: 'Fix <b> & more', link: 'claude://claude.ai/epitaxy/a' }] };
const view = (over) => ({ paused: true, since: '2030-01-01T12:00:00.000Z', changedAt: '2030-01-01T12:00:00.000Z', notice: null, notes: [], unread: [], ...over });
const project = (pause) => ({ id: 'shop', code: 'S1CD', name: 'Shop', pause, auto: { fix: { on: false }, merge: { on: false } }, cards: [], briefs: [], chats: [], choices: [], specQuestions: 0 });

test('the line and Overview say who is finishing, that it stands still or that the board can’t tell', () => {
  const two = { kind: 'work', at: [...AT.at, { id: 'b', title: 'Two', link: 'claude://claude.ai/epitaxy/b' }] };
  assert.match(pauseLineHtml(project(view({ stands: AT }))), /1 is finishing its step: <a href="claude:\/\/claude\.ai\/epitaxy\/a">Fix &lt;b&gt; &amp; more<\/a>\./);
  assert.match(pauseLineHtml(project(view({ stands: two }))), /2 are finishing their step: <a [^>]*>[^<]*<\/a>, <a [^>]*>Two<\/a>\./);
  assert.match(pauseLineHtml(project(view({ stands: { kind: 'still' } }))), /class="tag holds">.*Stands still: nobody is at work\./);
  const unknown = pauseLineHtml(project(view({ stands: { kind: 'unknown', why: '<x> went silent' } })));
  assert.match(unknown, /Can’t tell whether it stands still: &lt;x&gt; went silent\./);
  assert.doesNotMatch(unknown, /nobody is at work/);
  const over = (stands) => overviewHtml({ projects: [project(view({ stands }))] });
  assert.match(over(two), />2 finishing</);
  assert.doesNotMatch(over(two), /Two/);
  assert.match(over({ kind: 'still' }), /class="tag holds">.*Stands still</);
  assert.match(over({ kind: 'unknown', why: 'x' }), />Can’t tell</);
});

test('after Play the line first says it is on its way, then that the lead is busy, and only without a lead what to paste', () => {
  const plays = view({ paused: false, since: null });
  for (const [playStage, text] of [['soon', 'Play is on. The lead hears it within a minute or two.'], ['busy', 'Play is on. The lead is busy and hears it after this step.']]) {
    // No command, no button and no mark that asks for something.
    assert.equal(pauseLineHtml(project({ ...plays, playWaits: true, playStage })), `<p class="pause-line">${text}</p>`);
    assert.equal(pauseLineHtml(project({ ...plays, playWaits: false, playStage })), '', 'taken');
    assert.match(pauseLineHtml(project({ ...plays, playWaits: true, playStage, unread: ['A <problem>.'] })), /step\.|two\. A &lt;problem&gt;\./);
  }
  const line = pauseLineHtml(project({ ...plays, playWaits: true, playStage: 'away' }));
  assert.match(line, /The lead has not picked up Play yet\. Is no chat with the lead open\? Paste this in a new session in Claude desktop, in the agent-board folder\./);
  assert.match(line, /data-copy="\/team S1CD"/);
  assert.equal(pauseLineHtml(project({ ...plays, playWaits: false })), '');
  assert.match(pauseLineHtml(project({ ...plays, playWaits: false, unread: ['The board can’t read data/shop/play-taken.json (it is half).'] })), /play-taken\.json/);
});

test('the lead counts under one project also in `status` and `open`', async (t) => {
  const b = await running(t);
  const shared = { name: 'Invented', repo: 'o/r' };
  const at = (id) => join(b.dir, 'data', id);
  await writeFile(join(b.dir, 'config.json'), JSON.stringify({ port: 1, projects: [{ ...shared, id: 'p', code: 'P1AB', dir: at('p') }, { ...shared, id: 'q', name: 'Other', code: 'Q2CD', dir: at('q') }] }));
  const file = (id, folder, more) => writeFile(join(b.sessions, `${id}.json`), JSON.stringify({ sessionId: id, title: id, cwd: at(folder), lastActivityAt: Date.now(), ...more }));
  // The lead runs in the folder of p; what it started runs in q.
  await file('local_lead', 'p');
  await file('local_coder', 'q', { isArchived: true, spawnedFrom: { sessionId: 'local_lead' } });
  for (const id of ['p', 'q']) {
    await mkdir(join(b.dir, 'data', id, 'auto-merge'), { recursive: true });
    await writeFile(join(b.dir, 'data', id, 'auto-merge', 'pause.json'), JSON.stringify({ paused: true, changedAt: new Date().toISOString() }));
  }
  for (const command of ['status', 'open']) {
    assert.match((await b.team(null, command, 'p')).stdout, /Stands still: nobody is at work\./, command);
    assert.match((await b.team(null, command, 'q')).stdout, /1 is finishing its step: local_lead\./, command);
  }
});

test('two minutes after Play the lead is busy or away, and a time that is not right never counts as just now', () => {
  const at = Date.parse('2030-01-01T12:00:00.000Z');
  const lead = { found: true, inTurn: [{ lead: true, state: 'work' }] };
  const stage = (ago, sessions, changedAt = new Date(at).toISOString()) => playStage(changedAt, sessions, at + ago);
  assert.deepEqual([stage(0, lead), stage(119_999, { found: true }), stage(120_000, lead), stage(120_000, { found: true, inTurn: [] })], ['soon', 'soon', 'busy', 'away']);
  assert.equal(stage(3600e3, { found: false, inTurn: lead.inTurn }), 'away', 'the sessions can’t be read');
  assert.equal(stage(3600e3, { found: true, inTurn: [{ lead: true, state: 'silent' }, { state: 'work' }] }), 'away');
  for (const changedAt of [new Date(at + 3600e3).toISOString(), 'soon', '', null]) {
    assert.equal(stage(0, { found: true }, changedAt), 'away', String(changedAt));
    assert.equal(stage(0, lead, changedAt), 'busy', String(changedAt));
  }
});

test('the lead is a chat nobody started, with no other role and no ticket in its title, and of this project', () => {
  const now = Date.now();
  const session = (id, title, cwd, more = {}) => ({ id, title, cwd, originCwd: cwd, lastActivityAt: now, ...more });
  const work = workByProject([
    session('lead', 'Invented board', '/a'),
    session('coder', 'AB-1 · Water', '/a'),
    session('hand', 'Water the plants', '/a', { spawnedBy: 'lead' }),
    session('review', 'Review of PR #4', '/a'),
    session('plan', 'Plan: watering', '/a'),
    session('status', 'Status: Invented', '/a'),
    session('request', 'Request 3: more water', '/a'),
    session('other', 'Another lead', '/b'),
    session('gone', 'A silent lead', '/a', { lastActivityAt: now - 3 * 3600e3 }),
    session('closed', 'An archived lead', '/a', { isArchived: true }),
  ], ['/a', '/b'], now);
  const leads = (dir) => work.get(dir).filter((s) => s.lead && s.state === 'work').map((s) => s.id);
  assert.deepEqual([leads('/a'), leads('/b')], [['lead'], ['other']]);
});

test('`watch` hands out Play right after the click', async (t) => {
  const b = await running(t);
  await b.pause(true);
  await b.pause(false);
  assert.equal((await b.get()).pause.playStage, 'soon');
  const said = (await runWatch(['p'], { cwd: b.dir, env: b.env(null), timeout: 30_000 })).stdout;
  assert.match(said, /"kind": ?"play"/);
});

test('after two minutes the board looks at the sessions it read, to name a busy lead', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-stage-'));
  t.after(() => removeTempDir(root));
  const plays = { paused: false, changedAt: new Date(Date.now() - 3600e3).toISOString() };
  const stage = async (inTurn) => (await pauseWithTeam(root, 'p', plays, { found: true, inTurn })).playStage;
  assert.deepEqual([await stage([{ lead: true, state: 'work' }]), await stage([{ state: 'work' }])], ['busy', 'away']);
});
