// The board merges by itself what may merge by itself (D77): the timer of the server and what it writes down. Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, open, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createMerge, createSensitive, createSwitches, endMerge, readMerges, readSensitive } from '../src/auto.mjs';
import { run, posix, SHA, ready, report, running, until, rounds, reasons } from './auto-merge-board.mjs';
import { click, later, sleep } from './board-on-fake.mjs';
import { removeTempDir } from './temp-dir.mjs';
import './no-github.mjs';

test('the timer merges what may merge, once, as the button does, and the ticket says that the board did it', async (t) => {
  const b = await running(t);
  const done = await until(async () => { const x = await b.tried(); return x?.result === 'merged' && x; }, 'a merge');
  await rounds(b);
  const merges = await b.merges();
  assert.deepEqual(merges, [['pr', 'merge', '5', '--repo', 'o/r', '--squash', '--match-head-commit', SHA(5), '--subject', 'T-1 · Invented (#5)', '--body', '']]);
  assert.deepEqual([done.pr, done.headSha, done.ticket, typeof done.doneAt], [5, SHA(5), 'T-1', 'string']);
  const card = await b.card();
  assert.deepEqual([card.column, card.mergedByBoard], ['done', done.doneAt]);
});

test('with auto-merge off it merges nothing, also not with auto-fix on, and with both off the timer reads nothing', async (t) => {
  const fix = await running(t, { auto: { fix: true } });
  await rounds(fix);
  assert.deepEqual([await fix.merges(), await fix.tried()], [[], null]);
  const off = await running(t, { auto: {} });
  await sleep(1500);
  assert.deepEqual(await off.fake.calls(), []);
});

test('what was tried on this commit is never tried again, whatever came of it', async (t) => {
  for (const [result, text] of [['merging', /^The board started to merge it at .* does not know yet/], ['refused', /^The board tried at .*: Invented reason\.$/]]) {
    const b = await running(t, { files: { [`auto-merge/5-${SHA(5)}.json`]: { pr: 5, headSha: SHA(5), ticket: 'T-1', at: new Date().toISOString(), result, reason: 'Invented reason.' } } });
    await rounds(b);
    assert.deepEqual(await b.merges(), []);
    const card = await b.card();
    assert.deepEqual(reasons(card), ['tried']);
    assert.match(card.autoMerge.blocks[0].text, text);
  }
});

test('GitHub refuses: that is written down and said, and it is not tried again', async (t) => {
  const b = await running(t, { start: { ...ready(5), refuse: 'GraphQL: Invented rule. (mergePullRequest)' } });
  const tried = await until(async () => { const x = await b.tried(); return x?.result === 'refused' && x; }, 'a refusal');
  await rounds(b);
  assert.equal((await b.merges()).length, 1);
  assert.match(tried.reason, /^GitHub did not merge it: GraphQL: Invented rule/);
  assert.match((await b.card()).autoMerge.blocks[0].text, /^The board tried at .*: GitHub did not merge it: GraphQL: Invented rule/);
});

test('GitHub says yes and does not merge: that does not count as merged', async (t) => {
  const b = await running(t, { start: { ...ready(5), later: true } });
  await until(async () => (await b.merges()).length, 'a merge');
  await rounds(b);
  assert.deepEqual([(await b.tried()).result, (await b.merges()).length], ['merging', 1]);
  assert.equal((await b.card()).mergedByBoard, undefined);
});

test('an attempt that was cut off becomes merged when GitHub says so, otherwise interrupted, also with both switches off', async (t) => {
  const cut = { pr: 5, headSha: SHA(5), ticket: 'T-1', at: later(), result: 'merging' };
  const start = ready(5);
  Object.assign(start.prs[0], { state: 'MERGED', mergedAt: later(5) });
  for (const [given, sha, result] of [[start, SHA(5), 'merged'], [ready(5), SHA(5), 'interrupted'], [start, SHA(4), 'interrupted']]) {
    const b = await running(t, { start: given, auto: {}, files: { [`auto-merge/5-${sha}.json`]: { ...cut, headSha: sha } } });
    const end = await until(async () => { const x = await b.json(`5-${sha}.json`); return x?.result !== 'merging' && x; }, 'an end');
    assert.deepEqual([end.result, end.doneAt, end.reason], result === 'merged' ? ['merged', later(5), undefined] : ['interrupted', undefined, 'The board stopped while merging. Merge it yourself.']);
    assert.deepEqual(await b.merges(), []);
  }
});

