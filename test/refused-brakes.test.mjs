// How often the reader of refused reports looks and asks GitHub (AB-300, with AB-305). Everything here is invented.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LOOK_EVERY, refusedReader } from '../src/refused-watch.mjs';
import { removeTempDir } from './temp-dir.mjs';

const project = { id: 'p', name: 'Invented', repo: 'o/r', dir: 'code' };

async function world(t, state, fail = () => {}) {
  const root = await mkdtemp(join(tmpdir(), 'refused-brakes-'));
  t.after(() => removeTempDir(root));
  const w = { time: 0, sessions: 0, asked: 0 };
  const look = refusedReader({
    root, projects: [project], now: () => w.time,
    sessions: async () => (w.sessions++, { reviewSessions: [] }),
    unheard: async () => [5],
    read: async () => (w.asked++, fail(), { prs: [{ number: 5, state }] }),
    build: async () => ({ cards: [] }),
  });
  w.look = look;
  /** As `watch` does: a look every 2 seconds. */
  w.run = async (ms) => {
    for (const end = w.time + ms; w.time < end; w.time += 2000) await look(project);
  };
  return w;
}

test('the sessions are read and GitHub is asked once in half a minute, not every look', async (t) => {
  const w = await world(t, 'OPEN');
  await w.run(4 * LOOK_EVERY);
  assert.deepEqual([w.sessions, w.asked], [4, 4]);
});

test('after a reading that failed the next call asks again, so an empty answer never looks like GitHub being back', async (t) => {
  const w = await world(t, 'OPEN', () => { throw new Error('invented outage'); });
  await assert.rejects(w.look(project), /invented outage/);
  w.time += 2000;
  await assert.rejects(w.look(project), /invented outage/);
});

test('a pull request that is closed is not asked about again', async (t) => {
  const w = await world(t, 'MERGED');
  await w.run(4 * LOOK_EVERY);
  assert.deepEqual([w.sessions, w.asked], [4, 1]);
});
