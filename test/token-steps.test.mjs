// Where the tokens go: the step of a session, the tokens per step and per ticket (AB-129). Everything is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENOUGH, firstReport, MOST, partsOf, stepOf, STEPS, TIMES, tokenSteps } from '../src/token-steps.mjs';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// The last period runs from day 14 up to day 28, the one before from day 0.
const START = Date.UTC(2026, 0, 5);
const day = (n, minutes = 0) => START + n * DAY + minutes * MINUTE;
const iso = (n, minutes) => new Date(day(n, minutes)).toISOString();
const periods = { last: { from: day(14), to: day(28) }, before: { from: day(0), to: day(14) } };

const card = (n, more = {}) => ({ id: `c${n}`, number: n, key: `LS-${n}`, pr: { number: 100 + n }, ...more });
const report = (at, more = {}) => ({ headSha: `a${at}`, createdAt: iso(at), findings: [], ...more });
const reviewed = (at) => ({ reports: [report(at)] });
let made = 0;
/** One work the whole time, that the board saw from the start. `tens` as [day, new, from memory, minutes]. */
const session = (role, job, about, tens = [], more = {}) => ({
  id: `s${++made}`, work: role || job ? [{ role, job, about, since: new Date(more.createdAt ?? day(1)).toISOString() }] : [], chat: false, createdAt: day(1), lastActivityAt: day(27),
  tens: Object.fromEntries(tens.map(([at, fresh, memory = 0, minutes = 0]) => [iso(at, minutes), [fresh, memory]])), ...more,
});
const coder = (keys, tens, more) => session('coder', 'ticket', { keys }, tens, more);
/** Works after each other: [role, job, about, since day, when the board last saw the one before]. */
const inTurn = (works, tens, more) => session(null, null, null, tens, { work: works.map(([role, job, about, since, seen]) => ({ role, job, about, since: iso(since), ...(seen !== undefined && { seen: iso(seen) }) })), ...more });
const ticket = (n) => ['coder', 'ticket', { keys: [`LS-${n}`] }];
const count = (sessions, more = {}) => tokenSteps({ sessions, cards: [], periods, ...more });
const row = (found, step) => found.steps.find((r) => r.step === step);
/** Only the steps that have something in this period, as { step: [new, from memory] }. */
const used = (found, name = 'last') => Object.fromEntries(found.steps.filter((r) => r[name].sessions).map((r) => [r.step, [r[name].fresh, r[name].memory]]));

test('every role has its step, and what has none gives null', () => {
  const steps = [
    ['designer', 'design', 'design'], ['architect', 'plan', 'plan'], ['architect', 'lookback', 'lookback'],
    ['reviewer', 'review', 'review'], ['reviewer', 'standBy', 'review'], ['security', 'securityReview', 'review'], ['security', 'securityPlan', 'review'],
    ['brief', null, 'brief'], ['architect', 'brief', 'brief'],
    ['architect', 'map', null], ['architect', 'context', null], ['tester', 'test', null], ['scrum', 'status', null], [null, 'request', null], [null, null, null],
  ];
  for (const [role, job, step] of steps) assert.equal(stepOf({ role, job }), step, `${role} ${job}`);
  assert.deepEqual(STEPS, ['brief', 'design', 'plan', 'build', 'review', 'repair', 'lookback']);
});

test('a coder builds until the first report and repairs after it, in one session, and a second review is review too', () => {
  const byPr = { 101: { reports: [report(16), report(18)], security: [report(17)] } };
  const found = count([
    coder(['LS-1'], [[15, 100, 5], [16, 20, 0], [19, 3, 0]]),
    session('reviewer', 'review', { pr: 101 }, [[16, 7], [18, 8]]),
    session('security', 'securityReview', { pr: 101 }, [[17, 1]]),
  ], { cards: [card(1)], byPr });
  assert.deepEqual(used(found), { build: [100, 5], repair: [23, 0], review: [16, 0] });
  // The session is in both steps and once in the total.
  assert.deepEqual([row(found, 'build').last.sessions, row(found, 'repair').last.sessions, found.total.last.sessions], [1, 1, 3]);
  assert.equal(found.total.last.fresh, 139);
  assert.equal(row(found, 'repair').last.atLeast, false);
  // Never reviewed: all of it is building.
  assert.deepEqual(used(count([coder(['LS-1'], [[15, 100], [19, 3]])], { cards: [card(1)] })), { build: [103, 0] });
});

