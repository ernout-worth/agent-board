// The look of each minute and the one question before an ask (AB-314): how often GitHub is asked. Everything is invented.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createMemory } from '../src/github-memory.mjs';
import { readBeforeAsk, readCompare } from '../src/github.mjs';
import { createPauses } from '../src/pause.mjs';
import { createReleaseAsks } from '../src/release-asks.mjs';
import { createAsking, factsOf, freshBase, questionOf } from '../src/release-asking.mjs';
import { createReleaseSwitches } from '../src/release-switches.mjs';
import { releasesOf } from '../src/releases.mjs';
import { fakeGitHub } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const MINUTE = 60_000;
const at = (day, h, m = 0) => new Date(2026, 4, day, h, m).getTime();
const iso = (day, h, m = 0) => new Date(at(day, h, m)).toISOString();
const sha = (c) => c.repeat(40);
const doc = { path: 'docs/releases.md', url: 'https://example.test/releases', title: 'Releases', text: '# Releases\n\n## Environments\n- `sandbox`: trying\n  - path: `env/sandbox/`\n  - kind: sandbox\n  - reports: deployments\n  - takes: 30 minutes\n' };
const main = { name: 'main', at: iso(1, 7), checks: [], came: false, last: null, usual: [], complete: true, mergedAt: null };
const deployment = (databaseId, commitOid, ...said) => {
  const words = said.map(([state, createdAt]) => ({ state, createdAt, description: null, logUrl: null }));
  return { databaseId, createdAt: words[0].createdAt, commitOid, description: null, environment: 'sandbox', statuses: { nodes: words }, latestStatus: words.at(-1) };
};
const done = deployment(1, sha('a'), ['SUCCESS', iso(1, 7)]);
const passed = { name: 'test', conclusion: 'SUCCESS', status: 'COMPLETED', detailsUrl: null, startedAt: iso(1, 7), completedAt: iso(1, 7), checkSuite: { workflowRun: { event: 'push', workflow: { name: 'test' } } } };
let boards = 0;
const repo = 'example/shop';
const project = { id: 'p', repo };
const baseOf = (head, deployments, { readAt = at(3, 6), text = doc.text } = {}) => ({
  releases: releasesOf({ doc: { ...doc, text }, repo, history: { name: 'main', target: { oid: head, e0: { pageInfo: { hasNextPage: false }, nodes: [] } } } }),
  reports: { environments: { sandbox: deployments }, readAt, error: null },
  prs: [],
  main,
  unread: false,
});

/**
 * A board with the switch on, and the fake GitHub, whose head and deployments the test sets. The one question and the
 * compare are the board's own; `questions` counts the calls GitHub got, and `fails` makes the reading fail.
 */
async function board(t, { head = sha('b'), unwritable = false, text = doc.text, notes, ...start } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'release-asking-'));
  t.after(() => removeTempDir(root));
  let clock = at(1, 9);
  const now = () => new Date(clock);
  const pauses = createPauses({ root, demo: true, now });
  const switches = createReleaseSwitches({ root, demo: true, now });
  await switches.set('p', { environment: 'sandbox', on: true }, baseOf(head, []).releases.environments);
  clock = at(3, 6);
  const asks = createReleaseAsks({ root, demo: true, now });
  const { change } = asks;
  const repair = () => (asks.change = change);
  if (unwritable) asks.change = async () => { throw Object.assign(new Error('invented'), { code: 'EACCES' }); };
  // A name of its own for each board: a compare is kept by repository and commits.
  const repo = `example/shop${++boards}`;
  const gh = await fakeGitHub({ head, releases: text, deployments: [done], main: [{ at: iso(1, 7), runs: [passed] }], compare: { status: 'ahead', total: 1, shas: [sha('b')] }, ...start });
  const path = process.env.PATH;
  process.env.PATH = gh.path;
  t.after(() => ((process.env.PATH = path), removeTempDir(gh.bin)));
  const github = { fails: false, set: (more) => gh.set(more) };
  let last = baseOf(head, [done], { text });
  const ports = {
    last: async () => last,
    fresh: async (project, base) => {
      if (github.fails) throw new Error('invented');
      return (last = freshBase(repo, base, await readBeforeAsk(repo, undefined, questionOf(base)), clock));
    },
    compare: (project, from, to) => readCompare(repo, from, to),
    cards: async () => [],
    ...(notes && { notes: async () => notes }),
  };
  const asking = createAsking({ switches, pauses, asks, ports, now: () => clock });
  /** The look of each minute, from one time to another. `meanwhile(minute)` changes GitHub. */
  const run = async (from, minutes, meanwhile = () => {}) => {
    for (let i = 0; i < minutes; i++) {
      clock = from + i * MINUTE;
      await meanwhile(i);
      await asking.round(project);
    }
  };
  const ask = async () => (await asks.look('p')).environments.sandbox?.ask;
  const set = (when) => { clock = when; };
  const questions = async () => {
    const lines = (await gh.calls()).map((c) => c.a.join(' '));
    const count = { asked: lines.filter((l) => l.startsWith('api graphql')).length, compare: lines.filter((l) => l.includes('/compare/')).length };
    assert.equal(lines.length, count.asked + count.compare, 'nothing else went to GitHub');
    assert.doesNotMatch(lines.join(' '), /\bmutation\b|--method|pulls\/\d+\/merge|pr merge/);
    return count;
  };
  const moment = async () => (await asks.look('p')).environments.sandbox?.moment;
  /** The card of the environment, with the switch on. */
  const card = async (base) => (await asking.onPage(project, { environments: [{ name: 'sandbox', auto: { on: true, at: '07:00', waits: 0 } }] }, base)).environments[0];
  const before = (more) => (last = { ...last, ...more });
  return { asking, asks, github, questions, run, ask, set, pauses, switches, moment, card, before, repair };
}

