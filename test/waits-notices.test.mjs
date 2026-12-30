// What the board could not use of the advice to wait and of the bundles in a plan reaches the page (AB-202, AB-206): through
// the reading of a project's folder and through the server's answer. Everything here is invented, and only a stand-in for gh is used.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readLocal } from '../src/project.mjs';
import { fakeGh, issue as ghIssue, pull as ghPull } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

const UNREAD_WAIT = 'The advice to wait in data/demo/waits/99.json can’t be read, so PR #99 asks for you as usual.';
const project = { id: 'demo', name: 'Demo', repo: 'example/demo' };

/** A board folder with a broken advice file, two that name each other and a plan with a line that is no bundle. */
async function boardFolder(t) {
  const here = fileURLToPath(new URL('..', import.meta.url));
  const root = await mkdtemp(join(tmpdir(), 'waits-notices-'));
  t.after(() => removeTempDir(root));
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
  const prs = [51, 52].map((number) => ({ ...ghPull(number), number, title: `AB-${number - 50} · Thing`, url: null, state: 'OPEN', isDraft: false, body: '', createdAt: at, updatedAt: at, headRefName: `ab-${number}`, headRefOid: 'a'.repeat(40), closingIssuesReferences: nodes(), commits: nodes() }));
  const fake = await fakeGh({ isPrivate: true, prs });
  t.after(() => removeTempDir(fake.bin));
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

// The board is built once more when a reviewer's report is taken over, so the advice and the bundles go on it after that.
test('advice to wait and a planned bundle are on the board that the report is taken over into', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'waits-taken-'));
  t.after(() => removeTempDir(root));
  const here = fileURLToPath(new URL('..', import.meta.url));
  for (const part of ['server.mjs', 'team.mjs', 'src', 'public', 'team', 'package.json']) await cp(join(here, part), join(root, part), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  const code = join(root, 'code');
  const worktree = join(code, '.claude', 'worktrees', 'rev');
  const sessions = join(root, 'sessions');
  const sha = 'a'.repeat(40);
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 4999, refreshSeconds: 60, projects: [{ ...project, dir: code }] }));
  await mkdir(join(worktree, 'data', 'demo', 'reviews'), { recursive: true });
  await mkdir(sessions, { recursive: true });
  const template = JSON.parse(await readFile(join(here, 'team', 'templates', 'review.json'), 'utf8'));
  const taken = join(worktree, 'data', 'demo', 'reviews', '51.json');
  await writeFile(taken, JSON.stringify({ ...template, pr: 51, headSha: sha, createdAt: '2026-06-02T10:00:00Z', part: 'Shop', findings: [] }));
  // A report that was changed just now is left for the next reading.
  await utimes(taken, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  const last = Date.now() - 120_000;
  await writeFile(join(sessions, 'local_rev.json'), JSON.stringify({ sessionId: 'local_rev', title: 'Review of PR #51', cwd: worktree, originCwd: code, branch: 'claude/rev', createdAt: last - 60_000, lastActivityAt: last, lastTurnEdgeAt: last, latestUserFrameAt: last - 40_000 }));
  await mkdir(join(root, 'data', 'demo', 'waits'), { recursive: true });
  await writeFile(join(root, 'data', 'demo', 'waits', '51.json'), JSON.stringify({ pr: 51, on: 52, ticket: 'AB-2', reason: 'Same list.' }));
  await mkdir(join(root, 'data', 'demo', 'plans', 'things'), { recursive: true });
  await writeFile(join(root, 'data', 'demo', 'plans', 'things', 'plan.md'), '# Plan\n\n## Bundles\n\n- AB-3, AB-4: same files\n');

  const nodes = (list = []) => ({ nodes: list });
  const at = '2026-01-01T00:00:00Z';
  const issues = [1, 2, 3, 4].map((n) => ({ ...ghIssue(n), number: n, title: `AB-${n} · Thing ${n}`, url: null, state: 'OPEN', body: '', createdAt: at, updatedAt: at, labels: nodes(), subIssues: nodes() }));
  const prs = [1, 2].map((n) => ({ ...ghPull(50 + n), number: 50 + n, title: `AB-${n} · Thing ${n}`, url: null, state: 'OPEN', isDraft: false, body: '', createdAt: at, updatedAt: at, headRefName: `ab-${n}`, headRefOid: sha, closingIssuesReferences: nodes([{ number: n, repository: { nameWithOwner: 'example/demo' } }]), commits: nodes() }));
  const fake = await fakeGh({ isPrivate: true, issues, prs });
  t.after(() => removeTempDir(fake.bin));
  // Only the stand-in: neither reaches the real gh.
  const env = { PATH: fake.bin, HOME: root, CLAUDE_CONFIG_DIR: root, AGENT_BOARD_SESSIONS: sessions };
  const status = () => new Promise((done, fail) => execFile(process.execPath, ['team.mjs', 'status', 'demo'], { cwd: root, env, timeout: 20_000 }, (error, stdout, stderr) => (error ? fail(new Error(stderr)) : done(stdout))));
  assert.match(await status(), /## Advised to wait, not asked of the user yet\n- AB-1 · Thing 1: PR #51 waits for AB-2\. Same list\./);

  // Again for the server, with the report still to be taken over.
  await rm(join(root, 'data', 'demo', 'reviews'), { recursive: true, force: true });
  const { server, port } = await startServer({ cwd: root, env });
  t.after(() => server.kill());
  const { cards } = await (await fetch(`http://127.0.0.1:${port}/api/projects/demo`)).json();
  const [one, three] = [1, 3].map((n) => cards.find((c) => c.number === n));
  assert.deepEqual([one.column, one.reportFromReviewer, one.advisedWait?.ref, one.turn.who], ['review', true, 'AB-2', null]);
  assert.deepEqual(three.plannedWith?.map((c) => c.key), ['AB-4']);
});
