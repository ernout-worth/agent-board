// The points that stand on Input without an issue: every bug the tester is sure of and does not call solved, read from the test
// reports (AB-69).
// What the user did with a point is saved as a file of its own in data/<project>/test-points/: `status` "dropped", or
// "asked" for a ticket (AB-72), which becomes "posted" with the number of the issue. Nothing here writes or
// sends anything: the reader reads the folder it is given, the rest works on what it is handed.
// A saved file holds at least "title" and "status". "report" is the number of the test report the point is from; a point
// need not come from a report. A file keeps every other field it has, so more can be noted with a point later.
import { createHash } from 'node:crypto';
import { basename, dirname } from 'node:path';
import { readJsonDir } from './store.mjs';

export const MAX_REASON = 300;

const filled = (x) => typeof x === 'string' && x.trim() !== '';
const isReport = (n) => Number.isInteger(n) && n > 0;
/** A point of a report is its report and its title. */
const isOf = (record, report, title) => record.report === report && record.title.trim() === title;
const isDropped = (record) => record.status === 'dropped';
const isAsked = (record) => record.status === 'asked';
const isPosted = (record) => record.status === 'posted';
/** The address of a point on Input. It stays the same while other points come and go. */
const idOf = (report, title) => `test-${report}-${createHash('sha256').update(title).digest('hex').slice(0, 10)}`;

function recordProblem(record) {
  if (!filled(record?.title) || !filled(record?.status)) return 'has no "title" and "status"';
  return record.report == null || isReport(record.report) ? null : 'has a "report" that is no number of a test report';
}

/** The saved files of `dir`, as { saved, files: [{ n, record }], problems }. A file that can't be read gets one line and hides no other one. */
export async function readTestPoints(dir) {
  const problems = [];
  const where = `data/${basename(dirname(dir))}/test-points`;
  const lost = 'so a point you dropped or made a ticket of can be on Input again';
  const found = await readJsonDir(dir, {
    check: recordProblem,
    line: (name, why) => `The board can’t read ${where}/${name} (it ${why}), ${lost}.`,
    folderLine: (code) => `The board can’t read the folder ${where} (${code}), ${lost}.`,
    unread: problems,
  });
  return { saved: found.map(({ value }) => value), files: found.map(({ name, value }) => ({ n: Number.parseInt(name, 10), record: value })), problems };
}

/** Every sure bug of the reports that is not solved, the oldest report first, whatever the user did with it. */
function sureBugs(reports) {
  const bugs = [];
  const problems = [];
  for (const report of [...reports].sort((a, b) => a.n - b.n)) {
    if (!report.findings) {
      problems.push(`The findings of test report ${report.n} can’t be read, so none of its bugs is on Input.`);
      continue;
    }
    const titles = new Set();
    for (const finding of report.findings) {
      if (finding.kind !== 'bug' || !finding.sure || finding.resolved) continue;
      const title = finding.title?.trim();
      if (!title) problems.push(`Test report ${report.n} has a sure bug without a title, so it is not on Input.`);
      else if (!titles.has(title)) {
        titles.add(title);
        bugs.push({ report, finding, title });
      }
    }
  }
  return { bugs, problems };
}

/**
 * What stands on Input from the tester: { points, dropped, problems }.
 * `reports` are as `testsOfPage` gives them, `saved` as `readTestPoints` does, `briefs` with the epics the board found for
 * them and `epics` the epics of the board. A point stands under the epic of the brief of its report while that epic is
 * open, otherwise under none (`epic` null). `dropped` are the saved files of the points the user dropped, `posted` of
 * those that are a ticket now: neither is on Input. One that the lead is writing a ticket of stays, with `asked`.
 */
export function testPoints({ reports, saved = [], briefs = [], epics = [] }) {
  const open = new Map(epics.filter((e) => e.state === 'OPEN').map((e) => [e.number, { number: e.number, name: e.name, url: e.url }]));
  const epicOf = new Map(briefs.map((b) => [b.slug, open.get(b.epic) ?? null]));
  const dropped = saved.filter(isDropped);
  const posted = saved.filter(isPosted);
  const { bugs, problems } = sureBugs(reports);
  const points = bugs
    .filter(({ report, title }) => ![...dropped, ...posted].some((record) => isOf(record, report.n, title)))
    .map(({ report, finding, title }) => ({
      id: idOf(report.n, title), from: 'test', kind: finding.kind, report: report.n, title, at: report.at, epic: epicOf.get(report.brief?.toLowerCase()) ?? null,
      asked: saved.some((record) => isAsked(record) && isOf(record, report.n, title)), plain: finding.plain, source: finding.source, steps: finding.steps, expected: finding.expected, seen: finding.seen, width: finding.width,
    }));
  return { points, dropped, posted, problems };
}

