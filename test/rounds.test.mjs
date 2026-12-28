// Every review round is kept: the copies of reports and requests to fix, and how often a ticket went back. All data is invented.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFixes, removeFix, writeFix } from '../src/fixes.mjs';
import { readReports } from '../src/local.mjs';
import { keepReport, keepReports, readRounds, roundsOf } from '../src/rounds.mjs';

const here = dirname(dirname(fileURLToPath(import.meta.url)));

const open = (title) => ({ title, status: 'open' });
const done = (title) => ({ title, status: 'resolved' });
const report = (headSha, ...findings) => ({ pr: 5, headSha, findings });
const fix = (headSha, more = {}) => ({ pr: 5, headSha, requestedAt: `2026-01-01T00:00:00Z ${headSha}`, status: 'new', note: '', findings: [open('X')], answers: [], ...more });
const conflictOnly = (headSha) => fix(headSha, { findings: [], conflict: { base: 'main' } });
const of = (history) => roundsOf(5, { 5: history });

async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-rounds-'));
  t.after(() => rm(root, { recursive: true, force: true }));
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

test('every request to fix gets a copy; "My review is done" and only a conflict do not replace one', async (t) => {
  const root = await folder(t);
  await writeFix(root, 'p', fix('aa1'));
  await writeFix(root, 'p', fix('bb2'));
  await writeFix(root, 'p', { kind: 'reviewed', pr: 5, headSha: 'cc3', findings: [] });
  assert.deepEqual(await names(root, 'fixes'), ['5-aa1.json', '5-bb2.json']);
  await writeFix(root, 'p', conflictOnly('bb2'));
  assert.equal((await read(root, 'fixes/rounds/5-bb2.json')).findings.length, 1);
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
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const f of ['team', 'team.mjs', 'server.mjs', 'src', 'public']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  const sha = 'a'.repeat(40);
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
  const issues = JSON.stringify({ data: { repository: { isPrivate: true, issues: page([]) } } });
  const prs = JSON.stringify({ data: { repository: { pullRequests: page([{ number: 5, title: 'A thing', url: 'https://example.test/pull/5', state: 'OPEN', isDraft: false, body: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', mergedAt: null, mergeable: 'MERGEABLE', baseRefName: 'main', headRefName: 'a-1', headRefOid: sha, mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, closingIssuesReferences: { nodes: [] }, commits: { nodes: [] } }]) } } });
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
});

test('the server makes a copy of a report it reads, and says on the page when it can’t', async (t) => {
  const { dir, env, sha, write } = await board(t);
  await write('5.json', right(sha));
  const port = 5600 + Math.floor(Math.random() * 300);
  const server = spawn(process.execPath, ['server.mjs'], { cwd: dir, env: { ...env, PORT: String(port) } });
  t.after(() => server.kill());
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', (code) => reject(new Error(`The server stopped with ${code}`)));
  });
  const page = async () => (await fetch(`http://127.0.0.1:${port}/api/projects/p`)).json();
  assert.ok(!(await page()).notices.some((n) => /keep a copy/.test(n)));
  assert.deepEqual(await names(dir, 'reviews'), [`5-${sha}.json`]);
  await rm(join(dir, 'data', 'p', 'reviews', 'rounds'), { recursive: true });
  await writeFile(join(dir, 'data', 'p', 'reviews', 'rounds'), 'a file where the folder belongs');
  assert.ok((await page()).notices.some((n) => /keep a copy/.test(n)));
});
