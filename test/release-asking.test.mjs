// The look of each minute and the one question before an ask (AB-314): how often GitHub is asked. Everything is invented.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readBeforeAsk } from '../src/github.mjs';
import { createPauses } from '../src/pause.mjs';
import { createReleaseAsks } from '../src/release-asks.mjs';
import { createAsking, freshBase, questionOf } from '../src/release-asking.mjs';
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
const repo = 'example/shop';
const project = { id: 'p', repo };
const baseOf = (head, deployments, readAt = at(3, 6)) => ({
  releases: releasesOf({ doc, repo, history: { name: 'main', target: { oid: head, e0: { pageInfo: { hasNextPage: false }, nodes: [] } } } }),
  reports: { environments: { sandbox: deployments }, readAt, error: null },
  prs: [],
  main,
  unread: false,
});

/** A board with the switch on, and a GitHub whose head and deployments the test sets. `questions` counts what is asked. */
async function board(t, { head = sha('b') } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'release-asking-'));
  t.after(() => removeTempDir(root));
  let clock = at(1, 9);
  const now = () => new Date(clock);
  const pauses = createPauses({ root, demo: true, now });
  const switches = createReleaseSwitches({ root, demo: true, now });
  await switches.set('p', { environment: 'sandbox', on: true }, baseOf(head, []).releases.environments);
  clock = at(3, 6);
  const asks = createReleaseAsks({ root, demo: true, now });
  const github = { head, deployments: [done], fails: false };
  const questions = { fresh: 0, compare: 0 };
  let last = baseOf(head, [done]);
  const ports = {
    last: async () => last,
    fresh: async () => {
      questions.fresh++;
      if (github.fails) throw new Error('invented');
      return (last = baseOf(github.head, github.deployments, clock));
    },
    compare: async () => (questions.compare++, { status: 'ahead', shas: [github.head], total: 1 }),
    cards: async () => [],
  };
  const asking = createAsking({ switches, pauses, asks, ports, now: () => clock });
  /** The look of each minute, from one time to another. `meanwhile(minute)` changes GitHub. */
  const run = async (from, minutes, meanwhile = () => {}) => {
    for (let i = 0; i < minutes; i++) {
      clock = from + i * MINUTE;
      meanwhile(i);
      await asking.round(project);
    }
  };
  const ask = async () => (await asks.look('p')).environments.sandbox?.ask;
  const set = (when) => { clock = when; };
  return { asking, asks, github, questions, run, ask, set, pauses };
}

test('a quiet day with the switch on: one question at the daily moment, and no compare', async (t) => {
  const b = await board(t, { head: sha('a') });
  await b.run(at(3, 7, 1), 24 * 60 - 2);
  assert.deepEqual(b.questions, { fresh: 1, compare: 0 });
  assert.equal(await b.ask(), undefined);
});

test('one release of ten minutes: one question before the ask, one a minute while it is on its way, one compare', async (t) => {
  const b = await board(t);
  await b.run(at(3, 7), 60, (i) => {
    if (i === 2) b.github.deployments = [done, deployment(2, sha('b'), ['IN_PROGRESS', iso(3, 7, 2)])];
    if (i === 10) b.github.deployments = [done, deployment(2, sha('b'), ['IN_PROGRESS', iso(3, 7, 2)], ['SUCCESS', iso(3, 7, 10)])];
  });
  assert.deepEqual([(await b.ask()).by, (await b.ask()).commit], ['daily', sha('b')]);
  assert.deepEqual(b.questions, { fresh: 11, compare: 1 });
});

test('one that goes quiet, and one that never begins, are not asked about for ever', async (t) => {
  const quiet = await board(t);
  await quiet.run(at(3, 7), 120, (i) => {
    if (i === 2) quiet.github.deployments = [done, deployment(2, sha('b'), ['IN_PROGRESS', iso(3, 7, 2)])];
  });
  assert.ok(quiet.questions.fresh >= 30 && quiet.questions.fresh <= 35, `${quiet.questions.fresh}`);
  const never = await board(t);
  await never.run(at(3, 7), 120);
  assert.ok(never.questions.fresh >= 10 && never.questions.fresh <= 12, `${never.questions.fresh}`);
});

test('GitHub that can’t be read holds the daily moment and is asked again; on pause nothing is asked', async (t) => {
  const b = await board(t);
  b.github.fails = true;
  await b.run(at(3, 7), 3);
  assert.equal(await b.ask(), undefined);
  b.github.fails = false;
  await b.run(at(3, 7, 3), 1);
  assert.equal((await b.ask()).by, 'daily');
  const paused = await board(t);
  await paused.pauses.set('p', true);
  await paused.run(at(3, 7), 30);
  assert.deepEqual(paused.questions, { fresh: 0, compare: 0 });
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
  const gh = await fakeGitHub({ head: sha('c'), history: [node], deployments: [done], main: [{ at: iso(2, 7), runs: [{ name: 'test', conclusion: 'SUCCESS', status: 'COMPLETED', detailsUrl: null, startedAt: iso(2, 7), completedAt: iso(2, 7), checkSuite: { workflowRun: { event: 'push', workflow: { name: 'test' } } } }] }] });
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
});