test('the first report is the oldest thing that is left, of any pull request of the ticket', () => {
  const first = (byPr, c = card(1)) => firstReport(c, byPr);
  const fix = (at, more = {}) => ({ requestedAt: iso(at), findings: ['x'], ...more });
  assert.deepEqual(first({}), { at: null, sure: true });
  assert.deepEqual(first({ 101: { reports: [report(5), report(3)], security: [report(4)] } }), { at: day(3), sure: true });
  assert.deepEqual(first({ 101: { security: [report(4)] } }), { at: day(4), sure: true });
  assert.deepEqual(first({ 101: reviewed(6), 90: reviewed(2) }, card(1, { otherPrs: [{ number: 90 }] })), { at: day(2), sure: true });
  assert.deepEqual(first({ 101: reviewed(2), 90: reviewed(6) }, card(1, { otherPrs: [{ number: 90 }] })), { at: day(2), sure: true });
  assert.equal(first({ 101: { reports: [report(5, { findings: [{ title: 'x', status: 'open' }] })] } }).sure, true);
  assert.deepEqual(first({ 101: { reports: [report(5)], fixes: [fix(4)] } }), { at: day(4), sure: true });
  assert.deepEqual(first({ 101: reviewed(6) }, card(1, { pr: null })), { at: null, sure: true });
  for (const kind of ['securityFindings', 'answers']) assert.equal(first({ 101: { fixes: [{ requestedAt: iso(4), [kind]: ['x'] }] } }).at, day(4), kind);
  assert.equal(first({ 101: { fixes: [{ requestedAt: iso(4), note: 'x' }] } }).at, day(4));
  // Only a merge conflict, or "My review is done": no request to repair, and it can come before the first report.
  for (const other of [{ requestedAt: iso(1), conflict: true, findings: [] }, fix(1, { kind: 'reviewed' })]) assert.deepEqual(first({ 101: { reports: [report(5)], fixes: [other], request: other } }), { at: day(5), sure: true });
  // From before the rounds were kept, or lost: the oldest one left need not be the first.
  const lost = {
    'only a request': [{ fixes: [fix(4)] }, 4],
    'a request without a copy': [{ reports: [report(5)], request: fix(6) }, 5],
    'a request without a copy, from before the report': [{ reports: [report(5)], request: fix(4) }, 4],
    'a late copy': [{ reports: [report(5)], fixes: [fix(6, { late: true })] }, 5],
    'a copy that can’t be read': [{ reports: [report(5)], broken: true }, 5],
    'the oldest report solves something': [{ reports: [report(5, { findings: [{ title: 'x', status: 'resolved' }] })] }, 5],
    'the oldest security report solves something': [{ reports: [report(5)], security: [report(6, { findings: [{ title: 'x', status: 'resolved' }] })] }, 5],
  };
  for (const [name, [rounds, at]] of Object.entries(lost)) assert.deepEqual(first({ 101: rounds }), { at: day(at), sure: false }, name);
  assert.deepEqual(first({ 101: { reports: [report(5, { createdAt: 'yesterday' })] } }), { at: null, sure: false });
  // One of them has no time that can be read: it can be the first.
  assert.deepEqual(first({ 101: { reports: [report(5, { createdAt: 'yesterday' }), report(6)] } }), { at: day(6), sure: false });
  assert.equal(first({ 101: { reports: [report(6)], security: [report(5, { createdAt: undefined })] } }).sure, false);
  // A later report that solves something says nothing about before.
  assert.equal(first({ 101: { reports: [report(5), report(6, { findings: [{ title: 'x', status: 'resolved' }] })] } }).sure, true);
});

test('when an earlier report can be lost, repair is "at least" and building is not', () => {
  const byPr = { 101: { reports: [report(18)], broken: true } };
  const found = count([coder(['LS-1'], [[15, 100], [19, 3]])], { cards: [card(1)], byPr });
  const [build, repair] = [row(found, 'build').last, row(found, 'repair').last];
  assert.deepEqual([build.fresh, build.split, build.atLeast], [100, 1, false]);
  assert.deepEqual([repair.fresh, repair.split, repair.atLeast, repair.measured], [3, 1, true, true]);
  assert.equal(found.total.last.atLeast, false, 'the two together are known');
  assert.deepEqual(found.most, { step: 'build', sure: false });
  // Nothing was built in the period before, so nothing there can have been repair.
  assert.equal(row(found, 'repair').before.atLeast, false);
  // Nothing after the report: then repair is not 0 but not known.
  const none = row(count([coder(['LS-1'], [[15, 100]])], { cards: [card(1)], byPr }), 'repair').last;
  assert.deepEqual([none.fresh, none.atLeast, none.measured], [0, true, false]);
});

test('two tickets in one pull request have one first report, and count under more than one ticket', () => {
  const cards = [card(1), card(2, { pr: { number: 101 } })];
  const found = count([coder(['LS-1', 'LS-2'], [[15, 100, 4], [17, 10, 1], [2, 1000, 1000]]), session('reviewer', 'review', { pr: 101 }, [[16, 7]]), coder(['LS-1'], [[15, 1]])], { cards, byPr: { 101: reviewed(16) } });
  assert.deepEqual(used(found), { build: [101, 4], repair: [10, 1], review: [7, 0] });
  assert.deepEqual([found.tickets.several.fresh, found.tickets.several.memory, found.tickets.several.sessions], [117, 5, 2]);
  assert.deepEqual(found.tickets.list, [{ id: 'c1', fresh: 1, memory: 0, repair: 0, atLeast: false, unsure: 0, early: 0, off: 0, doubt: 0 }]);
});

