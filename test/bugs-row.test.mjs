import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bugsRowHtml, BUGS_COUNTED } from '../public/bugs-row.js';
import { bugsFound } from '../src/bugs.mjs';

const at = (month, day) => new Date(2026, month, day, 12).getTime();
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
// Another ticket stands first: a bug goes to its own.
const d = { id: 'lemon', cards: [{ id: '3', number: 3, key: 'LS-3' }, { id: '7', number: 7, key: 'LS-7' }] };
const period = (more = {}) => ({ list: [], testReports: 1, atLeast: false, ...more });
const bugs = (more = {}) => ({ state: 'counted', app: 'yes', you: false, tester: true, last: period(), before: period(), unreadReports: false, unreadDropped: false, ...more });
const bug = (more) => ({ from: 'app', at: at(11, 26), title: 'Invented bug', number: null, url: null, card: null, report: null, ...more });
const row = (more, ui) => bugsRowHtml(d, bugs(more), ui);

test('the row says how many now and before, and opens to each bug with its day, who found it and its own link', () => {
  const list = [bug({ card: '7', number: 7, from: 'you' }), bug({ number: 31 }), bug({ from: 'tester', at: at(11, 21), report: 3 })];
  const html = row({ last: period({ list }), before: period({ list: [bug()] }) });
  assert.match(words(html), /^Bugs found 3 found after merging\. Before: 1\./);
  assert.match(html, /^<details class="tm-row" data-fold-id="team\/bugs"><summary id="team-bugs">/);
  assert.match(html, /href="#\/lemon\/team\/7"><span class="key">LS-7<\/span> Invented bug<\/a> <span class="muted">reported 26 Dec, by you</);
  assert.match(html, /href="#\/lemon\/feedback\/31">Invented bug<\/a> <span class="muted">reported 26 Dec</);
  assert.match(html, /href="#\/lemon\/tests" data-want-spot="report-3" data-open-fold="tests\/3">Invented bug<\/a> <span class="muted">found 21 Dec, by the tester</);
  assert.match(row({ last: period({ list }) }, { folds: { 'team/bugs': true } }), /data-fold-id="team\/bugs" open>/);
});

test('a title is shown as text, never as HTML', () => {
  const html = row({ last: period({ list: [bug({ number: 3, title: '<img src=x onerror=alert(1)>' })] }) });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x/);
});

test('"Not measured", "None reported" and a report that can’t be read each have their own sentence', () => {
  assert.match(words(row({ state: 'not-measured', app: 'none', tester: false })), /^Bugs found Not measured: this project has no tester and no bug reports/);
  assert.match(words(row()), /^Bugs found None reported\. Before: none reported\.$/);
  const unread = words(row({ unreadReports: true, last: period({ atLeast: true }), before: period({ atLeast: true }) }));
  assert.match(unread, /None seen, but a test report can’t be read, so there may be some\. Before: none seen/);
  assert.doesNotMatch(unread, /None reported|none reported/);
  assert.match(words(row({ unreadReports: true, last: period({ atLeast: true, list: [bug({ number: 1 })] }) })), /At least 1 found after merging\. A test report can’t be read/);
});

test('nothing tested is not "none found", and a public repository, an unread GitHub and an unread click are said', () => {
  const nobody = { app: 'none', last: period({ testReports: 0 }), before: period({ testReports: 0 }) };
  assert.match(words(row(nobody)), /Nobody looked: .* Before: nobody looked\./);
  assert.match(words(row({ ...nobody, you: true })), /None reported\. Before: none reported\./);
  assert.match(words(row({ app: 'public' })), /Reports from the app are not counted/);
  assert.match(words(row({ ...nobody, app: 'public' })), /Nobody looked: no test report is of these days\. Before: nobody looked\./);
  assert.match(words(row({ state: 'not-measured', app: 'public', tester: false })), /Not measured: this project has no tester\. Reports from the app are not counted/);
  assert.match(words(row({ state: 'unknown', app: 'unknown' })), /Not known\. GitHub has not been read yet\./);
  assert.match(words(row({ app: 'unknown', last: period({ atLeast: true }) })), /None seen, but the board can’t tell yet\..*Reports from the app are not known yet\./);
  assert.match(words(row({ unreadDropped: true })), /can be too high or too low/);
});

test('what the counting gives is what the row reads, and the explanation says a title is how a bug is known', () => {
  const report = { n: 2, at: new Date(at(11, 20)).toISOString(), findings: [{ kind: 'bug', sure: true, title: 'Invented bug of a test' }] };
  const found = bugsFound({ hasRepo: false, tester: true, tests: { reports: [report], unread: false }, now: at(11, 28) });
  assert.match(bugsRowHtml(d, found), /data-open-fold="tests\/2">Invented bug of a test<\/a> <span class="muted">found 20 Dec, by the tester</);
  assert.match(BUGS_COUNTED, /recognised by its title/);
  assert.match(BUGS_COUNTED, /also reported on Input counts for each/);
});

test('every rule of its style sheet stays inside the part of the last 14 days', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = (await readFile(new URL('../public/bugs-row.css', import.meta.url), 'utf8')).replace(/\/\*.*?\*\//gs, '');
  for (const [, selectors] of css.matchAll(/([^{}]+)\{/g)) for (const s of selectors.split(',')) assert.match(s.trim(), /^\.tm-days /);
});
