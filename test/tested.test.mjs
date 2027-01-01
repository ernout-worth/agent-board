// How Tests and Releases belong together (AB-165): which tickets of a build were in the code the tester walked through.
// Every ticket, commit and environment here is invented.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildsOf, compareStore, joinTested, REPORTS, testedOf, ticketsAt } from '../src/tested.mjs';
import { board, sleep } from './board-on-fake.mjs';
import { issue, pull } from './fake-gh.mjs';

globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { releasesHtml } = await import('../public/releases.js');
const { envCardsHtml } = await import('../public/releases-view.js');
const { testsHtml } = await import('../public/tests.js');

const sha = (c) => c.repeat(40);
// The default branch, oldest first: the commit of each letter.
const LINE = [...'abcdefg'];
const compare = (from, to) => {
  const [a, b] = [from, to].map((x) => LINE.indexOf(x[0]));
  if (a < 0) return { status: 'diverged', shas: [], total: 0 };
  if (a === b) return { status: 'identical', shas: [], total: 0 };
  return a < b ? { status: 'ahead', shas: LINE.slice(a + 1, b + 1).map(sha), total: b - a } : { status: 'behind', shas: [], total: 0 };
};
const card = (number) => ({ number, id: String(number), key: `LS-${number}`, name: `Invented ${number}` });
const merged = (number, at, closes = [], over = {}) => ({ number, state: 'MERGED', mergeCommit: { oid: sha(at) }, closes, title: `Pull ${number}`, body: '', ...over });
// c and e bring ticket 3 and 5, d a change without a ticket, f a new build in the folder.
const cards = [card(3), card(5), card(9), card(10)];
const prs = [merged(30, 'c', [3]), merged(40, 'd'), merged(50, 'e', [5]), merged(60, 'f', [], { body: 'Built from: abcdef0' })];
const at = ticketsAt({ cards, prs });
const report = (n, commit, over = {}) => ({ n, at: `2027-03-0${n}T10:00:00Z`, commit: commit && sha(commit), findings: [], checked: [], runs: [], brief: null, asked: 'Invented', ...over });
const deps = { compare, at };
const build = (built, tickets = [3, 5]) => ({ built: sha(built).slice(0, 7), tickets });

test('a build made from the tested commit is all in tested code, one with a ticket merged after the test is partly and names it, one older than every report has no test report', () => {
  const all = testedOf(build('c', [3]), [report(1, 'c')], deps);
  assert.deepEqual([all.state, all.tested, all.total, all.after, all.report.n], ['holds', 1, 1, [], 1]);
  const partly = testedOf(build('e'), [report(1, 'd')], deps);
  assert.deepEqual([partly.state, partly.tested, partly.total, partly.after.map((t) => `${t.key} ${t.name}`), partly.loose], ['partly', 1, 2, ['LS-5 Invented 5'], 0]);
  assert.equal(testedOf(build('b'), [report(1, 'c'), report(2, 'e')], deps).state, 'later');
  // A change without a ticket is code the tester did not see either; a new build in the folder is not.
  assert.deepEqual([testedOf(build('d'), [report(1, 'c')], deps).state, testedOf(build('d'), [report(1, 'c')], deps).loose], ['partly', 1]);
  assert.equal(testedOf(build('f', []), [report(1, 'e')], deps).state, 'holds');
});

test('the newest report whose commit is in the build is the one that counts, not a newer one that is not in it', () => {
  // Newest first, as the page gets them: the newest tested a later commit, the one before it a commit in the build.
  const got = testedOf(build('e'), [report(3, 'g'), report(2, 'd'), report(1, 'e')], deps);
  assert.deepEqual([got.report.n, got.state], [2, 'partly']);
});

