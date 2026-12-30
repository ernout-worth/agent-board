// Auto-fix on the server, against the fake GitHub: when the timer asks for a fix, and when it asks GitHub nothing.
import assert from 'node:assert/strict';
import { HELD } from '../src/auto-fix.mjs';
import { click, sleep } from './board-on-fake.mjs';
import { test } from 'node:test';
import './no-github.mjs';
import { attempt, titles, boardFix, SHA, running, on, until, twoRounds, card, onePull } from './auto-fix-on-fake.mjs';

test('the timer asks only with auto-fix on, once per commit, and turning off leaves the request', async (t) => {
  const b = await running(t);
  assert.equal((await b.post('auto-merge', { on: true })).status, 409, 'auto-merge is not built yet');
  await twoRounds();
  assert.deepEqual([await b.made(), await b.fix()], [[], null]);
  await on(b);
  // No page asks anything: the timer does.
  const fix = await until(b.fix, 'a request');
  assert.deepEqual([fix.by, fix.attempt, fix.of, fix.headSha, titles(fix)], ['board', 1, 2, SHA, ['Invented important']]);
  await twoRounds();
  assert.deepEqual(await b.made(), ['fix-5-1.json']);
  assert.equal((await b.read('auto-merge/fix-5-1.json')).request.requestedAt, fix.requestedAt);
  const shown = await card(b);
  assert.deepEqual([shown.column, shown.autoFix.n], ['building', 1]);
  // While the board's request stands, "Fix selected" is refused.
  const refused = await b.post('prs/5/fix', click(shown));
  assert.equal(refused.status, 409);
  assert.match(refused.text, /The board already sent this back to the coder\. Withdraw that first if you want to ask something else\./);
  assert.equal((await b.post('auto-fix', { on: false })).status, 200);
  assert.equal((await b.fix()).requestedAt, fix.requestedAt);
  assert.equal((await card(b)).column, 'building');
});

test('after you withdraw the board’s request it does not ask on that commit again', async (t) => {
  const b = await running(t);
  await on(b);
  await until(b.fix, 'a request');
  assert.equal((await b.post('prs/5/withdraw', {})).status, 200);
  await twoRounds();
  assert.equal(await b.fix(), null);
  assert.deepEqual(await b.made(), ['fix-5-1.json']);
  assert.ok((await b.read('auto-merge/fix-5-1.json')).withdrawn);
  const shown = await card(b);
  assert.deepEqual([shown.column, shown.autoHeld], ['review', HELD.withdrawn]);
});

test('an attempt without its request becomes the request, with the same content', async (t) => {
  const request = boardFix({ headSha: SHA, requestedAt: '2026-06-01T09:00:00.000Z', note: 'kept' });
  const b = await running(t, { files: { 'auto-merge/fix-5-1.json': attempt(1, SHA, { requestedAt: request.requestedAt, request }) } });
  await on(b);
  assert.deepEqual(await until(b.fix, 'a request'), request);
  assert.deepEqual(await b.made(), ['fix-5-1.json']);
});

test('a map that can’t be read stops nothing', async (t) => {
  const b = await running(t, { start: { failing: 'contents/docs/map.md' } });
  await on(b);
  assert.ok(await until(b.fix, 'a request'));
});

test('a project that can’t be read completely gets no request', async (t) => {
  const b = await running(t);
  assert.equal((await card(b)).column, 'review', 'it was read once');
  await b.fake.set({ down: true });
  await on(b);
  await twoRounds();
  assert.deepEqual([await b.made(), await b.fix()], [[], null]);
});

test('with both switches off the timer asks GitHub nothing', async (t) => {
  const b = await running(t);
  await b.get();
  const before = (await b.fake.calls()).length;
  await twoRounds();
  assert.equal((await b.fake.calls()).length, before);
});

test('for a project that can’t be read completely the timer asks for no single pull request', async (t) => {
  const b = await running(t);
  await b.get();
  await b.fake.set({ down: true });
  // What was read a moment ago still counts as read; after `refreshSeconds` GitHub is asked again, and does not answer.
  await sleep(1200);
  await on(b);
  await twoRounds();
  assert.equal(await onePull(b), 0);
});
