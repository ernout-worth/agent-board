// The board finds a review report in the reviewer's own folder (src/found-reports.mjs): from which session, when, and what
// the card says when it does not take it. Everything here is invented, and nothing goes to GitHub.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, link, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './free-port.mjs';
import { boardViewHtml } from '../public/board-view.js';
import { buildBoard } from '../src/board.mjs';
import { MAX_REPORT, proveReports, takeReports, unheardReports } from '../src/found-reports.mjs';
import { atWork, QUIET_AFTER, readReports, readSessions } from '../src/local.mjs';
import { buildWithReports } from '../src/project.mjs';
import { removeTempDir } from './temp-dir.mjs';

// The page files hook their buttons at load; this gives them somewhere to hook to. Only the markup is looked at.
const element = () => ({ addEventListener() {}, querySelectorAll: () => [] });
globalThis.document ??= { getElementById: element };
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { ticketHtml } = await import('../public/ticket.js');
const { state } = await import('../public/shared.js');

const here = fileURLToPath(new URL('..', import.meta.url));
const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const TEMPLATE = JSON.parse(await readFile(join(here, 'team', 'templates', 'review.json'), 'utf8'));
const report = (over = {}) => ({ ...TEMPLATE, pr: 5, headSha: HEAD, createdAt: '2026-06-02T10:00:00Z', part: 'Shop', ...over });
const BY = { author: 'invented', fromFork: false, headOwner: 'invented' };
/** The same in an answer of GitHub. */
const ON_GITHUB = { author: { __typename: 'User', login: 'invented' }, isCrossRepository: false, headRepositoryOwner: { __typename: 'User', login: 'invented' } };
const PR = { ...BY, number: 5, title: 'A-1 · One', url: 'https://example.test/pull/5', state: 'OPEN', isDraft: false, body: '', headSha: HEAD, branch: 'a-1', baseRefName: 'main', mergeable: 'MERGEABLE', closes: [2], checks: [], createdAt: '2026-06-01T00:00:00Z', updatedAt: '2026-06-01T00:00:00Z' };
const ISSUE = { author: 'invented', number: 2, title: 'A-1 · One', url: 'https://example.test/2', state: 'OPEN', stateReason: null, body: '', labels: [], subIssues: [], createdAt: '2026-06-01T00:00:00Z', updatedAt: '2026-06-01T00:00:00Z', closedAt: null };

const ago = (ms) => Date.now() - ms;
const MINUTE = 60_000;
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
const exists = (file) => stat(file).then(() => true, () => false);

