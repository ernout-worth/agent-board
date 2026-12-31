// The board counts the tokens of the sessions (AB-126). Every session and transcript is invented and stands in a folder the test makes:
// no test reads the real folder of Claude.
import assert from 'node:assert/strict';
import { appendFile, chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, truncate, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { claudeProjects } from '../src/local.mjs';
import { createRecorder } from '../src/recorder.mjs';
import { createTokenCounter, markOf, openPlain, workParts } from '../src/tokens.mjs';
import { board } from './board-on-fake.mjs';
import { removeTempDir } from './temp-dir.mjs';

const MADE = Date.UTC(2026, 0, 5, 8);
const at = (minutes) => new Date(MADE + minutes * 60_000).toISOString();
const SECRET = 'INVENTED-SECRET';
/** A line of an answer: [new input, written to memory, from memory, output]. */
const answer = (id, minutes, [input, made, memory, output] = [1, 20, 300, 4000], over = {}) =>
  `${JSON.stringify({ type: 'assistant', timestamp: at(minutes), message: { id, content: [{ type: 'text', text: SECRET }], usage: { input_tokens: input, cache_creation_input_tokens: made, cache_read_input_tokens: memory, output_tokens: output } }, ...over })}\n`;
const user = (minutes) => `${JSON.stringify({ type: 'user', timestamp: at(minutes), message: { content: SECRET } })}\n`;

async function place(t) {
  const dir = await mkdtemp(join(tmpdir(), 'board-tokens-'));
  const was = { AGENT_BOARD_SESSIONS: process.env.AGENT_BOARD_SESSIONS, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
  t.after(async () => {
    for (const [name, value] of Object.entries(was)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await removeTempDir(dir);
  });
  Object.assign(process.env, { AGENT_BOARD_SESSIONS: join(dir, 'sessions'), CLAUDE_CONFIG_DIR: join(dir, 'claude') });
  await mkdir(join(dir, 'sessions'));
  const projects = ['shop', 'blog'].map((id) => ({ id, dir: join(dir, id) }));
  const log = [];
  const file = (path) => join(dir, 'claude', 'projects', path);
  const write = async (path, text) => {
    await mkdir(join(file(path), '..'), { recursive: true });
    await writeFile(file(path), text);
  };
  const session = (id, more = {}) => writeFile(join(dir, 'sessions', `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, cliSessionId: `cli-${id}`, title: `Invented ${id}`, cwd: join(dir, 'shop'), createdAt: MADE, lastActivityAt: MADE, ...more }));
  const start = (more = {}) => createTokenCounter({ root: dir, now: () => MADE, log: (...line) => log.push(line.join(' ')), ...more });
  const counter = start();
  const kept = (id, project = 'shop') => readFile(join(dir, 'data', project, 'numbers', 'sessions', `local_${id}.json`), 'utf8').then(JSON.parse, (e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
  const status = async (project = 'shop') => JSON.parse(await readFile(join(dir, 'data', project, 'numbers', 'counted.json'), 'utf8'));
  /** All that is in the board's data, as one text. */
  const data = async () => (await Promise.all((await readdir(join(dir, 'data'), { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => readFile(join(e.parentPath ?? e.path, e.name), 'utf8')))).join('\n');
  return { dir, projects, log, file, write, session, start, count: (by = counter) => by.count(projects), kept, status, data };
}

test('one answer on several lines counts once, also when the reading stopped between them, and with its last number', async (t) => {
  const p = await place(t);
  await p.session('a');
  const line = answer('msg_1', 1);
  await p.write('one/cli-a.jsonl', user(0) + line + line);
  await p.count();
  assert.deepEqual((await p.kept('a')).tens, { [at(0)]: [4021, 300] });
  // Another board, so nothing is remembered but what is in the file. The next line has a higher number, and an hour later stands a new answer.
  await appendFile(p.file('one/cli-a.jsonl'), line + answer('msg_1', 11, [1, 20, 300, 4005]) + answer('msg_2', 61));
  await p.count(p.start());
  assert.deepEqual((await p.kept('a')).tens, { [at(0)]: [4026, 300], [at(60)]: [4021, 300] });
  assert.deepEqual(await p.status(), { counting: false, at: at(0) });
});

test('a copy from before the session was made does not count, a moved transcript counts once, and agents of its own count', async (t) => {
  const p = await place(t);
  await p.session('a', { priorCliSessionIds: ['cli-before'] });
  await p.write('one/cli-a.jsonl', answer('msg_copy', -1) + answer('msg_1', 0, [1, 0, 0, 0]));
  await p.write('two/cli-a.jsonl', answer('msg_copy', -1) + answer('msg_1', 0, [1, 0, 0, 0]) + answer('msg_2', 1, [2, 0, 0, 0]));
  const [old, young] = [new Date(MADE), new Date(MADE + 60_000)];
  await utimes(p.file('one/cli-a.jsonl'), old, old);
  await utimes(p.file('two/cli-a.jsonl'), young, young);
  // From before the session began again. The answer that both have counts once.
  await p.write('one/cli-before.jsonl', answer('msg_1', 0, [1, 0, 0, 0]) + answer('msg_0', 0, [40, 0, 0, 0]));
  await appendFile(p.file('two/cli-a.jsonl'), answer('msg_0', 12, [40, 0, 0, 0]));
  await utimes(p.file('two/cli-a.jsonl'), young, young);
  // The other way round: the newest is in the folder that comes first.
  await p.session('b');
  await p.write('one/cli-b.jsonl', answer('msg_5', 0, [5, 0, 0, 0]));
  await p.write('two/cli-b.jsonl', answer('msg_6', 0, [6, 0, 0, 0]));
  await utimes(p.file('one/cli-b.jsonl'), young, young);
  await utimes(p.file('two/cli-b.jsonl'), old, old);
  await p.write('one/cli-a/subagents/agent-1.jsonl', answer('msg_3', 2, [100, 0, 0, 0]));
  await p.write('one/cli-a/subagents/deeper/agent-2.jsonl', answer('msg_4', 2, [1000, 0, 0, 0]));
  await p.count();
  assert.deepEqual((await p.kept('a')).tens, { [at(0)]: [1143, 0] });
  assert.deepEqual((await p.kept('b')).tens, { [at(0)]: [5, 0] });
});

test('reading in parts gives the same as at once, half a last line waits, and a shorter file is counted again', async (t) => {
  const p = await place(t);
  const all = answer('msg_1', 1) + user(2) + answer('msg_2', 3) + answer('msg_3', 12);
  for (const id of ['once', 'parts']) await p.session(id);
  await p.write('one/cli-once.jsonl', all);
  const half = answer('msg_1', 1).length + 50;
  await p.write('one/cli-parts.jsonl', all.slice(0, half));
  await p.count();
  assert.deepEqual((await p.kept('parts')).tens, { [at(0)]: [4021, 300] });
  assert.equal((await p.kept('parts')).broken, undefined);
  for (const [from, to] of [[half, half + 300], [half + 300, all.length]]) {
    await appendFile(p.file('one/cli-parts.jsonl'), all.slice(from, to));
    await p.count();
  }
  const [once, parts] = [await p.kept('once'), await p.kept('parts')];
  assert.deepEqual(once.tens, { [at(0)]: [8042, 600], [at(10)]: [4021, 300] });
  assert.deepEqual(parts.transcripts['cli-parts'], once.transcripts['cli-once']);
  assert.deepEqual(parts.tens, once.tens);

  await truncate(p.file('one/cli-parts.jsonl'), answer('msg_1', 1).length);
  await p.count();
  assert.deepEqual((await p.kept('parts')).tens, { [at(0)]: [4021, 300] });
  // Longer than what was read, but what was read does not end where a line ends: another file.
  await p.write('one/cli-parts.jsonl', answer('msg_other_and_longer', 1, [7, 0, 0, 0]) + answer('msg_9', 1, [1, 0, 0, 0]));
  await p.count();
  assert.deepEqual((await p.kept('parts')).tens, { [at(0)]: [8, 0] });
});

test('what was read is not read again', async (t) => {
  const p = await place(t);
  await p.session('a');
  const first = answer('msg_1', 1, [1, 0, 0, 0]);
  await p.write('one/cli-a.jsonl', first);
  await p.count();
  // The same length, so only who reads from the start sees it.
  await p.write('one/cli-a.jsonl', first.replace('"input_tokens":1', '"input_tokens":9') + answer('msg_2', 1, [2, 0, 0, 0]));
  await p.count();
  assert.deepEqual((await p.kept('a')).tens, { [at(0)]: [3, 0] });
});

test('a line that is far too long is skipped and counted, once it has ended', async (t) => {
  const p = await place(t);
  await p.session('a');
  const counter = p.start({ longest: 300_000 });
  const long = `{"text":"${'x'.repeat(900_000)}"}`;
  await p.write('one/cli-a.jsonl', answer('msg_1', 1, [1, 0, 0, 0]) + long);
  await p.count(counter);
  assert.deepEqual([(await p.kept('a')).broken, (await p.kept('a')).tens], [undefined, { [at(0)]: [1, 0] }]);
  await appendFile(p.file('one/cli-a.jsonl'), `\n${answer('msg_2', 1, [2, 0, 0, 0])}`);
  await p.count(counter);
  assert.deepEqual([(await p.kept('a')).broken, (await p.kept('a')).tens], [1, { [at(0)]: [3, 0] }]);
});

test('only a plain file inside the folder is opened, also when a link was put there just now', async (t) => {
  const p = await place(t);
  await p.write('one/fine.jsonl', 'x');
  await mkdir(join(p.dir, 'far'));
  await writeFile(join(p.dir, 'far', 'x.jsonl'), 'x');
  await symlink(join(p.dir, 'far'), p.file('linked'));
  await symlink(p.file('one/fine.jsonl'), p.file('one/link.jsonl'));
  for (const path of ['linked/x.jsonl', 'one/link.jsonl', 'one']) assert.equal(await openPlain(p.file(path), claudeProjects()), null, path);
  const handle = await openPlain(p.file('one/fine.jsonl'), claudeProjects());
  assert.ok(handle);
  await handle.close();
});

test('a line longer than what is read at once is read whole', async (t) => {
  const p = await place(t);
  await p.session('a');
  const long = `${JSON.stringify({ type: 'assistant', timestamp: at(1), text: 'é'.repeat(400_000), message: { id: 'msg_1', usage: { input_tokens: 5 } } })}\n`;
  await p.write('one/cli-a.jsonl', long + long + answer('msg_2', 1, [1, 0, 0, 0]));
  await p.count();
  assert.deepEqual([(await p.kept('a')).tens, (await p.kept('a')).broken], [{ [at(0)]: [6, 0] }, undefined]);
});

test('a line that can’t be read is skipped and counted, and nothing of what it says comes out', async (t) => {
  const p = await place(t);
  await p.session('a', { title: 'LS-1 · Invented' });
  const wrong = [
    `{"type":"assistant","${SECRET}": ${SECRET}\n`,
    answer(`${SECRET}/../x`, 1),
    answer('msg_1', 1, [SECRET, 0, 0, 0]),
    answer('msg_2', 1, [-5, 0, 0, 0]),
    answer('msg_3', 1, undefined, { timestamp: SECRET }),
  ];
  const fine = [`"${SECRET}"\n`, 'null\n', '\n', user(1), answer('msg_4', 1, undefined, { message: { id: 'msg_4', content: SECRET } }), answer('msg_5', 1)];
  await p.write('one/cli-a.jsonl', [...wrong, ...fine].join(''));
  await p.count();
  await p.count();
  const kept = await p.kept('a');
  assert.deepEqual([kept.broken, kept.tens], [5, { [at(0)]: [4021, 300] }]);
  assert.deepEqual(p.log, ['Tokens: 5 lines of session local_a can’t be read, so they are not counted.']);
  // It grew, and the same lines are still wrong: said once.
  await appendFile(p.file('one/cli-a.jsonl'), user(2));
  await p.count();
  assert.equal(p.log.length, 1);
  assert.doesNotMatch((await p.data()) + p.log.join('\n'), new RegExp(SECRET));
});

test('a wrong number of tokens from memory makes a broken line, and the total stays a number', async (t) => {
  const p = await place(t);
  await p.session('a');
  await p.write('one/cli-a.jsonl', answer('msg_1', 1, [1, 0, 'many', 0]) + answer('msg_2', 1, [2, 0, 30, 0]));
  await p.count();
  assert.deepEqual([(await p.kept('a')).broken, (await p.kept('a')).tens], [1, { [at(0)]: [2, 30] }]);
});

test('a later line of an answer with a lower number changes nothing: the highest counts', async (t) => {
  const p = await place(t);
  await p.session('fresh');
  await p.session('memory');
  await p.write('one/cli-fresh.jsonl', answer('msg_1', 1, [50, 0, 300, 0]) + answer('msg_1', 1, [40, 0, 300, 0]));
  await p.write('one/cli-memory.jsonl', answer('msg_1', 1, [50, 0, 300, 0]) + answer('msg_1', 1, [50, 0, 200, 0]));
  await p.count();
  for (const id of ['fresh', 'memory']) assert.deepEqual([id, (await p.kept(id)).tens], [id, { [at(0)]: [50, 300] }]);
});

test('agents with the same file name under two transcripts of one session both count', async (t) => {
  const p = await place(t);
  await p.session('a', { priorCliSessionIds: ['cli-before'] });
  await p.write('one/cli-before/subagents/agent-1.jsonl', answer('msg_1', 1, [1, 0, 0, 0]));
  await p.write('one/cli-a/subagents/agent-1.jsonl', answer('msg_2', 1, [10, 0, 0, 0]));
  await p.count();
  assert.deepEqual((await p.kept('a')).tens, { [at(0)]: [11, 0] });
});

test('the file name of an agent, which can hold the words of its task, is not kept', async (t) => {
  const p = await place(t);
  await p.session('a');
  await p.write(`one/cli-a/subagents/${SECRET}/agent-${SECRET}.jsonl`, answer('msg_1', 1, [1, 0, 0, 0]));
  await p.count();
  assert.deepEqual((await p.kept('a')).tens, { [at(0)]: [1, 0] });
  assert.doesNotMatch((await p.data()) + p.log.join('\n'), new RegExp(SECRET));
});

test('the page gets nothing of a transcript, also not of a broken line', async (t) => {
  const p = await place(t);
  let files;
  const b = await board(t, {
    recordMs: 200,
    prepare: async (dir) => {
      const cwd = join(dir, 'data', 'p');
      files = join(cwd, 'numbers', 'sessions');
      await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, projects: [{ id: 'p', name: 'p', code: 'P1AB', dir: cwd }] }));
      await writeFile(join(dir, 'sessions', 'local_a.json'), JSON.stringify({ sessionId: 'local_a', cliSessionId: 'cli-a', title: 'Invented', cwd, createdAt: MADE, lastActivityAt: MADE }));
      await p.write('one/cli-a.jsonl', `{"${SECRET}\n${answer('msg_1', 1)}`);
    },
  });
  let kept = null;
  for (let i = 0; i < 100 && !kept; i++) {
    await new Promise((go) => setTimeout(go, 50));
    kept = await readFile(join(files, 'local_a.json'), 'utf8').catch(() => null);
  }
  assert.deepEqual([JSON.parse(kept).broken, JSON.parse(kept).tens], [1, { [at(0)]: [4021, 300] }]);
  const page = JSON.stringify([await b.get(), await (await fetch(`${b.base}/api/overview`)).text()]);
  assert.doesNotMatch(page + kept, new RegExp(SECRET));
});

test('a name with ../ in it opens nothing, and a link out of the folder of Claude is not followed', async (t) => {
  const p = await place(t);
  await writeFile(join(p.dir, 'outside.jsonl'), answer('msg_1', 1));
  await p.write('one/cli-other.jsonl', answer('msg_2', 1));
  await p.session('up', { cliSessionId: '../../outside', priorCliSessionIds: ['../../../outside', 7, null] });
  await p.session('link');
  await p.session('folder');
  await symlink(join(p.dir, 'outside.jsonl'), p.file('one/cli-link.jsonl'));
  await mkdir(join(p.dir, 'far'));
  await writeFile(join(p.dir, 'far', 'cli-folder.jsonl'), answer('msg_3', 1));
  await symlink(join(p.dir, 'far'), p.file('far'));
  // The agents of a session in a folder elsewhere: not even their names are looked at, so nothing is called unread.
  await p.session('agents');
  await mkdir(p.file('one/cli-agents/other'), { recursive: true });
  await symlink(join(p.dir, 'far'), p.file('one/cli-agents/subagents'));
  // What names a session becomes a path too.
  await p.session('odd', { sessionId: '../../../../escaped' });
  await p.count();
  for (const id of ['up', 'link', 'folder', 'agents']) assert.deepEqual([id, (await p.kept(id)).gone, (await p.kept(id)).unread, (await p.kept(id)).tens], [id, true, undefined, {}]);
  assert.deepEqual(await readdir(p.dir).then((names) => names.filter((n) => n.includes('escaped'))), []);
  assert.deepEqual((await readdir(join(p.dir, 'data', 'shop', 'numbers', 'sessions'))).sort(), ['local_agents.json', 'local_folder.json', 'local_link.json', 'local_up.json']);
});

test('a transcript that goes away keeps its numbers, and one that was never counted is gone', async (t) => {
  const p = await place(t);
  await p.session('a', { priorCliSessionIds: ['cli-never'] });
  await p.session('b');
  await p.write('one/cli-a.jsonl', answer('msg_1', 1));
  await p.count();
  const before = await p.kept('a');
  assert.deepEqual([before.tens, before.gone, before.missing], [{ [at(0)]: [4021, 300] }, undefined, 1]);
  assert.deepEqual([(await p.kept('b')).gone, (await p.kept('b')).tens], [true, {}]);
  await rename(p.file('one'), join(p.dir, 'away'));
  await p.count();
  await p.count(p.start());
  assert.deepEqual(await p.kept('a'), before);
  // A new session has no transcript yet, and gets one.
  await p.write('one/cli-b.jsonl', answer('msg_2', 1));
  await p.count();
  assert.deepEqual([(await p.kept('b')).gone, (await p.kept('b')).tens], [undefined, { [at(0)]: [4021, 300] }]);
});

test('what can’t be opened is not called gone, and the numbers say that something is missing', { skip: process.getuid?.() === 0 || process.platform === 'win32' }, async (t) => {
  const p = await place(t);
  for (const id of ['file', 'folder', 'fine']) await p.session(id);
  await p.write('one/cli-file.jsonl', answer('msg_1', 1));
  await p.write('one/cli-fine.jsonl', answer('msg_2', 1));
  await p.write('two/cli-folder.jsonl', answer('msg_3', 1));
  await chmod(p.file('one/cli-file.jsonl'), 0);
  await chmod(p.file('two'), 0);
  await p.count();
  await chmod(p.file('two'), 0o755);
  for (const id of ['file', 'folder']) assert.deepEqual([id, (await p.kept(id)).gone, (await p.kept(id)).missing, (await p.kept(id)).unread], [id, undefined, undefined, true]);
  assert.equal((await p.kept('fine')).unread, undefined);
  assert.deepEqual(await p.status(), { counting: false, at: at(0), unread: 2 });
  assert.deepEqual(p.log, ['Tokens: a transcript of session local_file can’t be read (EACCES).']);
  await chmod(p.file('one/cli-file.jsonl'), 0o644);
  await p.count();
  assert.deepEqual([(await p.kept('file')).unread, (await p.kept('folder')).unread, await p.status()], [undefined, undefined, { counting: false, at: at(0) }]);
});

/** Counts at each of these times with that title, by a board that keeps running; `null` takes a new one, as after a restart. */
async function titles(p, id, steps, more = {}) {
  let time = MADE;
  const start = () => p.start({ now: () => time });
  let counter = start();
  for (const step of steps) {
    if (step === null) counter = start();
    else {
      time = MADE + step[0] * 60_000;
      if (step[1] !== undefined) await p.session(id, { title: step[1], ...more });
      await p.count(counter);
    }
  }
}
/** The parts in short: [work, from, to, sure], in minutes after the session was made. */
const minutes = (ms) => (Number.isFinite(ms) ? (ms - MADE) / 60_000 : ms);
const parts = (kept, made = MADE) => workParts(kept, made).map((x) => [x.about?.keys?.join() ?? x.about?.pr ?? x.job, minutes(x.from), minutes(x.to), x.sure]);
/** The new tokens of each part. */
const perPart = (kept) => workParts(kept, MADE).map((x) => Object.entries(kept.tens).reduce((n, [ten, [fresh]]) => n + (Date.parse(ten) >= x.from && Date.parse(ten) < x.to ? fresh : 0), 0));

test('a session that does three tickets in a row, the last as reviewer: each gets its own tokens, together the total', async (t) => {
  const p = await place(t);
  await p.write('one/cli-a.jsonl', [[2, 1], [19, 2], [20, 10], [35, 20], [41, 100], [300, 200]].map(([minute, n]) => answer(`msg_${minute}`, minute, [n, 0, 0, 0])).join(''));
  await titles(p, 'a', [[5, 'LS-1 · One'], [15, 'LS-1 · One'], [20, 'LS-2 · Two'], [30, 'LS-2 · Two'], [40, 'Review of PR #7'], [50, 'Review of PR #7']]);
  const kept = await p.kept('a');
  assert.deepEqual(kept.work, [
    { role: 'coder', job: 'ticket', about: { keys: ['LS-1'] }, since: at(5) },
    { role: 'coder', job: 'ticket', about: { keys: ['LS-2'] }, since: at(20) },
    { role: 'reviewer', job: 'review', about: { pr: 7 }, since: at(40) },
  ]);
  assert.deepEqual(parts(kept), [['LS-1', -Infinity, 20, true], ['LS-2', 20, 40, true], [7, 40, Infinity, true]]);
  assert.deepEqual(perPart(kept), [3, 30, 300]);
  assert.equal(Object.values(kept.tens).reduce((n, [fresh]) => n + fresh, 0), 333);
  assert.deepEqual([workParts(kept, MADE)[2].role, kept.role, kept.job, kept.about], ['reviewer', undefined, undefined, undefined]);
});

test('other words for the same work add nothing, and neither does a title without work', async (t) => {
  const p = await place(t);
  await titles(p, 'a', [[0, 'LS-1, LS-2 · One'], [10, 'LS-2, LS-1 · Other words'], [20, 'What the user typed'], [30, 'LS-1, LS-2 · One']]);
  assert.deepEqual((await p.kept('a')).work.map((w) => [w.about.keys, w.since]), [[['LS-1', 'LS-2'], at(0)]]);
  await titles(p, 'b', [[0, 'Plan: Invented name'], [10, 'plan: invented NAME '], [20, 'Plan: Other name']]);
  assert.deepEqual((await p.kept('b')).work.map((w) => w.since), [at(0), at(20)]);
  // Each of these says other work than the one before it.
  const other = ['LS-1 · One', 'LS-3 · One', 'Reviewer standing by (ticket 3)', 'Reviewer standing by (ticket 4)', 'Review of PR #5', 'Review of PR #4', 'Security review of PR #4', 'Request 4: x', 'Request 5: x', 'Test 5: x', 'LS-1 · One'];
  await titles(p, 'c', other.map((title, i) => [i * 10, title]));
  assert.equal((await p.kept('c')).work.length, other.length);
  // Never a title with work: that is known, and it stays one part.
  await titles(p, 'd', [[0, 'What the user typed'], [10, 'Something else']]);
  assert.deepEqual([(await p.kept('d')).work, workParts(await p.kept('d'), MADE)], [[], [{ role: null, job: null, about: null, from: -Infinity, to: Infinity, sure: true }]]);
});

test('a change in the middle of ten minutes counts from the next ten on, and a session can go back to a ticket', async (t) => {
  const p = await place(t);
  await p.write('one/cli-a.jsonl', [[12, 1], [18, 2], [20, 10], [31, 100]].map(([minute, n]) => answer(`msg_${minute}`, minute, [n, 0, 0, 0])).join(''));
  await titles(p, 'a', [[4, 'LS-1 · One'], [14, 'LS-2 · Two'], [24, 'LS-1 · One']]);
  const kept = await p.kept('a');
  assert.deepEqual(parts(kept), [['LS-1', -Infinity, 20, true], ['LS-2', 20, 30, true], ['LS-1', 30, Infinity, true]]);
  assert.deepEqual(perPart(kept), [3, 10, 100]);
  // Two changes within the same ten minutes: the one in between has none of its own.
  await titles(p, 'b', [[4, 'LS-1 · One'], [12, 'LS-2 · Two'], [13, 'LS-3 · Three']]);
  assert.deepEqual(parts(await p.kept('b')), [['LS-1', -Infinity, 20, true], ['LS-3', 20, Infinity, true]]);
});

test('the board was off for an hour: from when it last saw the work before, up to the change, is not sure', async (t) => {
  const p = await place(t);
  await titles(p, 'a', [[0, 'LS-1 · One'], [15, 'LS-1 · One'], null, [75, 'LS-2 · Two'], [95, 'LS-3 · Three']]);
  const kept = await p.kept('a');
  assert.deepEqual(kept.work.map((w) => [w.since, w.seen]), [[at(0), undefined], [at(75), at(15)], [at(95), undefined]]);
  assert.deepEqual(parts(kept), [['LS-1', -Infinity, 10, true], ['LS-1', 10, 80, false], ['LS-2', 80, 100, true], ['LS-3', 100, Infinity, true]]);
  // Just over twenty minutes between two counts is off, and twenty is not.
  await titles(p, 'b', [[100, 'LS-1 · One'], [120, 'LS-2 · Two'], [141, 'LS-3 · Three']], { createdAt: MADE + 100 * 60_000 });
  assert.deepEqual((await p.kept('b')).work.map((w) => w.seen), [undefined, undefined, at(120)]);
  // When it counted before is lost: then it last saw the work when that began.
  await rm(join(p.dir, 'data', 'shop', 'numbers', 'counted.json'));
  await titles(p, 'b', [[150, 'LS-4 · Four']], { createdAt: MADE + 100 * 60_000 });
  assert.equal((await p.kept('b')).work.at(-1).seen, at(141));
  // The clock was set back: the order stays.
  await titles(p, 'b', [[130, 'LS-5 · Five']], { createdAt: MADE + 100 * 60_000 });
  assert.equal((await p.kept('b')).work.at(-1).since, at(150));
});

test('a session that moves to another project keeps its work, and it goes by when the project it was in was counted', async (t) => {
  const p = await place(t);
  let time = MADE;
  const counter = p.start({ now: () => time });
  await p.session('a', { title: 'LS-1 · One' });
  await counter.count([p.projects[0]]);
  time = MADE + 60 * 60_000;
  await counter.count([p.projects[1]]);
  // The other project was counted ten minutes ago, the one it was in seventy.
  time = MADE + 70 * 60_000;
  await p.session('a', { title: 'LS-2 · Two', cwd: join(p.dir, 'blog') });
  await p.count(counter);
  assert.deepEqual((await p.kept('a', 'blog')).work.map((w) => [w.since, w.seen]), [[at(0), undefined], [at(70), at(0)]]);
});

test('the time of a count is when it read the titles, not when it was done', async (t) => {
  const p = await place(t);
  await p.session('a', { title: 'LS-1 · One' });
  let time = MADE;
  await p.count(p.start({ now: () => time, transcripts: () => ((time += 60 * 60_000), claudeProjects()) }));
  assert.deepEqual([(await p.kept('a')).work[0].since, (await p.status()).at], [at(0), at(0)]);
});

test('a session that was there before the board first saw work is not sure up to then', async (t) => {
  const p = await place(t);
  await titles(p, 'a', [[21, 'LS-1 · One'], [31, 'LS-2 · Two']]);
  await titles(p, 'b', [[20, 'LS-1 · One']]);
  assert.deepEqual(parts(await p.kept('a')), [['LS-1', -Infinity, 30, false], ['LS-1', 30, 40, true], ['LS-2', 40, Infinity, true]]);
  assert.deepEqual(parts(await p.kept('b')), [['LS-1', -Infinity, Infinity, true]]);
  // And then the board was off, within the same ten minutes.
  await titles(p, 'c', [[21, 'LS-1 · One'], [22, 'LS-1 · One'], [90, 'LS-2 · Two']]);
  assert.deepEqual(parts(await p.kept('c')), [['LS-1', -Infinity, 30, false], ['LS-1', 30, 90, false], ['LS-2', 90, Infinity, true]]);
  // When it was made is not known.
  assert.deepEqual(parts(await p.kept('b'), 0), [['LS-1', -Infinity, 20, false], ['LS-1', 20, Infinity, true]]);
});

test('a file from before the times keeps its numbers, becomes a list of one, and is not sure about the time before', async (t) => {
  const p = await place(t);
  await p.write('one/cli-a.jsonl', answer('msg_1', 1, [1, 0, 0, 0]));
  await titles(p, 'a', [[0, 'LS-1 · One']]);
  const file = join(p.dir, 'data', 'shop', 'numbers', 'sessions', 'local_a.json');
  const { work, ...rest } = await p.kept('a');
  const old = { ...rest, form: 1, role: 'coder', job: 'ticket', about: { keys: ['LS-1'] } };
  assert.deepEqual(parts(old), [['LS-1', -Infinity, Infinity, false]]);
  assert.deepEqual(parts({ ...old, role: null, job: null, about: null }), [[null, -Infinity, Infinity, true]].map(([, ...x]) => [null, ...x]));
  await writeFile(file, JSON.stringify(old));
  // Only who counts again would see another number here.
  await p.write('one/cli-a.jsonl', answer('msg_1', 1, [9, 0, 0, 0]) + answer('msg_2', 61, [2, 0, 0, 0]));
  await titles(p, 'a', [[60, 'LS-1 · One'], [70, 'LS-2 · Two']]);
  const kept = await p.kept('a');
  assert.deepEqual([kept.form, kept.tens, kept.role], [2, { [at(0)]: [1, 0], [at(60)]: [2, 0] }, undefined]);
  assert.deepEqual(kept.work.map((w) => [w.about.keys[0], w.since]), [['LS-1', at(60)], ['LS-2', at(70)]]);
  assert.deepEqual(parts(kept), [['LS-1', -Infinity, 60, false], ['LS-1', 60, 70, true], ['LS-2', 70, Infinity, true]]);
  // It has other work by now: that begins now, and what was known before stays.
  await writeFile(file, JSON.stringify(old));
  await titles(p, 'a', [[80, 'LS-3 · Three']]);
  assert.deepEqual(parts(await p.kept('a')), [['LS-1', -Infinity, 80, false], ['LS-3', 80, Infinity, true]]);
  // Without work it becomes an empty list.
  await writeFile(file, JSON.stringify({ ...old, role: null, job: null, about: null }));
  await titles(p, 'a', [[90, 'What the user typed']]);
  assert.deepEqual((await p.kept('a')).work, []);
});

test('nothing of a title is kept but its work: a name is a mark, also one an older board kept', async (t) => {
  const p = await place(t);
  const named = ['Plan', 'Specs map', 'Context', 'Look-back', 'Prototype stories', 'Design', 'Security plan', 'Security', 'Threat model', 'Baselines', 'Test', 'Status'].map((start) => `${start}: ${SECRET}`);
  const all = [...named, `Test 3: ${SECRET}`, `Request 4: ${SECRET}`, `LS-1 · ${SECRET}`, `Review of PR #7 ${SECRET}`, `Design: LS-2 · ${SECRET}`, SECRET];
  await titles(p, 'a', all.map((title, i) => [i * 10, title]));
  const { work } = await p.kept('a');
  assert.equal(work.length, all.length - 1);
  assert.deepEqual(work.slice(-5).map((w) => w.about), [{ n: 3 }, { n: 4 }, { keys: ['LS-1'] }, { pr: 7 }, { mark: markOf(`Design: LS-2 · ${SECRET}`), keys: ['LS-2'] }]);
  assert.deepEqual(work[0].about, { mark: markOf(`plan: ${SECRET.toLowerCase()} `) });
  const file = join(p.dir, 'data', 'shop', 'numbers', 'sessions', 'local_a.json');
  const { work: _, ...rest } = await p.kept('a');
  for (const [role, job, about, title] of [['architect', 'plan', { name: SECRET }, named[0]], ['tester', 'numberedTest', { n: 3, name: SECRET }, `Test 3: ${SECRET}`], [null, 'request', { n: 4, name: SECRET }, `Request 4: ${SECRET}`]]) {
    await writeFile(file, JSON.stringify({ ...rest, form: 1, role, job, about }));
    await titles(p, 'a', [[500, title]]);
    assert.equal((await p.kept('a')).work.length, 1, job);
    assert.doesNotMatch((await p.data()) + p.log.join('\n'), new RegExp(SECRET, 'i'));
  }
});

test('a list of work that can’t be read stays as it is, and whether the user started the chat is kept', async (t) => {
  const p = await place(t);
  await p.session('a', { title: 'LS-1 · One', spawnedFrom: { sessionId: 'local_lead' } });
  await p.session('b');
  await p.count();
  assert.deepEqual([(await p.kept('a')).chat, (await p.kept('b')).chat], [false, true]);
  const file = join(p.dir, 'data', 'shop', 'numbers', 'sessions', 'local_a.json');
  const kept = await p.kept('a');
  for (const work of [undefined, 'x', [null], [{ ...kept.work[0], since: 'x' }], [{ ...kept.work[0], about: null }], [{ ...kept.work[0], job: null }]]) {
    const text = JSON.stringify({ ...kept, work });
    await writeFile(file, text);
    p.log.length = 0;
    await p.count(p.start());
    assert.equal(await readFile(file, 'utf8'), text);
    assert.match(p.log.join('\n'), /^Tokens: what the board kept of session local_a can’t be read\. It is left as it is\.$/, text);
  }
});

test('a session counts in the project it works in, and a chat of the lead whole in one project, also when that changes', async (t) => {
  const p = await place(t);
  const blog = { cwd: join(p.dir, 'blog') };
  const by = { spawnedFrom: { sessionId: 'local_lead' } };
  await p.session('lead');
  await p.session('a', { ...by, ...blog });
  await p.session('far', { cwd: join(p.dir, 'elsewhere') });
  for (const id of ['lead', 'a', 'far']) await p.write(`one/cli-${id}.jsonl`, answer('msg_1', 1));
  await p.count();
  assert.deepEqual([await p.kept('lead'), await p.kept('a'), await p.kept('far')], [null, null, null]);
  assert.deepEqual((await p.kept('lead', 'blog')).tens, { [at(0)]: [4021, 300] });
  // As many here as there, and it runs in neither: it stays. Then most run in the shop, and its transcript is gone by now.
  await p.session('lead', { cwd: join(p.dir, 'elsewhere') });
  await p.session('b', by);
  await appendFile(p.file('one/cli-lead.jsonl'), answer('msg_2', 1, [1, 0, 0, 0]));
  await p.count();
  assert.deepEqual((await p.kept('lead', 'blog')).tens, { [at(0)]: [4022, 300] });
  await p.session('c', by);
  await rm(p.file('one/cli-lead.jsonl'));
  await p.count();
  assert.equal(await p.kept('lead', 'blog'), null);
  const lead = await p.kept('lead');
  assert.deepEqual(lead.tens, { [at(0)]: [4022, 300] });
  // Stopped between writing it here and taking it away there: the next count does that.
  await writeFile(join(p.dir, 'data', 'blog', 'numbers', 'sessions', 'local_lead.json'), JSON.stringify(lead));
  await p.count();
  assert.deepEqual([await p.kept('lead', 'blog'), await p.kept('lead')], [null, lead]);
});

test('the first time the numbers say that it is still counting, and what did not change is not read again', async (t) => {
  const p = await place(t);
  await p.session('a');
  await p.write('one/cli-a.jsonl', answer('msg_1', 1));
  let during;
  const counter = p.start({ transcripts: () => ((during = p.status()), claudeProjects()) });
  await p.count(counter);
  assert.deepEqual(await during, { counting: true });
  const file = join(p.dir, 'data', 'shop', 'numbers', 'sessions', 'local_a.json');
  await rename(file, `${file}.away`);
  await p.count(counter);
  assert.deepEqual(await during, { counting: false, at: at(0) });
  assert.equal(await p.kept('a'), null, 'the same files: nothing was read or written');
  // Without any session that could be read nothing is known, so nothing is written either.
  await rename(join(p.dir, 'data'), join(p.dir, 'data-before'));
  await p.count(p.start({ sessions: async () => ({ all: [null] }) }));
  assert.ok(!(await readdir(p.dir)).includes('data'));
});

test('what the board kept and can’t be read stays as it is', async (t) => {
  const p = await place(t);
  await p.session('a');
  await p.write('one/cli-a.jsonl', answer('msg_1', 1));
  await p.count();
  const file = join(p.dir, 'data', 'shop', 'numbers', 'sessions', 'local_a.json');
  const later = JSON.stringify({ ...(await p.kept('a')), form: 9 });
  for (const text of ['{"half', '{"form":1}', later, 'null']) {
    await writeFile(file, text);
    await p.count(p.start());
    assert.equal(await readFile(file, 'utf8'), text);
    assert.equal((await p.status()).unread, 1);
  }
  assert.match(p.log[0], /^Tokens: what the board kept of session local_a can’t be read\. It is left as it is\.$/);
});

test('a counter that is stopped writes nothing more', async (t) => {
  const p = await place(t);
  await p.session('a');
  await p.write('one/cli-a.jsonl', answer('msg_1', 1));
  const counter = p.start();
  counter.stop();
  await p.count(counter);
  assert.equal(await p.kept('a'), null);
  assert.deepEqual(await p.status(), { counting: true });
});

test('stopped halfway a session, the board writes nothing of it, nothing of the next and not that it is done', async (t) => {
  const p = await place(t);
  await p.write('one/cli-a.jsonl', answer('msg_1', 1));
  let asked = 0;
  const counter = p.start({ sessions: async () => ({ all: [
    // The newest goes first, whatever the order.
    { id: 'local_b', title: 'b', cwd: join(p.dir, 'shop'), originCwd: '', lastActivityAt: 1, createdAt: MADE, work: { transcripts: [] } },
    // The time it was made is asked last right before its transcript is read.
    { id: 'local_a', title: 'a', cwd: join(p.dir, 'shop'), originCwd: '', lastActivityAt: 2, work: { transcripts: ['cli-a'] }, get createdAt() { if (++asked === 2) counter.stop(); return MADE; } },
  ] }) });
  await p.count(counter);
  assert.equal(asked, 2);
  assert.deepEqual([await p.kept('a'), await p.kept('b'), await p.status()], [null, null, { counting: true }]);
});

test('a session that can’t be counted holds up no other, and its error is not quoted', async (t) => {
  const p = await place(t);
  await p.write('one/cli-b.jsonl', answer('msg_1', 1));
  const one = (id, at) => ({ id, title: id, cwd: join(p.dir, 'shop'), originCwd: '', lastActivityAt: at, createdAt: MADE });
  await p.count(p.start({ sessions: async () => ({ all: [{ ...one('local_a', 2), work: { get transcripts() { throw new TypeError(SECRET); } } }, { ...one('local_b', 1), work: { transcripts: ['cli-b'] } }] }) }));
  assert.deepEqual((await p.kept('b')).tens, { [at(0)]: [4021, 300] });
  assert.deepEqual([p.log, (await p.status()).unread], [['Tokens: session local_a could not be counted (TypeError).'], 1]);
});

test('the recorder counts after its round, every ten minutes, waits for nothing and never says what went wrong in words', async () => {
  let time = MADE;
  const calls = [];
  const log = [];
  let end;
  const tokens = { count: (list) => (calls.push(list), new Promise((_, no) => (end = no))), stop: () => calls.push('stop') };
  const recorder = createRecorder({ root: '/nowhere', projects: () => [{ id: 'a' }, { id: 'b', dir: '/work/b' }], read: () => {}, now: () => time, log: (...x) => log.push(x.join(' ')), tokens });
  await recorder.round();
  assert.deepEqual(calls, [[{ id: 'a', dir: join('/nowhere', 'data', 'a') }, { id: 'b', dir: '/work/b' }]]);
  // Still counting: the clock goes on, and no second count begins.
  time += 11 * 60_000;
  await recorder.round();
  assert.equal(calls.length, 1);
  const busy = recorder.counting();
  end(new SyntaxError(SECRET));
  await busy;
  assert.deepEqual(log, ['The tokens could not be counted (SyntaxError).']);
  await recorder.round();
  time += 9 * 60_000;
  assert.equal(calls.length, 2);
  end(new Error(SECRET));
  await recorder.counting();
  await recorder.round();
  assert.equal(calls.length, 2, 'within ten minutes');
  recorder.stop();
  assert.equal(calls.at(-1), 'stop');
});
