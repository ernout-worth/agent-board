// The releases that were asked (AB-314): written down once, and held in doubt. Every project here is invented.
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPauses } from '../src/pause.mjs';
import { RECORD_ENV } from '../src/own-record.mjs';
import { askRelease, clickSwitch, createReleaseAsks, NUMBERS, tendRelease } from '../src/release-asks.mjs';
import { ownRecord } from '../src/own-record.mjs';
import { createReleaseSwitches } from '../src/release-switches.mjs';
import { removeTempDir } from './temp-dir.mjs';

const at = (day, h, m = 0) => new Date(2026, 4, day, h, m).getTime();
const environments = [{ name: 'sandbox', kind: 'sandbox', reports: true }];
const playing = { paused: false, since: null, changedAt: null };
const facts = { environments, reports: true, takes: 30, deployments: [], readAt: at(3, 7), rows: [], news: true, checks: 'pass', commit: 'c'.repeat(40), tickets: [] };

// The board's own record stands in a temporary place too.
const records = await mkdtemp(join(tmpdir(), 'release-asks-record-'));
process.env[RECORD_ENV] = records;
test.after(() => removeTempDir(records));

async function board(t, { on = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'release-asks-'));
  t.after(() => removeTempDir(root));
  let clock = at(1, 9);
  const pauses = createPauses({ root, demo: true, now: () => new Date(clock) });
  const switches = createReleaseSwitches({ root, demo: true, now: () => new Date(clock) });
  if (on) await switches.set('p', { environment: 'sandbox', on: true }, environments);
  clock = at(3, 6);
  const asks = createReleaseAsks({ root, now: () => new Date(clock) });
  // A board that was running before the moment, or one that starts at `start`.
  const restart = (start) => createReleaseAsks({ root, now: () => new Date(start) });
  const click = (request, now, of = asks) => clickSwitch({ switches, asks: of, id: 'p', request: { environment: 'sandbox', ...request }, environments, pause: playing, facts, now });
  const set = (when) => { clock = when; };
  const ask = (by, now = at(3, 7), more = {}, of = asks) => askRelease({ pauses, switches, asks: of, id: 'p', environment: 'sandbox', by, facts: { ...facts, ...more }, now });
  return { root, file: join(root, 'data', 'p', 'auto-merge', 'release-asks.json'), pauses, switches, asks, ask, restart, click, set };
}

test('two clicks at once, and a click at the moment itself, give one ask', async (t) => {
  const b = await board(t);
  const [one, two] = await Promise.all([b.ask('you'), b.ask('you')]);
  assert.deepEqual([one.asked?.n, two.held], [1, 'busy']);
  const c = await board(t);
  const [click, daily] = await Promise.all([c.ask('you'), c.ask('daily')]);
  assert.deepEqual([click.asked?.by, daily.held], ['you', 'busy']);
  const kept = (await c.asks.look('p')).environments.sandbox;
  assert.deepEqual([kept.ask.n, kept.moment.result, kept.moment.why], [1, 'held', 'busy']);
});

test('a click on Pause or on the switch in between gives no ask', async (t) => {
  const b = await board(t);
  const [, held] = await Promise.all([b.pauses.set('p', true), b.ask('you')]);
  assert.deepEqual(held, { held: 'paused' });
  const c = await board(t);
  const [, off] = await Promise.all([c.switches.set('p', { environment: 'sandbox', on: false }, environments), c.ask('you')]);
  assert.deepEqual(off, { held: 'off' });
  for (const one of [b, c]) assert.deepEqual((await one.asks.look('p')).environments, {});
});

test('a daily moment is written down once, also by a board that starts again', async (t) => {
  const b = await board(t);
  const first = await b.ask('daily');
  assert.deepEqual([first.asked.by, first.asked.moment], ['daily', new Date(at(3, 7)).toISOString()]);
  const again = b.restart(at(3, 7, 30));
  const second = await askRelease({ ...b, asks: again, id: 'p', environment: 'sandbox', by: 'daily', facts, now: at(3, 8) });
  assert.deepEqual(second, {});
  assert.equal(JSON.parse(await readFile(b.file, 'utf8')).next, 2);
});

test('two writes at once go one after the other, also outside the line of the pause', async (t) => {
  const b = await board(t);
  const write = (name) => b.asks.change('p', name, (one, n) => ({ one: { ask: { n, by: 'you', at: new Date(at(3, 7)).toISOString() } }, value: n }));
  assert.deepEqual((await Promise.all([write('sandbox'), write('test')])).map((r) => r.value), [1, 2]);
  assert.deepEqual(Object.keys((await b.asks.look('p')).environments), ['sandbox', 'test']);
});

test('a held click writes nothing', async (t) => {
  const b = await board(t);
  assert.deepEqual(await b.ask('you', at(3, 7), { news: false }), { held: 'nothing' });
  await assert.rejects(readFile(b.file), { code: 'ENOENT' });
});

