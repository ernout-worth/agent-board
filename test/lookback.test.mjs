// What waits for the architect: the function, `statusText`, `startInstructions`, and the commands that call them (`status`, `open`, `start architect ... lookback`).
// Everything here is invented. The commands run in a scratch copy of the board with a stand-in for `gh`: nothing goes to GitHub and no real folder is read.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import './no-github.mjs';
import { buildBoard } from '../src/board.mjs';
import { waitingForArchitect } from '../src/outcomes.mjs';
import { architectRows, handoffName, startInstructions, statusText } from '../src/team.mjs';
import { issue, pull } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

/** The invented account that reads, and opened what these answers hold. */
const WHO = { __typename: 'User', login: 'invented' };

const settings = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));
const sha = 'a'.repeat(40);
const finding = (title, over = {}) => ({ severity: 'minor', kind: 'bug', title, plain: 'Plain.', why: 'Why.', file: 'src/a.js', comment: 'Fix.', status: 'open', ...over });
const report = (findings, pr = 5) => ({ pr, headSha: sha, model: 'claude-opus-5-5', createdAt: '2026-01-01T00:00:00Z', summary: 'Invented.', checked: ['x'], wouldMerge: true, findings });
const brief = { slug: 'one', name: 'Plan one', epic: 1, status: 'approved', body: '## Non-negotiables\n- Invented rule\n', updatedAt: '2026-01-01T00:00:00Z' };
const plan = (over = {}) => ({ slug: 'one', body: '# Plan', tickets: 1, lookback: null, outcomes: [], ...over });
const outcome = (over = {}) => ({ pr: 5, report: 'review', title: 'Important point', outcome: 'here', note: 'Invented line.', ...over });
const issues = (state = 'CLOSED') => [issue(1, 'Epic', { labels: ['epic'], body: '## Tickets\n- [ ] #2' }), issue(2, 'A-1 · One', { state })];
const cardsOf = (state = 'CLOSED') => buildBoard({ repo: 'x/y', issues: issues(state), prs: [pull(5, 'A-1 · One', { closes: [2], state: state === 'CLOSED' ? 'MERGED' : 'OPEN', headSha: sha })], sessions: [], reports: {} }).cards;
const wait = (over = {}) => waitingForArchitect({ cards: cardsOf(), briefs: [brief], plans: [plan({ lookback: '# Look-back' })], ...over });

test('a plan with all its tickets closed and no look-back waits; with a look-back, or with a ticket still open, it does not', () => {
  assert.deepEqual(wait({ plans: [plan()] }).plans, [{ slug: 'one', name: 'Plan one', tickets: 1 }]);
  assert.deepEqual(wait({ plans: [plan({ lookback: '# Look-back' })] }).plans, []);
  assert.deepEqual(wait({ plans: [plan({ lookback: '   ' })] }).plans.length, 1, 'an empty look-back is none');
  assert.deepEqual(wait({ plans: [plan()], cards: cardsOf('OPEN') }).plans, []);
  assert.deepEqual(wait({ plans: [plan()], briefs: [{ ...brief, epic: null }] }).plans, [], 'a brief without an epic has no tickets to wait for');
  assert.deepEqual(wait({ plans: [plan()], cards: [] }).plans, [], 'no tickets is not "all closed"');
});

for (const report_ of ['review', 'security']) {
  test(`an important point of a ${report_} report waits until it has an outcome`, () => {
    const reports = { [report_ === 'review' ? 'reports' : 'security']: { 5: report([finding('Important point', { severity: 'important' }), finding('Small point', { file: 'src/z.js' })]) } };
    const got = wait(reports).points;
    assert.deepEqual(got.map((p) => [p.pr, p.report, p.title, p.important, p.comesBack, p.plan]), [[5, report_, 'Important point', true, false, 'one']]);
    // The outcome of the same title in the other report does not count.
    const other = outcome({ report: report_ === 'review' ? 'security' : 'review' });
    assert.equal(wait({ ...reports, plans: [plan({ lookback: 'x', outcomes: [other] })] }).points.length, 1);
    assert.equal(wait({ ...reports, plans: [plan({ lookback: 'x', outcomes: [outcome({ report: report_ })] })] }).points.length, 0);
  });
}

