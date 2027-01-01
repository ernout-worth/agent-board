// Every review round is kept: the copies of reports and requests to fix, and how often a ticket went back. All data is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { verdictOf } from '../public/decision.js';
import { readFixes, removeFix, writeFix } from '../src/fixes.mjs';
import { readReports } from '../src/local.mjs';
import { writeReviewAnswer } from '../src/review-answers.mjs';
import { keepFixes, keepReport, keepReports, readRounds, roundsOf } from '../src/rounds.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

/** The invented account that reads, and opened what these answers hold. */
const WHO = { __typename: 'User', login: 'invented' };

const here = dirname(dirname(fileURLToPath(import.meta.url)));

const open = (title) => ({ title, status: 'open' });
const done = (title) => ({ title, status: 'resolved' });
const report = (headSha, ...findings) => ({ pr: 5, headSha, findings });
const fix = (headSha, more = {}) => ({ pr: 5, headSha, requestedAt: `2026-01-01T00:00:00Z ${headSha}`, status: 'new', note: '', findings: [open('X')], answers: [], ...more });
const conflictOnly = (headSha, more = {}) => fix(headSha, { findings: [], conflict: { base: 'main' }, ...more });
const of = (history) => roundsOf(5, { 5: history });

async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-rounds-'));
  t.after(() => removeTempDir(root));
  return root;
}
const names = (root, kind) => readdir(join(root, 'data', 'p', kind, 'rounds')).then((n) => n.sort(), () => []);
const read = async (root, path) => JSON.parse(await readFile(join(root, 'data', 'p', path), 'utf8'));

test('one report without a fix is no round', () => {
  assert.deepEqual(of({ reports: [report('a', open('X'))] }), { rounds: 0, atLeast: false });
  assert.deepEqual(roundsOf(5, {}), { rounds: 0, atLeast: false });
});

test('a fix and a new report is one round, not two', () => {
  assert.deepEqual(of({ reports: [report('a', open('X')), report('b', done('X'))], fixes: [fix('a')] }), { rounds: 1, atLeast: false });
});

test('three commits with fixes are three rounds, and a finding stays counted once', () => {
  const reports = [report('a', open('X')), report('b', done('X'), open('Y')), report('c', done('X'), done('Y'), open('Z')), report('d', done('X'), done('Y'), done('Z'))];
  assert.deepEqual(of({ reports, fixes: [fix('a'), fix('b'), fix('c')] }), { rounds: 3, atLeast: false });
  assert.deepEqual(of({ reports }), { rounds: 3, atLeast: false });
});

test('a finding resolved without a request on the board is one round, also under another title', () => {
  assert.deepEqual(of({ reports: [report('a', open('X')), report('b', done('X'))] }), { rounds: 1, atLeast: false });
  assert.deepEqual(of({ reports: [report('a', open('X')), report('b', done('X, said differently'))] }), { rounds: 1, atLeast: false });
  assert.deepEqual(of({ security: [report('a', open('S')), report('b', done('S'))] }), { rounds: 1, atLeast: false });
});

test('a request with only a merge conflict is no round; with a note or an answer it is', () => {
  assert.deepEqual(of({ reports: [report('a')], fixes: [conflictOnly('a')] }), { rounds: 0, atLeast: false });
  assert.deepEqual(of({ request: conflictOnly('a') }), { rounds: 0, atLeast: false });
  assert.equal(of({ fixes: [fix('a', { findings: [], note: 'Also this.', conflict: { base: 'main' } })] }).rounds, 1);
  assert.equal(of({ fixes: [fix('a', { findings: [], answers: [{ question: 'Q' }] })] }).rounds, 1);
  assert.equal(of({ fixes: [fix('a', { findings: [], securityFindings: [open('S')] })] }).rounds, 1);
});