test('two tickets with a pull request each: between the first reports nobody knows which one it worked on', () => {
  const tens = [[15, 1], [17, 20], [19, 300]];
  const both = count([coder(['LS-1', 'LS-2'], tens)], { cards: [card(1), card(2)], byPr: { 101: reviewed(16), 102: reviewed(18) } });
  assert.deepEqual([used(both), both.other.last.fresh, both.total.last.fresh], [{ build: [1, 0], repair: [300, 0] }, 20, 301]);
  // The other was never reviewed, or is not on the board: then it stays that way.
  for (const cards of [[card(1), card(2)], [card(1)]]) {
    const found = count([coder(['LS-1', 'LS-2'], tens)], { cards, byPr: { 101: reviewed(16) } });
    assert.deepEqual([used(found), found.other.last.fresh, found.tickets.list, found.tickets.several.fresh], [{ build: [1, 0] }, 320, [], 321]);
  }
  // One of the two first reports can be lost: then the split is not certain either.
  const { sure } = partsOf({ role: 'coder', job: 'ticket', about: { keys: ['LS-1', 'LS-2'] } }, [card(1), card(2)], { 101: reviewed(16), 102: { ...reviewed(18), broken: true } });
  assert.equal(sure, false);
});

test('the lead and what has no step stand apart, whole and outside the total', () => {
  const cards = [card(1, { sessions: [{ id: 'mine' }] })];
  const found = count([
    session(null, null, null, [[15, 1000, 50], [2, 9]], { chat: true, lead: true }),
    session('tester', 'test', { mark: 'x' }, [[15, 1]]),
    session('architect', 'map', { mark: 'x' }, [[15, 2]]),
    session(null, 'request', { n: 1 }, [[15, 4]]),
    coder(['LS-404'], [[15, 8]]),
    // Its title says nothing, and the board shows it at a ticket by its branch.
    session(null, null, null, [[15, 16]], { id: 'mine' }),
    session('designer', 'design', { mark: 'x' }, [[15, 32]]),
  ], { cards });
  assert.deepEqual([found.lead.last.fresh, found.lead.last.memory, found.lead.last.sessions, found.lead.before.fresh], [1000, 50, 1, 9]);
  assert.deepEqual([found.other.last.fresh, found.other.last.sessions], [31, 5]);
  assert.deepEqual([found.total.last.fresh, found.total.before.fresh], [32, 0]);
  assert.deepEqual(found.tickets.list.map((t) => [t.id, t.fresh]), [['c1', 16]]);
  assert.equal('memory' in found.total.last, false, 'from memory is in no total');
  // Its title says other work than a ticket: then the branch says nothing.
  assert.deepEqual(count([session(null, 'request', { n: 1 }, [[15, 5]], { id: 'mine' })], { cards }).tickets.list, []);
  // A lead that the board shows at a ticket is still the lead of everything.
  const lead = count([session(null, null, null, [[15, 5]], { id: 'mine', lead: true })], { cards });
  assert.deepEqual([lead.tickets.list, lead.lead.last.fresh], [[], 5]);
});

test('the brief is a part of the lead, unless a session of its own wrote it', () => {
  assert.equal(row(count([]), 'brief').inLead, true);
  assert.equal(row(count([session('brief', null, null, [[15, 5]])]), 'brief').inLead, false);
  assert.equal(row(count([session('brief', null, null, [[2, 5]])]), 'brief').inLead, false);
  assert.equal(row(count([session('brief', null, null, [], { gone: true })]), 'brief').inLead, false);
  assert.equal('inLead' in row(count([]), 'plan'), false);
});

test('the day the tokens were used says the period: a session over midnight falls on both sides', () => {
  const plan = session('architect', 'plan', { mark: 'x' }, [[13, 1, 10, 1430], [14, 2, 20], [27, 4, 40, 1430], [28, 100, 100], [0, 8, 80], [-1, 100, 100, 1430]]);
  const { last, before } = row(count([plan]), 'plan');
  assert.deepEqual([last.fresh, last.memory, before.fresh, before.memory], [6, 60, 9, 90]);
});

