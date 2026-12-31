// The releases that were asked (AB-314): written down once, and held in doubt. Every project here is invented.
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPauses } from '../src/pause.mjs';
import { askRelease, createReleaseAsks, tendRelease } from '../src/release-asks.mjs';
import { createReleaseSwitches } from '../src/release-switches.mjs';
import { removeTempDir } from './temp-dir.mjs';

const at = (day, h, m = 0) => new Date(2026, 4, day, h, m).getTime();
const environments = [{ name: 'sandbox', kind: 'sandbox', reports: true }];
const facts = { reports: true, takes: 30, deployments: [], readAt: at(3, 7), rows: [], news: true, checks: 'pass', commit: 'c'.repeat(40), tickets: [], pause: { paused: false, since: null, changedAt: null } };

async function board(t, { on = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'release-asks-'));
  t.after(() => removeTempDir(root));
  let clock = at(1, 9);
  const pauses = createPauses({ root, demo: true, now: () => new Date(clock) });
  const switches = createReleaseSwitches({ root, demo: true, now: () => new Date(clock) });
  if (on) await switches.set('p', { environment: 'sandbox', on: true }, environments);
  clock = at(3, 7);
  const asks = createReleaseAsks({ root });
  const ask = (by, now = at(3, 7), more = {}) => askRelease({ pauses, switches, asks, id: 'p', environment: 'sandbox', by, facts: { ...facts, ...more }, now });
  return { root, file: join(root, 'data', 'p', 'auto-merge', 'release-asks.json'), pauses, switches, asks, ask };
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
  const again = createReleaseAsks({ root: b.root });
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
  const withdrawn = await tendRelease({ asks: b.asks, id: 'p', environment: 'sandbox', on: false, facts, now: at(3, 7, 11) });
  assert.equal(withdrawn.value.withdrawn, new Date(at(3, 7, 11)).toISOString());
  assert.equal((await b.ask('you', at(3, 7, 12))).asked.n, 3);
});
