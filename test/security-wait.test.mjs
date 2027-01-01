// A ticket with a security review waits in Pre-review until both reports are about the newest commit (D59b). Invented tickets only.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { boardViewHtml } from '../public/board-view.js';
import { securityWaitOf } from '../public/decision.js';
import { buildBoard } from '../src/board.mjs';
import { buildWithReports } from '../src/project.mjs';
import { createRecorder } from '../src/recorder.mjs';
import { startInstructions, statusText } from '../src/team.mjs';
import { turnOf } from '../src/turns.mjs';
import { issue, pull } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

globalThis.document = { addEventListener() {}, getElementById: () => ({ addEventListener() {} }), querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { state } = await import('../public/shared.js');
const { homeHtml } = await import('../public/home.js');
const { ticketHtml } = await import('../public/ticket.js');

const SHA = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const sensitiveBody = '**Sensitive:** yes, sign-in';
const report = (headSha = SHA, more = {}) => ({ headSha, createdAt: '2026-01-02T10:00:00Z', model: 'm', summary: 'Invented.', findings: [], ...more });
const session = (title, more = {}) => ({ id: title, title, isArchived: false, lastActivityAt: 1000, createdAt: 1000, branch: null, ...more });
const ticket = (n, body = '') => issue(n, `T-${n} · Ticket ${n}`, { body });
const pr = (closes = [1], more = {}) => pull(7, 'T-1 · Ticket 1', { closes, headSha: SHA, ...more });
const of = { missing: undefined, old: report(OLD), current: report() };

/** One ticket with its pull request, as the board builds it. */
function board({ sensitive = false, roleOn = false, started = false, review = 'current', security = 'missing', issues, prs, ...more } = {}) {
  return buildBoard({
    repo: 'example/demo',
    issues: issues ?? [ticket(1, sensitive ? sensitiveBody : '')],
    prs: prs ?? [pr()],
    sessions: started ? [session('Security review of PR #7')] : [],
    reports: of[review] ? { 7: of[review] } : {},
    security: of[security] ? { 7: of[security] } : {},
    unreadableSecurity: security === 'unreadable' ? ['7'] : [],
    securityRole: roleOn,
    ...more,
  });
}
const card = (over) => board(over).cards[0];

test('every combination of ticket, role, session and the two reports stands in its column', () => {
  let rows = 0;
  for (const sensitive of [true, false]) for (const roleOn of [true, false]) for (const started of [true, false]) {
    for (const review of ['missing', 'old', 'current']) for (const security of ['missing', 'old', 'current', 'unreadable']) {
      const belongs = roleOn && (sensitive || started || security !== 'missing');
      const expected = review === 'current' && (!belongs || security === 'current') ? 'review' : 'prereview';
      const row = { sensitive, roleOn, started, review, security };
      const c = card(row);
      assert.equal(c.column, expected, JSON.stringify(row));
      assert.equal(Boolean(c.securityReview), belongs, JSON.stringify(row));
      // In Pre-review a ticket with a security review always says what it waits for, and no other ticket does.
      assert.equal(securityWaitOf(c) != null, belongs && expected === 'prereview', JSON.stringify(row));
      rows += 1;
    }
  }
  assert.equal(rows, 96);
});

test('after a new commit the card waits for both reports again', () => {
  const both = { sensitive: true, roleOn: true, review: 'current', security: 'current' };
  assert.equal(card(both).column, 'review');
  const pushed = card({ ...both, prs: [pr([1], { headSha: 'c'.repeat(40) })] });
  assert.equal(pushed.column, 'prereview');
  assert.equal(securityWaitOf(pushed), 'Waiting for the review and the security report');
});

test('a pull request without a ticket waits for a specialist that is on it', () => {
  const loose = { issues: [], prs: [pr([])], roleOn: true };
  assert.equal(card(loose).column, 'review');
  assert.equal(card({ ...loose, started: true }).column, 'prereview');
  assert.equal(card({ ...loose, security: 'old' }).column, 'prereview');
  assert.equal(card({ ...loose, security: 'current' }).column, 'review');
});

test('with the role off nothing waits for what the specialist left, and the panel still shows its report', () => {
  for (const over of [{ security: 'old' }, { security: 'unreadable' }, { started: true }]) {
    const b = board({ sensitive: true, roleOn: false, ...over });
    assert.equal(b.cards[0].column, 'review', JSON.stringify(over));
    assert.equal(securityWaitOf(b.cards[0]), null);
    assert.doesNotMatch(statusText({ name: 'P', ...b }), /waiting for the security report/);
  }
  assert.match(drawn(board({ security: 'old' })).panel, /<h3>Security report<\/h3>.*The PR has new commits since this report/s);
});

test('a bundle is sensitive when one of its tickets is', () => {
  const two = { issues: [ticket(1), ticket(2, sensitiveBody)], prs: [pr([1, 2])] };
  assert.deepEqual(board({ ...two, roleOn: true }).cards.map((c) => c.column), ['prereview', 'prereview']);
  assert.deepEqual(board({ ...two, roleOn: false }).cards.map((c) => c.column), ['review', 'review']);
  assert.deepEqual(board({ ...two, roleOn: true, security: 'current' }).cards.map((c) => c.column), ['review', 'review']);
});

test('the words say which report is in and which is to come', () => {
  const on = { sensitive: true, roleOn: true };
  assert.equal(securityWaitOf(card(on)), 'Review is in, waiting for the security report');
  assert.equal(securityWaitOf(card({ ...on, security: 'old' })), 'Review is in, waiting for the security report');
  assert.equal(securityWaitOf(card({ ...on, review: 'missing', security: 'current' })), 'Security report is in, waiting for the review');
  assert.equal(securityWaitOf(card({ ...on, review: 'old' })), 'Waiting for the review and the security report');
  assert.equal(securityWaitOf(card({ ...on, security: 'unreadable' })), 'Review is in, the security report can’t be read');
  assert.equal(securityWaitOf(card({ ...on, review: 'missing', security: 'unreadable' })), 'Waiting for the review, and the security report can’t be read');
  // A draft is still being built, so nothing waits for a report.
  assert.equal(securityWaitOf(card({ ...on, prs: [pr([1], { isDraft: true })] })), null);
});

test('who has the turn: the security specialist once the reviewer is done', () => {
  const on = { sensitive: true, roleOn: true };
  assert.equal(turnOf(card(on)), 'security');
  assert.equal(turnOf(card({ ...on, review: 'missing' })), 'reviewer');
  assert.equal(turnOf(card({ ...on, review: 'missing', security: 'current' })), 'reviewer');
  assert.equal(turnOf(card({ roleOn: true })), 'you');
  assert.equal(turnOf(card({ ...on, prs: [pr([1], { checks: [{ name: 'build', result: 'FAILURE', url: null }] })] })), 'coder');
  assert.deepEqual([card(on).turn.who, card(on).turn.line], ['security', 'waiting for the security report']);
  const work = (state) => card({ ...on, started: true, atReview: { 7: { security: { state, since: 1, why: null } } } }).turn.line;
  assert.equal(work('working'), 'the security specialist is on it');
  assert.equal(work('stopped'), 'the security specialist has stopped');
});

/** The card on Board and the panel of the first ticket, as the page draws them. */
function drawn(b) {
  const data = { id: 'demo', repo: 'example/demo', briefs: [], ...b };
  const r = { project: 'demo', view: 'board', item: null };
  state.data = data;
  return { board: boardViewHtml(data, r, { folds: { 'board/cards': true } }), panel: ticketHtml(b.cards[0], data, r) };
}

test('the card and the panel say it, above the reviewer’s report', () => {
  const { board: onBoard, panel } = drawn(board({ sensitive: true, roleOn: true }));
  assert.match(onBoard, /<span class="tag later">Review is in, waiting for the security report<\/span>/);
  assert.match(panel, /<h3>Review report<\/h3><p class="tags"><span class="tag later">Review is in, waiting for the security report<\/span><\/p>/);
  // Without a report of the reviewer yet, the panel says it too.
  assert.match(drawn(board({ sensitive: true, roleOn: true, review: 'missing' })).panel, /Waiting for the review and the security report/);
});

test('a bundle says it once, under its group', () => {
  const { board: html } = drawn(board({ roleOn: true, issues: [ticket(1), ticket(2, sensitiveBody)], prs: [pr([1, 2])] }));
  assert.equal(html.split('waiting for the security report').length, 2);
});

test('without a security review the card and the panel say nothing extra', () => {
  for (const over of [{ roleOn: true, review: 'missing' }, { sensitive: true, review: 'missing' }]) {
    const { board: onBoard, panel } = drawn(board(over));
    assert.doesNotMatch(onBoard + panel, /security report|Security report/);
  }
});

test('Home says what the ticket waits for, and who has the turn', () => {
  const home = (over) => homeHtml({ ...board(over), chats: [], briefs: [], plans: [], name: 'P', id: 'demo' }, { project: 'demo', view: 'home' });
  assert.match(home({ sensitive: true, roleOn: true }), /With the security specialist<\/span>.*Review is in, waiting for the security report\./);
  assert.match(home({ review: 'missing' }), /With the reviewer<\/span>.*Waiting for the review\./);
});

test('what comes from an issue or a report stays text', () => {
  const nasty = '<img src=x onerror=alert(1)>';
  const b = board({ sensitive: true, issues: [issue(1, `T-1 · ${nasty}`, { body: `${sensitiveBody}\n${nasty}` })], roleOn: true, reports: { 7: report(SHA, { summary: nasty }) } });
  const { board: onBoard, panel } = drawn(b);
  assert.doesNotMatch(onBoard + panel, /<img/);
});

test('`status` says what a ticket in Pre-review waits for, and where the specialist is', () => {
  const says = (over) => statusText({ name: 'P', ...board({ sensitive: true, roleOn: true, ...over }) });
  const row = (over) => /## Needs a pre-review\n- ([^\n]*)/.exec(says(over))[1];
  assert.match(row({}), /^T-1 · Ticket 1: .*Review is in, waiting for the security report: the security specialist is still to be started \(no session of it found\)\. https:/);
  assert.match(row({ started: true }), /the security specialist has a session, no report yet\./);
  assert.match(row({ security: 'old' }), /the security specialist is to look again\./);
  assert.match(row({ review: 'missing' }), /Waiting for the review and the security report: the security specialist starts after the reviewer\./);
  const work = (w) => row({ started: true, atReview: { 7: { security: w } } });
  assert.match(work({ state: 'working', since: 1 }), /the security specialist is at work\./);
  assert.match(work({ state: 'stopped', why: null }), /the security specialist has stopped, no report yet\./);
  assert.match(work({ state: 'stopped', why: 'it is about an older commit' }), /has stopped, report not taken: it is about an older commit\./);
  assert.match(row({ review: 'missing', security: 'current' }), /Security report is in, waiting for the review\. https:/);
  // It is not asked of the user, and a ticket without a security review gets nothing extra.
  assert.doesNotMatch(says({}), /## Waiting for the user/);
  assert.doesNotMatch(statusText({ name: 'P', ...board({ review: 'missing' }) }), /security/i);
});

test('advised to wait changes nothing: the ticket waits in Pre-review all the same', () => {
  const c = card({ sensitive: true, roleOn: true });
  assert.equal(c.column, 'prereview');
  c.advisedWait = { ref: 'T-9', reason: 'Invented.' };
  assert.match(statusText({ name: 'P', cards: [c], columns: board().columns }), /## Advised to wait[^\n]*\n[^\n]*PR #7 waits for T-9/);
});

test('the board asks the project whether the role is on', async () => {
  const gh = { viewer: 'demo-owner', issues: [ticket(1, sensitiveBody)], prs: [pr()], map: null };
  const local = () => ({ sessions: [], reports: { 7: report() }, security: {}, plans: [], briefs: [] });
  const column = async (roles) => (await buildWithReports({ project: { id: 'demo', repo: 'example/demo', roles }, root: '.', gh, local: local(), take: false })).cards[0].column;
  assert.equal(await column(['security']), 'prereview');
  assert.equal(await column([]), 'review');
});

test('after a fix the security specialist may start beside the reviewer', () => {
  const settings = { roles: { lead: { model: 'claude-opus-5-5', effort: 'high' }, security: { model: 'claude-opus-5-5', effort: 'high', perProject: true } } };
  const go = (c) => startInstructions({ role: 'security', project: { id: 'demo', name: 'Demo', repo: 'example/demo', roles: ['security'] }, settings, target: { card: c }, boardDir: '/board', securityDoc: true });
  assert.throws(() => go(card({ sensitive: true, roleOn: true, review: 'old' })), /looks after the ordinary reviewer/);
  assert.doesNotThrow(() => go(card({ sensitive: true, roleOn: true, review: 'old', security: 'old' })));
});

test('the ticket came into Your review with the later of the two reports', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-wait-'));
  t.after(() => removeTempDir(root));
  const reviews = join(root, 'data', 'demo', 'reviews');
  await mkdir(reviews, { recursive: true });
  const T = Date.parse('2030-01-01T00:00:00Z');
  let now = T;
  const record = createRecorder({ root, projects: async () => [], read: async () => ({}), now: () => now });
  const project = { id: 'demo', repo: 'example/demo' };
  const look = async (over) => {
    const prs = [pr([1], { createdAt: new Date(T + 1000).toISOString() })];
    const issues = [{ ...ticket(1, sensitiveBody), createdAt: new Date(T + 500).toISOString() }];
    await record.look(project, { startedAt: now, cards: board({ sensitive: true, roleOn: true, issues, prs, ...over }).cards, issues, prs });
  };
  const write = async (name, at) => {
    await writeFile(join(reviews, name), '{}');
    await utimes(join(reviews, name), new Date(at), new Date(at));
  };
  now = T + 2000;
  await look({ review: 'missing' });
  await write('7.json', T + 3000);
  now = T + 4000;
  await look({});
  await write('7-security.json', T + 9000);
  now = T + 20000;
  await look({ security: 'current' });
  const file = JSON.parse(await readFile(join(root, 'data', 'demo', 'numbers', 'tickets', '1.json'), 'utf8'));
  const review = file.turns.find((l) => l.column === 'review');
  assert.equal(review.at, new Date(T + 9000).toISOString());
});
