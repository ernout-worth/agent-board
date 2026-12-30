// "Fix recommended": one click asks for what the writers of the reports advise to fix now, and an answer that was
// just given goes along (AB-208). Invented data; the only `gh` here is a stand-in, so nothing reaches GitHub.
import assert from 'node:assert/strict';
import { chmod, cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakeGh, issue as ghIssue, pull as ghPull } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

// ticket.js, brief-view.js and shared.js listen on the page when they load; only that much of a page is needed.
const element = () => ({ addEventListener() {}, click() {}, focus() {}, querySelectorAll: () => [], value: '', textContent: '' });
const elements = new Map();
globalThis.document = { getElementById: (id) => elements.get(id) ?? elements.set(id, { listeners: {}, ...element(), addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); } }).get(id), activeElement: null };
globalThis.location = { hash: '' };
// The page's clicks below get a stand-in; the server tests need the real one.
const realFetch = globalThis.fetch;
const { advisedPicks } = await import('../public/review.js');
const { answerClick } = await import('../public/brief-view.js');
const { hooks, state } = await import('../public/shared.js');
const { ticketClick, ticketHtml } = await import('../public/ticket.js');

const here = fileURLToPath(new URL('..', import.meta.url));
const sha = 'a'.repeat(40);
const at = '2026-01-01T00:00:00Z';
const QUESTION = 'How long is a receipt kept?';
const finding = (title, over = {}) => ({ severity: 'important', title, plain: 'P', why: 'W', comment: 'C', status: 'open', advice: { do: 'now', because: 'B' }, ...over });
const question = { severity: 'question', title: QUESTION, plain: 'P', why: 'W', comment: 'C', status: 'open', options: [{ text: '30 days', then: 'T', asks: 'nothing', advice: true }, { text: '90 days', then: 'T', asks: 'fix', advice: false }] };

/** A copy of the board with one invented project: one open pull request with a review report that has a finding and a question. Its `gh` answers slowly, as GitHub does. */
async function inBoard(run) {
  const root = await mkdtemp(join(tmpdir(), 'fix-recommended-'));
  const nodes = (list = []) => ({ nodes: list });
  const issues = [{ ...ghIssue(1), number: 1, title: 'AB-1 · One', url: null, state: 'OPEN', body: '', createdAt: at, updatedAt: at, labels: nodes(), subIssues: nodes() }];
  const prs = [{ ...ghPull(51), number: 51, title: 'AB-1 · One', url: 'https://example.test/pull/51', state: 'OPEN', isDraft: false, body: '', createdAt: at, updatedAt: at, mergeable: 'MERGEABLE', baseRefName: 'main', headRefName: 'ab-1', headRefOid: sha, closingIssuesReferences: nodes([{ number: 1, repository: { nameWithOwner: 'example/demo' } }]), commits: nodes() }];
  const fake = await fakeGh({ isPrivate: true, issues, prs });
  let server;
  try {
    for (const part of ['server.mjs', 'src', 'public', 'team', 'package.json']) await cp(join(here, part), join(root, part), { recursive: true });
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 600, projects: [{ id: 'demo', name: 'Demo', repo: 'example/demo', dir: join(root, 'project') }] }));
    await mkdir(join(root, 'sessions'));
    await writeFile(join(root, 'sessions', 'local_one.json'), JSON.stringify({ sessionId: 'local_one', title: 'Other', cwd: join(root, 'elsewhere'), createdAt: 1, lastActivityAt: 1 }));
    const reviews = join(root, 'data', 'demo', 'reviews');
    await mkdir(reviews, { recursive: true });
    await writeFile(join(reviews, '51.json'), JSON.stringify({ pr: 51, headSha: sha, model: 'claude-opus-5-5', createdAt: at, summary: 'S', wouldMerge: false, findings: [finding('Broken'), question] }));
    const bin = join(root, 'bin');
    await mkdir(bin);
    await writeFile(join(bin, 'gh'), `#!/bin/sh\nsleep 0.3\nexec "${join(fake.bin, 'gh')}" "$@"\n`);
    await chmod(join(bin, 'gh'), 0o755);
    const env = { ...process.env, PATH: `${bin}:/bin:/usr/bin`, AGENT_BOARD_SESSIONS: join(root, 'sessions') };
    const started = await startServer({ cwd: root, env });
    server = started.server;
    const base = `http://localhost:${started.port}/api/projects/demo`;
    const card = (await (await realFetch(base)).json()).cards.find((c) => c.pr?.number === 51);
    const post = async (action, body) => {
      const res = await realFetch(`${base}/prs/51/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${started.port}` }, body: JSON.stringify({ headSha: sha, report: card.reportSeen, securityReport: card.securitySeen, ...body }) });
      return { status: res.status, text: await res.text() };
    };
    const fix = () => readFile(join(root, 'data', 'demo', 'fixes', '51.json'), 'utf8').then(JSON.parse, () => null);
    await run({ root, post, fix, card });
  } finally {
    server?.kill();
    await removeTempDir(root);
    await removeTempDir(fake.bin);
  }
}

