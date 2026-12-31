// From a point of a test to a ticket (AB-72). Every project, ticket and report here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { flowHtml } from '../public/flow.js';
import { inputHtml } from '../public/input.js';
import { screenHeadHtml } from '../public/screen-head.js';
import { testTicketArgs } from '../src/github.mjs';
import { statusText } from '../src/team.mjs';
import { joinTested } from '../src/tested.mjs';
import { testsOfPage } from '../src/test-reports.mjs';
import { askRecord, dropRecord, markPoints, testPoints, ticketsOfPoints, withPoints } from '../src/test-points.mjs';
import { KEYS_UNKNOWN, postTestTicket, testTicketInstructions, testTicketRequests, testTicketRows, waitingTestTickets, withKeys } from '../src/test-ticket.mjs';
import { board, sleep } from './board-on-fake.mjs';
import { issue as fakeIssue, pull } from './fake-gh.mjs';
import { runWatch } from './ports.mjs';
import { removeTempDir } from './temp-dir.mjs';

const run = promisify(execFile);
const finding = (title, more = {}) => ({
  kind: 'bug', sure: true, status: 'open', title, plain: `${title}.`, why: 'Invented.', source: 'The brief.', steps: ['Open the shop', 'Open the cart'],
  expected: 'It works.', seen: 'It does not.', width: 390, ...more,
});
const reports = () => testsOfPage({ project: { id: 'shop' }, tests: { problems: [], reports: [{ n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('The cart forgets'), finding('The total jumps')] }] } }).reports;
const asked = (more) => ({ report: 1, title: 'The cart forgets', kind: 'bug', status: 'asked', at: '2026-05-05T12:00:00.000Z', ...more });
const posted = (more) => asked({ status: 'posted', issue: 7, url: 'https://github.com/o/r/issues/7', ...more });
const ask = (more) => askRecord({ reports: reports(), saved: [], report: 1, title: ' The cart forgets ', now: new Date('2026-05-05T12:00:00Z'), ...more });

test('a good click on "Make ticket" saves the point as asked; one not on Input, asked, posted or dropped is refused', () => {
  assert.deepEqual(ask(), asked());
  assert.throws(() => ask({ title: 'No such point' }), /This point is not on Input\./);
  assert.throws(() => ask({ saved: [asked()] }), /The lead is writing the ticket of this point\./);
  assert.throws(() => ask({ saved: [posted()] }), /This point has a ticket already\./);
  assert.throws(() => ask({ saved: [asked({ status: 'dropped' })] }), /This point was dropped already\./);
  assert.throws(() => dropRecord({ reports: reports(), saved: [asked()], report: 1, title: 'The cart forgets' }), /The lead is writing/);
});

test('an asked point stays on Input without buttons; a posted one leaves it and Tests has its ticket', () => {
  const waiting = testPoints({ reports: reports(), saved: [asked()] });
  assert.deepEqual(waiting.points.map((p) => [p.title, p.asked]), [['The cart forgets', true], ['The total jumps', false]]);
  const input = withPoints(null, waiting.points, true);
  const html = inputHtml({ name: 'Shop', repo: 'o/r' }, { project: 'shop', view: 'feedback' }, input, null, {}, { href: () => '#', ic: () => '', ago: () => 'then', fb: {} });
  const rowOf = (name) => html.split('<li class="in-row').find((s) => s.includes(name)).split('</li>')[0];
  assert.match(rowOf('The cart forgets'), /The lead is writing the ticket/);
  assert.doesNotMatch(rowOf('The cart forgets'), /data-fb=/);
  assert.match(rowOf('The total jumps'), /data-fb="point-ticket" data-n="test-1-[0-9a-f]{10}">Make ticket<span class="visually-hidden"> of The total jumps<\/span>/);
  const noRepo = inputHtml({ name: 'Shop', repo: null }, { project: 'shop', view: 'feedback' }, input, null, {}, { href: () => '#', ic: () => '', ago: () => 'then', fb: {} });
  assert.doesNotMatch(noRepo, /Make ticket<span|click “Make ticket”/);

  const done = testPoints({ reports: reports(), saved: [posted()] });
  assert.deepEqual(done.points.map((p) => p.title), ['The total jumps']);
  const marked = markPoints({ reports: reports() }, done).reports[0].findings;
  assert.deepEqual([marked[0].ticket, marked[0].input], [{ number: 7, url: 'https://github.com/o/r/issues/7' }, undefined]);
  assert.equal(markPoints({ reports: reports() }, testPoints({ reports: reports(), saved: [posted({ url: 'javascript:alert(1)' })] })).reports[0].findings[0].ticket.url, null);
  assert.deepEqual(ticketsOfPoints([asked(), posted(), posted({ issue: null })]), [{ report: 1, title: 'The cart forgets', issue: 7 }]);
});

