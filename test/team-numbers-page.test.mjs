// "The last 14 days" on Team (AB-127): what the page says. Every ticket here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { numbersHtml, NUMBERS_COUNTED } from '../public/team-numbers.js';
import { buildBoard } from '../src/board.mjs';
import { teamNumbers } from '../src/team-numbers.mjs';
import { demoTeamData } from './demo-team.mjs';

const now = new Date(2026, 11, 28, 15, 30).getTime();
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,:])/g, '$1').trim();
const card = (id) => ({ id: String(id), number: id, key: `LS-${id}`, name: `Ticket ${id}` });
const period = (from, to) => ({ from: new Date(2026, from[0], from[1]).getTime(), to: new Date(2026, to[0], to[1]).getTime() });
const none = { tickets: 0, of: 0, unreviewed: 0, atLeast: false, list: [] };
const nothing = { points: 0, tickets: 0, of: 0, noReport: 0, unread: 0, shared: false, list: [] };
const numbers = (more = {}) => ({
  periods: { last: period([11, 15], [11, 29]), before: period([10, 30], [11, 15]) },
  any: true,
  finished: { last: 9, before: 4 },
  rounds: {
    last: { tickets: 2, of: 9, atLeast: true, list: [{ id: '1', rounds: 3, atLeast: false }, { id: '2', rounds: 1, atLeast: true }] },
    before: { tickets: 1, of: 4, atLeast: false, list: [] },
  },
  findings: {
    last: { points: 20, tickets: 8, of: 8, noReport: 1, list: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: String(n), count: n > 6 ? 1 : n === 6 ? 2 : 4 })) },
    before: { points: 5, tickets: 3, of: 4, noReport: 0, list: [] },
  },
  kinds: [{ kind: 'test', last: { points: 9, tickets: 6 }, before: { points: 0, tickets: 0 } }, { kind: 'none', last: { points: 1, tickets: 1 }, before: { points: 2, tickets: 1 } }],
  comesBack: { kind: 'test', tickets: 6 },
  ...more,
});
const page = (more = {}, ui) => numbersHtml({ id: 'lemon', repo: 'o/r', cards: [1, 2, 3, 4, 5, 6, 7, 8].map(card), asOf: null, numbers: numbers(), ...more }, { now, ...ui });

test('the heading has both periods, and each row the number, the number before and its tickets', () => {
  const html = page();
  const text = words(html);
  assert.match(text, /15 to 28 December, 9 finished tickets · next to 30 November to 14 December, 4 finished tickets/);
  assert.match(text, /Repair rounds At least 2 tickets went back to the coder after a review\. Before: 1 of 4\./);
  assert.match(text, /LS-1 Ticket 1 3 rounds LS-2 Ticket 2 at least 1 round/);
  assert.match(text, /Findings in reviews 20 findings, in 8 tickets\. 1 ticket had no report and is not counted\. Before: 5, in 3 of 4\./);
  assert.match(text, /LS-5 Ticket 5 4 findings And 3 tickets with 1 or 2 findings: LS-6 · LS-7 · LS-8 /);
  assert.equal(html.match(/<li>/g).length, 2 + 5);
  assert.match(html, /<details class="tm-row" data-fold-id="team\/rounds"><summary id="team-rounds">/);
  assert.match(html, /<a id="team-rounds-1" href="#\/lemon\/team\/1">/);
  assert.match(page({}, { folds: { 'team/findings': true } }), /data-fold-id="team\/findings" open/);
});

test('the findings have their two sentences, the table per kind for both periods and the kind that comes back the most', () => {
  const text = words(page());
  assert.match(text, /Many findings can also mean the reviewer looked well\. A review without findings is fine too\./);
  assert.match(text, /Comes back the most: Test missing, in 6 tickets\./);
  assert.match(text, /Kind Last 14 days Before Test missing 9 in 6 tickets none No kind 1 in 1 ticket 2 in 1 ticket/);
  assert.doesNotMatch(words(page({ numbers: numbers({ comesBack: null }) })), /Comes back the most/);
  assert.doesNotMatch(text, /add up to more/);
  const { findings } = numbers();
  assert.match(words(page({ numbers: numbers({ findings: { ...findings, last: { ...findings.last, shared: true } } }) })), /So the tickets can add up to more than the total\./);
});

