// The numbers of a plan (AB-134). Every ticket, session and number here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { listedPlans, planNumbers, planTickets } from '../src/plan-numbers.mjs';
import { cutTitle, titleOf } from '../src/session-titles.mjs';
import { readPlans } from '../src/start.mjs';
import { markOf } from '../src/tokens.mjs';
import { board } from './board-on-fake.mjs';
import { issue, pull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const NOW = Date.parse('2026-06-20T12:00:00Z');
const day = (n, hour = 12) => new Date(Date.parse('2026-06-01T00:00:00Z') + n * 86_400_000 + hour * 3_600_000).toISOString();
const card = (n, epic, over = {}) => ({ id: String(n), number: n, key: `SH-${n}`, name: `Thing ${n}`, column: 'done', epic, dropped: false, sessions: [], pr: { number: 100 + n, state: 'MERGED', createdAt: day(n), mergedAt: day(n + 2) }, otherPrs: [], ...over });
const report = (pr, count) => ({ pr, createdAt: day(1), findings: Array.from({ length: count }, (_, i) => ({ title: `Point ${i}`, kind: 'test', status: 'resolved' })) });
const brief = (slug, epic, name = slug) => ({ slug, name, epic });
const plan = (slug, over = {}) => ({ slug, lookback: null, lookbackAt: null, outcomes: [], ...over });
/** A kept session with one work and these tokens: [time, new] pairs. */
const kept = (id, role, job, about, used) => ({ id, form: 2, work: [{ role, job, about, since: used[0][0] }], tens: Object.fromEntries(used.map(([at, fresh]) => [at, [fresh, fresh * 2]])) });
const named = (id, title, used) => ({ id, title, createdAt: Date.parse(used[0][0]), lastActivityAt: Date.parse(used.at(-1)[0]) });

const cards = [card(1, 10), card(2, 10), card(3, 10, { column: 'done' }), card(4, 20), card(5, 20, { column: 'building', pr: null }), card(6, 10, { dropped: true }), card(7, null)];
const briefs = [brief('mails', 10, 'Mails'), brief('phone', 20, 'Phone'), brief('later', null)];

/** The project with one coder session per ticket and a reviewer of the first. */
function project(over = {}) {
  const all = [
    [kept('c1', 'coder', 'ticket', { keys: ['SH-1'] }, [[day(1, 1), 100_000]]), named('c1', 'SH-1 · x', [[day(1, 1)]])],
    [kept('c2', 'coder', 'ticket', { keys: ['SH-2'] }, [[day(2, 1), 200_000]]), named('c2', 'SH-2 · x', [[day(2, 1)]])],
    [kept('c3', 'coder', 'ticket', { keys: ['SH-3'] }, [[day(3, 1), 300_000]]), named('c3', 'SH-3 · x', [[day(3, 1)]])],
    [kept('r1', 'reviewer', 'review', { pr: 101 }, [[day(2, 2), 50_000]]), named('r1', 'Review of PR #101', [[day(2, 2)]])],
  ];
  return {
    cards, briefs, plans: [plan('mails'), plan('phone'), plan('later'), plan('nobrief')], now: NOW,
    reports: { 101: report(101, 2), 102: report(102, 3), 103: report(103, 0), 104: report(104, 1) },
    byPr: {},
    tokens: { counted: { sessions: all.map(([k]) => k), unreadable: [] }, sessions: all.map(([, s]) => s), found: true },
    times: {
      began: day(0), looked: { began: day(0), stretches: [{ from: day(0), until: new Date(NOW).toISOString() }] },
      conflicts: { 1: [{ pr: 101, from: day(1) }], 2: [{ pr: 102, from: day(2) }, { pr: 102, from: day(3) }] },
      turns: Object.fromEntries([1, 2, 3].map((n) => [String(n), [{ at: day(n, 0), column: 'ready', turn: 'coder' }, { at: day(n, 2), column: 'review', turn: 'you' }]])),
    },
    ...over,
  };
}
const of = (list, slug) => list.find((p) => p.slug === slug);

test('a plan is listed when its brief has an epic with a ticket, and a dropped ticket is not in it', () => {
  assert.deepEqual(listedPlans(cards, briefs, project().plans).map((p) => [p.plan.slug, p.tickets.map((c) => c.number)]), [['mails', [1, 2, 3]], ['phone', [4, 5]]]);
  assert.deepEqual(planTickets(cards, briefs, project().plans), { ids: ['1', '2', '3', '4', '5'], prs: [101, 102, 103, 104] });
});

test('the numbers of a plan are the sum of what each ticket shows', () => {
  const mails = of(planNumbers(project()), 'mails');
  const sum = (value) => mails.rows.reduce((n, row) => n + value(row), 0);
  assert.equal(mails.findings.points, 5);
  assert.equal(sum((r) => r.findings), mails.findings.points);
  assert.equal(mails.conflicts.count, 3);
  assert.equal(sum((r) => r.conflicts), mails.conflicts.count);
  assert.equal(sum((r) => r.rounds.rounds), mails.rounds.rounds);
  assert.equal(mails.tokens.total.fresh, 650_000);
  assert.equal(sum((r) => r.tokens.fresh), mails.tokens.total.fresh);
  assert.deepEqual(mails.tokens.steps.map((s) => [s.step, s.fresh]), [['build', 600_000], ['review', 50_000]]);
  assert.equal(mails.waiting.measured, 3);
  assert.equal(mails.waiting.longest.ms, Math.max(...mails.rows.map((r) => r.waited.ms)));
  assert.equal(mails.waiting.parties.you, sum((r) => (r.waited.party === 'you' ? r.waited.ms : 0)));
  assert.deepEqual([mails.finished, mails.done, mails.total, mails.mergedAt], [true, 3, 3, Date.parse(day(5))]);
  assert.deepEqual([mails.epic, mails.from, mails.outcomes, mails.rows.map((r) => r.id)], [10, Date.parse(day(1)), null, ['1', '2', '3']]);
  const noted = of(planNumbers(project({ plans: [plan('mails', { outcomes: [{ outcome: 'broad' }] })] })), 'mails');
  assert.deepEqual(noted.outcomes, { here: 0, broad: 1, learn: 0 });
  // A reviewer who stands by for a ticket counts for the plan of that ticket.
  const waits = kept('w', 'reviewer', 'standBy', { ticket: 2 }, [[day(2, 3), 40_000]]);
  assert.equal(of(planNumbers(project({ tokens: { counted: { sessions: [waits] }, sessions: [], found: true } })), 'mails').rows[1].tokens.fresh, 40_000);
});

test('a plan under way counts what there is, finished plans stand first', () => {
  const list = planNumbers(project());
  assert.deepEqual(list.map((p) => p.slug), ['mails', 'phone']);
  const phone = of(list, 'phone');
  assert.deepEqual([phone.finished, phone.done, phone.total], [false, 1, 2]);
  assert.deepEqual([phone.findings.points, phone.findings.noReport], [1, 1]);
});

test('a look-back over three plans gives each of them the same tokens, and says with how many others', () => {
  const lantern = [brief('a', 30, 'A'), brief('b', 40, 'B'), brief('c', 50, 'C')];
  const three = [card(31, 30), card(41, 40), card(51, 50)];
  const look = kept('l', 'architect', 'lookback', { mark: markOf(cutTitle(titleOf('lookback', 'Shop'))) }, [[day(8, 9), 700_000]]);
  const plans = lantern.map((b) => plan(b.slug, { lookback: '## In short\nFine.', lookbackAt: day(8, 10) }));
  const list = planNumbers({ cards: three, briefs: lantern, plans, now: NOW, tokens: { counted: { sessions: [look] }, sessions: [named('l', 'Look-back: Shop', [[day(8, 9)]])], found: true } });
  for (const p of list) {
    assert.deepEqual(p.tokens.steps.map((s) => [s.step, s.fresh]), [['lookback', 700_000]]);
    assert.deepEqual(p.tokens.lookback, { together: 2 });
  }
  // Written long after any look-back session: nobody knows which one wrote it.
  const late = planNumbers({ cards: three, briefs: lantern, plans: [plan('a', { lookback: 'x', lookbackAt: day(15) })], now: NOW, tokens: { counted: { sessions: [look] }, found: true } });
  assert.deepEqual(late[0].tokens, { why: 'gone' });
});

test('the plan and the design of a plan count for it, those of another plan and the lead do not', () => {
  const at = day(1, 5);
  const mine = kept('p', 'architect', 'plan', { mark: markOf(cutTitle(titleOf('plan', 'Mails'))) }, [[at, 400_000]]);
  const other = kept('q', 'architect', 'plan', { mark: markOf(cutTitle(titleOf('plan', 'Elsewhere'))) }, [[at, 999_000]]);
  const lead = kept('t', 'coder', 'ticket', { keys: ['SH-1'] }, [[at, 888_000]]);
  const sessions = [{ id: 't', title: 'Team SHOP', chat: true, startedSessions: true }];
  const mails = of(planNumbers(project({ tokens: { counted: { sessions: [mine, other, lead] }, sessions, found: true }, code: 'SHOP' })), 'mails');
  assert.deepEqual(mails.tokens.steps.map((s) => [s.step, s.fresh]), [['plan', 400_000]]);
  // A ticket without any session left is in no sum, so the total is "at least".
  assert.equal(mails.tokens.missed, 3);
  assert.equal(mails.tokens.total.atLeast, true);
});

test('a session with several tickets counts for the plan and stands in no row', () => {
  const both = kept('b', 'coder', 'ticket', { keys: ['SH-1', 'SH-2'] }, [[day(1, 1), 500_000]]);
  const mails = of(planNumbers(project({ tokens: { counted: { sessions: [both] }, sessions: [], found: true } })), 'mails');
  assert.equal(mails.tokens.total.fresh, 500_000);
  assert.deepEqual(mails.rows.map((r) => r.tokens), [null, null, null]);
  assert.deepEqual(mails.rows.map((r) => r.shared), [true, true, false]);
  // Only SH-3 has no session: the two that were built together are not called missing.
  assert.equal(mails.tokens.missed, 1);
  const review = kept('r', 'reviewer', 'review', { pr: 101 }, [[day(2, 2), 50_000]]);
  const reviewed = of(planNumbers(project({ tokens: { counted: { sessions: [both, review], counting: true }, sessions: [], found: true } })), 'mails');
  assert.deepEqual([reviewed.rows[0].tokens.fresh, reviewed.rows[0].tokens.atLeast], [50_000, true]);
  assert.deepEqual([reviewed.tokens.counting, reviewed.tokens.total.atLeast], [true, true]);
});

test('a plan from before the board counted says "not measured" for each number, never 0', () => {
  const old = of(planNumbers(project({ times: { began: day(10), looked: { began: day(10), stretches: [] } }, tokens: { counted: { sessions: [] }, sessions: [], found: true }, reports: {}, roundsUnread: true })), 'mails');
  assert.deepEqual(old.waiting, { why: 'kept' });
  assert.equal(old.conflicts.why.kind, 'since');
  assert.deepEqual(old.tokens, { why: 'gone' });
  assert.equal(old.rounds, null);
  assert.equal(old.findings.of, 0);
  assert.equal(old.bugs.reports, 0);
  assert.deepEqual(old.rows.map((r) => [r.findings, r.rounds, r.conflicts, r.waited, r.tokens]), Array(3).fill([null, null, null, null, null]));
  assert.deepEqual(of(planNumbers(project({ tokens: { found: false } })), 'mails').tokens, { why: 'sessions' });
  assert.deepEqual(of(planNumbers(project({ tokens: { found: true } })), 'mails').tokens, { why: 'unread' });
});

test('the bugs are those of a test report about the brief of the plan', () => {
  const finding = { kind: 'bug', sure: true, title: 'The mail is empty' };
  const tests = [{ n: 1, brief: 'mails', at: day(9), findings: [finding] }, { n: 2, brief: 'phone', at: day(9), findings: [{ ...finding, title: 'Another' }] }];
  const mails = of(planNumbers(project({ tests })), 'mails');
  assert.equal(mails.bugs.reports, 1);
  assert.deepEqual(mails.bugs.list.map((b) => b.title), ['The mail is empty']);
  assert.equal(mails.bugs.unread, false);
  assert.equal(of(planNumbers(project({ tests: [{ n: 1, brief: 'mails', at: day(9) }] })), 'mails').bugs.unread, true);
  assert.equal(of(planNumbers(project({ tests, testsUnread: true })), 'mails').bugs.unread, true);
});

test('a pull request closed without a merge does not count, the open one of an unfinished ticket does', () => {
  const closed = { number: 190, state: 'CLOSED', createdAt: day(1), mergedAt: null };
  const open = { number: 191, state: 'OPEN', createdAt: day(1), mergedAt: null };
  const mine = [card(1, 10, { otherPrs: [closed] }), card(2, 10, { column: 'building', pr: open })];
  const [mails] = planNumbers({ cards: mine, briefs, plans: [plan('mails')], reports: { 101: report(101, 1), 190: report(190, 5), 191: report(191, 2) }, now: NOW });
  assert.equal(mails.findings.points, 3);
});

test('when all of a plan’s sessions are gone, its tokens are not measured and never 0', () => {
  const gone = { ...kept('g', 'coder', 'ticket', { keys: ['SH-1'] }, [[day(1, 1), 0]]), gone: true, tens: {} };
  const mails = of(planNumbers(project({ tokens: { counted: { sessions: [gone] }, sessions: [], found: true } })), 'mails');
  assert.deepEqual(mails.tokens, { why: 'gone' });
  assert.deepEqual([mails.rows[0].tokens.fresh, mails.rows[0].tokens.measured], [0, false]);
});

test('two tickets in one pull request count its rounds and its conflicts once for the plan, and each in its row', () => {
  const pr = { number: 101, state: 'MERGED', createdAt: day(1), mergedAt: day(3) };
  const both = [card(1, 10, { pr }), card(2, 10, { pr })];
  const fix = (headSha) => ({ status: 'sent', findings: [0], headSha });
  const conflicts = [{ pr: 101, from: day(2) }];
  const data = project({ cards: both, byPr: { 101: { reports: [], security: [], fixes: [fix('a'), fix('b')], answers: [] } } });
  data.times.conflicts = { 1: conflicts, 2: conflicts };
  const mails = of(planNumbers(data), 'mails');
  assert.deepEqual([mails.rounds.rounds, mails.rounds.tickets, mails.rounds.shared], [2, 2, true]);
  assert.deepEqual([mails.conflicts.count, mails.conflicts.tickets, mails.conflicts.shared], [1, 2, true]);
  assert.deepEqual([mails.findings.points, mails.findings.shared], [2, true]);
  assert.deepEqual(mails.rows.map((r) => [r.rounds.rounds, r.conflicts, r.findings]), [[2, 1, 2], [2, 1, 2]]);
});

test('the newest look-back session before lookback.md was written counts, and none after it', () => {
  const look = (id, hour, fresh) => kept(id, 'architect', 'lookback', { mark: markOf(cutTitle(titleOf('lookback', 'Shop'))) }, [[day(8, hour), fresh]]);
  const all = [look('old', 7, 100_000), look('new', 9, 200_000), look('after', 11, 400_000)];
  const mails = of(planNumbers(project({ plans: [plan('mails', { lookback: 'x', lookbackAt: day(8, 10) })], tokens: { counted: { sessions: all }, sessions: [], found: true } })), 'mails');
  assert.deepEqual(mails.tokens.steps.map((s) => [s.step, s.fresh]), [['lookback', 200_000]]);
});

test('readPlans gives when the look-back was written', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'plan-numbers-'));
  t.after(() => removeTempDir(root));
  const dir = join(root, 'data', 'p', 'plans', 'mails');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'plan.md'), '# Plan\n');
  assert.equal((await readPlans(root, 'p'))[0].lookbackAt, null);
  await writeFile(join(dir, 'lookback.md'), '## In short\nFine.\n');
  await utimes(join(dir, 'lookback.md'), new Date(day(8)), new Date(day(8)));
  assert.equal((await readPlans(root, 'p'))[0].lookbackAt, day(8));
});

