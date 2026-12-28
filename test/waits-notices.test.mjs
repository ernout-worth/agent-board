// What the board could not use of the advice to wait and of the bundles in a plan reaches the page (AB-202, AB-206): through
// the reading of a project's folder and through the server's answer. Everything here is invented, and only a stand-in for gh is used.
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readLocal } from '../src/project.mjs';
import { fakeGh } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';

const UNREAD_WAIT = 'The advice to wait in data/demo/waits/99.json can’t be read, so PR #99 asks for you as usual.';
const project = { id: 'demo', name: 'Demo', repo: 'example/demo' };

/** A board folder with a broken advice file, two that name each other and a plan with a line that is no bundle. */
async function boardFolder(t) {
  const here = fileURLToPath(new URL('..', import.meta.url));
  const root = await mkdtemp(join(tmpdir(), 'waits-notices-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const part of ['server.mjs', 'src', 'public', 'team', 'package.json', 'test']) await cp(join(here, part), join(root, part), { recursive: true });
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 4999, refreshSeconds: 60, projects: [project] }));
  const waits = join(root, 'data', 'demo', 'waits');
  await mkdir(waits, { recursive: true });
  await writeFile(join(waits, '99.json'), '{ not json');
  for (const [number, on] of [[51, 52], [52, 51]]) await writeFile(join(waits, `${number}.json`), JSON.stringify({ pr: number, on, ticket: 'AB-1', reason: 'Same list.' }));
  await mkdir(join(root, 'data', 'demo', 'plans', 'things'), { recursive: true });
  await writeFile(join(root, 'data', 'demo', 'plans', 'things', 'plan.md'), '# Plan\n\n## Bundles\n\n- AB-1 with AB-2\n');
  return root;
}

test('reading a project says which advice to wait it could not read', async (t) => {
  const root = await boardFolder(t);
  const local = await readLocal({ ...project, dir: join(root, 'nowhere') }, root);
  assert.deepEqual(local.notices, [UNREAD_WAIT]);
});

test('the answer of the server carries what is wrong with the advice to wait and with a bundle line', async (t) => {
  const root = await boardFolder(t);
  const nodes = (list = []) => ({ nodes: list });
  const at = '2026-01-01T00:00:00Z';
  const prs = [51, 52].map((number) => ({ number, title: `AB-${number - 50} · Thing`, url: null, state: 'OPEN', isDraft: false, body: '', createdAt: at, updatedAt: at, headRefName: `ab-${number}`, headRefOid: 'a'.repeat(40), closingIssuesReferences: nodes(), commits: nodes() }));
  const fake = await fakeGh({ isPrivate: true, prs });
  t.after(() => rm(fake.bin, { recursive: true, force: true }));
  // Only the stand-in: the server never reaches the real gh.
  const { server, port } = await startServer({ cwd: root, env: { PATH: fake.bin, HOME: root, CLAUDE_CONFIG_DIR: root, AGENT_BOARD_SESSIONS: join(root, 'no-sessions') } });
  t.after(() => server.kill());
  const { notices } = await (await fetch(`http://127.0.0.1:${port}/api/projects/demo`)).json();
  for (const wanted of [
    UNREAD_WAIT,
    'The advice to wait goes round: AB-1 (PR #51) and AB-2 (PR #52) wait for each other, so they ask for you as usual.',
    'The bundles in the plan “things” have a line the board does not understand: “- AB-1 with AB-2”. The form is “- AB-1, AB-2: why”.',
  ]) assert.ok(notices.includes(wanted), `${wanted}\n${notices.join('\n')}`);
});