test('a test older than the build before: the tickets of this build by name, what came with earlier builds as a number, the same on both screens', () => {
  const row = (tickets, over = {}) => ({ kind: 'build', at: '2027-03-09T10:00:00Z', commit: sha('e'), built: build('e').built, prs: [], status: 'ahead', more: false, counts: { prs: 1, tickets: tickets.length, lines: 0, commits: 0 }, withLines: [{ epic: null, tickets: tickets.map(card) }], withoutLines: [], ...over });
  const env = (rows) => ({ name: 'sandbox', what: '', path: 'deploy/x', more: false, pending: null, rows });
  const joined = (r) => joinTested({ releases: { environments: [env([r])] }, tests: { reports: [report(1, 'a')], unread: false, repo: true, there: false }, compare, cards, prs, issues: [] });
  const onCard = (got) => envCardsHtml({ id: 'p', tests: {} }, { branch: 'main', environments: got.releases.environments }, { ui: { ago: () => 'ago' } });
  const onTests = (got) => testsHtml({ ...d, releases: {}, tests: got.tests }, ui);
  // Ticket 5 came with this build, ticket 3 with an earlier one; both after the test.
  const got = joined(row([5]));
  const tested = got.releases.environments[0].rows[0].tested;
  assert.deepEqual([tested.state, tested.after.map((t) => t.key), tested.earlier, tested.tested, tested.total], ['partly', ['LS-5'], 1, 0, 1]);
  assert.match(onCard(got), /Merged after that test:[^]*LS-5[^]*<p>and 1 more that came with earlier builds<\/p>/);
  assert.doesNotMatch(onCard(got), /LS-3/);
  assert.match(onTests(got), /1 ticket in that build was merged after this test, and 1 more that came with earlier builds\./);
  // Nothing of its own after the test: still partly, with the number alone.
  const none = joined(row([]));
  assert.equal(none.releases.environments[0].rows[0].tested.state, 'partly');
  assert.match(onCard(none), /<p>2 tickets that came with earlier builds were merged after that test\.<\/p>/);
  assert.doesNotMatch(onCard(none), /Merged after that test:/);
  assert.match(onTests(none), /2 tickets that came with earlier builds were merged after this test\./);
  // Also when nothing else was merged: what came with an earlier build was not tested either.
  assert.equal(testedOf(build('c', []), [report(1, 'b')], deps).state, 'partly');
  // A build read in part, or one whose tickets the board does not know, cannot be split: all are named.
  for (const r of [row([5], { more: true }), row([5], { withLines: undefined, first: true })]) {
    const all = joined(r);
    assert.deepEqual([all.releases.environments[0].rows[0].tested.after.length, all.releases.environments[0].rows[0].tested.earlier], [2, 0]);
    assert.match(onTests(all), /2 tickets in that build were merged after this test\./);
  }
});

const envOf = (rows, over = {}) => ({ name: 'sandbox', what: '', path: 'deploy/x', more: false, pending: null, rows, ...over });
const buildRow = (letter, tickets, over = {}) => ({ kind: 'build', at: '2027-03-09T10:00:00Z', commit: sha(letter), built: build(letter).built, prs: [], status: 'ahead', more: false, counts: { prs: 1, tickets: tickets.length, lines: 0, commits: 0 }, withLines: [{ epic: null, tickets: tickets.map(card) }], withoutLines: [], lost: null, ...over });
const cardsOf = (releases) => envCardsHtml({ id: 'p', tests: {} }, { branch: 'main', environments: releases.environments }, { ui: { ago: () => 'ago' } });