test('a session that is gone makes a step "at least", and a step with nothing else is not measured', () => {
  const gone = { gone: true, createdAt: day(15), lastActivityAt: day(16) };
  const found = count([session('architect', 'plan', { mark: 'x' }, [[15, 5]]), session('architect', 'plan', { mark: 'y' }, [], gone), session('designer', 'design', { mark: 'x' }, [], gone)]);
  const [plan, design] = [row(found, 'plan').last, row(found, 'design').last];
  assert.deepEqual([plan.fresh, plan.sessions, plan.gone, plan.atLeast, plan.measured], [5, 1, 1, true, true]);
  assert.deepEqual([design.fresh, design.gone, design.atLeast, design.measured], [0, 1, true, false]);
  assert.deepEqual([found.total.last.gone, found.total.last.atLeast], [2, true]);
  // It was not there in the period before: nothing is missing then.
  assert.deepEqual([row(found, 'plan').before.atLeast, row(found, 'design').before.measured], [false, true]);
  assert.deepEqual(found.most, { step: 'plan', sure: false });
  // When it was there is not known: then it can be in both.
  const [some] = [row(count([session('designer', 'design', { mark: 'x' }, [], { gone: true, createdAt: 0, lastActivityAt: undefined })]), 'design')];
  assert.deepEqual([some.last.gone, some.before.gone], [1, 1]);
});

test('a session that Claude does not have any more is missing up to when its file was last written, and then falls out', () => {
  for (const more of [{ gone: true }, { broken: 1 }]) {
    const at = (last) => row(count([session('designer', 'design', { mark: 'x' }, [], { ...more, createdAt: undefined, lastActivityAt: last })]), 'design');
    assert.deepEqual([day(15), day(5), day(-1)].map((last) => [at(last).last.atLeast, at(last).before.atLeast]), [[true, true], [false, true], [false, false]]);
  }
});

test('a coder that is gone is missing only in the steps it can have been in, and once in the total', () => {
  const byPr = { 101: reviewed(20) };
  const at = (from, to) => {
    const found = count([coder(['LS-1'], [], { gone: true, createdAt: day(from), lastActivityAt: day(to) })], { cards: [card(1)], byPr });
    return [row(found, 'build').last.gone, row(found, 'repair').last.gone, found.total.last.gone];
  };
  assert.deepEqual([at(15, 19), at(15, 21), at(21, 22), at(2, 3)], [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 0]]);
});

test('a session of which a part is missing makes a number "at least" too', () => {
  for (const more of [{ missing: 1 }, { unread: true }, { broken: 2 }]) {
    const { last } = row(count([session('designer', 'design', { mark: 'x' }, [[15, 5]], more)]), 'design');
    assert.deepEqual([last.fresh, last.part, last.gone, last.atLeast, last.measured], [5, 1, 0, true, true], JSON.stringify(more));
  }
});

test('an empty period is nothing used, which is not the same as not measured', () => {
  const found = count([]);
  const none = { fresh: 0, memory: 0, sessions: 0, gone: 0, part: 0, split: 0, unsure: 0, early: 0, off: 0, doubt: 0, atLeast: false, measured: true };
  for (const r of [...found.steps, found.lead, found.other]) for (const name of ['last', 'before']) assert.deepEqual(r[name], none);
  assert.deepEqual([found.most, found.tickets.list, found.tickets.standsOut, found.tickets.atLeast, found.counting], [null, [], null, false, false]);
  assert.equal(count([], { counting: true }).counting, true);
});

test('the step that takes the most goes by new tokens, and with two the same there is none', () => {
  const plan = session('architect', 'plan', { mark: 'x' }, [[15, 5, 1000], [2, 1000]]);
  const design = (fresh) => session('designer', 'design', { mark: 'x' }, [[15, fresh]]);
  assert.deepEqual(count([plan, design(6)]).most, { step: 'design', sure: true });
  assert.equal(count([plan, design(5)]).most, null);
});

test('the tickets with the most new tokens, at most five, by what every role used on them in this period', () => {
  const cards = [1, 2, 3, 4, 5, 6].map((n) => card(n));
  const found = count([
    ...cards.map((c, i) => coder([c.key], [[15, 10 * (i + 1), 1], [2, 5000]])),
    session('reviewer', 'review', { pr: 101 }, [[16, 100]]),
    session('reviewer', 'standBy', { ticket: 1 }, [[16, 1000]]),
    session('designer', 'design', { mark: 'x', keys: ['LS-1'] }, [[14, 10000]]),
    session('architect', 'plan', { mark: 'x', keys: ['LS-3'] }, [[14, 7]]),
    session('designer', 'design', { mark: 'x' }, [[14, 7]]),
  ], { cards });
  assert.equal(MOST, 5);
  assert.deepEqual(found.tickets.list.map((t) => [t.id, t.fresh]), [['c1', 11110], ['c6', 60], ['c5', 50], ['c4', 40], ['c3', 30]]);
  assert.equal(found.tickets.list[1].memory, 1);
  // Only the first pull request of a ticket is `pr`: a review of another one is of the ticket too.
  const other = count([session('reviewer', 'review', { pr: 90 }, [[16, 5]])], { cards: [card(1, { otherPrs: [{ number: 90 }] })] });
  assert.deepEqual(other.tickets.list.map((t) => t.id), ['c1']);
});

