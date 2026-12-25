import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { approveInstructions, approveRequest } from '../src/actions.mjs';
import { readAnswers, readApprovals, writeAnswer, writeApproval } from '../src/answers.mjs';
import { parseBrief } from '../src/board.mjs';
import { readBriefs } from '../src/local.mjs';
import { waitingAnswers } from '../src/team.mjs';
import { approveHtml, ASK } from '../public/approve.js';
import { approveBlocks } from '../public/brief.js';
import { briefWaitsFor, waitingBriefHtml } from '../public/decision.js';

const head = '# Returns\nStatus: draft\n\n';
const OPEN = `${head}## What it is\n- Returns.\n\n## Open questions\n- How long?\n  - Advies: 30 days.\n  - 14 days.\n- Who pays? Advies: the customer.\n`;
const CLEAR = `${head}## What it is\n- Returns.\n\n## Open questions\n\n## For the architect\n- Can the warehouse report a return first?\n`;
const brief = (text, slug = 'returns') => ({ slug, path: `data/demo/briefs/${slug}.md`, ...parseBrief(text, slug) });
const blocks = (text, over = {}) => approveBlocks({ ...brief(text), ...over });

test('a brief can be approved when nothing is open and nothing waits', () => {
  assert.deepEqual(blocks(CLEAR), []);
  // Only a question under "For the architect" is no reason.
  assert.deepEqual(blocks(`${head}## For the architect\n- Which database?\n`), []);
  // A brief without any question is fine too.
  assert.deepEqual(blocks(`${head}## What it is\n- Returns.\n`), []);
});

test('every reason that a brief cannot be approved yet is said in plain words', () => {
  assert.deepEqual(blocks(CLEAR.replace('draft', 'approved')), ['The brief is already approved.']);
  assert.deepEqual(blocks(OPEN), ['Answer the 2 open questions first.']);
  assert.deepEqual(blocks(OPEN.replace('- Who pays? Advies: the customer.\n', '')), ['Answer the open question first.']);
  assert.deepEqual(blocks(CLEAR, { answers: [{ n: 1, status: 'new' }] }), ['The lead is still working your answers into the brief.']);
  // An answer the lead has handled doesn't hold anything up.
  assert.deepEqual(blocks(CLEAR, { answers: [{ n: 1, status: 'done' }] }), []);
  assert.deepEqual(blocks(CLEAR, { approval: { at: 'x', status: 'new' } }), ['Your approval is already waiting for the lead.']);
  assert.deepEqual(blocks(CLEAR, { approval: { at: 'x', status: 'done' } }), []);
  // Open text that is not a list still counts as one open thing.
  assert.deepEqual(blocks(`${head}## Open questions\nSomething to decide, written as a sentence.\n`), ['Answer the open question first.']);
  // A question that has an answer waiting is not counted as open: the lead is working on it.
  assert.deepEqual(blocks(OPEN, { answers: [{ n: 1, status: 'new', question: 'How long?' }] }), ['Answer the open question first.', 'The lead is still working your answers into the brief.']);
  assert.deepEqual(blocks(OPEN, { answers: [{ n: 1, status: 'new', question: 'How long?' }, { n: 2, status: 'new', question: 'Who pays? Advies: the customer.' }] }), ['The lead is still working your answers into the brief.']);
});

test('the server refuses on a fresh reading, with the same reasons', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  assert.deepEqual(approveRequest({ brief: brief(CLEAR), now }), { at: now.toISOString(), status: 'new' });
  assert.throws(() => approveRequest({ brief: brief(OPEN) }), /Answer the 2 open questions first\./);
  assert.throws(() => approveRequest({ brief: brief(CLEAR), answers: [{ n: 1, status: 'new' }] }), /still working your answers/);
  assert.throws(() => approveRequest({ brief: brief(CLEAR), approval: { at: 'x', status: 'new' } }), /already waiting/);
  assert.throws(() => approveRequest({ brief: brief(CLEAR.replace('draft', 'approved')) }), /already approved/);
  assert.throws(() => approveRequest({ brief: undefined }), /not there any more/);
});