test('a point that came back waits: the same kind in the same file as an earlier pull request, from either report, never a question', () => {
  const reports = { 3: report([finding('Old point')], 3), 5: report([finding('Same place'), finding('Other file', { file: 'src/z.js' }), finding('Other kind', { kind: 'test' })]) };
  const got = wait({ reports }).points;
  assert.deepEqual(got.map((p) => [p.title, p.comesBack, p.earlier]), [['Same place', true, [3]]]);
  // An earlier security point counts too.
  assert.equal(wait({ reports: { 5: reports[5] }, security: { 3: report([finding('Old secure point')], 3) } }).points.length, 1);
  // The earlier point is not itself "coming back", and a later pull request does not make an earlier one come back.
  assert.equal(wait({ reports: { 3: reports[3], 5: report([finding('Same place')]) } }).points.some((p) => p.pr === 3), false);
  // A question never waits, also in the same place, and a question earlier does not make a point come back.
  const asked = finding('Which one?', { severity: 'question', kind: 'choice' });
  assert.equal(wait({ reports: { 3: report([asked], 3), 5: report([asked, finding('Which one?', { severity: 'important' })]) } }).points.filter((p) => p.title === 'Which one?').length, 1);
  assert.equal(wait({ reports: { 3: report([finding('Old', { kind: 'choice', severity: 'question' })], 3), 5: report([finding('New', { kind: 'choice' })]) } }).points.length, 0);
  // Kind `choice` never comes back, even on a point that is not marked as a question.
  assert.equal(wait({ reports: { 3: report([finding('Old', { kind: 'choice' })], 3), 5: report([finding('New', { kind: 'choice' })]) } }).points.length, 0);
  // A point with an outcome, a point without a file and a point without a known kind do not come back.
  assert.equal(wait({ reports, plans: [plan({ lookback: 'x', outcomes: [outcome({ title: 'Same place' })] })] }).points.length, 0);
  assert.equal(wait({ reports: { 3: report([finding('Old', { file: undefined })], 3), 5: report([finding('New', { file: undefined })]) } }).points.length, 0);
  assert.equal(wait({ reports: { 3: report([finding('Old', { kind: 'nope' })], 3), 5: report([finding('New', { kind: 'nope' })]) } }).points.length, 0);
});

const repaired = (title, over = {}) => finding(title, { status: 'resolved', ...over });

test('a repaired minor point that came back does not wait; an open one does, and so does an important one, repaired or not', () => {
  const reports = { 3: report([finding('Old point')], 3), 5: report([repaired('Repaired'), finding('Still open'), repaired('Important repaired', { severity: 'important' }), finding('Important open', { severity: 'important' })]) };
  assert.deepEqual(wait({ reports }).points.map((p) => p.title), ['Still open', 'Important repaired', 'Important open']);
});

test('a repaired point still makes a later one in the same file come back', () => {
  const got = wait({ reports: { 3: report([repaired('Old point')], 3), 5: report([finding('Same place')]) } }).points;
  assert.deepEqual(got.map((p) => [p.title, p.earlier]), [['Same place', [3]]]);
});

test('a point that is repaired in one round and open again in the next waits', () => {
  const round = (status) => wait({ reports: { 3: report([finding('Old point')], 3), 5: report([finding('Same place', { status })]) } }).points.map((p) => p.title);
  assert.deepEqual(round('resolved'), []);
  assert.deepEqual(round('open'), ['Same place']);
});

const repairedReports = () => ({
  3: report([repaired('Invented one'), repaired('Invented two'), repaired('Invented three', { kind: 'test' }), repaired('Invented big', { severity: 'important' }), finding('Invented open', { file: 'src/z.js' })], 3),
  5: { ...report([repaired('Invented four'), repaired('Invented five', { file: 'README.md' }), repaired('Invented question', { severity: 'question', kind: 'choice' })]), createdAt: '2026-03-01T00:00:00Z' },
});