test('the timer leaves what is held: a dependency without a security report, a queue and another branch', async (t) => {
  for (const [change, id] of [
    [{ isMergeQueueEnabled: true }, 'queue'], [{ baseRefName: 'next' }, 'branch'], [{ files: { pageInfo: { hasNextPage: false }, nodes: [{ path: '.github/x.yml', changeType: 'ADDED', additions: 1, deletions: 0 }] } }, 'checks'],
  ]) {
    const start = ready(5);
    Object.assign(start.prs[0], change);
    const b = await running(t, { start });
    await rounds(b, 1);
    assert.deepEqual([reasons(await b.card()), await b.merges()], [[id], []]);
  }
  // A dependency, in a project with the role security, while no session of a specialist was ever started.
  const start = ready(5);
  start.prs[0].files.nodes = [{ path: 'package.json', changeType: 'MODIFIED', additions: 1, deletions: 0 }];
  const b = await running(t, { start, roles: ['security'] });
  await rounds(b, 1);
  const card = await b.card();
  assert.deepEqual([card.column, await b.merges(), await b.tried()], ['prereview', [], null]);
});

test('its tickets are read again right before merging: a new "Sensitive: yes" holds it, and a ticket that can’t be read does too', async (t) => {
  // The lists still hold the old text: only the question for the one ticket has the new one.
  const b = await running(t, { start: { ...ready(5), fresh: { 1: { body: '**Sensitive:** yes' } } } });
  await until(() => b.json('sensitive.json'), 'the sensitive ticket');
  await rounds(b);
  assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
  const c = await running(t, { start: { ...ready(5), failing: 'issue(number:$n)' } });
  const card = await until(async () => { const x = await c.card(); return reasons(x).length && x; }, 'a reason');
  assert.deepEqual(reasons(card), ['again']);
  assert.match(card.autoMerge.blocks[0].text, /could not read this pull request and its tickets again/);
  assert.deepEqual([await c.merges(), await c.tried()], [[], null]);
  await c.fake.set({ failing: '' });
  await until(async () => (await c.tried())?.result === 'merged', 'a merge after all');
});

test('a commit that arrives after the last look is refused by GitHub, not merged', async (t) => {
  const start = ready(5);
  start.moved = SHA(6);
  const b = await running(t, { start });
  await until(async () => (await b.tried())?.result === 'refused', 'a refusal');
  assert.match((await b.tried()).reason, /Head branch was modified/);
});

test('on pause the timer merges nothing and the button does, and after Play it merges once', async (t) => {
  const b = await running(t, { files: { 'auto-merge/pause.json': { paused: true, changedAt: later() } } });
  await sleep(1500);
  assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
  assert.deepEqual(reasons(await b.card()), ['paused']);
  await b.post('pause', { paused: false });
  await until(async () => (await b.tried())?.result === 'merged', 'a merge after Play');
  await rounds(b);
  assert.equal((await b.merges()).length, 1);
  const c = await running(t, { files: { 'auto-merge/pause.json': { paused: true, changedAt: later() } } });
  assert.equal((await c.post('prs/5/merge', click(await c.card()))).status, 200);
  assert.deepEqual([(await c.merges()).length, await c.tried()], [1, null]);
});

const sensitive = () => { const start = ready(5); start.issues[0].body = '**Sensitive:** yes, sign-in'; return start; };

