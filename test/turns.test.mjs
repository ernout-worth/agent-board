// Whose turn a ticket is, on cards the board itself makes from invented data.
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { briefTurnHtml, leadsBrief, waitingOf } from '../public/decision.js';
import { countOf } from '../public/overview.js';
import { buildBoard } from '../src/board.mjs';
import { waitingPart } from '../src/overview.mjs';
import { statusText } from '../src/team.mjs';
import { turnOf } from '../src/turns.mjs';
import { issue, demoProject, pull } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

const card = ({ of = {}, pr = null, report = null, fix = null } = {}) =>
  buildBoard({ repo: 'example/demo', issues: [issue(1, 'T-1 · One', of)], prs: pr ? [pr] : [], sessions: [], reports: report ? { 7: report } : {}, fixes: fix ? { 7: fix } : {} }).cards[0];
const pr = (over) => pull(7, 'T-1 · One', { closes: [1], ...over });
const report = { headSha: 'a'.repeat(40), findings: [] };

test('every column has its turn', () => {
  const cases = [
    [card({ of: { labels: ['brief'] } }), 'brief', null],
    [card(), 'ready', null],
    [card({ of: { labels: ['building'] } }), 'building', 'coder'],
    [card({ pr: pr() }), 'prereview', 'reviewer'],
    [card({ pr: pr(), report }), 'review', 'you'],
    [card({ of: { state: 'CLOSED' } }), 'done', null],
  ];
  for (const [c, column, turn] of cases) assert.deepEqual([c.column, turnOf(c)], [column, turn]);
});

test('before the review a failing check is for the coder', () => {
  const failing = card({ pr: pr({ checks: [{ name: 'build', result: 'FAILURE', url: null }] }) });
  assert.deepEqual([failing.column, turnOf(failing)], ['prereview', 'coder']);
  const running = card({ pr: pr({ checks: [{ name: 'build', result: 'PENDING', url: null }] }) });
  assert.equal(turnOf(running), 'reviewer');
});

test('a fix that was asked for is for the coder; "My review is done" leaves it with you', () => {
  const asked = card({ pr: pr(), report, fix: { headSha: 'a'.repeat(40), status: 'new' } });
  assert.deepEqual([asked.column, turnOf(asked)], ['building', 'coder']);
  assert.equal(turnOf(card({ pr: pr(), report, fix: { kind: 'reviewed', headSha: 'a'.repeat(40) } })), 'you');
});

/* ---------- briefs ---------- */
const NOW = Date.parse('2030-06-10T12:00:00Z');
const ago = (hours) => NOW - hours * 3600e3;
const WRITTEN = '## Why\n\nBecause.\n';
const ASKS = `${WRITTEN}\n## Open questions\n\n- How long?\n- Who pays?\n`;
const brief = (over = {}) => ({ slug: 'returns', name: 'Returns', status: 'draft', epic: null, body: WRITTEN, path: 'x', updatedAt: '2030-06-01T00:00:00Z', ...over });
const session = (title, over = {}) => ({ id: title, title, isArchived: false, lastActivityAt: ago(1), branch: null, ...over });
const designer = session('Design: Returns');
const architect = session('Plan: Returns');
const answered = (...questions) => ({ returns: questions.map((question) => ({ question, status: 'new', at: '2030-06-09T00:00:00Z' })) });
const built = (b, over = {}) => buildBoard({ repo: 'example/demo', issues: [], prs: [], sessions: [], reports: {}, briefs: [b], now: NOW, ...over }).cards[0];
const turnAt = (b, over) => {
  const c = built(b, over);
  assert.equal(turnOf(c), c.turn.who);
  return [c.turn.who, c.turn.line];
};

test('1: a draft with a question you have not answered is yours, also while a session is on it', () => {
  assert.deepEqual(turnAt(brief({ body: ASKS }), { sessions: [designer] }), ['you', '2 open questions']);
  assert.deepEqual(turnAt(brief({ body: ASKS }), { answers: answered('How long?') }), ['you', '1 open question']);
  assert.equal(built(brief({ body: ASKS })).turn.since, '2030-06-01T00:00:00.000Z');
});

test('2: a session for the brief comes before what the brief says', () => {
  assert.deepEqual(turnAt(brief(), { sessions: [designer] }), ['designer', 'Drawing the screens']);
  assert.deepEqual(turnAt(brief({ status: 'approved' }), { sessions: [architect] }), ['architect', 'Writing the plan and the tickets']);
  assert.deepEqual(turnAt(brief({ body: ASKS }), { sessions: [designer], answers: answered('How long?', 'Who pays?') }), ['designer', 'Drawing the screens']);
  assert.equal(built(brief(), { sessions: [designer] }).turn.since, new Date(designer.lastActivityAt).toISOString());
  // The newest of two; a session for another brief or of another role is not one.
  assert.equal(turnAt(brief(), { sessions: [session('Design: Returns', { lastActivityAt: ago(5) }), architect] })[0], 'architect');
  for (const other of ['Design: Returns by post', 'Security plan: Returns', 'Review of PR #7', 'Returns']) assert.equal(turnAt(brief(), { sessions: [session(other)] })[0], 'you', other);
});

