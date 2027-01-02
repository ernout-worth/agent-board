import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { requestHtml, signalHtml } from '../public/request.js';
import { addRequestIssue, requestArgs } from '../src/github.mjs';
import { requestBlocks, requestBody, requestTitle } from '../src/request-issue.mjs';
import { askAbout, readRequests, Refused, requestInstructions, requestsOnPage, writeRequest } from '../src/requests.mjs';
import { startInstructions } from '../src/team.mjs';
import { demoProject } from './demo.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

const run = promisify(execFile);
const here = new URL('..', import.meta.url).pathname;

const doc = { name: '0001.md', path: 'docs/adr/0001.md', version: 'v1', title: 'Keep files in the cloud', status: 'Accepted', summary: null, text: '# x', url: 'https://example.test/0001' };
const DOCS = [{ id: 'adr', name: 'ADR', docs: [doc] }];
const body = { kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', text: 'Use the phone number too.' };
const request = { n: 1, kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', title: 'Keep files in the cloud', text: 'Use the phone number too.', at: '2026-12-26T10:00:00.000Z', issue: null, pr: null, status: 'new' };

test('the arguments for gh hold the label, the title and the body, and only that', () => {
  const a = requestArgs({ repo: 'example/demo', isPrivate: true, request });
  assert.deepEqual(a.label, ['label', 'create', 'board-request', '--repo', 'example/demo', '--description', 'A request from the agent board']);
  assert.deepEqual(a.issue, [
    'issue', 'create', '--repo', 'example/demo',
    '--title', 'Board request: Change · Keep files in the cloud',
    '--body', 'A request from the agent board: change a document on the ADR tab.\n\nWhat should be different:\n\nUse the phone number too.\n\nDocument: [`docs/adr/0001.md`](https://github.com/example/demo/blob/HEAD/docs/adr/0001.md)',
    '--label', 'board-request',
  ]);
  // Nothing of this computer or of the board is in it.
  const all = JSON.stringify(a);
  for (const leak of [process.env.HOME, process.env.USER, here, 'config.json', 'data/', 'account']) assert.ok(!leak || !all.includes(leak), leak);
  assert.match(requestBody({ repo: 'o/r', request: { ...request, kind: 'withdraw' } }), /withdraw a document[\s\S]*Their reason to withdraw it/);
  assert.match(requestBody({ repo: 'o/r', request: { ...request, kind: 'delete', tab: 'design', path: 'docs/design/a b.md' } }), /Design system tab[\s\S]*Their reason to delete it[\s\S]*blob\/HEAD\/docs\/design\/a%20b\.md/);
});

test('the title has no backticks and is at most 100 characters, cut at a word', () => {
  assert.equal(requestTitle({ kind: 'withdraw', title: 'Use `fetch` always' }), 'Board request: Withdraw · Use fetch always');
  const long = requestTitle({ kind: 'delete', title: 'word '.repeat(60) });
  assert.ok(long.length <= 100, long.length);
  assert.match(long, /^Board request: Delete · word( word)*…$/);
});

test('the function for the arguments refuses a repository that is not exactly private, whoever calls it', async () => {
  for (const isPrivate of [false, undefined, null, 'true', 1, 'private', {}, [true]]) {
    assert.throws(() => requestArgs({ repo: 'o/r', isPrivate, request }), /not private/, String(isPrivate));
    await assert.rejects(addRequestIssue({ repo: 'o/r' }, { isPrivate, request }), /not private/);
    assert.ok(requestBlocks(isPrivate));
  }
  assert.equal(requestBlocks(true), null);
});

// A stand-in for the saving and the creating, that records everything.
function stand(isPrivate, over = {}) {
  const calls = [];
  const kept = [];
  const ask = (b = body, extra = {}) => askAbout({
    project: { id: 'demo', repo: 'example/demo' },
    body: b,
    load: async () => (calls.push('read'), { data: { docs: DOCS, prs: [], ...(isPrivate === 'absent' ? {} : { isPrivate }) }, error: null }),
    list: async () => kept,
    save: async (r) => (calls.push('save'), kept.push(r)),
    create: async (r) => (calls.push(`issue:${r.kind}:${r.path}`), { number: 77 }),
    ...over,
    ...extra,
  });
  return { calls, kept, ask };
}

test('a private repository: one issue, made after the checks, and its number is in the request', async () => {
  const s = stand(true);
  const said = await s.ask();
  assert.match(said.message, /Issue #77 is made in the project’s private repository/);
  assert.deepEqual(s.calls, ['read', 'issue:change:docs/adr/0001.md', 'save']);
  assert.deepEqual(s.kept.map((r) => [r.n, r.issue, r.status]), [[1, 77, 'new']]);
  // A click that fails the checks makes no issue.
  const t = stand(true);
  await assert.rejects(t.ask({ ...body, version: 'v0' }), (e) => e instanceof Refused && /changed since/.test(e.message));
  await assert.rejects(t.ask({ ...body, text: ' ' }), Refused);
  assert.deepEqual(t.calls, ['read', 'read']);
});

test('a repository that is public, unknown or says anything but true: no issue at all, also when the click claims it is private', async () => {
  const lies = { private: true, isPrivate: true, issue: 5, repo: 'o/other', account: 'x', createIssue: true, github: { isPrivate: true }, status: 'taken' };
  for (const isPrivate of [false, 'absent', undefined, null, 'true', 1, 'yes', {}]) {
    const s = stand(isPrivate);
    const said = await s.ask({ ...body, ...lies });
    assert.equal(said.message, 'Asked for. The lead hears it.', String(isPrivate));
    assert.deepEqual(s.calls, ['read', 'save']);
    assert.deepEqual(s.kept.map((r) => [r.issue, r.status]), [[null, 'new']]);
  }
});

test('the issue fails: nothing is saved and the answer says why; the file fails after the issue: the answer names the issue', async () => {
  const s = stand(true, { create: async () => { throw new Error('GitHub did not take it: HTTP 403'); } });
  await assert.rejects(s.ask(), (e) => e instanceof Refused && /GitHub did not take it: HTTP 403/.test(e.message));
  assert.deepEqual(s.calls, ['read']);
  assert.deepEqual(s.kept, []);
  // The second click is not held by the first.
  const t = stand(true, { save: async () => { throw new Error('disk'); } });
  assert.match((await t.ask()).message, /The issue #77 is on GitHub, but the lead was not told\. Tell the lead\./);
  const u = stand(false, { save: async () => { throw new Error('disk'); } });
  await assert.rejects(u.ask(), /could not be saved/);
  const v = stand(true, { create: async () => ({ number: null }) });
  await assert.rejects(v.ask(), /did not say its number/);
  assert.deepEqual(v.kept, []);
});

test('gh is called once for the label and once for the issue, as the stand-in sees it, and not at all for a repository that is not private', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'board-request-issue-'));
  const saved = process.env.PATH;
  try {
    await mkdir(join(dir, 'bin'));
    const log = join(dir, 'calls.txt');
    await writeFile(join(dir, 'bin', 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nif [ "$1 $2" = "issue create" ]; then echo https://github.com/example/demo/issues/41; fi\n`);
    await chmod(join(dir, 'bin', 'gh'), 0o755);
    process.env.PATH = `${join(dir, 'bin')}:${saved}`;
    for (const isPrivate of [false, undefined, null]) await assert.rejects(addRequestIssue({ repo: 'example/demo' }, { isPrivate, request }), /not private/);
    assert.equal(await readFile(log, 'utf8').catch(() => ''), '');
    const made = await addRequestIssue({ repo: 'example/demo' }, { isPrivate: true, request });
    assert.deepEqual([made.number, made.url], [41, 'https://github.com/example/demo/issues/41']);
    // The body has several lines: only the lines that start a call count.
    const lines = (await readFile(log, 'utf8')).split('\n').filter((l) => /^(label|issue) /.test(l));
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^label create board-request --repo example\/demo --description A request from the agent board$/);
    assert.match(lines[1], /^issue create --repo example\/demo --title Board request: Change · Keep files in the cloud --body A request from the agent board/);
  } finally {
    process.env.PATH = saved;
    await removeTempDir(dir);
  }
});

test('the real server, on a copy with an invented project and a stand-in gh: the click decides, the page cannot', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-request-server-'));
  let server;
  try {
    for (const n of ['server.mjs', 'src', 'public', 'team']) await cp(join(here, n), join(root, n), { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'example/demo' }] }));
    await mkdir(join(root, 'bin'));
    const log = join(root, 'calls.txt');
    // The stand-in answers the questions of the board. `private.txt` says what GitHub says about the repository.
    await writeFile(join(root, 'bin', 'gh'), `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n');
const priv = readFileSync(${JSON.stringify(join(root, 'private.txt'))}, 'utf8').trim();
const isPrivate = priv === 'true' ? true : priv === 'false' ? false : undefined;
const query = args.find((a) => a.startsWith('query=')) ?? '';
if (args[0] === 'api' && args[1] === 'graphql') {
  const page = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] };
  const adr = { entries: [{ name: '0001.md', path: 'docs/adr/0001.md', type: 'blob', object: { oid: 'v1', byteSize: 5, isBinary: false, isTruncated: false, text: '# Keep files in the cloud\\n\\nStatus: Accepted\\n' } }] };
  // A reading after the first one asks for what changed, in one question.
  const repository = query.includes('changed:') ? { isPrivate, changed: page, epics: page, open: page, recent: page } : query.includes('pullRequests') ? { pullRequests: page } : query.includes('issues(') ? { isPrivate, issues: page } : { defaultBranchRef: { name: 'main' }, adr, design: null, security: null };
  console.log(JSON.stringify({ data: { repository } }));
} else if (args[0] === 'issue' && args[1] === 'create') {
  console.log('https://github.com/example/demo/issues/41');
} else if (args[0] === 'api') {
  process.exit(1);
}
`);
    await chmod(join(root, 'bin', 'gh'), 0o755);
    const env = { ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions'), PATH: `${join(root, 'bin')}:${process.env.PATH}` };
    const started = await startServer({ cwd: root, env });
    server = started.server;
    const { port } = started;
    const post = (b) => fetch(`http://localhost:${port}/api/projects/demo/requests`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${port}` }, body: JSON.stringify(b) });
    const issueCalls = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((l) => /^(issue|label) /.test(l));
    const files = async () => (await readRequests(root, 'demo')).map((r) => [r.n, r.issue]);
    const lie = { ...body, private: true, isPrivate: true, issue: 9, createIssue: true };

    // GitHub says public, or says nothing: it stays on this computer, however the click lies.
    for (const [said, n] of [['false', 1], ['unknown', 2]]) {
      await writeFile(join(root, 'private.txt'), said);
      const res = await post(n === 1 ? lie : { ...lie, text: 'Another.', path: 'docs/adr/0001.md' });
      assert.equal(res.status, 200, await res.clone().text());
      assert.deepEqual(await issueCalls(), [], said);
      assert.equal((await files()).at(-1)[1], null);
      // Let the next click be about a document without a request: end this one.
      const { markRequest } = await import('../src/requests.mjs');
      await markRequest(root, 'demo', n, { status: 'taken' });
      await markRequest(root, 'demo', n, { status: 'pr', pr: 1 });
      await markRequest(root, 'demo', n, { status: 'dropped' });
    }
    // GitHub says private: one label, one issue, and the number is in the file.
    await writeFile(join(root, 'private.txt'), 'true');
    const res = await post({ ...body, text: 'Third.' });
    assert.equal(res.status, 200, await res.clone().text());
    const calls = await issueCalls();
    assert.equal(calls.length, 2);
    assert.match(calls[0], /^label create board-request /);
    assert.match(calls[1], /^issue create --repo example\/demo --title Board request: Change · Keep files in the cloud /);
    assert.deepEqual(await files(), [[1, null], [2, null], [3, 41]]);
    assert.match((await res.json()).message, /Issue #41/);
    // The page hears of the issue, with a link.
    const shown = await (await fetch(`http://localhost:${port}/api/projects/demo`)).json();
    assert.equal(shown.privateRepo, true);
    assert.deepEqual(shown.requests.map((r) => r.issue), [{ number: 41, url: 'https://github.com/example/demo/issues/41' }]);
    assert.ok(!(await readdir(join(root, 'data', 'demo', 'requests'))).some((n) => n.endsWith('.tmp')));
  } finally {
    server?.kill();
    await removeTempDir(root);
  }
});

