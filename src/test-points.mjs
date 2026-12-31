// The points that stand on Input without an issue: every bug the tester is sure of and does not call solved, read from the test
// reports (AB-69), and every other point of a report that the user ticked on Tests and sent there (AB-70).
// What the user did with a point is saved as a file of its own in data/<project>/test-points/: `status` "dropped", or
// "picked" (AB-70), "asked" for a ticket (AB-72), which becomes "posted" with the number of the issue. Nothing here writes or
// sends anything: the reader reads the folder it is given, the rest works on what it is handed.
// A saved file holds at least "title" and "status". "report" is the number of the test report the point is from; a point
// need not come from a report. A file keeps every other field it has, so more can be noted with a point later.
import { createHash } from 'node:crypto';
import { basename, dirname } from 'node:path';
import { TEST_KINDS } from '../public/kinds.js';
import { readJsonDir } from './store.mjs';

export const MAX_REASON = 300;

const filled = (x) => typeof x === 'string' && x.trim() !== '';
const isReport = (n) => Number.isInteger(n) && n > 0;
/** A point of a report is its report and its title. */
const isOf = (record, report, title) => record.report === report && record.title.trim() === title;
const isDropped = (record) => record.status === 'dropped';
const isAsked = (record) => record.status === 'asked';
const isPosted = (record) => record.status === 'posted';
const isPicked = (record) => record.status === 'picked';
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

/** The finding of `report` with this title: the first one that is not solved, else the first one. */
function findingNamed(report, title) {
  const named = report?.findings?.filter((f) => f.title?.trim() === title) ?? [];
  return named.find((f) => !f.resolved) ?? named[0];
}

/** The points the user sent from Tests, each found in its report. A solved one is left out, as a solved sure bug is. */
function pickedPoints(reports, saved) {
  const found = [];
  const problems = [];
  for (const record of saved.filter(isPicked)) {
    const title = record.title.trim();
    const report = reports.find((r) => r.n === record.report);
    // Of a report whose findings can't be read the line is there already.
    if (report && !report.findings) continue;
    // A report can hold a title twice: the one that is not solved counts.
    const finding = findingNamed(report, title);
    if (!finding) {
      if (!saved.some((r) => (isDropped(r) || isPosted(r)) && isOf(r, record.report, title))) problems.push(`The point “${title}” you sent to Input is not in test report ${record.report} any more, so it is not on Input.`);
    } else if (!finding.resolved) found.push({ report, finding, title });
  }
  return { found, problems };
}

/** Every point that can stand on Input, whatever was done with it since: the sure bugs and the picked ones, each once. */
function inputPoints(reports, saved) {
  const { bugs, problems } = sureBugs(reports);
  const picked = pickedPoints(reports, saved);
  const all = new Map([...bugs, ...picked.found].map((x) => [idOf(x.report.n, x.title), x]));
  return { all: [...all.values()], problems: [...problems, ...picked.problems] };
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
  const { all, problems } = inputPoints(reports, saved);
  const points = all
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
  const { title: wanted } = stillOnInput({ reports, saved, report, title });
  if (typeof reason !== 'string') throw new Error('Give the reason as text.');
  const why = reason.trim();
  if (why.length > MAX_REASON) throw new Error(`Keep the reason under ${MAX_REASON} characters. It is ${why.length} now.`);
  return { report, title: wanted, status: 'dropped', reason: why, at: now.toISOString() };
}

/** The file that a click on "Make ticket" saves, after the same checks. */
export function askRecord({ reports, saved, report, title, now = new Date() }) {
  const point = stillOnInput({ reports, saved, report, title });
  return { report, title: point.title, kind: point.finding.kind, status: 'asked', at: now.toISOString() };
}

/**
 * The files that a click on "Send to Input" saves, one for each ticked point. `reports` are newest first, and only points
 * of the latest one can be picked. Throws an Error with the reason in plain words: then no point is saved.
 */
export function pickRecords({ reports, saved, report, titles, now = new Date() }) {
  if (!Array.isArray(titles) || !titles.length || !titles.every(filled)) throw new Error('Tick a point first.');
  const [latest] = reports;
  if (latest?.n !== report) throw new Error('This is not the latest test report any more. Read the page again.');
  const { all } = inputPoints(reports, saved);
  return [...new Set(titles.map((t) => t.trim()))].map((title) => {
    refuseDone(saved, report, title);
    if (all.some((x) => x.report.n === report && x.title === title)) throw new Error('This point is on Input already. Read the page again.');
    const finding = findingNamed(latest, title);
    if (!finding || !canPick(finding)) throw new Error('This point can’t be sent to Input. Read the page again.');
    return { report, title, kind: finding.kind, status: 'picked', at: now.toISOString() };
  });
}

/** A kind of the tester's, and not solved. Whether it is somewhere already is not asked here. */
const canPick = (finding) => !finding.resolved && Object.hasOwn(TEST_KINDS, finding.kind);

/** Throws when the user or the lead has done something with the point that takes it further. */
function refuseDone(saved, report, title) {
  const done = (is) => saved.some((record) => is(record) && isOf(record, report, title));
  if (done(isDropped)) throw new Error('This point was dropped already. Read the page again.');
  if (done(isPosted)) throw new Error('This point has a ticket already. Read the page again.');
  if (done(isAsked)) throw new Error('The lead is writing the ticket of this point. Read the page again.');
}

/** A point that waits on Input with nothing done to it yet. Throws an Error with the reason in plain words. */
function stillOnInput({ reports, saved, report, title }) {
  const wanted = typeof title === 'string' ? title.trim() : '';
  refuseDone(saved, report, wanted);
  const point = inputPoints(reports, saved).all.find((x) => x.report.n === report && x.title === wanted);
  if (!point) throw new Error('This point is not on Input. Read the page again.');
  return point;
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

/** The reports for Tests, each point on Input or done with its place: `input` is its address on Input, `dropped` the reason it was dropped, `ticket` { number, url }. */
export function markPoints(tests, { points, dropped, posted = [] }) {
  const mark = (report, finding) => {
    const title = finding.title?.trim();
    if (!title) return finding;
    const gone = dropped.find((record) => isOf(record, report, title));
    const made = posted.find((record) => isOf(record, report, title) && Number.isInteger(record.issue));
    if (made) return { ...finding, ticket: { number: made.issue, url: typeof made.url === 'string' && made.url.startsWith('https://github.com/') ? made.url : null } };
    if (gone) return { ...finding, dropped: typeof gone.reason === 'string' ? gone.reason : '' };
    const point = points.find((p) => p.report === report && p.title === title);
    return point ? { ...finding, input: point.id } : finding;
  };
  return { ...tests, reports: tests.reports.map((r) => ({ ...r, findings: r.findings && r.findings.map((f) => mark(r.n, f)) })) };
}
