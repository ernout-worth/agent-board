// With auto-merge on the board waits for the checks on the main branch (AB-249). GitHub is a stand-in; everything here is invented.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { autoMergeBlocks, mainBlock, mergeBlocks } from '../src/actions.mjs';
import { mainOf } from '../src/github.mjs';
import { statusText } from '../src/team.mjs';
import { run as exec, ready, reasons, rounds, running, SHA, until } from './auto-merge-board.mjs';
import { click } from './board-on-fake.mjs';
import { checkRun, status } from './fake-gh.mjs';

const NOW = Date.parse('2026-05-04T12:00:00Z');
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
const commit = (minutes, runs = [], older = null, more = {}) => ({ committedDate: ago(minutes), statusCheckRollup: runs.length ? { contexts: { pageInfo: { hasNextPage: false }, nodes: runs, ...more } } : null, parents: { nodes: older ? [older] : [] } });
const checkOf = (name, conclusion, minutes = 60, more = {}) => checkRun(name, conclusion, { at: ago(minutes), ...more });
const says = (target, name = 'trunk') => mainBlock(mainOf({ name, target }), NOW);
const idOf = (target) => says(target)?.id ?? null;
const passed = commit(90, [checkOf('test', 'SUCCESS'), checkOf('lint', 'SUCCESS')]);

test('failed, running, not there yet and not readable each give their own reason, and passed gives none', () => {
  assert.equal(says(commit(60, [checkOf('test', 'SUCCESS')], passed)), null);
  const failed = says(commit(60, [checkOf('test', 'FAILURE'), checkOf('lint', null)], passed));
  assert.deepEqual([failed.id, failed.text, failed.failing.map((c) => c.name)], ['main-fails', 'A check on trunk fails. The board merges nothing until that is repaired.', ['test']]);
  const busy = { id: 'main-running', text: 'The checks on trunk are still running.' };
  assert.deepEqual(says(commit(60, [checkOf('test', 'SUCCESS'), checkOf('lint', null)], passed)), busy);
  assert.deepEqual(says(commit(1, [], passed)), busy, 'no check is there yet');
  const unread = { id: 'main-unread', text: "The board can't see whether the checks on trunk pass." };
  assert.deepEqual(says(commit(60, [], passed)), unread, 'no check ever came');
  assert.deepEqual(says(commit(60, [checkOf('test', 'SUCCESS')], null, { pageInfo: { hasNextPage: true } })), unread, 'there are more than it reads');
  for (const nothing of [null, undefined, {}]) assert.deepEqual(says(nothing), { ...unread, text: "The board can't see whether the checks on the main branch pass." });
  // One that fails counts, also when not all can be seen.
  assert.equal(idOf(commit(60, [checkOf('test', 'FAILURE')], null, { pageInfo: { hasNextPage: true } })), 'main-fails');
});

test('of a check that ran again the newest run counts, and one of another workflow with the same name is another check', () => {
  const other = (check) => ({ ...check, checkSuite: { workflowRun: { event: 'push', workflow: { name: 'Pages' } } } });
  assert.equal(idOf(commit(60, [checkOf('test', 'SUCCESS', 10), checkOf('test', 'FAILURE', 50)])), null, 'it passed the second time');
  assert.equal(idOf(commit(60, [checkOf('test', 'FAILURE', 10), checkOf('test', 'SUCCESS', 50)])), 'main-fails', 'it failed the second time');
  assert.equal(idOf(commit(60, [checkOf('test', 'SUCCESS', 10), other(checkOf('test', 'FAILURE', 50))])), 'main-fails');
});

test('a commit status counts as a check run does, on the newest commit and on those before it', () => {
  const before = commit(90, [status('ci/build', 'SUCCESS')]);
  for (const [state, id] of [['SUCCESS', null], ['PENDING', 'main-running'], ['EXPECTED', 'main-running'], ['FAILURE', 'main-fails'], ['ERROR', 'main-fails']]) assert.equal(idOf(commit(60, [status('ci/build', state)], before)), id, state);
  assert.equal(idOf(commit(1, [], before)), 'main-running');
  // Both kinds next to each other.
  assert.equal(idOf(commit(60, [checkOf('test', 'SUCCESS'), status('ci/build', 'PENDING')], before)), 'main-running');
});

test('a main branch that never has checks holds nothing, also right after a merge', () => {
  assert.equal(says(commit(1, [], commit(5, [], commit(9)))), null);
  // What runs by the clock or by hand, or was skipped, is no check that a commit gets.
  for (const run of [checkOf('audit', 'SUCCESS', 60, { event: 'schedule' }), checkOf('audit', 'SUCCESS', 60, { event: 'workflow_dispatch' }), checkOf('deploy', 'SKIPPED')]) assert.equal(says(commit(1, [], commit(90, [run]))), null);
});

