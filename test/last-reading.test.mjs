// The last reading survives a restart (AB-265): shown at once, and only for looking until the first new reading is in.
// Every `gh` here is a stand-in with an invented project.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { finding, issue, ready, report, running, SHA, until } from './auto-merge-board.mjs';
import { createMemory, FORM, SAVE_GAP } from '../src/github-memory.mjs';
import { board, click } from './board-on-fake.mjs';
import { fakeGitHub, issue as anyIssue, pull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const P = { id: 'p', name: 'Invented', repo: 'o/r' };
const HOURS = 60 * 60_000;
const exists = (file) => stat(file).then(() => true, () => false);

async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), 'board-last-'));
  t.after(() => removeTempDir(root));
  return root;
}

/** A fake GitHub on the PATH of this process, for as long as the test lasts. */
async function github(t, start) {
  const fake = await fakeGitHub(start);
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = was;
    await removeTempDir(fake.bin);
  });
  return fake;
}

/** What the board saved of a reading of this GitHub, three hours ago. */
async function savedReading(t, start) {
  await github(t, start);
  const root = await folder(t);
  await createMemory({ root, now: () => Date.now() - 3 * HOURS }).read(P);
  return readFile(join(root, 'data', 'p', 'github', 'last.json'), 'utf8').then(JSON.parse);
}

const put = async (root, value, id = 'p') => {
  const file = join(root, 'data', id, 'github', 'last.json');
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
};

test('a reading is saved with its repository and account, at most once a minute, and read back as it was', async (t) => {
  const fake = await github(t, { issues: [anyIssue(1)], prs: [pull(5)] });
  const root = await folder(t);
  let time = Date.parse('2026-06-01T10:00:00Z');
  const memory = createMemory({ root, now: () => time });
  const read = await memory.read(P);
  assert.deepEqual(await memory.last(P), { data: JSON.parse(JSON.stringify(read)), readAt: time });
  const first = time;
  await fake.set({ issues: [anyIssue(1), anyIssue(2, { updatedAt: '2026-06-01T12:00:00Z' })] });
  time += SAVE_GAP - 1;
  await memory.read(P);
  assert.equal((await memory.last(P)).readAt, first, 'within a minute nothing is written');
  time += 1;
  await memory.read(P);
  const then = await memory.last(P);
  assert.equal(then.readAt, time);
  assert.equal(then.data.issues.length, 2, 'also a reading of only what changed is saved, whole');
});

test('another repository, another account, another form and a broken file are ignored', async (t) => {
  const saved = await savedReading(t, { issues: [anyIssue(1)] });
  const root = await folder(t);
  const memory = createMemory({ root });
  const last = async (value, project = P) => {
    await put(root, value);
    return memory.last(project);
  };
  assert.ok(await last(saved));
  assert.equal(await last(saved, { ...P, repo: 'o/other' }), null);
  assert.equal(await last(saved, { ...P, account: 'invented' }), null);
  assert.equal(await last({ ...saved, account: 'invented' }), null);
  assert.equal(await last({ ...saved, form: FORM - 1 }), null);
  assert.equal(await last({ ...saved, form: undefined }), null);
  assert.equal(await last({ ...saved, readAt: 'yesterday' }), null);
  assert.equal(await last({ ...saved, data: { ...saved.data, prs: null } }), null);
  assert.equal(await last(JSON.stringify(saved).slice(0, 40)), null);
  assert.equal(await last('null'), null);
  assert.equal(await createMemory({ root: await folder(t) }).last(P), null, 'no file');
});

test('a file the board ignores makes it wait for GitHub, and nothing is said', async (t) => {
  const b = await board(t, { start: { issues: [anyIssue(1)], slow: 500 }, prepare: (dir) => put(dir, 'broken') });
  const shown = await b.get();
  assert.equal(shown.cards.length, 1);
  assert.equal(shown.reading, undefined);
  assert.doesNotMatch(JSON.stringify([shown.problems, shown.notices]), /last\.json/);
});

