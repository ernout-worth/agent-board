// Whether the board may merge a pull request by itself, and why not (D76). It merges nothing yet: this is only what it says.
// Every project, report and finding here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { autoMergeBlocks, mainBlock, mayMerge, mergeBlocks } from '../src/actions.mjs';
import { stateOf } from '../src/agents.mjs';
import { applyAutoFix, HELD } from '../src/auto-fix.mjs';
import { buildBoard, changesDependency, columnFor, securityBelongs, sensitiveSays, ticketSays } from '../src/board.mjs';
import { createSensitive, remember } from '../src/auto.mjs';
import { readMerging, setAutoMerge } from '../src/merge-facts.mjs';
import { readRemembered, saidByTickets } from '../src/project.mjs';
import { holdWaits } from '../src/waits.mjs';
import { releasesOf } from '../src/releases.mjs';
import { statusText } from '../src/team.mjs';
import { board as server, click, later, report as saveReport } from './board-on-fake.mjs';
import { demoProject, issue as anyIssue, pull, session as anySession } from './demo.mjs';
import { checks, issue as anyGhIssue, pull as ghPull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';
import './no-github.mjs';
import { RECORD } from '../src/auto.mjs';
import { ownRecord } from '../src/own-record.mjs';

globalThis.document = { addEventListener() {}, getElementById: () => ({ addEventListener() {} }), querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { boardViewHtml } = await import('../public/board-view.js');
const { ticketHtml } = await import('../public/ticket.js');
const { state } = await import('../public/shared.js');

/** A ticket that says it is not sensitive, unless its text says something about that itself. */
const said = (body = '') => (/sensitive/i.test(body) ? body : `${body}\n**Sensitive:** no`);
const issue = (n, title, over = {}) => anyIssue(n, title, { ...over, body: said(over.body) });
const ghIssue = (n, over = {}) => anyGhIssue(n, { ...over, body: said(over.body) });
/** A session that is quiet: its last turn has ended. */
const session = (id, title, over = {}) => { const s = anySession(id, title, over); return { work: { turnEdgeAt: s.lastActivityAt, userAt: s.lastActivityAt - 5000 }, ...s }; };

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const finding = (severity, title = 'The date has no year', more = {}) => ({
  severity, kind: 'bug', title, plain: 'An order of last year reads like one of now.', ifLeft: 'Someone can be misled.', why: 'It is not clear.', comment: 'Show the year.', status: 'open',
  advice: { do: severity === 'important' ? 'now' : 'leave', because: 'It is one line.' }, ...more,
});
const question = (more = {}) => finding('question', 'How long is it kept?', { kind: 'choice', options: [{ text: 'A week', then: 'Nothing changes.', asks: 'nothing', advice: true }, { text: 'A month', then: 'The coder changes it.', asks: 'fix' }], ...more });
/** A complete report of the reviewer, that would merge. */
const reviewed = (more = {}) => ({
  pr: 5, headSha: HEAD, model: 'm', createdAt: '2026-01-02T10:00:00Z', summary: 'It works.', conventions: 'Nothing applied.', checked: [], wouldMerge: true, part: 'Shop',
  about: ['A customer sees the date.', 'This belongs to the shop.'], verdictLine: 'It does what the ticket asks.', findings: [], ...more,
});
/** A complete report of the security specialist. */
const secured = (more = {}) => ({ pr: 5, headSha: HEAD, model: 'm', createdAt: '2026-01-02T11:00:00Z', summary: 'Nothing found.', checked: [], findings: [], ...more });
const REVIEWER = session('r', 'Review of PR #5');
const SPECIALIST = session('s', 'Security review of PR #5');

// As in the demo: the board took the reports of each pull request whose reviewer or specialist is among the sessions.
const { prove } = demoProject();
/** The board of one ticket with one pull request that may merge by itself, but for what `over` changes. */
const boardOf = ({ pr = {}, body = '', report = reviewed(), security = null, roleOn = false, sessions = [REVIEWER], issues = null, prs = null, ...more } = {}) => {
  const board = buildBoard({
    repo: 'example/demo', issues: issues ?? [issue(1, 'A-1 · One', { body })], prs: prs ?? [pull(5, 'A-1 · One', { closes: [1], headSha: HEAD, ...pr })], sessions,
    reports: report ? { 5: report } : {}, security: security ? { 5: security } : {}, securityRole: roleOn, ...more,
  });
  prove(board.cards);
  return board;
};
const cardOf = (over) => boardOf(over).cards.find((c) => c.pr?.number === 5);
/** What a project on "Ordinary tickets" gives, with nothing remembered. */
const ORDINARY = { position: 'ordinary', rulesSeen: [], own: false, specialist: false };
/** What stops it: `over` changes the board, `given` is what `autoMergeBlocks` gets next to the card. */
function blocksOf(over = {}, given = {}) {
  const { cards } = boardOf(over);
  return autoMergeBlocks(cards.find((c) => c.pr?.number === 5), { cards, ...ORDINARY, ...given });
}
const ids = (blocks) => blocks.map((b) => b.id);
const attempt = (headSha, more = {}) => ({ pr: 5, n: 1, of: 2, headSha, requestedAt: '2026-01-01T00:00:00Z', minorOnly: false, request: { findings: [{ title: 'Asked' }], answers: [] }, ...more });
const run = (result) => ({ name: 'build', result });
const userFix = { pr: 5, headSha: HEAD, status: 'new', requestedAt: '2026-01-03T00:00:00Z', findings: [] };

test('a pull request with everything in order may merge by itself', () => {
  assert.deepEqual(blocksOf(), []);
  assert.deepEqual(blocksOf({ roleOn: true }), []);
  assert.deepEqual(blocksOf({ roleOn: true, security: secured(), sessions: [REVIEWER, SPECIALIST] }), []);
});

const TWO = { issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two', { body: '**Sensitive:** yes' })] };
/** A session in the middle of a turn. */
const busy = (id, title) => session(id, title, { lastActivityAt: Date.now(), work: { turnEdgeAt: Date.now() - 9000, userAt: Date.now() - 5000 } });
const ALONE = [
  // What holds the button.
  ['merged', 'The PR is already merged.', { pr: { state: 'MERGED' } }],
  ['closed', 'The PR is closed.', { pr: { state: 'CLOSED' } }],
  ['draft', 'The PR is still a draft.', { pr: { isDraft: true } }],
  ['no-report', 'There is no review report yet.', { report: null }],
  ['old-report', 'The report is about an older commit. The newest one needs a review first.', { report: reviewed({ headSha: OLD }) }],
  ['checks-fail', 'A check fails.', { pr: { checks: [run('FAILURE')] } }],
  ['checks-running', 'The checks are still running. The board can’t tell since when.', { pr: { checks: [run('IN_PROGRESS')] } }],
  ['no-checks', 'No checks ran on this PR.', { pr: { checks: [] } }],
  ['checks-skipped', 'None of its checks ran.', { pr: { checks: [run('SKIPPED'), { name: 'lint', result: 'NEUTRAL' }] } }],
  ['conflict', 'The PR conflicts with the branch it goes into.', { pr: { mergeable: 'CONFLICTING' } }],
  ['fix', 'A fix was asked for on this commit.', { fixes: { 5: userFix } }],
  // What holds only the board.
  ['conflict-unknown', "GitHub hasn't said yet whether it conflicts.", { pr: { mergeable: 'UNKNOWN' } }],
  ['incomplete', 'The review report is not complete.', { report: reviewed({ conventions: '' }) }],
  ['no-verdict', 'The report has no verdict.', { report: reviewed({ wouldMerge: undefined }) }],
  ['verdict', 'The reviewer would not merge it yet.', { report: reviewed({ wouldMerge: false }) }],
  ['important', 'An important finding is still open.', { report: reviewed({ findings: [finding('important')] }) }],
  ['question', 'The report asks you a question. Merge it yourself once you have answered.', { report: reviewed({ findings: [question()] }) }],
  ['security-report', 'Waits for the security report.', { roleOn: true, pr: { files: ['package.json'] } }],
  ['security-important', 'Security: 1 important finding is still open.', { roleOn: true, security: secured({ findings: [finding('important')] }), sessions: [REVIEWER, SPECIALIST] }],
  ['security-question', 'The security report asks you a question. Merge it yourself once you have answered.', { roleOn: true, security: secured({ findings: [question()] }), sessions: [REVIEWER, SPECIALIST] }],
  ['reviewer', "The board didn't take this report from a reviewer itself, so you decide.", { sessions: [] }],
  ['security-writer', "The board didn't take this report from the security specialist itself, so you decide.", { roleOn: true, security: secured() }],
  ['queue', 'GitHub merges into this branch from a queue. Merge it yourself.', { pr: { mergeQueue: true } }],
  ['queue', 'GitHub merges into this branch from a queue. Merge it yourself.', { pr: { mergeQueue: undefined } }],
  ['branch', 'It goes into next, not into the main branch.', { pr: { baseRefName: 'next', intoMain: false } }],
  ['branch', 'It goes into main, not into the main branch.', { pr: { intoMain: undefined } }],
  ['no-ticket', "This pull request has no ticket, so the board can't tell whether it is sensitive.", { issues: [], prs: [pull(5, 'Loose work', { headSha: HEAD })] }],
  ['sensitive', 'The ticket is sensitive, and auto-merge is on “Ordinary tickets”.', { body: '**Sensitive:** yes, sign-in' }],
  ['sensitive', 'The ticket is sensitive, and auto-merge is on “Ordinary tickets”.', {}, { sensitiveSeen: [1] }],
  ['sensitive-unsaid', "The ticket doesn't clearly say whether it is sensitive.", { body: 'Not a word about sensitive work.' }],
  ['sensitive-unsaid', "The ticket doesn't clearly say whether it is sensitive.", { body: '**Sensitive:** maybe' }],
  ['title', "Its title and the tickets it closes don't agree.", { ...TWO, prs: [pull(5, 'A-2 · Two', { closes: [1], headSha: HEAD })] }],
  ['title', "Its title and the tickets it closes don't agree.", { ...TWO, prs: [pull(5, 'A-2 Two', { closes: [1], headSha: HEAD })] }],
  ['title', "Its title and the tickets it closes don't agree.", { ...TWO, prs: [pull(5, 'A-1, A-2, A-3, A-4, A-5, A-6 · Six', { closes: [1], headSha: HEAD })] }],
  // The board has no ticket with this key.
  ['title', "Its title and the tickets it closes don't agree.", { prs: [pull(5, 'B-9 · Other', { closes: [1], headSha: HEAD })] }],
  ['ticket-unknown', "It closes a ticket that the board doesn't know.", { pr: { closes: [1, 99] } }],
  ['ticket-unknown', "It closes a ticket that the board doesn't know.", { pr: { closesElsewhere: true } }],
  ['ticket-unknown', "It closes a ticket that the board doesn't know.", { pr: { closesElsewhere: undefined } }],
  ['reviewer-busy', 'A reviewer is still looking at it.', { sessions: [REVIEWER, busy('r2', 'Review of PR #5')] }],
  ['security-busy', 'The security specialist is still looking at it.', { roleOn: true, security: secured(), sessions: [REVIEWER, busy('s', 'Security review of PR #5')] }],
  ['goes-back', 'It goes back to the coder first.', {}, { goesBack: true }],
  ['paused', 'The project is on pause: the board merges nothing until Play.', {}, { pause: { paused: true } }],
  ['withdrawn', "You withdrew the board's request on this commit, so this one is yours to merge.", {}, { attempts: [attempt(HEAD, { withdrawn: '2026-01-02T00:00:00Z' })] }],
  ['reviewed', 'You said your own review is done. The lead reads your comments first.', { fixes: { 5: { ...userFix, kind: 'reviewed' } } }],
  ['waits', 'Waits on A-3: merge that first.', { issues: [issue(1, 'A-1 · One', { body: '**Depends on:** #3' }), issue(3, 'A-3 · Three')] }],
  ['closes', "It doesn't say Closes #1, so the ticket stays open after the merge.", { pr: { closes: [] } }],
  ['build', 'This is a build: it rolls out.', { pr: { body: `Text.\n\nBuilt from: ${HEAD}` } }],
  ['build', 'This is a build: it rolls out.', { pr: { body: '- **Built from:** the newest commit' } }],
  ['environment', 'It changes the path of Production: that rolls out.', { pr: { files: ['src/a.ts', 'deploy/production/values.yaml'] } }, { environments: [{ name: 'Test', path: 'deploy/test' }, { name: 'Production', path: 'deploy/production/' }, { name: 'Laptop', path: null }] }],
  ['checks', 'It changes .github/, where the checks are.', { pr: { files: ['src/a.ts', '.github/workflows/test.yml'] } }],
  ['files', "The board can't see all files of this pull request.", { pr: { filesComplete: false } }],
  ['files', "The board can't see all files of this pull request.", { pr: { filesComplete: undefined } }],
  // GitHub does not say where a moved file came from: it can be .github/.
  ['files', "The board can't see all files of this pull request.", { pr: { filesMoved: true } }],
  ['ticket-closed', 'Its ticket is closed already.', { issues: [issue(1, 'A-1 · One', { state: 'CLOSED', stateReason: 'NOT_PLANNED' })] }],
  ['not-taken', 'There is another report that the board did not take.', { atReview: { 5: { review: { state: 'stopped', why: 'it is not complete' } } } }],
  ['not-taken', 'There is another report that the board did not take.', { roleOn: true, security: secured(), sessions: [REVIEWER, SPECIALIST], atReview: { 5: { security: { state: 'stopped', why: 'it is not complete' } } } }],
  ['advised', 'The advice to wait goes round.', {}, { round: true }],
  ['unread', "The board can't read everything it needs to decide this.", { pr: { restComplete: false } }],
  ['tried', 'The board tried at 2 Jan, 12:05: GitHub did not merge it: invented.', {}, { tried: { at: new Date(2026, 0, 2, 12, 5).toISOString(), result: 'refused', reason: 'GitHub did not merge it: invented.' } }],
  ['tried', 'The board started to merge it at 2 Jan, 12:05 and does not know yet how that ended.', {}, { tried: { at: new Date(2026, 0, 2, 12, 5).toISOString(), result: 'merging' } }],
  ['again', 'It tries again.', {}, { again: 'It tries again.' }],
  ['unread', "The board can't read everything it needs to decide this.", {}, { unread: true }],
];
for (const [id, text, over, given] of ALONE) test(`it is held, and says why: ${id} · ${text}`, () => assert.deepEqual(blocksOf(over, given), [{ id, text }]));

test('a session of a reviewer that has been quiet for a while no longer holds it', () => {
  const now = Date.now();
  const { cards } = boardOf({ sessions: [REVIEWER, busy('r2', 'Review of PR #5')] });
  assert.deepEqual(ids(autoMergeBlocks(cards[0], { cards, ...ORDINARY, now })), ['reviewer-busy']);
  assert.deepEqual(autoMergeBlocks(cards[0], { cards, ...ORDINARY, now: now + 31 * 60_000 }), []);
});

test('a reviewer or specialist who is silent for 20 minutes in one long step still holds it, also when Team says "Quiet"', () => {
  const now = Date.now() + 20 * 60_000;
  for (const [id, over] of [
    ['reviewer-busy', { sessions: [REVIEWER, busy('r2', 'Review of PR #5')] }],
    ['security-busy', { roleOn: true, security: secured(), sessions: [REVIEWER, busy('s', 'Security review of PR #5')] }],
  ]) {
    const { cards } = boardOf(over);
    assert.deepEqual(ids(autoMergeBlocks(cards[0], { cards, ...ORDINARY, now })), [id]);
    // The page counts by another rule (AB-123), and that one never decides about a merge.
    const [, silent] = over.sessions;
    assert.equal(stateOf({ ...silent, lastTurn: null }, [{ ...cards[0], column: 'prereview' }], now), 'quiet');
  }
});

test('one check that passed is enough next to skipped ones, and the button takes skipped ones alone', () => {
  assert.deepEqual(blocksOf({ pr: { checks: [run('SKIPPED'), { name: 'test', result: 'SUCCESS' }] } }), []);
  const card = cardOf({ pr: { checks: [run('SKIPPED')] } });
  assert.deepEqual(mergeBlocks(card.pr, card.report, card.fix), []);
});

test('a yes in any notation makes a ticket sensitive, and only the line of the team says that it is not', () => {
  const says = (body) => sensitiveSays({ body });
  for (const yes of ['**Sensitive:** yes', '**Sensitive**: yes', 'Sensitive: yes', '**Sensitive: yes**', '**Sensitive:** **yes**', '1. **Sensitive:** yes', '- [x] Sensitive: yes', '> **Sensitive:** yes', '## Sensitive: Yes, sign-in', '<b>Sensitive:</b> yes', '__Sensitive__: `yes`', '**Sensitive:** no\r\n**Sensitive**: yes']) assert.equal(says(yes), 'yes', yes);
  for (const no of ['**Sensitive:** no', 'Text.\r\n**Sensitive:** no\r\nMore.', '- **Sensitive:** no', '**Sensitive:** no, only words', '**Sensitive:** No.']) assert.equal(says(no), 'no', no);
  for (const unclear of ['', undefined, 'It is not sensitive.', '**Sensitive:**', '**Sensitive:** maybe', '**Sensitive:** no idea', '**Sensitive:** not sure', '**Sensitive:** none', 'Sensitive: no', '> **Sensitive:** no', '<!-- **Sensitive:** no -->', '<!--\n**Sensitive:** no\n-->', '```\n**Sensitive:** no\n```', '**Sensitive:** no\n**Sensitive:** maybe', '**Sensitive:** <no, or yes with the reason>']) assert.equal(says(unclear), null, String(unclear));
  const start = Date.now();
  for (const c of ['\n', ' ', '- ', '<!--', '```\n', '*']) says(`${c.repeat(60_000 / c.length)}x`);
  assert.ok(Date.now() - start < 1000);
});

test('the advice of the lead to merge something else first stops it', () => {
  const card = cardOf();
  card.advisedWait = { ref: 'A-9', reason: 'Both change one page.' };
  assert.deepEqual(autoMergeBlocks(card, ORDINARY), [{ id: 'advised', text: 'The advice is to wait for A-9.' }]);
});

test('everything that holds the button holds the board too, with the same sentence, and nothing else holds the button', () => {
  for (const [id, text, over] of ALONE) {
    const card = cardOf(over);
    const button = mergeBlocks(card.pr, card.report, card.fix, card.checksWait);
    assert.deepEqual(autoMergeBlocks(card, ORDINARY).slice(0, button.length).map((b) => b.text), button);
    const holds = ['merged', 'closed', 'draft', 'no-report', 'old-report', 'checks-fail', 'checks-running', 'no-checks', 'conflict', 'fix'].includes(id);
    assert.deepEqual(button, holds ? [text] : [], id);
  }
});

test('a question that is answered still stops it, and one the reviewer resolved does not', () => {
  const report = reviewed({ findings: [question()] });
  const reviewAnswers = { 5: [{ question: 'How long is it kept?', choice: 'A week', asks: 'nothing', own: '' }] };
  assert.deepEqual(ids(blocksOf({ report, reviewAnswers })), ['question']);
  assert.deepEqual(blocksOf({ report: reviewed({ findings: [question({ status: 'resolved' }), finding('important', 'Gone', { status: 'resolved' })] }) }), []);
});

test('a broken, older or missing security report stops it where one belongs, and also what a specialist left with the role off', () => {
  const broken = secured({ checked: 'no list' });
  const old = secured({ headSha: OLD });
  // A dependency, without any session of a specialist.
  for (const security of [null, broken, old]) assert.deepEqual(ids(blocksOf({ roleOn: true, security, pr: { files: ['api/go.mod'] } })), ['security-report']);
  for (const security of [null, secured()]) assert.deepEqual(ids(blocksOf({ roleOn: true, security, unreadableSecurity: ['5'] })), ['security-report']);
  for (const roleOn of [true, false]) {
    assert.deepEqual(ids(blocksOf({ roleOn, sessions: [REVIEWER, SPECIALIST] })), ['security-report']);
    assert.deepEqual(ids(blocksOf({ roleOn, security: old })), ['security-report']);
  }
  const older = blocksOf({ security: secured({ headSha: OLD, findings: [finding('important')] }) });
  assert.deepEqual(ids(older), ['security-report', 'security-important']);
  assert.match(older[1].text, /about an older commit/);
  // Where none belongs, nothing waits for one.
  assert.deepEqual(blocksOf({ pr: { files: ['package.json'] } }), []);
});

test('every ticket of the pull request counts: one that is sensitive stops them all', () => {
  const two = { issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two', { body: '**Sensitive:** yes' })], prs: [pull(5, 'A-1, A-2 · Both', { closes: [1, 2], headSha: HEAD })] };
  for (const card of boardOf(two).cards) assert.deepEqual(ids(autoMergeBlocks(card, { ...ORDINARY, cards: boardOf(two).cards })), ['sensitive']);
  // Also when the sensitive ticket shows a newer pull request, or has no card of its own.
  const newer = { ...two, prs: [...two.prs, pull(6, 'A-2 · Two', { closes: [2] })] };
  assert.deepEqual(ids(blocksOf(newer)), ['sensitive']);
  // One of them doesn't say it.
  for (const card of boardOf({ ...two, issues: [two.issues[0], issue(2, 'A-2 · Two', { body: 'Nothing about sensitive.' })] }).cards) assert.deepEqual(ids(autoMergeBlocks(card, ORDINARY)), ['sensitive-unsaid']);
  const epic = { issues: [issue(1, 'A-1 · One'), issue(2, 'Epic', { labels: ['epic'], body: '**Sensitive:** yes' })], prs: two.prs };
  assert.deepEqual(ids(blocksOf(epic)), ['sensitive', 'title']);
});

test('the files, the checks and the path of an environment stop it with and without the role security', () => {
  for (const roleOn of [true, false]) {
    assert.ok(ids(blocksOf({ roleOn, pr: { filesComplete: false } })).includes('files'));
    assert.ok(ids(blocksOf({ roleOn, pr: { files: ['.github/dependabot.yml'] } })).includes('checks'));
    assert.ok(ids(blocksOf({ roleOn, pr: { files: ['deploy/x.yaml'] } }, { environments: [{ name: 'Test', path: './deploy' }] })).includes('environment'));
  }
  assert.deepEqual(blocksOf({ pr: { files: ['deploys/x.ts', 'src/.github.ts'] } }, { environments: [{ name: 'Test', path: 'deploy' }] }), []);
  assert.deepEqual(ids(blocksOf({}, { environments: [{ name: 'Everything', path: '.' }] })), ['environment']);
});

/* ---------- together with auto-fix ---------- */
const NOW = { advice: { do: 'now', because: 'It is one line.' } };
/** The main branch, with its one check passed. */
const PASSES = { name: 'main', at: '2026-05-01T10:00:00Z', last: null, checks: [{ name: 'test', source: '/', result: 'SUCCESS', url: null }], came: true, usual: [], complete: true };
/** The card after both switches did their part, as `projectData` and `readProject` do it. */
function both({ main = PASSES, fix = true, merge = true, position = 'ordinary', attempts = [], broken = [], pause = {}, own = null, releases = null, releasesUnread = null, waitsUnread = false, blocked = false, again = {}, ...over } = {}) {
  const { cards } = boardOf(over);
  const card = cards.find((c) => c.pr?.number === 5);
  if (own) card.ownTickets = own;
  const given = { attempts: { 5: attempts }, broken: new Set(broken) };
  const send = applyAutoFix(cards, { on: fix, ...given, pause, blocked });
  setAutoMerge(cards, { position, own: false, specialist: false, on: merge, fixing: { send, ...given }, pause, releases, releasesUnread, waitsUnread, blocked, main, again });
  return card;
}
const heldBy = (over) => ids(both(over).autoMerge.blocks);

test('with only auto-merge on a minor finding never stops it, in either report, whatever the advice', () => {
  for (const more of [NOW, {}, { advice: { do: 'leave', because: 'Fine.' } }]) {
    assert.deepEqual(heldBy({ fix: false, report: reviewed({ findings: [finding('minor', 'M', more)] }) }), []);
    assert.deepEqual(heldBy({ fix: false, roleOn: true, sessions: [REVIEWER, SPECIALIST], security: secured({ findings: [finding('minor', 'M', more)] }) }), []);
  }
});

test('with both on, a minor finding to fix now goes back first, and only while it can', () => {
  const report = reviewed({ findings: [finding('minor', 'M', NOW)] });
  assert.equal(both({ report }).column, 'building');
  // The board can't ask: the card stays, and is not merged past that finding.
  assert.ok(heldBy({ report, blocked: true }).includes('goes-back'));
  const round = attempt(OLD, { minorOnly: true });
  assert.deepEqual(heldBy({ report, attempts: [round] }), [], 'after the round for minor findings');
  assert.deepEqual(heldBy({ report, attempts: [attempt(OLD), attempt('c'.repeat(40), { n: 2 })] }), [], 'after two attempts');
  assert.deepEqual(heldBy({ report, own: { M: 12 } }), [], 'with a ticket of its own');
  assert.deepEqual(heldBy({ report: reviewed({ findings: [finding('minor')] }) }), [], 'advice to leave it');
  assert.ok(heldBy({ report, attempts: [round], broken: [5] }).includes('unread'), 'an attempt can’t be read');
});

test('with auto-merge on and auto-fix off an important finding or a conflict waits for you, and with both on it goes back', () => {
  for (const [id, over] of [['important', { report: reviewed({ findings: [finding('important')] }) }], ['conflict', { pr: { mergeable: 'CONFLICTING' } }]]) {
    const card = both({ fix: false, ...over });
    assert.deepEqual([card.column, ids(card.autoMerge.blocks)], ['review', [id]]);
    assert.equal(both(over).column, 'building');
  }
});

test('the pause of the project reaches the rules', () => {
  assert.deepEqual(heldBy({ pause: { paused: true } }), ['paused']);
});

test('after you withdraw the board’s request it doesn’t merge that commit, and the button works', () => {
  const card = both({ fix: false, attempts: [attempt(HEAD, { withdrawn: '2026-01-02T00:00:00Z' })] });
  assert.deepEqual(ids(card.autoMerge.blocks), ['withdrawn']);
  assert.deepEqual(mergeBlocks(card.pr, card.report, card.fix), []);
  assert.deepEqual(heldBy({ attempts: [attempt(OLD, { withdrawn: '2026-01-02T00:00:00Z' })] }), []);
});

test('what could not be read of the project or of its releases holds it', () => {
  const doc = { text: '# R' };
  assert.deepEqual(heldBy({ releases: { doc, environments: [{ name: 'Test', path: 'deploy' }] } }), []);
  assert.deepEqual(heldBy({ releases: { doc, environments: [{ name: 'Test', path: 'src' }] } }), ['environment']);
  assert.deepEqual(heldBy({ blocked: true }), ['unread']);
  assert.deepEqual(heldBy({ releasesUnread: 'HTTP 502' }), ['unread']);
  assert.deepEqual(heldBy({ releases: { doc: { text: null }, environments: [] } }), ['unread']);
});

test('a path the board can’t read as one folder keeps a pull request from auto-merge on each position', () => {
  const read = (...items) => releasesOf({ repo: 'o/r', doc: { text: `## Environments\n${items.join('\n')}\n` } });
  const documents = { odd: read('- `test`: invented', '  - path: `deploy/**`'), 'no environment': read('- The shop for customers', '  - path: `deploy//`') };
  for (const [name, releases] of Object.entries(documents)) {
    for (const position of ['ordinary', 'all']) {
      const card = both({ releases, position });
      assert.deepEqual([card.autoMerge.on, mayMerge(card), ids(card.autoMerge.blocks)], [true, false, ['environment']], `${name} on ${position}`);
    }
    // With the switch off the card says already that neither position would merge it.
    assert.deepEqual(both({ releases, merge: false }).autoMerge.goes, { ordinary: false, all: false }, name);
  }
  assert.equal(mayMerge(both({ releases: read('- `test`: invented', '  - path: `deploy/`') })), true);
});

test('advice to wait that can’t be read or that goes round holds it', () => {
  assert.deepEqual(heldBy({ waitsUnread: true }), ['unread']);
  const prs = [5, 6].map((n) => pull(n, `A-${n - 4} · Work`, { closes: [n - 4], headSha: HEAD }));
  const { cards } = boardOf({ issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two')], prs });
  const circles = holdWaits(cards, { 5: { pr: 5, on: 6, reason: 'x' }, 6: { pr: 6, on: 5, reason: 'x' } });
  setAutoMerge(cards, { position: 'ordinary', own: false, on: true, fixing: { send: new Map(), attempts: {}, broken: new Set() }, pause: {}, circles, main: PASSES });
  assert.deepEqual(ids(cards.find((c) => c.pr.number === 5).autoMerge.blocks), ['advised']);
});

test('advice to wait for a step of yours or for a ticket without a pull request holds it, until it is taken away', () => {
  const issues = [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two')];
  const prs = [pull(5, 'A-1 · Work', { closes: [1], headSha: HEAD })];
  for (const [wait, said] of [[{ pr: 5, step: true, reason: 'x' }, 'a step of yours'], [{ pr: 5, issue: 2, ticket: 'A-2', reason: 'x' }, 'A-2']]) {
    const held = (waits) => {
      const { cards } = boardOf({ issues, prs });
      holdWaits(cards, waits);
      setAutoMerge(cards, { position: 'ordinary', own: false, on: true, fixing: { send: new Map(), attempts: {}, broken: new Set() }, pause: {}, circles: [], main: PASSES });
      return cards.find((c) => c.pr?.number === 5).autoMerge.blocks.filter((b) => b.id === 'advised').map((b) => b.text);
    };
    assert.deepEqual(held({ 5: wait }), [`The advice is to wait for ${said}.`]);
    assert.deepEqual(held({}), []);
  }
});

test('advice to wait for a ticket that was split up holds it, until that epic is closed', () => {
  const prs = [pull(5, 'A-1 · Work', { closes: [1], headSha: HEAD })];
  for (const [state, held] of [['OPEN', ['The advice is to wait for A-2.']], ['CLOSED', []]]) {
    const board = boardOf({ issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two', { labels: ['epic'], state })], prs });
    holdWaits(board.cards, { 5: { pr: 5, issue: 2, ticket: 'A-2', reason: 'x' } }, board.closed);
    setAutoMerge(board.cards, { position: 'ordinary', own: false, on: true, fixing: { send: new Map(), attempts: {}, broken: new Set() }, pause: {}, circles: [], main: PASSES });
    assert.deepEqual(board.cards.find((c) => c.pr?.number === 5).autoMerge.blocks.filter((b) => b.id === 'advised').map((b) => b.text), held, state);
  }
});

test('a security report with a finding that is nothing holds it and breaks nothing, also with the switch off', () => {
  for (const merge of [true, false]) assert.deepEqual(heldBy({ fix: false, merge, security: secured({ findings: [null] }) }), ['security-report']);
});

test('a text of many blank lines is looked through at once', () => {
  const start = Date.now();
  assert.deepEqual(blocksOf({ pr: { body: `${'\n'.repeat(65_000)}x` } }), []);
  assert.ok(Date.now() - start < 1000);
});

test('only a card in "Your review" gets it', () => {
  assert.equal(both({ report: null }).autoMerge, undefined);
  const { on, blocks } = both({ merge: false }).autoMerge;
  assert.deepEqual([on, blocks], [false, []]);
});

/* ---------- when a security review belongs ---------- */
test('a change to a dependency asks for a security review, in any folder, with the role on', () => {
  const names = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'requirements.txt', 'requirements-dev.txt', 'Pipfile', 'Pipfile.lock', 'pyproject.toml', 'poetry.lock', 'uv.lock', 'setup.py', 'setup.cfg', 'Gemfile', 'Gemfile.lock', 'go.mod', 'go.sum', 'Cargo.toml', 'Cargo.lock', 'composer.json', 'composer.lock', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Shop.csproj', 'packages.config', 'packages.lock.json', 'Directory.Packages.props', 'Dockerfile', 'web.Dockerfile', 'Containerfile', 'docker-compose.yml', 'docker-compose.test.yml', 'compose.yaml', 'compose.dev.yaml', '.gitmodules'];
  const pr = (files, more = {}) => ({ state: 'OPEN', files, filesComplete: true, ...more });
  for (const name of names) for (const path of [name, `apps/web/${name}`]) assert.equal(changesDependency(pr(['src/a.ts', path])), true, path);
  for (const path of ['src/a.ts', 'package.json.md', 'docs/Dockerfile.md', 'my-package.json', 'go.mod/readme.md', 'composer.ts']) assert.equal(changesDependency(pr([path])), false, path);
  assert.equal(changesDependency(pr([], { filesComplete: false })), true);
  assert.equal(changesDependency({ state: 'OPEN' }), true, 'a pull request of which nothing is known');
  assert.equal(changesDependency(pr(['package.json'], { state: 'MERGED' })), false);
  const belongs = (more) => securityBelongs({ sensitive: false, roleOn: true, dependency: true, sessions: [], report: null, unreadable: false, ...more });
  assert.deepEqual([belongs(), belongs({ roleOn: false }), belongs({ dependency: false })], [true, false, false]);
});

test('such a pull request waits in Pre-review for the security report, and `status` and the card say so', () => {
  const over = { roleOn: true, pr: { files: ['web/package.json'] } };
  const waits = boardOf(over);
  assert.equal(waits.cards[0].column, 'prereview');
  assert.match(statusText({ name: 'P', ...waits }), /## Needs a pre-review\n.*Review is in, waiting for the security report/);
  assert.match(boardViewHtml({ id: 'demo', name: 'Demo', briefs: [], choices: [], chats: [], ...waits }, { project: 'demo', view: 'board' }, { folds: { 'board/cards': true } }), /Review is in, waiting for the security report/);
  assert.equal(cardOf({ ...over, security: secured() }).column, 'review');
  assert.equal(cardOf({ ...over, roleOn: false }).column, 'review');
  const pr = { state: 'OPEN', headSha: HEAD };
  assert.deepEqual([null, secured()].map((securityReport) => columnFor({ issue: { state: 'OPEN', labels: [] }, pr, sessions: [], report: reviewed(), securityReview: true, securityReport })), ['prereview', 'review']);
});

/* ---------- what you see ---------- */
/** The board, the panel and `status` of one card. */
function seen(card) {
  const data = { id: 'demo', name: 'Demo', repo: 'example/demo', columns: boardOf().columns, cards: [card], epics: [], briefs: [], plans: [], choices: [], chats: [], requests: [] };
  state.data = data;
  const r = { project: 'demo', view: 'board' };
  return {
    cards: boardViewHtml(data, r, { folds: { 'board/cards': true } }), compact: boardViewHtml(data, r),
    panel: ticketHtml(card, data, { ...r, item: card.id }), status: statusText({ name: 'Demo', cards: [card], columns: data.columns }),
  };
}

test('with auto-merge off nothing says anything about it, also not with auto-fix on', () => {
  for (const fix of [true, false]) for (const over of [{}, { body: '**Sensitive:** yes' }]) {
    const { cards, compact, panel, status } = seen(both({ fix, merge: false, ...over }));
    assert.doesNotMatch(cards + compact + panel, /Goes by itself|>Held<|by itself|auto-merge/);
    assert.doesNotMatch(status, /Auto-merge|by itself|held:/);
  }
});

test('with auto-merge on the card, the panel and `status` say that it goes by itself', () => {
  const { cards, compact, panel, status } = seen(both());
  for (const html of [cards, compact]) assert.match(html, /<span class="tag making">Goes by itself<\/span>/);
  assert.match(panel, /The board merges this by itself at its next look\.<\/p>[\s\S]*<h3 id="decision"/);
  assert.match(status, /A-1 · One: review report is in, .* Auto-merge: goes by itself\. https:/);
});

test('a check that fails on the main branch is one line in the panel, once, and the button stays on', () => {
  const main = { ...PASSES, checks: [{ ...PASSES.checks[0], result: 'FAILURE' }] };
  const button = (html) => /<button[^>]*>Approve and merge/.exec(html)[0];
  const free = button(seen(both({ merge: false })).panel);
  assert.doesNotMatch(free, /disabled/);
  const off = seen(both({ merge: false, main })).panel;
  assert.match(off, /<p class="notice">A check on main fails\. You can still merge this\.<\/p>[\s\S]*<h3 id="decision"/);
  // Not said when the button is off for a reason of its own.
  assert.match(seen({ ...both({ merge: false, main }), mergeBlocks: ['A check fails.'] }).panel, /<p class="notice">A check on main fails\.<\/p>/);
  const on = seen(both({ main })).panel;
  assert.match(on, /<li>A check on main fails\. The board merges nothing until that is repaired\.<\/li>/);
  for (const panel of [off, on]) assert.deepEqual([panel.split('A check on main fails').length - 1, button(panel)], [1, free]);
});

test('or that it is held, with every reason, and the button stays as it was', () => {
  const { cards, compact, panel, status } = seen(both({ body: '**Sensitive:** yes', report: reviewed({ findings: [question()] }) }));
  for (const html of [cards, compact]) assert.match(html, /<span class="tag later">Held<\/span>/);
  assert.match(panel, /The board won't merge this by itself:<\/p><ul><li>The report asks you a question\. Merge it yourself once you have answered\.<\/li><li>The ticket is sensitive, and auto-merge is on “Ordinary tickets”\.<\/li><\/ul>[\s\S]*<h3 id="decision"/);
  assert.match(panel, /Approve and merge/);
  assert.match(status, /Auto-merge: held: The report asks you a question\. Merge it yourself once you have answered\. The ticket is sensitive, and auto-merge is on “Ordinary tickets”\. https:/);
});

test('a ticket in Done says that the board merged it, with the time, and only when the board did', () => {
  const at = '2026-01-04T10:00:00Z';
  const over = { pr: { state: 'MERGED', mergedAt: at }, issues: [issue(1, 'A-1 · One', { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: new Date().toISOString() })], report: reviewed({ findings: [finding('minor', 'Still open')] }) };
  const doneWith = (merges) => {
    const { cards } = boardOf(over);
    setAutoMerge(cards, { position: 'ordinary', own: false, on: false, fixing: { send: new Map(), attempts: {}, broken: new Set() }, pause: {}, merging: { merges, broken: new Set(), sensitive: [], rules: [] } });
    return seen(cards[0]);
  };
  const made = (result, pr = 5, more = {}) => ({ [pr]: [{ pr, headSha: HEAD, at, result, ...(result === 'merged' && { doneAt: at }), ...more }] });
  const record = (more = {}, ticket = {}) => ({ position: 'all', securityReport: false, specialist: true, tickets: [{ number: 1, sensitive: false, large: false, ...ticket }], ...more });
  const said = (panel) => /<p class="auto-merge">(.*?)<\/p>/.exec(panel)?.[1].replace(/<time datetime="2026-01-04T10:00:00Z">4 Jan[^<]*<\/time>/, 'THEN');
  const PLAIN = 'The board merged this by itself, THEN. The checks passed and the reviewer said “Would merge”.';
  const ordinary = doneWith(made('merged'));
  // A card says it of every ticket, a compact line only of a sensitive or large one.
  assert.match(ordinary.cards, /Merged by the board<\/span>/);
  assert.doesNotMatch(ordinary.compact, /Merged by the board/);
  assert.equal(said(ordinary.panel), PLAIN);
  assert.match(ordinary.panel, /Still open/);
  for (const ticket of [{ sensitive: true }, { large: true }]) assert.match(doneWith(made('merged', 5, record({}, ticket))).compact, /Merged by the board<\/span>/);
  assert.equal(said(doneWith(made('merged', 5, record({ securityReport: true }, { sensitive: true }))).panel),
    'The board merged this by itself, THEN. It was sensitive, and auto-merge was on “Almost all tickets”. The checks passed, the reviewer said “Would merge”, and the security review found nothing important.');
  assert.equal(said(doneWith(made('merged', 5, record({ position: 'ordinary', specialist: false }, { large: true }))).panel),
    'The board merged this by itself, THEN. It was large, and auto-merge was on “Ordinary tickets”. The checks passed and the reviewer said “Would merge”. This project has no security specialist.');
  for (const merges of [{}, made('refused'), made('interrupted'), made('merged', 6)]) {
    const other = doneWith(merges);
    assert.doesNotMatch(other.cards + other.compact + other.panel, /Merged by the board|merged this by itself/);
  }
});

test('the panel says that a sensitive ticket goes by itself on the widest position, and the question which cards would', () => {
  const sensitive = { body: '**Sensitive:** yes, sign-in' };
  const card = both(sensitive);
  assert.deepEqual(card.autoMerge.goes, { ordinary: false, all: true });
  assert.deepEqual(both().autoMerge.goes, { ordinary: true, all: true });
  // One the board only could not try last time is ready all the same.
  assert.deepEqual(both({ again: { 5: 'GitHub could not be read.' } }).autoMerge.goes, { ordinary: true, all: true });
  const wide = both({ ...sensitive, position: 'all' });
  assert.deepEqual(wide.autoMerge.blocks, []);
  assert.match(seen(wide).panel, /The board merges this by itself at its next look\. It is sensitive, and auto-merge is on “Almost all tickets”\./);
  assert.match(seen(both({ position: 'all' })).panel, /at its next look\.<\/p>/);
});

test('why the board doesn’t send it back stands above why it doesn’t merge it', () => {
  const { panel } = seen(both({ report: reviewed({ findings: [finding('important')] }), attempts: [attempt(OLD), attempt('c'.repeat(40), { n: 2 })] }));
  assert.ok(panel.indexOf(HELD.twice) > 0 && panel.indexOf(HELD.twice) < panel.indexOf("The board won't merge this by itself:"));
});

test('what comes from an issue, a report or a document stays text', () => {
  const nasty = '<img src=x onerror=alert(1)>';
  const card = both({
    issues: [issue(1, `A-1 · ${nasty}`, { body: '**Depends on:** example/other#4' })], external: {},
    report: reviewed({ findings: [question({ title: nasty })] }), releases: { doc: { text: '' }, environments: [{ name: nasty, path: 'src' }] },
  });
  card.advisedWait = { id: 'x', ref: nasty, reason: nasty };
  setAutoMerge([card], { position: 'ordinary', own: false, on: true, fixing: { send: new Map(), attempts: {}, broken: new Set() }, pause: {}, releases: { doc: { text: '' }, environments: [{ name: nasty, path: 'src' }] }, main: PASSES });
  const { cards, compact, panel } = seen(card);
  assert.match(panel, /It changes the path of &lt;img/);
  assert.doesNotMatch(cards + compact + panel, /<img/);
});

/* ---------- the server ---------- */
const mine = async (b) => (await b.get()).cards.find((c) => c.pr?.number === 5);
const one = (more = {}) => ({ issues: [ghIssue(1)], prs: [ghPull(5, { commits: checks('SUCCESS'), closingIssuesReferences: { pageInfo: { hasNextPage: false }, nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] }, ...more })] });

test('the board asks the paths along with the pull requests, and knows when it did not get them all', async (t) => {
  const nodes = [{ path: 'src/a.js', changeType: 'MODIFIED', additions: 1, deletions: 0 }, { path: 'b.js', changeType: 'ADDED', additions: 1, deletions: 0 }];
  const b = await server(t, { start: one({ files: { pageInfo: { hasNextPage: false }, nodes }, changedFiles: 2 }) });
  await saveReport(b.dir);
  const all = await mine(b);
  assert.deepEqual([all.pr.files, all.pr.filesComplete, all.pr.filesMoved, all.pr.filesWithoutLines], [['src/a.js', 'b.js'], true, false, false]);
  const asked = (await b.fake.calls()).map((c) => c.a.join(' ')).filter((q) => /files\(/.test(q));
  assert.ok(asked.length && asked.every((q) => /pullRequests\(/.test(q) && /files\(first:100\)\{pageInfo\{hasNextPage\} nodes\{path changeType additions deletions\}\}/.test(q)));
  // GitHub says there is no more, but counts more files than it gave.
  await b.fake.set({ prs: [{ ...b.fake.state.prs[0], changedFiles: 3 }] });
  await b.post('prs/5/fix', click(all));
  assert.equal((await mine(b)).pr.filesComplete, false);
  await b.post('prs/5/withdraw', {});
  await b.fake.set({ prs: [{ ...b.fake.state.prs[0], changedFiles: 2 }] });
  await b.post('prs/5/fix', click(all));
  assert.equal((await mine(b)).pr.filesComplete, true);
  await b.post('prs/5/withdraw', {});
  // A click reads this one pull request with the same question.
  await b.fake.set({ prs: [{ ...b.fake.state.prs[0], files: { pageInfo: { hasNextPage: true }, nodes }, changedFiles: 101 }] });
  await b.post('prs/5/fix', click(all));
  assert.equal((await mine(b)).pr.filesComplete, false);
  // A picture has no lines: one such file is enough.
  await b.post('prs/5/withdraw', {});
  await b.fake.set({ prs: [{ ...b.fake.state.prs[0], files: { pageInfo: { hasNextPage: false }, nodes: [nodes[0], { ...nodes[1], additions: 0, deletions: 0 }] }, changedFiles: 2 }] });
  await b.post('prs/5/fix', click(all));
  assert.equal((await mine(b)).pr.filesWithoutLines, true);
});

test('more checks or tickets than GitHub gives at once hold it, and so does broken advice to wait', async (t) => {
  const more = { hasNextPage: true };
  const start = one();
  const b = await server(t, { start });
  await saveReport(b.dir);
  assert.equal((await mine(b)).pr.restComplete, true);
  assert.ok(!ids((await mine(b)).autoMerge.blocks).includes('unread'));
  await mkdir(join(b.dir, 'data', 'p', 'waits'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'p', 'waits', '5.json'), '{"pr": 5');
  assert.ok(ids((await mine(b)).autoMerge.blocks).includes('unread'));
  const full = checks('SUCCESS');
  full.nodes[0].commit.statusCheckRollup.contexts.pageInfo = more;
  for (const change of [{ commits: full }, { closingIssuesReferences: { ...start.prs[0].closingIssuesReferences, pageInfo: more } }]) {
    const c = await server(t, { start: one(change) });
    await saveReport(c.dir);
    const card = await mine(c);
    assert.equal(card.pr.restComplete, false);
    assert.ok(ids(card.autoMerge.blocks).includes('unread'));
  }
});

test('the server says it on the card, off on a real board, and refuses a merge while a fix is asked', async (t) => {
  const b = await server(t, { start: one({ files: { pageInfo: { hasNextPage: false }, nodes: [{ path: 'b.yml', changeType: 'RENAMED', additions: 1, deletions: 0 }] } }) });
  await saveReport(b.dir);
  await mkdir(join(b.dir, 'data', 'p', 'auto-merge'), { recursive: true });
  const card = await mine(b);
  assert.equal(card.autoMerge.on, false);
  assert.deepEqual(['incomplete', 'reviewer', 'files'].filter((id) => !ids(card.autoMerge.blocks).includes(id)), []);
  await writeFile(join(b.dir, 'data', 'p', 'auto-merge', 'fix-5-1.json'), JSON.stringify(attempt('5'.repeat(40), { withdrawn: later() })));
  assert.ok(ids((await mine(b)).autoMerge.blocks).includes('withdrawn'));
  assert.equal((await b.post('prs/5/fix', click(card))).status, 200);
  const refused = await b.post('prs/5/merge', click(await mine(b)));
  assert.deepEqual([refused.status, refused.text], [409, 'A fix was asked for on this commit.']);
});

const DEPLOY = '# Releases\n\n## Environments\n- `test`: invented\n  - path: `src/`\n';
/** What each reason needs on GitHub or on disk. With none of it, none of the reasons is there. */
const REASONS = ['paused', 'environment', 'unread', 'advised'];
const reasonsOf = (cards) => ids(cards.find((c) => c.pr?.number === 5).autoMerge.blocks).filter((id) => REASONS.includes(id));
const circleOf = async (dir) => {
  await mkdir(join(dir, 'data', 'p', 'waits'), { recursive: true });
  for (const [pr, on] of [[5, 6], [6, 5]]) await writeFile(join(dir, 'data', 'p', 'waits', `${pr}.json`), JSON.stringify({ pr, on, ticket: `#${on - 4}`, reason: 'Invented.', at: later() }));
};
const pair = () => { const s = one(); return { issues: [...s.issues, ghIssue(2)], prs: [...s.prs, ghPull(6)] }; };

test('the server hands the rules the pause, the releases, what it can’t read and the advice that goes round', async (t) => {
  const b = await server(t, { start: pair(), refreshSeconds: 0 });
  await saveReport(b.dir);
  const now = async () => reasonsOf((await b.get('?refresh=1')).cards);
  assert.deepEqual(await now(), []);
  assert.equal((await b.post('pause', { paused: true })).status, 200);
  assert.deepEqual(await now(), ['paused']);
  assert.equal((await b.post('pause', { paused: false })).status, 200);
  await circleOf(b.dir);
  assert.deepEqual(await now(), ['advised']);
  await removeTempDir(join(b.dir, 'data', 'p', 'waits'));
  // GitHub doesn't answer: what the board has is of an earlier reading.
  await b.fake.set({ down: true });
  assert.deepEqual(await now(), ['unread']);
});

test('the server hands the rules the releases document, and that it can’t be read', async (t) => {
  for (const [start, why] of [[{ releases: DEPLOY }, 'environment'], [{ failing: 'releases:object' }, 'unread']]) {
    const b = await server(t, { start: { ...one(), ...start } });
    await saveReport(b.dir);
    assert.deepEqual(reasonsOf((await b.get()).cards), [why]);
  }
});

test('the reading for `status` hands the rules the same', async (t) => {
  const b = await server(t, { start: pair() });
  await saveReport(b.dir);
  const code = "const { readProject } = await import('./src/project.mjs'); const { cards } = await readProject({ id: 'p', name: 'Invented', repo: 'o/r', dir: 'elsewhere' }, process.cwd()); console.log(JSON.stringify(cards));";
  const now = async (env = {}) => reasonsOf(JSON.parse((await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], { cwd: b.dir, env: { ...b.env, ...env } })).stdout));
  assert.deepEqual(await now(), []);
  await mkdir(join(b.dir, 'data', 'p', 'auto-merge'), { recursive: true });
  const pause = join(b.dir, 'data', 'p', 'auto-merge', 'pause.json');
  await writeFile(pause, JSON.stringify({ paused: true, changedAt: later() }));
  assert.deepEqual(await now(), ['paused']);
  await rm(pause);
  await circleOf(b.dir);
  assert.deepEqual(await now(), ['advised']);
  await writeFile(join(b.dir, 'data', 'p', 'waits', '5.json'), '{"pr": 5');
  assert.deepEqual(await now(), ['unread']);
  await removeTempDir(join(b.dir, 'data', 'p', 'waits'));
  assert.deepEqual(await now({ AGENT_BOARD_SESSIONS: join(b.dir, 'not-there') }), ['unread']);
  await b.fake.set({ releases: DEPLOY });
  assert.deepEqual(await now(), ['environment']);
  await b.fake.set({ releases: null, failing: 'releases:object' });
  assert.deepEqual(await now(), ['unread']);
});

test('`node team.mjs status` says it once auto-merge is on', async (t) => {
  const b = await server(t, { start: one() });
  await saveReport(b.dir);
  await mkdir(join(b.dir, 'data', 'p', 'auto-merge'), { recursive: true });
  // No server while the file is written and read: one that runs turns a switch off that changes outside the board.
  const gone = once(b.server, 'exit');
  b.server.kill();
  await gone;
  const status = async (on) => {
    // As the board left them itself: the file and its own record of it.
    const switches = JSON.stringify({ fix: { on: false, changedAt: later() }, merge: { on, changedAt: later() } });
    await writeFile(join(b.dir, 'data', 'p', 'auto-merge', 'switch.json'), switches);
    await ownRecord(b.dir).keep('p', RECORD, switches);
    return (await promisify(execFile)(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env })).stdout;
  };
  assert.match(await status(true), /T-1 · Invented ticket 1: .* Auto-merge: held: .*The report asks you a question/);
  assert.doesNotMatch(await status(false), /Auto-merge: held/);
});

test('a ticket of another repository that a pull request closes is seen', async (t) => {
  const start = one();
  start.prs[0].closingIssuesReferences.nodes.push({ number: 7, repository: { nameWithOwner: 'o/other' } });
  const b = await server(t, { start });
  await saveReport(b.dir);
  const card = await mine(b);
  assert.deepEqual([card.pr.closes, card.pr.closesElsewhere], [[1], true]);
  assert.ok(ids(card.autoMerge.blocks).includes('ticket-unknown'));
});

/* ---------- the demo ---------- */
test('the demo has a pull request that may merge by itself, and one for each reason it promises', () => {
  const demo = demoProject();
  const { issues, prs, releases, map, main } = demo.github();
  const { cards } = buildBoard({
    repo: demo.project.repo, issues, prs, mapText: map.text, sessions: demo.sessions(), reports: demo.reports(), security: demo.security(), fixes: demo.fixes, reviewAnswers: demo.reviewAnswers(), securityRole: true,
  });
  demo.prove(cards);
  const given = { attempts: demo.attempts('demo'), broken: new Set() };
  setAutoMerge(cards, { position: 'ordinary', own: false, on: true, fixing: { send: applyAutoFix(cards, { on: false, ...given }), ...given }, pause: {}, releases, main });
  const of = (n) => cards.find((c) => c.pr?.number === n);
  // Its reviewer is gone, so the demo gives it no proof: the board did not take that report itself.
  assert.deepEqual(ids(of(435).autoMerge.blocks), ['reviewer']);
  assert.deepEqual([436, 434, 437, 423, 438].map((n) => [of(n).column, ids(of(n).autoMerge.blocks)]), [
    ['review', []], ['review', ['verdict', 'important']], ['review', ['question']], ['review', ['incomplete', 'question', 'sensitive']], ['review', ['checks']],
  ]);
  assert.equal(of(439).column, 'prereview');
  // Once the board merged one, the checks on that merge run for a while, then one fails, and after a minute they pass again.
  for (const [seconds, id] of [[1, 'main-running'], [45, 'main-fails'], [61, undefined]]) {
    demo.mergeByItself({ pr: 436, headSha: 'a'.repeat(40), at: new Date(Date.now() - seconds * 1000).toISOString() });
    assert.equal(mainBlock(demo.github().main)?.id, id);
  }
});

/* "Sensitive" and "Large" on the board (D257). */

const OLD_LINE = '**Sensitive:** yes, touches many files';
const flags = (body) => { const t = ticketSays({ body }); return [t.sensitive, t.large]; };

test('a line "Large" counts in any notation unless it says no, next to the line "Sensitive"', () => {
  for (const yes of ['**Large:** yes', '**Large**: yes, it touches 17 files', 'Large: Yes', '- [x] Large: yes', '> **Large:** yes', '<b>Large:</b> yes', '**Large:**', '**Large:** maybe', '<!--\n**Large:** yes\n-->', '```\nLarge: yes\n```']) assert.deepEqual(flags(`**Sensitive:** no\n${yes}`), ['no', true], yes);
  for (const no of ['', 'It is a large change.', '**Large:** no', '**Large:** no, a few files', 'Large: No.', '<!-- Large: yes -->']) assert.deepEqual(flags(`**Sensitive:** no\n${no}`), ['no', false], no);
  assert.deepEqual(flags('**Sensitive:** yes, sign-in\n**Large:** yes, 17 files'), ['yes', true]);
  assert.deepEqual(flags('**Large:** yes, 17 files'), [null, true]);
  const both = ticketSays({ body: '**Sensitive:** yes, it changes <b>sign-in</b>.\n**Large:** it touches `17` files of code.' });
  assert.deepEqual([both.sensitiveWhy, both.largeWhy], ['it changes <b>sign-in</b>', 'it touches 17 files of code']);
  assert.deepEqual(ticketSays({ body: '**Sensitive:** yes (login).' }).sensitiveWhy, 'login');
  assert.deepEqual(ticketSays({ body: '**Sensitive:** yes' }).sensitiveWhy, '');
});

test('the old line for many files is large and not sensitive, with any other word it stays sensitive', () => {
  for (const old of [OLD_LINE, '**Sensitive:** yes, it touches many files.', 'Sensitive: YES - touches many files', '**Sensitive:** yes (touches many files)']) assert.deepEqual(flags(old), ['no', true], old);
  for (const more of ['**Sensitive:** yes, touches many files and sign-in', '**Sensitive:** yes, sign-in, touches many files', `${OLD_LINE}\n**Sensitive:** yes, sign-in`, `${OLD_LINE} <admin>`, `${OLD_LINE} <!-- and sign-in -->`]) assert.equal(flags(more)[0], 'yes', more);
  // In a comment it is not the line of the team, and next to a line that is unclear nothing is clear.
  assert.deepEqual(flags(`<!-- x\n${OLD_LINE}\n-->`), [null, true]);
  assert.deepEqual(flags(`${OLD_LINE}\n**Sensitive:** maybe`), [null, true]);
  assert.equal(ticketSays({ body: OLD_LINE }).largeWhy, 'touches many files');
});

test('each ticket is read for these lines the same number of times, however many pull requests it has', () => {
  const reads = (pulls) => {
    let n = 0;
    const counted = { ...anyIssue(1, 'A-1 · One'), get body() { n += 1; return '**Sensitive:** yes'; } };
    buildBoard({ repo: 'example/demo', issues: [counted], prs: Array.from({ length: pulls }, (_, i) => pull(5 + i, 'A-1 · One', { closes: [1], headSha: HEAD })), sessions: [], reports: {}, securityRole: true });
    return n;
  };
  assert.equal(reads(20), reads(1));
});

test('a large ticket is held with its own reason, also when the line is gone', () => {
  const large = ['large', 'The ticket is large, and auto-merge is on “Ordinary tickets”.'];
  const said = (over, given) => blocksOf(over, given).map((b) => [b.id, b.text]);
  assert.deepEqual(said({ body: '**Large:** yes, 17 files' }), [large]);
  assert.deepEqual(said({ body: OLD_LINE }), [large]);
  assert.deepEqual(said({ memory: { 1: { large: '' } } }), [large]);
  assert.deepEqual(said({}, { largeSeen: [1] }), [large]);
  assert.deepEqual(ids(blocksOf({ memory: { 1: { sensitive: 'sign-in' } } })), ['sensitive']);
  // Also when the large ticket has no card of its own.
  const epic = { issues: [issue(1, 'A-1 · One'), issue(2, 'Epic', { labels: ['epic'], body: '**Large:** yes' })], prs: [pull(5, 'A-1, A-2 · Both', { closes: [1, 2], headSha: HEAD })] };
  assert.deepEqual(ids(blocksOf(epic)), ['large', 'title']);
  assert.deepEqual(heldBy({ body: '**Large:** yes' }), ['large']);
});

test('a ticket that is only large waits for no security report, one that is or was sensitive does', () => {
  const card = (over) => cardOf({ roleOn: true, ...over });
  for (const large of [{ body: OLD_LINE }, { body: '**Large:** yes' }, { memory: { 1: { large: '' } } }]) {
    assert.deepEqual([card(large).securityReview, card(large).column], [undefined, 'review']);
  }
  for (const sensitive of [{ body: '**Sensitive:** yes' }, { memory: { 1: { sensitive: '' } } }]) {
    assert.deepEqual([card(sensitive).securityReview, card(sensitive).column], [true, 'prereview']);
  }
});

test('the cards say what the board remembers, why, and whether the ticket said it before', () => {
  const was = cardOf({ memory: { 1: { sensitive: 'sign-in', large: '17 files' } } });
  assert.deepEqual([was.sensitive, was.sensitiveWhy, was.sensitiveBefore, was.large, was.largeWhy, was.largeBefore], [true, 'sign-in', true, true, '17 files', true]);
  const now = cardOf({ body: '**Sensitive:** yes, payments', memory: { 1: { sensitive: 'sign-in' } } });
  assert.deepEqual([now.sensitiveWhy, now.sensitiveBefore], ['payments', undefined]);
});

test('the list from before is taken over once: exactly the old line becomes large, every other number stays sensitive', () => {
  const said = saidByTickets([issue(1, 'A', { body: OLD_LINE }), issue(2, 'B', { body: '**Sensitive:** yes, sign-in' }), issue(3, 'C', { body: '**Sensitive:** no' }), issue(4, 'D', { body: `${OLD_LINE} and sign-in` }), issue(5, 'E', { body: `${OLD_LINE}\n**Sensitive:** yes, rights` }), issue(6, 'F', { body: `${OLD_LINE}\n**Sensitive:** maybe` })]);
  const taken = remember([1, 2, 3, 4, 5, 6, 9], said);
  assert.deepEqual(taken, { 1: { large: 'touches many files' }, 2: { sensitive: 'sign-in' }, 3: { sensitive: '' }, 4: { sensitive: 'touches many files and sign-in' }, 5: { sensitive: 'rights', large: 'touches many files' }, 6: { sensitive: '', large: 'touches many files' }, 9: { sensitive: '' } });
  // A dropped line changes nothing, and a new one is added next to what was there.
  assert.deepEqual(remember(taken, saidByTickets([issue(1, 'A'), issue(2, 'B')])), taken);
  assert.deepEqual(remember(taken, saidByTickets([issue(2, 'B', { body: '**Sensitive:** no\n**Large:** yes, 20 files' })]))[2], { sensitive: 'sign-in', large: '20 files' });
});

test('the list is saved once GitHub is read, and a file that can’t be read or saved stops merging and stays', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'board-memory-'));
  t.after(() => removeTempDir(root));
  const dir = join(root, 'data', 'p', 'auto-merge');
  const file = join(dir, 'sensitive.json');
  await mkdir(dir, { recursive: true });
  await writeFile(file, '[1]');
  const see = createSensitive({ root });
  const said = saidByTickets([issue(1, 'A', { body: OLD_LINE })]);
  // GitHub not read yet: everything stays sensitive, and nothing is written.
  assert.deepEqual((await see('p', null)).tickets, { 1: { sensitive: '' } });
  assert.equal(await readFile(file, 'utf8'), '[1]');
  const merging = await readMerging(root, 'p', { sensitive: see('p', said) });
  assert.deepEqual([merging.sensitive, merging.large, merging.sensitiveUnread], [[], [1], false]);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { 1: { large: 'touches many files' } });
  // `status` reads the same and writes nothing.
  await writeFile(file, '[1]');
  assert.deepEqual((await readRemembered(root, 'p', [issue(1, 'A', { body: OLD_LINE })])).tickets, { 1: { large: 'touches many files' } });
  assert.equal(await readFile(file, 'utf8'), '[1]');
  for (const broken of ['{', '"x"', '{"a":{"large":""}}', '{"1":{}}', '{"1":{"large":3}}']) {
    await writeFile(file, broken);
    const got = await readMerging(root, 'p', { sensitive: createSensitive({ root })('p', said) });
    assert.equal(got.sensitiveUnread, true, broken);
    assert.equal(await readFile(file, 'utf8'), broken);
  }
  // A folder that can't be written in.
  await rm(file);
  await chmod(dir, 0o500);
  t.after(() => chmod(dir, 0o700).catch(() => {}));
  const unsaved = await createSensitive({ root })('p', said);
  assert.match(unsaved.unread, /could not save .*sensitive\.json/);
});

test('an open ticket that does not say it has a mark, unless no open ticket says it', () => {
  const three = (bodies) => boardOf({ issues: bodies.map((body, i) => anyIssue(i + 1, `A-${i + 1} · T`, { body })), prs: [], report: null });
  const marks = (b) => [b.noneSays, b.cards.map((c) => [Boolean(c.sensitiveUnsaid), Boolean(c.unsaidMark)])];
  assert.deepEqual(marks(three(['**Sensitive:** no', 'Nothing.', '**Sensitive:** maybe'])), [0, [[false, false], [true, true], [true, true]]]);
  assert.deepEqual(marks(three(['Nothing.', 'Nothing.'])), [2, [[true, false], [true, false]]]);
  const closed = boardOf({ issues: [anyIssue(1, 'A-1 · T', { body: '', state: 'CLOSED' }), anyIssue(2, 'A-2 · T', { body: '**Sensitive:** no' })], prs: [], report: null });
  assert.deepEqual(marks(closed), [0, [[false, false], [false, false]]]);
  // What the board remembers is said, so it is no open question.
  assert.equal(boardOf({ issues: [anyIssue(1, 'A-1 · T', { body: '' })], prs: [], report: null, memory: { 1: { sensitive: '' } } }).cards[0].sensitiveUnsaid, undefined);
});

test('the open ticket gives the reason as plain text, in every column', () => {
  // The text of the ticket as it is: `boardOf` alone adds a line to one that says nothing.
  const panel = ({ body = '', ...over }) => {
    const b = boardOf({ ...over, issues: [anyIssue(1, 'A-1 · One', { body })] });
    const d = { id: 'demo', repo: 'example/demo', ...b, briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [] };
    return ticketHtml(b.cards[0], d, { project: 'demo', view: 'board' });
  };
  for (const prs of [[], [pull(5, 'A-1 · One', { closes: [1], headSha: HEAD })]]) {
    assert.match(panel({ prs, body: '**Sensitive:** yes, it adds <img src=x> input\n**Large:** yes' }), /<p class="flags-why"><strong>Sensitive:<\/strong> it adds &lt;img src=x&gt; input\.<br><strong>Large:<\/strong> the ticket doesn’t say why\.<\/p>/);
    assert.match(panel({ prs, body: '**Sensitive:** no' }), /^(?![\s\S]*flags-why)/);
    assert.match(panel({ prs, body: 'Nothing about it.' }), /<span class="tag later">Not clear if sensitive<\/span> Ask the lead to write it in the ticket\./);
  }
  assert.match(panel({ prs: [], memory: { 1: { sensitive: 'sign-in' } } }), /<strong>Sensitive:<\/strong> sign-in\. The ticket said this before\./);
  assert.match(panel({ prs: [], body: '**Large:** yes, 17 files' }), /<span class="ref">A-1<span class="flags"> · Large<\/span><\/span>/);
});

test('the switch holds a ticket the memory has as large, also when its card does not know', () => {
  const { cards } = boardOf();
  setAutoMerge(cards, { position: 'ordinary', own: false, on: false, fixing: { send: new Map(), attempts: {}, broken: new Set() }, pause: {}, merging: { merges: {}, broken: new Set(), sensitive: [], large: [1], rules: [] } });
  assert.ok(ids(cards.find((c) => c.pr?.number === 5).autoMerge.blocks).includes('large'));
});

test('the tickets of a bundle name each other with their own words', () => {
  const b = boardOf({ issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two', { body: '**Sensitive:** yes\n**Large:** yes' }), anyIssue(3, 'A-3 · Three', { body: '' })], prs: [pull(5, 'A-1, A-2, A-3 · All', { closes: [1, 2, 3], headSha: HEAD })] });
  const mates = b.cards.find((c) => c.number === 1).together.map((t) => [t.number, Boolean(t.sensitive), Boolean(t.large), Boolean(t.unsaidMark)]);
  assert.deepEqual(mates, [[2, true, true, false], [3, false, false, true]]);
  const d = { id: 'demo', repo: 'example/demo', ...b, briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [] };
  assert.match(ticketHtml(b.cards.find((c) => c.number === 1), d, { project: 'demo', view: 'board' }), /Together with [^\n]*A-2<span class="flags"> · Sensitive · Large<\/span> · Two/);
});

test('the server keeps what a ticket said, also when its line is gone', async (t) => {
  const start = { issues: [ghIssue(1, { body: '**Large:** yes, 17 files' })], prs: one().prs };
  const b = await server(t, { start, refreshSeconds: 3600 });
  await saveReport(b.dir);
  assert.equal((await mine(b)).large, true);
  await b.fake.set({ issues: [ghIssue(1, { body: 'Nothing about it.' })] });
  const card = (await b.get('?refresh=1')).cards.find((c) => c.pr?.number === 5);
  assert.deepEqual([card.large, card.largeBefore, card.largeWhy], [true, true, '17 files']);
  assert.ok(ids(card.autoMerge.blocks).includes('large'));
});

test('`status` goes by the memory too', async (t) => {
  const b = await server(t, { start: one(), roles: ['security'] });
  await saveReport(b.dir);
  // With the specialist on, `status` asks which baselines the project uses until that is answered (AB-307).
  await mkdir(join(b.dir, 'data', 'p', 'setup'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'p', 'setup', 'baselines.json'), '{"answer":"later","moment":"repository"}');
  const status = async () => (await promisify(execFile)('node', ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env })).stdout;
  assert.doesNotMatch(await status(), /security/i);
  await mkdir(join(b.dir, 'data', 'p', 'auto-merge'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'p', 'auto-merge', 'sensitive.json'), '{"1":{"sensitive":""}}');
  assert.match(await status(), /security/i);
});

test('an issue for a brief shows nothing about sensitive work, and is not counted', () => {
  const b = (bodies) => buildBoard({ repo: 'example/demo', issues: [anyIssue(1, 'A-1 · One', { body: bodies }), anyIssue(2, 'Think it through', { labels: ['brief'], body: '' })], prs: [], sessions: [], reports: {} });
  const marks = (board) => [board.noneSays, board.cards.map((c) => [c.column, Boolean(c.sensitiveUnsaid), Boolean(c.unsaidMark)])];
  assert.deepEqual(marks(b('Nothing.')), [1, [['ready', true, false], ['brief', false, false]]]);
  assert.deepEqual(marks(b('**Sensitive:** no')), [0, [['ready', false, false], ['brief', false, false]]]);
});

// AB-290: a request that is done without a new commit no longer holds it; every other reason stays.
test('after a fix without a new commit it merges by itself only when no other reason is left', () => {
  const asked = { ...userFix, status: 'sent', sentAt: '2026-01-02T09:00:00Z', note: '', findings: [finding('important', 'The text is wrong')], answers: [] };
  const report = reviewed({ findings: [finding('important', 'The text is wrong', { status: 'resolved' })] });
  assert.deepEqual(blocksOf({ fixes: { 5: asked }, report }), []);
  assert.deepEqual(ids(blocksOf({ fixes: { 5: { ...asked, status: 'new' } }, report })), ['fix']);
  // The reviewer would not merge it yet, the ticket is sensitive, the check fails: each stays.
  for (const [over, id] of [[{ report: { ...report, wouldMerge: false } }, 'verdict'], [{ body: '**Sensitive:** yes' }, 'sensitive'], [{ pr: { checks: [run('FAILURE')] } }, 'checks-fail']]) {
    const got = ids(blocksOf({ fixes: { 5: asked }, report, ...over }));
    assert.ok(got.includes(id), `${id} in ${got}`);
    assert.ok(!got.includes('fix'), id);
  }
  // An attempt of auto-fix that was withdrawn stays the user's.
  assert.deepEqual(ids(blocksOf({ fixes: { 5: asked }, report }, { attempts: [attempt(HEAD, { withdrawn: '2026-01-02T00:00:00Z' })] })), ['withdrawn']);
});

test('priority changes which pull request goes first and never what may be merged', () => {
  // And what `ALONE` has no row for: what the lead's order, their advice and the rules for merging hold.
  const more = [
    ['order', null, {}, {}, { orderHold: 'Held by the order.' }],
    ['advised', null, {}, {}, { advisedWait: { ref: 'A-3' } }],
    ['rules', null, { pr: { files: ['CODEOWNERS'] } }],
  ];
  for (const [id, , over, given, on] of [...ALONE, ...more, ['nothing', null, {}]]) {
    const { cards } = boardOf(over);
    const card = { ...cards.find((c) => c.pr?.number === 5), ...on };
    const blocks = (one) => autoMergeBlocks(one, { cards: cards.map((c) => (c.id === one.id ? one : c)), ...ORDINARY, ...given });
    const without = blocks(card);
    // The row holds what it says: two empty lists would prove nothing.
    assert.ok(id === 'nothing' ? !without.length : ids(without).includes(id), `${id} in ${ids(without)}`);
    assert.deepEqual(blocks({ ...card, priority: 'Priority' }), without, id);
  }
});
