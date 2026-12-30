// Auto-fix on the server, against the fake GitHub: next to your own "Fix selected", and what changes while it is asking.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { click, sleep } from './board-on-fake.mjs';
import { test } from 'node:test';
import './no-github.mjs';
import { running, on, until, twoRounds, card, onePull } from './auto-fix-on-fake.mjs';

test('"Fix selected" while the board is asking waits its turn and is refused', async (t) => {
  const b = await running(t);
  const shown = await card(b);
  await b.fake.set({ slowPull: 1500 });
  const before = (await b.fake.calls()).length;
  await on(b);
  // The timer is reading this one pull request, in the line of that pull request.
  await until(async () => (await b.fake.calls()).slice(before).some((c) => c.a.join(' ').includes('pullRequest(number:$n)')), 'the timer asks for the pull request');
  const answer = await b.post('prs/5/fix', click(shown));
  assert.equal(answer.status, 409, answer.text);
  assert.match(answer.text, /The board already sent this back/);
  assert.equal((await b.fix()).by, 'board');
});

test('your request on a commit keeps the board from asking on it', async (t) => {
  const b = await running(t);
  const shown = await card(b);
  assert.equal((await b.post('prs/5/fix', click(shown))).status, 200);
  await on(b);
  await twoRounds();
  assert.deepEqual(await b.made(), []);
  assert.equal((await b.fix()).by, undefined);
});

test('while "Fix selected" is being checked the board waits for it, and your request stands', async (t) => {
  const b = await running(t);
  const shown = await card(b);
  await b.fake.set({ slowPull: 2500 });
  const answer = b.post('prs/5/fix', click(shown));
  await until(() => onePull(b), 'the click asks for the pull request');
  await b.fake.set({ slowPull: 0 });
  await on(b);
  assert.equal((await answer).status, 200);
  await twoRounds();
  assert.equal((await b.fix()).by, undefined);
  assert.deepEqual(await b.made(), []);
});

test('a slow look is not joined by the next one', async (t) => {
  const b = await running(t);
  await b.get();
  await b.fake.set({ slowPull: 2500 });
  await on(b);
  await until(b.fix, 'a request');
  await twoRounds();
  assert.equal(await onePull(b), 1);
});

test('what can’t be read by the time of the request stops it', async (t) => {
  const b = await running(t);
  await b.get();
  await b.fake.set({ slowPull: 2000 });
  await on(b);
  await until(() => onePull(b), 'the board asks for the pull request');
  await writeFile(join(b.data, 'reviews', '5.json'), '{ half');
  await sleep(3000);
  assert.deepEqual([await b.made(), await b.fix()], [[], null]);
});