test('the server reads the kept rounds and times of a plan that was finished long ago', async (t) => {
  const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  const nodes = (list) => ({ pageInfo: { hasNextPage: false }, nodes: list });
  const b = await board(t, {
    start: {
      issues: [issue(10, { subIssues: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } }), issue(1, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: ago(60) })],
      prs: [pull(5, { state: 'MERGED', createdAt: ago(62), mergedAt: ago(60), closingIssuesReferences: nodes([{ number: 1, repository: { nameWithOwner: 'o/r' } }]) })],
    },
    prepare: async (dir) => {
      const data = join(dir, 'data', 'p');
      for (const folder of ['briefs', 'plans/mails', 'fixes/rounds', 'numbers/tickets']) await mkdir(join(data, folder), { recursive: true });
      await writeFile(join(data, 'briefs', 'mails.md'), '# Mails\n\nStatus: approved\nEpic: #10\n');
      await writeFile(join(data, 'plans', 'mails', 'plan.md'), '# Plan\n');
      await writeFile(join(data, 'fixes', 'rounds', '5-abc.json'), JSON.stringify({ pr: 5, headSha: 'abc', status: 'sent', findings: [0], createdAt: ago(61) }));
      await writeFile(join(data, 'numbers', 'looked.json'), JSON.stringify({ began: ago(100), stretches: [{ from: ago(100), until: ago(0) }] }));
      await writeFile(join(data, 'numbers', 'tickets', '1.json'), JSON.stringify({ turns: [{ at: ago(62), column: 'ready', turn: 'coder' }, { at: ago(61), column: 'review', turn: 'you' }, { at: ago(60), column: 'done', turn: null }], conflicts: [] }));
    },
  });
  const [mails] = (await b.get()).numbers.plans;
  assert.deepEqual([mails.slug, mails.rounds.rounds, mails.waiting.measured], ['mails', 1, 1]);
});

