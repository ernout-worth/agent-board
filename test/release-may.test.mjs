// `may-release` (AB-315): yes only when everything it can see says so. The board and GitHub are invented.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { askBoard, mayReleaseNow } from '../src/release-may.mjs';

const now = Date.parse('2026-05-03T07:10:00Z');
const iso = (minutes) => new Date(now + minutes * 60_000).toISOString();
const text = '# Releases\n\n## Environments\n- `sandbox`: x\n  - path: `env/sandbox/`\n  - kind: sandbox\n  - reports: deployments\n';
const doc = { path: 'docs/releases.md', url: 'https://example.test/r', title: 'Releases', text };
const history = { name: 'main', target: { oid: 'a'.repeat(40), e0: { pageInfo: { hasNextPage: false }, nodes: [] } } };
const deployment = (databaseId, state) => {
  const word = { state, createdAt: iso(-1), description: null, logUrl: null };
  return { databaseId, createdAt: iso(-1), commitOid: 'b'.repeat(40), description: null, environment: 'sandbox', statuses: { nodes: [word] }, latestStatus: word };
};
const pull = { state: 'OPEN', intoMain: true, isDraft: false, mergeable: 'MERGEABLE', fromFork: false, body: 'Built from: bbbbbbb', mergeQueue: false, restComplete: true, checks: [], files: ['env/sandbox/app'], filesComplete: true, filesMoved: false, headSha: 'c'.repeat(40) };
const ask = { n: 3, by: 'you', at: iso(-5), after: 1, commit: 'b'.repeat(40), top: null };
const said = { environment: 'sandbox', on: true, since: iso(-60), ask };

const green = { name: 'main', at: iso(-1), checks: [], came: false, last: null, usual: [], complete: true, mergedAt: null };

function may({ board = said, after = board, read = {}, got = {}, pr = null, prs = {}, fails, n = 3, project = { repo: 'o/r' }, compare = () => 'ahead' } = {}) {
  const releases = { doc, environments: [], ...read };
  const github = {
    readReleases: async () => releases,
    readBeforeAsk: async () => ({ doc, history, deployments: { sandbox: [deployment(1, 'SUCCESS')] }, main: green, prs: [], ...got }),
    readPull: async () => ({ pr: { ...pull, ...prs } }),
    readCompare: async (repo, from, to) => ({ status: compare(from, to) }),
  };
  if (fails) github[fails] = async () => { throw new Error('invented\nsecond line'); };
  let asked = 0;
  return mayReleaseNow({ project, environment: 'sandbox', n, pr, board: async () => (asked++ ? after : board), github, now });
}

test('yes for the ask the board made and that has not begun, and with --pr at the commit it looked at', async () => {
  assert.deepEqual(await may(), { yes: true });
  assert.deepEqual(await may({ pr: 7 }), { yes: true, commit: 'c'.repeat(40), checks: false });
});