test('a file of asks that can’t be read, or changed outside the board, holds every ask', async (t) => {
  const spoils = {
    'no JSON': (file) => writeFile(file, 'not json'),
    'not a file of asks': (file) => writeFile(file, '{"environments": []}'),
    'a start time that is none': (file) => writeFile(file, '{"next": 1, "environments": {}, "unprovenBefore": "soon"}'),
    'an ask without a number': (file) => writeFile(file, '{"next": 1, "environments": {"sandbox": {"ask": {"by": "you"}}}}'),
    'a link to nothing': (file) => symlink(`${file}.gone`, file),
    unreadable: async (file) => { await writeFile(file, '{}'); await chmod(file, 0o000); },
  };
  for (const [name, spoil] of Object.entries(spoils)) {
    const b = await board(t);
    await mkdir(join(b.root, 'data', 'p', 'auto-merge'), { recursive: true });
    await spoil(b.file);
    for (const by of ['you', 'daily', 'lead']) assert.equal((await b.ask(by)).held, 'unread', `${name}: ${by}`);
    assert.match((await b.asks.look('p')).notice, /can’t read data\/p\/auto-merge\/release-asks\.json/, name);
  }
  for (const [name, spoil] of [['changed', (file) => writeFile(file, '{"next": 1, "environments": {}}')], ['removed', (file) => rm(file)]]) {
    const b = await board(t);
    await b.ask('you');
    await spoil(b.file);
    assert.equal((await b.ask('you', at(3, 8))).held, 'unread', name);
    assert.match((await b.asks.look('p')).notice, /changed outside the board/, name);
  }
});

test('not begun: your click asks anew with the next number; a switch that goes off withdraws', async (t) => {
  const b = await board(t);
  await b.ask('you');
  assert.equal((await b.ask('you', at(3, 7, 9))).held, 'busy');
  assert.equal((await b.ask('you', at(3, 7, 10))).asked.n, 2);
  const withdrawn = await tendRelease({ asks: b.asks, id: 'p', environment: 'sandbox', sw: { on: false }, pause: playing, facts, now: at(3, 7, 11) });
  assert.equal(withdrawn.value.withdrawn, new Date(at(3, 7, 11)).toISOString());
  assert.equal((await b.ask('you', at(3, 7, 12))).asked.n, 3);
});

const kept = async (b, asks = b.asks) => (await asks.look('p')).environments.sandbox;

test('a click on the switch withdraws the open ask at once, also off and on again', async (t) => {
  const b = await board(t);
  await b.ask('you');
  await b.click({ on: false }, at(3, 7, 1));
  assert.equal((await kept(b)).ask.withdrawn, new Date(at(3, 7, 1)).toISOString());
  const c = await board(t);
  await c.ask('you');
  await c.switches.set('p', { environment: 'sandbox', on: false }, environments);
  c.set(at(3, 7, 2));
  await c.switches.set('p', { environment: 'sandbox', on: true }, environments);
  assert.equal((await c.ask('you', at(3, 7, 3))).asked.n, 2, 'the old ask no longer stands, also without a look in between');
});

test('the environment must still be one that may release, by the document as just read', async (t) => {
  const b = await board(t);
  const production = [{ name: 'sandbox', kind: 'production', reports: true }];
  assert.deepEqual(await b.ask('you', at(3, 7), { environments: production }), { held: 'off' });
  assert.equal((await b.switches.look('p')).environments.sandbox.on, false, 'and it is turned off');
  const c = await board(t);
  for (const more of [{ environments: null }, { unread: true }, { deployments: undefined }, { reports: false, rows: undefined }]) {
    assert.deepEqual(await c.ask('you', at(3, 7), more), { held: 'news-unknown' }, Object.keys(more).join());
  }
});

test('a daily moment waits for GitHub: what was read before settles nothing', async (t) => {
  const b = await board(t);
  assert.deepEqual(await b.ask('daily', at(3, 7), { unread: true, checks: 'fail' }), { held: 'news-unknown' });
  assert.equal((await b.asks.look('p')).environments.sandbox.moment.result, 'waiting');
  assert.equal((await b.ask('daily', at(3, 7, 5))).asked.by, 'daily');
});

test('a time written while the clock stood far ahead does not hold the daily moment that long', async (t) => {
  const b = await board(t);
  await b.click({ on: true }, at(3, 6), b.restart(at(400, 9)));
  assert.equal((await b.ask('daily', at(3, 7), {}, b.restart(at(3, 6, 40)))).asked?.by, 'daily');
});

test('Play that was pressed after the facts were read still counts', async (t) => {
  const b = await board(t);
  b.set(at(3, 7, 1));
  await b.pauses.set('p', true);
  await b.pauses.set('p', false);
  assert.deepEqual(await b.ask('daily', at(3, 7, 2)), {}, 'the moment was on pause');
});

