// "Release by itself" (AB-313): who can have the switch, when it is off, and when the next moment is.
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { RECORD_ENV } from '../src/own-record.mjs';
import { BUILT, createReleaseSwitches, environmentsRead, mayRelease, nextMoment, withSwitches } from '../src/release-switches.mjs';
import { environmentsOf, releasesOf } from '../src/releases.mjs';
import { autoMergeBlocks } from '../src/actions.mjs';
import { releaseSwitchHtml } from '../public/release-switch.js';
import { removeTempDir } from './temp-dir.mjs';

const doc = (list) => environmentsOf(`## Environments\n${list.map(([name, ...lines]) => `- \`${name}\`: invented\n${lines.map((l) => `  - ${l}\n`).join('')}`).join('')}`);
const usual = doc([['sandbox', 'path: `sand/`', 'kind: sandbox'], ['test', 'path: `test/`', 'kind: test'], ['production', 'path: `live/`', 'kind: production']]);

/** A folder of its own with a record of its own, and a board that had project "p" at its start. */
async function place(t) {
  const root = await mkdtemp(join(tmpdir(), 'switches-'));
  const before = process.env[RECORD_ENV];
  process.env[RECORD_ENV] = join(root, 'record');
  t.after(async () => {
    if (before === undefined) delete process.env[RECORD_ENV];
    else process.env[RECORD_ENV] = before;
    await removeTempDir(root);
  });
  const file = join(root, 'data', 'p', 'auto-merge', 'release-switches.json');
  const board = (more = {}) => createReleaseSwitches({ root, atStart: ['p'], built: true, ...more });
  return { root, file, board };
}
const turnOn = (b, name = 'test', envs = usual) => b.set('p', { environment: name, on: true }, envs);
const onOf = async (b, name = 'test') => Boolean((await b.look('p')).environments[name]?.on);

test('on survives a restart, with its time', async (t) => {
  const { board } = await place(t);
  const first = board();
  await turnOn(first);
  await first.set('p', { environment: 'test', at: '18:30' }, usual);
  const again = (await board().look('p')).environments.test;
  assert.deepEqual([again.on, again.at, Boolean(again.since)], [true, '18:30', true]);
});

test('a file that was changed, removed, broken or unreadable turns it off, and says why', async (t) => {
  const { file, board } = await place(t);
  const cases = [
    ['changed while the board runs', async () => writeFile(file, (await readFile(file, 'utf8')).replace('07:00', '07:01')), false, 'outside'],
    ['removed while the board runs', () => rm(file), false, 'outside'],
    ['changed before the start', async () => writeFile(file, (await readFile(file, 'utf8')).replace('07:00', '07:01')), true, 'record'],
    ['broken before the start', () => writeFile(file, 'not json'), true, 'unread'],
    ['not a file of switches', () => writeFile(file, '{"environments": []}'), true, 'unread'],
  ];
  for (const [name, spoil, restart, says] of cases) {
    const b = board();
    await turnOn(b);
    await spoil();
    const seen = await (restart ? board() : b).look('p');
    assert.deepEqual([Boolean(seen.environments.test?.on), seen.says], [false, says], name);
    // "OK" puts the sentence away.
    const next = restart ? board() : b;
    await next.set('p', { environment: 'test', on: false }, usual);
    assert.equal((await next.look('p')).says, null, `${name}: OK`);
    await rm(file, { force: true });
  }
  const b = board();
  await turnOn(b);
  await chmod(file, 0o000);
  t.after(() => chmod(file, 0o600).catch(() => {}));
  const seen = await board().look('p');
  assert.deepEqual([Boolean(seen.environments.test?.on), seen.says], [false, 'unread'], 'unreadable');
});

test('a file written by hand turns nothing on, also without any file before', async (t) => {
  const { root, file, board } = await place(t);
  await mkdir(join(root, 'data', 'p', 'auto-merge'), { recursive: true });
  const stamp = '2026-05-04T10:00:00.000Z';
  await writeFile(file, JSON.stringify({ environments: { test: { on: true, changedAt: stamp, since: stamp, at: '07:00' } } }, null, 2));
  const seen = await board().look('p');
  assert.deepEqual([Boolean(seen.environments.test?.on), seen.says], [false, 'record']);
});

test('a project that joins later, and one that comes back, start off', async (t) => {
  const { board } = await place(t);
  const first = board();
  await turnOn(first);
  assert.equal(await onOf(board({ atStart: [] })), false, 'joins later');
  const second = board();
  await turnOn(second);
  await second.leave('p');
  assert.equal(await onOf(second), false, 'left');
  assert.equal(await onOf(board()), false, 'and stays off after a restart');
  await turnOn(second);
  await second.forgetOthers([]);
  assert.equal(await onOf(board()), false, 'taken off the list by hand');
});

test('off counts at once also when it can’t be saved, and on counts only once it is saved', async (t) => {
  const { root, board } = await place(t);
  const b = board();
  await turnOn(b);
  const folder = join(root, 'data', 'p', 'auto-merge');
  await chmod(folder, 0o500);
  t.after(() => chmod(folder, 0o700).catch(() => {}));
  await assert.rejects(b.set('p', { environment: 'test', on: false }, usual), /is off now, but that could not be saved/);
  assert.equal(await onOf(b), false);
  // The file still says on. The record of it is gone, so a board that starts now does not believe it.
  assert.equal(await onOf(board()), false, 'after a restart before it could be saved');
  await assert.rejects(turnOn(b, 'sandbox'), /The switch did not move/);
  assert.equal(await onOf(b, 'sandbox'), false);
  await chmod(folder, 0o700);
  assert.equal(await onOf(b), false, 'the next look saves the off');
  assert.equal(await onOf(board()), false);
});

test('two clicks at the same moment on two environments both count', async (t) => {
  const { board } = await place(t);
  const b = board();
  await Promise.all([turnOn(b, 'test'), turnOn(b, 'sandbox')]);
  assert.deepEqual([await onOf(b, 'test'), await onOf(b, 'sandbox')], [true, true]);
});

test('who can have it: only a test or sandbox environment the board can follow, clear of production', () => {
  const why = (list, name = 'x') => mayRelease(name, doc(list)).why ?? 'yes';
  for (const kind of ['test', 'sandbox', 'Sandbox']) assert.equal(why([['x', 'path: `a/`', `kind: ${kind}`]]), 'yes', kind);
  assert.equal(why([['x', 'path: `a/`', 'kind: production']]), 'production');
  for (const lines of [[], ['kind: staging'], ['kind: test', 'kind: production']]) assert.equal(why([['x', 'path: `a/`', ...lines]]), 'unknown', lines.join());
  // The name says nothing.
  assert.equal(why([['sandbox', 'path: `a/`']], 'sandbox'), 'unknown');
  const beside = (mine, theirs, kind = 'kind: production') => why([['x', `path: \`${mine}\``, 'kind: test'], ['live', `path: \`${theirs}\``, kind]]);
  for (const [mine, theirs] of [['deploy/', 'deploy/'], ['deploy/live/test/', 'deploy/live'], ['deploy/', 'deploy/live/'], ['./Deploy', 'deploy/'], ['a/', '.']]) assert.equal(beside(mine, theirs), 'around', `${mine} ${theirs}`);
  assert.equal(beside('deploy/live-test/', 'deploy/live/'), 'yes');
  assert.equal(beside('deploy/', 'deploy/live/', 'kind: something'), 'around', 'a kind that is not known counts as production');
  assert.equal(beside('deploy/', 'deploy/', 'kind: sandbox'), 'yes');
  assert.equal(why([['x', 'kind: test']]), 'unfollowable');
  assert.equal(why([['x', 'kind: test', 'reports: deployments']]), 'yes');
  assert.equal(why([['x', 'path: `a/`', 'kind: test']], 'other'), 'gone');
  assert.equal(why([['x', 'path: `a/`', 'kind: test'], ['x', 'path: `b/`', 'kind: production']]), 'production', 'a name that stands twice');
});