/** A project folder, the board's data folder and the session files of Claude desktop, all in a folder of their own. */
async function world(t) {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-found-'));
  t.after(() => removeTempDir(root));
  const project = join(root, 'code');
  const sessions = join(root, 'sessions');
  await mkdir(join(root, 'data', 'p', 'reviews'), { recursive: true });
  await mkdir(sessions, { recursive: true });
  const folder = (name) => join(project, '.claude', 'worktrees', name);
  /** A session file. Without `working` its last turn has ended. */
  const session = async (id, title, { in: name = id, working = false, created = 60 * MINUTE, quiet = 2 * MINUTE, ...more } = {}) => {
    const last = ago(quiet);
    await mkdir(folder(name), { recursive: true });
    await writeFile(join(sessions, `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, title, cwd: folder(name), originCwd: project, branch: `claude/${id}`, createdAt: ago(created), lastActivityAt: last, lastTurnEdgeAt: working ? last - 40_000 : last, latestUserFrameAt: working ? last - 39_000 : last - 40_000, ...more }));
  };
  const file = (name, leaf = '5.json') => join(folder(name), 'data', 'p', 'reviews', leaf);
  /** Puts a file in a session's folder, last changed `age` ago. */
  const put = async (name, value, { leaf, age = MINUTE } = {}) => {
    await mkdir(dirname(file(name, leaf)), { recursive: true });
    await writeFile(file(name, leaf), typeof value === 'string' ? value : JSON.stringify(value));
    const when = new Date(ago(age));
    await utimes(file(name, leaf), when, when);
  };
  const boards = join(root, 'data', 'p', 'reviews');
  const own = (leaf = '5.json') => join(boards, leaf);
  const keep = (value, leaf) => writeFile(own(leaf), JSON.stringify(value));
  /** One reading, as the server and team.mjs do it. */
  const read = async ({ pr = PR, parts = [], partsOf = () => parts, issue = ISSUE } = {}) => {
    process.env.AGENT_BOARD_SESSIONS = sessions;
    const [found, reports] = await Promise.all([readSessions(project), readReports(boards)]);
    const board = (more) => buildBoard({ repo: 'x/y', issues: [issue], prs: [pr], sessions: found.sessions, reports: reports.reports, security: reports.security, fromReviewer: reports.fromReviewer, fromSpecialist: reports.fromSpecialist, ...more });
    const taken = await takeReports({ root, id: 'p', cards: board().cards, sessions: found.reviewSessions, partsOf });
    const after = await readReports(boards);
    const [card] = board({ reports: after.reports, security: after.security, fromReviewer: after.fromReviewer, fromSpecialist: after.fromSpecialist, atReview: taken.atReview }).cards;
    return { taken, card, found };
  };
  return { root, project, sessions, folder, session, file, put, own, keep, read, boards };
}

const REVIEW = 'Review of PR #5';

test('a right report in the reviewer’s folder is on the board at the next read, and the earlier round is kept', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  await w.keep(report({ headSha: OLD, createdAt: '2026-06-01T10:00:00Z' }));
  await w.put('rev', report());
  const before = await readFile(w.file('rev'), 'utf8');

  const { card, taken } = await w.read();

  assert.deepEqual(await json(w.own()), report());
  assert.equal(card.column, 'review');
  assert.equal(card.reportFromReviewer, true);
  assert.equal(card.reviewerWork, undefined);
  assert.deepEqual(Object.keys(taken.reports), ['5']);
  assert.equal((await json(w.own(`rounds/5-${OLD}.json`))).headSha, OLD);
  assert.equal((await json(w.own(`rounds/5-${HEAD}.json`))).headSha, HEAD);
  // The reviewer's folder is as it was.
  assert.equal(await readFile(w.file('rev'), 'utf8'), before);
  assert.deepEqual(await readdir(dirname(w.file('rev'))), ['5.json']);
  // The next reading has nothing left to do, and still says where it came from.
  const again = await w.read();
  assert.deepEqual([again.taken.reports, again.card.reportFromReviewer], [{}, true]);
  // A report the lead put there instead is not the reviewer's.
  await w.keep(report({ createdAt: '2026-06-03T10:00:00Z' }));
  assert.equal((await w.read()).card.reportFromReviewer, undefined);
});

test('the security specialist’s report goes the same way, from its own session', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  await w.session('sec', 'Security review of PR #5');
  await w.put('rev', report());
  await w.put('sec', report({ summary: 'Secure.', findings: [] }), { leaf: '5-security.json' });
  // A security report the reviewer's session wrote is not the specialist's.
  await w.put('rev', report({ summary: 'Not the specialist.', createdAt: '2026-06-09T10:00:00Z', findings: [] }), { leaf: '5-security.json' });

  const { card } = await w.read();

  assert.equal((await json(w.own('5-security.json'))).summary, 'Secure.');
  assert.deepEqual([card.reportFromReviewer, card.securityFromSpecialist, card.securityCurrent], [true, true, true]);
});

test('a report in a coder’s folder, or in one of an older reviewer session, is not taken', async (t) => {
  const w = await world(t);
  await w.session('coder', 'A-1 · One', { branch: 'a-1' });
  await w.session('old', REVIEW, { created: 120 * MINUTE });
  await w.session('rev', REVIEW, { created: 60 * MINUTE });
  await w.put('coder', report());
  await w.put('old', report());

  const { card } = await w.read();

  assert.equal(await exists(w.own()), false);
  assert.equal(card.column, 'prereview');
  assert.deepEqual(card.reviewerWork, { state: 'stopped', why: null });
});

test('a session that could be the coder’s is not read, and the card says why', async (t) => {
  const cases = [
    ['its session works in the project', async (w) => { await w.session('rev', REVIEW, { cwd: w.project }); await mkdir(join(w.project, 'data', 'p', 'reviews'), { recursive: true }); await writeFile(join(w.project, 'data', 'p', 'reviews', '5.json'), JSON.stringify(report())); }, /no folder of its own/],
    ['another session works in that folder', async (w) => { await w.session('coder', 'A-1 · One', { in: 'rev' }); await w.session('rev', REVIEW); }, /another session works in the same folder/],
    ['it has the pull request’s branch', async (w) => { await w.session('rev', REVIEW, { branch: 'a-1' }); }, /worked on the branch of this pull request/],
    ['it wrote to the pull request’s branch', async (w) => { await w.session('rev', REVIEW, { writtenBranches: [`${w.folder('rev')}\0a-1`] }); }, /worked on the branch of this pull request/],
    ['the coder started it', async (w) => { await w.session('coder', 'A-1 · One', { branch: 'a-1' }); await w.session('rev', REVIEW, { spawnedFrom: { sessionId: 'local_coder' } }); }, /started by the one that builds/],
    ['the coder, on another name for its branch, started it', async (w) => { await w.session('coder', 'A-1 · One', { branch: 'claude/other-name' }); await w.session('rev', REVIEW, { spawnedFrom: { sessionId: 'local_coder' } }); }, /started by the one that builds/],
    ['a helper of the coder started it', async (w) => { await w.session('coder', 'A-1 · One', { branch: 'claude/other-name' }); await w.session('helper', 'Helper', { spawnedFrom: { sessionId: 'local_coder' } }); await w.session('rev', REVIEW, { spawnedFrom: { sessionId: 'local_helper' } }); }, /started by the one that builds/],
    ['a session that was on the branch earlier started it', async (w) => { await w.session('dev', 'Something else', { workedBranches: ['a-1'] }); await w.session('rev', REVIEW, { spawnedFrom: { sessionId: 'local_dev' } }); }, /started by the one that builds/],
    ['a helper of a session on the branch started it', async (w) => { await w.session('dev', 'Something else', { branch: 'a-1' }); await w.session('helper', 'Helper', { spawnedFrom: { sessionId: 'local_dev' } }); await w.session('rev', REVIEW, { spawnedFrom: { sessionId: 'local_helper' } }); }, /started by the one that builds/],
  ];
  for (const [name, arrange, why] of cases) {
    const w = await world(t);
    await arrange(w);
    if (name !== 'its session works in the project') await w.put('rev', report());
    const { card } = await w.read();
    assert.equal(await exists(w.own()), false, name);
    assert.match(card.reviewerWork.why, why, name);
  }
});

test('a folder that an archived session used before is the reviewer’s now, but what that one left there is not', async (t) => {
  const w = await world(t);
  await w.session('gone', 'A-1 · One', { in: 'rev', isArchived: true, branch: 'a-1' });
  await w.session('rev', REVIEW, { created: 10 * MINUTE });
  await w.put('rev', report(), { age: 30 * MINUTE });
  assert.match((await w.read()).card.reviewerWork.why, /before this session started/);
  assert.equal(await exists(w.own()), false);
  await w.put('rev', report());
  assert.equal((await w.read()).card.column, 'review');
});

test('a report that is incomplete, about an older commit or changed less than 30 seconds ago is not taken', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  const not = async (value, why, options, read) => {
    await w.put('rev', value, options);
    const { card } = await w.read(read);
    assert.equal(await exists(w.own()), false, String(why));
    assert.equal(card.column, 'prereview', String(why));
    assert.match(card.reviewerWork.why, why);
  };
  await not(report({ summary: '' }), /not complete: "summary" is missing/);
  await not(report({ part: 'Made up' }), /not complete: "part" is "Made up"/, {}, { parts: ['Shop'] });
  await not(report(), /map could not be read/, {}, { parts: null });
  await not(report({ headSha: OLD }), /about an older commit/);
  await not(report({ createdAt: '2999-01-01T00:00:00Z' }), /date is in the future/);
  await not(JSON.stringify(report()).slice(0, 200), /not complete \(not valid JSON\)/);
  await not(report(), /less than 30 seconds ago/, { age: 20_000 });
  await not('null', /"pr" must be|not a JSON object/);
  await not(report({ findings: [null] }), /not complete|could not be checked/);
});

test('between two reports of one commit only a later date replaces the board’s, and otherwise the card says so', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  const mine = report({ createdAt: '2026-06-05T10:00:00Z', summary: 'The board’s.' });
  // Older or with the same date: a corrected report never stays behind without a word, and never replaces a newer one.
  for (const createdAt of ['2026-06-04T10:00:00Z', mine.createdAt]) {
    await w.keep(mine);
    await w.put('rev', report({ createdAt }));
    const { card } = await w.read();
    assert.deepEqual(await json(w.own()), mine, createdAt);
    assert.match(card.reviewerWork.why, /differs from the report the board has and is not dated later/, createdAt);
  }
  // A newer report that is not right leaves the good one, and says so.
  await w.put('rev', report({ createdAt: '2026-06-06T10:00:00Z', summary: '' }));
  const worse = await w.read();
  assert.deepEqual(await json(w.own()), mine);
  assert.match(worse.card.reviewerWork.why, /not complete/);
  // A newer one that is right does replace it.
  await w.put('rev', report({ createdAt: '2026-06-06T10:00:00Z' }));
  await w.read();
  assert.equal((await json(w.own())).createdAt, '2026-06-06T10:00:00Z');
  // A report of the board that can't be read is left for the lead.
  await writeFile(w.own(), '{ half');
  assert.match((await w.read()).card.reviewerWork.why, /board’s own report can’t be read/);
  assert.equal(await readFile(w.own(), 'utf8'), '{ half');
});

test('a report of a newer commit is taken, whatever date the reviewer typed in it', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  for (const createdAt of ['2026-06-04T10:00:00Z', '2026-06-05T10:00:00Z']) {
    await w.keep(report({ headSha: OLD, createdAt: '2026-06-05T10:00:00Z' }));
    await w.put('rev', report({ createdAt }));
    const { card } = await w.read();
    assert.deepEqual(await json(w.own()), report({ createdAt }), createdAt);
    assert.deepEqual([card.column, card.reviewerWork], ['review', undefined], createdAt);
  }
});

test('the panel of Your review shows where the reviewers are and whose report it is, also after a fix was asked', () => {
  const card = buildBoard({ repo: 'x/y', issues: [ISSUE], prs: [PR], sessions: [], reports: { 5: report() }, fromReviewer: { 5: true }, atReview: { 5: { review: { state: 'stopped', why: 'it is about an older commit' }, security: { state: 'working', since: 1 } } } }).cards[0];
  const data = { id: 'p', repo: 'x/y', cards: [card], epics: [], briefs: [] };
  const fix = { pr: 5, headSha: HEAD, requestedAt: '2026-06-02T11:00:00Z', status: 'new', findings: [], note: 'x' };
  data.columns = [{ id: 'review', title: 'Your review' }, { id: 'building', title: 'Building' }];
  for (const at of [card, { ...card, column: 'building', fix }]) {
    state.data = { ...data, cards: [at] };
    const html = ticketHtml(at, state.data, { project: 'p', view: 'board', item: at.id });
    const decision = html.slice(html.indexOf('Your decision'), html.indexOf('data-key="details"'));
    assert.match(decision, /Reviewer has stopped, report not taken: it is about an older commit/, at.column);
    assert.match(decision, /Security specialist at work/, at.column);
    assert.match(html, /This report came from the reviewer/, at.column);
  }
});

test('after new commits, a report the board already took over is no reason for a red line', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  await w.session('sec', 'Security review of PR #5');
  await w.put('rev', report());
  await w.put('sec', report({ findings: [] }), { leaf: '5-security.json' });
  await w.read();
  // Nor when the same report would not pass now: here the map can't be read any more.
  assert.equal((await w.read({ parts: null })).card.reviewerWork, undefined);
  const next = { pr: { ...PR, headSha: 'c'.repeat(40) } };

  const quiet = async (when) => {
    const { card } = await w.read(next);
    assert.deepEqual([card.reviewerWork, card.securityWork], [undefined, undefined], when);
  };
  await quiet('the same files');
  await rm(join(w.folder('rev'), 'data'), { recursive: true });
  await rm(join(w.folder('sec'), 'data'), { recursive: true });
  await quiet('the files are gone');

  // A new round: a session that started after the board got the report has nothing yet, and that is said.
  await w.session('rev2', REVIEW, { created: -1000, quiet: -2000 });
  assert.deepEqual((await w.read(next)).card.reviewerWork, { state: 'stopped', why: null });
});

test('a reviewer that was active again, or left something else there, is never silent', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  await w.put('rev', report());
  await w.read();
  const next = { pr: { ...PR, headSha: 'c'.repeat(40) } };
  // Done with that round: nothing to say, and nobody is on the new one.
  assert.equal((await w.read(next)).card.turn.line, 'waiting for the review');
  // Another report of the old commit in the same folder, without the session having been active since: said.
  await w.put('rev', report({ summary: 'Again.', createdAt: '2026-06-03T10:00:00Z' }));
  assert.match((await w.read(next)).card.reviewerWork.why, /about an older commit/);
  // Asked again in the same session, and it wrote nothing new: said, with the old file and without one.
  await w.put('rev', report());
  await w.session('rev', REVIEW, { quiet: -1000 });
  const again = (await w.read(next)).card;
  assert.match(again.reviewerWork.why, /about an older commit/);
  assert.equal(again.turn.line, 'the reviewer has stopped');
  await rm(w.file('rev'));
  assert.deepEqual((await w.read(next)).card.reviewerWork, { state: 'stopped', why: null });
});

test('beside a good report, a file that does not name a full commit is said', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  await w.keep(report());
  for (const value of [report({ headSha: HEAD.slice(0, 7) }), 'null', '{}', '[]']) {
    await w.put('rev', value);
    assert.ok((await w.read()).card.reviewerWork?.why, JSON.stringify(value).slice(0, 80));
  }
  await w.put('rev', report({ headSha: OLD }));
  assert.equal((await w.read()).card.reviewerWork, undefined);
});

test('a pull request of two tickets: the builder of either one is its builder', async (t) => {
  const w = await world(t);
  await w.session('coder', 'A-1 · One', { branch: 'claude/other' });
  await w.session('rev', REVIEW, { spawnedFrom: { sessionId: 'local_coder' } });
  await w.put('rev', report());
  process.env.AGENT_BOARD_SESSIONS = w.sessions;
  const { reviewSessions } = await readSessions(w.project);
  const cards = [{ pr: PR, sessions: [{ id: 'local_coder' }] }, { pr: PR, sessions: [] }];
  const taken = await takeReports({ root: w.root, id: 'p', cards, sessions: reviewSessions, partsOf: () => [] });
  assert.match(taken.atReview[5].review.why, /started by the one that builds/);
  assert.equal(await exists(w.own()), false);
});

test('an older note is not renewed over the note of a report that was taken meanwhile', async (t) => {
  const w = await world(t);
  await w.session('rev', 'Review of PR #9');
  await w.put('rev', report());
  const { found } = await w.read();
  const cards = [{ pr: PR, sessions: [], report: report() }];
  const prove = () => proveReports({ root: w.root, id: 'p', cards, notes: { review: { 5: { headSha: HEAD, createdAt: report().createdAt } } }, sessions: found.folderSessions, partsOf: () => [], renew: true });
  // What this reading holds is the older report. On disk there is a newer one by now, with its own note.
  const newer = { headSha: HEAD, createdAt: '2026-06-03T10:00:00Z', digest: 'invented', session: 'local_other' };
  await mkdir(join(w.boards, 'found'), { recursive: true });
  await writeFile(join(w.boards, 'found', '5.json'), JSON.stringify(newer));
  await w.keep(report({ createdAt: newer.createdAt }));
  await prove();
  assert.deepEqual([await json(join(w.boards, 'found', '5.json')), cards[0].reportProof], [newer, undefined]);
  await w.keep(report());
  await prove();
  assert.deepEqual([(await json(join(w.boards, 'found', '5.json'))).session, cards[0].reportProof], ['local_rev', {}]);
});

test('through the board that takes reports over, the modules, plans, answers, approvals and unread sessions still arrive', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  await w.put('rev', report());
  process.env.AGENT_BOARD_SESSIONS = w.sessions;
  const map = { text: '# Parts\n\n## Shop\nSells.\n- place: middle\n\n## Cart\nHolds.\n- place: in Shop, module\n', url: 'u' };
  const issues = [{ ...ISSUE, body: 'Part: Cart' }, { ...ISSUE, number: 3, title: 'A-2 · Two', body: 'Part: Cart' }];
  const brief = (slug, status) => ({ slug, name: slug, status, body: '## Why\nBecause.', updatedAt: '2026-06-01T00:00:00Z', files: [] });
  const build = async (take, found = true) => {
    const local = { ...(await readSessions(w.project)), ...(await readReports(w.boards)), found, notices: [], fixes: {}, briefs: [brief('planned', 'approved'), brief('answered', 'draft'), brief('yes', 'draft')], plans: [{ slug: 'planned' }], answers: { answered: [{ status: 'new', question: 'q', at: '2026-06-01T00:00:00Z' }] }, approvals: { yes: { status: 'new', at: '2026-06-01T00:00:00Z' } } };
    const { cards } = await buildWithReports({ project: { id: 'p', repo: 'x/y', dir: w.project }, root: w.root, gh: { viewer: 'invented', issues, prs: [PR], map }, local, take });
    return Object.fromEntries(cards.map((c) => [c.id, c]));
  };
  for (const take of [false, true]) {
    const cards = await build(take);
    assert.equal(cards['2'].column, take ? 'review' : 'prereview');
    assert.deepEqual([cards['2'].parts.parts, cards['3'].parts.parts], [['Cart'], ['Cart']], `take ${take}`);
    assert.deepEqual(['planned', 'answered', 'yes'].map((x) => cards[`brief-${x}`].turn.line), ['the plan is written, the tickets are not placed yet', 'working in your answers', 'approved, the architect has not started'], `take ${take}`);
    assert.equal((await build(take, false))['3'].turn.unknown, true, `take ${take}`);
  }
});

test('a round that can’t be saved gives a notice with the board’s data too', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  await writeFile(join(w.boards, 'rounds'), '');
  await w.keep(report({ headSha: OLD }));
  await w.put('rev', report());
  process.env.AGENT_BOARD_SESSIONS = w.sessions;
  const local = { ...(await readSessions(w.project)), ...(await readReports(w.boards)), notices: [], briefs: [], plans: [], fixes: {} };
  await buildWithReports({ project: { id: 'p', repo: 'x/y', dir: w.project }, root: w.root, gh: { viewer: 'invented', issues: [ISSUE], prs: [PR] }, local });
  assert.match(local.notices.join(' '), /could not keep a copy/);
});

test('when the earlier round can’t be saved, nothing is taken and the card says so', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  const mine = report({ headSha: OLD });
  await w.keep(mine);
  // A file where the folder of the copies has to be: no copy can be written there.
  await writeFile(join(w.boards, 'rounds'), '');
  await w.put('rev', report());

  const { card, taken } = await w.read();

  assert.deepEqual(await json(w.own()), mine);
  assert.match(card.reviewerWork.why, /earlier round could not be saved/);
  assert.match(taken.notices.join(' '), /could not keep a copy/);
  assert.deepEqual(taken.reports, {});
  await rm(join(w.boards, 'rounds'));
  await w.read();
  assert.deepEqual(await json(w.own()), report());
  assert.deepEqual(await json(w.own(`rounds/5-${OLD}.json`)), mine);
});

test('a link, a very large file, a folder or a file that can’t be read is not taken and stops no other report', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  await w.session('other', 'Review of PR #6');
  await w.put('other', report({ pr: 6 }), { leaf: '6.json' });
  const outside = join(w.root, 'outside.json');
  await writeFile(outside, JSON.stringify(report()));
  const two = async (arrange, why) => {
    await rm(join(w.folder('rev'), 'data'), { recursive: true, force: true });
    await rm(w.own('6.json'), { force: true });
    await mkdir(dirname(w.file('rev')), { recursive: true });
    await arrange();
    process.env.AGENT_BOARD_SESSIONS = w.sessions;
    const { reviewSessions } = await readSessions(w.project);
    const cards = [5, 6].map((number) => ({ pr: { ...PR, number } }));
    const taken = await takeReports({ root: w.root, id: 'p', cards, sessions: reviewSessions, partsOf: () => [] });
    assert.match(taken.atReview[5].review.why, why);
    assert.equal(await exists(w.own()), false, String(why));
    assert.equal((await json(w.own('6.json'))).pr, 6, String(why));
  };
  await two(() => symlink(outside, w.file('rev')), /through a link/);
  await two(async () => {
    await rm(join(w.folder('rev'), 'data'), { recursive: true });
    await mkdir(join(w.root, 'elsewhere', 'p', 'reviews'), { recursive: true });
    await writeFile(join(w.root, 'elsewhere', 'p', 'reviews', '5.json'), JSON.stringify(report()));
    await symlink(join(w.root, 'elsewhere'), join(w.folder('rev'), 'data'), 'junction');
  }, /through a link/);
  await two(() => w.put('rev', JSON.stringify(report({ note: 'x'.repeat(MAX_REPORT) }))), /larger than 1 MB/);
  await two(async () => { await mkdir(w.file('rev')); }, /not a file|can’t be read/);
  if (process.platform !== 'win32' && process.getuid() !== 0) await two(async () => { await w.put('rev', report()); await chmod(w.file('rev'), 0); }, /can’t be read \(EACCES\)/);
});

test('the card tells apart: at work, stopped without a report, stopped with a report that is not right', async (t) => {
  const w = await world(t);
  const view = (card) => {
    const data = { id: 'p', repo: 'x/y', cards: [card], epics: [], briefs: [], columns: [{ id: 'prereview', title: 'Pre-review', hint: '' }, { id: 'review', title: 'Your review', hint: '' }] };
    const r = { project: 'p', view: 'board', item: card.id };
    state.data = data;
    return [boardViewHtml(data, r, { folds: { 'board/cards': true } }), ticketHtml(card, data, r)];
  };
  const says = (card, text) => { for (const html of view(card)) assert.match(html, text); };

  await w.session('rev', REVIEW, { working: true, created: 5 * MINUTE, quiet: 5000 });
  await w.put('rev', report({ summary: '' }));
  const working = (await w.read()).card;
  assert.equal(working.reviewerWork.state, 'working');
  says(working, /Reviewer at work, started 5 min/);
  assert.doesNotMatch(view(working).join(''), /not taken|has stopped/);

  await w.session('rev', REVIEW);
  await rm(w.file('rev'));
  says((await w.read()).card, /Reviewer has stopped, no report yet/);

  await w.put('rev', report({ headSha: OLD }));
  says((await w.read()).card, /Reviewer has stopped, report not taken: it is about an older commit/);

  await w.put('rev', report());
  const taken = (await w.read()).card;
  assert.match(view(taken)[0], /Report from the reviewer/);
  assert.match(view(taken)[1], /This report came from the reviewer/);
  assert.doesNotMatch(view(taken).join(''), /has stopped|at work/);

  await w.session('sec', 'Security review of PR #5', { working: true, quiet: 5000 });
  says((await w.read()).card, /Security specialist at work/);
  await w.session('sec', 'Security review of PR #5');
  await w.put('sec', report({ findings: [] }), { leaf: '5-security.json' });
  const both = (await w.read()).card;
  assert.match(view(both)[1], /This report came from the security specialist/);

  // The board has a security report of an earlier commit and the specialist stopped without a new one: the panel says both.
  await w.keep(report({ headSha: OLD, findings: [] }), '5-security.json');
  const before = new Date(ago(120 * MINUTE));
  await utimes(w.own('5-security.json'), before, before);
  await w.put('sec', report({ headSha: OLD, summary: 'Another one.', findings: [] }), { leaf: '5-security.json' });
  assert.match(view((await w.read()).card)[1], /Your decision<\/h3><p class="tags">[^\n]*Security specialist has stopped, report not taken: it is about an older commit/);
});

test('a report of a reviewer that is still at work is not taken yet', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW, { working: true, quiet: 5000 });
  await w.put('rev', report());
  assert.equal((await w.read()).card.column, 'prereview');
  assert.equal(await exists(w.own()), false);
});

test('at work: until the turn has ended, and never after the session has been quiet for long or is archived', () => {
  const now = 10_000_000;
  const s = (work, more = {}) => ({ lastActivityAt: now - 5000, isArchived: false, work, ...more });
  const running = { turnEdgeAt: now - 90_000, userAt: now - 89_000 };
  assert.equal(atWork(s(running), now), true);
  assert.equal(atWork(s({ turnEdgeAt: now - 5000, userAt: now - 90_000 }), now), false);
  // The first moment of a turn: the edge is just before the message.
  assert.equal(atWork(s({ turnEdgeAt: now - 5200, userAt: now - 5000 }), now), true);
  // A new session, and a file without these fields.
  assert.equal(atWork(s({ turnEdgeAt: 0, userAt: 0 }), now), true);
  assert.equal(atWork(s(undefined), now), true);
  assert.equal(atWork(s(running, { lastActivityAt: now - QUIET_AFTER - 1 }), now), false);
  assert.equal(atWork(s(running, { isArchived: true }), now), false);
});

test('two reads at the same moment give one copy, never half a file', async (t) => {
  const w = await world(t);
  await w.session('rev', REVIEW);
  await w.put('rev', report({ note: 'x'.repeat(500_000) }));
  const readings = await Promise.all(Array.from({ length: 6 }, () => w.read()));
  assert.equal(readings.filter((r) => r.taken.reports[5]).length, 1);
  for (const r of readings) assert.deepEqual([r.card.column, r.card.reviewerWork], ['review', undefined]);
  assert.equal((await json(w.own())).note.length, 500_000);
  assert.deepEqual((await readdir(w.boards)).sort(), ['5.json', 'found', 'rounds']);
  assert.deepEqual(await readdir(join(w.boards, 'rounds')), [`5-${HEAD}.json`]);
});

/** A copy of the board in the world's folder, with that one project and a stand-in `gh`. `run` gives a command of team.mjs. */
async function boardCopy(w) {
  const dir = w.root;
  for (const f of ['team', 'team.mjs', 'server.mjs', 'src', 'public']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
  const issues = JSON.stringify({ data: { viewer: ON_GITHUB.author, repository: { isPrivate: true, issues: page([{ ...ISSUE, ...ON_GITHUB, labels: { nodes: [] }, subIssues: { nodes: [] } }]) } } });
  const one = JSON.stringify({ data: { viewer: ON_GITHUB.author, repository: { isPrivate: true, pullRequest: { ...PR, ...ON_GITHUB, headRefName: PR.branch, headRefOid: HEAD, mergedAt: null, mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, closingIssuesReferences: { nodes: [{ number: 2, repository: { nameWithOwner: 'x/y' } }] }, commits: { nodes: [] } } } } });
  const prs = JSON.stringify({ data: { repository: { pullRequests: page([{ ...PR, ...ON_GITHUB, headRefName: PR.branch, headRefOid: HEAD, mergedAt: null, mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, closingIssuesReferences: { nodes: [{ number: 2, repository: { nameWithOwner: 'x/y' } }] }, commits: { nodes: [] } }]) } } });
  await mkdir(join(dir, 'bin'));
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await writeFile(join(dir, 'bin', 'gh'), `#!${process.execPath}\nimport { appendFileSync, existsSync } from 'node:fs';\nappendFileSync(${JSON.stringify(join(dir, 'gh.log'))}, 'x');\nif (existsSync(${JSON.stringify(join(dir, 'gh.down'))})) { console.error('gh: unreachable'); process.exit(1); }\nconst q = process.argv.find((x) => x.startsWith('query=')) ?? '';\nif (q.includes('pullRequest(number')) console.log(${JSON.stringify(one)});\nelse if (q.includes('issues(first')) console.log(${JSON.stringify(issues)});\nelse if (q.includes('pullRequests(first')) console.log(${JSON.stringify(prs)});\nelse { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }\n`);
  await chmod(join(dir, 'bin', 'gh'), 0o755);
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'P', code: 'P1AB', repo: 'x/y', dir: w.project }] }));
  const env = { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, AGENT_BOARD_SESSIONS: w.sessions };
  const run = (...args) => new Promise((resolve) => execFile('node', ['team.mjs', ...args], { cwd: dir, env, timeout: 30_000 }, (e, out, err) => resolve({ code: e?.code ?? 0, out, err })));
  return { dir, env, run };
}

