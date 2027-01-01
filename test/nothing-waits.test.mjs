// Home, the overview and the Releases tab say the same: what waits, and what could not be read. Everything here is invented.
import assert from 'node:assert/strict';
import { chmod, cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { overviewHtml } from '../public/overview.js';
import { latestHtml, releasesHtml } from '../public/releases.js';
import { planLookbackHtml } from '../public/report-view.js';
import { readDesigns } from '../src/designs.mjs';
import { readReports } from '../src/local.mjs';
import { outcomeProblems } from '../src/outcomes.mjs';
import { waitingPart } from '../src/overview.mjs';
import { startServer } from './free-port.mjs';
import { createRecorder } from '../src/recorder.mjs';
import { releasesOf } from '../src/releases.mjs';
import { keepReports } from '../src/rounds.mjs';
import { firstBrief, readPlans } from '../src/start.mjs';
import { removeTempDir } from './temp-dir.mjs';

/** The invented account that reads, and opened what these answers hold. */
const WHO = { __typename: 'User', login: 'invented' };

// Home hooks its buttons at load; this gives them somewhere to hook to. Only the markup is looked at.
const element = () => ({ addEventListener() {}, querySelectorAll: () => [] });
globalThis.document ??= { getElementById: element };
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { homeHtml } = await import('../public/home.js');

const here = fileURLToPath(new URL('..', import.meta.url));

const project = (over = {}) => ({ id: 'p', name: 'P', repo: 'x/y', cards: [], briefs: [], plans: [], epics: [], chats: [], choices: [], docs: [], problems: [], notices: [], releases: null, steps: null, ...over });
const home = (d) => homeHtml(d, { project: d.id, view: 'home' });
const overview = (d) => overviewHtml({ projects: [waitingPart(d)] });

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-waits-'));
  t.after(() => removeTempDir(dir));
  return dir;
}

/** The notices as the board makes them: a security report and outcomes that are not JSON, and a copy of a report that can't be kept. */
async function realNotices(t) {
  const dir = await folder(t);
  const data = join(dir, 'data', 'p');
  await mkdir(join(data, 'reviews'), { recursive: true });
  await mkdir(join(data, 'plans', 'one'), { recursive: true });
  await writeFile(join(data, 'reviews', '5-security.json'), '{');
  await writeFile(join(data, 'plans', 'one', 'plan.md'), '# Plan');
  await writeFile(join(data, 'plans', 'one', 'outcomes.json'), '{');
  const security = (await readReports(join(data, 'reviews'))).notices;
  const outcomes = outcomeProblems(await readPlans(dir, 'p'));
  // A file where the folder for the copies should be: making a copy fails.
  await writeFile(join(data, 'reviews', 'rounds'), 'x');
  const report = { headSha: 'a'.repeat(40) };
  const copy = await keepReports(dir, 'p', { reports: { 5: report } });
  assert.equal(security.length, 1);
  assert.equal(outcomes.length, 1);
  assert.equal(copy.length, 1);
  return { security, outcomes, copy };
}