test('the server’s own rule refuses the rest, a document that was not read, and a board that has not built it', async (t) => {
  const { board } = await place(t);
  const b = board();
  const bad = doc([['live', 'path: `live/`', 'kind: production'], ['unknown', 'path: `u/`'], ['inside', 'path: `live/x/`', 'kind: test'], ['blind', 'kind: test']]);
  for (const name of ['live', 'unknown', 'inside', 'blind', 'nobody']) {
    await assert.rejects(turnOn(b, name, bad), /can’t release by itself/, name);
    await assert.rejects(b.set('p', { environment: name, at: '08:00' }, bad), /can’t release by itself/, `${name}: the time`);
  }
  await assert.rejects(turnOn(b, 'test', null), /has not read/);
  for (const request of [{}, { environment: 'test' }, { environment: 'test', on: 'yes' }, { environment: 'test', at: '24:00' }, { environment: 'test', on: true, at: '7:00' }]) await assert.rejects(b.set('p', request, usual), undefined, JSON.stringify(request));
  assert.equal(BUILT, true);
  const real = createReleaseSwitches({ root: (await place(t)).root, atStart: ['p'] });
  await turnOn(real);
  assert.equal(await onOf(real), true);
  const unbuilt = createReleaseSwitches({ root: (await place(t)).root, atStart: ['p'], built: false });
  await assert.rejects(turnOn(unbuilt), /coming later/);
  assert.equal((await unbuilt.look('p')).built, false);
});

