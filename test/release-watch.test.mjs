// What the lead hears and does of an asked release (AB-315): the board's own server on an invented GitHub, and the lead's
// commands beside it. Every project here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { board, sleep } from './board-on-fake.mjs';
import { pull } from './fake-gh.mjs';
import { writeIdeaRequest } from '../src/idea-requests.mjs';
import { startServer } from './free-port.mjs';
import { runWatch } from './ports.mjs';

const releases = '# Releases\n\n## Environments\n- `sandbox`: x\n  - kind: sandbox\n  - path: `env/sandbox/`\n  - reports: deployments\n- `live`: x\n  - kind: production\n  - path: `env/live/`\n';
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const head = 'a'.repeat(40);
const deployment = (databaseId, commitOid, state, createdAt) => {
  const word = { state, createdAt, description: null, logUrl: null };
  return { databaseId, createdAt, commitOid, description: null, environment: 'sandbox', statuses: { nodes: [word] }, latestStatus: word };
};
const done = deployment(1, 'b'.repeat(40), 'SUCCESS', ago(60));
const release = pull(7, { body: 'Built from: aaaaaaa', files: { pageInfo: { hasNextPage: false }, nodes: [{ path: 'env/sandbox/build', changeType: 'MODIFIED', additions: 1, deletions: 0 }] } });

/** A board with the switch on, and the lead's commands in the same copy. */
async function opened(t) {
  const b = await board(t, {
    start: { releases, head, prs: [release], deployments: [done], compare: { status: 'ahead', total: 1, shas: [head] } },
    refreshSeconds: 1,
  });
  // The command asks the board on the port of the settings.
  const config = JSON.parse(await readFile(join(b.dir, 'config.json'), 'utf8'));
  await writeFile(join(b.dir, 'config.json'), JSON.stringify({ ...config, port: Number(new URL(b.base).port) }));
  const team = (args, { timeout = 30_000 } = {}) => new Promise((resolve) => {
    execFile(process.execPath, ['team.mjs', ...args], { cwd: b.dir, env: b.env, timeout, killSignal: 'SIGKILL' }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? 'killed' : 0, stdout, stderr }));
  });
  const card = async () => (await b.get()).releases.environments[0];
  await card();
  assert.equal((await b.post('release-switch', { environment: 'sandbox', on: true })).status, 200);
  const state = async () => JSON.parse(await readFile(join(b.dir, 'data', 'p', 'auto-merge', 'release-now.json'), 'utf8').catch(() => '{"environments":[],"events":[]}'));
  /** Waits until the timer of the board says what `found` looks for. */
  const until = async (found) => {
    let last;
    for (let i = 0; i < 150; i++) {
      last = await state();
      if (found(last)) return last;
      await sleep(200);
    }
    assert.fail(`the board did not come to it: ${JSON.stringify(last)}`);
  };
  /** What `watch` hands out, or null when it has nothing and keeps waiting. */
  const watch = async (timeout = 20_000) => {
    const { stdout } = await runWatch(['p'], { cwd: b.dir, env: b.env, timeout, killSignal: 'SIGKILL' }).catch((e) => e);
    return stdout.trim() ? JSON.parse(stdout) : null;
  };
  return { b, team, card, state, until, watch };
}

