// The points that stand on Input without an issue: every bug the tester is sure of and does not call solved, read from the test
// reports (AB-69).
// What the user did with a point is saved as a file of its own in data/<project>/test-points/. Nothing here writes or
// sends anything: the reader reads the folder it is given, the rest works on what it is handed.
// A saved file holds at least "title" and "status". "report" is the number of the test report the point is from; a point
// need not come from a report. A file keeps every other field it has, so more can be noted with a point later.
import { basename, dirname } from 'node:path';
import { readJsonDir } from './store.mjs';

export const MAX_REASON = 300;

const filled = (x) => typeof x === 'string' && x.trim() !== '';
const isReport = (n) => Number.isInteger(n) && n > 0;
/** A point of a report is its report and its title. */
const isOf = (record, report, title) => record.report === report && record.title.trim() === title;
const isDropped = (record) => record.status === 'dropped';

function recordProblem(record) {
  if (!filled(record?.title) || !filled(record?.status)) return 'has no "title" and "status"';
  return record.report == null || isReport(record.report) ? null : 'has a "report" that is no number of a test report';
}

/** The saved files of `dir`, as { saved, problems }. A file that can't be read gets one line and hides no other one. */
export async function readTestPoints(dir) {
  const problems = [];
  const where = `data/${basename(dirname(dir))}/test-points`;
  const lost = 'so a point you dropped can be on Input again';
  const found = await readJsonDir(dir, {
    check: recordProblem,
    line: (name, why) => `The board can’t read ${where}/${name} (it ${why}), ${lost}.`,
    folderLine: (code) => `The board can’t read the folder ${where} (${code}), ${lost}.`,
    unread: problems,
  });
  return { saved: found.map(({ value }) => value), problems };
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
 * open, otherwise under none (`epic` null). `dropped` are the saved files of the points the user dropped.
 */
export function testPoints({ reports, saved = [], briefs = [], epics = [] }) {
  const open = new Map(epics.filter((e) => e.state === 'OPEN').map((e) => [e.number, { number: e.number, name: e.name, url: e.url }]));
  const epicOf = new Map(briefs.map((b) => [b.slug, open.get(b.epic) ?? null]));
  const dropped = saved.filter(isDropped);
  const { bugs, problems } = sureBugs(reports);
  const points = bugs
    .filter(({ report, title }) => !dropped.some((record) => isOf(record, report.n, title)))
    .map(({ report, finding, title }) => ({
      from: 'test', kind: finding.kind, report: report.n, title, at: report.at, epic: epicOf.get(report.brief?.toLowerCase()) ?? null,
      plain: finding.plain, source: finding.source, steps: finding.steps, expected: finding.expected, seen: finding.seen, width: finding.width,
    }));
  return { points, dropped, problems };
}

/**
 * The file that a click on Drop saves for the point of `report` with this `title`. `reports` and `saved` are read at the
 * click. Throws an Error with the reason in plain words.
 */
export function dropRecord({ reports, saved, report, title, reason = '', now = new Date() }) {
  const wanted = typeof title === 'string' ? title.trim() : '';
  if (saved.some((record) => isDropped(record) && isOf(record, report, wanted))) throw new Error('This point was dropped already. Read the page again.');
  if (!sureBugs(reports).bugs.some((bug) => bug.report.n === report && bug.title === wanted)) throw new Error('This point is not on Input. Read the page again.');
  if (typeof reason !== 'string') throw new Error('Give the reason as text.');
  const why = reason.trim();
  if (why.length > MAX_REASON) throw new Error(`Keep the reason under ${MAX_REASON} characters. It is ${why.length} now.`);
  return { report, title: wanted, status: 'dropped', reason: why, at: now.toISOString() };
}
