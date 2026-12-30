// A minor finding with a ticket of its own (D95): the rules, what auto-fix does with it, what the pages say, and the command.
// Every project, report and finding here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { applyAutoFix, boardRequest, HELD, OF } from '../src/auto-fix.mjs';
import { buildBoard } from '../src/board.mjs';
import { createAttempt, noteSent, readAttempts, withdrawAttempt } from '../src/auto.mjs';
import { applyOwnTickets, ownTicketChoice, ownTicketRefusal, readOwnTickets, REFUSED, saveOwnTicket } from '../src/own-tickets.mjs';
import { runWatch } from './ports.mjs';
import { startInstructions, statusText } from '../src/team.mjs';
import { board, sleep } from './board-on-fake.mjs';
import { checks, issue as ghIssue, pull as ghPull } from './fake-gh.mjs';
import { issue, pull } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

// Just enough of a page: the modules of the page look for their elements when they load.
const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const at = { listeners: {}, value: '', textContent: '', innerHTML: '', open: false, scrollTop: 0, classList: { toggle() {} }, addEventListener: (type, fn) => (at.listeners[type] ??= []).push(fn), querySelectorAll: () => [], querySelector: () => null, contains: () => false, focus() {}, showModal: () => (at.open = true), close: () => (at.open = false) };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, activeElement: null };
globalThis.ResizeObserver = class { observe() {} };
globalThis.location = { hash: '#/demo/board' };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { boardViewHtml } = await import('../public/board-view.js');
const { ticketHtml } = await import('../public/ticket.js');
const { homeHtml } = await import('../public/home.js');
const { overviewHtml } = await import('../public/overview.js');
const { state } = await import('../public/shared.js');
const { waitingPart } = await import('../src/overview.mjs');

const HEAD = 'a'.repeat(40);
const NEXT = 'b'.repeat(40);
const finding = (severity, title, more = {}) => ({ severity, kind: 'bug', title, plain: 'P', comment: 'C', advice: { do: 'now', because: 'B' }, status: 'open', ...more });
const minor = (title = 'Small', more = {}) => finding('minor', title, more);
const reportOf = (findings, headSha = HEAD) => ({ headSha, createdAt: '2026-01-01T00:00:00Z', summary: 'S', wouldMerge: true, findings });
const record = (more = {}) => ({ pr: 5, headSha: HEAD, ticket: 2, titles: ['Small'], at: '2026-01-02T00:00:00Z', ...more });

/** An invented project: ticket 1 with pull request 5 and its report, ticket 2 open, ticket 3 closed. Gives { cards, card }. */
function boardOf({ findings = [minor()], security = null, records = [], over = {}, fixes = {}, reportHead = null, securityHead = null, body = '', unreadable = false, roleOn = false } = {}) {
  const prs = [pull(5, 'A-1 · One', { closes: [1], headSha: HEAD, ...over })];
  const head = reportHead ?? prs[0].headSha;
  const { cards } = buildBoard({
    repo: 'example/demo', sessions: [], prs, fixes,
    issues: [issue(1, 'A-1 · One', { body }), issue(2, 'A-2 · Small one'), issue(3, 'A-3 · Done', { state: 'CLOSED' })],
    reports: { 5: reportOf(findings, head) }, security: security ? { 5: reportOf(security, securityHead ?? head) } : {}, securityRole: roleOn || Boolean(security) || unreadable, unreadableSecurity: unreadable ? ['5'] : [],
  });
  applyOwnTickets(cards, records.length ? { 5: records } : {});
  return { cards, card: cards.find((c) => c.pr?.number === 5) };
}
const refusal = (made, more = {}) => ownTicketRefusal({ ...made, on: true, ticket: 2, ...more });
const userFix = { pr: 5, headSha: HEAD, status: 'new', requestedAt: '2026-01-01T00:00:00Z', findings: [] };
const boardFix = (more = {}) => ({ ...userFix, by: 'board', attempt: 1, of: OF, findings: [minor()], ...more });
const attempt = (n, headSha, more = {}) => ({ pr: 5, n, of: OF, headSha, requestedAt: '2026-01-01T00:00:00Z', minorOnly: true, request: { findings: [minor()], answers: [] }, ...more });