test('from before the copies: a resolved finding or a request gives at least one round', () => {
  assert.deepEqual(of({ reports: [report('b', done('X'))] }), { rounds: 1, atLeast: true });
  assert.deepEqual(of({ request: fix('a') }), { rounds: 1, atLeast: true });
  assert.deepEqual(of({ reports: [report('a', open('X'))] }), { rounds: 0, atLeast: false });
  // The request can be about the very commit that was resolved later: it is one round then, not two.
  assert.deepEqual(of({ reports: [report('b', done('X'))], request: fix('a') }), { rounds: 1, atLeast: true });
  // A later report repeats what was resolved: that is the same round still.
  assert.deepEqual(of({ reports: [report('b', done('W')), report('c', done('W'))] }), { rounds: 1, atLeast: true });
  // A round from before the copies comes on top of the ones that were kept.
  assert.deepEqual(of({ reports: [report('b', done('W'), open('X')), report('c', done('W'), done('X'))] }), { rounds: 2, atLeast: true });
});

const question = (title, status = 'open') => ({ title, status, severity: 'question' });
const answered = (title, asks, more = {}) => ({ question: title, headSha: 'a', asks, own: '', ...more });
const asked = (status) => [report('a', question('Q')), report('b', question('Q', status))];

test('a solved finding that is said in other words later is no extra round', () => {
  const reports = [report('a', open('X')), report('b', done('X')), report('c', done('X, said otherwise'))];
  assert.deepEqual(of({ reports, fixes: [fix('a')] }), { rounds: 1, atLeast: false });
  assert.deepEqual(of({ reports }), { rounds: 1, atLeast: false });
  assert.deepEqual(of({ security: reports }), { rounds: 1, atLeast: false });
});

test('a question that is closed because its answer asks nothing is no round', () => {
  const reports = asked('resolved');
  for (const asks of ['nothing', 'later']) assert.deepEqual(of({ reports, answers: [answered('Q', asks)] }), { rounds: 0, atLeast: false });
  // The answer asks a change and the question is closed: the coder made it.
  assert.deepEqual(of({ reports, answers: [answered('Q', 'fix')] }), { rounds: 1, atLeast: false });
  // The newest answer about this commit counts.
  assert.deepEqual(of({ reports, answers: [answered('Q', 'nothing'), answered('Q', 'fix', { headSha: 'z' })] }), { rounds: 0, atLeast: false });
  // Also under another title.
  assert.deepEqual(of({ reports: [report('a', question('Q')), report('b', done('Q, said otherwise'))], answers: [answered('Q', 'nothing')] }), { rounds: 0, atLeast: false });
});

test('a finding that comes back after it was solved, and is solved again, is a second round', () => {
  const reports = [report('a', open('X')), report('b', done('X')), report('c', open('X')), report('d', done('X'))];
  assert.deepEqual(of({ reports }), { rounds: 2, atLeast: false });
  assert.deepEqual(of({ security: reports }), { rounds: 2, atLeast: false });
});

test('where the reports can’t tell, the count says “at least”', () => {
  // A closed question with no answer on the board, or an answer in the user’s own words: that can ask anything.
  assert.deepEqual(of({ reports: asked('resolved') }), { rounds: 0, atLeast: true });
  assert.deepEqual(of({ reports: asked('resolved'), answers: [answered('Q', 'fix', { own: 'Leave it as it is.' })] }), { rounds: 0, atLeast: true });
  assert.deepEqual(of({ reports: [report('b', question('Q', 'resolved'))] }), { rounds: 0, atLeast: true });
  // With a request about that commit, the round is known.
  assert.deepEqual(of({ reports: asked('resolved'), fixes: [fix('a')] }), { rounds: 1, atLeast: false });
  // One finding is gone, one is solved and one is open, each under a title of its own.
  assert.deepEqual(of({ reports: [report('a', open('X')), report('b', done('Other'), open('New'))] }), { rounds: 0, atLeast: true });
  // Solved without ever being open in a report.
  assert.deepEqual(of({ reports: [report('a'), report('b', done('W'))] }), { rounds: 0, atLeast: true });
});

