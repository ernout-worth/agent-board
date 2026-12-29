// Your stars: how the label is read, what a click writes, and what you see. Every `gh` here is a stand-in with invented answers.
import assert from 'node:assert/strict';
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { cleanStars, starsOf } from '../src/stars.mjs';
import { starArgs } from '../src/actions.mjs';
import { ideaArgs } from '../src/github.mjs';
import { buildBoard } from '../src/board.mjs';
import { issue } from './demo.mjs';
import { startServer } from './free-port.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

// The panel of a ticket is drawn by the page's own modules, which want something to listen to.
const nothing = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.document = { getElementById: () => nothing, addEventListener() {} };
globalThis.addEventListener = () => {};
globalThis.location = { hash: '' };
const { ticketHtml } = await import('../public/ticket.js');

test('the label is read as one, two or three stars; two star labels, or one the board does not know, count as none', () => {
  assert.deepEqual(['stars:1', 'stars:2', 'stars:3'].map((l) => starsOf(['idea', l])), [1, 2, 3]);
  assert.deepEqual([[], ['idea'], ['stars:1', 'stars:3'], ['stars:4'], ['stars:0'], ['stars:two'], ['stars:2', 'stars:x']].map(starsOf), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(starsOf(), 0);
  // A label made by hand may have capitals.
  assert.equal(starsOf(['Stars:2']), 2);
  for (const no of [4, -1, 1.5, '2', null]) assert.throws(() => cleanStars(no), /one, two or three/);
});

const on = (labels, over = {}) => issue(5, 'Report 5', { labels: ['feedback', ...labels], ...over });
const args = (labels, stars, over = {}) => starArgs({ repo: 'o/r', isPrivate: true, issue: on(labels), stars, ...over });

test('one star label is set and the others come off; nothing else of the issue changes', () => {
  assert.deepEqual(args(['stars:1', 'kind:bug'], 3), {
    label: ['label', 'create', 'stars:3', '--repo', 'o/r', '--description', 'How much you want it, set on the agent board'],
    edit: ['issue', 'edit', '5', '--repo', 'o/r', '--add-label', 'stars:3', '--remove-label', 'stars:1'],
  });
  assert.deepEqual(args(['stars:2'], 0), { label: null, edit: ['issue', 'edit', '5', '--repo', 'o/r', '--remove-label', 'stars:2'] });
  assert.deepEqual(args(['stars:2'], 2), { label: null, edit: null });
  assert.deepEqual(args(['stars:2', 'stars:9'], 2).edit.slice(5), ['--remove-label', 'stars:9']);
  // GitHub takes it for the same label, so it is not added and taken away in one go.
  assert.deepEqual(args(['Stars:2'], 2), { label: null, edit: null });
  assert.deepEqual(args(['Stars:2'], 3).edit.slice(5), ['--add-label', 'stars:3', '--remove-label', 'Stars:2']);
});

test('stars go to an open item of Input in a private repository only', () => {
  for (const isPrivate of [false, undefined, 'true']) assert.throws(() => args([], 2, { isPrivate }), /not private/);
  assert.throws(() => args([], 2, { issue: issue(5, 'A plain ticket') }), /not on Input/);
  assert.throws(() => args([], 2, { issue: undefined }), /not on Input/);
  assert.throws(() => args([], 2, { issue: on([], { state: 'CLOSED', stateReason: 'COMPLETED' }) }), /done or rejected/);
  assert.throws(() => args(['status:rejected'], 2), /done or rejected/);
});

test('what is added with stars gets the label, which is made first; without stars there is none', () => {
  const add = (stars) => ideaArgs({ repo: 'o/r', isPrivate: true, text: 'A gift card', stars });
  assert.deepEqual(add(2).stars.slice(0, 3), ['label', 'create', 'stars:2']);
  assert.deepEqual(add(2).issue.slice(-4), ['--label', 'idea', '--label', 'stars:2']);
  assert.equal(add(0).stars, undefined);
  assert.equal(add(undefined).issue.includes('stars:0'), false);
  assert.throws(() => add(5), /one, two or three/);
});

test('a ticket that came from Input shows its stars in its panel; a ticket that did not shows none', () => {
  const issues = [on(['status:ticket', 'stars:2']), issue(6, 'D-6 · Plain', { labels: ['stars:3'] })];
  const { cards } = buildBoard({ repo: 'o/r', issues, prs: [], sessions: [] });
  assert.deepEqual(cards.map((c) => c.stars), [2, undefined]);
  const d = { cards, epics: [], briefs: [], repo: 'o/r', columns: cards.map((c) => ({ id: c.column, title: c.column })) };
  assert.match(ticketHtml(cards[0], d, { project: 'p', view: 'board' }), /role="img" aria-label="2 of 3 stars"/);
});

/** A `gh` that logs every call. It answers with one report, number 5, and fails `issue edit` when `fail` is set. */
async function fakeGh({ isPrivate, labels, fail }) {
  const bin = await mkdtemp(join(tmpdir(), 'stars-gh-'));
  const log = join(bin, 'calls.log');
  const nothing = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
  const one = { number: 5, title: 'Report 5', url: 'https://example.test/o/r/issues/5', state: 'OPEN', stateReason: null, body: '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', closedAt: null, labels: { nodes: ['feedback', ...labels].map((name) => ({ name })) }, subIssues: { nodes: [] } };
  const api = JSON.stringify({ data: { repository: { isPrivate, issue: one, issues: { ...nothing, nodes: [one] }, pullRequests: nothing } } });
  await writeFile(join(bin, 'package.json'), '{"type":"commonjs"}');
  await writeFile(join(bin, 'gh'), `#!${process.execPath}
const a = process.argv.slice(2);
require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');
if (a.join(' ').includes('contents/docs/')) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
if (a[0] === 'api') console.log(${JSON.stringify(api)});
else if (a[0] === 'label') { console.error('label already exists'); process.exit(1); }
else if (${Boolean(fail)}) { console.error('HTTP 502: Bad gateway'); process.exit(1); }
`);
  await chmod(join(bin, 'gh'), 0o755);
  return { bin, writes: async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((a) => a[0] !== 'api') };
}

/** A copy of the board's code with its own data, so nothing of the real board is touched. */
async function board(gh, run) {
  const dir = await mkdtemp(join(tmpdir(), 'board-stars-'));
  for (const n of ['server.mjs', 'src', 'public', 'team']) await cp(join(root, n), join(dir, n), { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'o/r' }] }));
  await mkdir(join(dir, 'data', 'demo'), { recursive: true });
  const fake = await fakeGh(gh);
  const { server, port } = await startServer({ cwd: dir, env: { ...process.env, PATH: `${fake.bin}:${process.env.PATH}`, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions') } });
  const at = `http://localhost:${port}`;
  const give = (stars) => fetch(`${at}/api/projects/demo/feedback/5/stars`, { method: 'POST', headers: { 'content-type': 'application/json', origin: at }, body: JSON.stringify({ stars }) });
  try {
    const add = (body) => fetch(`${at}/api/projects/demo/ideas`, { method: 'POST', headers: { 'content-type': 'application/json', origin: at }, body: JSON.stringify(body) });
    await run({ give, add, writes: fake.writes });
  } finally {
    server.kill();
    await rm(dir, { recursive: true, force: true });
    await rm(fake.bin, { recursive: true, force: true });
  }
}

test('the server sets the one label on fresh GitHub data, and passes on when GitHub does not take it', async () => {
  await board({ isPrivate: true, labels: ['stars:1'] }, async ({ give, writes }) => {
    const res = await give(3);
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal((await res.json()).message, '3 stars for #5.');
    assert.deepEqual(await writes(), [
      ['label', 'create', 'stars:3', '--repo', 'o/r', '--description', 'How much you want it, set on the agent board'],
      ['issue', 'edit', '5', '--repo', 'o/r', '--add-label', 'stars:3', '--remove-label', 'stars:1'],
    ]);
    assert.equal((await give(7)).status, 409);
    // No number is not "no stars".
    const before = (await writes()).length;
    assert.equal((await give(undefined)).status, 409);
    assert.equal((await writes()).length, before);
  });
  await board({ isPrivate: true, labels: [], fail: true }, async ({ give }) => {
    const res = await give(1);
    assert.equal(res.status, 409);
    assert.match(await res.text(), /GitHub did not take it: HTTP 502/);
  });
});

test('a project with a public repository gets no stars, and the server refuses to set one', async () => {
  await board({ isPrivate: false, labels: [] }, async ({ give, writes }) => {
    const res = await give(2);
    assert.equal(res.status, 409);
    assert.match(await res.text(), /not private, so the board gives no stars/);
    assert.deepEqual(await writes(), []);
  });
});

test('the server makes what you add with stars carry their label', async () => {
  await board({ isPrivate: true, labels: [] }, async ({ add, writes }) => {
    assert.equal((await add({ kind: 'idea', text: 'A gift card', stars: 9 })).status, 409);
    assert.deepEqual(await writes(), []);
    assert.equal((await add({ kind: 'idea', text: 'A gift card', stars: 2 })).status, 200);
    assert.deepEqual((await writes()).find((a) => a[0] === 'issue').slice(-4), ['--label', 'idea', '--label', 'stars:2']);
  });
});