test('a quiet day with the switch on: one question at the daily moment, and no compare', async (t) => {
  const b = await board(t, { head: sha('a') });
  await b.run(at(3, 7, 1), 24 * 60 - 2);
  assert.deepEqual(await b.questions(), { asked: 1, compare: 0 });
  assert.equal(await b.ask(), undefined);
});

test('one release of ten minutes: one question before the ask, one a minute while it is on its way, one compare', async (t) => {
  const b = await board(t);
  const going = ['IN_PROGRESS', iso(3, 7, 2)];
  await b.run(at(3, 7), 60, async (i) => {
    if (i === 2) await b.github.set({ deployments: [done, deployment(2, sha('b'), going)] });
    if (i === 10) await b.github.set({ deployments: [done, deployment(2, sha('b'), going, ['SUCCESS', iso(3, 7, 10)])] });
  });
  assert.deepEqual([(await b.ask()).by, (await b.ask()).commit], ['daily', sha('b')]);
  assert.deepEqual(await b.questions(), { asked: 11, compare: 1 });
});

test('one that goes quiet, and one that never begins, are not asked about for ever', async (t) => {
  const quiet = await board(t);
  await quiet.run(at(3, 7), 120, async (i) => {
    if (i === 2) await quiet.github.set({ deployments: [done, deployment(2, sha('b'), ['IN_PROGRESS', iso(3, 7, 2)])] });
  });
  assert.deepEqual(await quiet.questions(), { asked: 34, compare: 1 });
  const never = await board(t);
  await never.run(at(3, 7), 120);
  assert.deepEqual(await never.questions(), { asked: 10, compare: 1 });
});

test('GitHub that can’t be read holds the daily moment and is asked again; on pause nothing is asked', async (t) => {
  const b = await board(t);
  b.github.fails = true;
  await b.run(at(3, 7), 3);
  assert.deepEqual(await b.questions(), { asked: 0, compare: 0 });
  assert.equal(await b.ask(), undefined);
  b.github.fails = false;
  await b.run(at(3, 7, 3), 1);
  assert.equal((await b.ask()).by, 'daily');
  const paused = await board(t);
  await paused.pauses.set('p', true);
  await paused.run(at(3, 7), 30);
  assert.deepEqual(await paused.questions(), { asked: 0, compare: 0 });
});

test('“Release now” reads again first, and says why not', async (t) => {
  const b = await board(t);
  b.set(at(3, 12));
  b.github.fails = true;
  await assert.rejects(b.asking.releaseNow(project, { environment: 'sandbox' }), /GitHub could not say enough/);
  b.github.fails = false;
  assert.equal(await b.asking.releaseNow(project, { environment: 'sandbox' }), 'A release of sandbox is asked. The lead picks it up.');
  await assert.rejects(b.asking.releaseNow(project, { environment: 'sandbox' }), /One release at a time/);
  await assert.rejects(b.asking.releaseNow(project, {}), /has not read this environment/);
  await assert.rejects(b.asking.releaseNow(project, { environment: 'elsewhere' }), /has not read this environment/);
});