test('a check that earlier commits had is waited for a while when the others passed already', () => {
  assert.equal(idOf(commit(1, [checkOf('test', 'SUCCESS', 1)], passed)), 'main-running');
  // The first took half an hour, and the next one starts after it.
  assert.equal(idOf(commit(30, [checkOf('test', 'SUCCESS', 1)], passed)), 'main-running');
  assert.equal(idOf(commit(30, [checkOf('test', 'SUCCESS', 20)], passed)), null);
  // It is there, skipped: it will not come any more.
  assert.equal(idOf(commit(1, [checkOf('test', 'SUCCESS', 1), checkOf('lint', 'SKIPPED', 1)], passed)), null);
  // All were skipped, so nothing was tested.
  assert.equal(idOf(commit(60, [checkOf('test', 'SKIPPED'), checkOf('lint', 'SKIPPED')], passed)), 'main-unread');
  // The commit before had none either: the one before that tells.
  assert.equal(idOf(commit(1, [], commit(5, [], passed))), 'main-running');
});

test('a check that failed on an earlier commit still fails when the newest one skips it or does not get it', () => {
  const lint = checkOf('lint', 'SUCCESS', 50);
  const broken = commit(90, [checkOf('lint', 'SUCCESS'), checkOf('test', 'FAILURE')], passed);
  const missing = says(commit(60, [lint], broken));
  assert.deepEqual([missing.id, missing.text, missing.failing.map((c) => [c.name, c.url])], ['main-fails', 'A check on trunk fails. The board merges nothing until that is repaired.', [['test', 'https://example.test/test']]]);
  assert.equal(idOf(commit(60, [], broken)), 'main-fails', 'the newest one has no checks at all');
  // Skipped: it will not come any more, so that is known at once.
  assert.equal(idOf(commit(1, [checkOf('lint', 'SUCCESS', 1), checkOf('test', 'SKIPPED', 1)], broken)), 'main-fails');
  // Not there yet: it can still come and pass.
  assert.equal(idOf(commit(1, [checkOf('lint', 'SUCCESS', 1)], broken)), 'main-running');
  // Commits in between without it, or that skipped it, change nothing.
  assert.equal(idOf(commit(60, [lint], commit(70, [checkOf('test', 'SKIPPED')], commit(80, [], broken)))), 'main-fails');
  // Not all of the newest one can be seen: it may be among the rest.
  assert.equal(idOf(commit(60, [lint], broken, { pageInfo: { hasNextPage: true } })), 'main-unread');
  // One that still runs there has not passed either.
  assert.equal(idOf(commit(60, [lint], commit(90, [checkOf('lint', 'SUCCESS'), checkOf('test', null)]))), 'main-running');
});

test('the main branch is free again once that check passed on a newer commit', () => {
  const broken = commit(90, [checkOf('lint', 'SUCCESS'), checkOf('test', 'FAILURE')]);
  const repaired = commit(70, [checkOf('lint', 'SUCCESS'), checkOf('test', 'SUCCESS')], broken);
  assert.equal(idOf(repaired), null);
  assert.equal(idOf(commit(60, [checkOf('lint', 'SUCCESS')], repaired)), null, 'also when a later one does not get it');
  assert.equal(idOf(commit(60, [checkOf('lint', 'SUCCESS'), checkOf('test', 'SKIPPED')], repaired)), null);
});

test('a check that follows on another one, and one that GitHub starts by itself, are checks that a commit gets', () => {
  for (const event of ['workflow_run', 'dynamic']) assert.equal(idOf(commit(1, [], commit(90, [checkOf('after', 'SUCCESS', 60, { event })]))), 'main-running', event);
});

test('a check that ran by the clock does not stand in for those a commit should get', () => {
  const weekly = checkOf('audit', 'SUCCESS', 20, { event: 'schedule' });
  assert.equal(idOf(commit(60, [weekly], passed)), 'main-unread');
  assert.equal(idOf(commit(60, [weekly, checkOf('test', 'SUCCESS')], passed)), null);
  // One that fails holds all the same.
  assert.equal(idOf(commit(60, [checkOf('audit', 'FAILURE', 20, { event: 'schedule' })], passed)), 'main-fails');
});