test('readRounds opens only the copies of the pull requests asked for', async (t) => {
  const root = await folder(t);
  const dir = join(root, 'data', 'p', 'reviews', 'rounds');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, '5-aaa.json'), '{"headSha":"aaa","findings":[]}');
  // Broken, so opening it would give a line.
  await writeFile(join(dir, '6-bbb.json'), 'not json');
  const { byPr, notices } = await readRounds(root, 'p', {}, new Set([5]));
  assert.deepEqual([Object.keys(byPr), byPr[5].reports.length, notices], [['5'], 1, []]);
});

test('readRounds hands the answers to the questions to the count', async (t) => {
  const root = await folder(t);
  await keepReport(root, 'p', 5, report('a', question('Q')));
  await keepReport(root, 'p', 5, report('b', question('Q', 'resolved')));
  await utimes(join(root, 'data', 'p', 'reviews', 'rounds', '5-a.json'), new Date(1000), new Date(1000));
  await writeReviewAnswer(root, 'p', { n: 1, pr: 5, ...answered('Q', 'nothing') });
  assert.deepEqual(roundsOf(5, (await readRounds(root, 'p')).byPr), { rounds: 0, atLeast: false });
});

test('a new version about the same commit replaces its copy; one about a new commit stands next to it', async (t) => {
  const root = await folder(t);
  await keepReport(root, 'p', 5, report('aa1', open('X')));
  await keepReport(root, 'p', 5, report('aa1', open('Y')));
  await keepReport(root, 'p', 5, report('bb2', done('Y')));
  await keepReport(root, 'p', 5, report('aa1', open('S')), true);
  await keepReport(root, 'p', 5, report('../../evil'));
  assert.deepEqual(await names(root, 'reviews'), ['5-aa1-security.json', '5-aa1.json', '5-bb2.json']);
  assert.equal((await read(root, 'reviews/rounds/5-aa1.json')).findings[0].title, 'Y');
});

test('the server copies a report that has no copy yet, and leaves an existing copy', async (t) => {
  const root = await folder(t);
  await keepReport(root, 'p', 5, report('aa1', open('checked')));
  assert.deepEqual(await keepReports(root, 'p', { reports: { 5: report('aa1', open('other')), 6: report('cc3') }, security: { 5: report('aa1'), 7: null } }), []);
  assert.deepEqual(await names(root, 'reviews'), ['5-aa1-security.json', '5-aa1.json', '6-cc3.json']);
  assert.equal((await read(root, 'reviews/rounds/5-aa1.json')).findings[0].title, 'checked');
});

test('a copy that can’t be made gives a notice', async (t) => {
  const root = await folder(t);
  await mkdir(join(root, 'data', 'p', 'reviews'), { recursive: true });
  await writeFile(join(root, 'data', 'p', 'reviews', 'rounds'), 'a file where the folder belongs');
  const [notice] = await keepReports(root, 'p', { reports: { 5: report('aa1') } });
  assert.match(notice, /could not keep a copy of a review report/);
});

test('every request to fix gets a copy; "My review is done" and only a conflict do not replace a sent one', async (t) => {
  const root = await folder(t);
  await writeFix(root, 'p', fix('aa1'));
  await writeFix(root, 'p', fix('aa1', { status: 'sent' }));
  await writeFix(root, 'p', fix('bb2'));
  await writeFix(root, 'p', fix('bb2', { status: 'sent' }));
  await writeFix(root, 'p', { kind: 'reviewed', pr: 5, headSha: 'cc3', requestedAt: 'later', findings: [] });
  assert.deepEqual(await names(root, 'fixes'), ['5-aa1.json', '5-bb2.json']);
  await writeFix(root, 'p', conflictOnly('bb2'));
  assert.equal((await read(root, 'fixes/rounds/5-bb2.json')).findings.length, 1);
  // A new request about the same commit that is not sent yet leaves the sent one too.
  await writeFix(root, 'p', fix('bb2', { requestedAt: 'again' }));
  assert.equal((await read(root, 'fixes/rounds/5-bb2.json')).status, 'sent');
});