test('the one question before an ask: one call that only reads, with the checks, the paths and the deployments', async (t) => {
  const node = { oid: sha('c'), committedDate: iso(2, 7), messageHeadline: 'Add a thing', associatedPullRequests: { nodes: [{ number: 5, title: 'Add a thing', url: 'https://example.test/5', body: '', state: 'MERGED', mergedAt: iso(2, 7), mergeCommit: { oid: sha('c') } }] } };
  const gh = await fakeGitHub({ head: sha('c'), history: [node], deployments: [done], releases: doc.text, main: [{ at: iso(2, 7), runs: [{ name: 'test', conclusion: 'SUCCESS', status: 'COMPLETED', detailsUrl: null, startedAt: iso(2, 7), completedAt: iso(2, 7), checkSuite: { workflowRun: { event: 'push', workflow: { name: 'test' } } } }] }] });
  const path = process.env.PATH;
  process.env.PATH = gh.path;
  t.after(() => ((process.env.PATH = path), removeTempDir(gh.bin)));
  const before = baseOf(sha('a'), []);
  const got = await readBeforeAsk(repo, undefined, questionOf(before));
  const calls = await gh.calls();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].a.slice(0, 2), ['api', 'graphql'], 'a question, not a change');
  assert.doesNotMatch(JSON.stringify(calls), /mutation/);
  const fresh = freshBase(repo, before, got, at(3, 7));
  assert.deepEqual([fresh.releases.head, fresh.releases.environments[0].rows.length, fresh.prs.map((p) => [p.number, p.state])], [sha('c'), 1, [[5, 'MERGED']]]);
  assert.deepEqual([fresh.reports.environments.sandbox.map((d) => d.databaseId), fresh.main.checks.map((c) => c.name)], [[1], ['test']]);
  assert.equal(fresh.unread, false);
  // Still open in the list of before: it is merged, and keeps what only the list says of it.
  const listed = freshBase(repo, { ...before, prs: [{ number: 5, state: 'OPEN', closingIssues: [7] }] }, got, at(3, 7));
  assert.deepEqual(listed.prs.map((p) => [p.state, p.mergeCommit?.oid, p.closingIssues]), [['MERGED', sha('c'), [7]]]);
  // Another document than the question went by, or none: it holds.
  for (const other of [{ text: `${doc.text} ` }, null]) assert.equal(freshBase(repo, before, { ...got, doc: other }, at(3, 7)).unread, true);
});

test('after the board’s own question a compare of the release before says nothing of a new one', async (t) => {
  const gh = await fakeGitHub({ head: sha('c'), releases: doc.text, deployments: [done] });
  const path = process.env.PATH;
  process.env.PATH = gh.path;
  t.after(() => ((process.env.PATH = path), removeTempDir(gh.bin)));
  const memory = createMemory();
  await memory.read(project);
  const known = await memory.read(project);
  known.releaseReports.compares = { sandbox: { pair: 'x...y', result: null } };
  assert.deepEqual(Object.keys(memory.reported(project, ['sandbox'], { sandbox: [done] }).compares), ['sandbox']);
  const newer = deployment(2, sha('c'), ['IN_PROGRESS', iso(3, 7)]);
  assert.deepEqual(memory.reported(project, ['sandbox'], { sandbox: [done, newer] }).compares, {});
});

test('the card says nothing of an ask before anything is read', async (t) => {
  const b = await board(t);
  b.set(at(3, 12));
  await b.asking.releaseNow(project, { environment: 'sandbox' });
  const releases = { environments: [{ name: 'sandbox', auto: { on: true, at: '07:00', waits: 0 } }] };
  const card = async (base) => (await b.asking.onPage(project, releases, base)).environments[0];
  assert.equal((await card(baseOf(sha('b'), [done]))).ask.record.by, 'you');
  assert.deepEqual([(await card(null)).ask, (await card(null)).byNow.hold], [undefined, 'news-unknown']);
});