test('2: a session keeps a brief for a day: just under counts, just over does not', () => {
  const at = (hoursAgo, b = brief()) => turnAt(b, { sessions: [session('Design: Returns', { lastActivityAt: ago(hoursAgo) })] });
  assert.deepEqual(at(23.99), ['designer', 'Drawing the screens']);
  assert.deepEqual(at(24.01), ['you', 'ready for your approval']);
  assert.deepEqual(at(72, brief({ status: 'approved' })), ['lead', 'approved, the architect has not started']);
});

test('2: a session whose last activity is not known keeps no brief', () => {
  for (const lastActivityAt of [0, undefined]) assert.equal(turnAt(brief(), { sessions: [session('Design: Returns', { lastActivityAt })] })[0], 'you', String(lastActivityAt));
});

test('after a quiet day the brief is back on Home, the overview and in the status', () => {
  const b = brief();
  const { cards, columns } = buildBoard({ repo: 'example/demo', issues: [], prs: [], sessions: [session('Design: Returns', { lastActivityAt: ago(25) })], reports: {}, briefs: [b], now: NOW });
  const d = { cards, briefs: [b], chats: [] };
  assert.equal(waitingOf(d).length, 1);
  assert.equal(countOf(waitingPart(d)), 1);
  assert.match(statusText({ name: 'Demo', cards, columns, briefs: [b] }), /Waiting for the user\n- Returns/);
  assert.equal(briefTurnHtml(cards[0]), '<span class="tag waits">Ready for your approval</span>');
});

test('an archived session counts as no session', () => {
  assert.deepEqual(turnAt(brief(), { sessions: [{ ...designer, isArchived: true }] }), ['you', 'ready for your approval']);
});

test('3 to 6: what the state of the brief tells', () => {
  const working = built(brief({ body: ASKS }), { answers: answered('How long?', 'Who pays?') }).turn;
  assert.deepEqual([working.who, working.line, working.since], ['lead', 'working in your answers', '2030-06-09T00:00:00.000Z']);
  // An answer the lead has handled is in the brief already.
  assert.deepEqual(turnAt(brief(), { answers: { returns: [{ question: 'Gone?', status: 'done' }] } }), ['you', 'ready for your approval']);
  assert.deepEqual(turnAt(brief({ status: 'approved' })), ['lead', 'approved, the architect has not started']);
  assert.deepEqual(turnAt(brief(), { approvals: { returns: { status: 'new', at: '2030-06-09T00:00:00Z' } } }), ['lead', 'approved, the architect has not started']);
  assert.deepEqual(turnAt(brief({ status: 'approved' }), { plans: [{ slug: 'returns' }] }), ['lead', 'the plan is written, the tickets are not placed yet']);
  assert.deepEqual(turnAt(brief({ body: '' })), ['lead', 'nothing is worked out yet']);
});

test('sessions that could not be read give "not known", never "nobody"', () => {
  for (const b of [brief(), brief({ status: 'approved' })]) {
    const t = built(b, { found: false }).turn;
    assert.deepEqual([t.who, t.unknown], [null, true]);
    assert.match(t.line, /^Not known who is on it/);
  }
  // A question is yours whatever the sessions say.
  assert.deepEqual(turnAt(brief({ body: ASKS }), { found: false }), ['you', '2 open questions']);
  const ready = buildBoard({ repo: 'example/demo', issues: [issue(1, 'T-1 · One')], prs: [], sessions: [], reports: {}, found: false }).cards[0];
  assert.equal(ready.turn.unknown, true);
});

test('every card of a ticket has its turn, the line and since when', () => {
  assert.deepEqual(card().turn, { who: null, line: 'nobody has started it', since: null });
  const building = card({ pr: pr(), report, fix: { headSha: 'a'.repeat(40), status: 'new', requestedAt: '2030-06-09T00:00:00Z' } }).turn;
  assert.deepEqual(building, { who: 'coder', line: 'a fix was asked for', since: '2030-06-09T00:00:00.000Z' });
  const review = card({ pr: pr(), report: { ...report, createdAt: '2030-06-08T00:00:00Z' } }).turn;
  assert.deepEqual(review, { who: 'you', line: 'the review report is in', since: '2030-06-08T00:00:00.000Z' });
});