test('an answer that was cut off, without the tickets of the build in it, gives no count on Releases and none on Tests', () => {
  // GitHub gives the oldest commits after the test: c (ticket 3) is read, e (ticket 5, this build) is not.
  const cut = () => ({ status: 'ahead', shas: [sha('b'), sha('c'), sha('d')], total: 1445 });
  const joined = (row) => joinTested({ releases: { environments: [envOf([row])] }, tests: { reports: [report(1, 'a')], unread: false, repo: true, there: false }, compare: cut, cards, prs, issues: [] });
  const got = joined(buildRow('e', [5]));
  const tested = got.releases.environments[0].rows[0].tested;
  assert.deepEqual([tested.state, tested.tested, tested.earlier, tested.after.map((t) => t.key)], ['partly', null, 0, ['LS-3']]);
  const onCard = cardsOf(got.releases);
  assert.match(onCard, /Partly in tested code[^]*LS-3[^]*And more: not all of it was read\.[^]*At least 2 changes without a ticket/);
  assert.doesNotMatch(onCard, /in the tested code|that came with earlier builds/);
  assert.deepEqual([got.tests.reports[0].builds[0].after, got.tests.reports[0].builds[0].earlier], [null, null]);
  const onTests = testsHtml({ ...d, releases: {}, tests: got.tests }, ui);
  assert.match(onTests, /More was merged after this test than the board read\./);
  assert.doesNotMatch(onTests, /tickets? in that build|that came with earlier builds/);
  // A build of which only a part was read has no count either.
  const part = joinTested({ releases: { environments: [envOf([buildRow('e', [5], { more: true })])] }, tests: { reports: [report(1, 'e')] }, compare, cards, prs, issues: [] });
  assert.equal(part.releases.environments[0].rows[0].tested.tested, null);
});

test('a build that went back names the tickets merged after the test', () => {
  // As the board gives a build that went back: no tickets of its own.
  const got = joinTested({ releases: { environments: [envOf([buildRow('e', [], { status: 'behind' })])] }, tests: { reports: [report(1, 'a')], unread: false, repo: true, there: false }, compare, cards, prs, issues: [] });
  const tested = got.releases.environments[0].rows[0].tested;
  assert.deepEqual([tested.after.map((t) => t.key), tested.earlier, tested.total], [['LS-3', 'LS-5'], 0, null]);
  const onCard = cardsOf(got.releases);
  assert.match(onCard, /Merged after that test:[^]*LS-3[^]*LS-5/);
  assert.doesNotMatch(onCard, /that came with earlier builds|in the tested code/);
  assert.match(testsHtml({ ...d, releases: {}, tests: got.tests }, ui), /2 tickets in that build were merged after this test\./);
});

test('Tests says it when Releases could not be read, and is silent in a project without the document', () => {
  const shown = (releases) => {
    const tests = { reports: [report(1, 'a')], unread: false, repo: true, there: false };
    const got = joinTested({ releases, tests, compare, cards, prs, issues: [] });
    return testsHtml({ ...d, releases: got.releases, tests: got.tests }, ui);
  };
  assert.match(shown({ doc: null, environments: [], error: 'Invented.' }), /In a build\?<\/h3><p>[^]*?Not known[^]*?Releases could not be read, so the board does not know/);
  assert.doesNotMatch(shown(null), /In a build|Releases could not be read/);
  // A document that names no folder was read: nothing to say.
  assert.doesNotMatch(shown({ environments: [envOf([], { path: null })], error: null }), /In a build|could not be read/);
});

test('a sure bug of the test is named on the build while its ticket is open; a closed ticket names and counts nothing', () => {
  const found = [{ kind: 'bug', sure: true, title: 'Invented bug' }, { kind: 'bug', sure: false, title: 'Invented doubt' }, { kind: 'bug', sure: true, title: 'Invented old bug' }];
  // The link of another report comes first: a point is tied to its ticket by report and title together.
  const links = [{ report: 2, title: 'Invented bug', issue: 3 }, { report: 1, title: 'Invented bug', issue: 9 }, { report: 1, title: 'Invented doubt', issue: 3 }, { report: 1, title: 'Invented old bug', issue: 10 }];
  const rel = { environments: [{ name: 'sandbox', path: 'deploy/x', rows: [{ kind: 'build', built: build('e').built, commit: sha('e'), withLines: [], withoutLines: [] }] }] };
  const issues = [{ number: 9, state: 'OPEN' }, { number: 10, state: 'CLOSED' }, { number: 3, state: 'OPEN' }];
  const joined = joinTested({ releases: rel, tests: { reports: [report(1, 'e', { findings: found })] }, compare, cards, prs, issues, links });
  const got = joined.releases.environments[0].rows[0].tested;
  assert.deepEqual([got.bugs.map((b) => b.key), got.found], [['LS-9'], 0]);
});