test('a file of asks that can’t be written says so to the click, and is not asked about every minute', async (t) => {
  const b = await board(t, { unwritable: true });
  b.set(at(3, 12));
  await assert.rejects(b.asking.releaseNow(project, { environment: 'sandbox' }), /could not write it down \(EACCES\), so nothing was asked/);
  const base = baseOf(sha('b'), [done]);
  assert.equal((await b.card(base)).byNow.unwritten, undefined, 'the click said it: not a second time on the card');
  await b.run(at(3, 12, 1), 25);
  // The click, and the daily moment at 12:10 and 12:20: the click's failure counts too.
  assert.equal((await b.questions()).asked, 3);
  assert.match((await b.card(base)).byNow.unwritten, /could not write it down \(EACCES\)/);
  // The words go when the next try is due, also when nothing tries.
  b.set(at(3, 12, 30));
  assert.equal((await b.card(base)).byNow.unwritten, undefined);
});

test('after a write that goes well the words about the file of asks are gone at once', async (t) => {
  const b = await board(t, { unwritable: true });
  await b.run(at(3, 7), 1);
  const base = baseOf(sha('b'), [done]);
  assert.match((await b.card(base)).byNow.unwritten, /EACCES/);
  b.repair();
  await b.asking.releaseNow(project, { environment: 'sandbox' });
  assert.equal((await b.card(base)).byNow.unwritten, undefined);
});

test('only the release itself is new: the daily moment asks nothing, as a build and as a commit under the path', async (t) => {
  // A pull request with `Built from:`.
  const built = await board(t);
  built.before({ prs: [{ number: 5, state: 'MERGED', body: `Built from: ${sha('a')}`, mergeCommit: { oid: sha('b') } }] });
  await built.run(at(3, 7), 1);
  assert.deepEqual([(await built.moment()).result, (await built.moment()).why, await built.ask()], ['held', 'nothing', undefined]);
  // A commit without a pull request that stands under the path.
  const node = { oid: sha('b'), committedDate: iso(2, 7), messageHeadline: 'Release', associatedPullRequests: { nodes: [] } };
  const committed = await board(t, { history: [node] });
  await committed.run(at(3, 7), 1);
  assert.deepEqual([(await committed.moment()).result, (await committed.moment()).why, await committed.ask()], ['held', 'nothing', undefined]);
});

test('a release of 45 minutes that may take 90 still goes on: “Release now” asks nothing', async (t) => {
  const text = doc.text.replace('takes: 30 minutes', 'takes: 90 minutes');
  const b = await board(t, { text });
  await b.github.set({ deployments: [done, deployment(2, sha('b'), ['IN_PROGRESS', iso(3, 11, 15)])] });
  b.set(at(3, 12));
  await assert.rejects(b.asking.releaseNow(project, { environment: 'sandbox' }), /One release at a time/);
});

test('the card after a failed release, with an ask that has not begun, and with a moment that was held', async (t) => {
  const failed = await board(t);
  failed.set(at(3, 12));
  const after = (await failed.card(baseOf(sha('b'), [done, deployment(2, sha('b'), ['FAILURE', iso(3, 11)])], { readAt: at(3, 12) }))).byNow;
  assert.deepEqual([after.hold, after.stands], [null, 'failed'], 'your click still asks');
  const waiting = await board(t);
  waiting.set(at(3, 12));
  await waiting.asking.releaseNow(project, { environment: 'sandbox' });
  waiting.set(at(3, 12, 20));
  const late = (await waiting.card(baseOf(sha('b'), [done]))).byNow;
  assert.deepEqual([late.again, late.hold], [true, null]);
  const held = await board(t, { head: sha('a') });
  await held.run(at(3, 7), 1);
  assert.equal((await held.card(baseOf(sha('a'), [done]))).byNow.moment?.why, 'nothing');
  held.asks.look = async () => ({ environments: {}, notice: 'invented' });
  assert.equal((await held.card(baseOf(sha('a'), [done]))).byNow.notice, 'invented');
});

test('tests that never end: one question a minute for two hours, and one compare', async (t) => {
  const running = { ...passed, status: 'IN_PROGRESS', conclusion: null, completedAt: null };
  const b = await board(t, { main: [{ at: iso(3, 6, 59), runs: [running] }] });
  await b.run(at(3, 7), 300);
  assert.deepEqual(await b.questions(), { asked: 121, compare: 1 });
  assert.equal(await b.ask(), undefined);
});

