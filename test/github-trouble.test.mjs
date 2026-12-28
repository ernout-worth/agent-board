// When GitHub hangs, the rest goes on: `watch`, a rejection that stopped halfway, and a new idea. Every `gh` here is a stand-in with invented answers.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { chmod, cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { answerRequest } from '../src/actions.mjs';
import { writeAnswer } from '../src/answers.mjs';
import { parseBrief } from '../src/board.mjs';
import { feedbackHtml } from '../public/feedback.js';
import { feedbackBlocks } from '../src/feedback.mjs';
import { decideFeedback } from '../src/github.mjs';
import { isGitHubTrouble } from '../src/team.mjs';
import { writeIdeaRequest } from '../src/idea-requests.mjs';

const run = promisify(execFile);
const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const BRIEF = '# Returns\nStatus: draft\n\n## Open questions\n- How long?\n  - Advies: 30 days.\n  - 14 days.\n';

/**
 * A `gh` with a memory: one issue (labels, comments, state) in `state.json`, every call in `calls.log`.
 * `fail` is the first words of a call that fails once (e.g. "issue comment"); `failAlways` makes every call fail.
 * A call to the API (the board's own reading) is logged with whether the file `watchFor` exists at that moment.
 */
async function statefulGh({ fail = null, failAlways = false, watchFor = null, isPrivate = true, issues = [], prs = [], start = {} } = {}) {
  const bin = await mkdtemp(join(tmpdir(), 'trouble-gh-'));
  const state = join(bin, 'state.json');
  const log = join(bin, 'calls.log');
  await writeFile(state, JSON.stringify({ labels: start.labels ?? [], comments: [], state: 'OPEN', fail }));
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
  const api = JSON.stringify({ data: { repository: { isPrivate, issues: page(issues), pullRequests: page(prs) } } });
  const script = `#!${process.execPath}
const fs = require('node:fs');
const a = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, 'utf8'));
const save = () => fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(s));
const seen = ${JSON.stringify(watchFor)} && fs.existsSync(${JSON.stringify(watchFor)});
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ a, seen }) + '\\n');
if (${JSON.stringify(failAlways)}) { console.error('HTTP 502: bad gateway'); process.exit(1); }
if (s.fail && a.join(' ').startsWith(s.fail)) { s.fail = null; save(); console.error('HTTP 502: bad gateway'); process.exit(1); }
if (a[0] === 'label') console.log('ok');
else if (a[0] === 'api') console.log(${JSON.stringify(api)});
else if (a[0] === 'issue' && a[1] === 'create') console.log('https://example.test/o/r/issues/7');
else if (a[0] === 'issue' && a[1] === 'view') console.log(JSON.stringify({ labels: s.labels.map((name) => ({ name })), comments: s.comments.map((body) => ({ body })), state: s.state }));
else if (a[0] === 'issue' && a[1] === 'edit') { s.labels.push(a[a.indexOf('--add-label') + 1]); save(); }
else if (a[0] === 'issue' && a[1] === 'comment') { s.comments.push(a[a.indexOf('--body') + 1]); save(); }
else if (a[0] === 'issue' && a[1] === 'close') { s.state = 'CLOSED'; save(); }
else process.exit(1);
`;
  await writeFile(join(bin, 'gh'), script);
  await chmod(join(bin, 'gh'), 0o755);
  return {
    bin,
    path: `${bin}:${process.env.PATH}`,
    calls: async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    issue: async () => JSON.parse(await readFile(state, 'utf8')),
  };
}

const withPath = async (fake, body) => {
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  try {
    return await body();
  } finally {
    process.env.PATH = was;
  }
};
const count = async (fake, words) => (await fake.calls()).filter((c) => c.a.join(' ').startsWith(words)).length;
const reject = () => decideFeedback({ repo: 'o/r' }, { isPrivate: true, number: 5, action: 'reject', reason: 'Not now', title: 'FB-5 · Sample', labels: [] });