test('when GitHub is a moment behind after a merge, the commit from before it does not count as passed', () => {
  const at = (minutes, target = passed) => mainBlock({ ...mainOf({ name: 'trunk', target }), mergedAt: ago(minutes) }, NOW)?.id ?? null;
  assert.equal(at(1), 'main-running');
  assert.equal(at(1, commit(1, [checkOf('test', 'SUCCESS', 0), checkOf('lint', 'SUCCESS', 0)], passed)), null, 'it is that merge');
  // The branch was set back later, or the newest commit was made elsewhere before: no waiting for ever.
  assert.equal(at(30), null);
  assert.equal(at(1, commit(60)), null, 'never any checks');
});

test('none of these reasons stops the button', () => {
  const pr = { number: 5, state: 'OPEN', headSha: 'a', checks: [{ name: 'test', result: 'SUCCESS' }], mergeable: 'MERGEABLE' };
  const card = { pr, report: { headSha: 'a', findings: [] }, column: 'review' };
  for (const target of [commit(60, [checkOf('test', 'FAILURE')]), commit(60, [checkOf('test', null)]), null]) {
    const main = says(target);
    assert.ok(autoMergeBlocks(card, { main }).some((b) => b.id === main.id && b.text === main.text));
    assert.deepEqual(mergeBlocks(pr, card.report), []);
  }
});

test('`status` names a failing main branch at the very top, says when it can’t be seen, and nothing when it passes', () => {
  const text = (target) => statusText({ name: 'Invented', cards: [], columns: [], main: says(target) });
  assert.equal(text(commit(60, [checkOf('test', 'FAILURE')])).split('\n')[0], 'A check on trunk fails. The board merges nothing until that is repaired. Repair that first: test (https://example.test/test).');
  assert.equal(text(null).split('\n')[0], "The board can't see whether the checks on the main branch pass.");
  for (const fine of [passed, commit(60, [checkOf('test', null)]), commit(1)]) assert.equal(text(fine).split('\n')[0], '# Invented');
});

/* ---------- the server and the command, on a copy ---------- */
const green = [checkRun('test', 'SUCCESS')];
const merged = (b, n) => until(async () => (await b.tried(n))?.result === 'merged', `the merge of ${n}`);

test('right after a merge of the board nothing merges until the check on that merge has passed', async (t) => {
  const b = await running(t, { start: { ...ready(5, 6), main: [{ at: '2026-05-01T10:00:00Z', runs: green }] } });
  await merged(b, 5);
  await rounds(b);
  assert.deepEqual([reasons(await b.card(6)), await b.tried(6)], [['main-running'], null], 'no check is there yet');
  const set = (conclusion) => b.fake.set({ prs: b.fake.state.prs.filter((p) => p.number === 6), issues: b.fake.state.issues.filter((i) => i.number === 2), main: [{ at: new Date().toISOString(), runs: [checkRun('test', conclusion)] }, { at: '2026-05-01T10:00:00Z', runs: green }] });
  await set(null);
  await rounds(b);
  assert.deepEqual([reasons(await b.card(6)), await b.tried(6)], [['main-running'], null], 'it runs');
  await set('FAILURE');
  await rounds(b);
  assert.deepEqual([reasons(await b.card(6)), await b.tried(6)], [['main-fails'], null]);
  await set('SUCCESS');
  await merged(b, 6);
});

test('nothing merges on top of a check that failed on the commit before and does not run on the newest', async (t) => {
  const [lint, test] = [checkRun('lint', 'SUCCESS'), checkRun('test', 'FAILURE')];
  const b = await running(t, { start: { ...ready(5), main: [{ at: '2026-05-01T11:00:00Z', runs: [lint] }, { at: '2026-05-01T10:00:00Z', runs: [lint, test] }] } });
  await rounds(b);
  assert.deepEqual([reasons(await b.card()), await b.merges(), await b.tried()], [['main-fails'], [], null]);
  await b.fake.set({ main: [{ at: '2026-05-01T12:00:00Z', runs: [lint, checkRun('test', 'SUCCESS')] }, ...b.fake.state.main] });
  await merged(b, 5);
});