// The server waits in its reading of a pipe, after it looked at the pause and the switch, so the click comes before the merge.
for (const [name, stop, go, wide] of [
  ['a pause', (b) => b.post('pause', { paused: true }), (b) => b.post('pause', { paused: false })],
  ['turning auto-merge off', (b) => b.post('auto-merge', { on: false }), (b) => b.post('auto-merge', { on: true })],
  ['"Ordinary tickets" for a sensitive one', (b) => b.post('auto-merge', { position: 'ordinary' }), (b) => b.post('auto-merge', { position: 'all' }), true],
]) test(`${name} that comes after the last look stops the merge, and does not use up the attempt`, { skip: !posix }, async (t) => {
  const b = await running(t, { files: { 'auto-merge/pause.json': { paused: true, changedAt: later() } }, ...(wide && { start: sensitive(), reviewers: [5] }) });
  if (wide) {
    assert.equal((await b.post('auto-merge', { notYet: true })).status, 200);
    assert.equal((await b.post('auto-merge', { position: 'all' })).status, 200);
  }
  const pipe = join(b.data, 'own-tickets', '99-abc.json');
  await mkdir(dirname(pipe), { recursive: true });
  const feed = async (writer) => { await writer.writeFile('{}'); await writer.close(); };
  await run('mkfifo', [pipe]);
  await b.fake.set({ slowPull: 2000 });
  await b.post('pause', { paused: false });
  const first = await open(pipe, 'w');
  await unlink(pipe);
  await run('mkfifo', [pipe]);
  await feed(first);
  const second = await open(pipe, 'w');
  await unlink(pipe);
  assert.equal((await stop(b)).status, 200);
  await feed(second);
  await sleep(2500);
  assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
  await go(b);
  await until(async () => (await b.tried())?.result === 'merged', 'a merge after all');
  assert.equal((await b.merges()).length, 1);
  if (!wide) return;
  const written = await b.tried();
  assert.deepEqual([written.position, written.securityReport, written.tickets], ['all', false, [{ number: 1, key: 'T-1', name: 'Invented ticket 1', sensitive: true, large: false, sensitiveWhy: 'sign-in', largeWhy: null }]]);
});

/* ---------- a project that is or may be live (AB-259) ---------- */

const doc = (...lines) => `# Releases\n\n## Environments\n- \`shop\`: invented\n  - path: \`deploy\`\n  - kind: production\n${lines.map((l) => `  - ${l}\n`).join('')}`;
const onPause = { 'auto-merge/pause.json': { paused: true, changedAt: later() } };
const wideBoard = (t, more = {}) => running(t, { files: onPause, start: { ...sensitive(), releases: doc(), ...more }, reviewers: [5] });
const asked = async (b) => (await b.fake.calls()).map(({ a }) => a.join(' ')).map((l) => (l.startsWith('pr merge') ? 'merge' : l.includes('pullRequest(number:$n)') ? 'pull' : l.includes('history(path') && !l.includes('statusCheckRollup') ? 'history' : l.includes('releases:object') && !l.includes('orderBy') && !l.includes('history(path') && !l.includes('adr:') ? 'doc' : null)).filter(Boolean);

test('the widest position takes “Not yet”, or the tick for a live project, and the server refuses it without', { skip: !posix }, async (t) => {
  const b = await wideBoard(t);
  const say = async (body) => { const res = await b.post('auto-merge', body); return [res.status, res.text]; };
  assert.equal((await b.get()).live.is, 'unsure');
  assert.match((await say({ position: 'all' }))[1], /can’t tell whether/);
  assert.equal((await say({ notYet: true }))[0], 200);
  assert.equal((await b.get()).live.is, 'not-live');
  assert.equal((await say({ position: 'all' }))[0], 200);
  assert.equal((await say({ position: 'ordinary' }))[0], 200);
  assert.match((await say({ position: 'all', accepted: true }))[1], /nothing to accept/);
  assert.equal((await say({ position: 'all', accepted: true, saidLive: true }))[0], 200);
  assert.equal((await b.get()).auto.merge.forLive, true);
});

test('what was not read lately counts as not known, so the widest position is not turned on', { skip: !posix }, async (t) => {
  const b = await wideBoard(t);
  assert.equal((await b.post('auto-merge', { notYet: true })).status, 200);
  await b.fake.set({ failing: 'orderBy' });
  await b.get('?refresh');
  assert.match((await b.post('auto-merge', { position: 'all' })).text, /can’t read whether/);
});

test('a project that goes live is put back right before the merge, by a reading made only then', { skip: !posix }, async (t) => {
  const b = await wideBoard(t, { thenReleases: doc('live: yes') });
  await b.post('auto-merge', { notYet: true });
  assert.equal((await b.post('auto-merge', { position: 'all' })).status, 200);
  await b.post('pause', { paused: false });
  const auto = await until(async () => { const x = (await b.get()).auto; return x.back && x; }, 'the position put back');
  assert.deepEqual([auto.back.why, auto.merge.on, auto.merge.all], ['document', true, undefined]);
  await rounds(b);
  assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
  assert.equal((await b.post('auto-merge', { seen: true })).status, 200);
  assert.equal((await b.get()).auto.back, undefined);
});