test('Tests shows "Ticket #7" with its link, and Home says how a bug gets to Board', async () => {
  globalThis.document = { getElementById: () => ({ addEventListener() {}, classList: { toggle() {} }, querySelector: () => null, querySelectorAll: () => [] }) };
  globalThis.addEventListener ??= () => {};
  globalThis.location ??= { hash: '' };
  const { testsHtml } = await import('../public/tests.js');
  const tests = { reports: reports() };
  const html = testsHtml({ id: 'shop', name: 'Shop', tests: markPoints(tests, testPoints({ reports: tests.reports, saved: [posted()] })) }, { ago: () => 'then', folds: {} });
  const one = html.split('<li><details class="finding"').find((s) => s.includes('<span>The cart forgets</span>')).split('</details>')[0];
  assert.match(one, /<span class="tag">Ticket #7<\/span>[\s\S]*<a href="https:\/\/github\.com\/o\/r\/issues\/7" target="_blank" rel="noopener noreferrer">Open ticket #7 on GitHub<\/a>/);
  assert.doesNotMatch(one, /On Input/);
  const home = (repo) => flowHtml({ id: 'shop', repo, feedback: { items: [], local: true } });
  assert.match(home('o/r'), /You make a ticket of one, or drop it\.[\s\S]*a ticket of a point[\s\S]*You click “Make ticket”/);
  assert.doesNotMatch(home(null), /Make ticket/);
  assert.match(screenHeadHtml('feedbackLocal', { name: 'Shop', repo: 'o/r' }), /nothing goes there until you click “Make ticket”\./);
  assert.doesNotMatch(screenHeadHtml('feedbackLocal', { name: 'Shop', repo: null }), /Make ticket/);
});

test('a title with a space around it still finds its ticket', () => {
  const rel = { environments: [{ name: 'sandbox', path: 'deploy/x', rows: [{ kind: 'build', built: 'b' }] }] };
  const tests = { reports: [{ n: 1, commit: 'b', findings: [{ kind: 'bug', sure: true, title: 'Spaced ' }] }] };
  const compare = () => ({ status: 'identical', shas: [], total: 0 });
  const card = { number: 7, id: '7', key: 'LS-7', name: 'Invented' };
  const joined = joinTested({ releases: rel, tests, compare, cards: [card], prs: [], issues: [{ number: 7, state: 'OPEN' }], links: [{ report: 1, title: 'Spaced', issue: 7 }] });
  assert.deepEqual(joined.releases.environments[0].rows[0].tested.bugs.map((b) => b.key), ['LS-7']);
});

test('a dropped or solved sure bug counts for no build', () => {
  const rel = { environments: [{ name: 'sandbox', path: 'deploy/x', rows: [{ kind: 'build', built: 'b' }] }] };
  const findings = [{ kind: 'bug', sure: true, title: 'Open ' }, { kind: 'bug', sure: true, title: 'Gone ' }, { kind: 'bug', sure: true, title: 'Solved', resolved: true }];
  const compare = () => ({ status: 'identical', shas: [], total: 0 });
  const joined = joinTested({ releases: rel, tests: { reports: [{ n: 1, commit: 'b', findings }] }, compare, cards: [], prs: [], issues: [], dropped: [{ report: 1, title: 'Gone' }, { report: 2, title: 'Open' }] });
  assert.equal(joined.releases.environments[0].rows[0].tested.found, 1);
});

const SHOP = { id: 'shop', name: 'Lemon Shop', code: 'L2MN', repo: 'acme-co/lemon-shop' };
const OTHER = { id: 'harbour-desk', name: 'Harbour Desk', code: 'H7QP', repo: 'blue-owl/quay-app', account: 'blue-owl' };
const good = '# LS-4 · The cart keeps its things\n\nThe cart is empty after a reload.\n\n## Click through\n- Open the cart.\n';

test('the arguments for GitHub name only the project’s own repository, with the label bug for a bug', () => {
  const args = testTicketArgs({ project: SHOP, projects: [SHOP, OTHER], text: good, kind: 'bug' });
  assert.deepEqual(args, {
    label: ['label', 'create', 'bug', '--repo', 'acme-co/lemon-shop', '--description', 'A bug found by the tester'],
    issue: ['issue', 'create', '--repo', 'acme-co/lemon-shop', '--title', 'LS-4 · The cart keeps its things', '--body', args.issue[7], '--label', 'bug'],
  });
  assert.match(args.issue[7], /^The cart is empty/);
  assert.equal(testTicketArgs({ project: SHOP, projects: [SHOP], text: good, kind: 'question' }).label, undefined);
  assert.throws(() => testTicketArgs({ project: SHOP, projects: [SHOP, OTHER], text: good.replace('reload', 'visit of Harbour Desk'), kind: 'bug' }), /another project/);
  assert.throws(() => testTicketArgs({ project: { ...SHOP, repo: null }, projects: [{ ...SHOP, repo: null }], text: good }), /no repository/);
});

/** A temporary board folder with point 1 as `record`, and a ticket file. */
async function setup(t, record = asked(), text = good) {
  const root = await mkdtemp(join(tmpdir(), 'post-ticket-'));
  t.after(() => removeTempDir(root));
  const dir = join(root, 'data', 'shop', 'test-points');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, '1.json'), JSON.stringify(record));
  const file = join(root, 'ticket.md');
  await writeFile(file, text);
  const sent = [];
  const call = (more) => postTestTicket({
    root, project: SHOP, projects: [SHOP, OTHER], n: '1', file,
    last: async () => ({ data: { issues: [] } }), read: async () => assert.fail('GitHub is not asked'),
    post: async (project, added) => (sent.push(testTicketArgs({ project, ...added })), { number: 7, title: 'LS-4', url: 'https://github.com/o/r/issues/7' }),
    ...more,
  });
  return { root, dir, file, sent, call, saved: async () => JSON.parse(await readFile(join(dir, '1.json'), 'utf8')) };
}