const skip = process.platform === 'win32' && 'the stand-in for gh is a shell script';

test('an answer and a fix request that come in at the same moment give a request with that answer', { skip, timeout: 30_000 }, () => inBoard(async ({ post, fix }) => {
  const answer = post('answer', { question: QUESTION, choice: '90 days' });
  // A few milliseconds apart, as two clicks are: both are under way while GitHub is being read.
  await new Promise((r) => setTimeout(r, 20));
  const asked = post('fix', { findings: [0], note: '' });
  assert.deepEqual([(await answer).status, (await asked).status], [200, 200]);
  assert.deepEqual((await fix()).answers.map((a) => [a.question, a.answer]), [[QUESTION, '90 days']]);
}));

test('the answers are those saved at the moment the request is made', { skip, timeout: 30_000 }, () => inBoard(async ({ root, post, fix }) => {
  const asked = post('fix', { findings: [0], note: '' });
  // Saved while the server waits for GitHub, after it has read what is on this computer.
  await new Promise((r) => setTimeout(r, 150));
  const dir = join(root, 'data', 'demo', 'review-answers', '51');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, '1.json'), JSON.stringify({ n: 1, pr: 51, headSha: sha, question: QUESTION, choice: '90 days', then: 'T', asks: 'fix', own: '', at, status: 'new' }));
  assert.equal((await asked).status, 200);
  assert.deepEqual((await fix()).answers.map((a) => a.answer), ['90 days']);
}));

test('a new commit or a newer report in between is refused, and nothing is asked', { skip, timeout: 30_000 }, () => inBoard(async ({ root, post, fix }) => {
  const commit = await post('fix', { headSha: 'b'.repeat(40), findings: [0], note: '' });
  assert.equal(commit.status, 409);
  assert.match(commit.text, /new commits/);
  const file = join(root, 'data', 'demo', 'reviews', '51.json');
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), summary: 'Another round' }));
  const report = await post('fix', { findings: [0], note: '' });
  assert.equal(report.status, 409);
  assert.match(report.text, /review report is not the one you were looking at/);
  assert.equal(await fix(), null);
}));

// ---- the choice and the panel

let made = 0;
/** A card in "Your review", each with an id of its own so no draft of another test is left. */
function cardOf({ findings = [], security = [], mergeable = 'MERGEABLE', answers = [], current = true, securityCurrent = true } = {}) {
  const pr = { number: 51, url: `https://example.test/pull/${++made}`, title: 'AB-1 · One', headSha: sha, baseRefName: 'main', state: 'OPEN', isDraft: false, mergeable, checks: [], checksState: 'pass', changedFiles: 1, additions: 1, deletions: 0 };
  return { id: `c${made}`, number: 1, key: 'AB-1', name: 'One', column: 'review', pr, report: { pr: 51, headSha: sha, createdAt: at, summary: 'S', findings }, reportCurrent: current, securityReport: security.length ? { pr: 51, headSha: sha, createdAt: at, findings: security } : null, securityCurrent, reportSeen: 'r1', securitySeen: 's1', sessions: [], reviewers: [], securitySessions: [], otherPrs: [], dependsOn: [], waitsOn: [], unblocks: [], reviewAnswers: answers, outcomes: [], body: '', mergeBlocks: [] };
}
const leave = { advice: { do: 'leave', because: 'B' } };
const minor = (title, over) => finding(title, { severity: 'minor', ...over });
const draw = (card) => {
  state.data = { id: 'demo', repo: 'example/demo', cards: [card], columns: [{ id: 'building', title: 'Building' }, { id: 'review', title: 'Your review' }], briefs: [] };
  return ticketHtml(card, state.data, { project: 'demo', view: 'board', item: card.id });
};
const button = (html, id) => new RegExp(`<button type="button" id="${id}"[^>]*>[^<]*</button>`).exec(html)?.[0] ?? null;
const quiet = (html, id) => button(html, id).includes('class="quiet"');