test('a kind that changes to production turns it off for good, and a document that can’t be read doesn’t', async (t) => {
  const { board } = await place(t);
  const b = board();
  await turnOn(b);
  await turnOn(b, 'sandbox');
  assert.equal(Boolean((await b.look('p', null)).environments.test.on), true, 'not read: nothing changes');
  const changed = doc([['test', 'path: `test/`', 'kind: production']]);
  const seen = await b.look('p', changed);
  assert.deepEqual([seen.environments.test.on, seen.environments.test.why, seen.environments.sandbox.on, seen.environments.sandbox.why], [false, 'production', false, 'gone']);
  const back = await b.look('p', usual);
  assert.deepEqual([back.environments.test.on, back.environments.sandbox.on], [false, false], 'it does not come back by itself');
  assert.equal((await board().look('p', usual)).environments.test.on, false, 'also after a restart');
});

test('the next moment is the first that is still to come', () => {
  const at = (...parts) => new Date(2026, 4, 4, ...parts);
  assert.deepEqual(nextMoment('07:00', at(6, 59)), at(7, 0));
  assert.deepEqual(nextMoment('07:00', at(7, 0)), new Date(2026, 4, 5, 7, 0));
  assert.deepEqual(nextMoment('07:00', at(7, 1)), new Date(2026, 4, 5, 7, 0));
  assert.deepEqual(nextMoment('12:30', at(14, 0)), new Date(2026, 4, 5, 12, 30), 'a changed time that has passed');
  assert.deepEqual(nextMoment('00:00', at(23, 59)), new Date(2026, 4, 5, 0, 0));
});

test('on the days the clock changes there is exactly one moment, in another time zone', () => {
  const code = `import { nextMoment } from './src/release-switches.mjs';
    const all = (from, days) => { const out = []; let now = new Date(from); const end = +now + days * 864e5; while (now < end) { now = nextMoment('02:30', now); out.push(now.toLocaleString('sv')); } return out; };
    const second = nextMoment('02:30', new Date('2026-11-01T06:45:00Z')).toLocaleString('sv');
    console.log(JSON.stringify([all('2026-03-07T12:00:00', 1.5), all('2026-10-31T12:00:00', 1.5), second]));`;
  const [spring, autumn, second] = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8', timeout: 20_000 }));
  assert.deepEqual(spring, ['2026-03-08 03:30:00', '2026-03-09 02:30:00']);
  assert.deepEqual(autumn, ['2026-11-01 02:30:00', '2026-11-02 02:30:00']);
  // 01:45 for the second time is before 02:30, which comes once.
  assert.equal(second, '2026-11-01 02:30:00');
});

test('the page gets per environment what the card says', () => {
  const releases = { environments: usual.map((e) => ({ ...e, rows: [], pending: e.name === 'test' ? { withLines: [{ tickets: [1, 2] }], withoutLines: [{ tickets: [3] }] } : null })) };
  const since = '2026-05-04T10:00:00.000Z';
  const view = { built: true, says: null, failed: null, environments: { test: { on: true, at: '07:00', since, why: null }, production: { on: true, at: '07:00', since, why: null }, old: { on: false, at: '07:00', why: 'gone' } } };
  const real = withSwitches(releases, view);
  assert.deepEqual(real.environments.map((e) => [e.auto.show, e.auto.on, e.auto.waits]), [['switch', false, 0], ['switch', true, 3], ['never', false, 0]]);
  assert.deepEqual(real.switchNotes, ['old']);
  const only = withSwitches({ environments: doc([['live', 'path: `live/`', 'kind: production']]) }, { ...view, environments: {} });
  assert.equal(only.environments[0].auto.show, null, 'a project with only production sees nothing new');
});