test('when every rule holds, the command may give the ticket, with or without a request of the board', () => {
  assert.equal(refusal(boardOf()), null);
  assert.equal(refusal(boardOf(), { request: boardFix() }), null);
  assert.equal(refusal(boardOf(), { request: { ...userFix, headSha: NEXT } }), null, 'a request on an older commit says nothing');
  assert.equal(refusal(boardOf(), { ticket: undefined }), null);
});

for (const [rule, made, more, sentence] of [
  ['auto-fix is on', {}, { on: false }, REFUSED.off],
  ['the report is about the newest commit', { reportHead: NEXT }, {}, REFUSED.report],
  ['there is an open minor finding to fix now', { findings: [minor('Small', { advice: { do: 'leave' } }), minor('Gone', { status: 'resolved' })] }, {}, REFUSED.none],
  ['no finding is of the kind security', { findings: [minor(), minor('Other', { kind: 'security' })] }, {}, REFUSED.security],
  ['no finding is without a kind', { findings: [minor('Small', { kind: undefined })] }, {}, REFUSED.security],
  ['no finding comes from the security report', { security: [minor('Safe')] }, {}, REFUSED.securityReport],
  ['the security report can be read', { unreadable: true }, {}, REFUSED.securityReport],
  ['the security report is in, where one belongs', { roleOn: true, body: '**Sensitive:** yes' }, {}, REFUSED.securityWait],
  ['the security report is about the newest commit', { security: [finding('important', 'Big')], securityHead: NEXT }, {}, REFUSED.securityWait],
  ['there is no important finding', { findings: [minor(), finding('important', 'Big')] }, {}, REFUSED.back],
  ['there is no important finding of security', { security: [finding('important', 'Big')] }, {}, REFUSED.back],
  ['there is no conflict', { over: { mergeable: 'CONFLICTING' } }, {}, REFUSED.back],
  ['the user asked nothing on this commit', {}, { request: userFix }, REFUSED.user],
  ['the board’s request was not sent', {}, { request: boardFix({ status: 'sent' }) }, REFUSED.sent],
  ['the ticket is on the board', {}, { ticket: 9 }, REFUSED.ticket],
  ['the ticket is open', {}, { ticket: 3 }, REFUSED.ticket],
  ['the ticket is another one', {}, { ticket: 1 }, REFUSED.itself],
  ['the pull request is not of a small ticket itself', {}, { records: { 4: [record({ pr: 4, ticket: 1 })] } }, REFUSED.chain],
  ['the pull request is not closed', { over: { state: 'CLOSED' } }, {}, REFUSED.closed],
]) {
  test(`the command refuses unless ${rule}`, () => assert.equal(refusal(boardOf(made), more), sentence));
}

test('a card without a number is no ticket: a brief, a pull request without one, or a name nothing has', () => {
  const made = boardOf();
  const cards = [...made.cards, { id: 'brief-x', number: null, column: 'brief' }];
  assert.equal(refusal({ ...made, cards }, { ticket: null }), REFUSED.ticket);
});

test('it also works after the round for minor findings, and after the merge', () => {
  const after = boardOf({ over: { headSha: NEXT } });
  applyAutoFix([after.card], { on: true, attempts: { 5: [attempt(1, HEAD)] } });
  assert.equal(after.card.column, 'review');
  assert.equal(refusal(after), null);
  const merged = boardOf({ over: { state: 'MERGED', mergedAt: '2026-01-03T00:00:00Z' } });
  assert.equal(refusal(merged, { request: boardFix({ status: 'sent' }) }), null);
});

test('after the command the card does not go back, also not on a next commit, and two attempts are left', () => {
  const first = boardOf();
  const made = ownTicketChoice(first.card, 2, { request: boardFix() });
  assert.deepEqual([made.record.titles, made.record.ticket, made.removes], [['Small'], 2, true]);
  for (const over of [{}, { headSha: NEXT }]) {
    const { card } = boardOf({ records: [made.record], over });
    assert.equal(applyAutoFix([card], { on: true, attempts: { 5: [attempt(1, HEAD)] } }).size, 0);
    assert.deepEqual([card.column, card.autoFix, card.autoHeld], ['review', undefined, undefined]);
  }
  const important = boardOf({ records: [made.record], over: { headSha: NEXT }, findings: [minor(), finding('important', 'Big')] });
  const what = applyAutoFix([important.card], { on: true, attempts: { 5: [attempt(1, HEAD)] } }).get(5);
  // The first of two again, in a file of its own.
  assert.deepEqual([what.attempt, what.n], [1, 2]);
  assert.deepEqual(boardRequest(important.card, what).findings.map((f) => f.title), ['Big']);
});