test('a rejection that stops at the comment says what worked, and the second try finishes it without a second label', async () => {
  const fake = await statefulGh({ fail: 'issue comment' });
  try {
    await withPath(fake, async () => {
      await assert.rejects(reject(), /GitHub did not take it: HTTP 502: bad gateway\. Already done: the label status:rejected\. Reject it again to finish\./);
      assert.deepEqual((await fake.issue()).labels, ['status:rejected']);
      await reject();
    });
    const issue = await fake.issue();
    assert.deepEqual([issue.labels, issue.comments, issue.state], [['status:rejected'], ['Afgewezen: Not now'], 'CLOSED']);
    assert.equal(await count(fake, 'issue edit'), 1);
    assert.equal(await count(fake, 'issue comment'), 2); // the first one failed
    assert.equal(await count(fake, 'issue close'), 1);
  } finally {
    await rm(fake.bin, { recursive: true, force: true });
  }
});

test('a rejection that stops at the close: the second try only closes, with no second comment', async () => {
  const fake = await statefulGh({ fail: 'issue close' });
  try {
    await withPath(fake, async () => {
      await assert.rejects(reject(), /Already done: the label status:rejected, the reason as a comment\. Reject it again/);
      await reject();
    });
    const issue = await fake.issue();
    assert.deepEqual([issue.labels, issue.comments, issue.state], [['status:rejected'], ['Afgewezen: Not now'], 'CLOSED']);
    assert.equal(await count(fake, 'issue edit'), 1);
    assert.equal(await count(fake, 'issue comment'), 1);
  } finally {
    await rm(fake.bin, { recursive: true, force: true });
  }
});

test('a rejection that fails at the first step says nothing worked, and still refuses a repository that is not private', async () => {
  const fake = await statefulGh({ fail: 'issue edit' });
  try {
    await withPath(fake, async () => {
      await assert.rejects(reject(), (e) => /GitHub did not take it: HTTP 502/.test(e.message) && !/Already done/.test(e.message));
      await assert.rejects(decideFeedback({ repo: 'o/r' }, { isPrivate: undefined, number: 5, action: 'reject', reason: 'x', title: 't', labels: [] }), /not private/);
    });
    assert.equal(await count(fake, 'issue comment'), 0);
  } finally {
    await rm(fake.bin, { recursive: true, force: true });
  }
});

test('the board lets a half-done rejection be rejected again, and nothing that is finished', () => {
  const half = { number: 5, title: 'FB-5 · Sample', labels: ['feedback', 'status:rejected'], state: 'OPEN' };
  assert.equal(feedbackBlocks('reject', half, true), null);
  assert.match(feedbackBlocks('accept', half, true), /Rejected now/);
  assert.match(feedbackBlocks('reject', { ...half, state: 'CLOSED', stateReason: 'NOT_PLANNED' }, true), /Rejected now/);
  assert.match(feedbackBlocks('reject', half, false), /not private/);
});