test('the start of a look-back has a line per kind and file of repaired minor points, the largest first, without titles; status counts only what waits', () => {
  const waiting = wait({ plans: [plan()], reports: repairedReports() });
  assert.deepEqual(waiting.repaired, [{ kind: 'bug', file: 'src/a.js', count: 3 }, { kind: 'bug', file: 'README.md', count: 1 }, { kind: 'test', file: 'src/a.js', count: 1 }]);
  const text = textOf(start({ waiting }));
  assert.match(text, /Small points repaired since the last look-back.*\n- Breaks in src\/a\.js: 3\n- Breaks in README\.md: 1\n- [^\n]+ in src\/a\.js: 1\n\n/);
  assert.doesNotMatch(text, /Invented (one|two|three|four|five|question)/);
  assert.deepEqual(architectRows(waiting).filter((r) => r.startsWith('PR #')).map((r) => /"(.+?)"/.exec(r)[1]), ['Invented big']);
  assert.doesNotMatch(architectRows(waiting).join('\n'), /repaired|README/);
  assert.doesNotMatch(textOf(start()), /Small points repaired/);
  // On their own they start nothing.
  assert.equal(wait({ reports: { 3: report([repaired('Invented one')], 3) } }).any, false);
});

test('only the reports written after the last look-back count, and a point with an outcome does not', () => {
  const count = (over) => wait({ reports: repairedReports(), plans: [plan({ lookback: 'x', ...over })] }).repaired.reduce((n, r) => n + r.count, 0);
  assert.equal(count({}), 5);
  assert.equal(count({ outcomesUpdatedAt: '2026-02-01T00:00:00Z' }), 2);
  assert.equal(count({ outcomesUpdatedAt: 'not a date' }), 5);
  assert.equal(count({ outcomes: [outcome({ title: 'Invented four' })] }), 4);
  // The newest of all plans is the last look-back.
  const two = [plan({ lookback: 'x', outcomesUpdatedAt: '2026-04-01T00:00:00Z' }), plan({ slug: 'two', lookback: 'x', outcomesUpdatedAt: '2026-02-01T00:00:00Z' })];
  assert.deepEqual(wait({ reports: repairedReports(), plans: two }).repaired, []);
  // A plan without a date does not undo the date of another, and a report without a date always counts.
  assert.deepEqual(wait({ reports: repairedReports(), plans: [two[0], plan({ slug: 'two', lookback: 'x' })] }).repaired, []);
  const undated = { 5: { ...report([repaired('Invented undated')]), createdAt: undefined } };
  assert.equal(wait({ reports: undated, plans: two }).repaired.length, 1);
});

test('the plan an outcome belongs in: the plan of the epic of the ticket, else the newest plan, else none', () => {
  const two = { slug: 'two', name: 'Plan two', epic: 9, status: 'approved', body: '', updatedAt: '2026-06-01T00:00:00Z' };
  const reports = { 5: report([finding('Important point', { severity: 'important' })]), 7: report([finding('Important point', { severity: 'important' })], 7) };
  const got = wait({ reports, briefs: [brief, two], plans: [plan({ lookback: 'x' }), plan({ slug: 'two', lookback: 'x' })] }).points;
  assert.deepEqual(got.map((p) => [p.pr, p.plan]), [[5, 'one'], [7, 'two']], 'PR 5 is a ticket of epic 1; PR 7 has no ticket, so the newest plan');
  assert.equal(wait({ reports, plans: [] }).points[0].plan, null);
});

test('what could not be read is said, and nothing at all gives no waiting', () => {
  assert.deepEqual(wait().any, false);
  const got = wait({ unreadable: ['The outcomes of the plan one are not readable: x'] });
  assert.deepEqual([got.any, got.unreadable.length, got.plans.length, got.points.length], [true, 1, 0, 0]);
});