/** What auto-fix makes of a card: its column, which attempt it shows, and why it stays. */
const after = (made, attempts, fixes = {}) => {
  const send = applyAutoFix([made.card], { on: true, attempts: { 5: attempts }, fixes });
  return { column: made.card.column, n: made.card.autoFix?.n, held: made.card.autoHeld, send: send.get(5) };
};

test('only an attempt that nobody got, for findings that all have their own ticket, never happened', () => {
  const records = [record()];
  // Saved without its request: it never happened.
  assert.equal(after(boardOf({ records }), [attempt(1, HEAD)]).n, undefined);
  for (const [why, more] of [
    ['it was sent', { sentAt: '2026-01-01T01:00:00Z' }],
    ['the user withdrew it', { withdrawn: '2026-01-01T01:00:00Z' }],
    ['it asked for an important finding', { request: { findings: [finding('important', 'Small')] } }],
    ['it asked for a finding of security', { request: { findings: [minor('Small', { kind: 'security' })] } }],
    ['it asked for the security report too', { request: { findings: [minor()], securityFindings: [minor('Safe')] } }],
    ['it asked for a conflict too', { request: { findings: [minor()], conflict: { base: 'main' } } }],
    ['one of its findings has no ticket', { request: { findings: [minor(), minor('Other')] } }],
    ['it asked for no finding', { request: { findings: [] } }],
    ['the record is of another commit', { headSha: NEXT }],
  ]) assert.equal(after(boardOf({ records }), [attempt(1, HEAD, more)]).n, 1, why);
});

test('a record written by hand takes no request away and gives no third round', () => {
  const big = boardFix({ findings: [finding('important', 'Big')] });
  const fixes = { 5: big };
  const hand = boardOf({ findings: [finding('important', 'Big')], fixes, records: [record({ titles: ['Big'] })] });
  assert.equal(after(hand, [], fixes).column, 'building');
  assert.equal(hand.card.fix.requestedAt, big.requestedAt);
  const sent = { 5: boardFix({ status: 'sent' }) };
  assert.equal(after(boardOf({ fixes: sent, records: [record()] }), [], sent).column, 'building', 'the coder has it');
  const C = 'c'.repeat(40);
  const two = [attempt(1, HEAD, { sentAt: '2026-01-01T01:00:00Z' }), attempt(2, NEXT, { minorOnly: false, sentAt: '2026-01-01T02:00:00Z' })];
  const third = after(boardOf({ findings: [finding('important', 'Big')], over: { headSha: C }, records: [record()] }), two);
  assert.deepEqual([third.held, third.send], [HELD.twice, undefined]);
});

test('an important finding and one of security go back, also with the title of a finding that has its own ticket', () => {
  const findings = [minor(), finding('important', 'Small'), minor('Small', { kind: 'security' })];
  const { card, cards } = boardOf({ findings, records: [record()] });
  state.data = data(card, cards);
  const panel = ticketHtml(card, state.data, { project: 'demo', view: 'board', item: card.id });
  assert.equal(panel.match(/class="own-ticket"/g).length, 1);
  const what = applyAutoFix([card], { on: true }).get(5);
  assert.deepEqual(boardRequest(card, what).findings.map((f) => [f.severity, f.kind]), [['important', 'bug'], ['minor', 'security']]);
  assert.match(statusText({ name: 'Demo', columns: data(card).columns, cards: boardOf({ findings, records: [record()] }).cards }), /review report is in, 2 open findings\./);
});

