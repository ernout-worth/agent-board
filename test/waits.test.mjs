// A pull request that is better merged later says so, and does not ask for the user yet (AB-206). Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import './no-github.mjs';
import { issue, pull } from './demo.mjs';
import { fakeGh, issue as ghIssue, pull as ghPull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const at = {
      id, open: false, hidden: true, textContent: '', innerHTML: '', value: '', scrollTop: 0, listeners: {},
      addEventListener: (type, fn) => (at.listeners[type] ??= []).push(fn),
      showModal: () => (at.open = true), close: () => (at.open = false), classList: { toggle() {} },
      contains: () => false, querySelector: () => null, querySelectorAll: () => [], focus() {}, click() {},
    };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, activeElement: null };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.location = { hash: '' };
globalThis.history = { pushState() {}, replaceState() {} };
globalThis.localStorage = { getItem: () => null, setItem() {} };

const { buildBoard } = await import('../src/board.mjs');
const { holdWaits, readWaits, waitFor, writeWait, removeWait } = await import('../src/waits.mjs');
const { turnOf } = await import('../src/turns.mjs');
const { statusText } = await import('../src/team.mjs');
const { overviewOf, waitingPart } = await import('../src/overview.mjs');
const { advisedSinceText, sentence, laterOf, unreadOf, waitingOf, waitsLater } = await import('../public/decision.js');
const { homeHtml } = await import('../public/home.js');
const { boardViewHtml } = await import('../public/board-view.js');
const { countOf, overviewHtml } = await import('../public/overview.js');
const { state } = await import('../public/shared.js');
const { rowPlace } = await import('../public/merged.js');
const { askMerge, ticketClick, ticketHtml } = await import('../public/ticket.js');

const sha = 'a'.repeat(40);
const ticket = (n, over = {}) => issue(n, `AB-${n} · Thing ${n}`, over);
const pr = (number, closes, over = {}) => pull(number, `${closes.map((n) => `AB-${n}`).join(', ')} · Things`, { closes, headSha: sha, ...over });
const report = (number) => ({ pr: number, headSha: sha, model: 'claude-opus-5-5', createdAt: '2026-01-01T00:00:00Z', summary: 'S', wouldMerge: true, findings: [] });
const advice = (number, on, over = {}) => ({ pr: number, on, ticket: 'AB-1', reason: 'Both change the same list.', at: '2026-01-01T00:00:00Z', ...over });

/** AB-1 in PR 51, AB-2 and AB-3 together in PR 52, AB-4 without one, AB-5 done. PR 52 is advised to wait for PR 51. */
const PRS = () => [pr(51, [1]), pr(52, [2, 3])];
function build({ prs = PRS(), waits = { 52: advice(52, 51) }, issues = [ticket(1), ticket(2), ticket(3), ticket(4), ticket(5, { state: 'CLOSED' })] } = {}) {
  const board = buildBoard({ repo: 'example/demo', issues, prs, sessions: [], reports: { 51: report(51), 52: report(52) } });
  holdWaits(board.cards, waits, board.closed);
  return { id: 'demo', name: 'Demo', repo: 'example/demo', ...board, briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [], notices: [], docs: [], releases: null, steps: null, specQuestions: 0 };
}
const of = (d, n) => d.cards.find((c) => c.number === n);
const home = (d) => homeHtml(d, { project: 'demo', view: 'home' });
const board = (d, over) => boardViewHtml(d, { project: 'demo', view: 'board' }, { folds: { 'board/cards': true }, ...over });
const panel = (d, n) => ticketHtml(of(d, n), d, { project: 'demo', view: 'board' });
/** The part of a page before the quiet line, and the line with what it opens. */
const split = (html) => {
  const at = html.indexOf('<details class="later"');
  return at < 0 ? [html, ''] : [html.slice(0, at), html.slice(at, html.indexOf('</details>', at))];
};

test('with an advice to wait, the pull request is in no list and no number of "Waiting for you", and the quiet line counts it', async () => {
  const d = build();
  assert.deepEqual(waitingOf(d).map((x) => x.card.number), [1]);
  assert.equal(countOf(d), 1);
  const [list, later] = split(home(d));
  assert.match(list, /<h2>Waiting for you<\/h2>/);
  assert.doesNotMatch(list.slice(list.indexOf('<h2>Waiting for you')), /Thing 2/);
  assert.match(later, /<summary>1 more is better merged later<\/summary>/);
  for (const text of ['<span class="key">AB-2</span> Thing 2, <span class="key">AB-3</span> Thing 3', '>Advised to wait for AB-1<', 'Both change the same list.', 'class="muted verdict-quiet">Would merge<', 'data-home-merge="2"']) assert.ok(later.includes(text), text);
  assert.doesNotMatch(later, /verdict-yes/);

  const needs = board(d, { needs: true });
  assert.match(needs, /Needs you <span class="count">1</);
  const [cards, line] = split(needs);
  assert.match(line, /1 more is better merged later.*AB-2.*Advised to wait for AB-1.*Both change the same list\./s);
  assert.doesNotMatch(cards + needs.slice(needs.indexOf('<div class="board')), /class="card[^>]*board\/2"/);

  // The overview, from what the server keeps for it.
  const overview = await overviewOf([{ id: 'demo', name: 'Demo' }], async () => d);
  const page = overviewHtml(overview);
  assert.match(page, /1 waiting for you/);
  assert.match(split(page)[1], /1 more is better merged later.*Thing 2/s);
  assert.doesNotMatch(split(page)[0], /Thing 2/);

  // Nothing else waits: still said, and the project is not filed under "Nothing is waiting in".
  const alone = build({ prs: [pr(51, [1], { isDraft: true }), pr(52, [2, 3])] });
  assert.match(home(alone), /Nothing is waiting for you<\/h2>.*<summary>1 pull request is better merged later<\/summary>/s);
  const only = overviewHtml(await overviewOf([{ id: 'demo', name: 'Demo' }], async () => alone));
  assert.match(only, /1 pull request is better merged later/);
  assert.doesNotMatch(only, /Nothing is waiting in/);
});