test('what could not be read is not known: not the document, the builds, the reports or the checks', () => {
  const base = baseOf(sha('b'), [done]);
  const of = (more) => factsOf({ ...base, ...more }, 'sandbox', at(3, 7));
  assert.deepEqual([of({}).unread, of({}).environments.length, of({}).deployments.length, of({}).checks], [false, 1, 1, 'none']);
  for (const more of [{ unread: true }, { releases: { ...base.releases, error: 'no answer' } }, { reports: { ...base.reports, error: 'no answer' } }]) {
    const facts = of(more);
    assert.deepEqual([facts.unread, facts.environments, facts.rows], [true, null, undefined], Object.keys(more)[0]);
  }
  assert.equal(of({ reports: { ...base.reports, readAt: null } }).deployments, undefined, 'never read');
  assert.equal(of({ main: null }).checks, 'unknown');
  const red = { ...main, checks: [{ name: 'test', source: 'test', result: 'FAILURE' }] };
  assert.equal(of({ main: red }).checks, 'fail');
});

test('without the head of the default branch nothing is known to be new', async (t) => {
  const b = await board(t);
  const releases = { environments: [{ name: 'sandbox', auto: { on: true, at: '07:00', waits: 0 } }] };
  const base = baseOf(sha('b'), [done]);
  const page = await b.asking.onPage(project, releases, { ...base, releases: { ...base.releases, head: null } });
  assert.equal(page.environments[0].byNow.hold, 'news-unknown');
});

test('a file of asks that can’t be read: the look asks GitHub nothing', async (t) => {
  const b = await board(t);
  b.asks.look = async () => ({ environments: {}, notice: 'invented' });
  await b.run(at(3, 7), 3);
  assert.deepEqual(await b.questions(), { asked: 0, compare: 0 });
});

test('on pause nothing is asked about an open ask, and the look withdraws it when its switch is off', async (t) => {
  const b = await board(t);
  b.set(at(3, 12));
  await b.asking.releaseNow(project, { environment: 'sandbox' });
  await b.pauses.set('p', true);
  await b.run(at(3, 12, 1), 3);
  assert.equal((await b.questions()).asked, 1);
  await b.switches.set('p', { environment: 'sandbox', on: false }, baseOf(sha('b'), []).releases.environments);
  await b.run(at(3, 12, 5), 1);
  assert.ok((await b.ask()).withdrawn);
});

test('the card and the click get what the lead wrote: the note on its ask, and a warning until a release is done', async (t) => {
  const notes = { environments: {}, notice: null };
  const b = await board(t, { notes });
  await b.asking.releaseNow(project, { environment: 'sandbox' });
  const base = () => baseOf(sha('b'), [done]);
  notes.environments.sandbox = { note: { n: 1, text: 'The build job fails.', at: iso(3, 6, 10) }, warn: { text: 'Orders are emptied.', at: iso(3, 6, 10) } };
  b.set(at(3, 7));
  let card = await b.card(base());
  assert.deepEqual([card.ask.record.note, card.byNow.noted, card.byNow.hold, card.byNow.warn], ['The build job fails.', true, 'busy', 'Orders are emptied.']);
  await assert.rejects(b.asking.releaseNow(project, { environment: 'sandbox' }), /One release at a time/);
  notes.environments.sandbox.note.n = 9;
  card = await b.card(base());
  assert.deepEqual([card.ask.record.note, card.byNow.noted], [undefined, false], 'a note about another ask');
  // A release that was done before the warning leaves it; one after it takes it away.
  card = await b.card(baseOf(sha('b'), [deployment(3, sha('b'), ['SUCCESS', iso(3, 6, 20)]), done], { readAt: at(3, 7) }));
  assert.equal(card.byNow.warn, undefined);
  notes.notice = 'The notes can’t be read.';
  assert.equal((await b.card(base())).byNow.unreadNotes, 'The notes can’t be read.');
});

test('a board without a file of notes shows none of it', async (t) => {
  const b = await board(t);
  await b.asking.releaseNow(project, { environment: 'sandbox' });
  const { byNow } = await b.card(baseOf(sha('b'), [done]));
  assert.deepEqual([byNow.noted, byNow.warn, byNow.unreadNotes], [false, undefined, undefined]);
});