test('an attempt keeps that its request was sent', async (t) => {
  // On disk as sent, and not noted in the attempt yet: it counts all the same.
  const sent = { 5: boardFix({ status: 'sent', sentAt: '2026-01-01T01:00:00Z' }) };
  assert.equal(after(boardOf({ over: { headSha: NEXT }, records: [record()] }), [attempt(1, HEAD)], sent).n, 1);
  const root = await mkdtemp(join(tmpdir(), 'own-'));
  t.after(() => removeTempDir(root));
  await createAttempt(root, 'p', attempt(1, HEAD));
  assert.deepEqual(await noteSent(root, 'p', sent), []);
  assert.equal((await readAttempts(root, 'p')).attempts[5][0].sentAt, '2026-01-01T01:00:00Z');
});

test('a withdrawal is written in the newest attempt of the commit, not in one that never happened', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'own-'));
  t.after(() => removeTempDir(root));
  await createAttempt(root, 'p', attempt(1, HEAD));
  await createAttempt(root, 'p', attempt(2, HEAD, { minorOnly: false }));
  await withdrawAttempt(root, 'p', 5, HEAD);
  const { attempts } = await readAttempts(root, 'p');
  assert.deepEqual(attempts[5].map((a) => Boolean(a.withdrawn)), [false, true]);
});

test('a request that the board left on disk after the choice reaches nobody', () => {
  const fixes = { 5: boardFix() };
  const { card } = boardOf({ fixes, records: [record()] });
  assert.equal(card.column, 'building');
  applyAutoFix([card], { on: true, fixes, attempts: { 5: [attempt(1, HEAD)] } });
  assert.deepEqual([card.fix, card.column], [null, 'review']);
});

test('a conflict on the same commit, after the command, gives a new request', () => {
  const { card } = boardOf({ records: [record()], over: { mergeable: 'CONFLICTING' } });
  const what = applyAutoFix([card], { on: true, attempts: { 5: [attempt(1, HEAD)] } }).get(5);
  assert.deepEqual([what.send, what.attempt, what.n], [null, 1, 2]);
  assert.equal(boardRequest(card, what).conflict.base, 'main');
});

test('a file written by hand for an important finding, a finding of security or a question changes nothing', () => {
  const findings = [finding('important', 'Big'), minor('Safe', { kind: 'security' }), finding('question', 'Which?', { kind: 'choice' })];
  const { card } = boardOf({ findings, records: [record({ titles: ['Big', 'Safe', 'Which?'] })] });
  assert.equal(card.ownTickets, undefined);
  const what = applyAutoFix([card], { on: true }).get(5);
  assert.deepEqual(boardRequest(card, what).findings.map((f) => f.title), ['Big', 'Safe']);
  // Nor for a finding of the security report with the same title as one of the reviewer's.
  const safe = boardOf({ findings: [], security: [minor()], records: [record()] });
  assert.equal(applyAutoFix([safe.card], { on: true }).size, 1);
});

test('the records are saved next to each other, and one that can’t be read counts for nothing and is named', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'own-tickets-'));
  t.after(() => removeTempDir(root));
  await saveOwnTicket(root, 'p', record());
  await saveOwnTicket(root, 'p', record({ ticket: 4, at: '2026-01-03T00:00:00Z' }));
  await writeFile(join(root, 'data', 'p', 'own-tickets', `6-${HEAD}.json`), '{"pr":6}');
  await writeFile(join(root, 'data', 'p', 'own-tickets', `7-${HEAD}.json`), '{"pr":7,"ti');
  const { records, notices } = await readOwnTickets(root, 'p');
  assert.deepEqual([Object.keys(records), records[5].map((r) => r.ticket)], [['5'], [2, 4]]);
  assert.deepEqual(notices.map((n) => n.match(/own-tickets\/(\d+)-/)[1]).sort(), ['6', '7']);
});

const data = (card, cards) => ({ id: 'demo', name: 'Demo', repo: 'example/demo', columns: [{ id: 'ready', title: 'Ready', hint: '' }, { id: 'building', title: 'Building', hint: '' }, { id: 'review', title: 'Your review', hint: '' }], cards: cards ?? [card], epics: [], briefs: [], plans: [], chats: [], choices: [], documents: [], requests: [], problems: [], notices: [], docs: [], releases: null, steps: null, specQuestions: 0 });