test('the board asks GitHub for all it goes by: both kinds of checks, when they ended, and five commits back', async (t) => {
  const old = '2026-05-01T10:00:00Z';
  const now = new Date().toISOString();
  const b = await running(t, { auto: {}, start: { ...ready(5), main: [{ at: old, runs: [status('ci/build', 'FAILURE')] }] } });
  const seen = async (main) => {
    await b.fake.set({ main });
    return reasons((await b.get('?refresh=1')).cards.find((c) => c.pr?.number === 5));
  };
  assert.deepEqual(reasons(await b.card()), ['main-fails']);
  assert.deepEqual(await seen([{ at: old, runs: [status('ci/build', 'SUCCESS')] }]), []);
  // Each started long ago and ended just now, and the next one is still to come.
  const before = { at: old, runs: [checkRun('test', 'SUCCESS'), checkRun('lint', 'SUCCESS')] };
  assert.deepEqual(await seen([{ at: old, runs: [{ ...checkRun('test', 'SUCCESS'), completedAt: now }] }, before]), ['main-running']);
  assert.deepEqual(await seen([{ at: old, runs: [checkRun('test', 'SUCCESS'), status('ci/build', 'SUCCESS', { at: now })] }, before]), ['main-running']);
  assert.deepEqual(await seen([{ at: old, runs: [checkRun('test', 'SUCCESS')] }, before]), []);
  const none = { at: old, runs: [] };
  assert.deepEqual(await seen([{ at: now, runs: [] }, none, none, none, none, before]), ['main-running']);
  assert.deepEqual(await seen([{ at: now, runs: [] }, none, none, none, none, none, before]), [], 'six back is out of sight');
});

test('`status` says nothing about checks for a project without a repository', async (t) => {
  const b = await running(t, { auto: {}, refreshSeconds: 600 });
  const file = join(b.dir, 'config.json');
  const config = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...config, projects: [...config.projects, { id: 'q', name: 'Without', code: 'Q1AB' }] }));
  const { stdout } = await exec(process.execPath, ['team.mjs', 'status', 'q'], { cwd: b.dir, env: b.env });
  assert.match(stdout, /# Without/);
  assert.doesNotMatch(stdout, /checks on/);
});

test('nothing merges on top of a merge that GitHub does not show on the main branch yet', async (t) => {
  const b = await running(t, { start: { ...ready(5, 6), mainBehind: true, main: [{ at: '2026-05-01T10:00:00Z', runs: green }] } });
  await merged(b, 5);
  await rounds(b);
  assert.deepEqual([reasons(await b.card(6)), await b.tried(6)], [['main-running'], null]);
  const { stdout } = await exec(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env });
  assert.match(stdout, /Auto-merge: held: The checks on main are still running\./);
});

test('a check on the main branch that fails between the look and the merge stops it', async (t) => {
  // The lists say it passes; the last question, about the pull request itself, says that it does not.
  const old = '2026-05-01T10:00:00Z';
  const b = await running(t, { start: { ...ready(5), main: [{ at: old, runs: green }], thenMain: [{ at: old, runs: [checkRun('test', 'FAILURE')] }] }, refreshSeconds: 600 });
  await until(async () => (await b.fake.calls()).some(({ a }) => a.join(' ').includes('issue(number')), 'the question for the ticket');
  await until(async () => reasons(await b.card()).includes('main-fails'), 'the reason');
  assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
});

test('with a failing main branch the button merges, the panel can say it, and `status` names it', async (t) => {
  const b = await running(t, { start: { ...ready(5), main: [{ at: '2026-05-01T10:00:00Z', runs: [checkRun('test', 'FAILURE')] }] }, auto: {}, refreshSeconds: 600 });
  // Known at the first reading already.
  const card = await b.card();
  assert.deepEqual([card.mainFails, card.mergeBlocks], ['A check on main fails.', []]);
  const { stdout } = await exec(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env });
  assert.match(stdout, /^A check on main fails\. .*Repair that first: test \(https:\/\/example\.test\/test\)\.\n/);
  assert.equal((await b.post('prs/5/merge', click(card))).status, 200);
  assert.equal((await b.merges()).length, 1);
});

test('the checks of the main branch come with what the board reads already: no question of their own', async (t) => {
  const b = await running(t, { auto: {}, start: { ...ready(5), main: [{ at: '2026-05-01T10:00:00Z', runs: green }] } });
  await b.card();
  const asked = (await b.fake.calls()).map(({ a }) => a.join(' ')).filter((line) => line.includes('committedDate') && !line.includes('docsRef:'));
  assert.ok(asked.length > 0);
  for (const line of asked) assert.match(line, /pullRequests?\(/);
});

test('with auto-merge on `status` gives the main branch as the reason, in the words of the board', async (t) => {
  // Its first look is held by the main branch, so nothing merges meanwhile.
  const b = await running(t, { start: { ...ready(5), main: [{ at: '2026-05-01T10:00:00Z', runs: [checkRun('test', null)] }] } });
  const { stdout } = await exec(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env });
  assert.match(stdout, /Auto-merge: held: The checks on main are still running\. https:/);
});