test('the line of the tickets after the fifth keeps "at least", and no review is not "no round"', () => {
  const list = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), rounds: 1, atLeast: true }));
  const many = words(page({ numbers: numbers({ rounds: { last: { tickets: 7, of: 7, unreviewed: 2, atLeast: false, list }, before: { ...none, unreviewed: 4 } } }) }));
  assert.match(many, /And 2 tickets with at least 1 round: LS-6 · LS-7/);
  assert.match(many, /2 tickets had no review and are not counted\. Before: no ticket had a review\./);
  const blind = words(page({ numbers: numbers({ rounds: { last: { ...none, unreviewed: 9 }, before: none } }) }));
  assert.match(blind, /No finished ticket had a review, so the board can’t tell\./);
  assert.doesNotMatch(blind, /No ticket went back/);
  const earlier = words(page({ numbers: numbers({ rounds: { last: { ...none, of: 9 }, before: { ...none, of: 1, atLeast: true } } }) }));
  assert.match(earlier, /Before: none seen, but the board can’t tell for every ticket\./);
  assert.doesNotMatch(earlier, /at least 0/);
});

test('a period before with an empty report is not one without reports, and an unread report is said', () => {
  const { findings } = numbers();
  const say = (last, before) => words(page({ numbers: numbers({ findings: { last: { ...findings.last, ...last }, before: { ...nothing, ...before } } }) }));
  assert.match(say({}, { of: 1, noReport: 1 }), /Before: no finding in 1 ticket with a report\./);
  assert.match(say({ unread: 1 }, {}), /1 ticket has a report the board can’t read and is not counted\./);
  assert.match(say({ of: 0, noReport: 0, unread: 2 }, { unread: 1 }), /There is nothing the board can count\. 2 tickets have a report the board can’t read and are not counted\. Before: there is nothing the board can count, for 1 ticket with a report it can’t read\./);
});

test('findings and rounds are never coloured or marked', () => {
  assert.doesNotMatch(page(), /mark|tag|is-|style=|[▲▼]/);
});

test('a new project, no report, and no ticket in these 14 days are said in words, never as 0 findings', () => {
  assert.match(words(page({ numbers: numbers({ any: false }) })), /Nothing to show yet The numbers start with the first merged ticket\. From 10 finished tickets in two periods of 14 days, the board also says what goes better or worse\./);
  const unreported = words(page({ numbers: numbers({ findings: { last: { ...nothing, noReport: 9 }, before: { ...nothing, noReport: 4 } }, kinds: [], comesBack: null }) }));
  assert.match(unreported, /No finished ticket had a report, so there is nothing to count\. Before: no ticket had a report\./);
  assert.doesNotMatch(unreported, /0 findings/);
  const quiet = words(page({ numbers: numbers({ finished: { last: 0, before: 4 }, rounds: { last: none, before: none } }) }));
  assert.match(quiet, /no finished ticket · next to/);
  assert.match(quiet, /No ticket was finished in these 14 days\./);
  assert.doesNotMatch(quiet, /What goes wrong/);
  const unsure = words(page({ numbers: numbers({ rounds: { last: { ...none, of: 9, atLeast: true }, before: none } }) }));
  assert.match(unsure, /None seen, but the board can’t tell for every ticket\. Before: no ticket was finished\./);
});

test('while GitHub can’t be read the page says until when the numbers run, and never read says so', () => {
  assert.match(words(page({ asOf: new Date(2026, 11, 28, 14, 10).getTime() })), /GitHub can’t be read right now\. These numbers run until today 14:10\./);
  assert.match(words(page({ asOf: new Date(2026, 11, 3, 9, 5).getTime() })), /run until 3 Dec 09:05\./);
  assert.match(words(page({ numbers: null })), /Not known\. GitHub has not been read yet/);
  assert.match(words(page({ repo: null })), /no repository on GitHub/);
  assert.match(NUMBERS_COUNTED, /A finished ticket[\s\S]*A finding[\s\S]*A repair round/);
});

test('the invented project of the demo has 21 and 19 finished tickets, with its findings and rounds', () => {
  const issue = (number, title, over) => ({ number, title, url: '', labels: [], ...over });
  const pull = (number, title, over) => ({ number, title, url: '', body: '', headSha: 'a'.repeat(40), checks: [], files: [], createdAt: over.mergedAt, ...over });
  const data = demoTeamData({ repo: 'o/r', issue, pull, now });
  const { cards } = buildBoard({ repo: 'o/r', issues: data.issues, prs: data.prs, sessions: [], reports: data.reports, security: data.security });
  const got = teamNumbers({ cards, ...data, now });
  assert.deepEqual(got.finished, { last: 21, before: 19 });
  assert.deepEqual([got.rounds.last.tickets, got.rounds.before.tickets], [3, 10]);
  const { last, before } = got.findings;
  assert.deepEqual([last.points, last.tickets, last.noReport, before.points, before.tickets], [31, 15, 1, 29, 13]);
  assert.deepEqual(got.kinds.map((k) => [k.kind, k.last.points, k.last.tickets, k.before.points, k.before.tickets]), [
    ['ticket', 4, 4, 6, 4], ['bug', 7, 5, 8, 6], ['test', 9, 6, 4, 3], ['duplicate', 3, 3, 0, 0], ['docs', 5, 4, 6, 5], ['choice', 3, 2, 5, 3],
  ]);
});

