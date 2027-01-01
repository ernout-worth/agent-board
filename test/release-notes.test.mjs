// What the lead says about a release and what the board tells the lead (AB-315). Everything is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { noteRelease, readReleaseNotes, releaseEvents, takeRelease, TEXT_MAX, wantRelease, warnRelease, warnStands } from '../src/release-notes.mjs';
import { removeTempDir } from './temp-dir.mjs';

const iso = (h, m = 0) => new Date(Date.UTC(2026, 4, 3, h, m)).toISOString();
const now = new Date(iso(9));
const known = { environments: ['sandbox', 'test'], asks: { sandbox: { n: 4 } } };

async function place(t) {
  const root = await mkdtemp(join(tmpdir(), 'release-notes-'));
  t.after(() => removeTempDir(root));
  const file = join(root, 'data', 'p', 'release-notes.json');
  return { root, file, text: () => readFile(file, 'utf8').catch(() => null), entry: async (name = 'sandbox') => (await readReleaseNotes(root, 'p')).environments[name] };
}

test('each command writes its own line, and none of them anything in the folder of the switches', async (t) => {
  const { root, entry } = await place(t);
  assert.deepEqual(await readReleaseNotes(root, 'p'), { environments: {}, notice: null });
  await wantRelease(root, 'p', { environment: 'sandbox', reason: '  The orders are done. ', known, now });
  await takeRelease(root, 'p', { environment: 'sandbox', n: 4, known });
  await noteRelease(root, 'p', { environment: 'sandbox', n: 4, why: 'The <build> job fails.', known, now });
  await warnRelease(root, 'p', { environment: 'sandbox', what: 'The orders are emptied.', known, now });
  assert.deepEqual(await entry(), {
    want: { reason: 'The orders are done.', at: now.toISOString() },
    taken: 4,
    note: { n: 4, text: 'The <build> job fails.', at: now.toISOString() },
    warn: { text: 'The orders are emptied.', at: now.toISOString() },
  });
  await warnRelease(root, 'p', { environment: 'sandbox', what: 'off', known, now });
  assert.deepEqual(Object.keys(await entry()), ['want', 'taken', 'note']);
  await warnRelease(root, 'p', { environment: 'test', what: 'Invented.', known, now });
  assert.equal((await entry('test')).warn.text, 'Invented.');
  assert.equal((await entry()).taken, 4, 'one environment does not write over another');
  assert.deepEqual(await readdir(join(root, 'data', 'p')), ['release-notes.json']);
});

test('a wrong environment, number or text is refused, and nothing is written', async (t) => {
  const { root, text } = await place(t);
  const wrong = [
    () => wantRelease(root, 'p', { environment: 'winkel', reason: 'x', known }),
    () => warnRelease(root, 'p', { environment: '__proto__', what: 'x', known }),
    () => takeRelease(root, 'p', { environment: 'sandbox', n: 3, known }),
    () => takeRelease(root, 'p', { environment: 'test', n: 4, known }),
    () => noteRelease(root, 'p', { environment: 'sandbox', n: 5, why: 'x', known }),
    () => noteRelease(root, 'p', { environment: 'sandbox', n: 4, why: '   ', known }),
    () => wantRelease(root, 'p', { environment: 'sandbox', reason: 'x'.repeat(TEXT_MAX + 1), known }),
    () => wantRelease(root, 'p', { environment: 'sandbox', reason: 'two\nlines', known }),
    () => warnRelease(root, 'p', { environment: 'sandbox', what: undefined, known }),
  ];
  for (const [i, one] of wrong.entries()) await assert.rejects(async () => one(), Error, String(i));
  assert.equal(await text(), null);
  await wantRelease(root, 'p', { environment: 'sandbox', reason: 'x'.repeat(TEXT_MAX), known });
});

test('a file that can’t be read says so and is not written over; what is not as a command writes it does not count', async (t) => {
  const { root, file, text, entry } = await place(t);
  await mkdir(join(root, 'data', 'p'), { recursive: true });
  for (const broken of ['no JSON', '[]', '{"environments":[]}']) {
    await writeFile(file, broken);
    assert.match((await readReleaseNotes(root, 'p')).notice, /release-notes\.json is not a file of notes/, broken);
    await assert.rejects(takeRelease(root, 'p', { environment: 'sandbox', n: 4, known }), /nothing was written/);
    assert.equal(await text(), broken);
  }
  await writeFile(file, JSON.stringify({ environments: { sandbox: { want: { reason: 'x' }, taken: '4', note: { n: 4, text: 7, at: iso(8) }, warn: { text: 'x'.repeat(TEXT_MAX + 1), at: iso(8) } } } }));
  assert.deepEqual(await entry(), {});
});