test('"Waiting for you" follows the turn, on the project and on the overview', () => {
  const page = (sessions) => ({ cards: buildBoard({ repo: 'example/demo', issues: [], prs: [], sessions, reports: {}, briefs: [brief()], now: NOW }).cards, briefs: [brief()], chats: [] });
  const drawing = page([designer]);
  assert.deepEqual(waitingOf(drawing), []);
  assert.equal(countOf(waitingPart(drawing)), 0);
  assert.equal(leadsBrief(drawing, drawing.cards[0]).slug, 'returns');
  const archived = page([{ ...designer, isArchived: true }]);
  assert.deepEqual(waitingOf(archived).map((x) => x.card.id), ['brief-returns']);
  assert.equal(countOf(waitingPart(archived)), 1);
});

test('when the board does not know who is on it, the brief says whether it waits for you', () => {
  const page = (b) => ({ cards: [built(b, { found: false })], briefs: [b], chats: [] });
  assert.equal(waitingOf(page(brief())).length, 1);
  assert.equal(waitingOf(page(brief({ status: 'approved' }))).length, 0);
});

test('the status says who is on a brief, so nobody starts a second one', () => {
  const b = brief({ status: 'approved' });
  const { cards, columns } = buildBoard({ repo: 'example/demo', issues: [], prs: [], sessions: [architect], reports: {}, briefs: [b], now: NOW });
  const text = statusText({ name: 'Demo', cards, columns, briefs: [b] });
  assert.match(text, /Returns: with the architect: writing the plan and the tickets/);
  assert.doesNotMatch(text, /the architect can start/);
  // A draft with the designer is not waiting for the user.
  const drawn = buildBoard({ repo: 'example/demo', issues: [], prs: [], sessions: [designer], reports: {}, briefs: [brief()], now: NOW });
  const other = statusText({ name: 'Demo', cards: drawn.cards, columns: drawn.columns, briefs: [brief()] });
  assert.doesNotMatch(other, /Waiting for the user/);
  assert.match(other, /Returns: with the designer: drawing the screens/);
});

test('Board marks a brief with its turn', () => {
  assert.match(briefTurnHtml(built(brief())), /<span class="tag waits">Ready for your approval<\/span>/);
  assert.equal(briefTurnHtml(built(brief(), { sessions: [designer] })), '<span class="tag turn">With the designer</span>');
});

test('Home says who a brief under "With the team" is with', async () => {
  globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, querySelector: () => null };
  globalThis.localStorage = { getItem: () => null };
  globalThis.location = { hash: '' };
  globalThis.window = globalThis;
  const { homeHtml } = await import('../public/home.js');
  const b = brief({ status: 'approved' });
  const d = { id: 'demo', name: 'Demo', repo: 'example/demo', cards: [built(b, { sessions: [architect] })], briefs: [{ ...b, files: [] }], epics: [], plans: [], chats: [], choices: [], requests: [], problems: [], notices: [], docs: [], columns: [] };
  assert.match(homeHtml(d, { project: 'demo', view: 'home' }), /With the architect<\/span><div class="turn-what"><a href="#\/demo\/home\/brief-returns"><span class="key">Brief<\/span> Returns<\/a><span class="muted">Writing the plan and the tickets\.</);
});

test('the demo has a brief with the designer, one with the architect and one that waits for you', () => {
  const demo = demoProject();
  const gh = demo.github();
  const { cards } = buildBoard({ repo: 'example/demo', issues: gh.issues, prs: gh.prs, sessions: demo.sessions(), reports: demo.reports(), briefs: demo.briefs(), plans: demo.plans() });
  const briefs = cards.filter((c) => c.brief);
  assert.deepEqual(briefs.map((c) => [c.name, c.turn.who]), [['Returns', 'you'], ['Gift wrapping', 'designer'], ['Stock alerts', 'architect'], ['Gift cards', 'you']]);
  assert.deepEqual(waitingOf({ cards: briefs, briefs: demo.briefs(), chats: [] }).map((x) => x.card.name), ['Returns', 'Gift cards']);
});

test('only the server\'s own readings decide whether the sessions were read', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'turn-'));
  const was = process.env.AGENT_BOARD_SESSIONS;
  process.env.AGENT_BOARD_SESSIONS = dir;
  try {
    const { readSessions } = await import('../src/local.mjs?turns');
    assert.equal((await readSessions('/work/demo')).found, false);
    await writeFile(join(dir, 'local_bad.json'), '{ not json');
    assert.equal((await readSessions('/work/demo')).found, false);
    await writeFile(join(dir, 'local_ok.json'), JSON.stringify({ sessionId: 'local_ok', title: 'Plan: Returns', cwd: '/work/demo' }));
    assert.equal((await readSessions('/work/demo')).found, true);
  } finally {
    if (was === undefined) delete process.env.AGENT_BOARD_SESSIONS;
    else process.env.AGENT_BOARD_SESSIONS = was;
    await removeTempDir(dir);
  }
});