test('a good file is posted once, and the point gets the number of the issue', async (t) => {
  const s = await setup(t);
  assert.equal((await s.call()).number, 7);
  assert.equal(s.sent[0].issue[3], 'acme-co/lemon-shop');
  const { postedAt, ...saved } = await s.saved();
  assert.deepEqual(saved, posted());
  assert.ok(postedAt);
  await assert.rejects(s.call(), /No point with that number waits for a ticket\./);
  assert.equal(s.sent.length, 1);
});

test('every reason to refuse gets its own line, and nothing is posted', async (t) => {
  const s = await setup(t, asked({ status: 'dropped' }), 'H7QP /Users/jo/x ![a](b) jo@example.com\n');
  await assert.rejects(s.call(), (e) => {
    const lines = e.message.split('\n');
    assert.equal(lines.length, 7, e.message);
    for (const [i, part] of [/No point with that number/, /first line/, /Click through/, /another project/, /path on this computer/, /image/, /e-mail/].entries()) assert.match(lines[i], part);
    return true;
  });
  await assert.rejects(s.call({ n: '2', file: join(s.root, 'none.md') }), /No point with that number.*\nThe ticket file can’t be read \(ENOENT\)\./);
  await writeFile(s.file, good.replace('reload', 'change like HD-12'));
  await assert.rejects(s.call({ last: async (p) => ({ data: { issues: p.id === 'shop' ? [] : [{ number: 1, title: 'HD-3 · Invented', labels: [] }] } }) }), /No point with that number.*\nIt has a key of another project/);
  assert.equal(s.sent.length, 0);
  assert.equal((await s.saved()).status, 'dropped');
});

test('a key of another project is known from the reading the board keeps, or asked once; when that fails nothing is posted', async (t) => {
  const s = await setup(t, asked(), good.replace('reload', 'change like HD-12'));
  const issues = [{ number: 1, title: 'HD-3 · Invented', labels: [], state: 'OPEN' }];
  const calls = [];
  const keys = await withKeys([SHOP, OTHER, { id: 'local' }], { last: async (p) => (p === SHOP ? { data: { issues: [] } } : null), read: async (...a) => (calls.push(a), { issues }) });
  assert.deepEqual(keys.map((p) => p.keys), [[], ['HD'], undefined]);
  assert.deepEqual(calls, [['blue-owl/quay-app', 'blue-owl']]);
  await assert.rejects(s.call({ last: async (p) => ({ data: { issues: p.id === 'shop' ? [] : issues } }) }), /It has a key of another project \(line 3\)\./);
  const down = async () => { throw Object.assign(new Error('gh'), { stderr: 'gh: HTTP 502' }); };
  await assert.rejects(s.call({ last: async () => null, read: down }), (e) => e.message === KEYS_UNKNOWN);
  await assert.rejects(s.call({ last: async () => null, read: async () => { throw new TypeError('a bug of the board'); } }), TypeError);
  assert.equal(s.sent.length, 0);
});