/** One finding of each kind, in both reports. Only the first of each report and the minor one are asked for. */
const mixed = () => ({
  findings: [finding('now'), finding('left', leave), finding('solved', { status: 'resolved' }), question, { ...question, title: 'Answered?' }, minor('small')],
  security: [minor('guess'), finding('later', leave), finding('closed', { status: 'resolved' })],
  answers: [{ question: 'Answered?', choice: '90 days', asks: 'fix', then: 'T', at }],
  mergeable: 'CONFLICTING',
});

test('the choice is the open findings advised now, of both reports, and the conflict', () => {
  assert.deepEqual(advisedPicks(cardOf(mixed())), { findings: [0, 5], securityFindings: [0], conflict: true, important: true, count: 4 });
  assert.equal(advisedPicks(cardOf({ ...mixed(), securityCurrent: false })).securityFindings.length, 0);
  assert.equal(advisedPicks(cardOf({ ...mixed(), current: false })).count, 0);
});

/** Clicks a fix button and gives what the page sent. */
async function clicked(card, act, before = () => {}) {
  let sent;
  globalThis.fetch = async (url, options) => ((sent = { url, body: JSON.parse(options.body) }), { ok: true, json: async () => ({ message: 'Asked for.' }) });
  hooks.load = async () => {};
  draw(card);
  location.hash = `#/demo/board/${card.id}`;
  before((target) => elements.get('panel').listeners.input.forEach((fn) => fn({ target: { closest: () => null, dataset: {}, ...target } })));
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act } } : null) } });
  return sent;
}

test('"Fix recommended" sends that choice whatever is ticked, with the note', async () => {
  const sent = await clicked(cardOf(mixed()), 'fix-recommended', (input) => {
    input({ id: 'pick-0', checked: false, dataset: { pick: '0' } });
    input({ id: 'pick-1', checked: true, dataset: { pick: '1' } });
    input({ id: 'pick-s1', checked: true, dataset: { pickSecurity: '1' } });
    input({ id: 'pick-conflict', checked: false, dataset: { pickConflict: '' } });
    input({ id: 'fix-note', value: 'And this' });
  });
  assert.equal(sent.url, '/api/projects/demo/prs/51/fix');
  assert.deepEqual(sent.body, { headSha: sha, report: 'r1', securityReport: 's1', findings: [0, 5], securityFindings: [0], note: 'And this', conflict: true });
});

test('the button says how many points it asks for, and there is none without advice to fix', () => {
  assert.match(button(draw(cardOf(mixed())), 'fix-recommended'), />Fix recommended \(4\)</);
  assert.equal(button(draw(cardOf({ findings: [finding('a', leave)] })), 'fix-recommended'), null);
  // A report from before the advice: no button, also with a conflict.
  assert.equal(button(draw(cardOf({ findings: [finding('old', { advice: undefined })], mergeable: 'CONFLICTING' })), 'fix-recommended'), null);
  assert.match(button(draw(cardOf({ findings: [finding('a', leave)], mergeable: 'CONFLICTING' })), 'fix-recommended'), /\(1\)/);
});

test('it stands out with an important finding or a conflict, and otherwise "Approve and merge" does', () => {
  for (const [over, stands] of [[{ findings: [finding('big')] }, true], [{ security: [finding('big')] }, true], [{ findings: [minor('s')], mergeable: 'CONFLICTING' }, true], [{ findings: [minor('s')] }, false]]) {
    const html = draw(cardOf(over));
    assert.deepEqual([quiet(html, 'fix-recommended'), quiet(html, 'approve'), quiet(html, 'fix')], [!stands, stands, true], JSON.stringify(over));
  }
});

