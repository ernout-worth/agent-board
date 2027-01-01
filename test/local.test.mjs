// What is kept of the session files, so that after a restart only changed files are read (AB-282). Every session is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, open, readdir, readFile, realpath, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { finding, ready, report, running, until } from './auto-merge-board.mjs';
import { board } from './board-on-fake.mjs';
import { issue } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import { SESSIONS_FORM, SESSIONS_SAVE_GAP, sessionReader } from '../src/local.mjs';
import { removeTempDir } from './temp-dir.mjs';

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'board-sessions-'));
  t.after(() => removeTempDir(dir));
  const at = (name) => join(dir, `local_${name}.json`);
  const kept = join(dir, 'data', 'sessions.json');
  const project = join(dir, 'project');
  // A whole second, so it can be set back exactly.
  const then = new Date('2026-05-04T12:00:00Z');
  const session = async (name, more = {}) => {
    await writeFile(at(name), JSON.stringify({ sessionId: `local_${name}`, title: `Invented ${name}`, cwd: project, ...more }));
    await utimes(at(name), then, then);
  };
  const start = (more = {}) => sessionReader({ file: kept, dirs: () => [project], ...more });
  /** One read of these files, with what it keeps written. */
  const read = async (reader, ...names) => {
    const found = await reader.read(names.map(at));
    await found.saving;
    return found;
  };
  /** A change that leaves the time and the size as they were: only a file that is read again shows it. */
  const sneak = async (name, from, to) => {
    await writeFile(at(name), (await readFile(at(name), 'utf8')).replace(from, to));
    await utimes(at(name), then, then);
  };
  return { dir, at, kept, project, then, session, start, read, sneak };
}
const titles = ({ all }) => all.map((s) => s?.title);

const NO_PIPE = process.platform === 'win32' && 'it needs a named pipe';
/** A session file that is not there yet for the reader: a pipe. `answer` gives the one that waits its content. */
async function pipe(file) {
  await promisify(execFile)('mkfifo', [file]);
  return {
    async answer(session) {
      const text = JSON.stringify(session);
      const writer = await open(file, 'w');
      // A plain file takes its place first, for the next reads.
      await writeFile(`${file}.new`, text);
      await rename(`${file}.new`, file);
      await writer.writeFile(text);
      await writer.close();
    },
  };
}

test('after a restart an unchanged session file is not read again, and one that changed, came or went is seen', async (t) => {
  const f = await folder(t);
  await f.session('a');
  await f.session('b');
  await f.session('c');
  await f.read(f.start(), 'a', 'b', 'c');
  await f.sneak('a', 'Invented a', 'Invented z');
  await f.session('b', { title: 'Invented b, renamed' });
  await rm(f.at('c'));
  await f.session('d');
  // As the server does: the files that are there now.
  assert.deepEqual(titles(await f.read(f.start(), 'a', 'b', 'd')), ['Invented a', 'Invented b, renamed', 'Invented d']);
  // The same time and another size is a change too, and so is another time with the same size.
  await f.session('a', { title: 'Invented a, longer' });
  assert.deepEqual(titles(await f.read(f.start(), 'a')), ['Invented a, longer']);
  await f.sneak('a', 'longer', 'larger');
  await utimes(f.at('a'), f.then, new Date(f.then.getTime() + 1000));
  assert.deepEqual(titles(await f.read(f.start(), 'a')), ['Invented a, larger']);
});

test('of a session file that went nothing stays in what is kept', async (t) => {
  const f = await folder(t);
  await f.session('a');
  await f.session('gone');
  let time = 0;
  const reader = f.start({ now: () => time });
  await f.read(reader, 'a', 'gone');
  time = SESSIONS_SAVE_GAP;
  // Nothing else changed: only that it went.
  await f.read(reader, 'a');
  assert.doesNotMatch(await readFile(f.kept, 'utf8'), /gone/);
});

test('a session that changes while others are still read is not saved as if it were the new one', { skip: NO_PIPE }, async (t) => {
  const f = await folder(t);
  await f.session('a');
  let time = 0;
  const reader = f.start({ now: () => time });
  await f.read(reader, 'a');
  await f.session('a', { title: 'Invented a, second' });
  time = 1;
  const slow = await pipe(f.at('slow'));
  const first = f.read(reader, 'a', 'slow');
  await new Promise((r) => setTimeout(r, 200));
  // It changes again, and a second read sees that while the first one still waits.
  await f.session('a', { title: 'Invented a, the third' });
  await f.read(reader, 'a');
  time = SESSIONS_SAVE_GAP;
  await slow.answer({ sessionId: 'local_slow' });
  await first;
  assert.deepEqual(titles(await f.read(f.start(), 'a')), ['Invented a, the third']);
});