test('a link that points nowhere is not “no file”', async (t) => {
  const { root, file } = await place(t);
  await mkdir(join(root, 'data', 'p'), { recursive: true });
  await symlink(join(root, 'nowhere'), file);
  assert.match((await readReleaseNotes(root, 'p')).notice, /can’t be opened/);
});

const ask = (more = {}) => ({ n: 4, by: 'you', at: iso(7), after: 5, commit: 'a'.repeat(40), tickets: [], ...more });
const deployment = (id, state, when) => ({ databaseId: id, createdAt: when, commitOid: 'b'.repeat(40), statuses: { nodes: [{ state, createdAt: when }] } });
const env = (more = {}) => ({ name: 'sandbox', sw: { on: true, since: iso(6) }, ask: ask(), facts: { reports: true, deployments: [], takes: 30, readAt: Date.parse(iso(9)) }, ...more });
const events = (one, { notes = {}, paused = false } = {}) => releaseEvents({ environments: [one], notes, paused, now: Date.parse(iso(9)) });

test('watch hears an ask nobody took, once by its key, and not on pause', () => {
  const [one] = events(env());
  assert.deepEqual([one.key, one.kind, one.n, one.by, one.commit], ['release:sandbox:4', 'release', 4, 'you', 'a'.repeat(40)]);
  assert.equal(events(env({ ask: ask({ by: 'lead', reason: 'Orders done.' }) }))[0].reason, 'Orders done.');
  assert.deepEqual(events(env(), { paused: true }), []);
});

test('nothing for an ask that was taken, withdrawn, not proven, or of before the switch', () => {
  assert.deepEqual(events(env(), { notes: { sandbox: { taken: 4 } } }), []);
  assert.equal(events(env(), { notes: { sandbox: { taken: 3 } } }).length, 1, 'an ask that replaced the taken one');
  for (const more of [{ withdrawn: iso(8) }, { unproven: true }]) assert.deepEqual(events(env({ ask: ask(more) })), [], Object.keys(more)[0]);
  for (const sw of [{ on: false }, { on: false, since: iso(6) }]) assert.deepEqual(events(env({ sw })), []);
  assert.deepEqual(events(env({ sw: { on: true, since: iso(8) } })), []);
  assert.deepEqual(events(env({ ask: undefined })), []);
});

test('watch hears of the asked release that failed or went quiet, and of no other', () => {
  const of = (state, when, more = {}) => events(env({ facts: { reports: true, deployments: [deployment(6, state, when)], takes: 30, readAt: Date.parse(iso(9)) }, ...more }));
  assert.deepEqual(of('FAILURE', iso(8)).map((e) => [e.key, e.how, e.n]), [['release-ended:sandbox:6', 'failed', 4]]);
  assert.deepEqual(of('IN_PROGRESS', iso(8)).map((e) => e.how), ['quiet']);
  assert.deepEqual(of('IN_PROGRESS', iso(8, 45)), []);
  assert.deepEqual(of('SUCCESS', iso(8)), []);
  assert.deepEqual(of('FAILURE', iso(8), { ask: undefined }), []);
});

test('watch hears that the board did not take the lead’s own moment, with the reason', () => {
  const refused = (result) => events(env({ ask: undefined, wanted: { moment: iso(8), result, why: 'stands' } }));
  assert.deepEqual(refused('held').map((e) => [e.key, e.why]), [[`release-refused:sandbox:${iso(8)}`, 'stands']]);
  for (const result of ['asked', 'waiting']) assert.deepEqual(refused(result), [], result);
});

test('a warning stands until a release, or without reports a build, that came after it', () => {
  const warn = { text: 'x', at: iso(8) };
  const done = (when) => deployment(1, 'SUCCESS', when);
  const stands = (more) => warnStands(warn, { reports: true, deployments: [], now: Date.parse(iso(12)), ...more });
  assert.equal(stands({}), true);
  assert.equal(stands({ deployments: [done(iso(7))] }), true);
  assert.equal(stands({ deployments: [deployment(2, 'FAILURE', iso(9))] }), true);
  assert.equal(stands({ deployments: [done(iso(9))] }), false);
  assert.equal(stands({ deployments: undefined }), true, 'not read');
  assert.equal(stands({ reports: false, rows: [{ kind: 'build', at: iso(7) }, { kind: 'change', at: iso(9) }] }), true);
  assert.equal(stands({ reports: false, rows: [{ kind: 'build', at: iso(9) }] }), false);
  assert.equal(warnStands(undefined, { reports: true }), false);
});