test('an unsent request that is replaced leaves no copy, and so is no round; a sent one keeps its copy', async (t) => {
  const root = await folder(t);
  const rounds = async () => roundsOf(5, (await readRounds(root, 'p', { fixes: await readFixes(root, 'p') })).byPr);
  await writeFix(root, 'p', fix('aa1', { status: 'sent' }));
  await writeFix(root, 'p', fix('bb2'));
  await writeFix(root, 'p', fix('cc3'));
  assert.deepEqual(await names(root, 'fixes'), ['5-aa1.json', '5-cc3.json']);
  assert.deepEqual(await rounds(), { rounds: 2, atLeast: false });
  await writeFix(root, 'p', { kind: 'reviewed', pr: 5, headSha: 'dd4', requestedAt: 'later', findings: [] });
  assert.deepEqual(await names(root, 'fixes'), ['5-aa1.json']);
  // About the same commit, by a request with only a conflict: the findings never reach the coder.
  await writeFix(root, 'p', fix('ee5'));
  await writeFix(root, 'p', conflictOnly('ee5', { requestedAt: 'after' }));
  assert.deepEqual(await rounds(), { rounds: 1, atLeast: false });
});

test('a request that went out of date before it was sent gives no round', async (t) => {
  const root = await folder(t);
  await writeFix(root, 'p', fix('aa1'));
  await writeFix(root, 'p', fix('aa1', { status: 'outdated' }));
  assert.deepEqual(await names(root, 'fixes'), []);
  const { byPr } = await readRounds(root, 'p', { fixes: await readFixes(root, 'p') });
  assert.deepEqual(roundsOf(5, byPr), { rounds: 0, atLeast: false });
  // Also when a copy of it is still there from before.
  assert.deepEqual(of({ fixes: [fix('aa1', { status: 'outdated' })], request: fix('bb2', { status: 'outdated' }) }), { rounds: 0, atLeast: false });
  // A sent one about the same commit stays.
  await writeFix(root, 'p', fix('bb2', { status: 'sent' }));
  await writeFix(root, 'p', fix('bb2', { requestedAt: 'again' }));
  await writeFix(root, 'p', fix('bb2', { requestedAt: 'again', status: 'outdated' }));
  assert.equal((await read(root, 'fixes/rounds/5-bb2.json')).status, 'sent');
});

test('a missing copy of a request is made again, and one that is behind is brought up to date', async (t) => {
  const root = await folder(t);
  const made = () => read(root, 'fixes/rounds/5-aa1.json');
  await mkdir(join(root, 'data', 'p', 'fixes'), { recursive: true });
  const keep = async () => keepFixes(root, 'p', await readFixes(root, 'p'));
  const save = (value) => writeFile(join(root, 'data', 'p', 'fixes', '5.json'), JSON.stringify(value));
  await save(fix('aa1'));
  assert.deepEqual(await keep(), []);
  // Made later than the request, so earlier requests of this pull request may be lost.
  assert.deepEqual(await made(), { ...fix('aa1'), late: true });
  assert.deepEqual(roundsOf(5, (await readRounds(root, 'p')).byPr), { rounds: 1, atLeast: true });
  await save(fix('aa1', { status: 'sent' }));
  assert.deepEqual(await keep(), []);
  assert.deepEqual(await made(), { ...fix('aa1', { status: 'sent' }), late: true });
  await writeFix(root, 'p', { kind: 'reviewed', pr: 5, headSha: 'cc3', requestedAt: 'later', findings: [] });
  await keep();
  assert.deepEqual(await names(root, 'fixes'), ['5-aa1.json']);
});

