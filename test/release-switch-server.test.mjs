// The route of "Release by itself" (AB-313), on the board's own server: a real project on the invented GitHub, and the demo.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ownRecord } from '../src/own-record.mjs';
import { board } from './board-on-fake.mjs';
import { pull } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

const releases = '# Releases\n\n## Environments\n- `sandbox`: x\n  - kind: sandbox\n  - path: `a/`\n- `live`: x\n  - kind: production\n  - path: `b/`\n';

test('a real project: the card says it, the server refuses it, and so another origin and content type', async (t) => {
  const b = await board(t, { start: { releases } });
  const [sandbox, live] = (await b.get()).releases.environments;
  assert.deepEqual([sandbox.auto.show, sandbox.auto.built, sandbox.auto.on, live.auto.show], ['switch', false, false, 'never']);
  const refused = await b.post('release-switch', { environment: 'sandbox', on: true });
  assert.deepEqual([refused.status, /coming later/.test(refused.text)], [409, true], refused.text);
  const send = (headers) => fetch(`${b.base}/api/projects/p/release-switch`, { method: 'POST', headers, body: JSON.stringify({ environment: 'sandbox', on: false }) });
  assert.equal((await send({ 'content-type': 'application/json', origin: 'http://example.test' })).status, 403);
  assert.equal((await send({ 'content-type': 'text/plain', origin: b.base })).status, 403);
  assert.equal((await send({ 'content-type': 'application/json', origin: b.base })).status, 200, 'off is always allowed');
  await assert.rejects(stat(join(b.dir, 'data', 'p', 'auto-merge', 'release-switches.json')), { code: 'ENOENT' });
});

test('the demo: one starts on, a click turns another on and off, and production is refused', async (t) => {
  const copy = await mkdtemp(join(tmpdir(), 'board-switch-demo-'));
  let running;
  t.after(async () => {
    if (running) {
      const gone = new Promise((resolve) => running.once('exit', resolve));
      running.kill();
      await gone;
    }
    await removeTempDir(copy);
  });
  const here = fileURLToPath(new URL('..', import.meta.url));
  for (const f of ['server.mjs', 'package.json', 'src', 'public', join('test', 'demo.mjs'), join('test', 'demo-releases.mjs'), join('test', 'demo-prototype.mjs'), join('test', 'demo-team.mjs'), join('team', 'settings.json')]) await cp(join(here, f), join(copy, f), { recursive: true });
  const { server, port } = await startServer({ cwd: copy, args: ['server.mjs', '--demo'], env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1' } });
  running = server;
  const base = `http://127.0.0.1:${port}`;
  const autos = async () => Object.fromEntries((await (await fetch(`${base}/api/projects/demo`)).json()).releases.environments.map((e) => [e.name, e.auto]));
  const click = async (body) => (await fetch(`${base}/api/projects/demo/release-switch`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) })).status;
  const first = await autos();
  assert.deepEqual([first.speeltuin.on, first.proefdraai.on, first.winkel.show], [true, true, 'never']);
  // "Release now" (AB-314): asked once, and the second click is told why not.
  const release = async (environment, origin = base) => {
    const res = await fetch(`${base}/api/projects/demo/release-now`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ environment }) });
    return [res.status, await res.text()];
  };
  assert.equal((await release('speeltuin', 'https://elsewhere.example'))[0], 403);
  assert.deepEqual(await release('speeltuin'), [200, JSON.stringify({ message: 'A release of speeltuin is asked. The lead picks it up.' })]);
  assert.deepEqual(await release('speeltuin'), [409, 'One release at a time: nothing new was asked.']);
  assert.deepEqual(await release('winkel'), [409, 'Release by itself is off, so nothing was asked.']);
  assert.equal((await release('nowhere'))[0], 409);
  const card = (await (await fetch(`${base}/api/projects/demo`)).json()).releases.environments.find((e) => e.name === 'speeltuin');
  assert.deepEqual([card.ask.record.by, card.ask.record.n, card.byNow.hold], ['you', 1, 'busy']);
  assert.ok(card.ask.record.tickets.length > 0);
  assert.equal(await click({ environment: 'proefdraai', on: true, at: '09:15' }), 200);
  const second = await autos();
  assert.deepEqual([second.proefdraai.on, second.proefdraai.at, second.proefdraai.built], [true, '09:15', true]);
  assert.equal(await click({ environment: 'proefdraai', on: false }), 200);
  assert.equal(await click({ environment: 'winkel', on: true }), 409);
  assert.equal((await autos()).proefdraai.on, false);
  // A click on another project of the demo goes by the document of that project, not by the shop's.
  const elsewhere = await fetch(`${base}/api/projects/library/release-switch`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ environment: 'speeltuin', on: true }) });
  assert.equal(elsewhere.status, 409);
});