test('the card, the panel and the row say which findings have their own ticket, and don’t count them as open', () => {
  const findings = [minor(), minor('<i>Other</i>'), minor('Third', { advice: { do: 'leave' } })];
  for (const [titles, line, open] of [
    [['Small'], '1 minor finding has its own ticket, ', '2 minor'],
    [['Small', '<i>Other</i>'], '2 minor findings have their own ticket, ', '1 minor'],
  ]) {
    const { card, cards } = boardOf({ findings, records: [record({ titles })] });
    const d = data(card, cards);
    state.data = d;
    state.projects = [{ id: 'demo', name: 'Demo' }];
    const link = (view) => `${line}<a href="#/demo/${view}/2">#2</a>`;
    const onBoard = boardViewHtml(d, { project: 'demo', view: 'board' }, { folds: { 'board/cards': true } });
    // Under the card and not in it: the card is a link itself.
    assert.ok(onBoard.includes(`</a><p class="own-tickets">${link('board')}.</p></li>`), onBoard);
    assert.match(onBoard, new RegExp(`>${titles.length === 1 ? '2 findings' : '1 finding'}<`));
    const panel = ticketHtml(card, d, { project: 'demo', view: 'board', item: card.id });
    assert.ok(panel.includes(`<p class="own-tickets">${link('board')}`));
    assert.match(panel, /<p class="own-ticket">Own ticket <a href="#\/demo\/board\/2">#2<\/a><\/p>/);
    assert.match(panel, /data-pick="0"/, 'you can still tick it');
    assert.match(panel, /&lt;i&gt;Other/);
    assert.doesNotMatch(panel, /<i>Other/);
    const home = homeHtml(d, { project: 'demo', view: 'home' });
    assert.ok(home.includes(link('home')));
    assert.ok(home.includes(`<span class="muted counts">${open}</span>`), home);
    const overview = overviewHtml({ projects: [waitingPart(d)] });
    assert.ok(overview.includes(link('home')));
  }
});

test('status and the second round of the reviewer name the finding with its ticket', () => {
  const { card, cards } = boardOf({ records: [record()] });
  const text = statusText({ name: 'Demo', cards, columns: data(card).columns });
  assert.match(text, /review report is in, 0 open findings\. 1 minor finding has its own ticket, #2\./);
  const settings = { roles: { lead: { model: 'claude-opus-5-5', effort: 'high' }, reviewer: { model: 'claude-opus-5-5', effort: 'high' } } };
  const told = (earlierReport) => JSON.stringify(startInstructions({ role: 'reviewer', project: { id: 'demo', name: 'Demo', repo: 'example/demo' }, target: { card }, settings, boardDir: '/b', earlierReport, parts: [] }));
  assert.match(told(true), /ticket of their own.*Leave them `open`, with exactly the same `title`.*\\"Small\\" \(#2\)/);
  assert.doesNotMatch(told(false), /ticket of their own/);
});

/* The command and `watch`, on a copy of the board with the stand-in for GitHub. */
const until = async (ask, what) => {
  for (let i = 0; i < 200; i++) {
    const got = await ask();
    if (got) return got;
    await sleep(100);
  }
  throw new Error(`no ${what}`);
};

/** A copy of the board on which auto-fix has asked for the findings of pull request 5. */
async function asked(t, findings) {
  const closes = { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] };
  const b = await board(t, { refreshSeconds: 1, start: { issues: [ghIssue(1), ghIssue(2)], prs: [ghPull(5, { commits: checks('SUCCESS'), closingIssuesReferences: closes })] } });
  const head = '5'.repeat(40);
  await mkdir(join(b.dir, 'data', 'p', 'reviews'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'p', 'reviews', '5.json'), JSON.stringify({ pr: 5, ...reportOf(findings, head) }));
  const run = (...args) => promisify(execFile)(process.execPath, ['team.mjs', ...args], { cwd: b.dir, env: b.env, timeout: 30_000 });
  const fixFile = join(b.dir, 'data', 'p', 'fixes', '5.json');
  const fix = () => readFile(fixFile, 'utf8').then(JSON.parse, () => null);
  await assert.rejects(run('own-ticket', 'p', '5', '2'), (e) => e.stderr.includes(REFUSED.off));
  assert.equal((await b.post('auto-fix', { on: true })).status, 200);
  await until(fix, 'request of the board');
  const [woken] = JSON.parse((await runWatch(['p'], { cwd: b.dir, env: b.env, timeout: 30_000 })).stdout);
  return { b, run, fix, head, woken };
}

test('watch gives no command for a request where it would be refused', async (t) => {
  const { b, run, woken } = await asked(t, [minor('Small', { kind: 'security' })]);
  assert.equal(woken.pr, 5);
  assert.equal(woken.ownTicket, undefined);
  await run('fix-sent', 'p', '5');
  const saved = () => readFile(join(b.dir, 'data', 'p', 'auto-merge', 'fix-5-1.json'), 'utf8').then(JSON.parse);
  await until(async () => (await b.get()) && (await saved()).sentAt, 'note that the attempt was sent');
});

test('watch gives the command, the command takes the request away, and the board asks no more', async (t) => {
  const { b, run, fix, head, woken } = await asked(t, [minor()]);
  assert.equal(woken.ownTicket, 'node team.mjs own-ticket p 5 <ticket>');
  await assert.rejects(run('own-ticket', 'p', '5', '1'), (e) => e.stderr.includes(REFUSED.itself));
  const whole = await readFile(join(b.dir, 'data', 'p', 'fixes', '5.json'), 'utf8');
  await writeFile(join(b.dir, 'data', 'p', 'fixes', '5.json'), whole.slice(0, 20));
  await assert.rejects(run('own-ticket', 'p', '5', '2'), (e) => e.stderr.includes(REFUSED.unread) && e.stderr.includes('fixes/5.json'));
  await writeFile(join(b.dir, 'data', 'p', 'fixes', '5.json'), whole);
  const cut = join(b.dir, 'data', 'p', 'own-tickets', `5-${head}.json`);
  await mkdir(join(b.dir, 'data', 'p', 'own-tickets'));
  await writeFile(cut, '{"pr":5,');
  await assert.rejects(run('own-ticket', 'p', '5', '2'), (e) => e.stderr.includes(REFUSED.unread) && e.stderr.includes(`own-tickets/5-${head}.json`));
  assert.ok((await b.get()).notices.some((n) => n.includes(`own-tickets/5-${head}.json`)), 'the page says it');
  assert.ok((await run('status', 'p')).stdout.includes(`own-tickets/5-${head}.json`), 'status says it');
  await rm(join(b.dir, 'data', 'p', 'own-tickets'), { recursive: true });
  assert.ok(await fix(), 'a refused command changes nothing');
  await assert.rejects(readdir(join(b.dir, 'data', 'p', 'own-tickets')), { code: 'ENOENT' });
  const switches = await readdir(join(b.dir, 'data', 'p', 'auto-merge'));
  assert.match((await run('own-ticket', 'p', '5', '2')).stdout, /1 minor finding of PR #5 has ticket #2 now\. The board’s request is gone\./);
  assert.deepEqual(await readdir(join(b.dir, 'data', 'p', 'own-tickets')), [`5-${head}.json`]);
  assert.equal(await fix(), null);
  assert.deepEqual(await readdir(join(b.dir, 'data', 'p', 'auto-merge')), switches);
  await sleep(2500);
  assert.equal(await fix(), null, 'the request does not come again');
  const shown = (await b.get()).cards.find((c) => c.pr?.number === 5);
  assert.deepEqual([shown.column, shown.ownTickets], ['review', { Small: 2 }]);
  // A conflict on the same commit goes back after all, in a file with the next number.
  await b.fake.set({ prs: [{ ...b.fake.state.prs[0], mergeable: 'CONFLICTING', updatedAt: new Date().toISOString() }] });
  const again = await until(fix, 'request for the conflict');
  assert.deepEqual([again.attempt, again.conflict.base], [1, 'main']);
  assert.deepEqual((await readdir(join(b.dir, 'data', 'p', 'auto-merge'))).filter((n) => n.startsWith('fix-')).sort(), ['fix-5-1.json', 'fix-5-2.json']);
});
