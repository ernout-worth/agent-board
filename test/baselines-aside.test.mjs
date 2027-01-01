import assert from 'node:assert/strict';
import { chmod, cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import './no-github.mjs';
import { asideFile, baselinesJob, putAside, readAside } from '../src/baselines-aside.mjs';
import { Refused } from '../src/requests.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

const TEXT = '## [Alpha](https://example.test/a), version 1\nCompared: 2026-08-28, by the security specialist.\n\n- A1 [Item](https://example.test/1): covered. Risk 1.\n\n## [Beta](https://example.test/b), version 1\nCompared: 2026-12-12, by the security specialist.\n\n- B1 [Item](https://example.test/2): covered. Risk 1.\n';
const NOW = new Date('2027-01-01T12:00:00Z');
const click = (root, over = {}, data = {}) => putAside({ root, project: { id: 'shop' }, body: { version: 'b1' }, securityRole: true, load: async () => ({ data: { isPrivate: true, baselines: { text: TEXT, version: 'b1' }, ...data } }), now: NOW, ...over });
const folder = async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'aside-'));
  t.after(() => removeTempDir(root));
  return root;
};

test('put aside is kept with its day and the latest comparison, and is there after a restart', async (t) => {
  const root = await folder(t);
  assert.equal(await readAside(root, 'shop'), null);
  assert.deepEqual(await click(root), { message: 'Put aside.' });
  assert.deepEqual(await readAside(root, 'shop'), { at: NOW.toISOString(), compared: '2026-12-12' });
});

test('a broken file puts nothing aside and says why', async (t) => {
  const root = await folder(t);
  await mkdir(dirname(asideFile(root, 'shop')), { recursive: true });
  for (const text of ['{', '{"at":"yesterday","compared":"2026-12-12"}', '{"at":"2027-01-01T12:00:00Z"}', 'null']) {
    await writeFile(asideFile(root, 'shop'), text);
    const unread = [];
    assert.equal(await readAside(root, 'shop', unread), null, text);
    assert.match(unread[0], /is not put aside/);
  }
});

test('without the specialist, for a public repository or another comparison nothing is put aside', async (t) => {
  const root = await folder(t);
  for (const [over, data, words] of [
    [{ securityRole: false }, {}, /specialist is not on/],
    [{}, { isPrivate: false }, /private repository/],
    [{}, { isPrivate: null }, /private repository/],
    [{ body: { version: 'b0' } }, {}, /changed since you opened it/],
    [{}, { baselines: null }, /changed since you opened it/],
    [{ load: async () => ({ error: 'GitHub could not be read.' }) }, {}, /GitHub could not be read/],
    [{}, { baselines: { version: 'b1', text: '# Security baselines\n\nNone.\n' } }, /no baseline in it was compared/],
  ]) await assert.rejects(click(root, over, data), (e) => e instanceof Refused && words.test(e.message), `${words}`);
  assert.equal(await readAside(root, 'shop'), null);
});

test('the job of the baselines is stronger only when it has another model of its own', async (t) => {
  const file = join(await folder(t), 'settings.json');
  for (const [jobs, strong] of [[{ baselines: { model: 'big' } }, true], [{ baselines: { model: 'small' } }, false], [{}, false], [undefined, false]]) {
    await writeFile(file, JSON.stringify({ roles: { security: { model: 'small', jobs } } }));
    assert.deepEqual(await baselinesJob(file), { strong });
  }
  assert.deepEqual(await baselinesJob(join(dirname(file), 'none.json')), { strong: false });
});

test('the real server, with a stand-in gh: "Put aside" from another origin, without the specialist or in public is refused', async (t) => {
  const here = fileURLToPath(new URL('..', import.meta.url));
  const root = await mkdtemp(join(tmpdir(), 'aside-server-'));
  // The server goes before its folder: without the stand-in it would find the real gh.
  let server;
  t.after(async () => {
    server?.kill();
    await removeTempDir(root);
  });
  for (const n of ['server.mjs', 'src', 'public', 'team']) await cp(join(here, n), join(root, n), { recursive: true });
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  const project = (id, roles) => ({ id, name: id, code: `${id.toUpperCase()}X`.slice(0, 4), repo: `example/${id}`, roles });
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [project('shop', ['security']), project('bare', []), project('open', ['security'])] }));
  await mkdir(join(root, 'bin'));
  await writeFile(join(root, 'bin', 'gh'), `#!/usr/bin/env node
const args = process.argv.slice(2);
const query = args.find((a) => a.startsWith('query=')) ?? '';
if (args[0] !== 'api' || args[1] !== 'graphql') process.exit(1);
const isPrivate = !args.join(' ').includes('=open');
const page = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] };
const baselines = { oid: 'b1', byteSize: ${Buffer.byteLength(TEXT)}, isBinary: false, isTruncated: false, text: ${JSON.stringify(TEXT)} };
const repository = query.includes('pullRequests') ? { isPrivate, pullRequests: page } : query.includes('issues(') ? { isPrivate, issues: page } : { isPrivate, defaultBranchRef: { name: 'main' }, adr: null, design: null, security: null, baselines };
console.log(JSON.stringify({ data: { repository } }));
`);
  await chmod(join(root, 'bin', 'gh'), 0o755);
  const env = { ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions'), PATH: `${join(root, 'bin')}:${process.env.PATH}` };
  const started = await startServer({ cwd: root, env });
  server = started.server;
  const base = `http://localhost:${started.port}`;
  assert.equal((await (await fetch(`${base}/api/projects/shop`)).json()).baselinesAside, undefined);
  const post = (id, headers = {}) => fetch(`${base}/api/projects/${id}/baselines-aside`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...headers }, body: JSON.stringify({ version: 'b1' }) });
  assert.equal((await post('shop', { origin: 'http://evil.example' })).status, 403);
  assert.equal((await post('shop', { 'content-type': 'text/plain' })).status, 403);
  assert.equal(await readAside(root, 'shop'), null);
  for (const [id, words] of [['bare', /specialist is not on/], ['open', /private repository/]]) {
    const res = await post(id);
    assert.equal(res.status, 409);
    assert.match(await res.text(), words);
    assert.equal(await readAside(root, id), null);
  }
  const res = await post('shop');
  assert.equal(res.status, 200, await res.clone().text());
  const page = await (await fetch(`${base}/api/projects/shop`)).json();
  assert.equal(page.baselinesAside.compared, '2026-12-12');
  assert.equal(page.baselinesJob.strong, true);
});