test('auto-merge holds every pull request that touches the path of an environment, also with this switch on', async (t) => {
  const { board } = await place(t);
  const b = board();
  await turnOn(b);
  for (const env of usual) {
    const card = { number: 1, pr: { number: 2, state: 'OPEN', files: [`${env.path}version.txt`], filesComplete: true } };
    const why = autoMergeBlocks(card, { environments: usual, position: 'all', rulesSeen: [] });
    assert.ok(why.some((w) => w.id === 'environment'), env.name);
  }
});

test('a document without text changes nothing, and no document names no environment', async (t) => {
  assert.equal(environmentsRead({ doc: { text: null }, environments: [] }), null);
  assert.deepEqual(environmentsRead(null), []);
  assert.deepEqual(environmentsRead({ doc: { text: '' }, environments: [] }), []);
  const { board } = await place(t);
  const b = board();
  await turnOn(b);
  assert.equal((await b.look('p', environmentsRead({ doc: { text: null }, environments: [] }))).environments.test.on, true);
});

test('a time that is no text counts as no switch, and only a part that was read gives no number', async (t) => {
  const { root, file, board } = await place(t);
  await mkdir(join(root, 'data', 'p', 'auto-merge'), { recursive: true });
  await writeFile(file, JSON.stringify({ environments: { test: { on: false, changedAt: '2026-05-04T10:00:00.000Z', at: ['07:00'] } } }));
  const view = await board().look('p');
  assert.deepEqual(view.environments, {});
  const releases = { environments: [{ ...usual[1], rows: [], pending: { more: true, withLines: [{ tickets: [1] }], withoutLines: [] } }] };
  assert.equal(withSwitches(releases, view).environments[0].auto.waits, 0);
});

/** The document as the server reads it, with a sandbox inside deploy/ and these lines under production. */
const beside = (...items) => environmentsRead(releasesOf({ repo: 'o/r', doc: { text: `## Environments\n- \`sandbox\`: invented\n  - path: \`deploy/sandbox/\`\n  - kind: sandbox\n${items.join('\n')}\n` } }));
const production = (...lines) => ['- `production`: invented', '  - kind: production', ...lines.map((l) => `  - ${l}`)].join('\n');

test('a path of production that is not one plain folder counts as touching every path', () => {
  for (const lines of [['path: /'], ['path: `/`'], ['path: `live/`', 'path: `deploy/`'], ['path: `live/`, `deploy/`'], ['path: `deploy/` (the shop)'], ['path: `deploy/a/../sandbox/`'], ['path: `deploy/./sandbox/`'], ['path: `deploy/.`'],
    ['path: `deploy//sandbox/`'], ['path: `deploy/**`'], ['path: [deploy](deploy/)']]) {
    const may = mayRelease('sandbox', beside(production(...lines)));
    assert.deepEqual(may, { can: false, why: 'unclear', with: 'production' }, lines.join(' and '));
  }
  // An item without a colon is no card, and counts as an environment whose kind isn't known.
  assert.equal(mayRelease('sandbox', beside('- Production for customers', '  - kind: production', '  - path: `deploy/`')).why, 'around');
  assert.equal(mayRelease('sandbox', beside('- Production for customers', '  - path: `deploy//`')).why, 'unclear');
  // Written plainly, in each way, it is read.
  for (const path of ['path: `other/`', 'path: ./other', 'path: `apps/my-shop_2.0/`']) assert.deepEqual(mayRelease('sandbox', beside(production(path))), { can: true }, path);
  assert.equal(mayRelease('sandbox', beside(production('path: `.`'))).why, 'around');
});

test('a test environment whose own path can’t be read has no switch next to production', () => {
  const own = (path) => mayRelease('a', doc([['a', `path: ${path}`, 'kind: test'], ['live', 'path: `live/`', 'kind: production']]));
  assert.deepEqual(own('`x/../live/`'), { can: false, why: 'unclear', with: 'a' });
  assert.equal(own('/').why, 'unclear');
});