test('the card, the panel and Home carry the mark for "later" in place of the mark that asks for you', () => {
  const d = build();
  const html = board(d);
  const group = html.slice(html.indexOf('<li class="bundle">'));
  assert.match(group, /<a class="bundle-foot tags is-later"[^>]*>.*<span class="tag later">Advised to wait for AB-1<\/span>.*<span class="muted">No findings<\/span><span class="muted verdict-quiet">Would merge<\/span><\/a>/s);
  assert.doesNotMatch(group.slice(0, group.indexOf('</a></li>', group.indexOf('bundle-foot'))), /tag waits/);
  assert.equal(group.split('class="card is-later"').length - 1, 2);
  state.data = d;
  for (const c of d.cards) c.mergeBlocks = [];
  const open = panel(d, 2);
  assert.match(open, /<span class="tag">Your review<\/span> <span class="tag later">Advised to wait for AB-1<\/span>/);
  assert.match(open, /<p class="advised">Both change the same list\. <a href="#\/demo\/board\/1">Open AB-1<\/a>/);
  assert.match(open, /verdict-quiet">Would merge</);
  // A lane in which only such a pull request is in review has no amber total.
  assert.doesNotMatch(board(build({ waits: {} })), /advised|is-later/i);
  assert.match(html, /data-board-total="review"[^>]*><span class="tag waits">/);
  const onlyLater = board(build({ prs: [pr(51, [1], { isDraft: true }), pr(52, [2, 3])] }));
  assert.match(onlyLater, /data-board-total="review"[^>]*><span>2 your review<\/span>/);
});

test('when the other one is merged, and when it is closed, it asks again at the next read', () => {
  for (const state of ['MERGED', 'CLOSED']) {
    const d = build({ prs: [pr(51, [1], { state }), pr(52, [2, 3])] });
    assert.equal(of(d, 2).advisedWait, undefined, state);
    assert.deepEqual(waitingOf(d).map((x) => x.card.number), [2], state);
    assert.deepEqual(laterOf(d), [], state);
    assert.doesNotMatch(home(d), /merged later|Advised/, state);
  }
});

test('a pull request that is merged itself carries no advice any more', () => {
  const d = build({ prs: [pr(51, [1]), pr(52, [2, 3], { state: 'MERGED' })] });
  assert.equal(of(d, 2).advisedWait, undefined);
});

test('the keyboard never goes to a row under the closed line', () => {
  const row = (url, shut) => ({ querySelector: (s) => (s.includes(url) ? {} : null), closest: (s) => (shut && s === 'details:not([open])' ? {} : null) });
  element('view').querySelectorAll = () => [row('#/a', false), row('#/b', true), row('#/c', false)];
  assert.deepEqual(['#/a', '#/b', '#/c'].map(rowPlace), [0, -1, 1]);
});

test('the question before merging names the advice first, and the merge still goes through', async () => {
  const d = { ...build(), id: 'demo' };
  for (const c of d.cards) c.mergeBlocks = [];
  state.data = d;
  askMerge(of(d, 2));
  assert.match(panel(d, 2), /<p id="confirm-text"><strong>The advice is to wait for AB-1: Both change the same list\.<\/strong><br><strong>Merge PR #52 into main\?<\/strong>/);
  const sent = [];
  globalThis.fetch = async (url) => (sent.push(url), { ok: false, text: async () => 'stop here' });
  location.hash = '#/demo/board/2';
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'merge' } } : null) } });
  assert.equal(sent[0], '/api/projects/demo/prs/52/merge');
});