/**
 * The file that a click on Drop saves for the point of `report` with this `title`. `reports` and `saved` are read at the
 * click. Throws an Error with the reason in plain words.
 */
export function dropRecord({ reports, saved, report, title, reason = '', now = new Date() }) {
  const wanted = stillOnInput({ reports, saved, report, title });
  if (typeof reason !== 'string') throw new Error('Give the reason as text.');
  const why = reason.trim();
  if (why.length > MAX_REASON) throw new Error(`Keep the reason under ${MAX_REASON} characters. It is ${why.length} now.`);
  return { report, title: wanted, status: 'dropped', reason: why, at: now.toISOString() };
}

/** The file that a click on "Make ticket" saves, after the same checks. */
export function askRecord({ reports, saved, report, title, now = new Date() }) {
  return { report, title: stillOnInput({ reports, saved, report, title }), kind: 'bug', status: 'asked', at: now.toISOString() };
}

/** The title of a point that waits on Input with nothing done to it yet. Throws an Error with the reason in plain words. */
function stillOnInput({ reports, saved, report, title }) {
  const wanted = typeof title === 'string' ? title.trim() : '';
  const done = (is) => saved.some((record) => is(record) && isOf(record, report, wanted));
  if (done(isDropped)) throw new Error('This point was dropped already. Read the page again.');
  if (done(isPosted)) throw new Error('This point has a ticket already. Read the page again.');
  if (done(isAsked)) throw new Error('The lead is writing the ticket of this point. Read the page again.');
  if (!sureBugs(reports).bugs.some((bug) => bug.report.n === report && bug.title === wanted)) throw new Error('This point is not on Input. Read the page again.');
  return wanted;
}

/** Which ticket was made for which point: [{ report, title, issue }]. */
export const ticketsOfPoints = (saved) => saved.filter((record) => isPosted(record) && Number.isInteger(record.issue))
  .map(({ report, title, issue }) => ({ report, title: title.trim(), issue }));

/** A point as a row of Input, in the form of the rows that come from an issue (`buildFeedback`). */
const rowOf = ({ id, kind, report, title, at, epic, asked, plain, source, steps, expected, seen, width }) => ({
  id, number: null, name: title, url: null, body: '', source: 'test', type: kind, column: 'accepted', level: null, env: null, stars: 0, page: null,
  epic, createdAt: at, closedAt: null, ticket: null, point: { report, title, asked, plain, source, steps, expected, seen, width },
});

/**
 * What Input shows with the points in it. `feedback` is what `buildFeedback` gives: null for a project whose repository
 * is not known to be private. Such a project gets Input when it has a test report, with only what is on this computer
 * (`local`). The points stand among the rows without stars, the newest first.
 */
export function withPoints(feedback, points, hasReports) {
  if (!feedback && !hasReports) return null;
  const items = feedback?.items ?? [];
  const without = (x) => x.column !== 'done' && x.column !== 'rejected' && !x.stars;
  const time = (x) => Date.parse(x.createdAt) || 0;
  const first = [...items.filter(without), ...points.map(rowOf)].sort((a, b) => time(b) - time(a));
  return { items: [...first, ...items.filter((x) => !without(x))], ...(!feedback && { local: true }) };
}

/** The reports for Tests, each sure bug with its place: `input` is its address on Input, `dropped` the reason it was dropped, `ticket` { number, url }. */
export function markPoints(tests, { points, dropped, posted = [] }) {
  const mark = (report, finding) => {
    const title = finding.title?.trim();
    if (finding.kind !== 'bug' || !finding.sure || !title) return finding;
    const gone = dropped.find((record) => isOf(record, report, title));
    const made = posted.find((record) => isOf(record, report, title) && Number.isInteger(record.issue));
    if (made) return { ...finding, ticket: { number: made.issue, url: typeof made.url === 'string' && made.url.startsWith('https://github.com/') ? made.url : null } };
    if (gone) return { ...finding, dropped: typeof gone.reason === 'string' ? gone.reason : '' };
    const point = points.find((p) => p.report === report && p.title === title);
    return point ? { ...finding, input: point.id } : finding;
  };
  return { ...tests, reports: tests.reports.map((r) => ({ ...r, findings: r.findings && r.findings.map((f) => mark(r.n, f)) })) };
}
