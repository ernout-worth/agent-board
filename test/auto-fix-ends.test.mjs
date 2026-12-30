// Auto-fix on the server, against the fake GitHub: what `status` and `watch` say, and a request whose pull request is gone.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test } from 'node:test';
import './no-github.mjs';
import { cardOf, apply, boardFix, data, P, SHA, running, on, until, status, waitingOf } from './auto-fix-on-fake.mjs';

test('status says the attempt', async (t) => {
  const b = await running(t);
  await on(b);
  await until(b.fix, 'a request');
  assert.match(await status(b), /Fix 1 of 2/);
});

test('a request of the board ends with its pull request, on the page and for watch', async (t) => {
  for (const state of ['MERGED', 'CLOSED']) {
    const card = cardOf({ over: { state }, fixes: { 5: boardFix() } });
    apply(card, { fixes: { 5: boardFix() } });
    assert.deepEqual([card.fix, card.noLead, card.goesBack ?? false], [null, undefined, false], state);
    assert.deepEqual(waitingOf(data(card)), [], state);
    assert.notEqual(card.turn?.line, 'a fix was asked for', state);
  }
  for (const state of ['MERGED', 'CLOSED']) {
    const b = await running(t, { start: { prs: [{ ...P.prs[0], state }] }, files: { 'fixes/5.json': boardFix({ headSha: SHA }) } });
    const watching = promisify(execFile)(process.execPath, ['team.mjs', 'watch', 'p'], { cwd: b.dir, env: b.env, timeout: 8000 }).then((out) => out.stdout, (e) => e.stdout);
    await until(async () => (await b.fix())?.status === 'outdated', `${state} is outdated`);
    assert.equal(await watching, '', state);
  }
});