test('the command refuses each advice that can not be, and says why', () => {
  const d = build({ prs: [...PRS(), pr(54, [4])], waits: {} });
  const ask = (number, n, over = {}) => waitFor({ cards: d.cards, waits: over.waits ?? {}, pr: number, target: of(d, n), reason: over.reason ?? 'Same list.' });
  assert.deepEqual({ ...ask(52, 1), at: '' }, { pr: 52, on: 51, ticket: 'AB-1', reason: 'Same list.', at: '' });
  assert.throws(() => ask(52, 5), { message: 'AB-5 is done, so there is nothing to wait for.' });
  // A merged pull request with its issue still open is nothing to wait for.
  const left = build({ prs: [pr(51, [1], { state: 'MERGED' }), pr(52, [2, 3])], waits: {} });
  assert.throws(() => waitFor({ cards: left.cards, waits: {}, pr: 52, target: of(left, 1), reason: 'x' }), { message: 'AB-1 has no open pull request, so there is nothing to wait for.' });
  assert.throws(() => ask(52, 3), { message: 'PR #52 is the pull request of AB-3 itself.' });
  assert.throws(() => ask(99, 1), { message: 'PR #99 is not an open pull request on the board.' });
  assert.throws(() => ask(51, 2, { waits: { 52: advice(52, 51) } }), { message: 'AB-2 (PR #52) already waits for PR #51, so the two would wait for each other.' });
  assert.throws(() => ask(51, 2, { waits: { 52: advice(52, 54), 54: advice(54, 51) } }), { message: 'AB-2 (PR #52) already waits for PR #51, so the two would wait for each other.' });
  // Advice for a pull request that is gone holds nothing, so it makes no circle.
  assert.doesNotThrow(() => ask(51, 2, { waits: { 52: advice(52, 90), 90: advice(90, 51) } }));
  for (const reason of ['', '  ', 'two\nlines', 'x'.repeat(161)]) assert.throws(() => ask(52, 1, { reason }), { message: 'Give the reason in one line of at most 160 characters.' });
  assert.doesNotThrow(() => ask(52, 1, { reason: 'x'.repeat(160) }));
});

test('an unreadable file is named and hides nothing, and a reason with HTML is shown as text', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'waits-'));
  t.after(() => removeTempDir(root));
  assert.deepEqual(await readWaits(root, 'demo'), { waits: {}, notices: [] });
  await writeWait(root, 'demo', advice(52, 51, { reason: '<img src=x onerror=alert(1)>' }));
  await writeFile(join(root, 'data', 'demo', 'waits', '51.json'), '{ not json');
  const { waits, notices } = await readWaits(root, 'demo');
  assert.deepEqual(Object.keys(waits), ['52']);
  assert.deepEqual(notices, ['The advice to wait in data/demo/waits/51.json can’t be read, so PR #51 asks for you as usual.']);
  const d = { ...build({ waits }), notices };
  for (const c of d.cards) c.mergeBlocks = [];
  // It holds no work, so "nothing is waiting" may still be said.
  assert.equal(unreadOf(d), null);
  assert.ok(waitingOf(d).some((x) => x.card.number === 1), 'PR 51 asks as usual');
  state.data = d;
  askMerge(of(d, 2));
  for (const html of [home(d), panel(d, 2), board(d, { needs: true })]) {
    assert.doesNotMatch(html, /<img src=x/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  }
  assert.equal(await removeWait(root, 'demo', 52), true);
  assert.equal(await removeWait(root, 'demo', 52), false);
});

test('every card of a bundle says the same', () => {
  const d = build();
  assert.deepEqual(of(d, 2).advisedWait, of(d, 3).advisedWait);
  assert.equal(of(d, 2).advisedWait.ref, 'AB-1');
  assert.equal(laterOf(d).length, 1);
});

