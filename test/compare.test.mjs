// What goes better or worse (AB-132). The outcomes are worked out by hand; every number is invented.
process.env.TZ = 'Europe/Amsterdam';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { binomial, compare, compareAll, compareMoments, fisher } from '../src/compare.mjs';
import { periodsAt } from '../src/periods.mjs';
import { sentences, worseSays } from '../public/stands-out.js';

const of = (hit, total, open) => ({ hit, of: total, ...(open && { open }) });

test('16 of 21 next to 6 of 19 is more, and 15 of 21 is not: chance gives that too often', () => {
  assert.deepEqual([fisher(16, 21, 6, 19).toFixed(4), fisher(15, 21, 6, 19).toFixed(4)], ['0.0100', '0.0253']);
  assert.equal(compare(of(16, 21), of(6, 19)), 'more');
  assert.equal(compare(of(6, 19), of(16, 21)), 'fewer');
  assert.equal(compare(of(15, 21), of(6, 19)), 'same');
});

test('under 10 tickets in a period is too few, and a period that was not measured is that', () => {
  assert.equal(compare(of(9, 9), of(0, 10)), 'few');
  assert.equal(compare(of(10, 10), of(0, 9)), 'few');
  assert.equal(compare(of(10, 10), of(0, 10)), 'more');
  assert.equal(compare(null, of(0, 10)), 'unmeasured');
  assert.equal(compare(of(3, 3), null), 'unmeasured');
});

test('a difference under 10 points is the same, however many tickets, and exactly 10 points is enough', () => {
  assert.ok(fisher(5900, 10000, 5000, 10000) < 0.02 && fisher(5500, 10000, 5000, 10000) < 0.02);
  assert.equal(compare(of(5900, 10000), of(5000, 10000)), 'same');
  assert.equal(compare(of(6000, 10000), of(5000, 10000)), 'more');
});

test('tickets the board can’t tell about never make a trend by themselves', () => {
  // Open in the last period: 0 to 12 of 20 next to 10 of 20 can be fewer or the same.
  assert.equal(compare(of(0, 20, 12), of(10, 20)), 'unmeasured');
  // Sure either way: 16 of 21 next to 0 of 19 with 2 open is still more.
  assert.equal(compare(of(16, 21), of(0, 19, 2)), 'more');
  // 8 of 20 next to 0 of 20, but 12 of those 20 may have happened as well.
  assert.equal(compare(of(8, 20), of(0, 20, 12)), 'unmeasured');
  assert.equal(compare(of(0, 20), of(16, 20, 2)), 'fewer');
  assert.equal(compare(of(5, 20, 1), of(5, 20)), 'same');
});

test('bugs count per moment next to the finished tickets, from 10 moments together', () => {
  const even = { last: 20, before: 20 };
  // Both sides of 10 and 0: 2 / 1024. Of 9 and 1: 22 / 1024, just over 2 in 100.
  assert.equal(binomial(10, 10, 0.5), 2 / 1024);
  assert.ok(Math.abs(binomial(9, 10, 0.5) - 22 / 1024) < 1e-12);
  assert.equal(compareMoments(10, 0, even), 'more');
  assert.equal(compareMoments(0, 10, even), 'fewer');
  assert.equal(compareMoments(9, 1, even), 'same');
  assert.equal(compareMoments(9, 0, even), 'few');
  assert.equal(compareMoments(12, 0, { last: 9, before: 20 }), 'few');
  // Three times as many tickets: 30 bugs next to 10 is the same rate.
  assert.equal(compareMoments(30, 10, { last: 60, before: 20 }), 'same');
});

