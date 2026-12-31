// What the board asks GitHub about a check and about its limit (AB-297). Each test reads through the question of the board,
// from a stand-in that gives only what was asked, and looks at what the board does with the answer. Everything is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mainBlock } from '../src/actions.mjs';
import { checksState, checksWaitOf } from '../src/board.mjs';
import { limitLow, readPull, readRepo } from '../src/github.mjs';
import { statusText } from '../src/team.mjs';
import { checkRun, fakeGitHub, pull, status } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

// Just enough of a page to draw the panel of a ticket.
const element = () => ({ addEventListener() {}, classList: { toggle() {} }, querySelector: () => null, querySelectorAll: () => [] });
globalThis.document = { getElementById: element, activeElement: null };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.location = { hash: '' };
const { state } = await import('../public/shared.js');
const { ticketHtml } = await import('../public/ticket.js');

const NOW = Date.parse('2026-05-04T12:00:00Z');
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
const run = (name, conclusion, minutes, more = {}) => checkRun(name, conclusion, { at: ago(minutes), ...more });
/** The same check run, by a workflow of another name. */
const of = (workflow, check) => ({ ...check, checkSuite: { workflowRun: { ...check.checkSuite.workflowRun, workflow: { name: workflow } } } });

// A test may put more than one stand-in in place: each clean-up goes back to the PATH of before all of them.
const PATH = process.env.PATH;

/** A stand-in for GitHub as the only `gh`, for as long as the test lasts. */
async function github(t, start) {
  const fake = await fakeGitHub(start);
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = PATH;
    await removeTempDir(fake.bin);
  });
}

/** What the board reads of one pull request whose newest commit has `checks`. */
async function readChecks(t, checks) {
  const commit = { committedDate: ago(1), statusCheckRollup: { contexts: { pageInfo: { hasNextPage: false }, nodes: checks } } };
  await github(t, { prs: [pull(5, { commits: { nodes: [{ commit }] } })] });
  return (await readPull('o/r', undefined, 5)).pr;
}

/** What the board reads of the main branch with these commits, newest first. */
async function readMain(t, ...commits) {
  await github(t, { prs: [pull(5)], main: commits });
  return (await readPull('o/r', undefined, 5)).main;
}

/** The lines of the panel of the ticket that name a check. */
function panelChecks(pr) {
  const card = { id: 'issue-1', number: 1, key: 'A-1', name: 'One', column: 'building', pr: { ...pr, checksState: checksState(pr.checks) }, sessions: [], reviewers: [], securitySessions: [], otherPrs: [], dependsOn: [], waitsOn: [], unblocks: [], reviewAnswers: [], outcomes: [], body: '', mergeBlocks: [] };
  state.data = { project: { id: 'p', name: 'Invented' }, columns: [{ id: 'building', title: 'Building' }], cards: [card], answers: [], sessions: { available: true } };
  const html = ticketHtml(card, state.data, { project: 'p', view: 'board', item: card.id });
  return pr.checks.map(({ name }) => html.match(new RegExp(`<p>(?:<a [^>]*>)?${name}(?:</a>)?:[^<]*</p>`))?.[0]);
}

test('a check that has no conclusion yet is shown as what it is doing, not as "undefined"', async (t) => {
  const pr = await readChecks(t, [run('build', null, 5), { ...run('lint', null, 5), status: 'QUEUED' }]);
  const [build, lint] = panelChecks(pr);
  assert.match(build, /: in progress<\/p>$/, 'the panel says that the check runs');
  assert.match(lint, /: queued<\/p>$/, 'the panel says that the check waits');
});

test('of a check of a pull request that ran again the newest run counts, in whatever order GitHub gives them', async (t) => {
  const pr = await readChecks(t, [run('build', 'SUCCESS', 10), run('build', 'FAILURE', 50)]);
  assert.equal(checksState(pr.checks), 'pass', 'the board must not call a check failed that passed the second time');
});

test('a check of a pull request that runs for hours says since when, and then asks for you', async (t) => {
  const pr = await readChecks(t, [run('build', null, 4 * 60)]);
  assert.deepEqual(checksWaitOf(pr, { now: NOW }), { over: true, text: 'The checks are still running, after 4 hours.' }, 'the board counts from the start of the check, not from the commit');
});

test('of a check of the main branch that ran again the newest run counts', async (t) => {
  const main = await readMain(t, { at: ago(60), runs: [run('build', 'SUCCESS', 10), run('build', 'FAILURE', 50)] });
  assert.equal(mainBlock(main, NOW), null, 'the board must not hold every merge for a check that passed the second time');
});

test('a failing check of a pull request is not hidden by one with the same name of another workflow', async (t) => {
  const pr = await readChecks(t, [run('build', 'FAILURE', 50), of('Pages', run('build', 'SUCCESS', 10))]);
  assert.equal(checksState(pr.checks), 'fail', 'the board must not call the checks passed while one of another workflow fails');
});

test('a failing check of the main branch is not hidden by one with the same name of another workflow', async (t) => {
  const main = await readMain(t, { at: ago(60), runs: [run('build', 'FAILURE', 50), of('Pages', run('build', 'SUCCESS', 10))] });
  assert.equal(mainBlock(main, NOW)?.id, 'main-fails', 'the board must not merge on a main branch with a failing check');
});

test('a failing check of a pull request is not hidden by the same workflow run for another reason', async (t) => {
  const pr = await readChecks(t, [run('build', 'FAILURE', 50, { event: 'push' }), run('build', 'SUCCESS', 10, { event: 'pull_request' })]);
  assert.equal(checksState(pr.checks), 'fail', 'the board must not call the checks passed while the run for the push fails');
});

test('a run by the clock on an earlier commit of the main branch holds no merge', async (t) => {
  const main = await readMain(t,
    { at: ago(60), runs: [run('test', 'SUCCESS', 60)] },
    { at: ago(120), runs: [run('test', 'SUCCESS', 120), run('audit', 'FAILURE', 100, { event: 'schedule' })] });
  assert.equal(mainBlock(main, NOW), null, 'the board must not wait on the newest commit for a check that only runs by the clock');
});

test('a commit status of a pull request is a link to click', async (t) => {
  const pr = await readChecks(t, [status('ci/build', 'FAILURE', { at: ago(5) })]);
  assert.match(panelChecks(pr)[0], /href="https:\/\/example\.test\/ci\/build"/, 'the panel links to what failed');
});

test('a failing commit status of the main branch is named with its link', async (t) => {
  const main = await readMain(t, { at: ago(60), runs: [status('ci/build', 'FAILURE', { at: ago(60) })] });
  const text = statusText({ name: 'Invented', cards: [], columns: [], main: mainBlock(main, NOW) });
  assert.match(text, /Repair that first: ci\/build \(https:\/\/example\.test\/ci\/build\)\./, '`status` says where to look');
});

test('with less than a tenth of the limit of GitHub left the board knows that it is almost used up', async (t) => {
  // An account of its own each time: what is left is kept for an account. Only the question itself is asked here, so
  // nothing else says what is left.
  for (const [remaining, low] of [[499, true], [501, false]]) {
    await github(t, { remaining });
    const account = `invented-${remaining}`;
    await readRepo('o/r', account);
    assert.equal(limitLow(account), low, `${remaining} of 5000 left: the board reads less often only when it is almost used up`);
  }
});