test('the status of the lead does not list it as waiting for the user', () => {
  const d = build();
  const text = statusText({ name: 'Demo', cards: d.cards, columns: d.columns });
  const part = (head) => text.split(`## ${head}\n`)[1]?.split('\n\n')[0] ?? '';
  const [asked, held] = [part('Waiting for the user'), part('Advised to wait, not asked of the user yet')];
  assert.match(asked, /AB-1/);
  assert.doesNotMatch(asked, /AB-2/);
  assert.match(held, /AB-2 · Thing 2, AB-3 · Thing 3: PR #52 waits for AB-1\. Both change the same list\./);
});

test('node team.mjs wait writes the advice down and takes it away', async (t) => {
  const here = fileURLToPath(new URL('..', import.meta.url));
  const root = await mkdtemp(join(tmpdir(), 'waits-cli-'));
  t.after(() => removeTempDir(root));
  for (const part of ['team.mjs', 'src', 'public', 'team', 'package.json', 'test']) await cp(join(here, part), join(root, part), { recursive: true });
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 4999, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', repo: 'example/demo' }] }));
  // Only the stand-in: the command never reaches the real gh. It answers with two open pull requests and their tickets.
  const nodes = (list = []) => ({ nodes: list });
  const at = '2026-01-01T00:00:00Z';
  const issues = [1, 2, 3].map((n) => ({ ...ghIssue(n), number: n, title: `AB-${n} · Thing ${n}`, url: null, state: 'OPEN', body: '', createdAt: at, updatedAt: at, labels: nodes(), subIssues: nodes() }));
  const prs = [1, 2].map((n) => ({ ...ghPull(50 + n), number: 50 + n, title: `AB-${n} · Thing ${n}`, url: null, state: 'OPEN', isDraft: false, body: '', createdAt: at, updatedAt: at, headRefName: `ab-${n}`, headRefOid: sha, closingIssuesReferences: nodes([{ number: n, repository: { nameWithOwner: 'example/demo' } }]), commits: nodes() }));
  const fake = await fakeGh({ isPrivate: true, issues, prs });
  t.after(() => removeTempDir(fake.bin));
  const run = (...args) => new Promise((done) => execFile(process.execPath, [join(root, 'team.mjs'), ...args], { env: { PATH: fake.bin, HOME: root, CLAUDE_CONFIG_DIR: root }, timeout: 20_000 }, (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr })));
  const written = await run('wait', 'demo', '52', 'AB-1', 'Same list.');
  assert.equal(written.stdout.trim(), 'On the board, PR #52 is advised to wait for AB-1. It ends by itself when PR #51 is merged or closed.', written.stderr);
  assert.deepEqual((await readWaits(root, 'demo')).waits[52].reason, 'Same list.');
  assert.match((await run('status', 'demo')).stdout, /## Advised to wait, not asked of the user yet\n- AB-2 · Thing 2: PR #52 waits for AB-1\. Same list\./);
  assert.match((await run('wait', 'demo', '51', 'AB-2', 'Back.')).stderr, /would wait for each other/);
  // Two files that name each other, as two commands at once can leave them: the lead reads that in status.
  await writeWait(root, 'demo', { pr: 51, on: 52, ticket: 'AB-2', reason: 'Back.', at: at });
  assert.match((await run('status', 'demo')).stdout, /## Advice to wait that goes round, so it counts for none of them\. End one: node team\.mjs wait <project> <PR number> off\n- AB-1 \(PR #51\) and AB-2 \(PR #52\) wait for each other\n/);
  assert.equal((await run('wait', 'demo', '51', 'off')).code, 0);
  const own = await run('wait', 'demo', '51', 'step', 'First build it.');
  assert.equal(own.stdout.trim(), 'On the board, PR #51 is advised to wait for a step of yours. Take it away when that is done: node team.mjs wait demo 51 off', own.stderr);
  assert.equal((await readWaits(root, 'demo')).waits[51].step, true);
  assert.equal((await run('wait', 'demo', '51', 'off')).code, 0);
  await run('wait', 'demo', '51', 'step', 'Again.');
  assert.match((await run('wait', 'demo', '51', 'step', 'Once more.')).stdout, / This takes the place of the advice to wait for a step of yours: Again\.$/m);
  assert.equal((await run('wait', 'demo', '51', 'off')).code, 0);
  const later = await run('wait', 'demo', '51', 'AB-3', 'That one first.');
  assert.equal(later.stdout.trim(), 'On the board, PR #51 is advised to wait for AB-3. It ends by itself when AB-3 is done or closed.', later.stderr);
  assert.equal((await readWaits(root, 'demo')).waits[51].issue, 3);
  assert.equal((await run('wait', 'demo', '51', 'off')).code, 0);
  const off = await run('wait', 'demo', '53', 'off');
  assert.equal(off.stdout.trim(), 'There is no advice to wait for PR #53.', off.stderr);
  assert.equal((await run('wait', 'demo', '52', 'off')).stdout.trim(), 'The board asks for PR #52 as usual again.');
  await assert.rejects(readFile(join(root, 'data', 'demo', 'waits', '52.json')), { code: 'ENOENT' });
  assert.match((await run('wait', 'demo', 'x', 'AB-1', 'why')).stderr, /^Use: node team\.mjs wait/);
  assert.match((await run('wait', 'demo', '52', 'AB-1', 'two', 'words')).stderr, /Put the reason between quotes\./);
});

test('advice that goes round hides nothing: every pull request in the circle asks, and the board says so', () => {
  const issues = [1, 2, 4, 6].map((n) => ticket(n));
  const prs = [pr(51, [1]), pr(52, [2]), pr(54, [4]), pr(56, [6])];
  const on = (number, target, t) => advice(number, target, { ticket: `AB-${t}` });
  for (const [waits, round, said] of [
    [{ 51: on(51, 52, 2), 52: on(52, 51, 1) }, [51, 52], 'AB-1 (PR #51) and AB-2 (PR #52) wait for each other, so they ask for you as usual.'],
    // As the command allows it after a pull request is closed and opened again: 54 waits for 51, 52 for 54, 51 for 52.
    [{ 54: on(54, 51, 1), 52: on(52, 54, 4), 51: on(51, 52, 2) }, [51, 52, 54], 'AB-1 (PR #51), AB-2 (PR #52) and AB-4 (PR #54) wait for each other, so they ask for you as usual.'],
    [{ 51: on(51, 51, 1) }, [51], 'AB-1 (PR #51) waits for itself, so it asks for you as usual.'],
  ]) {
    // PR 56 waits for one in the circle. It is in no circle itself, so its advice holds.
    const board = buildBoard({ repo: 'example/demo', issues, prs, sessions: [], reports: Object.fromEntries(prs.map((p) => [p.number, report(p.number)])) });
    assert.deepEqual(holdWaits(board.cards, { ...waits, 56: on(56, 51, 1) }).map((c) => c.notice), [`The advice to wait goes round: ${said}`]);
    assert.deepEqual(board.cards.filter((c) => c.advisedWait).map((c) => c.pr.number), [56]);
    const d = { ...board, briefs: [], chats: [], choices: [], specQuestions: 0, problems: [] };
    const asks = waitingOf(d).map((x) => x.card.pr.number);
    for (const number of round) assert.ok(asks.includes(number), `PR ${number} asks`);
  }
  // A pull request that is closed breaks the circle, so the advice to wait for an open one holds again.
  const board = buildBoard({ repo: 'example/demo', issues, prs: [pr(51, [1]), pr(52, [2])], sessions: [], reports: {} });
  assert.deepEqual(holdWaits(board.cards, { 54: on(54, 51, 1), 52: on(52, 54, 4), 51: on(51, 52, 2) }), []);
  assert.deepEqual(board.cards.filter((c) => c.advisedWait).map((c) => c.pr.number), [51]);
  // The line says nothing was hidden, so it doesn't stand in the way of "Nothing is waiting for you".
  assert.equal(unreadOf({ notices: ['The advice to wait goes round: PR #51 waits for itself, so it asks for you as usual.'] }), null);
});

// The user's choice: with an open important finding it asks for them all the same, because the fix can be chosen now.
const finding = (severity, over = {}) => ({ severity, kind: 'bug', title: `A ${severity} point`, plain: 'P', why: 'W', comment: 'C', status: 'open', ...over });

function asked({ review = [], security, prs = PRS(), fixes } = {}) {
  const reports = { 51: report(51), 52: { ...report(52), findings: review } };
  const board = buildBoard({ repo: 'example/demo', issues: [1, 2, 3].map((n) => ticket(n)), prs, sessions: [], reports, security: security ? { 52: { ...report(52), findings: security } } : {}, fixes });
  holdWaits(board.cards, { 52: advice(52, 51) });
  return { id: 'demo', name: 'Demo', repo: 'example/demo', ...board, briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [], notices: [], docs: [], releases: null, steps: null, specQuestions: 0 };
}
const asksFor52 = (d) => waitingOf(d).some((x) => x.card.pr.number === 52);

test('an important finding makes an advised pull request ask, and every number counts it', () => {
  for (const [from, d] of [['review', asked({ review: [finding('important')] })], ['security only', asked({ security: [finding('important')] })]]) {
    assert.ok(asksFor52(d), from);
    assert.equal(waitingOf(d).length, 2, `${from}: PR 51 and the bundle of PR 52, once`);
    assert.deepEqual(laterOf(d), [], from);
    assert.equal(countOf(d), 2, from);
    assert.equal(countOf(waitingPart(d)), 2, `${from}: Overview`);
    // The advice stays on the row, the card, the panel and in the question before merging.
    assert.match(home(d), /Advised to wait for AB-1[\s\S]*Both change the same list\./, from);
    assert.doesNotMatch(home(d), /better merged later/, from);
    assert.match(board(d), /Advised to wait for AB-1/, from);
    assert.doesNotMatch(board(d), /is-later|verdict-quiet|better merged later/, from);
    assert.match(panel(d, 2), /class="advised">Both change the same list\./, from);
    for (const c of d.cards) c.mergeBlocks = [];
    state.data = d;
    askMerge(of(d, 2));
    assert.match(panel(d, 2), /<p id="confirm-text"><strong>The advice is to wait for AB-1: Both change the same list\./, from);
    const status = statusText({ name: 'Demo', cards: d.cards, columns: d.columns });
    assert.match(status, /## Waiting for the user\n(- .*\n)*- AB-2 · Thing 2, AB-3 · Thing 3: review report is in, 1 open findings\..*Advised to wait for AB-1\. Both change the same list\./, from);
    assert.doesNotMatch(status, /## Advised to wait/, from);
  }
});

test('with only minor findings, a solved important one or a fix that is asked for, the advised pull request stays quiet', () => {
  const asksNow = asked({ review: [finding('important')] });
  assert.ok(asksFor52(asksNow));
  for (const [why, d] of [
    ['minor only', asked({ review: [finding('minor')], security: [finding('minor')] })],
    ['solved', asked({ review: [finding('important', { status: 'resolved' })], security: [finding('important', { status: 'resolved' })] })],
  ]) {
    assert.ok(!asksFor52(d), why);
    assert.equal(laterOf(d).length, 1, why);
    assert.equal(countOf(d), 1, why);
  }
  const sent = asked({ review: [finding('important')], fixes: { 52: { pr: 52, headSha: sha, kind: 'fix' } } });
  assert.equal(of(sent, 2).column, 'building');
  assert.ok(waitsLater(of(sent, 2)));
  assert.ok(!asksFor52(sent));
  assert.match(board(sent), /class="card is-later" href="#\/demo\/board\/2"/);
});

// In doubt the board asks: it can't tell whether what security found is solved.
test('a security report that can’t be read, or an older one with an important finding, makes an advised pull request ask', () => {
  const older = (findings) => {
    const board = buildBoard({ repo: 'example/demo', issues: [1, 2, 3].map((n) => ticket(n)), prs: PRS(), sessions: [], reports: { 51: report(51), 52: report(52) }, security: { 52: { ...report(52), headSha: 'b'.repeat(40), findings } } });
    holdWaits(board.cards, { 52: advice(52, 51) });
    return { ...board, briefs: [], chats: [], choices: [], specQuestions: 0, problems: [] };
  };
  const unreadable = buildBoard({ repo: 'example/demo', issues: [1, 2, 3].map((n) => ticket(n)), prs: PRS(), sessions: [], reports: { 51: report(51), 52: report(52) }, unreadableSecurity: ['52'] });
  holdWaits(unreadable.cards, { 52: advice(52, 51) });
  assert.ok(asksFor52(older([finding('important')])), 'older report');
  assert.ok(asksFor52({ ...unreadable, briefs: [], chats: [], choices: [], specQuestions: 0, problems: [] }), 'unreadable report');
  // Nothing important in it, or solved: it stays quiet.
  for (const d of [older([finding('minor')]), older([finding('important', { status: 'resolved' })])]) assert.ok(!asksFor52(d));
});

test('who has the turn: not the user while it is better merged later, the user when it asks', () => {
  const quiet = of(asked({ review: [finding('minor')] }), 2);
  assert.deepEqual([quiet.turn.who, quiet.turn.line, turnOf(quiet)], [null, 'better merged after AB-1', null]);
  const asking = of(asked({ review: [finding('important')] }), 2);
  assert.deepEqual([asking.turn.who, asking.turn.line, turnOf(asking)], ['you', 'the review report is in', 'you']);
});

test('both forms of the panel give the advice, and the verdict in the panel is quiet only while it is', () => {
  const quiet = asked({ review: [finding('minor')] });
  state.data = quiet;
  assert.match(panel(quiet, 2), /class="advised">Both change the same list\./);
  assert.match(panel(quiet, 2), /<p class="verdict-line"><span class="muted verdict-quiet">Would merge<\/span>/);
  assert.doesNotMatch(panel(quiet, 2), /tag verdict-/);
  const asking = asked({ review: [finding('important')] });
  state.data = asking;
  assert.match(panel(asking, 2), /<p class="verdict-line"><span class="tag verdict-yes">Would merge<\/span>/);
  // The other form: the ticket is not in "Your review".
  const building = asked({ prs: [pr(51, [1]), pr(52, [2, 3], { isDraft: true })] });
  state.data = building;
  assert.notEqual(of(building, 2).column, 'review');
  assert.match(panel(building, 2), /class="advised">Both change the same list\.[\s\S]*<h3>Pull request<\/h3>/);
});

/* ---------- a step of the user, and a ticket without a pull request (AB-279) ---------- */

const step = (number, over = {}) => ({ pr: number, step: true, reason: 'First build the new version.', at: '2026-01-01T12:00:00.000Z', ...over });
const onIssue = (number, issueNumber, over = {}) => ({ pr: number, issue: issueNumber, ticket: `AB-${issueNumber}`, reason: 'AB-4 comes first.', at: '2026-01-01T12:00:00.000Z', ...over });

test('a step of the user holds until the lead takes it away, and a merged or closed pull request no longer counts', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'waits-'));
  t.after(() => removeTempDir(root));
  await writeWait(root, 'demo', waitFor({ cards: build({ waits: {} }).cards, waits: {}, pr: 52, step: true, reason: ' First build the new version. ', now: new Date('2026-01-01T12:00:00Z') }));
  const { waits, notices } = await readWaits(root, 'demo');
  assert.deepEqual([waits[52], notices], [step(52), []]);

  const d = build({ waits });
  assert.deepEqual(of(d, 2).advisedWait, { ref: 'a step of yours', step: true, reason: 'First build the new version.', at: '2026-01-01T12:00:00.000Z' });
  assert.deepEqual(waitingOf(d).map((x) => x.card.number), [1]);
  const [list, later] = split(home(d));
  assert.doesNotMatch(list.slice(list.indexOf('<h2>Waiting for you')), /Thing 2/);
  for (const text of ['>Advised to wait for a step of yours<', 'First build the new version. · since 1 January']) assert.ok(later.includes(text), text);
  assert.match(split(board(d, { needs: true }))[1], /Advised to wait for a step of yours.*First build the new version\. · since 1 January/s);
  state.data = d;
  for (const c of d.cards) c.mergeBlocks = [];
  // Nothing to open: there is no ticket behind a step.
  assert.match(panel(d, 2), /<p class="advised">First build the new version\. You can still merge or choose what to fix\. Advised since 1 January[^<]*<\/p>/);
  assert.equal(of(d, 2).turn.line, 'better merged after a step of yours');

  for (const gone of ['MERGED', 'CLOSED']) assert.equal(of(build({ prs: [pr(51, [1]), pr(52, [2, 3], { state: gone })], waits }), 2).advisedWait, undefined, gone);
  assert.equal(await removeWait(root, 'demo', 52), true);
  assert.equal(of(build({ waits: (await readWaits(root, 'demo')).waits }), 2).advisedWait, undefined);
});

test('a ticket without a pull request holds, also after its pull request opens, until it is done or closed', () => {
  const bare = build({ waits: {} });
  const wait = waitFor({ cards: bare.cards, waits: {}, pr: 52, target: of(bare, 4), reason: 'AB-4 comes first.', now: new Date('2026-01-01T12:00:00Z') });
  assert.deepEqual(wait, onIssue(52, 4));
  for (const [why, over] of [['no pull request yet', {}], ['its pull request is open', { prs: [...PRS(), pr(54, [4])] }], ['that one was closed, the ticket is open', { prs: [...PRS(), pr(54, [4], { state: 'CLOSED' })] }]]) {
    const d = build({ ...over, waits: { 52: wait } });
    assert.deepEqual([of(d, 2).advisedWait?.ref, of(d, 2).advisedWait?.id], ['AB-4', '4'], why);
  }
  const without = [ticket(1), ticket(2), ticket(3)];
  for (const [why, last, prs] of [['done', ticket(4, { state: 'CLOSED' }), [...PRS(), pr(54, [4], { state: 'MERGED' })]], ['closed without a merge', ticket(4, { state: 'CLOSED', stateReason: 'NOT_PLANNED' }), PRS()], ['closed, and split up before that', ticket(4, { state: 'CLOSED', labels: ['epic'] }), PRS()]]) {
    const d = build({ prs, issues: [...without, last], waits: { 52: wait } });
    assert.equal(of(d, 2).advisedWait, undefined, why);
    assert.deepEqual(waitingOf(d).map((x) => x.card.number).sort(), [1, 2], why);
  }
});

test('advice that goes round through a ticket without a pull request is refused, and counts for none when it arises later', () => {
  // AB-4 can't be built before AB-5, and that one not before AB-1, which is in PR 51.
  const after = (n, on) => ticket(n, { body: `**Depends on:** #${on}` });
  const issues = [ticket(1), ticket(2), ticket(3), after(4, 5), after(5, 1)];
  const d = build({ issues, waits: {} });
  const ask = (number, waits = {}) => waitFor({ cards: d.cards, waits, pr: number, target: of(d, 4), reason: 'x' });
  assert.throws(() => ask(51), { message: 'AB-4 already waits for PR #51, so the two would wait for each other.' });
  // Also when the way back goes over another advice: PR 52 waits for AB-4, AB-4 for AB-1, and PR 51 for PR 52.
  assert.throws(() => ask(52, { 51: advice(51, 52) }), { message: 'AB-4 already waits for PR #52, so the two would wait for each other.' });
  assert.doesNotThrow(() => ask(52));

  // The dependency was not there when the lead said it.
  const late = build({ issues, waits: {} });
  const circles = holdWaits(late.cards, { 51: onIssue(51, 4), 52: onIssue(52, 4) });
  assert.deepEqual(circles.map((c) => [c.prs, c.notice]), [[[51], 'The advice to wait goes round: AB-1 (PR #51), AB-4 and AB-5 wait for each other, so they ask for you as usual.']]);
  // PR 51 is in the circle, so its advice counts for nothing. PR 52 waits for one in it, and keeps waiting.
  assert.equal(of(late, 1).advisedWait, undefined);
  assert.equal(of(late, 2).advisedWait.ref, 'AB-4');
});

test('an advice that does not say one thing to wait for is named, and hides nothing', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'waits-'));
  t.after(() => removeTempDir(root));
  await writeWait(root, 'demo', advice(1, 51));
  await writeWait(root, 'demo', step(2));
  await writeWait(root, 'demo', onIssue(3, 4));
  await writeWait(root, 'demo', step(4, { on: 51 }));
  await writeWait(root, 'demo', step(5, { step: 'yes' }));
  await writeWait(root, 'demo', onIssue(6, 0));
  const { waits, notices } = await readWaits(root, 'demo');
  assert.deepEqual(Object.keys(waits), ['1', '2', '3']);
  assert.equal(notices.length, 3);
});

