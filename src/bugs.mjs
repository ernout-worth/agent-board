// The bugs that were found after merging (AB-131): bug reports of the app and bugs of the tester, per period. It counts a bug
// on the day it was found and never says which change it came from: nobody knows that for sure. Pure: it gets what the board
// read, reads no file and asks GitHub nothing.
import { buildFeedback } from './feedback.mjs';
import { periodOf, periodsAt } from './periods.mjs';

/** What the user did with a point of a test report that says they picked it: sent it to Input, asked for a ticket, or got one. */
const PICKED = ['picked', 'asked', 'posted'];

/** The reports from the app that are bugs and were not rejected. None unless GitHub said the repository is private. */
function appBugs(issues, isPrivate, cards) {
  const items = buildFeedback({ issues, isPrivate, cards })?.items ?? [];
  return items
    .filter((x) => x.source === 'app' && x.type === 'bug' && x.column !== 'rejected')
    .map((x) => ({ from: 'app', at: Date.parse(x.createdAt), title: x.name, number: x.number, url: x.url, card: x.ticket?.id ?? null, report: null }));
}

/**
 * The bugs of the test reports. A finding is the same as one of another report by its title, and counts once, on the day of
 * the first report that names it as a bug. It counts when the user picked it in any report, or when the tester was sure of it
 * and the user dropped it in none. A solved one was found all the same.
 */
function testerBugs(reports, saved, cards) {
  const found = new Map(); // title -> the finding over all reports
  const dated = reports.map((r) => ({ ...r, time: Date.parse(r.at) })).sort((a, b) => a.time - b.time || a.n - b.n);
  for (const report of dated) {
    for (const [i, f] of (report.findings ?? []).entries()) {
      if (f.kind !== 'bug') continue;
      const title = f.title?.trim() || null;
      // Without a title there is nothing to know it by: it stands on its own.
      const key = title ?? `${report.n}/${i}`;
      const bug = found.get(key) ?? { title, at: report.time, report: report.n, sure: false, records: [] };
      found.set(key, bug);
      bug.sure ||= f.sure === true;
      bug.records.push(...saved.filter((s) => title && s.report === report.n && s.title?.trim() === title));
    }
  }
  return [...found.values()]
    // A pick is later than a drop: a dropped point of one report can't be picked, only the same one of another report.
    .filter((bug) => bug.records.some((s) => PICKED.includes(s.status)) || (bug.sure && !bug.records.some((s) => s.status === 'dropped')))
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
 * Gives { periods, state, app, tester, last, before, unreadReports, unreadDropped }:
 *  - `state`: 'counted'; 'not-measured' (no tester and no bug reports: nobody tells the board about a bug); or 'unknown'
 *    (GitHub was not read and there is no tester, so that can't be told apart yet);
 *  - `app`: as `appSource`; `tester`: whether there is a tester or a test report;
 *  - `last` and `before`: { list, testReports, atLeast }. `list` is the newest first; `testReports` says how many test reports
 *    are of that period, so "none found" and "nothing was tested" stay apart; `atLeast` that there may be more than the list;
 *  - `unreadReports`: a test report or its findings can't be read; `unreadDropped`: a bug you dropped may count again.
 * A bug is { from: 'app' | 'tester', at, title, number, url, card, report }.
 */
export function bugsFound({ issues = [], isPrivate = null, hasRepo = true, cards = [], tester = false, tests = { reports: [], unread: false }, saved = [], savedUnread = false, now = Date.now() }) {
  const periods = periodsAt(now);
  const app = appSource(issues, isPrivate, hasRepo);
  const unreadReports = Boolean(tests.unread) || tests.reports.some((r) => !r.findings);
  const hasTester = tester || tests.reports.length > 0 || Boolean(tests.unread);
  const state = app === 'yes' || hasTester ? 'counted' : app === 'unknown' ? 'unknown' : 'not-measured';
  const bugs = [...appBugs(issues, isPrivate, cards), ...testerBugs(tests.reports, saved, cards)].sort((a, b) => b.at - a.at);
  const period = (name) => ({
    list: bugs.filter((bug) => periodOf(bug.at, periods) === name),
    testReports: tests.reports.filter((r) => periodOf(r.at, periods) === name).length,
    atLeast: unreadReports || app === 'unknown',
  });
  return { periods, state, app, tester: hasTester, last: period('last'), before: period('before'), unreadReports, unreadDropped: savedUnread };
}
