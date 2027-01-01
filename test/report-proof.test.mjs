// How the board knows that a reviewer or a security specialist wrote a report, whatever the title of that session is now (D77). Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { SHA, report, rounds, running, until } from './auto-merge-board.mjs';
import { click, later } from './board-on-fake.mjs';
import { removeTempDir } from './temp-dir.mjs';

/** A board whose report was taken from the folder of session `rev`; after that the session has another title. */
async function taken(t, { security = false, ...more } = {}) {
  const name = security ? '5-security.json' : '5.json';
  const folder = (b) => join(b.data, 'worktrees', 'rev');
  const b = await running(t, { auto: { merge: false }, reviewers: security ? [5] : [], ...more });
  const write = async (value, age = 60_000) => {
    const file = join(folder(b), 'data', 'p', 'reviews', name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
    await utimes(file, new Date(Date.now() - age), new Date(Date.now() - age));
  };
  const title = (text, over = {}) => b.session('rev', text, { cwd: folder(b), originCwd: b.data, createdAt: Date.now() - 3_600_000, ...over });
  await write(report(5, { createdAt: later(20) }));
  await title(security ? 'Security review of PR #5' : 'Review of PR #5');
  const from = security ? 'securityFromSpecialist' : 'reportFromReviewer';
  await until(async () => (await b.card())[from], 'the report');
  await title(security ? 'Security review of PR #9' : 'Review of PR #9');
  return { ...b, write, title, from, name, folder: folder(b), note: join(b.data, 'reviews', 'found', name), own: join(b.data, 'reviews', name) };
}
const textsOf = async (b) => (await b.card()).autoMerge.blocks.map((x) => x.text);
const NOBODY = { false: "The board didn't take this report from a reviewer itself, so you decide.", true: "The board didn't take this report from the security specialist itself, so you decide." };

for (const security of [false, true]) {
  const who = security ? 'security specialist' : 'reviewer';
  test(`a report the board took from the ${who} counts when that session has the title of its next pull request, and only as it was`, async (t) => {
    const b = await taken(t, { security });
    const note = JSON.parse(await readFile(b.note, 'utf8'));
    const own = JSON.parse(await readFile(b.own, 'utf8'));
    assert.deepEqual([note.session, note.digest.length, await textsOf(b)], ['local_rev', 64, []]);
    // Changed in the board's own folder, with the same commit and date.
    await writeFile(b.own, JSON.stringify({ ...own, summary: 'Other words.' }));
    assert.deepEqual(await textsOf(b), [`The report was changed after the board took it from the ${who}.`]);
    assert.equal((await b.card())[b.from], undefined);
    await writeFile(b.own, JSON.stringify(own));
    assert.deepEqual(await textsOf(b), []);
    // A later report in that folder, that the board did not take.
    await b.write({ ...own, createdAt: later(40), wouldMerge: false });
    assert.deepEqual(await textsOf(b), [`There is another report about this pull request in the folder of the ${who}.`]);
    await b.write('{ half');
    assert.match((await textsOf(b))[0], new RegExp(`^The board can't use the report in the folder of the ${who}: it is not complete`));
    await b.write(own);
    assert.deepEqual(await textsOf(b), []);
    // No note, and no session with this title.
    await writeFile(b.note, JSON.stringify({ ...note, headSha: SHA(1) }));
    assert.deepEqual(await textsOf(b), [NOBODY[security]]);
    await writeFile(b.note, JSON.stringify(note));
    await removeTempDir(b.folder);
    assert.deepEqual(await textsOf(b), [`The folder of the ${who} is gone, so the board can't check that this is the last report.`]);
    await rm(join(b.dir, 'sessions', 'local_rev.json'));
    assert.deepEqual(await textsOf(b), [`The session of the ${who} is gone, so the board can't check that this is the last report.`]);
  });

  test(`an older note about a report of the ${who} is renewed only from the folder of another review, with every check of a new report`, async (t) => {
    const b = await taken(t, { security });
    const { headSha, createdAt } = JSON.parse(await readFile(b.note, 'utf8'));
    const own = JSON.parse(await readFile(b.own, 'utf8'));
    const old = () => writeFile(b.note, JSON.stringify({ headSha, createdAt }));
    const title = security ? 'Security review of PR #9' : 'Review of PR #9';
    const held = async (what) => {
      await old();
      assert.deepEqual(await textsOf(b), [NOBODY[security]], what);
      assert.deepEqual(JSON.parse(await readFile(b.note, 'utf8')), { headSha, createdAt }, what);
    };
    await b.title('Something else');
    await held('no reviewer by its title');
    await b.title(security ? 'Review of PR #9' : 'Security review of PR #9');
    await held('a review of the other kind');
    await b.title(title, { branch: 'work-5' });
    await held('it worked on the branch');
    await b.title(title, { lastActivityAt: Date.now(), lastTurnEdgeAt: 0, latestUserFrameAt: Date.now() - 1000 });
    await held('at work');
    await b.title(title);
    await b.write({ ...own, summary: 'Other words.' });
    await held('not the same report');
    await b.write(own);
    // The same report, in the folder of a session of another project.
    const elsewhere = join(b.dir, 'other', 'rev');
    const there = join(elsewhere, 'data', 'p', 'reviews', b.name);
    await mkdir(dirname(there), { recursive: true });
    await writeFile(there, JSON.stringify(own));
    await utimes(there, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    await b.title(title, { cwd: elsewhere, originCwd: join(b.dir, 'other') });
    await held('of another project');
    await b.title(title);
    // The same report on both sides, but one that would not be taken as a new one: its date is days ahead.
    const ahead = { ...own, createdAt: new Date(Date.now() + 3 * 86_400_000).toISOString() };
    const note = { headSha, createdAt: ahead.createdAt };
    await writeFile(b.own, JSON.stringify(ahead));
    await b.write(ahead);
    await writeFile(b.note, JSON.stringify(note));
    assert.ok((await textsOf(b)).includes(NOBODY[security]));
    assert.deepEqual(JSON.parse(await readFile(b.note, 'utf8')), note);
    await writeFile(b.own, JSON.stringify(own));
    await b.write(own);
    await old();
    assert.deepEqual(await textsOf(b), []);
    assert.equal(JSON.parse(await readFile(b.note, 'utf8')).session, 'local_rev');
  });
}

const titled = (kind) => `The session this report came from is no ${kind} by its title, so you decide.`;

// Each on a report the board really took and that still lies there: one thing changed, and it is held.
for (const security of [false, true]) {
  const who = security ? 'security specialist' : 'reviewer';
  const own = security ? 'Security review of PR #5' : 'Review of PR #5';
  test(`a report the board took from the ${who} is held as soon as that session would not pass the checks of a new one`, async (t) => {
    const b = await taken(t, { security });
    const report = await readFile(b.own, 'utf8');
    const holds = async (text, what) => assert.ok((await textsOf(b)).includes(text), `${what}: ${JSON.stringify(await textsOf(b))}`);
    const goes = async (what) => assert.deepEqual(await textsOf(b), [], what);
    const refused = (why) => `The board can't go by the report of the ${who}: ${why}.`;

    // It may go on with another pull request, stand by for the next ticket, or for the specialist do another job.
    for (const next of security ? ['Security review of PR #9', 'Security: Invented'] : ['Review of PR #9', 'Reviewer standing by (ticket 2)']) {
      await b.title(next);
      await goes(next);
    }
    await b.title('Something else');
    await holds(titled(who), 'another title');
    await b.title(security ? 'Review of PR #9' : 'Security review of PR #9');
    await holds(titled(who), 'the other kind');
    await b.title(own, { branch: 'work-5' });
    await holds(refused('its session worked on the branch of this pull request'), 'on the branch');
    await b.session('coder', 'T-1 · Invented');
    await b.title(own, { spawnedFrom: { sessionId: 'local_coder' } });
    await holds(refused('its session was started by the one that builds this pull request'), 'started by the builder');
    await b.title(own);
    await goes('as it was');
    await b.session('else', 'Invented', { cwd: b.folder, originCwd: b.data });
    await holds(refused('another session works in the same folder'), 'a shared folder');
    await rm(join(b.dir, 'sessions', 'local_else.json'));
    await b.title(own, { cwd: b.data });
    await holds(refused('its session has no folder of its own'), 'no folder of its own');
    // The same report in the folder of a session of another project.
    const elsewhere = join(b.dir, 'other', 'rev');
    const there = join(elsewhere, 'data', 'p', 'reviews', b.name);
    await mkdir(dirname(there), { recursive: true });
    await writeFile(there, report);
    await utimes(there, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    await b.title(own, { cwd: elsewhere, originCwd: join(b.dir, 'other') });
    await holds('The session this report came from is not of this project, so you decide.', 'another project');
    await b.title(own);
    await goes('back again');
    await rm(join(b.folder, 'data', 'p', 'reviews', b.name));
    await holds(`The report is no longer in the folder of the ${who}.`, 'gone from the folder');
    await b.write(JSON.parse(report));
    await goes('there again');
    // No note of the board at all.
    await rm(b.note);
    await holds(NOBODY[security], 'no note');
  });
}

test('the timer leaves a report alone that the board did not take, and merges once it has taken one', async (t) => {
  const b = await running(t, { reviewers: [] });
  await b.session('rev', 'Review of PR #5', { cwd: join(b.data, 'worktrees', 'rev'), originCwd: b.data });
  await rounds(b);
  assert.deepEqual(await b.merges(), []);
  assert.deepEqual(await textsOf(b), [NOBODY.false]);
  const file = join(b.data, 'worktrees', 'rev', 'data', 'p', 'reviews', '5.json');
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(report(5, { createdAt: later(20), summary: 'Newer.' })));
  await utimes(file, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  await until(async () => (await b.tried())?.result === 'merged', 'a merge');
});

test('the button merges a pull request whose report the board did not take', async (t) => {
  const b = await running(t, { reviewers: [], auto: {} });
  const card = await b.card();
  assert.deepEqual(await textsOf(b), [NOBODY.false]);
  assert.equal((await b.post('prs/5/merge', click(card))).status, 200);
  assert.equal((await b.merges()).length, 1);
});

test('a reviewer at work on this pull request still holds it, next to a note', async (t) => {
  const b = await taken(t);
  await b.session('r2', 'Review of PR #5', { cwd: join(b.data, 'worktrees', 'r2'), originCwd: b.data, lastActivityAt: Date.now(), lastTurnEdgeAt: 0, latestUserFrameAt: Date.now() - 1000 });
  assert.deepEqual(await textsOf(b), ['A reviewer is still looking at it.']);
});

test('with only the note as proof the timer merges it', async (t) => {
  const b = await taken(t, { auto: { merge: true }, files: { 'auto-merge/pause.json': { paused: true, changedAt: later() } } });
  await b.post('pause', { paused: false });
  await until(async () => (await b.tried())?.result === 'merged', 'a merge');
  assert.deepEqual((await readdir(join(b.data, 'auto-merge'))).filter((n) => n.endsWith('.tmp')), []);
});
