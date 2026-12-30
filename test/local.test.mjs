// What is kept of the session files, so that after a restart only changed files are read (AB-282). Every session is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, open, readdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { ready, running, until } from './auto-merge-board.mjs';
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
  assert.deepEqual([form, names(session), names(work)], [1, 'branch createdAt cwd effort id isArchived lastActivityAt link model originCwd spawnedBy title waitsFor', 'branches cwd originCwd turnEdgeAt userAt']);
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

test('with the sessions not read yet nothing is merged, sent back or taken in', { skip: process.platform === 'win32' && 'it needs a named pipe' }, async (t) => {
  // A session file that is not there yet for the reader: a pipe, which answers when something is written to it.
  let pipe;
  const b = await running(t, {
    start: ready(5),
    auto: { fix: true, merge: true },
    prepare: async (dir) => {
      pipe = join(dir, 'sessions', 'local_slow.json');
      await promisify(execFile)('mkfifo', [pipe]);
    },
  });
  let answered = false;
  const page = b.get().then((data) => ((answered = true), data));
  // Long enough for the rounds of auto-fix and auto-merge, which come every 0.4 s.
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(answered, false);
  assert.deepEqual(await b.merges(), []);
  assert.deepEqual(await readdir(join(b.data, 'reviews')), ['5.json']);
  assert.deepEqual(await readdir(b.folder), ['switch.json']);
  // A plain file takes its place first, for the next reads; then the one that waits gets its answer.
  const text = JSON.stringify({ sessionId: 'local_slow', title: 'Invented' });
  const writer = await open(pipe, 'w');
  await writeFile(`${pipe}.new`, text);
  await rename(`${pipe}.new`, pipe);
  await writer.writeFile(text);
  await writer.close();
  await page;
  // The same board does act once it has read them.
  await until(async () => (await b.merges()).length, 'the merge');
});