test('after a start, a moment that had passed needs a file the board can stand behind', async (t) => {
  const spoils = {
    gone: (b) => rm(b.file),
    changed: (b) => writeFile(b.file, '{"next": 1, "environments": {}}'),
    'never there': null,
  };
  for (const [name, spoil] of Object.entries(spoils)) {
    const b = await board(t);
    if (spoil) {
      await b.ask('daily');
      await spoil(b);
    }
    const asks = b.restart(at(3, 9));
    assert.deepEqual(await b.ask('daily', at(3, 9), {}, asks), { held: 'no-record' }, name);
    assert.deepEqual([(await kept(b, asks)).moment.result, (await kept(b, asks)).moment.why], ['held', 'no-record'], name);
    assert.equal((await b.ask('you', at(3, 9, 1), {}, asks)).asked.by, 'you', `${name}: your click still works`);
    await tendRelease({ asks, id: 'p', environment: 'sandbox', sw: { on: false }, pause: playing, facts, now: at(3, 9, 2) });
    assert.equal((await b.ask('daily', at(4, 7), {}, asks)).asked?.by, 'daily', `${name}: the next moment counts`);
  }
});

test('turning the switch on writes the file, so a first moment that was missed still goes', async (t) => {
  const b = await board(t, { on: false });
  b.set(at(1, 9));
  await b.click({ on: true }, at(1, 9));
  const asks = b.restart(at(3, 9));
  assert.equal((await b.ask('daily', at(3, 9), {}, asks)).asked.late, true);
});

test('a click on the switch that moved gives its sentence, also when the file of asks can’t be written', async (t) => {
  const b = await board(t);
  await b.ask('you');
  const folder = join(b.root, 'data', 'p', 'auto-merge');
  await chmod(folder, 0o500);
  t.after(() => chmod(folder, 0o700).catch(() => {}));
  assert.match(await b.click({ on: false }, at(3, 7, 1)), /Release by itself is off/);
  assert.equal((await kept(b)).ask.withdrawn, undefined);
  await chmod(folder, 0o700);
  await tendRelease({ asks: b.asks, id: 'p', environment: 'sandbox', sw: { on: false }, pause: playing, facts, now: at(3, 7, 2) });
  assert.equal((await kept(b)).ask.withdrawn, new Date(at(3, 7, 2)).toISOString(), 'the next look withdraws it');
});

test('a click that writes a new file does not make a passed moment believable at the next start', async (t) => {
  const b = await board(t);
  const first = b.restart(at(3, 9));
  assert.equal((await b.ask('you', at(3, 9, 1), {}, first)).asked.by, 'you');
  await tendRelease({ asks: first, id: 'p', environment: 'sandbox', sw: { on: false }, pause: playing, facts, now: at(3, 9, 2) });
  const second = b.restart(at(3, 10));
  assert.deepEqual(await b.ask('daily', at(3, 10), {}, second), { held: 'no-record' });
  assert.equal((await b.ask('daily', at(4, 7), {}, second)).asked.by, 'daily');
});

test('after a start, an ask the board can’t tie to its record is marked, and the mark stays', async (t) => {
  const b = await board(t);
  await b.ask('you');
  assert.equal((await b.restart(at(3, 8)).look('p')).environments.sandbox.ask.unproven, undefined, 'its own file');
  await writeFile(b.file, JSON.stringify({ next: 9, environments: { sandbox: { ask: { n: 8, by: 'you', at: new Date(at(3, 7)).toISOString(), after: null } }, test: {} } }));
  const doubting = b.restart(at(3, 9));
  const ask = (await kept(b, doubting)).ask;
  assert.equal(ask.unproven, true);
  assert.equal((await b.ask('you', at(3, 9, 1), {}, doubting)).asked.n, 9, 'your click asks anew');
  assert.equal((await kept(b, doubting)).ask.unproven, undefined);
  // Saved with another write, the mark is still there at the start after that.
  const c = await board(t);
  await c.ask('you');
  await writeFile(c.file, '{"next": 5, "environments": {"sandbox": {"ask": {"n": 4, "by": "you", "at": "2026-05-03T05:00:00.000Z"}}}}');
  await c.asks.look('p');
  const second = c.restart(at(3, 9));
  await second.change('p', 'test', () => ({ one: {} }));
  assert.equal((await kept(c, c.restart(at(3, 10)))).ask.unproven, true);
});

test('a number is never used twice, also not when the file is gone', async (t) => {
  const b = await board(t);
  await b.ask('you');
  await b.ask('you', at(3, 7, 10));
  await rm(b.file);
  assert.equal((await b.ask('you', at(3, 9), {}, b.restart(at(3, 9)))).asked.n, 3);
  // A number record that says nothing takes no number back.
  await writeFile(b.file, '{"next": 7, "environments": {}}');
  assert.equal((await b.ask('you', at(3, 9, 30), {}, b.restart(at(3, 9, 30)))).asked.n, 7);
  await ownRecord(b.root).keepNumber('p', NUMBERS, 'many');
  assert.equal(await ownRecord(b.root).number('p', NUMBERS), 0);
});

test('what the lead wrote about an ask holds your click and the daily moment, and is not saved with it', async (t) => {
  const b = await board(t);
  await b.ask('you');
  const note = { n: 1, text: 'The build job fails.' };
  for (const by of ['you', 'daily', 'lead']) assert.equal((await b.ask(by, at(3, 8), { note })).held, 'busy', by);
  assert.equal((await kept(b)).ask.note, undefined);
  assert.equal((await b.ask('you', at(3, 8, 1), { note: { n: 7, text: 'about another' } })).asked.n, 2);
});