test('a point that waits is named in `status`, and files that wait are read in order', async (t) => {
  const s = await setup(t);
  await writeFile(join(s.dir, '2.json'), JSON.stringify(posted({ title: 'Other' })));
  assert.deepEqual((await waitingTestTickets(s.root, 'shop')).waiting, [{ n: 1, record: asked(), started: false }]);
  const text = statusText({ name: 'Shop', cards: [], columns: [], testTickets: ['"The cart forgets": node team.mjs post-test-ticket shop 1 <ticketfile>'] });
  assert.match(text, /## Tickets to write from a test\n- "The cart forgets": node team\.mjs post-test-ticket shop 1 <ticketfile>/);
});

test('two runs at once make one issue', async (t) => {
  const s = await setup(t);
  let made = 0;
  const post = async () => (made++, await sleep(100), { number: 7, title: 'LS-4', url: 'https://github.com/o/r/issues/7' });
  const done = await Promise.allSettled([s.call({ post }), s.call({ post })]);
  assert.deepEqual([made, done.map((d) => d.status).sort()], [1, ['fulfilled', 'rejected']]);
  assert.match(done.find((d) => d.status === 'rejected').reason.message, /Look on GitHub first\.|No point with that number/);
  assert.equal((await s.saved()).status, 'posted');
  assert.deepEqual(await readdir(s.dir), ['1.json']);
});

test('a run that finds the point posted by another one in the meantime posts nothing and leaves no mark', async (t) => {
  const s = await setup(t);
  // Between the first reading of the point and the mark, the other run finishes.
  const last = async () => (await writeFile(join(s.dir, '1.json'), JSON.stringify(posted())), { data: { issues: [] } });
  await assert.rejects(s.call({ last }), (e) => /No point with that number waits/.test(e.message) && !/Look on GitHub/.test(e.message));
  assert.equal(s.sent.length, 0);
  assert.deepEqual(await readdir(s.dir), ['1.json']);
});

test('when it is not known whether the issue was made, nothing posts it again until a person has looked', async (t) => {
  const s = await setup(t);
  const lost = async () => { throw new Error('GitHub did not take it: gh: HTTP 502'); };
  await assert.rejects(s.call({ post: lost }), /HTTP 502\nPosting this point was started[\s\S]*Look on GitHub first/);
  await assert.rejects(s.call(), /Look on GitHub first[\s\S]*delete data\/shop\/test-points\/1\.posting/);
  assert.equal(s.sent.length, 0);
  assert.match((await testTicketRows(s.root, SHOP))[0], /^"The cart forgets": Posting this point was started/);
  assert.match((await testTicketRequests(s.root, SHOP, [], '/board'))[0].message, /^"The cart forgets": Posting this point was started/);
  await rm(join(s.dir, '1.posting'));
  assert.equal((await s.call()).number, 7);
});

test('a clear no of GitHub leaves the point free, and a mark that can’t be saved posts nothing', async (t) => {
  const s = await setup(t);
  await assert.rejects(s.call({ post: async () => { throw Object.assign(new Error('GitHub did not take it: HTTP 403'), { notMade: true }); } }), (e) => e.message === 'GitHub did not take it: HTTP 403');
  assert.deepEqual(await readdir(s.dir), ['1.json']);
  await mkdir(join(s.dir, '1.posting'));
  await assert.rejects(s.call(), /Look on GitHub first/);
  assert.equal(s.sent.length, 0);
});

test('a save that fails after the issue was made says not to post it again, and nothing does', async (t) => {
  const s = await setup(t);
  const post = async () => {
    await rm(join(s.dir, '1.json'));
    await mkdir(join(s.dir, '1.json'));
    return { number: 7, title: 'LS-4', url: 'https://github.com/o/r/issues/7' };
  };
  await assert.rejects(s.call({ post }), /The issue is made: https:\/\/github\.com\/o\/r\/issues\/7\. Don’t post it again\./);
  assert.ok((await readdir(s.dir)).includes('1.posting'));
});

test('GitHub’s answer says whether an issue can have been made', async (t) => {
  const b = await onBoard(t);
  await writeFile(join(b.dir, 'ticket.md'), good);
  await b.get();
  assert.equal((await b.post('tests/1/ticket', { title: 'The cart forgets' })).status, 200);
  const post = () => run(process.execPath, ['team.mjs', 'post-test-ticket', 'p', '1', 'ticket.md'], { cwd: b.dir, env: b.env, timeout: 30_000 });
  const mark = join(b.dir, 'data', 'p', 'test-points', '1.posting');
  await b.fake.set({ failing: 'label create' });
  await assert.rejects(post(), (e) => /GitHub did not take it/.test(e.stderr) && !/Look on GitHub/.test(e.stderr));
  await assert.rejects(readFile(mark), /ENOENT/);
  await b.fake.set({ failing: 'issue create' });
  await assert.rejects(post(), /Look on GitHub first/);
  await readFile(mark);
});

test('only what `gh` itself says is a clear no, never the words of the ticket in the failed command', async (t) => {
  const b = await onBoard(t);
  await writeFile(join(b.dir, 'ticket.md'), good.replace('after a reload', 'with HTTP 404, "GraphQL: " and a rate limit, and something went wrong,'));
  await b.get();
  assert.equal((await b.post('tests/1/ticket', { title: 'The cart forgets' })).status, 200);
  const post = () => run(process.execPath, ['team.mjs', 'post-test-ticket', 'p', '1', 'ticket.md'], { cwd: b.dir, env: b.env, timeout: 30_000 });
  const mark = join(b.dir, 'data', 'p', 'test-points', '1.posting');
  const created = async () => (await b.fake.calls()).filter((c) => c.a[0] === 'issue' && c.a[1] === 'create').length;

  await b.fake.set({ issueSays: 'GraphQL: Resource not accessible (createIssue)' });
  await assert.rejects(post(), (e) => /GitHub did not take it/.test(e.stderr) && !/Look on GitHub/.test(e.stderr));
  await assert.rejects(readFile(mark), /ENOENT/, 'a clear no frees the point');

  for (const issueSays of ['gh: HTTP 502: bad gateway', '', 'GraphQL: Something went wrong while executing your query.']) {
    await b.fake.set({ issueSays });
    await assert.rejects(post(), /Look on GitHub first/, issueSays);
    await readFile(mark);
    const before = await created();
    await assert.rejects(post(), /Look on GitHub first/);
    assert.equal(await created(), before, 'no second issue');
    await rm(mark);
  }
});

test('"Make ticket" is refused for a project without a repository', async (t) => {
  const b = await onBoard(t, { prepare: (dir) => writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'Invented', code: 'P1AB' }] })) });
  const answer = await b.post('tests/1/ticket', { title: 'The cart forgets' });
  assert.deepEqual([answer.status, answer.text], [409, 'This project has no repository on GitHub.']);
});