/** A copy of the board's code with its own data, so nothing of the real board is touched. */
async function sandbox(project) {
  const dir = await mkdtemp(join(tmpdir(), 'board-trouble-'));
  for (const n of ['team.mjs', 'server.mjs', 'src', 'public', 'team']) await cp(join(root, n), join(dir, n), { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', ...project }] }));
  await mkdir(join(dir, 'data', 'demo', 'briefs'), { recursive: true });
  await writeFile(join(dir, 'data', 'demo', 'briefs', 'returns.md'), BRIEF);
  return dir;
}

test('watch goes on when GitHub cannot be read: it says so once, and still passes on an answer', async () => {
  const dir = await sandbox({ repo: 'o/r' });
  const fake = await statefulGh({ failAlways: true });
  let watch;
  try {
    // An idea waits for the lead: reading it needs GitHub, and GitHub fails.
    await writeIdeaRequest(dir, 'demo', { number: 7, title: 'Gift wrapping', url: 'https://example.test/o/r/issues/7' });
    let out = '';
    let err = '';
    watch = spawn('node', ['team.mjs', 'watch', 'demo'], { cwd: dir, env: { ...process.env, PATH: fake.path, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions') } });
    watch.stdout.on('data', (c) => (out += c));
    watch.stderr.on('data', (c) => (err += c));
    await new Promise((r) => setTimeout(r, 4500)); // two or three rounds
    assert.equal(out, '');
    assert.equal(err.match(/GitHub can't be read for Demo/g)?.length, 1, err);
    assert.match(err, /HTTP 502: bad gateway/);
    assert.ok((await count(fake, 'api')) >= 2, 'it asked again');
    // An answer comes in on this computer: it is passed on while GitHub is still down.
    const parsed = parseBrief(BRIEF, 'returns');
    await writeAnswer(dir, 'demo', 'returns', answerRequest({ brief: { slug: 'returns', path: 'data/demo/briefs/returns.md', ...parsed }, question: 'How long?', choice: '14 days.' }));
    await new Promise((resolve, reject) => {
      watch.on('close', resolve);
      setTimeout(() => reject(new Error('watch did not pass on the answer')), 8000);
    });
    const [one, ...more] = JSON.parse(out);
    assert.equal(more.length, 0);
    assert.match(one.message, /How long\?/);
    assert.equal(err.match(/GitHub can't be read/g).length, 1);
  } finally {
    watch?.kill();
    await rm(dir, { recursive: true, force: true });
    await rm(fake.bin, { recursive: true, force: true });
  }
});

test('a new idea: the note for the lead is there before the board reads GitHub again, and "Added" does not wait for that read', async () => {
  const dir = await sandbox({ repo: 'o/r' });
  const note = join(dir, 'data', 'demo', 'ideas', '7.json');
  const fake = await statefulGh({ watchFor: note });
  const port = 4900 + Math.floor(Math.random() * 90);
  const server = spawn('node', ['server.mjs'], { cwd: dir, env: { ...process.env, PATH: fake.path, PORT: String(port), AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions') } });
  try {
    let stderr = '';
    server.stderr.on('data', (c) => (stderr += c));
    await new Promise((resolve, reject) => {
      server.stdout.on('data', (c) => /Agent board:/.test(c) && resolve());
      server.on('close', () => reject(new Error(`the server stopped: ${stderr.trim() || '(nothing on stderr)'}`)));
    });
    const res = await fetch(`http://localhost:${port}/api/projects/demo/ideas`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${port}` }, body: JSON.stringify({ text: 'Offer gift wrapping' }) });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { message: 'Added. The lead sorts it under an epic.' });
    await new Promise((r) => setTimeout(r, 500)); // the read after it starts without being waited for
    const calls = await fake.calls();
    const create = calls.findIndex((c) => c.a[0] === 'issue' && c.a[1] === 'create');
    assert.ok(create > 0);
    assert.equal(calls[create].seen, false);
    // Reads before the idea was made see no note; every read after it sees the note.
    const after = calls.slice(create + 1).filter((c) => c.a[0] === 'api');
    assert.ok(after.length >= 1, 'the board read GitHub again');
    assert.ok(after.every((c) => c.seen), 'the note was there before that read');
    assert.equal(JSON.parse(await readFile(note, 'utf8')).number, 7);
  } finally {
    server.kill();
    await rm(dir, { recursive: true, force: true });
    await rm(fake.bin, { recursive: true, force: true });
  }
});

test('only an answer of GitHub counts as "GitHub can\'t be read": a bug in the board\'s own code does not', () => {
  const cli = Object.assign(new Error('Command failed: gh api'), { stderr: 'HTTP 502: bad gateway' });
  assert.equal(isGitHubTrouble(cli), true);
  assert.equal(isGitHubTrouble(new Error('GitHub could not be read: HTTP 502')), true);
  assert.equal(isGitHubTrouble(new Error('The GitHub CLI is not signed in as me. Run: gh auth login')), true);
  assert.equal(isGitHubTrouble(new TypeError("Cannot read properties of undefined (reading 'x')")), false);
  assert.equal(isGitHubTrouble(new Error('Unexpected end of JSON input')), false);
  assert.equal(isGitHubTrouble(undefined), false);
});

test('watch stops and shows the error when its own code breaks while GitHub answers', async () => {
  const dir = await sandbox({ repo: 'o/r' });
  // GitHub answers, but with a pull request the board cannot read: a TypeError of the board, not a failing gh.
  const fake = await statefulGh({ prs: [null] });
  try {
    await writeIdeaRequest(dir, 'demo', { number: 7, title: 'Gift wrapping', url: 'https://example.test/o/r/issues/7' });
    const env = { ...process.env, PATH: fake.path, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions') };
    await assert.rejects(run('node', ['team.mjs', 'watch', 'demo'], { cwd: dir, env, timeout: 15_000 }), (e) => /Cannot destructure property 'headRefName'/.test(e.stderr) && !/can't be read/.test(e.stderr));
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(fake.bin, { recursive: true, force: true });
  }
});

const ui = { href: () => '#', ic: () => '', fb: {} };
const report = (over) => ({ number: 5, name: 'Sample', column: 'new', kind: null, level: null, env: null, closedAt: null, ticket: null, ...over });
const columns = [{ id: 'new', title: 'New', hint: '' }, { id: 'accepted', title: 'Accepted', hint: '' }];
const rejected = { id: 'rejected', title: 'Rejected', hint: 'Closed as not planned' };
const page = (items) => feedbackHtml({ repo: 'o/r' }, { project: 'demo', view: 'feedback' }, { columns, rejected, items, ideas: [] }, null, {}, ui);

test('on the page a half-done rejection has a Reject button outside the fold, and a finished one has none', () => {
  const html = page([report({ number: 5, column: 'rejected' }), report({ number: 6, column: 'rejected', closedAt: '2026-12-20T10:00:00Z' })]);
  const [before, fold] = html.split('<details class="fb-rejected">');
  assert.match(before, /Rejection not finished <span class="count">1<\/span>/);
  assert.match(before, /data-fb="reject" data-n="5"[^>]*>Reject it again</);
  assert.doesNotMatch(before, /data-n="6"/);
  assert.match(fold, /data-n="6"/);
  assert.doesNotMatch(fold, /data-n="5"|data-fb=/);
  assert.match(fold, /<span class="count">1<\/span>/);
  assert.doesNotMatch(page([report({ number: 6, column: 'rejected', closedAt: '2026-12-20T10:00:00Z' })]), /Rejection not finished|data-fb="reject"/);
});

test('the route: a half-done rejection is finished from the board, with no second label', async () => {
  const issue = { number: 5, title: 'FB-5 · Sample', url: 'https://example.test/o/r/issues/5', state: 'OPEN', stateReason: null, body: '', createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', closedAt: null, labels: { nodes: [{ name: 'feedback' }, { name: 'status:rejected' }] }, subIssues: { nodes: [] } };
  const dir = await sandbox({ repo: 'o/r' });
  const fake = await statefulGh({ issues: [issue], start: { labels: ['feedback', 'status:rejected'] } });
  const port = 4900 + Math.floor(Math.random() * 90);
  const server = spawn('node', ['server.mjs'], { cwd: dir, env: { ...process.env, PATH: fake.path, PORT: String(port), AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions') } });
  try {
    let stderr = '';
    server.stderr.on('data', (c) => (stderr += c));
    await new Promise((resolve, reject) => {
      server.stdout.on('data', (c) => /Agent board:/.test(c) && resolve());
      server.on('close', () => reject(new Error(`the server stopped: ${stderr.trim() || '(nothing on stderr)'}`)));
    });
    const shown = (await (await fetch(`http://localhost:${port}/api/projects/demo`)).json()).feedback.items.find((x) => x.number === 5);
    assert.deepEqual([shown.column, shown.closedAt], ['rejected', null]); // what the page draws the button from
    const res = await fetch(`http://localhost:${port}/api/projects/demo/feedback/5/reject`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${port}` }, body: JSON.stringify({ reason: 'Not now' }) });
    assert.equal(res.status, 200, await res.text());
    const now = await fake.issue();
    assert.deepEqual([now.labels, now.comments, now.state], [['feedback', 'status:rejected'], ['Afgewezen: Not now'], 'CLOSED']);
    assert.equal(await count(fake, 'issue edit'), 0);
  } finally {
    server.kill();
    await rm(dir, { recursive: true, force: true });
    await rm(fake.bin, { recursive: true, force: true });
  }
});