/**
 * A board on the invented GitHub with the switch opened, in its copy only: what AB-315 does with one word. It also reads
 * the documents again at every Refresh.
 */
async function opened(t, start = {}, more = {}) {
  const change = async (file, from, to) => {
    const text = await readFile(file, 'utf8');
    assert.ok(text.includes(from), from);
    await writeFile(file, text.replace(from, to));
  };
  let server = null;
  const stop = async () => {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const gone = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await gone;
  };
  // Before `board`: the hooks run in the order they were made, and its own takes the stand-in `gh` away.
  t.after(stop);
  const b = await board(t, {
    start: { releases, ...start },
    ...more,
    prepare: async (dir) => {
      await change(join(dir, 'src', 'release-switches.mjs'), 'export const BUILT = false;', 'export const BUILT = true;');
      await change(join(dir, 'src', 'github-memory.mjs'), 'export const REFRESH_GAP = 60_000;', 'export const REFRESH_GAP = 0;');
    },
  });
  const sandbox = async (query = '') => (await b.get(query)).releases.environments[0].auto;
  const turn = (on) => b.post('release-switch', { environment: 'sandbox', on });
  const config = join(b.dir, 'config.json');
  const listed = await readFile(config, 'utf8');
  server = b.server;
  /** The same copy of the board, started again. The answers then come from its new port. */
  const restart = async () => {
    await stop();
    const next = await startServer({ cwd: b.dir, env: b.env });
    server = next.server;
    const base = `http://127.0.0.1:${next.port}`;
    b.get = async (query = '') => (await fetch(`${base}/api/projects/p${query}`)).json();
    b.base = base;
    b.post = async (path, body) => {
      const res = await fetch(`${base}/api/projects/p/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) });
      return { status: res.status, text: await res.text() };
    };
  };
  return { b, sandbox, turn, config, listed, restart };
}
const production = releases.replace('kind: sandbox', 'kind: production');

test('opened: on stays on after a restart, and a project taken off the list and put back starts off', async (t) => {
  const { b, sandbox, turn, config, listed, restart } = await opened(t);
  await sandbox();
  assert.equal((await turn(true)).status, 200);
  await restart();
  assert.equal((await sandbox()).on, true);
  const removed = await fetch(`${b.base}/api/setup/remove`, { method: 'POST', headers: { origin: b.base, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'p' }) });
  assert.equal(removed.status, 200, await removed.text());
  await writeFile(config, listed);
  await fetch(`${b.base}/api/overview`);
  assert.equal((await sandbox()).on, false);
});

test('opened: a project that was off the list at a start comes back with its switch off', async (t) => {
  const { b, sandbox, turn, config, listed, restart } = await opened(t);
  await sandbox();
  assert.equal((await turn(true)).status, 200);
  await writeFile(config, JSON.stringify({ port: 1, refreshSeconds: 60, projects: [] }));
  await restart();
  // The record of a project that is gone goes right after the start: wait for that.
  const records = join(process.env.AGENT_BOARD_OWN_RECORD, createHash('sha256').update(await realpath(b.dir)).digest('hex'), 'release-switches');
  for (let i = 0; i < 100 && (await readdir(records)).length; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(await readdir(records), [], 'no record is left');
  await writeFile(config, listed);
  await restart();
  assert.equal((await sandbox()).on, false);
});

test('opened: a document that changes to production turns it off for good', async (t) => {
  const { b, sandbox, turn } = await opened(t);
  await sandbox();
  assert.equal((await turn(true)).status, 200);
  await b.fake.set({ releases: production });
  await sandbox('?refresh=1');
  await b.fake.set({ releases });
  const back = await sandbox('?refresh=1');
  assert.deepEqual([back.show, back.on, back.why], ['switch', false, 'production']);
});

test('opened: a failed reading changes nothing, and no click goes by a document kept from before', async (t) => {
  const { b, sandbox, turn, restart } = await opened(t);
  await sandbox();
  assert.equal((await turn(true)).status, 200);
  await b.fake.set({ down: true });
  assert.equal((await sandbox('?refresh=1')).on, true);
  const kept = await b.post('release-switch', { environment: 'sandbox', at: '08:00' });
  assert.deepEqual([kept.status, /has not read/.test(kept.text)], [409, true], kept.text);
  await restart();
  assert.equal((await sandbox()).on, true, 'a reading saved before, with GitHub down');
  // While the first reading after a start is still going on, only the saved one is there.
  await b.fake.set({ down: false, slow: 3000 });
  await restart();
  await sandbox();
  const saved = await b.post('release-switch', { environment: 'sandbox', at: '08:00' });
  assert.deepEqual([saved.status, /has not read/.test(saved.text)], [409, true], saved.text);
  // Only the question about the releases document fails: there are no cards then, and the switch is as it was.
  await b.fake.set({ slow: 0 });
  await sandbox('?refresh=1');
  await b.fake.set({ failing: 'releases:object' });
  assert.deepEqual((await b.get('?refresh=1')).releases.environments, []);
  await b.fake.set({ failing: '' });
  assert.equal((await sandbox('?refresh=1')).on, true);
});

test('opened: a click before the first reading is refused', async (t) => {
  const { turn } = await opened(t, { slow: 3000 });
  const early = await turn(true);
  assert.deepEqual([early.status, /has not read/.test(early.text)], [409, true], early.text);
});

test('opened: “Release now” reads GitHub once more, and the card takes up what that reading found', async (t) => {
  const doc = releases.replace('  - path: `a/`\n', '  - path: `a/`\n  - reports: deployments\n');
  const deployment = (databaseId, commitOid, state, createdAt) => {
    const word = { state, createdAt, description: null, logUrl: null };
    return { databaseId, createdAt, commitOid, description: null, environment: 'sandbox', statuses: { nodes: [word] }, latestStatus: word };
  };
  const done = deployment(1, 'b'.repeat(40), 'SUCCESS', new Date(Date.now() - 3_600_000).toISOString());
  const head = 'a'.repeat(40);
  const { b, turn } = await opened(t, { releases: doc, deployments: [done], compare: { status: 'ahead', total: 1, shas: [head] } });
  const card = async () => (await b.get()).releases.environments[0];
  await card();
  assert.equal((await turn(true)).status, 200);
  // Begun outside the board, after the page was read.
  await b.fake.set({ deployments: [done, deployment(2, head, 'IN_PROGRESS', new Date().toISOString())] });
  const busy = await b.post('release-now', { environment: 'sandbox' });
  assert.deepEqual([busy.status, busy.text], [409, 'One release at a time: nothing new was asked.']);
  assert.equal((await card()).report.release.state, 'going', 'without a Refresh');
  await b.fake.set({ deployments: [done] });
  await b.get('?refresh=1');
  const asked = await b.post('release-now', { environment: 'sandbox' });
  assert.equal(asked.status, 200, asked.text);
  const after = await card();
  assert.deepEqual([after.ask.record.by, after.ask.record.commit, after.byNow.hold], ['you', head, 'busy']);
});

test('opened: a merge of just now holds the ask until its checks can have come', async (t) => {
  const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const passed = { name: 'test', conclusion: 'SUCCESS', status: 'COMPLETED', detailsUrl: null, startedAt: ago(120), completedAt: ago(119), checkSuite: { workflowRun: { event: 'push', workflow: { name: 'test' } } } };
  const merged = pull(5, { state: 'MERGED', mergedAt: ago(0), updatedAt: ago(0), baseRefName: 'main', mergeCommit: { oid: 'c'.repeat(40) } });
  const { b, turn } = await opened(t, { prs: [merged], main: [{ at: ago(120), runs: [passed] }] });
  await b.get();
  assert.equal((await turn(true)).status, 200);
  assert.equal((await b.get()).releases.environments[0].byNow.hold, 'running');
  const held = await b.post('release-now', { environment: 'sandbox' });
  assert.deepEqual([held.status, held.text], [409, 'The tests of the main branch are not done yet, so nothing was asked.']);
});

test('opened: the timer of the board asks the daily moment, without a click and without an open page', async (t) => {
  const { b, turn, restart } = await opened(t, {}, { refreshSeconds: 1 });
  await b.get();
  assert.equal((await turn(true)).status, 200);
  // As if the switch went on two days ago, and the file of asks was there since then: the moment of today has passed.
  const before = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const rewrite = async (kind, change) => {
    const file = join(b.dir, 'data', 'p', 'auto-merge', `${kind}.json`);
    const state = JSON.parse(await readFile(file, 'utf8'));
    change(state);
    const text = JSON.stringify(state, null, 2);
    await writeFile(file, text);
    await ownRecord(b.dir).keep('p', kind, text);
    return file;
  };
  await rewrite('release-switches', (state) => Object.assign(state.environments.sandbox, { changedAt: before, since: before }));
  const asks = await rewrite('release-asks', (state) => delete state.unprovenBefore);
  await restart();
  await b.get();
  let kept;
  for (let i = 0; i < 100 && !kept?.ask; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    kept = JSON.parse(await readFile(asks, 'utf8')).environments.sandbox;
  }
  assert.equal(kept?.ask?.by, 'daily', JSON.stringify(kept));
});