test('why the board turned a switch off stays until its OK, also after a click on another one', async (t) => {
  const { file, board } = await place(t);
  const b = board();
  await turnOn(b, 'test');
  await turnOn(b, 'sandbox');
  await writeFile(file, `${await readFile(file, 'utf8')}\n`);
  // This click finds the change itself.
  await turnOn(b, 'test');
  let { environments } = await b.look('p');
  assert.deepEqual([environments.test.on, environments.test.why, environments.sandbox.on, environments.sandbox.why], [true, null, false, 'outside']);
  assert.match(await b.set('p', { environment: 'sandbox', at: '08:00' }, usual), /08:00\. Release by itself is off\./);
  assert.equal((await board().look('p')).environments.sandbox.why, 'outside', 'also after a restart');
  await b.set('p', { environment: 'sandbox', on: false }, usual);
  ({ environments } = await b.look('p'));
  assert.deepEqual([environments.sandbox.on, environments.sandbox.why, environments.sandbox.at], [false, null, '08:00']);
});

test('a time sent to a switch that is off leaves it off', async (t) => {
  const { board } = await place(t);
  const b = board();
  await b.set('p', { environment: 'test', at: '08:00' }, usual);
  assert.equal(await onOf(b), false);
  assert.equal(await onOf(board()), false);
});

test('an old file that comes back after a start without a file stays off', async (t) => {
  const { file, board } = await place(t);
  await turnOn(board());
  const old = await readFile(file, 'utf8');
  await rm(file);
  assert.equal(await onOf(board()), false);
  await writeFile(file, old);
  assert.equal(await onOf(board()), false);
});

test('when only the record can’t be saved, the file goes back and the switch does not move', async (t) => {
  const { root, file, board } = await place(t);
  const b = board();
  await turnOn(b, 'test');
  const before = JSON.parse(await readFile(file, 'utf8'));
  await removeTempDir(join(root, 'record'));
  await writeFile(join(root, 'record'), 'no folder');
  await assert.rejects(turnOn(b, 'sandbox'), /did not move/);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), before);
  assert.equal(await onOf(b, 'sandbox'), false);
});

test('a click on the switch that comes while an ask is being saved waits for it', async (t) => {
  const { board } = await place(t);
  const b = board();
  await turnOn(b);
  const order = [];
  let finish;
  const saving = new Promise((resolve) => (finish = resolve));
  let started;
  const inside = new Promise((resolve) => (started = resolve));
  const work = b.whileOn('p', 'test', usual, async () => {
    started();
    await saving;
    order.push('saved');
  });
  await inside;
  const click = b.set('p', { environment: 'test', on: false }, usual).then(() => order.push('off'));
  // Long enough for a click that doesn't wait to be done.
  await new Promise((resolve) => setTimeout(resolve, 200));
  finish();
  await Promise.all([work, click]);
  assert.deepEqual(order, ['saved', 'off']);
});

test('“while on” holds on a board that can’t release yet, whatever the file says', async (t) => {
  const { board } = await place(t);
  await turnOn(board());
  assert.deepEqual(await board({ built: false }).whileOn('p', 'test', usual, () => 'ran'), { held: true });
});

test('while production names no folder, no environment can have it, and the card says which line is missing', () => {
  const list = doc([['sandbox', 'path: `sand/`', 'kind: sandbox'], ['reported', 'kind: test', 'reports: deployments'], ['live', 'kind: production']]);
  for (const name of ['sandbox', 'reported']) assert.deepEqual(mayRelease(name, list), { can: false, why: 'nopath', with: 'live' }, name);
  const shown = withSwitches({ environments: list }, { environments: {}, built: true, says: null, failed: null });
  assert.deepEqual(shown.environments.map((e) => [e.auto.show, e.auto.with]), [['nopath', 'live'], ['nopath', 'live'], ['never', undefined]]);
  assert.match(releaseSwitchHtml(shown.environments[0], {}), /names no <code>path<\/code> for <code>live<\/code>, which counts as production/);
  // One whose kind isn’t known counts as production here too.
  assert.equal(mayRelease('sandbox', doc([['sandbox', 'path: `sand/`', 'kind: sandbox'], ['other']])).why, 'nopath');
});