// The numbers as the page gets them, with 20 finished tickets in both periods.
const now = new Date('2026-05-28T15:30').getTime();
const found = (n, more) => Array.from({ length: n }, (_, i) => ({ from: 'you', at: now - i * 3_600_000 * 24, report: null, ...more }));
const numbers = (more = {}) => ({
  periods: periodsAt(now),
  finished: { last: 20, before: 20 },
  waiting: { began: '2026-01-01T00:00:00Z', counting: false, unreadSessions: 0, last: { measured: 20, notMeasured: 0, overDay: 18 }, before: { measured: 20, notMeasured: 0, overDay: 2 } },
  conflicts: { last: { why: null, of: 20, unread: 0, tickets: 1 }, before: { why: null, of: 20, unread: 0, tickets: 12 } },
  rounds: { last: { tickets: 4, of: 20, unsure: 0 }, before: { tickets: 4, of: 20, unsure: 0 } },
  findings: { last: { tickets: 18, of: 20 }, before: { tickets: 2, of: 20 } },
  bugs: { state: 'counted', app: 'none', you: true, unreadDropped: false, last: { atLeast: false, testReports: 0, list: found(12) }, before: { atLeast: false, testReports: 0, list: [] } },
  ...more,
});
const said = (more) => Object.fromEntries(compareAll(numbers(more)).map((r) => [r.subject, r.only ? `${r.verdict} ${r.only}` : r.verdict]));

test('each subject is compared with its own numbers', () => {
  assert.deepEqual(said(), { waiting: 'more', conflicts: 'fewer', rounds: 'same', findings: 'more', bugs: 'more' });
});

/** Bugs of the tester, each of its own test report. */
const tested = (n) => ({ atLeast: false, testReports: n, list: found(n, { from: 'tester' }).map((bug, i) => ({ ...bug, report: i + 1 })) });
const people = (n) => ({ atLeast: false, testReports: 0, list: found(n) });
const withBugs = (last, before, more) => numbers({ bugs: { ...numbers().bugs, last, before, ...more } });
const both = (a, b) => ({ atLeast: false, testReports: b.testReports, list: [...a.list, ...b.list] });
const bugsSaid = (n) => compareAll(n).find((r) => r.subject === 'bugs').verdict;

test('ten more test reports with bugs than before never give more or fewer, and Home has no line for it', () => {
  for (const app of ['yes', 'none']) {
    for (const [last, before] of [[tested(11), tested(1)], [tested(1), tested(11)]]) {
      const n = withBugs(last, before, { app });
      assert.equal(bugsSaid(n), 'few', app);
      n.compare = compareAll(n).filter((r) => r.subject === 'bugs');
      assert.equal(worseSays(n), null);
    }
  }
});

test('bugs that people report still give more, from the app or typed, also next to test reports', () => {
  assert.equal(bugsSaid(withBugs(people(12), people(0))), 'more');
  const n = withBugs(both(people(12), tested(5)), tested(14));
  assert.equal(bugsSaid(n), 'more');
  assert.equal(bugsSaid(withBugs({ ...people(0), list: found(12, { from: 'app' }) }, people(0), { app: 'yes', you: false })), 'more');
  n.compare = compareAll(n).filter((r) => r.subject === 'bugs');
  assert.equal(worseSays(n).text, 'More bugs were found after merging.');
});

test('with only the tester reporting, bugs are not compared, and nothing says they are about the same', () => {
  for (const app of ['none', 'public']) {
    const n = withBugs(tested(11), tested(1), { app, you: false });
    assert.equal(bugsSaid(n), 'tester', app);
    assert.equal(bugsSaid({ ...n, finished: { last: 3, before: 3 } }), 'tester', 'also with too few tickets for the rest');
    n.compare = compareAll(n).filter((r) => r.subject === 'bugs');
    assert.deepEqual(sentences(n), ['Too few tickets to say if it goes better or worse.']);
    assert.deepEqual(sentences({ ...n, compare: [{ subject: 'rounds', verdict: 'same' }, ...n.compare] }), ['About the same as the 14 days before, as far as it was measured.']);
  }
  // While GitHub was not read, the board can't tell who reports.
  assert.equal(bugsSaid(withBugs(tested(11), tested(1), { app: 'unknown', you: false })), 'unmeasured');
});

