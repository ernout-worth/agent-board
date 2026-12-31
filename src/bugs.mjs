// The bugs that were found after merging (AB-131): bug reports of the app, bugs you typed on Input and bugs of the tester, per period. It counts a bug
// on the day it was found and never says which change it came from: nobody knows that for sure. Pure: it gets what the board
// read, reads no file and asks GitHub nothing.
import { buildFeedback } from './feedback.mjs';
import { periodOf, periodsAt } from './periods.mjs';

/** What the user did with a point of a test report that says they picked it: sent it to Input, asked for a ticket, or got one. */
const PICKED = ['picked', 'asked', 'posted'];

/**
 * The bugs on Input, from the app ('app') or typed there by the user ('you'), the rejected ones too. An issue written on
 * GitHub by hand has no label of Input and is not one. None unless GitHub said the repository is private.
 */
function inputBugs(issues, isPrivate, cards) {
  const items = buildFeedback({ issues, isPrivate, cards })?.items ?? [];
  return items
    .filter((x) => x.type === 'bug')
    .map((x) => ({ from: x.source === 'app' ? 'app' : 'you', at: Date.parse(x.createdAt), title: x.name, number: x.number, url: x.url, card: x.ticket?.id ?? null, report: null, rejected: x.column === 'rejected' }));
}

/** Capitals, spaces and a full stop at the end make no other finding. */
const sameAs = (title) => title.toLowerCase().replace(/\s+/g, ' ').replace(/[ .]+$/, '').trim();

/**
 * What the user did decides, the last time first: every click leaves a file of its own, also for the same point. A ticket
 * that is there stays, whatever is dropped later. Without a click it is up to the tester: it counts when they were sure.
 */
function counts(bug) {
  if (bug.records.some((s) => s.status === 'posted')) return true;
  const time = (s) => Date.parse(s.at) || 0;
  // At the same time, or without a time, a drop wins.
  const [last] = bug.records.filter((s) => s.status === 'dropped' || PICKED.includes(s.status))
    .sort((a, b) => time(b) - time(a) || (b.status === 'dropped') - (a.status === 'dropped'));
  return last ? last.status !== 'dropped' : bug.sure;
}

/**
 * The bugs of the test reports. A finding is the same as one of another report by its title, and counts once, on the day of
 * the first report with a date that names it as a bug. A solved one was found all the same. A bug that only stands in
 * reports without a date is on no day, so it is in no period.
 */
export function testerBugs(reports, saved, cards) {
  const found = new Map(); // title -> the finding over all reports
  const dated = reports.map((r) => ({ ...r, time: Date.parse(r.at) })).sort((a, b) => (a.time || Infinity) - (b.time || Infinity) || a.n - b.n);
  for (const report of dated) {
    for (const [i, f] of (report.findings ?? []).entries()) {
      if (f.kind !== 'bug') continue;
      const title = f.title?.trim() || null;
      // Without a title there is nothing to know it by: it stands on its own.
      const key = title ? sameAs(title) : `${report.n}/${i}`;
      const bug = found.get(key) ?? { title, at: report.time, report: report.n, sure: false, records: [] };
      found.set(key, bug);
      bug.sure ||= f.sure === true;
      bug.records.push(...saved.filter((s) => title && s.report === report.n && sameAs(s.title ?? '') === key));
    }
  }
  return [...found.values()]
    .filter((bug) => Number.isFinite(bug.at) && counts(bug))
    .map((bug) => {
      const ticket = bug.records.find((s) => s.status === 'posted' && Number.isInteger(s.issue));
      const card = ticket && cards.find((c) => c.number === ticket.issue);
      return { from: 'tester', at: bug.at, title: bug.title, number: ticket?.issue ?? null, url: ticket?.url?.startsWith?.('https://github.com/') ? ticket.url : null, card: card?.id ?? null, report: bug.report };
    });
}

/** Where reports of the app stand: 'yes', 'none' (none came in yet), 'public' (the board handles none) or 'unknown' (GitHub was not read). */
function appSource(issues, isPrivate, hasRepo) {
  if (!hasRepo) return 'none';
  if (isPrivate !== true) return isPrivate === false ? 'public' : 'unknown';
  return buildFeedback({ issues, isPrivate }).items.some((x) => x.source === 'app') ? 'yes' : 'none';
}

/**
 * `issues`, `isPrivate` and `cards` as the board has them; `isPrivate` null while GitHub was never read. `hasRepo` whether the
 * project has a repository. `tester` whether the role is on. `tests` as `testsOfPage` gives them, `saved` the files of
 * data/<project>/test-points/, `savedUnread` whether one of those can't be read.
 *
 * Gives { periods, state, app, you, tester, last, before, unreadReports, unreadDropped }:
 *  - `state`: 'counted'; 'not-measured' (no tester, no bug reports and no bug typed: nobody tells the board about a bug); or 'unknown'
 *    (GitHub was not read and there is no tester, so that can't be told apart yet);
 *  - `app`: as `appSource`; `you`: whether the user ever typed a bug on Input; `tester`: whether there is a tester or a test report;
 *  - `last` and `before`: { list, testReports, atLeast }. `list` is the newest first; `testReports` says how many test reports
 *    are of that period, so "none found" and "nothing was tested" stay apart; `atLeast` that there may be more than the list;
 *  - `unreadReports`: a test report, its findings or its date can't be read; `unreadDropped`: a saved click can't be read, so a bug you dropped may count, and one you picked may not.
 * A bug is { from: 'app' | 'you' | 'tester', at, title, number, url, card, report }.
 */
export function bugsFound({ issues = [], isPrivate = null, hasRepo = true, cards = [], tester = false, tests = { reports: [], unread: false }, saved = [], savedUnread = false, now = Date.now() }) {
  const periods = periodsAt(now);
  const app = appSource(issues, isPrivate, hasRepo);
  const unreadReports = Boolean(tests.unread) || tests.reports.some((r) => !r.findings || !Number.isFinite(Date.parse(r.at)));
  const hasTester = tester || tests.reports.length > 0 || Boolean(tests.unread);
  const input = inputBugs(issues, isPrivate, cards);
  const you = input.some((x) => x.from === 'you');
  const state = app === 'yes' || you || hasTester ? 'counted' : app === 'unknown' ? 'unknown' : 'not-measured';
  const bugs = [...input.filter((x) => !x.rejected).map(({ rejected, ...bug }) => bug), ...testerBugs(tests.reports, saved, cards)].sort((a, b) => b.at - a.at);
  const period = (name) => ({
    list: bugs.filter((bug) => periodOf(bug.at, periods) === name),
    testReports: tests.reports.filter((r) => periodOf(r.at, periods) === name).length,
    atLeast: unreadReports || app === 'unknown',
  });
  return { periods, state, app, you, tester: hasTester, last: period('last'), before: period('before'), unreadReports, unreadDropped: savedUnread };
}