test('a sure bug without a known ticket is said as a number with a link to the report, and the build keeps its mark', () => {
  const findings = [{ kind: 'bug', sure: true, title: 'Invented bug' }, { kind: 'bug', sure: true, title: 'Invented other' }, { kind: 'bug', sure: false, title: 'Invented doubt' }];
  // A link to an issue the board has not read is no known ticket.
  const links = [{ report: 1, title: 'Invented other', issue: 77 }];
  const rel = { environments: [{ name: 'sandbox', path: 'deploy/x', rows: [{ kind: 'build', built: build('c').built, commit: sha('c'), withLines: [], withoutLines: [] }] }] };
  const got = joinTested({ releases: rel, tests: { reports: [report(1, 'c', { findings })] }, compare, cards, prs, issues: [], links }).releases.environments[0].rows[0].tested;
  assert.deepEqual([got.state, got.bugs, got.found], ['holds', [], 2]);
  const env = { name: 'sandbox', what: '', path: 'deploy/x', more: false, pending: null, rows: [{ kind: 'build', at: '2027-03-09T10:00:00Z', commit: sha('c'), built: build('c').built, prs: [], first: true, tested: got }] };
  const out = envCardsHtml({ id: 'p', tests: {} }, { branch: 'main', environments: [env] }, { ui: { ago: () => 'ago' } });
  assert.match(out, /All in tested code[^]*<a href="#\/p\/tests" data-want-spot="report-1" data-open-fold="tests\/1">The test found 2 sure bugs<\/a>/);
  assert.doesNotMatch(out, /ticket still open/);
});

test('a comparison GitHub could not give makes the line "Not known", never "All in tested code"', () => {
  for (const [gave, asking] of [[null, false], [undefined, true]]) {
    // Also when an older report could be placed: the newer one may be the one that counts.
    const got = testedOf(build('e'), [report(2, 'd'), report(1, 'c')], { at, compare: (from) => (from[0] === 'd' ? gave : compare(from, sha('e'))) });
    assert.deepEqual(got, { state: 'unknown', asking });
  }
  assert.equal(testedOf(build('e'), [report(1, null)], deps).state, 'unknown', 'a report without a commit');
  assert.equal(testedOf(build('e'), [], { ...deps, unread: true }).state, 'unknown', 'a report that could not be read');
  assert.equal(testedOf(build('a'), Array.from({ length: REPORTS + 1 }, (_, i) => report(i + 1, 'g')), deps).state, 'unknown', 'more reports than are placed');
  const cut = testedOf(build('e'), [report(1, 'd')], { at, compare: () => ({ status: 'ahead', shas: [], total: 2000 }) });
  assert.equal(cut.state, 'partly', 'more commits than were read');
});

test('per environment: in the latest build, not in it, no build, or not known', () => {
  const row = (letter) => ({ kind: 'build', built: build(letter).built, commit: sha(letter), at: '2027-03-09T10:00:00Z' });
  const env = (name, rows, over = {}) => ({ name, path: `deploy/${name}`, rows, ...over });
  const rel = { environments: [env('in', [row('e'), row('a')]), env('out', [row('b')]), env('none', []), env('nopath', [], { path: null })] };
  assert.deepEqual(buildsOf(report(1, 'd'), rel, deps).map((b) => [b.env, b.state, b.after ?? null]), [['in', 'in', 1], ['out', 'out', null], ['none', 'none', null]]);
  assert.deepEqual(buildsOf(report(1, 'd'), rel, { at, compare: () => null }).map((b) => b.state), ['unknown', 'unknown', 'none']);
  assert.deepEqual(buildsOf(report(1, 'd'), { error: 'Invented.', environments: [env('x', [])] }, deps).map((b) => b.state), ['unknown']);
});