test('Home says it can’t tell when a file could not be read and nothing waits, and says nothing waits without one', async (t) => {
  const { security } = await realNotices(t);
  for (const bad of [{ notices: security }, { problems: ['Review report 5.json is not valid JSON: x'] }]) {
    const html = home(project(bad));
    assert.match(html, /<h2>Can’t tell if anything is waiting for you<\/h2>/);
    assert.doesNotMatch(html, /Nothing is waiting|tone you goal/);
  }
  assert.match(home(project()), /tone you goal"><h2><svg[^]*?<\/svg>Nothing is waiting for you<\/h2>/);
});

test('a file that holds no work for the user does not take "nothing is waiting" away', async (t) => {
  const { outcomes, copy } = await realNotices(t);
  for (const notices of [outcomes, copy]) {
    assert.match(home(project({ notices })), /Nothing is waiting for you/);
    assert.match(overview(project({ notices })), /Nothing is waiting for you/);
  }
});

test('with only a notice for a project and nothing waiting, the overview says "can’t tell" for it', async (t) => {
  const { security } = await realNotices(t);
  const html = overview(project({ notices: security }));
  assert.match(html, /<span class="muted">can’t tell<\/span>/);
  assert.match(html, /<h2>Can’t tell if anything is waiting for you<\/h2>/);
  assert.match(html, /Security report 5-security\.json is not valid JSON/);
  assert.doesNotMatch(html, /Nothing is waiting/);
});

test('the times of tickets and the sketches of a design hold no work either', async (t) => {
  const dir = await folder(t);
  const numbers = join(dir, 'data', 'p', 'numbers');
  await mkdir(numbers, { recursive: true });
  await writeFile(join(numbers, 'looked.json'), '{');
  const recorder = createRecorder({ root: dir, projects: () => [], read: () => {}, log: () => {} });
  const broken = await recorder.look({ id: 'p' }, { cards: [] });
  // A file where the folder of the times should be: writing them down fails.
  await writeFile(join(dir, 'data', 'q'), 'x');
  const failed = await recorder.look({ id: 'q' }, { cards: [] });
  const own = join(dir, 'designs');
  await mkdir(join(own, 'one'), { recursive: true });
  await mkdir(join(own, 'two'), { recursive: true });
  await writeFile(join(own, 'one', 'a.html'), '<p>a</p>');
  await writeFile(join(own, 'one', 'canvas.json'), '{');
  await chmod(join(own, 'two'), 0o000);
  t.after(() => chmod(join(own, 'two'), 0o755).catch(() => {}));
  const designs = (await readDesigns({ own, configured: null })).notices;
  await chmod(join(own, 'two'), 0o755);
  assert.deepEqual([broken.length, failed.length, designs.length], [1, 1, 2]);
  for (const notice of [...broken, ...failed, ...designs]) {
    assert.match(home(project({ notices: [notice] })), /Nothing is waiting for you/, notice);
    assert.match(overview(project({ notices: [notice] })), /Nothing is waiting for you/, notice);
  }
});

const rows = (html) => [...html.matchAll(/<li[^>]*>.*?<\/li>/gs)].map((m) => m[0].match(/href="([^"]+)"/)?.[1]);
/** The rows of the box "Waiting for you" on Home. */
const homeRows = (html) => rows(/<section class="t tone you[^"]*">[^]*?<\/section>/.exec(html)?.[0] ?? '');
const overviewRows = (html) => rows(/<section class="t tone you[^"]*">[^]*?<\/section>/.exec(html)?.[0] ?? '');

const report = { summary: 'Works.', findings: [] };
const waits = () => ({
  cards: [{ id: '1', key: 'A-1', name: 'One', column: 'review', report, pr: { number: 5 }, mergeBlocks: [], reviewAnswers: [] }, { id: 'brief-p', key: null, name: 'Brief P', column: 'brief' }],
  briefs: [{ slug: 'p', name: 'P', status: 'draft', body: '## Why\n\nx\n', files: [], answers: [] }],
  chats: [{ id: 'c', title: 'A chat', line: 'Which?', link: 'claude://x/c', lastActivityAt: Date.now() }],
});
const steps = [{ id: 'describe', short: 'Describe', now: 'describe it', done: false, current: true, text: 'Tell the lead.' }];

test('Home and the overview list the same things that wait, also when the project is still starting', () => {
  for (const d of [project(waits()), project({ ...waits(), steps })]) {
    const listed = homeRows(home(d));
    assert.equal(listed.length, 3, d.steps ? 'starting' : 'running');
    assert.deepEqual(listed, overviewRows(overview(d)));
  }
});

test('a starting project keeps a choice you answered, under "With the lead"', () => {
  const choice = { n: 1, at: '2026-01-01T00:00:00Z', status: 'open', item: 'Which colour?', q: 'Which colour?', options: [{ text: 'Blue' }, { text: 'Green' }], answer: { choice: 'Blue', own: '', at: '2026-01-01T00:00:00Z' } };
  const html = home(project({ steps, choices: [choice] }));
  assert.match(html, /<h2><svg[^]*?<\/svg>Nothing is waiting for you<\/h2>/);
  assert.match(html, /<h2>With the lead<\/h2><ul class="rows"><li class="verdict choice">[^]*Which colour\?[^]*id="choice-1-said-[^]*Blue/);
});

test('a brief that says nothing yet does not wait for your approval, on Home or the overview', () => {
  const card = { id: 'brief-p', key: null, name: 'Brief P', column: 'brief' };
  const brief = (body) => ({ slug: 'p', name: 'P', status: 'draft', body, files: [], answers: [] });
  const fresh = firstBrief({ name: 'P', what: 'Something for neighbours.' });
  for (const d of [project({ steps, cards: [card], briefs: [brief(fresh)] }), project({ cards: [card], briefs: [brief(fresh)] })]) {
    assert.match(overview(d), /Nothing is waiting for you/);
    assert.doesNotMatch(home(d), /ready for your approval/);
  }
  for (const part of ['Why', 'What it is', 'Done when']) assert.match(overview(project({ cards: [card], briefs: [brief(`## ${part}\n\nx\n`)] })), /ready for your approval/, part);
});

test('Home of a starting project says it can’t tell, and has no box when everything was read and nothing waits', () => {
  assert.match(home(project({ steps, problems: ['Unread.'] })), /Can’t tell if anything is waiting for you/);
  assert.doesNotMatch(home(project({ steps })), /waiting for you/i);
});

const doc = { path: 'docs/releases.md', url: 'https://example.test/r', title: 'Releases', text: '## Environments\n- `test`: x\n  - path: `p/`\n', branch: 'main' };
const ui = { ago: () => 'now' };

test('releases that could not be read: the tab says so, nothing says "rolled out" or "merged", and Home says it too', () => {
  const rel = releasesOf({ doc, repo: 'x/y', error: 'GitHub could not be read: timeout' });
  for (const [what, r] of [['history', rel], ['no environment', { ...rel, environments: [] }], ['the whole project', { doc: null, environments: [], error: 'No answer' }]]) {
    const html = releasesHtml(project(), r, ui);
    assert.match(html, /could not be read/, what);
    assert.doesNotMatch(html.replace(/<div class="md page">[^]*?<\/div>/, ''), /nothing is rolled out|Nothing has been merged|no environment|No document/i, what);
    assert.match(latestHtml(project(), r, ui), /<a href="#\/p\/releases">Releases could not be read<\/a>/, what);
  }
  assert.match(releasesHtml(project(), rel, ui), /Not read<\/span> What was merged under <code>p\/<\/code> is not known/);
  assert.match(home(project({ releases: rel })), /class="home-release"><a href="#\/p\/releases">Releases could not be read/);
});

test('a releases document too large to show does not claim there is no environment', () => {
  const rel = releasesOf({ doc: { ...doc, text: null }, repo: 'x/y' });
  assert.doesNotMatch(releasesHtml(project(), rel, ui), /nothing is rolled out/);
});

test('an empty look-back says that the look-back follows', () => {
  for (const lookback of ['', ' \n']) {
    assert.match(planLookbackHtml({ outcomes: [], lookback }, project()), /<h3>Look-back<\/h3><p class="muted">The look-back follows when the plan is done\.<\/p>$/);
  }
});

/** A copy of the board over a stand-in gh. `fails` says which question GitHub refuses: the history of the releases, their document, or everything. `none`: the repository has no such document. */
async function serve(t, fails, { none = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-releases-'));
  let server;
  t.after(async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      const gone = new Promise((resolve) => server.once('exit', resolve));
      server.kill();
      await gone;
    }
    await removeTempDir(dir);
  });
  for (const f of ['team', 'team.mjs', 'server.mjs', 'src', 'public']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
  const issues = { data: { viewer: WHO, repository: { isPrivate: true, issues: page([{ number: 2, title: 'A-1 · One', url: 'https://example.test/2', state: 'OPEN', stateReason: null, body: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', closedAt: null, labels: { nodes: [] }, subIssues: { nodes: [] }, author: WHO }]) } } };
  const prs = { data: { repository: { pullRequests: page([{ number: 5, title: 'A-1 · One', url: 'https://example.test/pull/5', state: 'OPEN', isDraft: true, body: 'Closes #2', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', mergedAt: null, mergeable: 'MERGEABLE', baseRefName: 'main', headRefName: 'a-1', headRefOid: 'a'.repeat(40), mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, closingIssuesReferences: { nodes: [{ number: 2, repository: { nameWithOwner: 'x/y' } }] }, commits: { nodes: [] }, author: WHO, isCrossRepository: false, headRepositoryOwner: WHO }]) } } };
  const blob = (text) => ({ oid: 'o', byteSize: text.length, isBinary: false, isTruncated: false, text });
  const documents = { data: { repository: { defaultBranchRef: { name: 'main' }, adr: null, design: null, security: blob('# Security\n') } } };
  const releases = { data: { repository: { defaultBranchRef: { name: 'main' }, releases: none ? null : blob(doc.text) } } };
  await mkdir(join(dir, 'bin'));
  await mkdir(join(dir, 'sessions'));
  await writeFile(join(dir, 'sessions', 'local_x.json'), '{}');
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  const answers = [['issues(first', issues], ['pullRequests(first', prs], ...(fails === 'document' ? [] : [['releases:object', releases]]), ['adr:object', documents]];
  await writeFile(join(dir, 'bin', 'gh'), `#!${process.execPath}\nconst q = process.argv.slice(2).find((x) => x.startsWith('query=')) ?? '';\nconst hit = ${JSON.stringify(answers)}.find(([part]) => q.includes(part));\nif (hit && ${JSON.stringify(fails)} !== 'all') console.log(JSON.stringify(hit[1]));\nelse { console.error('gh: timeout'); process.exit(1); }\n`);
  await chmod(join(dir, 'bin', 'gh'), 0o755);
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'P', code: 'P1AB', repo: 'x/y', dir: `${dir}/code` }] }));
  const env = { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, AGENT_BOARD_SESSIONS: join(dir, 'sessions') };
  const started = await startServer({ cwd: dir, env });
  server = started.server;
  const { port } = started;
  return (await fetch(`http://127.0.0.1:${port}/api/projects/p`)).json();
}

test('when reading the releases fails, the tickets, pull requests and documents are still in the answer of the server', { timeout: 30_000 }, async (t) => {
  const d = await serve(t, 'history');
  assert.match(d.releases.error, /GitHub could not be read/);
  assert.equal(d.cards.find((c) => c.number === 2)?.pr?.number, 5);
  assert.deepEqual(d.docs.map((x) => x.id), ['security']);
});

test('when only the releases document can’t be read, the tab and Home say so; without the document there is no tab', { timeout: 30_000 }, async (t) => {
  const d = await serve(t, 'document');
  assert.equal(d.releases?.doc, null);
  assert.match(releasesHtml(d, d.releases, ui), /could not be read\. GitHub could not be read: gh: timeout/);
  assert.match(home(d), /Releases could not be read/);
  assert.equal((await serve(t, 'history', { none: true })).releases, null);
});

test('when the project can’t be read at all, the server says the releases could not be read', { timeout: 30_000 }, async (t) => {
  const d = await serve(t, 'all');
  assert.equal(d.releases.doc, null);
  assert.equal(d.releases.error, d.problems[0]);
  assert.match(releasesHtml(d, d.releases, ui), /The releases could not be read/);
});