test('finished plans stand newest merge first, an open ticket waits, and a ticket of another plan shares the session', () => {
  const two = [card(1, 10), card(2, 20), card(3, 20, { column: 'building', pr: null })];
  const data = project({ cards: two, briefs: [brief('mails', 10), brief('phone', 20)], plans: [plan('mails'), plan('phone')] });
  assert.deepEqual(planNumbers({ ...data, cards: two.slice(0, 2) }).map((p) => p.slug), ['phone', 'mails']);
  data.times.turns['3'] = [{ at: day(18), column: 'ready', turn: 'coder' }, { at: day(18, 14), column: 'review', turn: 'you' }];
  data.tokens = { counted: { sessions: [kept('x', 'coder', 'ticket', { keys: ['SH-1', 'SH-2'] }, [[day(1, 1), 100_000]])] }, sessions: [], found: true };
  const phone = of(planNumbers(data), 'phone');
  assert.equal(phone.rows[1].waited.party, 'you');
  assert.deepEqual([phone.rows[0].shared, phone.rows[0].tokens], [true, null]);
});

test('what can’t be read is said: a report, the times of a ticket, the rounds and sessions of the project', () => {
  const data = project({ unreadable: [101] });
  data.times.unread = ['2'];
  const mails = of(planNumbers(data), 'mails');
  assert.equal(mails.findings.unread, 1);
  assert.deepEqual([mails.conflicts.unread, mails.rows[1].conflicts], [1, null]);

  const unsplit = of(planNumbers(project({ roundsUnread: true })), 'mails').tokens;
  assert.deepEqual([unsplit.steps[0].step, unsplit.roundsUnread, unsplit.total.fresh], ['build', true, 650_000]);
  // Between the first reports about two pull requests nobody can tell building from repair: in the total, in no step.
  const both = kept('b', 'coder', 'ticket', { keys: ['SH-1', 'SH-2'] }, [[day(3), 70_000]]);
  const byPr = { 101: { reports: [{ createdAt: day(2) }] }, 102: { reports: [{ createdAt: day(4) }] } };
  const between = of(planNumbers(project({ byPr, tokens: { counted: { sessions: [both] }, sessions: [], found: true } })), 'mails').tokens;
  assert.deepEqual([between.other.fresh, between.total.fresh, between.steps], [70_000, 70_000, []]);

  const { tokens } = project();
  const partly = of(planNumbers(project({ tokens: { ...tokens, unread: true, counted: { ...tokens.counted, unreadable: ['bad'], at: NOW }, sessions: [...tokens.sessions, { id: 'never', createdAt: 0, lastActivityAt: 0 }] } })), 'mails');
  assert.deepEqual([partly.tokens.missing, partly.tokens.unreadSessions], [2, true]);
  assert.deepEqual([partly.tokens.total.atLeast, partly.tokens.steps[0].atLeast, partly.rows[0].tokens.atLeast], [true, true, true]);
  const none = of(planNumbers(project({ tokens: { counted: { sessions: [], unreadable: ['bad'] }, sessions: [], found: true } })), 'mails').tokens;
  assert.deepEqual(none, { why: 'missing', missing: 1 });
});