test('a build says what of its test could not be read', () => {
  const env = (tested) => ({ name: 'sandbox', what: '', path: 'deploy/x', more: false, pending: null, rows: [{ kind: 'build', at: '2027-03-09T10:00:00Z', commit: sha('c'), built: build('c').built, prs: [], first: true, tested }] });
  const out = (tested) => envCardsHtml({ id: 'p', tests: {} }, { branch: 'main', environments: [env(tested)] }, { ui: { ago: () => 'ago' } });
  assert.match(out(testedOf(build('c'), [report(1, 'c', { findings: null })], deps)), /The points of that test cannot be read/);
  assert.match(out(testedOf(build('c'), [report(1, 'c')], { ...deps, unread: true })), /there may be a newer test/);
  assert.doesNotMatch(out(testedOf(build('c'), [report(1, 'c')], deps)), /cannot be read|could not be read/);
  // The same through the join, which hands on what could not be read and which tickets the build has.
  const row = { kind: 'build', built: build('e').built, commit: sha('e'), withLines: [{ epic: null, tickets: [card(3)] }], withoutLines: [{ epic: null, tickets: [card(5)] }] };
  const joined = joinTested({ releases: { environments: [{ name: 'sandbox', path: 'deploy/x', rows: [row] }] }, tests: { reports: [report(1, 'd')], unread: true }, compare, cards, prs, issues: [] });
  const got = joined.releases.environments[0].rows[0].tested;
  assert.deepEqual([got.unread, got.tested, got.total], [true, 1, 2]);
  // What was merged beyond tickets by name is said too, and so is why a build is not known.
  assert.match(out(testedOf(build('d'), [report(1, 'c')], deps)), /1 change without a ticket was merged after that test\./);
  assert.match(out(testedOf(build('e'), [report(1, 'd')], { at, compare: () => ({ status: 'ahead', shas: [], total: 2000 }) })), /More was merged after that test than the board read\./);
  assert.match(out({ state: 'unknown', asking: true }), /Not known[^]*still comparing/);
  assert.match(out({ state: 'unknown' }), /Not known[^]*could not tell/);
});

test('the next few comparisons are asked together with the first', () => {
  const asked = [];
  testedOf(build('e'), Array.from({ length: 6 }, (_, i) => report(i + 1, 'abcdef'[i])), { at, compare: (from) => void asked.push(from[0]) });
  assert.deepEqual(asked, ['a', 'b', 'c', 'd']);
});

test('a build that could not be compared reads "Not known" on Tests, also on the line of an older report', () => {
  const rel = { environments: [{ name: 'sandbox', path: 'deploy/x', rows: [{ kind: 'build', at: '2027-03-09T10:00:00Z', commit: sha('e'), built: build('e').built }] }] };
  const shown = (gave) => {
    const reports = [report(2, 'd'), report(1, 'd')].map((r) => ({ ...r, builds: buildsOf(r, rel, { at, compare: () => gave }) }));
    return testsHtml({ ...d, releases: {}, tests: { reports, unread: false, repo: true, there: false } }, ui);
  };
  assert.match(shown(null), /In a build\?<\/h3>[^]*Not known[^]*could not compare the tested code[^]*<summary id="report-1">[^]*Build not known/);
  assert.match(shown(undefined), /The board is still comparing\./);
  assert.match(shown({ status: 'behind', shas: [], total: 0 }), /Not in the latest build[^]*<summary id="report-1">[^]*In no latest build/);
});

test('an environment whose older commits were not read has no build seen, which is not "no build yet"', () => {
  const rel = { environments: [{ name: 'some', path: 'deploy/some', rows: [], more: true }, { name: 'none', path: 'deploy/none', rows: [] }] };
  const out = testsHtml({ ...d, releases: {}, tests: { reports: [{ ...report(1, 'd'), builds: buildsOf(report(1, 'd'), rel, deps) }], unread: false, repo: true, there: false } }, ui);
  assert.match(out, /<code>some<\/code>[^]*No build seen[^]*<code>none<\/code>[^]*No build yet/);
});

/* ---------- the pages ---------- */