test('the server and team.mjs take the report over, `check-report --in` checks it before that, and GitHub is asked nothing extra', async (t) => {
  const w = await world(t);
  const { dir, env, run } = await boardCopy(w);
  const calls = async () => (await readFile(join(dir, 'gh.log'), 'utf8').catch(() => '')).length;

  await w.session('rev', REVIEW);
  await w.put('rev', report({ part: 'Shop' }));
  const checked = await run('check-report', 'p', '5', '--in', w.folder('rev'));
  assert.equal(checked.code, 0, checked.err);
  // Checking a report in another folder keeps nothing of it on the board. The reading before it did take it over.
  await rm(w.boards, { recursive: true, force: true });
  await rm(join(w.sessions, 'local_rev.json'));
  assert.equal((await run('check-report', 'p', '5', '--in', w.folder('rev'))).code, 0);
  assert.equal(await exists(join(w.boards, 'rounds')), false);
  await w.put('rev', report({ summary: '' }));
  assert.match((await run('check-report', 'p', '5', '--in', w.folder('rev'))).err, /"summary" is missing/);

  // `team.mjs` takes it over too, and asks GitHub as often as without a reviewer.
  await w.put('rev', report());
  const without = await calls();
  await run('status', 'p');
  const plain = (await calls()) - without;
  await w.session('rev', REVIEW);
  const before = await calls();
  await run('status', 'p');
  assert.equal((await calls()) - before, plain);
  assert.deepEqual(await json(w.own()), report());

  // The server, on a port of its own, stopped by its process.
  await rm(w.boards, { recursive: true, force: true });
  const { server, port } = await startServer({ cwd: dir, env });
  t.after(() => server.kill());
  const data = await (await fetch(`http://127.0.0.1:${port}/api/projects/p`)).json();
  assert.deepEqual([data.cards[0].column, data.cards[0].reportFromReviewer], ['review', true]);
  assert.deepEqual(data.problems.filter((p) => /report/.test(p)), []);
  // Nothing of where a session works goes to the page.
  assert.doesNotMatch(JSON.stringify(data), /worktrees|turnEdgeAt/);

  // A newer report arrives while the page shows the one before: a click made on that page is refused, with why.
  await w.put('rev', report({ createdAt: '2026-06-09T10:00:00Z', summary: 'Newer.' }));
  const base = `http://127.0.0.1:${port}`;
  const click = async (action, shown) => {
    const res = await fetch(`${base}/api/projects/p/prs/5/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ headSha: HEAD, report: shown.reportSeen, securityReport: shown.securitySeen, findings: [0], note: 'x' }) });
    return { status: res.status, text: await res.text() };
  };
  for (const action of ['fix', 'merge']) {
    const stale = await click(action, data.cards[0]);
    assert.deepEqual([stale.status, /review report is not the one you were looking at/.test(stale.text)], [409, true], `${action}: ${stale.text}`);
  }
  const now = (await (await fetch(`${base}/api/projects/p`)).json()).cards[0];
  assert.equal(now.report.summary, 'Newer.');
  assert.match((await click('fix', { ...now, securitySeen: 'other' })).text, /security report is not the one/);
  assert.equal(await exists(join(dir, 'data', 'p', 'fixes', '5.json')), false);
  const board = async (query = '') => await (await fetch(`${base}/api/projects/p${query}`)).json();
  const boardsOwn = join(dir, 'data', 'p', 'reviews', '5.json');
  const refused = async (shown, why) => {
    for (const action of ['fix', 'merge']) {
      const res = await click(action, shown);
      assert.equal(res.status, 409, `${action}: ${res.text}`);
      assert.match(res.text, why, action);
    }
  };

  // The lead writes another report with the same date in the board's folder: the page's mark no longer fits.
  await rm(w.file('rev'));
  await writeFile(boardsOwn, JSON.stringify(report({ createdAt: '2026-06-09T10:00:00Z', summary: 'By hand.' })));
  await refused(now, /review report is not the one you were looking at/);

  // The reviewer corrects its report but not its date: not taken, and a click on a page without that line is refused.
  await w.put('rev', report({ createdAt: '2026-06-09T10:00:00Z', summary: 'By hand.' }));
  const seen = (await board()).cards[0];
  await w.put('rev', report({ createdAt: '2026-06-09T10:00:00Z', summary: 'Corrected.' }));
  await refused(seen, /another one was not taken: it differs from the report the board has/);
  // The same for the security report that is not there: why it was not taken is news too.
  const noSecurity = (await board()).cards[0];
  await w.session('sec', 'Security review of PR #5');
  await w.put('sec', report({ summary: '' }), { leaf: '5-security.json' });
  await refused(noSecurity, /security report is not the one you were looking at, or another one was not taken: it is not complete/);
  assert.equal(await exists(join(dir, 'data', 'p', 'fixes', '5.json')), false);

  // GitHub can't be read: what the newest commit is, is not known, so nothing is taken.
  await writeFile(join(dir, 'gh.down'), '');
  await w.put('rev', report({ createdAt: '2026-06-10T10:00:00Z', summary: 'Latest.' }));
  const down = await board('?refresh');
  assert.ok(down.problems.length);
  assert.equal((await json(boardsOwn)).summary, 'By hand.');
  await rm(join(dir, 'gh.down'));
  const up = (await board('?refresh')).cards[0];
  assert.equal(up.report.summary, 'Latest.');
  // A page that shows everything as it is now can click.
  assert.equal((await click('fix', up)).status, 200);
});

/** What the server puts on the page and what `status` tells the lead, after `spoil` put a file where the board needs a folder. */
async function noticed(t, spoil, over = {}) {
  const w = await world(t);
  const { dir, env, run } = await boardCopy(w);
  await w.session('rev', REVIEW);
  await spoil(w);
  await w.put('rev', report({ part: 'Shop', ...over }));
  const { server, port } = await startServer({ cwd: dir, env });
  t.after(() => server.kill());
  const data = await (await fetch(`http://127.0.0.1:${port}/api/projects/p`)).json();
  return { data, status: (await run('status', 'p')).out };
}

test('a report that can’t be taken over because its note can’t be saved is said on the page, once, and to the lead', async (t) => {
  // A file where the folder of the notes has to be.
  const { data, status } = await noticed(t, (w) => writeFile(join(w.boards, 'found'), ''));
  assert.deepEqual(data.notices.filter((n) => /could not take over the review report of PR #5/.test(n)).length, 1, data.notices.join('\n'));
  assert.equal(data.cards[0].column, 'prereview');
  assert.match(status, /could not take over the review report of PR #5/);
});

test('a notice the server gave itself is not on the page a second time', async (t) => {
  // No copy can be written: the server says so for the board's own report, and taking over says the same.
  const { data } = await noticed(t, async (w) => {
    await writeFile(join(w.boards, 'rounds'), '');
    await w.keep(report({ headSha: OLD }));
  });
  assert.equal(data.notices.filter((n) => /could not keep a copy of a review report/.test(n)).length, 1, data.notices.join('\n'));
});

test('each refusal says what kind it is, with the session and when the file changed', async (t) => {
  const w = await world(t);
  await w.session('r', 'Review of PR #5');
  const look = async (value, options) => {
    if (value !== undefined) await w.put('r', value, options);
    return (await w.read()).card.reviewerWork;
  };
  // Nothing written: nothing was refused, so no kind.
  assert.deepEqual(await look(), { state: 'stopped', why: null });
  const kindOf = async (value, options) => (await look(value, options)).kind;
  assert.equal(await kindOf(report({ headSha: OLD })), 'older-commit');
  assert.equal(await kindOf(report(), { age: 1000 }), 'changing');
  assert.equal(await kindOf(report(), { age: 2 * 60 * MINUTE }), 'earlier-file');
  assert.equal(await kindOf('{ half'), 'report');
  assert.equal(await kindOf(report({ verdictLine: '' })), 'report');
  assert.equal(await kindOf(report({ createdAt: '2999-01-01T00:00:00Z' })), 'report');
  const work = await look(report({ summary: '' }));
  assert.equal(work.kind, 'report');
  assert.match(work.session, /r$/);
  assert.equal(work.at, (await stat(w.file('r'))).mtimeMs);
  assert.equal(work.stoppedAt, (await w.read()).found.reviewSessions[0].lastActivityAt);
  // The board's own report that can't be read is nothing the reviewer can correct.
  await writeFile(w.own(), 'not json');
  assert.equal(await kindOf(report()), 'board');
});

test('a session that can’t give a report is that kind of refusal, once it wrote one', async (t) => {
  const w = await world(t);
  await w.session('r', 'Review of PR #5', { branch: PR.branch });
  assert.equal((await w.read()).card.reviewerWork.kind, undefined);
  await w.put('r', report());
  assert.equal((await w.read()).card.reviewerWork.kind, 'session');
  await w.put('r', report(), { age: 2 * 60 * MINUTE });
  assert.equal((await w.read()).card.reviewerWork.kind, 'earlier-file');
});

test('only the full name of another commit is silent: any other mistake in headSha is the reviewer’s to correct', async (t) => {
  const w = await world(t);
  await w.session('r', 'Review of PR #5');
  const kindOf = async (headSha) => {
    await w.put('r', report({ headSha }));
    return (await w.read()).card.reviewerWork.kind;
  };
  assert.equal(await kindOf(OLD), 'older-commit');
  assert.equal(await kindOf(OLD.toUpperCase()), 'older-commit');
  for (const wrong of [HEAD.slice(0, 7), undefined, HEAD.toUpperCase(), `${HEAD} `, 'latest', [OLD]]) assert.equal(await kindOf(wrong), 'report', String(wrong));
});

test('a part the pull request adds widens what is accepted for part, and nothing else', async (t) => {
  const w = await world(t);
  await w.session('r', 'Review of PR #5');
  // As `partsFor` answers: the part of the report is added by the pull request.
  const added = (card, got) => ['Shop', ...(got ? ['Gifts'] : [])];
  await w.put('r', report({ part: 'Gifts', summary: '', model: '' }));
  const refused = (await w.read({ partsOf: added })).card.reviewerWork;
  assert.deepEqual([refused.kind, refused.mistakes], ['report', ['"model" is missing', '"summary" is missing']]);
  await w.put('r', report({ part: 'Gifts' }));
  assert.equal((await w.read({ partsOf: added })).taken.reports[5].part, 'Gifts');
});

test('a map that can’t be read at the reviewed commit refuses the report on the board’s side, and an older report asks nothing', async (t) => {
  const w = await world(t);
  await w.session('r', 'Review of PR #5');
  const asked = [];
  const partsOf = (card, got) => {
    asked.push(got);
    if (got) throw Object.assign(new Error('"part" is not on the map of the main branch, and it could not be read: invented'), { partsUnread: true });
    return ['Shop'];
  };
  await w.put('r', report({ part: 'Gifts' }));
  const { card } = await w.read({ partsOf });
  assert.deepEqual([card.reviewerWork.kind, card.reviewerWork.why], ['board', '"part" is not on the map of the main branch, and it could not be read: invented']);
  asked.length = 0;
  await w.put('r', report({ part: 'Gifts', headSha: OLD }));
  await w.read({ partsOf });
  assert.deepEqual(asked, [undefined]);
});

test('only a stopped reviewer with a report the board does not have is worth a look at GitHub', async (t) => {
  const w = await world(t);
  process.env.AGENT_BOARD_SESSIONS = w.sessions;
  const left = async () => unheardReports({ root: w.root, id: 'p', sessions: (await readSessions(w.project)).reviewSessions });
  await w.session('r', 'Review of PR #5');
  assert.deepEqual(await left(), [], 'no file');
  await w.put('r', report());
  assert.deepEqual(await left(), [5], 'the board has none');
  await w.keep(report());
  assert.deepEqual(await left(), [], 'the board has it');
  await w.put('r', report({ summary: 'Changed.' }));
  assert.deepEqual(await left(), [5], 'another one');
  await w.put('r', 'not json');
  assert.deepEqual(await left(), [5], 'unreadable');
  await w.put('r', report(), { age: 120 * MINUTE });
  assert.deepEqual(await left(), [], 'from before the session');
  await w.put('r', report({ summary: 'Changed.' }));
  await w.session('r', 'Review of PR #5', { working: true, quiet: 1000 });
  assert.deepEqual(await left(), [], 'at work');
});


test('a report the board has is not checked once more, and one it does not take says which reason it is', async (t) => {
  const w = await world(t);
  await w.session('r', 'Review of PR #5');
  await w.put('r', report({ part: 'Gifts' }));
  await w.read({ partsOf: () => ['Shop', 'Gifts'] });
  const partsOf = (card, got) => {
    if (got) throw Object.assign(new Error('could not be read: invented'), { partsUnread: true });
    return ['Shop'];
  };
  assert.equal((await w.read({ partsOf })).card.reviewerWork, undefined);
  await w.put('r', report({ part: 'Gifts', summary: 'Changed.' }));
  const { card } = await w.read({ partsOf });
  assert.deepEqual([card.reviewerWork.why, card.reviewerWork.about], ['could not be read: invented', 'parts-unread']);
});
