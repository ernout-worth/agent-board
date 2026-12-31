// What the server gives the page for the tab Prototype (AB-112): the stories on this computer against the tickets on
// GitHub, and nothing about what is built when GitHub can't be read. Everything here is invented, gh is a stand-in.
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { storiesDir } from '../src/prototype.mjs';
import { fakeGh, issue } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import './no-github.mjs';
import { removeTempDir } from './temp-dir.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const template = JSON.parse(await readFile(join(here, 'team', 'templates', 'prototype-stories.json'), 'utf8'));
const shop = { id: 'shop', name: 'Shop', repo: 'example/shop', prototype: 'prototype' };

/** A board with a project that has a prototype and one that has none, on a GitHub that answers with `issues`, or not at all. */
async function board(t, { issues = [], broken = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'prototype-server-'));
  t.after(() => removeTempDir(root));
  for (const part of ['server.mjs', 'src', 'public', 'team', 'package.json', 'test']) await cp(join(here, part), join(root, part), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 4999, refreshSeconds: 60, projects: [{ ...shop, dir: root }, { id: 'plain', name: 'Plain', repo: 'example/plain', dir: root }] }));
  await mkdir(storiesDir(root, 'shop'), { recursive: true });
  await writeFile(join(storiesDir(root, 'shop'), '1.json'), JSON.stringify(template));
  const fake = await fakeGh({ isPrivate: true, issues });
  t.after(() => removeTempDir(fake.bin));
  // A gh that only fails: the board has nothing of this project.
  if (broken) await writeFile(join(fake.bin, 'gh'), `#!${process.execPath}\nconsole.error('gh: invented (HTTP 502)'); process.exit(1);\n`);
  const { server, port } = await startServer({ cwd: root, env: { PATH: fake.bin, HOME: root, CLAUDE_CONFIG_DIR: root, AGENT_BOARD_SESSIONS: join(root, 'no-sessions') } });
  t.after(() => server.kill());
  return async (id) => (await fetch(`http://127.0.0.1:${port}/api/projects/${id}`)).json();
}

test('the page gets the stories with how far each one is by the tickets, only for a project with a prototype', async (t) => {
  const first = template.epics[0].stories[0].id;
  const read = await board(t, { issues: [issue(61, { body: `**Prototype:** ${first}` })] });
  const data = await read('shop');
  assert.equal(data.prototype, 'prototype');
  assert.equal(data.prototypeView.unread, false);
  assert.equal(data.prototypeView.asOf, null);
  const story = data.prototypeView.epics.flatMap((e) => e.stories).find((s) => s.id === first);
  assert.deepEqual([story.state, story.tickets.map((x) => x.number)], ['board', [61]]);
  const plain = await read('plain');
  assert.deepEqual([plain.prototype, plain.prototypeView], [null, null]);
});

test('without anything from GitHub the page gets no state and no count', async (t) => {
  const read = await board(t, { broken: true });
  const { prototypeView } = await read('shop');
  assert.deepEqual([prototypeView.unread, prototypeView.built], [true, null]);
  assert.deepEqual([...new Set(prototypeView.epics.flatMap((e) => e.stories).map((s) => s.state))], [null]);
});