const d = { id: 'p', name: 'Lemon Shop', repo: 'o/r', briefs: [], tests: {}, releases: {} };
const ui = { ago: () => 'ago', folds: {} };
const page = () => {
  const row = { kind: 'build', at: '2027-03-09T10:00:00Z', commit: sha('e'), commitUrl: '', built: sha('e').slice(0, 7), builtUrl: '', prs: [], title: 'Build', status: 'ahead', counts: { prs: 1, tickets: 2, lines: 0, commits: 0 }, withLines: [], withoutLines: [{ epic: null, tickets: [{ ...card(3), lines: null }, { ...card(5), lines: null }] }], noTicket: [], more: false };
  const releases = { doc: { path: 'docs/releases.md', url: null, title: 'Releases', text: '# Releases\n' }, branch: 'main', error: null, environments: [{ name: 'sandbox', what: 'x', path: 'deploy/x', rows: [row], more: false, pending: null }] };
  const tests = { reports: [report(2, 'd'), report(1, 'g')], unread: false, repo: true, doc: null, there: false };
  return joinTested({ releases, tests, compare, cards, prs, issues: [] });
};

test('"Was it tested?" and "In a build?" link to each other', () => {
  const { releases, tests } = page();
  const out = releasesHtml({ ...d, releases, tests }, releases, ui);
  assert.equal(out.match(/Was it tested\?/g).length, 2, 'on the card and in the opened build');
  assert.match(out, /Partly in tested code/);
  assert.match(out, /1 of the 2 tickets in the tested code[^]*Merged after that test:<\/strong><\/p><ul class="lines"><li><a href="#\/p\/board\/5"><span class="key">LS-5<\/span> Invented 5/);
  assert.match(out, /<a href="#\/p\/tests" data-want-spot="report-2" data-open-fold="tests\/2">test of 2 Mar<\/a>/);
  assert.match(out, /<summary id="build-sandbox-eeeeeee">/);
  assert.match(out, /does not say that one ticket was tested, and not that it works in an environment\./);

  const shown = testsHtml({ ...d, releases, tests }, ui);
  assert.match(shown, /In a build\?<\/h3>[^]*<code>sandbox<\/code>[^]*In the latest build[^]*merged ago\. 1 ticket in that build was merged after this test\./);
  assert.match(shown, /<a href="#\/p\/releases" data-want-spot="build-sandbox-eeeeeee" data-open-fold="releases\/sandbox\/eeeeeee" data-open-env="sandbox">Open the build on Releases<\/a>/);
  assert.match(shown, /What worked[^]*Your own steps are with the build on <a href="#\/p\/releases">Releases<\/a>\./);
  assert.match(shown, /<p id="report-2" tabindex="-1">/);
  assert.match(shown, /<summary id="report-1">[^]*In no latest build/);
  assert.match(shown, /does not say that one ticket was tested/);
});

test('on a card a long list of tickets folds after three, and an opened fold stays open', () => {
  const after = [1, 2, 3, 4, 5].map(card);
  const tested = { state: 'partly', report: { n: 1, at: '2027-03-01T10:00:00Z' }, after, loose: 0, more: false, tested: 0, total: 5, bugs: [], found: 0 };
  const env = { name: 'sandbox', what: '', path: 'deploy/x', more: false, pending: null, rows: [{ kind: 'build', at: '2027-03-09T10:00:00Z', commit: sha('c'), built: build('c').built, prs: [], first: true, tested }] };
  const out = (folds) => envCardsHtml({ id: 'p', tests: {} }, { branch: 'main', environments: [env] }, { folds, ui: { ago: () => 'ago' } });
  assert.match(out({}), /LS-3[^]*<details class="more rest" data-fold-id="tested\/sandbox\/after"><summary>and 2 more tickets<\/summary>[^]*LS-4[^]*LS-5/);
  assert.match(out({ 'tested/sandbox/after': true }), /data-fold-id="tested\/sandbox\/after" open>/);
});