test('without the kept review rounds the row says it can\u2019t tell, and two facts about the days before start once with "Before"', () => {
  const html = page({ numbers: numbers({ rounds: null }) });
  assert.match(words(html), /Repair rounds The board can\u2019t read the kept review rounds, so it can\u2019t tell\./);
  assert.match(html, /<p class="tm-row" id="team-rounds">/);
  const unread = numbers();
  unread.findings.before = { ...nothing, unread: 1 };
  const said = words(page({ numbers: unread }));
  assert.match(said, /Before: there is nothing the board can count, for 1 ticket with a report it can\u2019t read\./);
  assert.equal(said.match(/Before[:,] there|Before, /g).length, 1);
});

test('after a start, while GitHub is being read, the page says until when the numbers run and not that GitHub fails', () => {
  const said = words(page({ asOf: now - 3_600_000, reading: true }));
  assert.match(said, /These numbers run until today 14:30\. The board is reading GitHub now\./);
  assert.doesNotMatch(said, /can’t be read/);
});

test('the bugs found after merging stand between the repair rounds and the findings, also in 14 days without a finished ticket', () => {
  const bugs = { state: 'counted', app: 'yes', you: false, tester: false, unreadReports: false, unreadDropped: false, last: { list: [], testReports: 0, atLeast: false }, before: { list: [], testReports: 0, atLeast: false } };
  const html = page({ numbers: numbers({ bugs }) });
  assert.ok(html.indexOf('id="team-rounds"') < html.indexOf('id="team-bugs"') && html.indexOf('id="team-bugs"') < html.indexOf('id="team-findings"'));
  assert.match(words(page({ numbers: numbers({ bugs, finished: { last: 0, before: 4 } }) })), /What goes wrong Bugs found None reported\./);
  assert.match(NUMBERS_COUNTED, /A bug nobody reported is not here\./);
});

test('merge conflicts stand first, say "at least", "None seen" or why it is not measured, and never a bare 0', () => {
  const period1 = (more) => ({ why: null, of: 9, tickets: 0, list: [], unread: 0, ...more });
  const row = (last, before = period1()) => page({ numbers: numbers({ conflicts: { last, before } }) });
  const said = (last, before) => words(row(last, before));
  const seen = row(period1({ tickets: 2, list: [{ id: '1', count: 2 }, { id: '2', count: 1 }] }), period1({ tickets: 1, of: 4 }));
  assert.ok(seen.indexOf('id="team-conflicts"') < seen.indexOf('id="team-rounds"'));
  assert.match(words(seen), /Merge conflicts At least 2 tickets had one\. Before: at least 1 of 4\. .*2 conflicts.*1 conflict\b/);
  assert.match(seen, /<a id="team-conflicts-1" href="#\/lemon\/team\/1">/);
  assert.match(said(period1()), /Merge conflicts None seen\. Before: none seen\./);
  assert.match(said(period1({ unread: 1 }), period1({ unread: 2 })), /None seen, but the board can’t read what it kept of 1 ticket\. Before: none seen, but the board can’t read what it kept of 2 tickets\./);
  const off = { kind: 'off', from: new Date(2026, 11, 18, 12).getTime(), to: new Date(2026, 11, 24, 12).getTime() };
  const gone = row(period1({ why: off, tickets: 1, list: [{ id: '1', count: 1 }] }), period1({ why: { kind: 'since', at: new Date(2026, 11, 20).getTime() } }));
  assert.match(words(gone), /Merge conflicts Not measured: the board was not looking from 18 December until 24 December, so it can’t say how many there were\. Before: not measured, the board keeps merge conflicts only since 20 December\./);
  // Without a count there is no list: a part would read as all of them.
  assert.match(gone, /<p class="tm-row" id="team-conflicts">/);
  assert.match(said(period1({ why: { kind: 'never' } }), period1({ of: 0 })), /Not measured: the board has not kept merge conflicts yet\. Before: no ticket was finished\./);
  assert.match(said(period1({ why: { kind: 'unread' } })), /can’t read since when it kept merge conflicts/);
  for (const html of [seen, gone, row(period1())]) assert.doesNotMatch(words(html).match(/Merge conflicts.*?(?=Repair rounds)/)[0], /\b0\b/);
  assert.match(NUMBERS_COUNTED, /the text says “at least”/);
});