test('an ask wakes the lead once, may-release says yes, and the lead’s words come on the card', async (t) => {
  const { b, team, card, until, watch } = await opened(t);
  assert.equal((await b.post('release-now', { environment: 'sandbox' })).status, 200);
  await until((s) => s.events.length);
  const [event] = await watch();
  assert.deepEqual([event.kind, event.environment, event.n, event.by, event.commit, event.after], ['release', 'sandbox', 1, 'you', head, 'node team.mjs release-taken p sandbox 1']);
  assert.match(event.message, /node team\.mjs may-release p sandbox 1/);
  assert.equal(await watch(6000), null, 'once');
  assert.match((await team(['status', 'p'])).stdout, /## Releases\n- `sandbox`: release 1 is asked and not taken; releases by itself\./);

  assert.deepEqual(await team(['may-release', 'p', 'sandbox', '1']), { code: 0, stdout: 'yes.\n', stderr: '' });
  const merge = await team(['may-release', 'p', 'sandbox', '1', '--pr', '7']);
  assert.equal(merge.stdout, `yes, at commit ${'7'.repeat(40)}. No check ran on it: the project’s own checks decide.\n`);
  // A commit that is pushed after the yes: the next question names that one, and the merge is held to the commit it names.
  await b.fake.set({ prs: [{ ...release, headRefOid: '9'.repeat(40) }] });
  assert.match((await team(['may-release', 'p', 'sandbox', '1', '--pr', '7'])).stdout, new RegExp(`^yes, at commit ${'9'.repeat(40)}\\.`));
  assert.deepEqual([(await team(['may-release', 'p', 'sandbox', '2'])).stdout, (await team(['may-release', 'p', 'live', '1'])).code], ['no: it is not the last one that was asked.\n', 1]);

  const folder = join(b.dir, 'data', 'p', 'auto-merge');
  const before = await Promise.all((await readdir(folder)).filter((f) => f !== 'release-now.json').map(async (f) => [f, await readFile(join(folder, f), 'utf8')]));
  for (const args of [['release-taken', 'p', 'sandbox', '1'], ['release-note', 'p', 'sandbox', '1', 'The build <job> fails.'], ['release-warn', 'p', 'sandbox', 'Orders are emptied.']]) {
    assert.equal((await team(args)).code, 0, args[0]);
  }
  assert.deepEqual(await Promise.all(before.map(async ([f]) => [f, await readFile(join(folder, f), 'utf8')])), before, 'the commands write nothing where the switches are');
  for (const args of [['release-taken', 'p', 'sandbox', '2'], ['release-note', 'p', 'nowhere', '1', 'x'], ['release-warn', 'p', 'sandbox', 'x'.repeat(301)], ['release', 'p', 'live', 'x']]) {
    const notes = await readFile(join(b.dir, 'data', 'p', 'release-notes.json'), 'utf8');
    assert.equal((await team(args)).code, 1, args.join(' ').slice(0, 60));
    assert.equal(await readFile(join(b.dir, 'data', 'p', 'release-notes.json'), 'utf8'), notes);
  }
  const shown = await card();
  assert.deepEqual([shown.ask.record.note, shown.byNow.noted, shown.byNow.warn], ['The build <job> fails.', true, 'Orders are emptied.']);

  // The lead’s own moment while one is asked: the board does not take it, and says so once.
  assert.equal((await team(['release', 'p', 'sandbox', 'The orders are done.'])).code, 0);
  await until((s) => s.events.some((e) => e.kind === 'release-refused'));
  const [refused] = await watch();
  assert.deepEqual([refused.kind, refused.why], ['release-refused', 'busy']);

  // It begins and fails: the lead hears it once, and no new one is asked.
  await b.fake.set({ deployments: [done, deployment(2, head, 'FAILURE', ago(0))] });
  await b.get('?refresh=1');
  await until((s) => s.events.some((e) => e.kind === 'release-ended'));
  const [ended] = await watch();
  assert.deepEqual([ended.kind, ended.how, ended.n], ['release-ended', 'failed', 1]);
  assert.equal((await team(['may-release', 'p', 'sandbox', '1'])).stdout, 'no: it has begun or ended.\n');

  // With the switch off the lead has no moment of its own there, though the board still knows the environment.
  assert.equal((await b.post('release-switch', { environment: 'sandbox', on: false })).status, 200);
  await until((s) => s.environments.some((e) => e.name === 'sandbox' && !e.on));
  const notes = await readFile(join(b.dir, 'data', 'p', 'release-notes.json'), 'utf8');
  const own = await team(['release', 'p', 'sandbox', 'x']);
  assert.deepEqual([own.code, /does not release by itself/.test(own.stderr)], [1, true], own.stderr);
  assert.equal(await readFile(join(b.dir, 'data', 'p', 'release-notes.json'), 'utf8'), notes);
});

test('what stood for watch and status is of before the start: a start clears it', async (t) => {
  let file;
  await board(t, {
    prepare: async (dir) => {
      file = join(dir, 'data', 'p', 'auto-merge', 'release-now.json');
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify({ environments: [], events: [{ key: 'release:sandbox:9', kind: 'release' }] }));
    },
  });
  for (let i = 0; i < 100 && existsSync(file); i++) await sleep(100);
  assert.equal(existsSync(file), false);
});