test('a project that is not in config.json is not read from its file', async (t) => {
  const saved = await savedReading(t, { issues: [anyIssue(1)] });
  const b = await board(t, {
    prepare: async (dir) => {
      await put(dir, saved);
      await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, projects: [] }));
    },
  });
  assert.equal((await fetch(`${b.base}/api/projects/p`)).status, 404);
  assert.deepEqual((await (await fetch(`${b.base}/api/overview`)).json()).projects, []);
});

test('after a restart the project comes at once with the old time, and the new data follows when GitHub answers', async (t) => {
  const saved = await savedReading(t, { issues: [anyIssue(1)] });
  const b = await board(t, { start: { issues: [anyIssue(1), anyIssue(2)], slow: 4000 }, prepare: (dir) => put(dir, saved) });
  const started = Date.now();
  const overview = await (await fetch(`${b.base}/api/overview`)).json();
  const shown = await b.get();
  assert.ok(Date.now() - started < 3000, 'it did not wait for GitHub');
  assert.equal(shown.readAt, saved.readAt);
  assert.equal(shown.reading, true);
  assert.equal(shown.cards.length, 1);
  assert.equal(overview.readAt, saved.readAt);
  assert.equal(overview.reading, true);
  const then = await until(async () => {
    const data = await b.get();
    return data.cards.length === 2 && data;
  }, 'the new reading');
  assert.ok(then.readAt > saved.readAt);
  assert.equal(then.reading, undefined);
});

// PR 5 may merge by itself, PR 6 has a finding that sends it back, and PR 7 has a newer report in the session of its reviewer.
const world = () => {
  const start = ready(5, 6, 7);
  start.issues[2] = issue(3, { body: '**Sensitive:** yes' });
  return start;
};
const NEWER = report(7, { summary: 'Newer.', createdAt: '2026-06-01T11:00:00Z' });
const files = (saved) => ({ 'github/last.json': saved, 'reviews/6.json': report(6, { findings: [finding('important', 'now')] }), 'rev/data/p/reviews/7.json': NEWER });

/** Nothing was done with the project: not merged, not sent back, no report taken over and nothing written down. */
async function untouched(b) {
  assert.deepEqual(await b.merges(), []);
  for (const name of ['fixes/6.json', 'auto-merge/fix-6-1.json', 'auto-merge/sensitive.json', 'numbers', 'reviews/found/7.json']) assert.equal(await exists(join(b.data, name)), false, name);
  assert.equal(JSON.parse(await readFile(join(b.data, 'reviews', '7.json'), 'utf8')).summary, 'Invented.');
}

test('with only old data auto-fix sends nothing back, auto-merge merges nothing, no report is taken in and nothing is recorded', async (t) => {
  const saved = await savedReading(t, world());
  const b = await running(t, { start: { ...world(), slow: 6000 }, auto: { fix: true, merge: true }, files: files(saved) });
  // The board takes a report only from a session with a folder of its own.
  await b.session('r7', 'Review of PR #7', { cwd: join(b.data, 'rev'), originCwd: b.data });
  // And a report only once it has been as it is for a while.
  const then = new Date(Date.now() - 5 * 60_000);
  await utimes(join(b.data, 'rev', 'data', 'p', 'reviews', '7.json'), then, then);
  // A few looks of the page and the time the timer has to start its own.
  for (let i = 0; i < 4; i++) {
    const shown = await b.get();
    assert.equal(shown.reading, true);
    const card = (n) => shown.cards.find((c) => c.pr?.number === n);
    assert.equal(card(6).column, 'review');
    assert.equal(card(6).goesBack, undefined);
    assert.equal(card(5).autoMerge.on, false);
    await new Promise((r) => setTimeout(r, 600));
  }
  await untouched(b);
  // The same board does all of it once GitHub has answered, so the test would see it.
  await until(async () => (await exists(join(b.data, 'fixes', '6.json'))) && (await b.merges()).length, 'the board acts on the new reading');
  await until(() => exists(join(b.data, 'reviews', 'found', '7.json')), 'the report is taken in');
});