test('"For the architect" in the status has a row per plan, point and unreadable file, and no heading without any', () => {
  const columns = buildBoard({ repo: 'x/y', issues: [], prs: [], sessions: [], reports: {} }).columns;
  const waiting = wait({ plans: [plan()], reports: { 3: report([finding('Old point')], 3), 5: report([finding('Same place', { severity: 'important' })]) }, unreadable: ['Security report 9-security.json is not valid JSON: x'] });
  const text = statusText({ name: 'P', cards: cardsOf(), columns, architect: waiting });
  assert.match(text, /## For the architect\n- Start one look-back for all of it: node team\.mjs start architect <project> lookback\n/);
  assert.match(text, /- Plan Plan one \(one\): all 1 tickets are closed and it has no look-back yet/);
  assert.match(text, /- PR #5, review report, "Same place" \(important; came back: Breaks in src\/a\.js, also in PR #3\): no outcome yet, for the plan one/);
  assert.match(text, /- Cannot tell everything that waits: Security report 9-security\.json is not valid JSON/);
  for (const none of [null, wait(), { ...wait(), any: false }]) assert.doesNotMatch(statusText({ name: 'P', cards: cardsOf(), columns, architect: none }), /For the architect/);
  assert.deepEqual(architectRows(wait()), []);
  // Only unreadable: the row is there, the "start" row is not (nothing to start).
  assert.deepEqual(architectRows(wait({ unreadable: ['x'] })), ['Cannot tell everything that waits: x']);
});

const waitingAll = () => wait({ plans: [plan()], reports: { 3: report([finding('Old point')], 3), 5: report([finding('Same place', { severity: 'important' })]) } });
const start = (over = {}) => startInstructions({ role: 'architect', project: { id: 'demo', name: 'Demo', repo: 'example/demo' }, settings, boardDir: 'C:/board', target: {}, lookbackJob: true, waiting: waitingAll(), briefs: [brief], stats: { kinds: [{ kind: 'bug', last: { points: 2, prs: 2 }, before: { points: 0, prs: 0 }, comesBack: true }] }, ...over });
const textOf = (r) => r.then?.message ?? r.prompt;

test('a look-back names the reports, the pull requests, the titles, the counts, the outcome files, the conventions, the check and the handoff', () => {
  const r = start();
  const text = textOf(r);
  assert.equal(r.title, 'Look-back: Demo');
  assert.match(text, /board\/team\/roles\/architect\.md/);
  assert.match(text, /PR #5 \(https:\/\/github\.com\/example\/demo\/pull\/5\), review report `C:\/board\/data\/demo\/reviews\/5\.json`, "Same place": important; came back \(Breaks in src\/a\.js, also in PR #3\)\. Its outcome goes in the plan one\./);
  assert.match(text, /Plan one \(one\): all 1 tickets are closed/);
  assert.match(text, /- Breaks: 2 in 2 pull requests \(before: 0 in 0\), comes back/);
  assert.match(text, /`C:\/board\/data\/demo\/plans\/one\/outcomes\.json`.*`C:\/board\/data\/demo\/plans\/one\/lookback\.md`/);
  assert.match(text, /docs\/conventions\.md/);
  assert.match(text, /node team\.mjs check-lookback demo one/);
  assert.match(text, /handoff: `C:\/board\/data\/demo\/handoffs\/lookback\.md`/);
  assert.match(text, /always hold[\s\S]+- Invented rule/);
  assert.match(text, /never in the repository/);
  assert.match(text, /no code, no pull request, no issue/);
  assert.equal(handoffName({ role: 'architect', lookbackJob: true }), 'lookback');
});

test('a look-back start points to the rule about Sensitive and names no reason of its own (AB-341)', () => {
  for (const roles of [[], ['security']]) {
    const text = textOf(start({ project: { id: 'demo', name: 'Demo', repo: 'example/demo', roles } }));
    const line = /^Put under \*\*Depends on:\*\*.*$/m.exec(text)?.[0] ?? '';
    assert.match(line, /when "Two lines in every ticket" in your role file says the ticket is sensitive, otherwise/);
    assert.doesNotMatch(line, /login|rights|\bdata\b|integrations|rules for merging|someone else/i);
    assert.doesNotMatch(text, /never merges by itself/);
  }
});

test('a security point is named by its security file, and a project with a security specialist says what a draft needs', () => {
  const w = wait({ plans: [], security: { 5: report([finding('Secure point', { severity: 'important' })]) } });
  const text = textOf(start({ waiting: w, project: { id: 'demo', name: 'Demo', repo: 'example/demo', roles: ['security'] } }));
  assert.match(text, /security report `C:\/board\/data\/demo\/reviews\/5-security\.json`, "Secure point"/);
  // The sentence itself: the general lines about every draft hold `**Sensitive:** yes` too.
  assert.match(text, /a draft for a point of a security report gets `\*\*Sensitive:\*\* yes/);
  // AB-80: a draft of a look-back gets both lines in every project.
  assert.match(textOf(start()), /every ticket draft[\s\S]+\*\*Sensitive:\*\*[\s\S]+waits for the user's own click[\s\S]+\*\*Touches:\*\*/);
  assert.doesNotMatch(textOf(start()), /security specialist/);
});

test('a look-back refuses without a repository, and when nothing waits, with the reason', () => {
  assert.throws(() => start({ project: { id: 'demo', name: 'Demo' } }), /no repository, so there are no reviews/);
  assert.throws(() => start({ waiting: wait() }), /Nothing waits for the architect in Demo\.$/);
  assert.throws(() => start({ waiting: null }), /Nothing waits/);
  assert.throws(() => start({ waiting: wait({ unreadable: ['The outcomes of the plan one are not readable: x'] }) }), /Nothing waits for the architect in Demo\. What could not be read: The outcomes of the plan one/);
});

// The commands, in a scratch copy of the board, with an invented project and a `gh` that answers with invented issues. Nothing is read from the real board.
async function scratch(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-lookback-'));
  try {
    await cp(new URL('../team/', import.meta.url), `${dir}/team`, { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
    for (const f of ['team.mjs', 'src', 'public']) await cp(new URL(`../${f}`, import.meta.url), `${dir}/${f}`, { recursive: true });
    const bin = `${dir}/bin`;
    await mkdir(bin);
    const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
    const labels = (names) => ({ nodes: names.map((name) => ({ name })) });
    const issue_ = (number, title, over = {}) => ({ number, title, url: `https://example.test/${number}`, state: 'CLOSED', stateReason: 'COMPLETED', body: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', closedAt: '2026-01-02T00:00:00Z', labels: labels([]), subIssues: { nodes: [] }, author: WHO, ...over });
    const issuesAnswer = { data: { viewer: WHO, repository: { isPrivate: true, issues: page([issue_(1, 'Epic', { state: 'OPEN', labels: labels(['epic']), body: '## Tickets\n- [x] #2', closedAt: null }), issue_(2, 'A-1 · One')]) } } };
    const prsAnswer = { data: { repository: { pullRequests: page([{ number: 5, title: 'A-1 · One', url: 'https://example.test/pull/5', state: 'MERGED', isDraft: false, body: 'Closes #2', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', mergedAt: '2026-01-02T00:00:00Z', mergeable: 'UNKNOWN', baseRefName: 'main', headRefName: 'a-1', headRefOid: sha, mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, closingIssuesReferences: { nodes: [{ number: 2, repository: { nameWithOwner: 'x/y' } }] }, commits: { nodes: [] }, author: WHO, isCrossRepository: false, headRepositoryOwner: WHO }]) } } };
    await writeFile(`${bin}/gh`, `#!${process.execPath}\nconst a = process.argv.slice(2);\nconst q = a.find((x) => x.startsWith('query=')) ?? '';\nif (a[0] === 'api' && a[1] === 'graphql' && q.includes('issues(first')) console.log(${JSON.stringify(JSON.stringify(issuesAnswer))});\nelse if (a[0] === 'api' && a[1] === 'graphql' && q.includes('pullRequests(first')) console.log(${JSON.stringify(JSON.stringify(prsAnswer))});\nelse process.exit(1);\n`);
    await chmod(`${bin}/gh`, 0o755);
    await mkdir(`${dir}/sessions`);
    await writeFile(`${dir}/config.json`, JSON.stringify({ port: 4999, projects: [{ id: 'p', name: 'P', code: 'P1AB', repo: 'x/y', dir: `${dir}/code` }] }));
    for (const d of ['briefs', 'reviews', 'plans/one']) await mkdir(`${dir}/data/p/${d}`, { recursive: true });
    await writeFile(`${dir}/data/p/briefs/one.md`, '# Plan one\n\nStatus: approved\nEpic: #1\n\n## Non-negotiables\n- Invented rule\n');
    await writeFile(`${dir}/data/p/plans/one/plan.md`, '# Plan');
    await writeFile(`${dir}/data/p/reviews/3.json`, JSON.stringify(report([finding('Old point')], 3)));
    await writeFile(`${dir}/data/p/reviews/5.json`, JSON.stringify(report([finding('Same place', { severity: 'important' })])));
    const run = (...args) => new Promise((resolve) => execFile('node', ['team.mjs', ...args], { cwd: dir, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, AGENT_BOARD_SESSIONS: `${dir}/sessions` } }, (e, out, err) => resolve({ code: e?.code ?? 0, out, err })));
    await fn(dir, run);
  } finally {
    await removeTempDir(dir);
  }
}

test('`status`, `open` and `start architect lookback` run as commands: the plan and the points show, and the heading goes when the outcomes and the look-back are there', () => scratch(async (dir, run) => {
  for (const command of ['status', 'open']) {
    const out = await run(command, 'p');
    assert.equal(out.code, 0, out.err);
    assert.match(out.out, /## For the architect/, command);
    assert.match(out.out, /Plan Plan one \(one\): all 1 tickets are closed and it has no look-back yet/);
    assert.match(out.out, /PR #5, review report, "Same place" \(important; came back: Breaks in src\/a\.js, also in PR #3\)/);
    assert.doesNotMatch(out.out, /"Old point"/, 'the older point has no earlier pull request to come back to, and is not important');
  }
  const start_ = await run('start', 'architect', 'p', 'lookback', '--lead', 'claude-opus-5-5', 'xhigh');
  assert.equal(start_.code, 0, start_.err);
  const j = JSON.parse(start_.out);
  assert.equal(j.title, 'Look-back: P');
  assert.match(j.prompt, /"Same place": important; came back/);
  assert.match(j.prompt, /handoffs\/lookback\.md/);
  assert.match(j.prompt, /always hold[\s\S]+- Invented rule/);

  // The outcome and the look-back are written: nothing waits, the heading is gone, and the start says why.
  await writeFile(`${dir}/data/p/plans/one/outcomes.json`, JSON.stringify({ outcomes: [{ pr: 5, report: 'review', title: 'Same place', outcome: 'here', note: 'Invented line.' }] }));
  await writeFile(`${dir}/data/p/plans/one/lookback.md`, '# Look-back: one');
  const done = await run('status', 'p');
  assert.doesNotMatch(done.out, /For the architect/);
  const refused = await run('start', 'architect', 'p', 'lookback', '--lead', 'claude-opus-5-5', 'xhigh');
  assert.notEqual(refused.code, 0);
  assert.match(refused.err, /Nothing waits for the architect in P/);

  // Repaired points are counted from the `updatedAt` of the outcomes file on.
  await writeFile(`${dir}/data/p/reviews/6.json`, JSON.stringify(report([finding('Invented repaired', { status: 'resolved', file: 'README.md' })], 6)));
  await writeFile(`${dir}/data/p/reviews/8.json`, JSON.stringify(report([finding('Invented waiting', { severity: 'important', file: 'src/q.js' })], 8)));
  const prompt = async () => JSON.parse((await run('start', 'architect', 'p', 'lookback', '--lead', 'claude-opus-5-5', 'xhigh')).out).prompt;
  assert.match(await prompt(), /- Breaks in README\.md: 1/);
  await writeFile(`${dir}/data/p/plans/one/outcomes.json`, JSON.stringify({ updatedAt: '2026-02-01T00:00:00Z', outcomes: [{ pr: 5, report: 'review', title: 'Same place', outcome: 'here', note: 'Invented line.' }] }));
  assert.doesNotMatch(await prompt(), /Small points repaired/);
  await rm(`${dir}/data/p/reviews/8.json`);
  await rm(`${dir}/data/p/reviews/6.json`);

  // A broken outcomes file is said, not read as "no outcomes": the point shows again, with the reason.
  await writeFile(`${dir}/data/p/plans/one/outcomes.json`, '{ not json');
  const broken = await run('status', 'p');
  assert.match(broken.out, /Cannot tell everything that waits: The outcomes of the plan one are not readable/);
  assert.match(broken.out, /"Same place"/);
  // A broken security report too.
  await writeFile(`${dir}/data/p/plans/one/outcomes.json`, JSON.stringify({ outcomes: [{ pr: 5, report: 'review', title: 'Same place', outcome: 'here', note: 'x' }] }));
  await writeFile(`${dir}/data/p/reviews/5-security.json`, '{ not json');
  const security = await run('status', 'p');
  assert.match(security.out, /Cannot tell everything that waits: Security report 5-security\.json is not valid JSON/);
  const only = await run('start', 'architect', 'p', 'lookback', '--lead', 'claude-opus-5-5', 'xhigh');
  assert.match(only.err, /Nothing waits for the architect in P\. What could not be read: Security report 5-security\.json/);
  // A broken review report too: it is said, and the start does not claim that nothing waits.
  await rm(`${dir}/data/p/reviews/5-security.json`);
  await writeFile(`${dir}/data/p/reviews/7.json`, '{ not json');
  const review = await run('status', 'p');
  assert.match(review.out, /Cannot tell everything that waits: Review report 7\.json is not valid JSON/);
  const onlyReview = await run('start', 'architect', 'p', 'lookback', '--lead', 'claude-opus-5-5', 'xhigh');
  assert.match(onlyReview.err, /Nothing waits for the architect in P\. What could not be read: Review report 7\.json/);
}));

test('`start architect lookback` for a project without a repository refuses with the reason', () => scratch(async (dir, run) => {
  await writeFile(`${dir}/config.json`, JSON.stringify({ port: 4999, projects: [{ id: 'p', name: 'P', code: 'P1AB' }] }));
  const out = await run('start', 'architect', 'p', 'lookback', '--lead', 'claude-opus-5-5', 'xhigh');
  assert.notEqual(out.code, 0);
  assert.match(out.err, /no repository, so there are no reviews/);
}));

test('the roles say what the look-back is, who starts it, and where it stays', async () => {
  const role = (n) => readFile(new URL(`../team/roles/${n}.md`, import.meta.url), 'utf8');
  const architect = await role('architect');
  for (const word of [/## After a review/, /`here`.*`broad`.*`learn`/s, /lookback-<short-name>\.md/, /docs\/conventions\.md/, /check-lookback/, /never go in a repository/, /names no other project/, /fix nothing/, /\*\*Sensitive:\*\* yes/]) assert.match(architect, word);
  const lead = await role('lead');
  assert.match(lead, /"For the architect"[\s\S]*start architect <project> lookback/);
  assert.match(lead, /\*\*Sensitive:\*\* yes/);
  assert.match(lead, /Never put them in a repository/);
  for (const text of [architect, lead]) assert.match(text, /minor point that came back and is still open/);
  assert.match(architect, /`updatedAt`[^\n]+time this look-back started/);
  assert.match(await role('security'), /security point in more places[\s\S]*docs\/security\.md[\s\S]*"Against it"/);
});