test('the lead’s own moment asks with the lead’s reason; the address only reads; no board is no', async (t) => {
  const { b, team, card, until, watch } = await opened(t);
  await until((s) => s.environments.some((e) => e.on));
  assert.equal((await team(['release', 'p', 'sandbox', 'The orders are done.'])).code, 0);
  await until((s) => s.events.some((e) => e.kind === 'release'));
  const [event] = await watch();
  assert.deepEqual([event.by, event.reason], ['lead', 'The orders are done.']);
  assert.equal((await card()).ask.record.reason, 'The orders are done.');

  const data = join(b.dir, 'data');
  const snapshot = async () => {
    const files = (await readdir(data, { recursive: true })).sort();
    return Promise.all(files.map(async (f) => [f, (await stat(join(data, f))).mtimeMs]));
  };
  const answer = async (name) => (await fetch(`${b.base}/api/projects/p/release?environment=${name}`)).json();
  await sleep(1500);
  const before = await snapshot();
  const said = await answer('sandbox');
  assert.deepEqual([said.environment, said.on, said.ask.n, said.ask.by, typeof said.since], ['sandbox', true, 1, 'lead', 'string']);
  assert.deepEqual(await answer('live'), { environment: 'live', on: false, since: null, ask: null });
  assert.deepEqual(await snapshot(), before, 'it changes nothing');
  assert.equal((await fetch(`${b.base}/api/projects/p/release`)).status, 404);
  const otherHost = await new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port: new URL(b.base).port, path: '/api/projects/p/release?environment=sandbox', headers: { host: 'elsewhere.example' } }, (res) => resolve(res.resume().statusCode)).on('error', reject).end();
  });
  assert.equal(otherHost, 403);

  // On pause it says off, and nobody is woken.
  await fetch(`${b.base}/api/projects/p/pause`, { method: 'POST', headers: { 'content-type': 'application/json', origin: b.base }, body: JSON.stringify({ paused: true }) });
  assert.equal((await answer('sandbox')).on, false);
  assert.match((await team(['may-release', 'p', 'sandbox', '1'])).stdout, /off, or the project is on pause/);
  await fetch(`${b.base}/api/projects/p/pause`, { method: 'POST', headers: { 'content-type': 'application/json', origin: b.base }, body: JSON.stringify({ paused: false }) });

  // The file of the switches changed from outside just before.
  const switches = join(data, 'p', 'auto-merge', 'release-switches.json');
  await writeFile(switches, (await readFile(switches, 'utf8')).replace('{', '{ '));
  assert.match((await team(['may-release', 'p', 'sandbox', '1'])).stdout, /^no: Release by itself is off/);

  // A file of asks that is gone: may-release says no, and the board has nothing to wake anyone for.
  await rm(join(data, 'p', 'auto-merge', 'release-asks.json'));
  await until((s) => !s.events.length && !s.environments.some((e) => e.n));
  assert.match((await team(['may-release', 'p', 'sandbox', '1'])).stdout, /^no: /);

  const gone = new Promise((resolve) => b.server.once('exit', resolve));
  b.server.kill();
  await gone;
  assert.equal((await team(['may-release', 'p', 'sandbox', '1'])).stdout, 'no: the board does not answer.\n');
});

const pauseOn = async (base, paused) => assert.equal((await fetch(`${base}/api/projects/p/pause`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ paused }) })).status, 200);
const kill = async (server) => {
  if (server.exitCode !== null || server.signalCode !== null) return;
  const gone = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await gone;
};
const releasesIn = (found) => (found ?? []).filter((one) => one.kind?.startsWith('release')).map((one) => [one.kind, one.n]);

test('asked, then on pause: nothing is handed out or counted as told; after Play once, and not again after a restart', async (t) => {
  const { b, team, until, watch } = await opened(t);
  const told = join(b.dir, 'data', 'p', 'release-told.json');
  let { server } = b;
  let running;
  t.after(() => running && kill(running));
  const restart = async () => {
    await kill(server);
    const next = await startServer({ cwd: b.dir, env: b.env });
    server = running = next.server;
    const base = `http://127.0.0.1:${next.port}`;
    // The board says nothing of releases before it has read GitHub since its start.
    await (await fetch(`${base}/api/projects/p`)).json();
    return base;
  };
  assert.equal((await b.post('release-now', { environment: 'sandbox' })).status, 200);
  await until((s) => s.events.length);
  await pauseOn(b.base, true);
  await until((s) => !s.events.length);
  assert.equal(await watch(6000), null);
  assert.equal(existsSync(told), false);

  const base = await restart();
  assert.equal(await watch(6000), null, 'still on pause after a restart');
  await pauseOn(base, false);
  await until((s) => s.events.length);
  const afterPlay = await watch();
  assert.deepEqual(releasesIn(afterPlay), [['release', 1]]);
  const [play] = afterPlay;
  assert.equal(play.kind, 'play', 'Play comes first');
  assert.equal((await team(play.after.split(' ').slice(2))).code, 0);
  assert.equal(await watch(6000), null, 'once');

  await restart();
  await until((s) => s.events.length);
  assert.equal(await watch(6000), null, 'nor after a restart of the board');
});

test('Pause clicked while watch is still reading GitHub: the release is not handed out and not counted as told', async (t) => {
  const { b, until, watch } = await opened(t);
  assert.equal((await b.post('release-now', { environment: 'sandbox' })).status, 200);
  await until((s) => s.events.length);
  // The board stands still, so what it said stays, and a new idea makes `watch` read a GitHub that takes its time.
  await kill(b.server);
  await writeIdeaRequest(b.dir, 'p', { number: 9, title: 'Invented', url: 'https://example.test/o/r/issues/9' });
  await b.fake.set({ slow: 3000 });
  const before = (await b.fake.calls()).length;
  const watching = watch(15_000);
  for (let i = 0; i < 300 && (await b.fake.calls()).length === before; i++) await sleep(50);
  assert.ok((await b.fake.calls()).length > before, 'watch reads GitHub');
  await writeFile(join(b.dir, 'data', 'p', 'auto-merge', 'pause.json'), JSON.stringify({ paused: true, changedAt: new Date().toISOString() }));
  assert.equal(await watching, null);
  assert.equal(existsSync(join(b.dir, 'data', 'p', 'release-told.json')), false);
});