test('a ticket with only a session that is gone is not in the list, and the list says that something is missing', () => {
  const found = count([coder(['LS-1'], [], { gone: true }), coder(['LS-2'], [[15, 1]])], { cards: [card(1), card(2)] });
  assert.deepEqual([found.tickets.list.map((t) => t.id), found.tickets.atLeast], [['c2'], true]);
});

test('a ticket stands out from three times the middle one on, with at least five finished tickets', () => {
  assert.deepEqual([TIMES, ENOUGH], [3, 5]);
  const cards = [1, 2, 3, 4, 5, 6, 7].map((n) => card(n));
  const ids = (n) => cards.slice(0, n).map((c) => c.id);
  const out = (amounts, more = {}) => count(amounts.map((a, i) => coder([`LS-${i + 1}`], [[15, a]], more[i + 1])), { cards, finished: more.finished ?? ids(amounts.length) }).tickets.standsOut;
  assert.equal(out([10, 10, 10, 10, 30])?.id, 'c5');
  assert.equal(out([10, 10, 10, 10, 29]), null);
  assert.equal(out([10, 10, 10, 900]), null, 'four finished tickets');
  assert.equal(out([10, 10, 10, 10, 900], { finished: ids(4) }), null, 'the fifth is not finished');
  assert.equal(out([10, 10, 10, 10, 10, 900], { finished: ids(5) })?.id, 'c6', 'one that is not finished can stand out');
  // Six: the middle one is between the third and the fourth, 15.
  assert.equal(out([10, 10, 10, 20, 20, 45])?.id, 'c6');
  assert.equal(out([10, 10, 10, 20, 20, 44]), null);
  // Of a finished ticket that took nothing here, or misses something, nobody knows how much it was.
  assert.equal(out([10, 10, 10, 0, 900]), null);
  assert.equal(out([10, 10, 10, 10, 900], { 1: { gone: true } }), null);
});

test('a finished ticket of which only a rest is seen is not compared with: built together with another one, or before the period', () => {
  const cards = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => card(n));
  const finished = cards.map((c) => c.id);
  const out = (sessions) => count(sessions, { cards, finished }).tickets.standsOut?.id;
  const alone = (from, amounts) => amounts.map((a, i) => coder([`LS-${from + i}`], [[15, a]]));
  const together = (at, more) => coder(['LS-1', 'LS-2', 'LS-3', 'LS-4'], [[at, 4000]], more);
  const before = (n, more) => coder([`LS-${n}`], [[13, 970], [15, 30]], more);
  // All took about 1000. Four show 50 of their own and two 30 after the edge, so three are left: too few to name anyone.
  assert.equal(out([together(15), ...alone(1, [50, 50, 50, 50]), before(5), before(6), ...alone(7, [1000, 1000, 1100])]), undefined);
  // Each of the two reasons by itself, with four left; without that reason there are enough.
  const five = [10, 10, 10, 10, 900];
  assert.equal(out(alone(5, five)), 'c9');
  assert.equal(out([...alone(5, five), coder(['LS-5', 'LS-6'], [[15, 90]])]), undefined);
  assert.equal(out([...alone(5, five), coder(['LS-5', 'LS-6'], [[13, 90]])]), undefined, 'together, before the period');
  assert.equal(out([...alone(5, five), coder(['LS-5'], [[13, 90]])]), undefined);
  assert.equal(out([...alone(5, five), coder(['LS-5'], [[14, 0]])]), 'c9', 'from the edge on it is seen');
  // A session that is gone took something that nobody saw.
  assert.equal(out([...alone(5, five), coder(['LS-5', 'LS-6'], [], { gone: true })]), undefined);
  assert.equal(out([...alone(5, five), coder(['LS-5'], [], { gone: true, lastActivityAt: day(13) })]), undefined);
  // One of which only a rest is seen can stand out itself: it took more than that.
  assert.equal(out([...alone(1, [10, 10, 10, 10, 10]), before(6), coder(['LS-6'], [[16, 900]])]), 'c6');
});

test('it says when more than half went to repair, and how often the ticket came back', () => {
  const cards = [1, 2, 3, 4, 5].map((n) => card(n));
  const open = [{ title: 'x', status: 'open' }];
  const rounds = { reports: [report(16, { findings: open }), report(17, { findings: [{ title: 'x', status: 'resolved' }] })], fixes: [{ headSha: 'a16', requestedAt: iso(16), findings: open }] };
  const out = (building, repair, { byPr = { 105: rounds }, more } = {}) => count([...[1, 2, 3, 4].map((n) => coder([`LS-${n}`], [[15, 1]])), coder(['LS-5'], [[15, building], [18, repair]], more)], { cards, byPr, finished: cards.map((c) => c.id) }).tickets.standsOut;
  assert.deepEqual(out(49, 51), { id: 'c5', fresh: 100, repair: 51, mostRepair: true, rounds: 1, roundsAtLeast: false });
  assert.equal(out(50, 50).mostRepair, false);
  assert.equal(out(49, 51, { byPr: { 105: { ...rounds, broken: true } } }).roundsAtLeast, true);
  // Something of it is missing: then nobody knows what half is. Four others are too few to compare with, so a fifth.
  const more = { broken: 1 };
  const found = count([...[1, 2, 3, 4, 6].map((n) => coder([`LS-${n}`], [[15, 1]])), coder(['LS-5'], [[15, 49], [18, 51]], more)], { cards: [...cards, card(6)], byPr: { 105: rounds }, finished: ['c1', 'c2', 'c3', 'c4', 'c6'] });
  assert.deepEqual([found.tickets.standsOut.id, found.tickets.standsOut.mostRepair], ['c5', false]);
});