test('after a restart of the board a session file that did not change is not read again', async (t) => {
  // First, so that it goes before the folder does.
  let second;
  t.after(() => second && second.exitCode === null && new Promise((gone) => (second.once('exit', gone), second.kill())));
  const then = new Date('2026-05-04T12:00:00Z');
  let file;
  const b = await board(t, {
    start: { issues: [issue(1)] },
    prepare: async (made) => {
      // The server knows its folder by its real path, and a session has to lie in it.
      const dir = await realpath(made);
      file = join(dir, 'sessions', 'local_a.json');
      await writeFile(file, JSON.stringify({ sessionId: 'local_a', title: 'T-1 · Invented a', cwd: join(dir, 'data', 'p') }));
      await utimes(file, then, then);
    },
  });
  const title = (data) => data.cards.find((c) => c.number === 1).sessions[0]?.title;
  assert.equal(title(await b.get()), 'T-1 · Invented a');
  await until(() => readFile(join(b.dir, 'data', 'sessions.json'), 'utf8').then(JSON.parse, () => null), 'what is kept');
  await new Promise((gone) => (b.server.once('exit', gone), b.server.kill()));
  // Another text with the same time and size: only a board that reads the file again shows it.
  await writeFile(file, (await readFile(file, 'utf8')).replace('Invented a', 'Invented z'));
  await utimes(file, then, then);
  const again = await startServer({ cwd: b.dir, env: b.env });
  second = again.server;
  assert.equal(title(await (await fetch(`http://127.0.0.1:${again.port}/api/projects/p`)).json()), 'T-1 · Invented a');
});

test('no more than eight session files are read at the same moment, so other requests are answered in between', async (t) => {
  const f = await folder(t);
  const names = Array.from({ length: 40 }, (_, i) => `s${i}`);
  for (const name of names) await f.session(name);
  let reading = 0;
  let most = 0;
  const parse = async (file) => {
    most = Math.max(most, ++reading);
    await new Promise((r) => setTimeout(r, 5));
    reading--;
    return { id: file, cwd: f.project, originCwd: f.project, lastActivityAt: 0, work: {} };
  };
  const { all } = await f.read(f.start({ parse }), ...names);
  assert.equal(all.length, 40);
  assert.equal(most, 8);
});

test('of several session files that can not be read the time of the newest one counts', async (t) => {
  const f = await folder(t);
  const names = ['new', 'old1', 'old2', 'old3', 'old4', 'old5'];
  const newest = new Date('2026-05-06T12:00:00Z');
  for (const name of names) {
    await writeFile(f.at(name), 'not JSON');
    const at = name === 'new' ? newest : f.then;
    await utimes(f.at(name), at, at);
  }
  // Which of them is looked at last differs from time to time.
  for (let i = 0; i < 50; i++) assert.equal((await f.read(sessionReader(), ...names)).unreadAt, newest.getTime(), `time ${i + 1}`);
});

test('what is kept in another form, or can not be read, is ignored and the files are read', async (t) => {
  const f = await folder(t);
  await f.session('a');
  await f.read(f.start(), 'a');
  await f.sneak('a', 'Invented a', 'Invented z');
  const good = JSON.parse(await readFile(f.kept, 'utf8'));
  for (const [what, text] of [['another form', JSON.stringify({ ...good, form: SESSIONS_FORM + 1 })], ['half a file', JSON.stringify(good).slice(0, 30)], ['nothing in it', 'null'], ['an entry that is no session', JSON.stringify({ ...good, files: { [f.at('a')]: { ...good.files[f.at('a')], session: {} } } })]]) {
    await writeFile(f.kept, text);
    assert.deepEqual(titles(await f.read(f.start(), 'a')), ['Invented z'], what);
  }
});

test('nothing of a conversation is kept, nor the title of a session that is in no project', async (t) => {
  const f = await folder(t);
  const summary = { status_category: 'blocked', needs_action: 'SECRET-LINE', summarizes_uuid: 'u', title: 'SECRET-SUMMARY' };
  await f.session('chat', { postTurnSummary: summary, lastAssistantUuid: 'u' });
  await f.session('a', { promptAppendSnapshot: { text: 'SECRET-PROMPT' }, pendingSystemReminder: 'SECRET-REMINDER' });
  await f.session('far', { title: 'SECRET-TITLE', cwd: join(f.dir, 'elsewhere') });
  await f.read(f.start(), 'chat', 'a', 'far');
  assert.doesNotMatch(await readFile(f.kept, 'utf8'), /SECRET/);
  // The chat still waits after a restart, with its line: its file is read again.
  const { all } = await f.read(f.start(), 'chat', 'a', 'far');
  assert.equal(all[0].waitsFor, 'SECRET-LINE');
});

test('a session that shows after a project was added has its title again', async (t) => {
  const f = await folder(t);
  await f.session('far', { cwd: join(f.dir, 'elsewhere') });
  await f.read(f.start(), 'far');
  const added = f.start({ dirs: () => [f.project, join(f.dir, 'elsewhere')] });
  assert.deepEqual(titles(await f.read(added, 'far')), ['Invented far']);
});