test('an environment the board can’t read puts the widest position back and is said on the board', { skip: !posix }, async (t) => {
  const b = await wideBoard(t, { thenReleases: `${doc()}1. \`production\`: invented\n` });
  await b.post('auto-merge', { notYet: true });
  await b.post('auto-merge', { position: 'all' });
  await b.post('pause', { paused: false });
  const data = await until(async () => { const x = await b.get(); return x.auto.back && x; }, 'the position put back');
  assert.equal(data.auto.back.why, 'item');
  // The reading right before a merge stays with that look: the page says the line from its own next reading.
  const { notices } = await b.get('?refresh');
  assert.ok(notices.some((n) => n.includes('the line “1. `production`: invented” under “Environments”')), notices.join('\n'));
  assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
});

test('the document and what was merged are read again right before a merge, only on the widest position', { skip: !posix }, async (t) => {
  for (const wide of [true, false]) {
    const b = await wideBoard(t);
    if (wide) {
      await b.post('auto-merge', { notYet: true });
      await b.post('auto-merge', { position: 'all' });
    } else {
      await b.fake.set({ issues: ready(5).issues });
    }
    await b.post('pause', { paused: false });
    await until(async () => (await b.tried())?.result === 'merged', 'a merge');
    const calls = await asked(b);
    const merge = calls.indexOf('merge');
    assert.deepEqual(calls.slice(calls.lastIndexOf('pull', merge) + 1, merge).filter((c) => c === 'doc' || c === 'history').slice(-2), wide ? ['doc', 'history'] : [], calls.join(' '));
  }
});

test('what was merged can’t be read right before a merge: nothing merges and the ticket says so', { skip: !posix }, async (t) => {
  const b = await wideBoard(t, { thenFailing: { after: '/pulls/5/commits', words: 'history(path' } });
  await b.post('auto-merge', { notYet: true });
  await b.post('auto-merge', { position: 'all' });
  await b.post('pause', { paused: false });
  const card = await until(async () => { const x = await b.card(); return reasons(x).includes('again') && x; }, 'the reason');
  assert.match(card.autoMerge.blocks.find((x) => x.id === 'again').text, /could not read this pull request/);
  assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
});

test('“Not yet” counts from the start of the reading, so a build merged during it puts auto-merge back', { skip: !posix }, async (t) => {
  const b = await running(t, { files: onPause, start: { ...sensitive(), releases: doc() }, reviewers: [5], refreshSeconds: 600 });
  await b.get();
  await b.fake.set({ slow: 1500 });
  const started = Date.now();
  await b.get('?refresh');
  // Merged while that reading ran, after its question about the builds: it is on no page yet.
  const at = new Date(started + 700).toISOString();
  const pr = { number: 9, title: 'x', url: '', body: 'Built from: abcdef0', mergedAt: at, mergeCommit: { oid: 'b'.repeat(40) } };
  await b.fake.set({ slow: 0, head: 'b'.repeat(40), history: [{ oid: 'b'.repeat(40), committedDate: at, associatedPullRequests: { nodes: [pr] } }] });
  assert.equal((await b.post('auto-merge', { notYet: true })).status, 200);
  assert.equal((await b.post('auto-merge', { position: 'all' })).status, 200);
  // The same look that puts it back says so.
  const { auto } = await b.get('?refresh');
  assert.deepEqual([auto.back?.why, auto.merge.on, auto.merge.all], ['build', true, undefined]);
});