test('an approval is its own file, and the brief stays as it was', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-approve-'));
  try {
    const dir = join(root, 'data', 'demo', 'briefs');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'returns.md'), CLEAR);
    const [read] = await readBriefs(dir);
    await writeApproval(root, 'demo', 'returns', approveRequest({ brief: read, now: new Date('2026-12-25T10:00:00Z') }));
    assert.equal(await readFile(join(dir, 'returns.md'), 'utf8'), CLEAR);
    assert.deepEqual(await readdir(join(root, 'data', 'demo', 'answers', 'returns')), ['approve.json']);
    assert.deepEqual(await readApprovals(root, 'demo'), { returns: { at: '2026-12-25T10:00:00.000Z', status: 'new' } });
    // It is not an answer.
    assert.deepEqual(await readAnswers(root, 'demo'), {});
    await writeAnswer(root, 'demo', 'returns', { n: 1, question: 'q', status: 'new' });
    assert.deepEqual((await readAnswers(root, 'demo')).returns.map((a) => a.n), [1]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const ago = () => 'just now';
const view = (text, over = {}, opts = {}) => approveHtml({ ...brief(text), answers: [], approval: null, ...over }, { to: 'demo/briefs/returns', ago, ...opts });

test('the button is off with the reason in text, on when nothing is open, and asks first', () => {
  const off = view(OPEN);
  assert.match(off, /<button type="button" id="approve-returns" data-approve-ask disabled aria-describedby="approve-returns-why">Approve the brief<\/button>/);
  assert.match(off, /id="approve-returns-why">Answer the 2 open questions first\.<\/p>/);
  const on = view(CLEAR);
  assert.doesNotMatch(on, /disabled|-why/);
  assert.match(on, /data-approve-ask>Approve the brief/);
  const ask = view(CLEAR, {}, { asking: true, scope: 'panel-' });
  assert.ok(ask.includes(ASK));
  assert.match(ask, /id="panel-approve-returns-yes" data-approve-yes>Yes, approve it/);
  assert.match(ask, /data-approve-no>Not yet/);
  // The question is not asked when the brief cannot be approved.
  assert.doesNotMatch(view(OPEN, {}, { asking: true }), /data-approve-yes/);
  assert.match(view(CLEAR, {}, { error: '<i>No</i>' }), /role="alert">&lt;i&gt;No/);
});

test('a waiting approval says so and has no button, an approved brief has nothing', () => {
  const waiting = view(CLEAR, { approval: { at: 'x', status: 'new' } });
  assert.match(waiting, /You approved it, just now\. The lead sets it to approved and starts the architect\./);
  assert.doesNotMatch(waiting, /<button/);
  assert.equal(view(CLEAR.replace('draft', 'approved')), '');
});

test('Home says what each brief waits for, and the button goes to "Still open"', () => {
  const b = (text, over = {}) => ({ ...brief(text), answers: [], approval: null, ...over });
  assert.equal(briefWaitsFor(b(OPEN)), '2 open questions');
  assert.equal(briefWaitsFor(b(OPEN.replace('- Who pays? Advies: the customer.\n', ''))), '1 open question');
  // One question answered, one still for the user.
  assert.equal(briefWaitsFor(b(OPEN, { answers: [{ question: 'How long?', status: 'new' }] })), '1 open question');
  assert.equal(briefWaitsFor(b(OPEN, { answers: [{ question: 'How long?', status: 'new' }, { question: 'Who pays? Advies: the customer.', status: 'new' }] })), 'the lead is working in your answers');
  assert.equal(briefWaitsFor(b(CLEAR)), 'ready for your approval');
  assert.equal(briefWaitsFor(b(CLEAR, { approval: { at: 'x' } })), 'approved, the lead takes it from here');
  assert.equal(briefWaitsFor(b(CLEAR.replace('draft', 'approved'))), 'approved, the lead takes it from here');
  const card = { id: 'brief-returns', key: null, name: '<b>Returns</b>' };
  const html = waitingBriefHtml(card, b(CLEAR), '#/p/board/brief-returns');
  assert.match(html, /^<li class="verdict"><a href="#\/p\/board\/brief-returns">&lt;b&gt;Returns/);
  assert.match(html, /Brief, ready for your approval/);
  assert.match(html, /<a class="button quiet" href="#\/p\/board\/brief-returns" data-want-brief data-item="brief-returns">Go to “Still open”<\/a>/);
  assert.doesNotMatch(waitingBriefHtml(card, b(CLEAR, { approval: { at: 'x' } }), '#x'), /button/);
});

test('what the lead is told, and what open and status say', () => {
  const out = approveInstructions({ project: { id: 'demo' }, brief: brief(CLEAR), approval: { at: '2026-12-25T10:00:00.000Z' }, boardDir: 'C:/board' });
  assert.equal(out.after, 'node team.mjs brief-done demo returns approve');
  assert.match(out.message, /approved the brief `data\/demo\/briefs\/returns\.md`/);
  assert.match(out.message, /nothing is left under "Open questions"/);
  assert.match(out.message, /Status: approved/);
  assert.match(out.message, /ask in the chat/);
  const lines = waitingAnswers([brief(CLEAR)], {}, { returns: { status: 'new' } });
  assert.deepEqual(lines, ['Returns: the user approved the brief (approval)']);
  assert.deepEqual(waitingAnswers([brief(CLEAR.replace('draft', 'approved'))], {}, { returns: { status: 'new' } }), []);
  assert.deepEqual(waitingAnswers([brief(CLEAR)], {}, { returns: { status: 'done' } }), []);
});

const run = promisify(execFile);
const env = { ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions') };
async function sandbox() {
  const root = await mkdtemp(join(tmpdir(), 'board-approve-watch-'));
  const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  for (const n of ['team.mjs', 'src', 'public']) await cp(join(here, n), join(root, n), { recursive: true });
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0' }] }));
  await mkdir(join(root, 'data', 'demo', 'briefs'), { recursive: true });
  await writeFile(join(root, 'data', 'demo', 'briefs', 'returns.md'), CLEAR);
  return root;
}

test('watch prints a waiting approval, and brief-done approve ends it', async () => {
  const root = await sandbox();
  try {
    await writeApproval(root, 'demo', 'returns', { at: '2026-12-25T10:00:00.000Z', status: 'new' });
    const { stdout } = await run('node', ['team.mjs', 'watch', 'demo'], { cwd: root, env, timeout: 15_000 });
    const [one, ...more] = JSON.parse(stdout);
    assert.equal(more.length, 0);
    assert.deepEqual([one.kind, one.project, one.brief, one.after], ['approve', 'demo', 'returns', 'node team.mjs brief-done demo returns approve']);
    assert.match(one.message, /Status: approved/);
    for (const command of ['open', 'status']) assert.match((await run('node', ['team.mjs', command, 'demo'], { cwd: root, env })).stdout, /Returns: the user approved the brief/);

    assert.match((await run('node', ['team.mjs', 'brief-done', 'demo', 'returns', 'approve'], { cwd: root, env })).stdout, /Noted/);
    assert.equal((await readApprovals(root, 'demo')).returns.status, 'done');
    await assert.rejects(run('node', ['team.mjs', 'brief-done', 'demo', 'returns', 'approve'], { cwd: root, env }), /no approval waiting/);
    for (const command of ['open', 'status']) assert.doesNotMatch((await run('node', ['team.mjs', command, 'demo'], { cwd: root, env })).stdout, /approved the brief/);

    // An approval for a brief that says approved already is not printed again.
    await writeApproval(root, 'demo', 'returns', { at: 'x', status: 'new' });
    await writeFile(join(root, 'data', 'demo', 'briefs', 'returns.md'), CLEAR.replace('draft', 'approved'));
    const quiet = spawn('node', ['team.mjs', 'watch', 'demo'], { cwd: root, env });
    let out = '';
    quiet.stdout.on('data', (c) => (out += c));
    await new Promise((r) => setTimeout(r, 3000));
    quiet.kill();
    assert.equal(out, '');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the board approves only from its own page, and checks again on its own', async () => {
  const port = 4900 + Math.floor(Math.random() * 300);
  const server = spawn('node', ['server.mjs', '--demo'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT: String(port) } });
  try {
    let stderr = '';
    server.stderr.on('data', (c) => (stderr += c));
    await new Promise((resolve, reject) => {
      server.stdout.on('data', (c) => /Agent board:/.test(c) && resolve());
      server.on('close', () => reject(new Error(`the server stopped: ${stderr.trim() || '(nothing on stderr)'}`)));
    });
    const base = `http://localhost:${port}/api/projects/demo/briefs/returns`;
    const post = (to, body, headers = {}) => fetch(to, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${port}`, ...headers }, body: JSON.stringify(body) });
    const shown = async () => (await (await fetch(`http://localhost:${port}/api/projects/demo`)).json()).briefs[0];
    // The demo brief has two open questions: a stale page that shows the button is refused.
    assert.equal((await post(`${base}/approve`, {}, { origin: 'http://evil.example' })).status, 403);
    assert.equal((await post(`${base}/approve`, {}, { 'content-type': 'text/plain' })).status, 403);
    assert.equal((await post(`http://localhost:${port}/api/projects/other/briefs/returns/approve`, {})).status, 404);
    assert.equal((await post(`http://localhost:${port}/api/projects/demo/briefs/nothing/approve`, {})).status, 409);
    const refused = await post(`${base}/approve`, {});
    assert.equal(refused.status, 409);
    assert.match(await refused.text(), /Answer the 2 open questions first\./);
    assert.equal((await shown()).approval, null);
  } finally {
    server.kill();
  }
});