test('a copy of a request that can’t be made gives a notice, and the request stays as it was', async (t) => {
  const root = await folder(t);
  t.mock.method(console, 'error', () => {});
  await mkdir(join(root, 'data', 'p', 'fixes'), { recursive: true });
  await writeFile(join(root, 'data', 'p', 'fixes', 'rounds'), 'a file where the folder belongs');
  await writeFix(root, 'p', fix('aa1'));
  const before = await readFile(join(root, 'data', 'p', 'fixes', '5.json'), 'utf8');
  const [notice] = await keepFixes(root, 'p', await readFixes(root, 'p'));
  assert.match(notice, /could not keep a copy of the request to fix PR #5/);
  assert.equal(await readFile(join(root, 'data', 'p', 'fixes', '5.json'), 'utf8'), before);
});

test('withdrawing a request that was not sent removes its copy, and one that was sent keeps it', async (t) => {
  const root = await folder(t);
  await writeFix(root, 'p', fix('aa1'));
  await removeFix(root, 'p', 5);
  assert.deepEqual(await names(root, 'fixes'), []);

  await writeFix(root, 'p', fix('bb2'));
  await writeFix(root, 'p', fix('bb2', { status: 'sent' }));
  await removeFix(root, 'p', 5);
  assert.deepEqual(await names(root, 'fixes'), ['5-bb2.json']);

  // Asked again about the same commit and withdrawn before it was sent: the sent one stays.
  await writeFix(root, 'p', fix('bb2', { requestedAt: 'later' }));
  await removeFix(root, 'p', 5);
  assert.equal((await read(root, 'fixes/rounds/5-bb2.json')).status, 'sent');

  // Sent, but the copy could not be brought up to date: it stays all the same.
  await writeFix(root, 'p', fix('cc3'));
  await writeFile(join(root, 'data', 'p', 'fixes', '5.json'), JSON.stringify(fix('cc3', { status: 'sent' })));
  await removeFix(root, 'p', 5);
  assert.deepEqual(await names(root, 'fixes'), ['5-bb2.json', '5-cc3.json']);
});

test('readReports and readFixes give the same with and without the folders', async (t) => {
  const root = await folder(t);
  const reviews = join(root, 'data', 'p', 'reviews');
  await mkdir(reviews, { recursive: true });
  await writeFile(join(reviews, '5.json'), JSON.stringify(report('bb2')));
  await writeFix(root, 'p', fix('bb2'));
  await rm(join(root, 'data', 'p', 'fixes', 'rounds'), { recursive: true });
  const before = [await readReports(reviews), await readFixes(root, 'p')];
  await keepReport(root, 'p', 5, report('aa1'));
  await keepReport(root, 'p', 9, report('aa1'), true);
  await writeFix(root, 'p', fix('bb2'));
  assert.deepEqual([await readReports(reviews), await readFixes(root, 'p')], before);
});

test('readRounds puts the copies in the order they were written and adds what is on disk without one', async (t) => {
  const root = await folder(t);
  // Named so that the order of the names is not the order of the rounds.
  await keepReport(root, 'p', 5, report('ff', open('X')));
  await keepReport(root, 'p', 5, report('aa', done('X'), open('Y')));
  await utimes(join(root, 'data', 'p', 'reviews', 'rounds', '5-ff.json'), new Date(1000), new Date(1000));
  // The last report was changed after its copy was made: it is the newest word about that commit.
  const { byPr: rounds, notices } = await readRounds(root, 'p', { reports: { 5: report('aa', done('X'), done('Y')) }, security: { 5: report('aa') }, fixes: { 5: fix('ff'), 6: fix('aa', { pr: 6 }) } });
  assert.deepEqual(rounds[5].reports.map((r) => r.headSha), ['ff', 'aa']);
  assert.equal(rounds[5].reports[1].findings[1].status, 'resolved');
  assert.equal(rounds[5].security.length, 1);
  assert.deepEqual(roundsOf(6, rounds), { rounds: 1, atLeast: true });
  assert.deepEqual(notices, []);
});

test('a copy that can’t be read is named, and its count says “at least”', async (t) => {
  const root = await folder(t);
  await keepReport(root, 'p', 5, report('aa1'));
  await writeFile(join(root, 'data', 'p', 'reviews', 'rounds', '5-bb2.json'), '{nope');
  const { byPr, notices } = await readRounds(root, 'p');
  assert.equal(notices.length, 1);
  assert.match(notices[0], /5-bb2\.json is not valid JSON/);
  assert.deepEqual(roundsOf(5, byPr), { rounds: 0, atLeast: true });
});

test('a broken copy of a request is left as it is and said; the request and the withdrawal go on', async (t) => {
  const root = await folder(t);
  const said = t.mock.method(console, 'error', () => {});
  await writeFix(root, 'p', fix('aa1'));
  const copy = join(root, 'data', 'p', 'fixes', 'rounds', '5-aa1.json');
  await writeFile(copy, '{nope');
  await writeFix(root, 'p', fix('aa1', { status: 'sent' }));
  assert.equal((await readFixes(root, 'p'))[5].status, 'sent');
  await writeFix(root, 'p', fix('aa1'));
  await removeFix(root, 'p', 5);
  assert.deepEqual(await readFixes(root, 'p'), {});
  assert.equal(await readFile(copy, 'utf8'), '{nope');
  assert.equal(said.mock.callCount(), 3);
  assert.match(said.mock.calls[0].arguments[0], /5-aa1\.json is not valid JSON/);
});

/** A copy of the board with one pull request, a `gh` of its own and a data folder of its own. */
async function board(t) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-rounds-'));
  t.after(() => removeTempDir(dir));
  for (const f of ['team', 'team.mjs', 'server.mjs', 'src', 'public']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  const sha = 'a'.repeat(40);
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
  const issues = JSON.stringify({ data: { viewer: WHO, repository: { isPrivate: true, issues: page([]) } } });
  const prs = JSON.stringify({ data: { repository: { pullRequests: page([{ number: 5, title: 'A thing', url: 'https://example.test/pull/5', state: 'OPEN', isDraft: false, body: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', mergedAt: null, mergeable: 'MERGEABLE', baseRefName: 'main', headRefName: 'a-1', headRefOid: sha, mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, closingIssuesReferences: { nodes: [] }, commits: { nodes: [] }, author: WHO, isCrossRepository: false, headRepositoryOwner: WHO }]) } } });
  await mkdir(join(dir, 'bin'));
  await mkdir(join(dir, 'sessions'));
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await writeFile(join(dir, 'bin', 'gh'), `#!${process.execPath}\nconst q = process.argv.find((x) => x.startsWith('query=')) ?? '';\nif (q.includes('issues(first')) console.log(${JSON.stringify(issues)});\nelse if (q.includes('pullRequests(first')) console.log(${JSON.stringify(prs)});\nelse { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }\n`);
  await chmod(join(dir, 'bin', 'gh'), 0o755);
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'P', code: 'P1AB', repo: 'x/y', dir: `${dir}/code` }] }));
  await mkdir(join(dir, 'data', 'p', 'reviews'), { recursive: true });
  const env = { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, AGENT_BOARD_SESSIONS: join(dir, 'sessions') };
  const write = (name, value) => writeFile(join(dir, 'data', 'p', 'reviews', name), JSON.stringify(value));
  return { dir, env, sha, write };
}

const right = (headSha) => ({ pr: 5, headSha, model: 'm', createdAt: '2026-01-02T00:00:00Z', summary: 'Fine.', conventions: 'The project has no such file.', part: 'A thing', about: ['A thing changes for everyone.', 'It belongs to the thing, which does something.'], verdictLine: 'Nothing found.', wouldMerge: true, checked: ['x'], findings: [] });

/** Starts the server of that copy, and gives what reads the project from it. Only this server is stopped, before the folder goes. */
async function serve(t, dir, env) {
  const { server, port } = await startServer({ cwd: dir, env });
  const gone = new Promise((resolve) => server.once('exit', resolve));
  t.after(() => (server.kill(), gone));
  return async () => (await fetch(`http://127.0.0.1:${port}/api/projects/p`)).json();
}

test('`check-report` keeps a copy of a right report and none of a wrong one', async (t) => {
  const { dir, env, sha, write } = await board(t);
  const check = (...args) => new Promise((resolve) => execFile(process.execPath, ['team.mjs', 'check-report', 'p', '5', ...args], { cwd: dir, env }, (e, out, err) => resolve({ code: e?.code ?? 0, out, err })));
  await write('5.json', { ...right(sha), summary: '' });
  assert.notEqual((await check()).code, 0);
  assert.deepEqual(await names(dir, 'reviews'), []);
  await write('5.json', right(sha));
  const made = await check();
  assert.equal(made.code, 0, made.err);
  assert.deepEqual(await names(dir, 'reviews'), [`5-${sha}.json`]);
  await write('5-security.json', right(sha));
  const security = await check('security');
  assert.equal(security.code, 0, security.err);
  assert.deepEqual(await names(dir, 'reviews'), [`5-${sha}-security.json`, `5-${sha}.json`]);
  await rm(join(dir, 'data', 'p', 'reviews', 'rounds'), { recursive: true });
  await writeFile(join(dir, 'data', 'p', 'reviews', 'rounds'), 'a file where the folder belongs');
  const unkept = await check();
  assert.equal(unkept.code, 0, unkept.err);
  assert.match(unkept.out, /The report is complete[\s\S]*But the board could not keep a copy of it: /);
});

test('the server makes the copy of a request that is missing, and says on the page when it can’t', async (t) => {
  const { dir, env, sha } = await board(t);
  const fixes = join(dir, 'data', 'p', 'fixes');
  await mkdir(fixes, { recursive: true });
  const asked = JSON.stringify(fix(sha));
  await writeFile(join(fixes, '5.json'), asked);
  const page = await serve(t, dir, env);
  assert.ok(!(await page()).notices.some((n) => /keep a copy/.test(n)));
  assert.deepEqual(await names(dir, 'fixes'), [`5-${sha}.json`]);
  await rm(join(fixes, 'rounds'), { recursive: true });
  await writeFile(join(fixes, 'rounds'), 'a file where the folder belongs');
  assert.ok((await page()).notices.some((n) => /keep a copy of the request to fix PR #5/.test(n)));
  assert.equal(await readFile(join(fixes, '5.json'), 'utf8'), asked);
});

test('the server makes a copy of a report it reads, and says on the page when it can’t', async (t) => {
  const { dir, env, sha, write } = await board(t);
  await write('5.json', right(sha));
  const page = await serve(t, dir, env);
  assert.ok(!(await page()).notices.some((n) => /keep a copy/.test(n)));
  assert.deepEqual(await names(dir, 'reviews'), [`5-${sha}.json`]);
  await rm(join(dir, 'data', 'p', 'reviews', 'rounds'), { recursive: true });
  await writeFile(join(dir, 'data', 'p', 'reviews', 'rounds'), 'a file where the folder belongs');
  assert.ok((await page()).notices.some((n) => /keep a copy/.test(n)));
});

test('the server and `status` turn the verdict red for a security report on disk, also one that can’t be read', async (t) => {
  const { dir, env, sha, write } = await board(t);
  await write('5.json', right(sha));
  await writeFile(join(dir, 'data', 'p', 'reviews', '5-security.json'), '{nope');
  const read = await serve(t, dir, env);
  assert.equal(verdictOf((await read()).cards[0]).merge, false);
  const status = () => new Promise((resolve, reject) => execFile(process.execPath, ['team.mjs', 'status', 'p'], { cwd: dir, env }, (e, out) => (e ? reject(e) : resolve(out))));
  assert.match(await status(), /Would not merge yet\. The security report can’t be read/);
});

test('a finding that a later report no longer names makes the count “at least”, unless the board says what happened', () => {
  const reports = [report('a', open('X')), report('b')];
  assert.deepEqual(of({ reports }), { rounds: 0, atLeast: true });
  assert.deepEqual(of({ security: reports }), { rounds: 0, atLeast: true });
  assert.deepEqual(of({ reports: [...reports, report('c')] }), { rounds: 0, atLeast: true });
  // A request on the board about that commit is counted, so nothing is in doubt.
  assert.deepEqual(of({ reports, fixes: [fix('a')] }), { rounds: 1, atLeast: false });
  // A question whose answer asks nothing of the pull request.
  const asks = [report('a', question('Q')), report('b')];
  for (const nothing of ['nothing', 'later']) assert.deepEqual(of({ reports: asks, answers: [answered('Q', nothing)] }), { rounds: 0, atLeast: false });
  assert.deepEqual(of({ reports: asks }), { rounds: 0, atLeast: true });
  // A resolved one that is left out later was counted when it was solved.
  assert.deepEqual(of({ reports: [report('a', open('X')), report('b', done('X')), report('c')] }), { rounds: 1, atLeast: false });
});

test('a `late` copy that was never sent passes `late` on to the request that replaces it', async (t) => {
  const root = await folder(t);
  const count = async () => roundsOf(5, (await readRounds(root, 'p')).byPr);
  const made = (commit) => read(root, `fixes/rounds/5-${commit}.json`);
  const lost = async (commit) => {
    await mkdir(join(root, 'data', 'p', 'fixes'), { recursive: true });
    await writeFile(join(root, 'data', 'p', 'fixes', '5.json'), JSON.stringify(fix(commit)));
    await keepFixes(root, 'p', await readFixes(root, 'p'));
  };
  await lost('aa1');
  await writeFix(root, 'p', fix('aa1', { requestedAt: 'second' }));
  assert.equal((await made('aa1')).late, true);
  await writeFix(root, 'p', fix('bb2', { requestedAt: 'third' }));
  assert.deepEqual(await names(root, 'fixes'), ['5-bb2.json']);
  assert.equal((await made('bb2')).late, true);
  // Also when the new request sends nothing back: what may be lost stays lost.
  await writeFix(root, 'p', conflictOnly('cc3', { requestedAt: 'fourth' }));
  assert.equal((await made('cc3')).late, true);
  assert.deepEqual(await count(), { rounds: 0, atLeast: true });
});

test('a `late` mark goes to the sent copy that stays in place of the new one, and a copy that was never `late` passes nothing on', async (t) => {
  const root = await folder(t);
  await writeFix(root, 'p', fix('aa1', { status: 'sent' }));
  await writeFix(root, 'p', fix('bb2', { requestedAt: 'second' }));
  await writeFix(root, 'p', fix('cc3', { requestedAt: 'third' }));
  assert.equal((await read(root, 'fixes/rounds/5-cc3.json')).late, undefined);
  await writeFile(join(root, 'data', 'p', 'fixes', 'rounds', '5-cc3.json'), JSON.stringify({ ...fix('cc3', { requestedAt: 'third' }), late: true }));
  await writeFix(root, 'p', fix('aa1', { requestedAt: 'fourth' }));
  assert.deepEqual(await read(root, 'fixes/rounds/5-aa1.json'), { ...fix('aa1', { status: 'sent' }), late: true });
  // The fourth request is sent and takes that copy's place: the mark stays.
  const fourth = fix('aa1', { requestedAt: 'fourth', status: 'sent' });
  await writeFix(root, 'p', fourth);
  assert.deepEqual(await read(root, 'fixes/rounds/5-aa1.json'), { ...fourth, late: true });
});

test('a finding that one report forgets and a later one calls solved makes the count “at least”', () => {
  const reports = [report('a', open('X'), open('Y')), report('b', done('Y')), report('c', done('Y'), done('X'))];
  assert.deepEqual(of({ reports }), { rounds: 1, atLeast: true });
  assert.deepEqual(of({ security: reports }), { rounds: 1, atLeast: true });
  // A request on the board for the report in between is counted, so nothing is in doubt.
  assert.deepEqual(of({ reports, fixes: [fix('b')] }), { rounds: 2, atLeast: false });
});