test('the widest position chosen while a look is reading: that look merges nothing', { skip: !posix }, async (t) => {
  const b = await running(t, { files: onPause, start: { ...ready(5), releases: doc() }, refreshSeconds: 6 });
  await b.get();
  assert.equal((await b.post('auto-merge', { notYet: true })).status, 200);
  await b.fake.set({ slowPull: 2000 });
  await b.post('pause', { paused: false });
  await until(async () => (await asked(b)).includes('pull'), 'the look before merging');
  assert.equal((await b.post('auto-merge', { position: 'all' })).status, 200);
  // Well after that look ended, and before the next one. It began on “Ordinary tickets”, so it read no document again.
  await sleep(3000);
  assert.deepEqual([await b.merges(), await b.tried()], [[], null]);
  // The next look starts on this position, reads first, and merges.
  await b.fake.set({ slowPull: 0 });
  await until(async () => (await b.tried())?.result === 'merged', 'a merge after all');
  assert.equal((await b.tried()).position, 'all');
});

/* ---------- what is written down ---------- */
async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), 'auto-merge-'));
  t.after(() => removeTempDir(dir));
  return dir;
}

test('one attempt per commit: a second one is refused, and how it ended is kept', async (t) => {
  const root = await temp(t);
  const merge = { pr: 5, headSha: SHA(5), ticket: null, at: later(), result: 'merging' };
  assert.equal(await createMerge(root, 'p', merge), true);
  assert.equal(await createMerge(root, 'p', { ...merge, at: later(9) }), false);
  await endMerge(root, 'p', { ...merge, result: 'merged', doneAt: later(3) });
  assert.equal(await createMerge(root, 'p', { ...merge, headSha: SHA(6), at: later(10) }), true);
  assert.deepEqual((await readMerges(root, 'p')).merges[5].map((m) => [m.at, m.result]), [[later(), 'merged'], [later(10), 'merging']]);
});

test('an attempt file that is about another pull request or commit than its name says can’t be read', async (t) => {
  const root = await temp(t);
  const dir = join(root, 'data', 'p', 'auto-merge');
  await mkdir(dir, { recursive: true });
  for (const [n, more] of [[5, { pr: 6 }], [7, { headSha: SHA(1) }]]) await writeFile(join(dir, `${n}-${SHA(n)}.json`), JSON.stringify({ pr: n, headSha: SHA(n), at: later(), result: 'refused', ...more }));
  const { merges, broken } = await readMerges(root, 'p');
  assert.deepEqual([merges, [...broken]], [{}, [5, 7]]);
});

test('the memory of sensitive tickets only grows, also when the file is gone while the board runs', async (t) => {
  const root = await temp(t);
  const see = createSensitive({ root });
  const yes = (why = '') => ({ sensitive: 'yes', sensitiveWhy: why, large: false });
  await Promise.all([see('p', [[3, yes('sign-in')]]), see('p', [[1, yes()]])]);
  const both = { 1: { sensitive: '' }, 3: { sensitive: 'sign-in' } };
  assert.deepEqual((await see('p', [])).tickets, both);
  await rm(join(root, 'data', 'p', 'auto-merge', 'sensitive.json'));
  const three = { ...both, 2: { sensitive: '' } };
  assert.deepEqual((await see('p', [[2, yes()]])).tickets, three);
  assert.deepEqual(await readSensitive(root, 'p'), { saved: three, unread: null });
  assert.deepEqual((await see('q', [])).tickets, {});
  // What only the file held stays too, also when the board never saw the ticket say it.
  await writeFile(join(root, 'data', 'p', 'auto-merge', 'sensitive.json'), '{"9":{"sensitive":"payments"}}');
  await see('p', []);
  await rm(join(root, 'data', 'p', 'auto-merge', 'sensitive.json'));
  assert.deepEqual((await see('p', [])).tickets[9], { sensitive: 'payments' });
});

test('work that needs a switch waits its turn, and is not done with the switch off', async (t) => {
  const root = await temp(t);
  const switches = createSwitches({ root, atStart: ['p'], built: { fix: true, merge: true } });
  await switches.set('p', 'merge', true);
  let ended = false;
  const work = switches.whileOn('p', 'merge', async () => { await sleep(50); ended = true; return 'done'; }, 'ordinary');
  const off = switches.set('p', 'merge', false).then(() => assert.equal(ended, true));
  assert.deepEqual(await work, { value: 'done' });
  await off;
  assert.deepEqual(await switches.whileOn('p', 'merge', () => assert.fail('it is off'), 'ordinary'), { held: true });
  assert.deepEqual(await switches.whileOn('p', 'fix', () => assert.fail('it is off')), { held: true });
});