test('what is kept of a session is what its form says: change SESSIONS_FORM when this changes', async (t) => {
  const f = await folder(t);
  await f.session('a');
  await f.read(f.start(), 'a');
  const { form, files } = JSON.parse(await readFile(f.kept, 'utf8'));
  const { work, ...session } = Object.values(files)[0].session;
  const names = (x) => Object.keys(x).sort().join(' ');
  assert.deepEqual([form, names(session), names(work)], [3, 'branch createdAt cwd effort id isArchived lastActivityAt link model originCwd spawnedBy title waitsFor', 'branches cwd lastTurn originCwd transcript transcripts turnEdgeAt turnOpenAt userAt']);
});

test('what an older board kept, from before the tab Team, is read again: it does not say who is in a turn', async (t) => {
  const f = await folder(t);
  await f.session('a', { turnOpenAt: 1234 });
  await f.read(f.start(), 'a');
  const kept = JSON.parse(await readFile(f.kept, 'utf8'));
  delete Object.values(kept.files)[0].session.work.turnOpenAt;
  await writeFile(f.kept, JSON.stringify({ ...kept, form: 1 }));
  assert.equal((await f.read(f.start(), 'a')).all[0].work.turnOpenAt, 1234);
});

test('what an older board kept, from before the tokens were counted, is read again: it does not say every transcript', async (t) => {
  const f = await folder(t);
  await f.session('a', { cliSessionId: 'now', priorCliSessionIds: ['before', '../../up', 7, 'now'] });
  await f.read(f.start(), 'a');
  const kept = JSON.parse(await readFile(f.kept, 'utf8'));
  delete Object.values(kept.files)[0].session.work.transcripts;
  await writeFile(f.kept, JSON.stringify({ ...kept, form: 2 }));
  assert.deepEqual((await f.read(f.start(), 'a')).all[0].work.transcripts, ['before', 'now']);
});

test('two that ask at once read a file once, and what is kept is written at most once a minute', async (t) => {
  const f = await folder(t);
  await f.session('a');
  let time = 0;
  const reader = f.start({ now: () => time });
  const [one, two] = await Promise.all([f.read(reader, 'a'), f.read(reader, 'a')]);
  assert.equal(one.all[0], two.all[0]);
  const inKept = async () => Object.values(JSON.parse(await readFile(f.kept, 'utf8')).files).map((x) => x.session.title);
  await f.session('a', { title: 'Invented a, renamed' });
  time = SESSIONS_SAVE_GAP - 1;
  await f.read(reader, 'a');
  assert.deepEqual(await inKept(), ['Invented a']);
  // Nothing changed since, and it is still written once the minute is over.
  time = SESSIONS_SAVE_GAP;
  await f.read(reader, 'a');
  assert.deepEqual(await inKept(), ['Invented a, renamed']);
});

test('with the sessions not read yet nothing is merged, sent back or taken in', { skip: NO_PIPE }, async (t) => {
  // PR 5 may merge by itself, PR 6 has a finding that sends it back, and PR 7 has a newer report in the session of its reviewer.
  let slow;
  const b = await running(t, {
    start: ready(5, 6, 7),
    auto: { fix: true, merge: true },
    reviewers: [5, 6],
    files: { 'reviews/6.json': report(6, { findings: [finding('important', 'now')] }), 'rev/data/p/reviews/7.json': report(7, { summary: 'Newer.', createdAt: '2026-06-01T11:00:00Z' }) },
    prepare: async (dir) => (slow = await pipe(join(dir, 'sessions', 'local_slow.json'))),
  });
  // The board takes a report only from a session with a folder of its own, and once it has been as it is for a while.
  await b.session('r7', 'Review of PR #7', { cwd: join(b.data, 'rev'), originCwd: b.data });
  const then = new Date(Date.now() - 5 * 60_000);
  await utimes(join(b.data, 'rev', 'data', 'p', 'reviews', '7.json'), then, then);
  const exists = (name) => stat(join(b.data, name)).then(() => true, () => false);
  let answered = false;
  const page = b.get().then((data) => ((answered = true), data));
  // Long enough for the rounds of auto-fix and auto-merge, which come every 0.4 s.
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(answered, false);
  assert.deepEqual(await b.merges(), []);
  for (const name of ['fixes/6.json', 'auto-merge/fix-6-1.json', 'reviews/found/7.json']) assert.equal(await exists(name), false, name);
  assert.equal(JSON.parse(await readFile(join(b.data, 'reviews', '7.json'), 'utf8')).summary, 'Invented.');
  await slow.answer({ sessionId: 'local_slow', title: 'Invented' });
  await page;
  // The same board does all of it once it has read them, so the test would see it.
  await until(async () => (await exists('fixes/6.json')) && (await exists('reviews/found/7.json')) && (await b.merges()).length, 'the board acts');
});