test('every doubt is a no', async () => {
  const no = [
    [{ project: {} }, /no repository/],
    [{ board: null }, /board does not answer/],
    [{ board: { ...said, on: false } }, /off, or the project is on pause/],
    [{ board: { ...said, ask: null } }, /nothing is asked/],
    [{ board: { ...said, ask: { ...ask, unproven: true } } }, /asked this one itself/],
    [{ board: { ...said, ask: { ...ask, withdrawn: iso(-1) } } }, /withdrawn/],
    [{ n: 2 }, /not the last one/],
    [{ got: { deployments: { sandbox: [deployment(2, 'SUCCESS'), deployment(1, 'SUCCESS')] } } }, /begun or ended/],
    [{ got: { deployments: {} } }, /how far it is|begun/],
    [{ read: { error: 'invented' } }, /could not be read/],
    [{ read: { doc: null } }, /could not be read/],
    [{ got: { doc: { ...doc, text: `${text}\nchanged` } } }, /changed while it was read/],
    [{ read: { doc: { ...doc, text: text.replace('kind: sandbox', 'kind: production') } }, got: { doc: { ...doc, text: text.replace('kind: sandbox', 'kind: production') } } }, /can’t release by itself/],
    [{ fails: 'readReleases' }, /GitHub could not be read \(invented\)$/],
    [{ fails: 'readBeforeAsk' }, /GitHub could not be read/],
    [{ fails: 'readPull', pr: 7 }, /GitHub could not be read/],
    [{ pr: 7, prs: { files: ['env/sandbox/app', 'README.md'] } }, /README\.md/],
  ];
  for (const after of [null, { ...said, on: false }, { ...said, ask: { ...ask, n: 4 } }, { ...said, ask: { ...ask, withdrawn: iso(0) } }, { ...said, ask: { ...ask, unproven: true } }, { ...said, since: iso(-1) }]) no.push([{ after }, /something else after GitHub/]);
  // The document no longer says `reports`: an ask that was followed by deployments can’t be followed any more.
  const unreported = { ...doc, text: text.replace('  - reports: deployments\n', '') };
  no.push([{ read: { doc: unreported }, got: { doc: unreported } }, /can’t say how far/]);
  // One ask, one merge: a build merged since it was asked, also while the project has said nothing of a deployment yet.
  const built = { oid: 'd'.repeat(40), committedDate: iso(-2), messageHeadline: 'Build', associatedPullRequests: { nodes: [{ number: 6, title: 'Build', url: 'https://example.test/6', body: 'Built from: bbbbbbb', state: 'MERGED', mergedAt: iso(-2), mergeCommit: { oid: 'd'.repeat(40) } }] } };
  const since = { ...history, target: { ...history.target, e0: { pageInfo: { hasNextPage: false }, nodes: [built] } } };
  no.push([{ pr: 7, read: { history: since }, got: { history: since } }, /merged under this folder since/]);
  no.push([{ pr: 7, board: { ...said, ask: { ...ask, top: undefined } } }, /merged under this folder since/]);
  // A commit with no pull request, so no build: it counts all the same.
  const loose = { oid: 'e'.repeat(40), committedDate: iso(-90), messageHeadline: 'By hand', associatedPullRequests: { nodes: [] } };
  const pushed = { ...history, target: { ...history.target, e0: { pageInfo: { hasNextPage: false }, nodes: [loose] } } };
  no.push([{ pr: 7, read: { history: pushed }, got: { history: pushed } }, /merged under this folder since/]);
  // The commit the pull request was built from: the one asked or a newer one, and on the default branch.
  const other = { pr: 7, prs: { body: 'Built from: fffffff' } };
  no.push([{ ...other, compare: (from) => (from === ask.commit ? 'behind' : 'ahead') }, /older commit/]);
  no.push([{ ...other, compare: (from) => (from === ask.commit ? 'ahead' : 'diverged') }, /not on the default branch/]);
  no.push([{ ...other, compare: () => { throw new Error('invented'); } }, /could not be read/]);
  no.push([{ pr: 7, board: { ...said, ask: { ...ask, commit: null } } }, /which commit/]);
  // The main branch after the ask: red, running or unknown.
  for (const [main, why] of [[{ ...green, checks: [{ name: 'test', result: 'FAILURE' }] }, /main branch/], [null, /did not say how the tests/]]) no.push([{ got: { main } }, why]);
  for (const prs of [{ mergeQueue: true }, { mergeQueue: undefined }]) no.push([{ pr: 7, prs }, /queue/]);
  for (const prs of [{ intoMain: undefined }, { isDraft: undefined }]) no.push([{ pr: 7, prs }, /default branch|draft/]);
  for (const [more, why] of no) assert.match((await may(more)).no ?? 'yes', why, String(why));
});

test('a newer commit of the default branch than the one asked may go along', async () => {
  assert.equal((await may({ pr: 7, prs: { body: 'Built from: fffffff' } })).commit, 'c'.repeat(40));
});

test('a board that does not run, answers about something else or too late counts as no answer', async (t) => {
  let reply = (res) => res.end(JSON.stringify(said));
  const asked = [];
  const server = createServer((req, res) => { asked.push([req.method, req.url]); reply(res, req.url); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  t.after(() => (server.closeAllConnections(), server.close()));
  assert.equal((await askBoard(port, 'p', 'sandbox')).ask.n, 3);
  assert.deepEqual(asked, [['GET', '/api/projects/p/release?environment=sandbox']]);
  assert.equal(await askBoard(port, 'p', 'other'), null, 'about another environment');
  // Sent elsewhere: not followed.
  reply = (res, url) => (url.endsWith('again') ? res.end(JSON.stringify(said)) : res.writeHead(302, { location: `${url}&again` }).end());
  assert.equal(await askBoard(port, 'p', 'sandbox'), null);
  for (const wrong of [(res) => res.writeHead(500).end('{}'), (res) => res.end('<html>'), (res) => res.end('{"environment":"sandbox"}'), () => {}]) {
    reply = wrong;
    assert.equal(await askBoard(port, 'p', 'sandbox', { timeout: 300 }), null);
  }
});

test('only the address the board listens on is asked: another program can have the same port elsewhere', async (t) => {
  const other = createServer((req, res) => res.end(JSON.stringify(said)));
  const listens = await new Promise((resolve) => other.once('error', () => resolve(false)).listen(0, '::1', () => resolve(true)));
  if (!listens) return t.skip('this computer has no ::1');
  t.after(() => (other.closeAllConnections(), other.close()));
  assert.equal(await askBoard(other.address().port, 'p', 'sandbox', { timeout: 300 }), null, 'another program answers on ::1');
});