test('a reading that ends while the board puts a project together does not make the old data new', async (t) => {
  const saved = await savedReading(t, ready(5));
  // Reading the order of the ideas takes longer than the reading of GitHub, so that one ends halfway through the answer.
  const slowly = async (dir) => {
    await put(dir, saved);
    await mkdir(join(dir, 'data', 'p', 'reviews'), { recursive: true });
    await writeFile(join(dir, 'data', 'p', 'reviews', '5.json'), JSON.stringify(report(5)));
    const file = join(dir, 'src', 'order.mjs');
    const code = await readFile(file, 'utf8');
    assert.ok(code.includes('export async function readOrder(root, id) {'), 'src/order.mjs has no readOrder any more');
    await writeFile(file, code.replace('export async function readOrder(root, id) {', '$&\n  await new Promise((r) => setTimeout(r, 4000));'));
  };
  const b = await board(t, { start: { ...ready(5), slow: 1500 }, auto: { merge: true }, prepare: slowly });
  const shown = await b.get();
  assert.equal(shown.readAt, saved.readAt);
  assert.equal(shown.reading, true);
  assert.equal(shown.cards.find((c) => c.pr?.number === 5).autoMerge.on, false);
});

test('when GitHub cannot be read after a restart, the old data stays for looking and a click is refused', async (t) => {
  const saved = await savedReading(t, world());
  // The lists fail, and one pull request can still be asked: without the rule a click would merge on the old data.
  const b = await running(t, { start: { ...world(), failing: 'orderBy' }, auto: { fix: true, merge: true }, files: files(saved) });
  const shown = await until(async () => {
    const data = await b.get();
    return data.problems.length && !data.reading && data;
  }, 'the reading failed');
  assert.equal(shown.readAt, saved.readAt);
  const card = shown.cards.find((c) => c.pr?.number === 5);
  const refused = await b.post(`prs/5/merge`, click(card));
  assert.equal(refused.status, 409, refused.text);
  await untouched(b);
});

test('a click right after a restart waits for the new reading, and goes by it', async (t) => {
  const saved = await savedReading(t, ready(5));
  const b = await running(t, { start: { ...ready(5), slow: 2000 }, auto: {}, files: { 'github/last.json': saved } });
  const card = await b.card();
  const started = Date.now();
  const done = await b.post('prs/5/merge', click(card));
  assert.ok(Date.now() - started > 1000, 'it waited for the reading');
  assert.equal(done.status, 200, done.text);
  assert.equal((await b.merges()).length, 1);
});

test('with a used up limit the time of a saved reading of another day is said with its day', async (t) => {
  const saved = await savedReading(t, { issues: [anyIssue(1)] });
  const b = await board(t, { start: { issues: [anyIssue(1)], limitedUntil: Date.now() + HOURS }, prepare: (dir) => put(dir, { ...saved, readAt: Date.parse('2026-05-03T09:00:00Z') }) });
  const shown = await until(async () => {
    const data = await b.get();
    return data.problems.length && data;
  }, 'the limit');
  assert.match(shown.problems.join(' '), /was read at \d\d:\d\d on 3 May\./);
});

// The page is drawn from a saved reading as it is, so a new form of the data needs a new `FORM`.
test('what a reading holds is what FORM says: change FORM when this changes', async (t) => {
  await github(t, { issues: [anyIssue(1)], prs: [pull(5)] });
  const data = await createMemory().read(P);
  const keys = (x) => Object.keys(x).sort().join(' ');
  assert.deepEqual([FORM, keys(data), keys(data.issues[0]), keys(data.prs[0])], [
    1,
    'baselines conventions docs docsUnread external isPrivate issues map mapUnread prs readme releases releasesUnread testingDoc',
    'body closedAt createdAt labels number state stateReason subIssues title updatedAt url',
    'additions baseRefName body branch changedFiles checks closes closesElsewhere createdAt deletions files filesComplete filesMoved headSha intoMain isDraft mergeCommit mergeQueue mergeable mergedAt number restComplete state title updatedAt url',
  ]);
});
