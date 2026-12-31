// Merging without a click when something fails half way, and what comes after a refusal (D77). Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ready, report, rounds, running, SHA, until } from './auto-merge-board.mjs';
import { later, sleep } from './board-on-fake.mjs';

const REFUSED = 'GraphQL: Invented rule. (mergePullRequest)';
/** As if the attempt was made long ago: a later look then finds out how it ended. */
const longAgo = async (b) => b.put(`auto-merge/5-${SHA(5)}.json`, { ...(await b.tried()), at: later() });

test('nothing merges when the lists can’t be read any more by the time of the merge, and it does once they can', async (t) => {
  // From the moment the timer asks for the commits the lists fail. The pull request and its ticket can still be read.
  const b = await running(t, { start: { ...ready(5), slowPull: 3000, thenFailing: { after: '/pulls/5/commits', words: 'orderBy', wait: 1000 } } });
  await until(async () => (await b.fake.calls()).some(({ a }) => a.join(' ').includes('issue(number')), 'the question for the ticket');
  await sleep(2500);
  assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
  await b.fake.set({ thenFailing: null, failing: '', slowPull: 0 });
  await until(async () => (await b.tried())?.result === 'merged', 'a merge after all');
});

test('after a refusal a new commit with a new report is a new attempt', async (t) => {
  const b = await running(t, { start: { ...ready(5), refuse: REFUSED } });
  await until(async () => (await b.tried())?.result === 'refused', 'a refusal');
  const next = SHA(7);
  await b.taken('r5', 'Review of PR #5', report(5, { headSha: next, createdAt: later(9) }));
  await b.fake.set({ refuse: '', prs: [{ ...b.fake.state.prs[0], headRefOid: next, updatedAt: later(9) }] });
  await until(async () => (await b.json(`5-${next}.json`))?.result === 'merged', 'a merge of the new commit');
  assert.deepEqual([(await b.tried()).result, (await b.merges()).length], ['refused', 2]);
});

test('GitHub refuses and can’t be asked right after it: the reason is kept, and a later look says it', async (t) => {
  const b = await running(t, { start: { ...ready(5), refuse: REFUSED, thenFailing: { after: 'pr merge', words: 'pullRequest(number' } } });
  const kept = await until(async () => { const x = await b.tried(); return x?.reason && x; }, 'the reason');
  await rounds(b, 1);
  assert.deepEqual([(await b.tried()).result, kept.reason], ['merging', `GitHub did not merge it: ${REFUSED}`]);
  await b.fake.set({ thenFailing: null, failing: '' });
  await longAgo(b);
  const end = await until(async () => { const x = await b.tried(); return x?.result !== 'merging' && x; }, 'an end');
  assert.deepEqual([end.result, end.reason, (await b.merges()).length], ['refused', kept.reason, 1]);
});

test('a refusal that was merged after all is merged, without the reason', async (t) => {
  const start = ready(5);
  Object.assign(start.prs[0], { state: 'MERGED', mergedAt: later(5) });
  const b = await running(t, { start, auto: {}, files: { [`auto-merge/5-${SHA(5)}.json`]: { pr: 5, headSha: SHA(5), ticket: 'T-1', at: later(), result: 'merging', reason: 'Invented.' } } });
  const end = await until(async () => { const x = await b.tried(); return x?.result !== 'merging' && x; }, 'an end');
  assert.deepEqual([end.result, end.doneAt, end.reason], ['merged', later(5), undefined]);
});

test('a merge that was stopped because it took too long is no refusal: GitHub may still have it', async (t) => {
  const b = await running(t, { start: { ...ready(5), later: true, hang: 60_000 }, ghMs: 5000 });
  await until(() => b.tried(), 'an attempt');
  await sleep(5500);
  await rounds(b, 1);
  const tried = await b.tried();
  assert.deepEqual([tried.result, tried.reason], ['merging', undefined]);
  await longAgo(b);
  assert.equal((await until(async () => { const x = await b.tried(); return x?.result !== 'merging' && x; }, 'an end')).result, 'interrupted');
});