test('the page says where the request goes and shows the issue with a link; the lead is told about it', () => {
  const html = (privateRepo) => requestHtml({ ...doc }, 'adr', { requests: [], ago: () => 'now', privateRepo, req: { kind: 'change', path: doc.path, text: '' } });
  assert.match(html(true), /This becomes an issue in this project’s private repository on GitHub\. Write no names\./);
  assert.doesNotMatch(html(true), /stays on this computer/);
  for (const v of [false, undefined]) assert.match(html(v), /This stays on this computer\. The lead hears it\./);
  const line = signalHtml({ kind: 'change', text: 'x', at: 'a', state: 'new', issue: { number: 41, url: 'https://github.com/example/demo/issues/41' } }, () => 'now');
  assert.match(line, /<a href="https:\/\/github\.com\/example\/demo\/issues\/41"[^>]*>Issue #41<\/a> holds it on GitHub\./);
  assert.doesNotMatch(signalHtml({ kind: 'change', text: 'x', at: 'a', state: 'new', issue: null }, () => 'now'), /Issue #/);
  assert.deepEqual(requestsOnPage([{ ...request, issue: 41 }], [], 'example/demo')[0].issue, { number: 41, url: 'https://github.com/example/demo/issues/41' });
  assert.equal(requestsOnPage([request], [], 'example/demo')[0].issue, null);
  const project = { id: 'demo', repo: 'example/demo' };
  assert.match(requestInstructions({ project, request: { ...request, issue: 41 }, boardDir: '/b' }).message, /issue #41[\s\S]*Closes #41/);
  assert.doesNotMatch(requestInstructions({ project, request, boardDir: '/b' }).message, /Closes/);
  const settings = JSON.parse(readFileSync(new URL('../team/settings.json', import.meta.url), 'utf8'));
  const prompt = (r) => startInstructions({ role: 'architect', project: { ...project, name: 'Demo', dir: '/demo' }, settings, boardDir: '/b', target: {}, request: r });
  assert.match(JSON.stringify(prompt({ ...request, issue: 41 })), /Closes #41/);
  assert.doesNotMatch(JSON.stringify(prompt(request)), /Closes #/);
});

test('in the demo the request gets an invented issue number and the project is private', () => {
  const d = demoProject();
  assert.equal(d.github().isPrivate, true);
  assert.equal(typeof d.requestIssue({}).number, 'number');
});

test('of answers about a baseline the issue and the lead get baselines and codes only, with names made safe', () => {
  const request = { n: 3, kind: 'baseline-answers', path: 'docs/security-baselines.md', issue: 7, title: 'A1', lines: [{ baseline: 'List <b> #4 @someone', edition: '2025', code: 'A1', question: 'Who may join?', line: '<!-- Answered by the user, 2026-03-20: “Quibblefish.” -->' }] };
  const said = [requestBody({ repo: 'o/r', request }), requestInstructions({ project: { id: 'p', repo: 'o/r' }, request, boardDir: '/board' }).message].join('\n');
  assert.doesNotMatch(said, /Quibblefish|Who may join|<b>|@someone/);
  assert.match(said, /A1/);
  assert.match(said, /start security p request 3/);
  const { kind, project, n, after } = requestInstructions({ project: { id: 'p', repo: 'o/r' }, request, boardDir: '/board' });
  assert.deepEqual([kind, project, n, after], ['request', 'p', 3, 'node team.mjs request-taken p 3']);
  assert.match(requestBody({ repo: 'o/r', request }), /put answers to questions about a baseline[^]*\n- List b #\u200b4 [^\n]*someone, 2025: A1\n[^]*blob\/HEAD\/docs\/security-baselines\.md/);
});