test('a project with only one of the two screens shows nothing about the other', () => {
  const { releases, tests } = page();
  assert.doesNotMatch(envCardsHtml({ ...d, tests: undefined }, releases, { ui }), /tested/i);
  const out = releasesHtml({ ...d, releases, tests: undefined }, releases, ui);
  assert.doesNotMatch(out, /Was it tested|tested code|commit that was tested|#\/p\/tests/);
  const none = joinTested({ releases: null, tests: { reports: [report(1, 'd')] }, compare, cards, prs, issues: [] });
  assert.equal(none.tests.reports[0].builds, undefined);
  // A releases document whose environments have no folder has no builds either.
  const nopath = joinTested({ releases: { environments: [{ name: 'sandbox', path: null, rows: [] }] }, tests: { reports: [report(1, 'd')] }, compare, cards, prs, issues: [] });
  assert.equal(nopath.tests.reports[0].builds, undefined);
  const shown = testsHtml({ ...d, releases: null, tests: { ...tests, reports: none.tests.reports } }, ui);
  assert.doesNotMatch(shown, /In a build|Releases|commit a build/);
});

test('the counts of the latest report, and what "Never tested" says', () => {
  const found = [{ kind: 'bug', sure: true }, { kind: 'bug', sure: false }, { kind: 'bug', sure: false }, { kind: 'question' }].map((f, i) => ({ title: `F${i}`, steps: [], ...f }));
  const tests = (reports) => ({ reports, unread: false, repo: true, there: false });
  const out = testsHtml({ ...d, releases: null, tests: tests([report(1, 'd', { findings: found, checked: ['x', 'y', 'z'], note: 'Invented.' })]) }, ui);
  const row = /<ul class="facts counts">[^]*?<\/ul>/.exec(out)[0].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.equal(row.trim(), '3 worked 1 sure bug 2 other bugs 0 improvements 1 question Not tested in words below');
  const unreadable = testsHtml({ ...d, tests: tests([report(1, 'd', { findings: null, checked: null })]) }, ui);
  assert.equal(unreadable.match(/<li class="unknown"><b>\?<\/b>/g).length, 5);
  assert.match(testsHtml({ ...d, releases: {}, tests: tests([]) }, ui), /when every ticket of an epic is merged, or when you ask the lead\. On Releases a build then says “No test report”\./);
  assert.doesNotMatch(testsHtml({ ...d, releases: null, tests: tests([]) }, ui), /On Releases/);
});

/* ---------- asking GitHub ---------- */

/** What `gh` says of a commit GitHub does not have. */
const absent = () => Object.assign(new Error('Invented.'), { stderr: 'gh: Not Found (HTTP 404)' });

test('for a commit GitHub does not have the board waits longer each time, a later answer is still found, and another pair does not wait', async () => {
  let time = 0;
  let fail = true;
  const asked = [];
  const ask = compareStore(async (repo, from) => {
    asked.push(from);
    if (fail && from === 'a') throw absent();
    return { status: 'ahead', shas: [], total: 0 };
  }, { now: () => time })('o/r');
  const failed = async () => {
    ask('a', 'b');
    await sleep(0);
  };
  await failed();
  // A minute, ten minutes, an hour, and an hour again: asked at the end of each wait and not before.
  for (const [i, wait] of [60_000, 600_000, 3_600_000].entries()) {
    time += wait - 1;
    await failed();
    assert.equal(asked.length, i + 1, `not before the end of wait ${i + 1}`);
    time += 1;
    await failed();
    assert.equal(asked.length, i + 2, `asked after wait ${i + 1}`);
  }
  ask('c', 'd');
  assert.equal(asked.length, 5, 'another pair is asked at once');
  fail = false;
  time += 3_600_000 - 1;
  assert.equal(ask('a', 'b'), null);
  assert.equal(asked.length, 5, 'the fourth failure waits an hour too');
  time += 1;
  await failed();
  assert.equal(ask('a', 'b').status, 'ahead');
});

test('after any other failure the board asks again after the short wait, so an answer is there soon after GitHub is back', async () => {
  for (const away of [5, 12, 45]) {
    let time = 0;
    const ask = compareStore(async () => {
      if (time < away * 60_000) throw Object.assign(new Error('Invented.'), { stderr: 'error connecting to api.github.com' });
      return { status: 'ahead', shas: [], total: 0 };
    }, { now: () => time })('o/r');
    // A page looks every half minute.
    while (!ask('a', 'b')) {
      await sleep(0);
      time += 30_000;
      assert.ok(time <= (away + 2) * 60_000, `no answer two minutes after GitHub was back from ${away} minutes away`);
    }
  }
});

test('after a used up limit the board asks again when that limit ends, and a commit it has not stays on its long wait after another failure', async () => {
  let time = 0;
  let error = null;
  let asked = 0;
  const ask = compareStore(async () => {
    asked++;
    throw error;
  }, { now: () => time })('o/r');
  const look = async () => {
    ask('a', 'b');
    await sleep(0);
  };
  error = Object.assign(new Error('Invented.'), { limitUntil: 1_200_000 });
  await look();
  time = 1_199_999;
  await look();
  assert.equal(asked, 1, 'not before the limit ends');
  time = 1_200_000;
  error = absent();
  await look();
  assert.equal(asked, 2);
  time += 60_000;
  await look();
  time += 600_000;
  error = new Error('Invented.');
  await look();
  assert.equal(asked, 4);
  time += 60_000;
  error = absent();
  await look();
  assert.equal(asked, 5, 'the other failure waited a minute');
  time += 3_600_000 - 1;
  await look();
  assert.equal(asked, 5, 'the third time GitHub said it has no such commit: an hour');
});

test('a page does not wait for a comparison, a failed one is asked again after a minute, and an answer is kept', async () => {
  let time = 0;
  let fail = true;
  const asked = [];
  const ask = compareStore(async (repo, from) => {
    asked.push(from);
    if (fail) throw new Error('Invented.');
    return { status: 'ahead', shas: [], total: 0 };
  }, { now: () => time, atOnce: 1 })('o/r');
  assert.equal(ask('a', 'b'), undefined);
  assert.equal(ask('a', 'b'), undefined, 'asked once, not twice');
  await sleep(0);
  assert.equal(ask('a', 'b'), null);
  time = 59_000;
  assert.equal(ask('a', 'b'), null);
  assert.equal(asked.length, 1);
  fail = false;
  time = 61_000;
  assert.equal(ask('a', 'b'), null, 'still "could not" until the answer is there');
  await sleep(0);
  assert.equal(ask('a', 'b').status, 'ahead');
  assert.equal(ask('a', 'b').status, 'ahead');
  assert.equal(asked.length, 2);
  ask('c', 'd');
  ask('e', 'f');
  assert.equal(asked.length, 3, 'one at a time');
});

test('the server joins the reports of this computer to the builds, and counts the sure bug it has no ticket for', async (t) => {
  const releases = '# Releases\n\n## Environments\n- `sandbox`: x\n  - path: `deploy/x`\n';
  const made = pull(5, { state: 'MERGED', mergedAt: '2026-05-03T10:00:00Z', mergeCommit: { oid: sha('e') }, body: 'Built from: ddddddd' });
  const history = [{ oid: sha('e'), committedDate: made.mergedAt, messageHeadline: made.title, associatedPullRequests: { nodes: [{ number: 5, title: made.title, url: made.url, body: made.body, state: 'MERGED', mergedAt: made.mergedAt, mergeCommit: made.mergeCommit }] } }];
  const prepare = async (dir) => {
    await mkdir(join(dir, 'data', 'p', 'tests'), { recursive: true });
    await writeFile(join(dir, 'data', 'p', 'tests', '1.json'), JSON.stringify({ createdAt: '2026-05-04T10:00:00Z', commit: sha('d'), asked: 'Invented.', findings: [{ kind: 'bug', sure: true, title: 'Invented bug', status: 'open' }] }));
  };
  const b = await board(t, { start: { releases, history, issues: [], prs: [made] }, prepare });
  const tested = async () => (await b.get()).releases.environments[0].rows[0].tested;
  let got = await tested();
  for (let i = 0; got.asking && i < 50; i++) {
    await sleep(100);
    got = await tested();
  }
  // The stand-in says of every comparison: ahead, with no commits.
  assert.deepEqual([got.state, got.report.n, got.bugs, got.found], ['holds', 1, [], 1]);
  const shown = (await b.get()).tests.reports[0].builds;
  assert.deepEqual(shown.map((x) => [x.env, x.state]), [['sandbox', 'in']]);
});