test('that more than half went to repair is only said of a ticket whose work is all in these 14 days', () => {
  const cards = [1, 2, 3, 4, 5, 6].map((n) => card(n));
  // Five others to compare with: the one with work from before is not compared with.
  const found = (used, at, more) => count([...[1, 2, 3, 4, 6].map((n) => coder([`LS-${n}`], [[15, 1]])), coder(['LS-5'], used, more)], { cards, byPr: { 105: reviewed(at) }, finished: cards.map((c) => c.id) }).tickets.standsOut;
  assert.equal(found([[15, 10], [18, 90]], 16).mostRepair, true);
  // Built before the period and repaired in it: its amount stays, the sentence goes.
  const older = found([[13, 500], [18, 90]], 13);
  assert.deepEqual([older.id, older.fresh, older.repair, older.mostRepair], ['c5', 90, 90, false]);
  // Each of the two signs by itself: tokens from before, and a report from before of a building the board never saw.
  assert.equal(found([[13, 5], [15, 10], [18, 90]], 16).mostRepair, false);
  assert.equal(found([[18, 90]], 13).mostRepair, false);
  // A session that built it before and was never counted says it too.
  const gone = coder(['LS-5'], [], { gone: true, createdAt: iso(13), lastActivityAt: day(13) });
  const after = count([...[1, 2, 3, 4, 6].map((n) => coder([`LS-${n}`], [[15, 1]])), gone, coder(['LS-5'], [[18, 90]])], { cards, byPr: { 105: reviewed(16) }, finished: cards.map((c) => c.id) }).tickets.standsOut;
  assert.deepEqual([after.id, after.mostRepair], ['c5', false]);
});