test('twelve bugs typed on one day are one moment', () => {
  const day = found(1)[0].at;
  assert.equal(said({ bugs: { ...numbers().bugs, last: { atLeast: false, testReports: 0, list: found(12, { at: day }) } } }).bugs, 'few');
});

test('what a row calls not measured is not compared', () => {
  const late = said({ waiting: { ...numbers().waiting, began: new Date(periodsAt(now).before.from + 1).toISOString() } });
  assert.equal(late.waiting, 'unmeasured before');
  assert.equal(said({ waiting: { ...numbers().waiting, began: null } }).waiting, 'unmeasured');
  assert.equal(said({ waiting: { ...numbers().waiting, counting: true } }).waiting, 'unmeasured');
  assert.equal(said({ waiting: { ...numbers().waiting, unreadSessions: null } }).waiting, 'unmeasured');
  assert.equal(said({ waiting: { ...numbers().waiting, unreadSessions: 1 } }).waiting, 'unmeasured');
  // Nothing measured, and the block says so: not too few.
  assert.equal(said({ waiting: { ...numbers().waiting, last: { measured: 0, notMeasured: 20, overDay: 0 } } }).waiting, 'unmeasured');
  // Rounds the board can't tell about are not taken as none: with 12 of them the outcome is open.
  assert.equal(said({ rounds: { last: { tickets: 8, of: 20, unsure: 0 }, before: { tickets: 0, of: 20, unsure: 12 } } }).rounds, 'unmeasured');
  const { conflicts, bugs } = numbers();
  assert.equal(said({ conflicts: { ...conflicts, before: { ...conflicts.before, why: { kind: 'off' } } } }).conflicts, 'unmeasured before');
  assert.equal(said({ conflicts: { ...conflicts, last: { ...conflicts.last, why: { kind: 'never' } } } }).conflicts, 'unmeasured');
  assert.equal(said({ rounds: null }).rounds, 'unmeasured');
  assert.equal(said({ bugs: { ...bugs, state: 'not-measured' } }).bugs, 'unmeasured');
  assert.equal(said({ bugs: { ...bugs, app: 'unknown' } }).bugs, 'unmeasured');
  // A click or a test report that can't be read is about the tester, and those are not compared.
  assert.equal(said({ bugs: { ...bugs, unreadDropped: true, last: { ...bugs.last, atLeast: true } } }).bugs, 'more');
});

test('a ticket whose file can’t be read is not counted, and under 10 finished tickets every subject is too few', () => {
  const { conflicts } = numbers();
  assert.equal(said({ conflicts: { ...conflicts, last: { ...conflicts.last, unread: 11 } } }).conflicts, 'few');
  assert.deepEqual(new Set(Object.values(said({ finished: { last: 20, before: 9 }, rounds: null }))), new Set(['few']));
});

test('where nothing changes, at most 2 in 100 comparisons say more or fewer', () => {
  // A fixed seed (mulberry32), so the test gives the same every time.
  let seed = 132;
  const random = () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const hits = (n, p) => Array.from({ length: n }, () => random() < p).filter(Boolean).length;
  const rounds = 4000;
  let tickets = 0;
  let bugs = 0;
  for (let i = 0; i < rounds; i++) {
    const [n, m, p] = [10 + Math.floor(random() * 50), 10 + Math.floor(random() * 50), random()];
    if (['more', 'fewer'].includes(compare(of(hits(n, p), n), of(hits(m, p), m)))) tickets += 1;
    const moments = 10 + Math.floor(random() * 30);
    const last = hits(moments, n / (n + m));
    if (['more', 'fewer'].includes(compareMoments(last, moments - last, { last: n, before: m }))) bugs += 1;
  }
  assert.ok(tickets <= rounds * 0.02 && bugs <= rounds * 0.02, `${tickets} and ${bugs} of ${rounds}`);
});
