// A coder and an architect are told to check what becomes public, unless the repository is private for certain (AB-271). Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { buildBoard } from '../src/board.mjs';
import { startInstructions } from '../src/team.mjs';
import { board } from './board-on-fake.mjs';
import { issue, pull } from './demo.mjs';
import { issue as onGitHub } from './fake-gh.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const settings = JSON.parse(await read('team/settings.json'));
const { cards } = buildBoard({ repo: 'o/r', issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two')], prs: [pull(5, 'A-2 · Two', { closes: [2] })], sessions: [], reports: {} });
const card = (n) => cards.find((c) => c.number === n);
const brief = { slug: 'x', name: 'X', status: 'approved', path: '/board/data/p/briefs/x.md', body: '' };
const text = (role, over = {}) => {
  const r = startInstructions({ role, project: { id: 'p', name: 'Invented', repo: 'o/r' }, settings, boardDir: '/board', target: role === 'architect' ? { brief } : { card: card(role === 'coder' ? 1 : 2) }, ...over });
  return r.then?.message ?? r.prompt;
};
const CHECK = '"The check on a public text" in `/board/team/roles/lead.md`';

test('with a public repository the start text of the coder and the architect names the check', () => {
  assert.ok(text('coder', { isPrivate: false }).includes(`The repository is public. Before you open the pull request, do ${CHECK} on its title and its text.`));
  assert.ok(text('architect', { isPrivate: false }).includes(`The repository is public. While you write, keep to ${CHECK}: in every ticket and in the text of a pull request.`));
});

test('with a private repository it does not', () => {
  for (const role of ['coder', 'architect']) assert.doesNotMatch(text(role, { isPrivate: true }), /check on a public text/i, role);
});

test('when the board does not know, it does, and says so', () => {
  for (const role of ['coder', 'architect']) for (const isPrivate of [null, undefined, 'true']) {
    const said = text(role, { isPrivate });
    assert.ok(said.includes('The board does not know whether the repository is public, so take it that it is. '), role);
    assert.ok(said.includes(CHECK), role);
  }
});

test('a role that writes nothing for GitHub is not told', () => {
  for (const role of ['reviewer', 'scrum']) assert.doesNotMatch(text(role, { isPrivate: false, ...(role === 'scrum' && { target: {} }) }), /check on a public text/i, role);
});

test('the place it points to is there, and the coder and the architect point to it in their own file', async () => {
  const [lead, coder, architect] = await Promise.all(['lead', 'coder', 'architect'].map((role) => read(`team/roles/${role}.md`)));
  assert.equal(lead.match(/^## The check on a public text$/gm)?.length, 1);
  for (const role of [coder, architect]) assert.match(role, /"The check on a public text" in `team\/roles\/lead\.md`/);
});

test('`start` goes by what GitHub says of the repository, and a request that is an issue is in a private one', async (t) => {
  const b = await board(t, { start: { issues: [onGitHub(1)], prs: [] } });
  const run = async (...args) => {
    const r = JSON.parse((await promisify(execFile)(process.execPath, ['team.mjs', 'start', ...args], { cwd: b.dir, env: b.env })).stdout);
    return r.then?.message ?? r.prompt;
  };
  await b.fake.set({ isPrivate: false });
  assert.match(await run('coder', 'p', '#1'), /The repository is public\. Before you open/);
  await b.fake.set({ isPrivate: true });
  assert.doesNotMatch(await run('coder', 'p', '#1'), /check on a public text/i);
  // A request reads nothing from GitHub. The board only makes an issue of it in a private repository.
  await mkdir(join(b.dir, 'data', 'p', 'requests'), { recursive: true });
  const request = (issue) => writeFile(join(b.dir, 'data', 'p', 'requests', '1.json'), JSON.stringify({ n: 1, kind: 'change', tab: 'adr', path: 'docs/adr/0001-invented.md', version: 'v', title: 'Invented', text: 'Invented.', at: '2026-05-01T10:00:00Z', issue, pr: null, status: 'taken' }));
  await request(null);
  assert.match(await run('architect', 'p', 'request', '1'), /The board does not know whether the repository is public/);
  await request(7);
  assert.doesNotMatch(await run('architect', 'p', 'request', '1'), /check on a public text/i);
});

test('without a repository the board does not know yet what it will be', async (t) => {
  const b = await board(t, { start: { issues: [], prs: [] } });
  const file = join(b.dir, 'config.json');
  const config = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...config, projects: [...config.projects, { id: 'q', name: 'New', code: 'Q1AB' }] }));
  await mkdir(join(b.dir, 'data', 'q', 'briefs'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'q', 'briefs', 'x.md'), '# X\nStatus: approved\n');
  const { stdout } = await promisify(execFile)(process.execPath, ['team.mjs', 'start', 'architect', 'q', 'x'], { cwd: b.dir, env: b.env });
  assert.match(stdout, /The board does not know whether the repository is public/);
});