test('a question without an answer is named with the advice, above the buttons, and is not answered', async () => {
  const card = cardOf({ findings: [finding('a'), question] });
  const html = draw(card);
  const line = `No answer yet: “${QUESTION}”. The reviewer’s advice: “30 days”. Fix recommended does not answer it for you.`;
  assert.ok(html.indexOf(line) > 0 && html.indexOf(line) < html.indexOf('id="fix"'));
  assert.ok(button(html, 'fix-recommended'));
  assert.doesNotMatch(button(html, 'fix-recommended'), /disabled/);
  const sent = await clicked(card, 'fix-recommended');
  assert.deepEqual([sent.url.endsWith('/fix'), sent.body.findings], [true, [0]]);
  assert.doesNotMatch(draw(cardOf({ findings: [finding('a'), question], answers: [{ question: QUESTION, choice: '30 days', asks: 'nothing', at }] })), /No answer yet/);
});

test('both fix buttons are off while an answer of this pull request is being saved, with the reason', async () => {
  const card = cardOf({ findings: [finding('a')] });
  draw(card);
  let saved;
  globalThis.fetch = () => new Promise((resolve) => (saved = () => resolve({ ok: true, json: async () => ({ message: 'Saved.' }) })));
  hooks.load = async () => {};
  const qa = { dataset: { to: 'demo/prs/51', q: QUESTION, scope: 'panel-', key: 'k', head: sha } };
  answerClick({ target: { closest: (s) => (s.startsWith('[data-answer-choice]') ? { dataset: { answerChoice: '30 days' }, closest: () => qa } : null) } });
  const busy = draw(card);
  for (const id of ['fix', 'fix-recommended']) assert.match(button(busy, id), / disabled aria-describedby="fix-wait"/, id);
  assert.match(busy, /id="fix-wait">Your answer is being saved\./);
  saved();
  await new Promise((r) => setTimeout(r, 10));
  assert.doesNotMatch(draw(card), /fix-wait| disabled/);
});

test('while a fix request is on its way, no answer can be given: it would miss the request', async () => {
  const card = cardOf({ findings: [finding('a'), question] });
  draw(card);
  location.hash = `#/demo/board/${card.id}`;
  let sent;
  globalThis.fetch = () => new Promise((resolve) => (sent = () => resolve({ ok: false, text: async () => 'no' })));
  hooks.load = async () => {};
  const click = ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'fix-recommended' } } : null) } });
  const busy = draw(card);
  const controls = (html) => [...html.matchAll(/<(?:button type="button"[^>]*data-answer-(?:choice|send)|textarea id="panel-own-)[^>]*>/g)].map((m) => m[0]);
  assert.equal(controls(busy).length, 4, 'two answers, the own words and Send');
  for (const c of controls(busy)) assert.match(c, / disabled/);
  // Nothing is sending an answer, so the button does not say it is.
  assert.match(busy, /data-answer-send disabled>Send</);
  sent();
  await click;
  for (const c of controls(draw(card))) assert.doesNotMatch(c, / disabled/);
});

test('the question before a merge names both buttons an answer goes with', async () => {
  const card = cardOf({ findings: [question], answers: [{ question: QUESTION, choice: '90 days', asks: 'fix', at }] });
  draw(card);
  location.hash = `#/demo/board/${card.id}`;
  hooks.render = () => {};
  await ticketClick({ target: { closest: (s) => (s === '[data-confirm]' ? {} : null) } });
  assert.match(draw(card), /It goes with Fix selected or Fix recommended\./);
});

test('after the click the panel names what was asked, the answers too', () => {
  const card = { ...cardOf({ findings: [finding('a')] }), column: 'building', fixMessage: 'M' };
  card.fix = { pr: 51, headSha: sha, status: 'new', note: '', requestedAt: at, findings: [finding('a')], answers: [{ question: QUESTION, answer: '90 days', own: '' }] };
  assert.match(draw(card), /<li>a<\/li><li>How long is a receipt kept\? <strong>You chose “90 days”<\/strong><\/li>/);
});

test('two clicks on one pull request go one after the other', { skip, timeout: 30_000 }, () => inBoard(async ({ post }) => {
  const body = { question: QUESTION, choice: '90 days' };
  const both = await Promise.all([post('answer', body), post('answer', body)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  // Side by side, the second is told to try again. In line, it finds the answer of the first.
  assert.match(both.find((r) => r.status === 409).text, /already has an answer/);
}));
