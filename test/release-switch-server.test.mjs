// The route of "Release by itself" (AB-313), on the board's own server: a real project on the invented GitHub, and the demo.
import assert from 'node:assert/strict';
import { cp, mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { board } from './board-on-fake.mjs';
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
  assert.deepEqual([first.speeltuin.on, first.proefdraai.on, first.winkel.show], [true, false, 'never']);
  assert.ok(first.speeltuin.next);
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
