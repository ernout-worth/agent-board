// A map that could not be read is not the same as no map: the commands, the board's server and the pages say which of the two it is.
// Also the name of the epic as the part, as the commands use it. Everything here is invented, and nothing goes to GitHub.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { overviewHtml } from '../public/overview.js';
import { specsHtml } from '../public/specs.js';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

/** The invented account that reads, and opened what these answers hold. */
const WHO = { __typename: 'User', login: 'invented' };

// Home hooks its buttons at load; this gives them somewhere to hook to. Only the markup is looked at.
const element = () => ({ addEventListener() {}, querySelectorAll: () => [] });
globalThis.document ??= { getElementById: element };
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { homeHtml } = await import('../public/home.js');

const here = fileURLToPath(new URL('..', import.meta.url));
const sha = 'a'.repeat(40);
const MAP = '# Parts\n\n## Shop\nSells.\n\n# Open questions\n- Shop: Which colour is the button?\n  - Blue.\n  - Green.\n';
const OUTSIDE = '# Parts\n\n## Customer\nBuys.\n- place: left, outside\n';
const report = { ...JSON.parse(await readFile(join(here, 'team', 'templates', 'review.json'), 'utf8')), pr: 5, headSha: sha };

/** A copy of the board with a project that has an epic and one pull request. `map` is the text of docs/map.md, or the HTTP status GitHub refuses it with. */
async function board(t, map) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-unread-'));
  t.after(() => removeTempDir(dir));
  for (const f of ['team', 'team.mjs', 'server.mjs', 'src', 'public']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
  const issue = (number, title, labels) => ({ number, title, url: `https://example.test/${number}`, state: 'OPEN', stateReason: null, body: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', closedAt: null, labels: { nodes: labels.map((name) => ({ name })) }, subIssues: { nodes: [] }, author: WHO });
  const issues = JSON.stringify({ data: { viewer: WHO, repository: { isPrivate: true, issues: page([issue(2, 'A-1 · One', ['epic:3']), issue(3, 'Returns', ['epic'])]) } } });
  const prs = JSON.stringify({ data: { repository: { pullRequests: page([{ number: 5, title: 'A-1 · One', url: 'https://example.test/pull/5', state: 'OPEN', isDraft: true, body: 'Closes #2', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', mergedAt: null, mergeable: 'MERGEABLE', baseRefName: 'main', headRefName: 'a-1', headRefOid: sha, mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, files: { pageInfo: { hasNextPage: false }, nodes: [{ path: 'src/invented.js', changeType: 'MODIFIED' }] }, closingIssuesReferences: { nodes: [{ number: 2, repository: { nameWithOwner: 'x/y' } }] }, commits: { nodes: [] }, author: WHO, isCrossRepository: false, headRepositoryOwner: WHO }]) } } });
  const file = typeof map === 'string' ? JSON.stringify({ url: 'https://example.test/map', content: Buffer.from(map).toString('base64'), version: 'v' }) : null;
  const answerMap = file ? `console.log(${JSON.stringify(file)});` : `{ console.error(${JSON.stringify(`gh: ${map === 404 ? 'Not Found' : 'Forbidden'} (HTTP ${map})`)}); process.exit(1); }`;
  await mkdir(join(dir, 'bin'));
  // One empty chat, so the board does not report that it found none.
  await mkdir(join(dir, 'sessions'));
  await writeFile(join(dir, 'sessions', 'local_x.json'), '{}');
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await writeFile(join(dir, 'bin', 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2);\nconst q = a.find((x) => x.startsWith('query=')) ?? '';\nif (q.includes('issues(first')) console.log(${JSON.stringify(issues)});\nelse if (q.includes('object(expression')) console.log('{"data":{"repository":{}}}');\nelse if (q.includes('pullRequests(first')) console.log(${JSON.stringify(prs)});\nelse if (String(a[1]).endsWith('contents/docs/map.md')) ${answerMap}\nelse process.exit(1);\n`);
  await chmod(join(dir, 'bin', 'gh'), 0o755);
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'P', code: 'P1AB', repo: 'x/y', dir: `${dir}/code` }, { id: 'q', name: 'Q', code: 'Q1AB' }] }));
  await mkdir(join(dir, 'data', 'p', 'reviews'), { recursive: true });
  const env = { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, AGENT_BOARD_SESSIONS: join(dir, 'sessions') };
  const run = (...args) => new Promise((resolve) => execFile('node', ['team.mjs', ...args], { cwd: dir, env }, (e, out, err) => resolve({ code: e?.code ?? 0, out, err })));
  const start = () => run('start', 'reviewer', 'p', 'A-1', '--lead', 'claude-opus-5-5', 'xhigh');
  const check = async (over) => {
    await writeFile(join(dir, 'data', 'p', 'reviews', '5.json'), JSON.stringify({ ...report, ...over }));
    return run('check-report', 'p', '5');
  };
  return { dir, env, run, start, check };
}

/** The board's own server over that copy, on a port of its own, stopped by its process when the test ends. */
async function serve(t, { dir, env }) {
  const { server, port } = await startServer({ cwd: dir, env });
  t.after(() => server.kill());
  const url = `http://127.0.0.1:${port}/api`;
  return {
    get: async (path) => (await fetch(url + path)).json(),
    post: async (path, body) => {
      const res = await fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}` }, body: JSON.stringify(body) });
      return { status: res.status, text: await res.text() };
    },
  };
}

const UNREAD = /Couldn’t read docs\/map\.md on GitHub: gh: Forbidden \(HTTP 403\)/;

test('`start reviewer` says the map cannot be read, asks to run it again and does not say there is none', async (t) => {
  const { start, run } = await board(t, 403);
  const started = await start();
  assert.notEqual(started.code, 0);
  assert.match(started.err, UNREAD);
  assert.match(started.err, /Run the command again/);
  assert.doesNotMatch(started.out + started.err, /There is no map|Returns/);
  const map = await run('map', 'p');
  assert.match(map.err, UNREAD);
  assert.doesNotMatch(map.err, /has no map/);
});

test('`check-report` says it could not check "part", and does the other checks', async (t) => {
  const { check } = await board(t, 403);
  const made = await check({ part: 'Made up' });
  assert.equal(made.code, 0, made.err);
  assert.match(made.out, /"part" could not be checked\. Couldn’t read docs\/map\.md/);
  const wrong = await check({ part: 'Made up', verdictLine: '' });
  assert.notEqual(wrong.code, 0);
  assert.match(wrong.err, /"verdictLine" is missing/);
  assert.match(wrong.err, /"part" could not be checked/);
  assert.doesNotMatch(wrong.err, /"part" is "Made up"/);
});

test('Overview and `status` give the reason and do not say that nothing waits; other clicks go on', async (t) => {
  const made = await board(t, 403);
  const status = await made.run('status', 'p');
  assert.equal(status.code, 0, status.err);
  assert.match(status.out, /Problem: Couldn’t read docs\/map\.md on GitHub/);
  const server = await serve(t, made);
  const overview = await server.get('/overview');
  assert.match(overview.projects[0].problem, UNREAD);
  const html = overviewHtml({ projects: [overview.projects[0]] });
  assert.match(html, /Can’t tell if anything is waiting/);
  assert.match(html, UNREAD);
  assert.doesNotMatch(html, /Nothing is waiting/);
  const page = await server.get('/projects/p');
  assert.ok(page.notices.some((p) => UNREAD.test(p)));
  assert.deepEqual(page.problems, [], 'no line that stops a click');
  const home = homeHtml(page, { project: 'p', view: 'home' });
  assert.match(home, /<h2>Can’t tell if anything is waiting for you<\/h2>/);
  assert.doesNotMatch(home, /Nothing is waiting|tone you goal/);
  // The rest of the page is there, and the Specs tab does not claim there is no map.
  assert.equal(page.cards.length, 1);
  const specs = specsHtml(page, { project: 'p' }, null, { say: () => '', href: () => '#' });
  assert.match(specs, /Can’t show the map/);
  assert.doesNotMatch(specs, /No map yet/);
  const click = await server.post('/projects/p/prs/5/withdraw', {});
  assert.equal(click.status, 200, click.text);
  const answer = await server.post('/projects/p/requests', { kind: 'answer', tab: 'specs', question: 'Shop: Which colour is the button?', choice: 'Blue.' });
  assert.notEqual(answer.status, 200);
  assert.match(answer.text, UNREAD);
  assert.doesNotMatch(answer.text, /has no docs\/map\.md/);
});

test('a 404 is "no map": the epic names the part, and there is no problem', async (t) => {
  const made = await board(t, 404);
  const started = await made.start();
  assert.equal(started.code, 0, started.err);
  assert.match(JSON.parse(started.out).prompt, /is one of: "Returns"\./);
  const wrong = await made.check({ part: 'Warehouse' });
  assert.match(wrong.err, /"part" is "Warehouse"; use one of "Returns"/);
  const right = await made.check({ part: 'Returns' });
  assert.equal(right.code, 0, right.err);
  assert.equal(right.out.trim(), 'The report is complete and about the latest commit.');
  await rm(join(made.dir, 'data', 'p', 'reviews', '5.json'));
  assert.doesNotMatch((await made.run('status', 'p')).out, /Problem:/);
  const server = await serve(t, made);
  const page = await server.get('/projects/p');
  assert.deepEqual(page.problems, []);
  assert.equal(page.map, null);
  assert.match(homeHtml(page, { project: 'p', view: 'home' }), /tone you goal.*Nothing is waiting for you/s);
  const html = overviewHtml({ projects: [(await server.get('/overview')).projects[0]] });
  assert.match(html, /Nothing is waiting for you/);
  assert.doesNotMatch(html, /Can’t tell/);
});

test('with a map where every part is outside, the epic names the part', async (t) => {
  const { start, check } = await board(t, OUTSIDE);
  const started = await start();
  assert.match(JSON.parse(started.out).prompt, /is one of: "Returns"\./);
  assert.match((await check({ part: 'Warehouse' })).err, /use one of "Returns"/);
});