test('how long an advice stands is said in days', () => {
  const now = new Date(2026, 4, 20, 9, 0).getTime();
  const said = (...at) => advisedSinceText(new Date(...at).toISOString(), now);
  assert.deepEqual([said(2026, 4, 20, 0, 5), said(2026, 4, 19, 23, 55), said(2026, 4, 18, 12, 0), said(2025, 11, 31)], ['since today', 'since yesterday', 'since 18 May', 'since 31 December 2025']);
  assert.deepEqual([advisedSinceText(undefined), advisedSinceText('soon')], ['', '']);
});

test('status gives the date of each advice, and names a step that is older than two days', () => {
  const now = Date.parse('2026-01-05T12:00:00Z');
  const status = (waits) => {
    const d = build({ waits });
    return statusText({ name: 'Demo', cards: d.cards, columns: d.columns, now });
  };
  const old = 'Waits for a step of the user for more than two days';
  const text = status({ 51: step(51, { at: '2026-01-03T12:00:00Z' }), 52: step(52) });
  assert.match(text, /PR #51 waits for a step of yours\. First build the new version\. Since 2026-01-03\./);
  assert.match(text, /## Waits for a step of the user for more than two days\. Ask whether it is done; then: node team\.mjs wait <project> <PR number> off\n- AB-2 · Thing 2, AB-3 · Thing 3: PR #52\. First build the new version\. Since 2026-01-01\.\n(?!- )/);
  assert.ok(!status({ 52: step(52, { at: '2026-01-03T12:00:00Z' }) }).includes(old), 'two days is not older than two days');
  // Another kind is never named there, however old.
  assert.ok(!status({ 52: advice(52, 51) }).includes(old));
  assert.match(status({ 52: advice(52, 51) }), /PR #52 waits for AB-1\. Both change the same list\. Since 2026-01-01\./);
});

test('a dependency on another repository leads nowhere, also not to a pull request without a ticket', () => {
  const issues = [ticket(1), ticket(4, { body: '**Depends on:** other/repo#3' })];
  const d = build({ issues, prs: [pr(51, [1]), pull(60, 'Things without a ticket', { headSha: sha })], waits: {} });
  assert.equal(of(d, 4).waitsOn.length, 1);
  assert.deepEqual(holdWaits(d.cards, { 51: onIssue(51, 4), 60: advice(60, 51) }), []);
  assert.equal(of(d, 1).advisedWait.ref, 'AB-4');
});

test('a ticket that has no card any more holds on, as it is not known to be done', () => {
  const rest = [ticket(1), ticket(2), ticket(3)];
  const prs = PRS();
  for (const [why, issues] of [['an epic by its label', [...rest, ticket(4, { labels: ['epic'] })]], ['an epic by its sub-issues', [...rest, ticket(4, { subIssues: [{ repo: 'example/demo', number: 1 }] })]], ['not among the issues at all', rest]]) {
    const d = build({ prs, issues, waits: { 52: onIssue(52, 4) } });
    assert.equal(of(d, 4), undefined, why);
    const { ref, id } = of(d, 2).advisedWait ?? {};
    assert.deepEqual([ref, id], ['AB-4', undefined], why);
    assert.deepEqual(waitingOf(d).map((x) => x.card.number), [1], why);
    assert.match(panel(d, 2), /<p class="advised">AB-4 comes first\. You can still merge/, why);
    assert.match(statusText({ name: 'Demo', ...d }), /Waits for a ticket that is not on the board any more[^\n]*\n[^\n]*PR #52 waits for AB-4\. AB-4 comes first\. Since 2026-01-01\./, why);
  }
  assert.doesNotMatch(statusText({ name: 'Demo', ...build({ waits: { 52: onIssue(52, 4) } }) }), /not on the board any more/);
});

test('a reason without a full stop does not run into what follows it', () => {
  const d = build({ waits: { 52: step(52, { reason: 'First build the new version', at: '2026-01-01T12:00:00.000Z' }) } });
  state.data = d;
  for (const c of d.cards) c.mergeBlocks = [];
  assert.match(panel(d, 2), /<p class="advised">First build the new version\. You can still merge/);
  assert.match(statusText({ name: 'Demo', ...d }), /First build the new version\. Since 2026-01-01\./);
  // Both lists of `status`: not asked yet, and asked all the same for an important finding.
  const fresh = build({ waits: { 52: step(52, { reason: 'Build it first', at: new Date().toISOString() }) } });
  const asks = asked({ review: [{ severity: 'important', title: 'x', status: 'open' }] });
  holdWaits(asks.cards, { 52: step(52, { reason: 'Build it first', at: new Date().toISOString() }) });
  for (const [list, board] of [['Advised to wait, not asked', fresh], ['Waiting for the user', asks]]) {
    const text = statusText({ name: 'Demo', cards: board.cards, columns: board.columns });
    assert.match(text.slice(text.indexOf(list)), /Build it first\. Since /, list);
    assert.doesNotMatch(text, /Build it first Since/, list);
  }
  for (const [said, shown] of [['Is it built?', 'Is it built?'], ['Wait for "the build."', 'Wait for "the build."'], ['Build it (on both.)', 'Build it (on both.)'], ['Build it (both)', 'Build it (both).']]) assert.equal(sentence(said), shown);
});

