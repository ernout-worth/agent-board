// Merging without a click next to auto-fix, a click and another pull request (D77). Everything here is invented.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { closing, run, SHA, ready, finding, report, running, until, rounds, reasons } from './auto-merge-board.mjs';
import { click, later, sleep } from './board-on-fake.mjs';

test('at most one per project per look, the first in the one sequence first', async (t) => {
  // Pull request 6 comes first in the sequence: it belongs to ticket 1, and 5 to ticket 2 (AB-278).
  const start = ready(6, 5);
  start.prs.forEach((p, i) => Object.assign(p, { title: `T-${i + 1} · Invented`, closingIssuesReferences: closing(i + 1) }));
  // One look only: the next one is far away.
  const one = await running(t, { start: structuredClone(start), refreshSeconds: 600 });
  assert.deepEqual((await one.get()).cards.map((c) => c.pr.number), [6, 5]);
  await until(async () => (await one.tried(6))?.result === 'merged', 'the first merge');
  await sleep(2500);
  assert.deepEqual((await one.merges()).map((a) => a[2]), ['6']);
  const more = await running(t, { start });
  await until(async () => (await more.tried(5))?.result === 'merged', 'the second merge');
  assert.deepEqual((await more.merges()).map((a) => a[2]), ['6', '5']);
});

test('a click on the button and the timer at the same moment give one merge', async (t) => {
  const b = await running(t, { files: { 'auto-merge/pause.json': { paused: true, changedAt: later() } } });
  const shown = await b.card();
  await b.fake.set({ slowPull: 700 });
  await b.post('pause', { paused: false });
  await until(async () => (await b.fake.calls()).some(({ a }) => a.join(' ').includes('/pulls/5/commits')), 'the timer at this pull request');
  const answer = await b.post('prs/5/merge', click(shown));
  await rounds(b);
  assert.equal((await b.merges()).length, 1);
  assert.deepEqual([answer.status, answer.text], [409, 'The PR is already merged.']);
});

test('with both on an important finding goes back first, and it merges after a clean review', async (t) => {
  const b = await running(t, { auto: { fix: true, merge: true }, files: { 'reviews/5.json': report(5, { wouldMerge: false, findings: [finding('important', 'now')] }) } });
  await until(() => readFile(join(b.data, 'fixes', '5.json'), 'utf8').catch(() => null), 'a request');
  await rounds(b, 1);
  assert.deepEqual(await b.merges(), []);
  const next = SHA(7);
  await b.taken('r5', 'Review of PR #5', report(5, { headSha: next, createdAt: later(9) }));
  await b.fake.set({ prs: [{ ...b.fake.state.prs[0], headRefOid: next, updatedAt: later(9) }] });
  await until(async () => (await b.json(`5-${next}.json`))?.result === 'merged', 'a merge');
});

test('with both on an important finding or a conflict that is still there after two attempts is not merged', async (t) => {
  const attempt = (n) => ({ pr: 5, n, of: 2, headSha: SHA(n), requestedAt: later(n), minorOnly: false, request: { findings: [{ title: 'Asked' }], answers: [] } });
  const files = { 'auto-merge/fix-5-1.json': attempt(1), 'auto-merge/fix-5-2.json': attempt(2) };
  const conflict = ready(5);
  conflict.prs[0].mergeable = 'CONFLICTING';
  for (const more of [{ files: { ...files, 'reviews/5.json': report(5, { wouldMerge: false, findings: [finding('important', 'now')] }) } }, { files, start: conflict }]) {
    const b = await running(t, { auto: { fix: true, merge: true }, ...more });
    await rounds(b);
    assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
  }
});

test('a minor finding to fix now goes back once with both on and then merges; with only auto-merge it merges at once', async (t) => {
  const minor = { 'reviews/5.json': report(5, { findings: [finding('minor', 'now')] }) };
  const both = await running(t, { auto: { fix: true, merge: true }, files: minor });
  await until(() => readFile(join(both.data, 'fixes', '5.json'), 'utf8').catch(() => null), 'a request');
  assert.deepEqual(await both.merges(), []);
  const next = SHA(7);
  await both.taken('r5', 'Review of PR #5', report(5, { headSha: next, createdAt: later(9), findings: [finding('minor', 'now')] }));
  await both.fake.set({ prs: [{ ...both.fake.state.prs[0], headRefOid: next, updatedAt: later(9) }] });
  await until(async () => (await both.json(`5-${next}.json`))?.result === 'merged', 'a merge with the finding still open');
  const only = await running(t, { files: minor });
  await until(async () => (await only.tried())?.result === 'merged', 'a merge at once');
});

test('a ticket that was ever sensitive is still held when the line changes later', async (t) => {
  const b = await running(t, { files: { 'auto-merge/sensitive.json': [1] } });
  await rounds(b);
  assert.deepEqual([reasons(await b.card()), await b.merges()], [['sensitive'], []]);
  // And `status` goes by the same list and the same attempts.
  await b.put(`auto-merge/5-${SHA(5)}.json`, { pr: 5, headSha: SHA(5), at: new Date().toISOString(), result: 'refused', reason: 'Invented reason.' });
  const { stdout } = await run(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env });
  assert.match(stdout, /Auto-merge: held: The ticket is sensitive, and auto-merge is on “Ordinary tickets”\. The board tried at .*: Invented reason\./);
});

test('a list of sensitive tickets or an attempt that can’t be read holds, and says so', async (t) => {
  for (const name of ['sensitive.json', `5-${SHA(5)}.json`]) {
    const b = await running(t, { files: { [`auto-merge/${name}`]: '{ half' } });
    await rounds(b, 1);
    const answer = await b.get();
    assert.deepEqual(reasons(answer.cards.find((c) => c.pr?.number === 5)), ['unread']);
    assert.ok(answer.notices.some((line) => line.includes(name)), name);
    assert.deepEqual(await b.merges(), []);
    assert.equal(await readFile(join(b.folder, name), 'utf8'), '{ half');
  }
});
