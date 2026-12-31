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
/** `tens` as [day, new, from memory, minutes]. */
const session = (role, job, about, tens = [], more = {}) => ({
  id: `s${++made}`, role, job, about, chat: false, createdAt: day(1), lastActivityAt: day(27),
  tens: Object.fromEntries(tens.map(([at, fresh, memory = 0, minutes = 0]) => [iso(at, minutes), [fresh, memory]])), ...more,
});
const coder = (keys, tens, more) => session('coder', 'ticket', { keys }, tens, more);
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
  assert.deepEqual(found.tickets.list, [{ id: 'c1', fresh: 1, memory: 0, repair: 0, atLeast: false }]);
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
  const { sure } = partsOf(coder(['LS-1', 'LS-2']), [card(1), card(2)], { 101: reviewed(16), 102: { ...reviewed(18), broken: true } });
  assert.equal(sure, false);
});

test('the lead and what has no step stand apart, whole and outside the total', () => {
  const cards = [card(1, { sessions: [{ id: 'mine' }] })];
  const found = count([
    session(null, null, null, [[15, 1000, 50], [2, 9]], { chat: true, lead: true }),
    session('tester', 'test', { name: 'x' }, [[15, 1]]),
    session('architect', 'map', { name: 'x' }, [[15, 2]]),
    session(null, 'request', { n: 1, name: 'x' }, [[15, 4]]),
    coder(['LS-404'], [[15, 8]]),
    // Its title says nothing, and the board shows it at a ticket by its branch.
    session(null, null, null, [[15, 16]], { id: 'mine' }),
    session('designer', 'design', { name: 'x' }, [[15, 32]]),
  ], { cards });
  assert.deepEqual([found.lead.last.fresh, found.lead.last.memory, found.lead.last.sessions, found.lead.before.fresh], [1000, 50, 1, 9]);
  assert.deepEqual([found.other.last.fresh, found.other.last.sessions], [31, 5]);
  assert.deepEqual([found.total.last.fresh, found.total.before.fresh], [32, 0]);
  assert.deepEqual(found.tickets.list.map((t) => [t.id, t.fresh]), [['c1', 16]]);
  assert.equal('memory' in found.total.last, false, 'from memory is in no total');
  // Its title says other work than a ticket: then the branch says nothing.
  assert.deepEqual(count([session(null, 'request', { n: 1, name: 'x' }, [[15, 5]], { id: 'mine' })], { cards }).tickets.list, []);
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
  const plan = session('architect', 'plan', { name: 'x' }, [[13, 1, 10, 1430], [14, 2, 20], [27, 4, 40, 1430], [28, 100, 100], [0, 8, 80], [-1, 100, 100, 1430]]);
  const { last, before } = row(count([plan]), 'plan');
  assert.deepEqual([last.fresh, last.memory, before.fresh, before.memory], [6, 60, 9, 90]);
});

test('a session that is gone makes a step "at least", and a step with nothing else is not measured', () => {
  const gone = { gone: true, createdAt: day(15), lastActivityAt: day(16) };
  const found = count([session('architect', 'plan', { name: 'x' }, [[15, 5]]), session('architect', 'plan', { name: 'y' }, [], gone), session('designer', 'design', { name: 'x' }, [], gone)]);
  const [plan, design] = [row(found, 'plan').last, row(found, 'design').last];
  assert.deepEqual([plan.fresh, plan.sessions, plan.gone, plan.atLeast, plan.measured], [5, 1, 1, true, true]);
  assert.deepEqual([design.fresh, design.gone, design.atLeast, design.measured], [0, 1, true, false]);
  assert.deepEqual([found.total.last.gone, found.total.last.atLeast], [2, true]);
  // It was not there in the period before: nothing is missing then.
  assert.deepEqual([row(found, 'plan').before.atLeast, row(found, 'design').before.measured], [false, true]);
  assert.deepEqual(found.most, { step: 'plan', sure: false });
  // When it was there is not known: then it can be in both.
  const [some] = [row(count([session('designer', 'design', { name: 'x' }, [], { gone: true, createdAt: 0, lastActivityAt: undefined })]), 'design')];
  assert.deepEqual([some.last.gone, some.before.gone], [1, 1]);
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
    const { last } = row(count([session('designer', 'design', { name: 'x' }, [[15, 5]], more)]), 'design');
    assert.deepEqual([last.fresh, last.part, last.gone, last.atLeast, last.measured], [5, 1, 0, true, true], JSON.stringify(more));
  }
});

test('an empty period is nothing used, which is not the same as not measured', () => {
  const found = count([]);
  const none = { fresh: 0, memory: 0, sessions: 0, gone: 0, part: 0, split: 0, atLeast: false, measured: true };
  for (const r of [...found.steps, found.lead, found.other]) for (const name of ['last', 'before']) assert.deepEqual(r[name], none);
  assert.deepEqual([found.most, found.tickets.list, found.tickets.standsOut, found.tickets.atLeast, found.counting], [null, [], null, false, false]);
  assert.equal(count([], { counting: true }).counting, true);
});

test('the step that takes the most goes by new tokens, and with two the same there is none', () => {
  const plan = session('architect', 'plan', { name: 'x' }, [[15, 5, 1000], [2, 1000]]);
  const design = (fresh) => session('designer', 'design', { name: 'x' }, [[15, fresh]]);
  assert.deepEqual(count([plan, design(6)]).most, { step: 'design', sure: true });
  assert.equal(count([plan, design(5)]).most, null);
});

test('the tickets with the most new tokens, at most five, by what every role used on them in this period', () => {
  const cards = [1, 2, 3, 4, 5, 6].map((n) => card(n));
  const found = count([
    ...cards.map((c, i) => coder([c.key], [[15, 10 * (i + 1), 1], [2, 5000]])),
    session('reviewer', 'review', { pr: 101 }, [[16, 100]]),
    session('reviewer', 'standBy', { ticket: 1 }, [[16, 1000]]),
    session('designer', 'design', { name: 'LS-1 · Invented' }, [[14, 10000]]),
    session('architect', 'plan', { name: 'LS-3 · Invented' }, [[14, 7]]),
    // A key in the name of a design is no ticket unless it stands at the start.
    session('designer', 'design', { name: 'About LS-2' }, [[14, 7]]),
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

test('only numbers, steps and ids of cards come out', () => {
  const text = JSON.stringify(count([coder(['LS-1'], [[15, 1]]), session('designer', 'design', { name: 'INVENTED-NAME' }, [[15, 1]])], { cards: [card(1, { name: 'INVENTED-NAME' })] }));
  assert.doesNotMatch(text, /INVENTED-NAME|s\d+"/);
});