test('only numbers, steps and ids of cards come out', () => {
  const text = JSON.stringify(count([coder(['LS-1'], [[15, 1]]), session('designer', 'design', { mark: 'INVENTED-NAME' }, [[15, 1]])], { cards: [card(1, { name: 'INVENTED-NAME' })] }));
  assert.doesNotMatch(text, /INVENTED-NAME|s\d+"/);
});

test('a session with three tickets in a row: each step and each ticket gets its own part', () => {
  const cards = [card(1), card(2), card(3)];
  const s = inTurn([[...ticket(1), 1], [...ticket(2), 16], ['reviewer', 'review', { pr: 103 }, 20]], [[15, 1, 10], [17, 20, 20], [19, 300, 30], [21, 4000, 40]]);
  // The first report about ticket 1 came while the session was at ticket 2: that is no repair of ticket 1, and splits nothing of 2.
  const found = count([s], { cards, byPr: { 101: reviewed(17), 102: reviewed(18) } });
  assert.deepEqual(used(found), { build: [21, 30], review: [4000, 40], repair: [300, 30] });
  assert.deepEqual(found.tickets.list.map((t) => [t.id, t.fresh, t.repair]), [['c3', 4000, 0], ['c2', 320, 300], ['c1', 1, 0]]);
  // Twice at building, and one session.
  assert.deepEqual([row(found, 'build').last.sessions, found.total.last.sessions, found.total.last.fresh, found.tickets.several.fresh], [1, 1, 4321, 0]);
  assert.deepEqual([found.total.last.unsure, found.total.last.doubt, found.total.last.unsettled], [0, 0, false]);
});

test('a session that goes back to a ticket after its first report repairs it', () => {
  const s = inTurn([[...ticket(1), 1], [...ticket(2), 16], [...ticket(1), 20]], [[15, 1], [18, 20], [21, 300]]);
  const found = count([s], { cards: [card(1), card(2)], byPr: { 101: reviewed(17) } });
  assert.deepEqual(used(found), { build: [21, 0], repair: [300, 0] });
  assert.deepEqual(found.tickets.list.map((t) => [t.id, t.fresh, t.repair]), [['c1', 301, 300], ['c2', 20, 0]]);
});

test('a session that is gone is missing only in the steps of its own parts', () => {
  const s = inTurn([[...ticket(1), 1], ['designer', 'design', { mark: 'x' }, 16]], [], { gone: true });
  const found = count([s], { cards: [card(1)] });
  assert.deepEqual(STEPS.filter((step) => row(found, step).last.gone), ['design', 'build']);
  assert.deepEqual([row(found, 'design').before.gone, row(found, 'build').before.gone, found.total.last.gone], [0, 1, 1]);
});

test('tokens from when the board did not see the work count where they are, and it says of whom and why', () => {
  const cards = [card(1), card(2)];
  // Made on day 1 and seen at ticket 1 on day 15. The board was off from day 17 up to day 19, when it was at ticket 2.
  const s = inTurn([[...ticket(1), 15], [...ticket(2), 19, 17]], [[14, 1, 5], [16, 20], [18, 300], [20, 4000], [2, 7]]);
  const found = count([s, coder(['LS-2'], [[15, 50000]])], { cards });
  const doubt = (c) => [c.fresh, c.unsure, c.early, c.off, c.doubt];
  const build = row(found, 'build');
  assert.deepEqual([doubt(build.last), doubt(build.before)], [[54321, 1, 1, 1, 301], [7, 1, 1, 0, 7]], 'one session, for two reasons');
  assert.deepEqual([doubt(found.total.last), found.total.last.atLeast], [[54321, 1, 1, 1, 301], false], 'the total is exact');
  assert.deepEqual([found.total.last.unsettled, found.total.before.unsettled], [false, true]);
  assert.deepEqual(found.tickets.list.map((t) => [t.id, ...doubt(t)]), [['c2', 54000, 0, 0, 0, 0], ['c1', 321, 1, 1, 1, 301]]);
  // Only because the board was off.
  assert.deepEqual(doubt(row(count([inTurn([[...ticket(1), 1], [...ticket(2), 19, 17]], [[18, 3]])], { cards }), 'build').last), [3, 1, 0, 1, 3]);
  // Only from memory, and nothing at all.
  const more = (tens) => row(count([inTurn([[...ticket(1), 15]], tens)], { cards }), 'build').last;
  assert.deepEqual([doubt(more([[14, 0, 9]])), doubt(more([[16, 5]]))], [[0, 1, 1, 0, 0], [5, 0, 0, 0, 0]]);
  // When it was made is not known: then its first tokens say how long it was there.
  const unknown = (minutes) => row(count([inTurn([[...ticket(1), 15]], [[14, 5, 0, minutes], [16, 5]], { createdAt: undefined })], { cards }), 'build').last.early;
  assert.deepEqual([unknown(0), unknown(1410), unknown(1420)], [1, 1, 0]);
  // It is known, and long before: then that counts.
  assert.equal(row(count([inTurn([[...ticket(1), 15]], [[14, 5, 0, 1420]])], { cards }), 'build').last.early, 1);
  assert.equal(count([inTurn([[...ticket(1), 15]], [], { createdAt: undefined, tens: undefined })], { cards }).total.last.unsure, 0);
  // What the lead worked on does not matter: it stays whole.
  const lead = count([inTurn([[...ticket(1), 15]], [[14, 5]], { lead: true })], { cards }).lead.last;
  assert.deepEqual(doubt(lead), [5, 0, 0, 0, 0]);
});

test('more than half in doubt is unsettled, and exactly half is not', () => {
  const of = (early, sure, cards = [card(1)]) => count([inTurn([[...ticket(1), 15]], [[14, early], [16, sure]])], { cards }).total.last.unsettled;
  assert.deepEqual([of(51, 49), of(50, 50)], [true, false]);
  assert.equal(of(51, 49, []), false, 'what stands under "other" is not in the total');
});

test('the step that takes the most is sure only when what is in doubt can not change it', () => {
  const cards = [card(1)];
  const plan = (fresh) => session('architect', 'plan', { mark: 'x' }, [[15, fresh]]);
  // 100 at building, of which 30 can be of another step.
  const build = inTurn([[...ticket(1), 15]], [[14, 30], [16, 70]]);
  assert.deepEqual(count([build, plan(39)], { cards }).most, { step: 'build', sure: true });
  assert.deepEqual(count([build, plan(40)], { cards }).most, { step: 'build', sure: false });
  // What is in doubt at the second one counts there already, and not twice.
  const some = inTurn([['architect', 'plan', { mark: 'x' }, 15]], [[14, 30], [16, 50]]);
  assert.deepEqual(count([coder(['LS-1'], [[15, 100]]), some], { cards }).most, { step: 'build', sure: true });
  // Between two first reports, or on a ticket that is not on the board: that is building or repair, and nobody can say which.
  const between = { cards: [card(1), card(2)], byPr: { 101: reviewed(16), 102: reviewed(18) } };
  const review = session('reviewer', 'review', { pr: 1 }, [[15, 50]]);
  assert.deepEqual(count([coder(['LS-1', 'LS-2'], [[15, 40], [17, 10]]), review], between).most, { step: 'review', sure: false });
  assert.deepEqual(count([coder(['LS-1', 'LS-2'], [[15, 40], [17, 9]]), review], between).most, { step: 'review', sure: true });
  assert.equal(count([coder(['LS-404'], [[15, 50]]), review]).most.sure, false);
  assert.equal(count([coder(['LS-404'], [], { gone: true }), review]).most.sure, false, 'nobody knows how much that was');
  assert.equal(count([session('tester', 'test', { mark: 'x' }, [[15, 1000]]), coder(['LS-404'], [[2, 1000]]), review]).most.sure, true, 'a test is no step, and the period before does not count');
  const early = inTurn([['coder', 'ticket', { keys: ['LS-404'] }, 15]], [[14, 49]]);
  assert.equal(count([early, review]).most.sure, true, 'in doubt already, so not twice');
  // In doubt under "other": that can be planning too.
  const other = inTurn([['tester', 'test', { mark: 'x' }, 15]], [[14, 30]]);
  assert.deepEqual([count([coder(['LS-1'], [[15, 100]]), other, plan(69)], { cards }).most.sure, count([coder(['LS-1'], [[15, 100]]), other, plan(70)], { cards }).most.sure], [true, false]);
});

test('a ticket in doubt does not stand out and is not compared with, and what is in doubt can be of the others', () => {
  const cards = [1, 2, 3, 4, 5, 6, 7].map((n) => card(n));
  const early = (n, fresh, sure = 0) => inTurn([[...ticket(n), 15]], [[14, fresh], [16, sure]]);
  const five = [1, 2, 3, 4, 5].map((n) => coder([`LS-${n}`], [[15, 10]]));
  const out = (sessions, finished = cards.map((c) => c.id)) => count(sessions, { cards, finished }).tickets.standsOut?.id;
  assert.equal(out([...five, early(6, 900)]), undefined);
  assert.equal(out([...five.slice(1), early(1, 1, 9), coder(['LS-6'], [[15, 900]])], ['c1', 'c2', 'c3', 'c4', 'c5']), undefined, 'four are left to compare with');
  // The most is in doubt: the next one can still stand out, but 20 more in the middle would be 30, so from 90 on.
  assert.equal(out([...five, early(6, 20, 900), coder(['LS-7'], [[15, 90]])]), 'c7');
  assert.equal(out([...five, early(6, 20, 900), coder(['LS-7'], [[15, 89]])]), undefined);
  // 60 of 100 is repair, and 20 more building would leave it at exactly half.
  const most = (repair) => count([...five, early(6, 20), coder(['LS-7'], [[15, 100 - repair], [18, repair]])], { cards, byPr: { 107: reviewed(17) }, finished: cards.map((c) => c.id) }).tickets.standsOut.mostRepair;
  assert.deepEqual([most(60), most(61)], [false, true]);
});

test('finished tickets that are not certain still say how high the middle one is', () => {
  const cards = Array.from({ length: 12 }, (_, i) => card(i + 1));
  const out = (sessions) => count(sessions, { cards, finished: cards.map((c) => c.id) }).tickets.standsOut?.id;
  const five = [1, 2, 3, 4, 5].map((n) => coder([`LS-${n}`], [[15, 10]]));
  const six = (make) => [6, 7, 8, 9, 10, 11].map(make);
  const big = coder(['LS-12'], [[15, 50]]);
  assert.equal(out([...five, big]), 'c12');
  // As much as the others, only not certain: then nothing stands out.
  assert.equal(out([...five, ...six((n) => coder([`LS-${n}`], [[15, 100]], { broken: 1 }))]), undefined);
  assert.equal(out([...five, big, ...six((n) => inTurn([[...ticket(n), 15]], [[14, 1], [16, 99]]))]), undefined);
  // In doubt and small: that lifts nothing.
  assert.equal(out([...five, big, ...six((n) => inTurn([[...ticket(n), 15]], [[14, 1], [16, 4]]))]), 'c12');
  // Of these nothing was counted: each can have been the most.
  assert.equal(out([...five, big, ...six((n) => coder([`LS-${n}`], [], { gone: true }))]), undefined);
  // Also when it began before the period: a part of what is missing can be from these days.
  assert.equal(out([...five, big, ...six((n) => coder([`LS-${n}`], [[13, 1], [15, 1]], { broken: 1 }))]), undefined);
  // One that is missing something can not lift the middle one that far.
  assert.equal(out([...five, big, coder(['LS-6'], [], { gone: true })]), 'c12');
});

test('the first days: a file from before the board kept the times counts whole and is in doubt', () => {
  const { work: [{ role, job, about }], ...rest } = coder(['LS-1'], [[15, 100]]);
  const found = count([{ ...rest, form: 1, role, job, about }], { cards: [card(1)] });
  assert.deepEqual([found.total.last.fresh, found.total.last.early, found.total.last.unsettled, found.most.sure], [100, 1, true, false]);
});