const onBoard = (t, more = {}) => board(t, {
  account: more.account,
  start: { isPrivate: false, ...more.start },
  prepare: async (dir) => {
    await mkdir(join(dir, 'data', 'p', 'tests'), { recursive: true });
    await writeFile(join(dir, 'data', 'p', 'tests', '1.json'), JSON.stringify({ createdAt: '2026-05-04T10:00:00Z', commit: 'd'.repeat(40), asked: 'Invented.', findings: [finding('The cart forgets')] }));
    await more.prepare?.(dir);
  },
});

test('the click asks GitHub nothing and wakes `watch`; `post-test-ticket` writes the issue and the point leaves Input', async (t) => {
  const b = await onBoard(t, { account: 'blue-fox' });
  await b.get();
  const calls = (await b.fake.calls()).length;
  const answer = await b.post('tests/1/ticket', { title: 'The cart forgets' });
  assert.deepEqual([answer.status, JSON.parse(answer.text).message], [200, 'The lead is writing the ticket.']);
  assert.equal((await b.fake.calls()).length, calls);
  assert.equal((await b.post('tests/1/ticket', { title: 'The cart forgets' })).status, 409);
  const team = (...args) => run(process.execPath, ['team.mjs', ...args], { cwd: b.dir, env: b.env, timeout: 30_000 });
  assert.match((await team('status', 'p')).stdout, /## Tickets to write from a test\n- "The cart forgets": node team\.mjs post-test-ticket p 1 <ticketfile>/);
  const [request] = JSON.parse((await runWatch(['p'], { cwd: b.dir, env: b.env, timeout: 30_000 })).stdout);
  assert.deepEqual([request.kind, request.project, request.n, request.after], ['test-ticket', 'p', 1, 'node team.mjs post-test-ticket p 1 <ticketfile>']);
  assert.deepEqual(request.point, { kind: 'bug', title: 'The cart forgets', plain: 'The cart forgets.', steps: ['Open the shop', 'Open the cart'], expected: 'It works.', actual: 'It does not.', source: 'The brief.', width: 390 });
  assert.match(request.report, /\/data\/p\/tests\/1\.json$/);
  await writeFile(join(b.dir, 'ticket.md'), good);
  assert.match((await team('post-test-ticket', 'p', '1', 'ticket.md')).stdout, /Posted "LS-4 · The cart keeps its things": /);
  const made = (await b.fake.calls()).filter((c) => c.a[0] === 'issue' || c.a[0] === 'label').map((c) => c.a.slice(0, 5));
  assert.deepEqual(made, [['label', 'create', 'bug', '--repo', 'o/r'], ['issue', 'create', '--repo', 'o/r', '--title']]);
  assert.equal((await b.fake.calls()).find((c) => c.a[0] === 'issue' && c.a[1] === 'create').as, 'invented-blue-fox', 'the project’s own account writes');
  const after = await b.get();
  assert.deepEqual(after.feedback.items, []);
  assert.equal(after.tests.reports[0].findings[0].ticket.number, 7);
});

test('the route of "Make ticket" refuses another host name and another page', async (t) => {
  const b = await onBoard(t);
  const url = `${b.base}/api/projects/p/tests/1/ticket`;
  const body = JSON.stringify({ title: 'The cart forgets' });
  assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://example.test' }, body })).status, 403);
  const elsewhere = await new Promise((resolve, reject) => request(url, { method: 'POST', headers: { host: 'example.test', origin: b.base, 'content-type': 'application/json' } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject).end(body));
  assert.equal(elsewhere, 403);
  await assert.rejects(readdir(join(b.dir, 'data', 'p', 'test-points')), /ENOENT/);
});

test('a build names the open ticket of a sure bug from the saved number, and counts no dropped one', async (t) => {
  const releases = '# Releases\n\n## Environments\n- `sandbox`: x\n  - path: `deploy/x`\n';
  const made = pull(5, { state: 'MERGED', mergedAt: '2026-05-03T10:00:00Z', mergeCommit: { oid: 'e'.repeat(40) }, body: 'Built from: ddddddd' });
  const history = [{ oid: 'e'.repeat(40), committedDate: made.mergedAt, messageHeadline: made.title, associatedPullRequests: { nodes: [{ number: 5, title: made.title, url: made.url, body: made.body, state: 'MERGED', mergedAt: made.mergedAt, mergeCommit: made.mergeCommit }] } }];
  const b = await onBoard(t, {
    start: { isPrivate: true, releases, history, issues: [fakeIssue(7, { title: 'LS-4 · Invented', labels: { nodes: [{ name: 'bug' }, { name: 'status:ticket' }] } })], prs: [made] },
    prepare: async (dir) => {
      await writeFile(join(dir, 'data', 'p', 'tests', '2.json'), JSON.stringify({ createdAt: '2026-05-04T11:00:00Z', commit: 'd'.repeat(40), findings: [finding('The cart forgets'), finding('Dropped one')] }));
      await mkdir(join(dir, 'data', 'p', 'test-points'), { recursive: true });
      await writeFile(join(dir, 'data', 'p', 'test-points', '1.json'), JSON.stringify(posted({ report: 2 })));
      await writeFile(join(dir, 'data', 'p', 'test-points', '2.json'), JSON.stringify(asked({ report: 2, title: 'Dropped one', status: 'dropped' })));
    },
  });
  const tested = async () => (await b.get()).releases.environments[0].rows[0].tested;
  let got = await tested();
  for (let i = 0; got.asking && i < 50; i++) {
    await sleep(100);
    got = await tested();
  }
  assert.deepEqual([got.report.n, got.bugs.map((x) => x.number), got.found], [2, [7], 0]);
});

test('the message to the lead asks for steps, and says what to write for a point without them', () => {
  const { message } = testTicketInstructions({ project: SHOP, n: 1, record: { kind: 'improvement', title: 'A larger button', report: 1 }, finding: undefined, boardDir: '/board', started: false });
  assert.match(message, /under "## Click through" the steps of the point, or, when it has none \(an improvement or a question can come without\), how to get to where it shows\./);
});
