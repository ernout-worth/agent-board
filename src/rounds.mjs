// Every review round is kept, because a new report and a new request to fix overwrite the one before:
// data/<project>/reviews/rounds/<pr>-<commit>[-security].json and data/<project>/fixes/rounds/<pr>-<commit>.json.
// One copy per commit. `roundsOf` says from them how often a ticket went back to the coder.
// A copy of a request with `late` was made after the request was saved: earlier requests of its pull request may be lost.
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { readReviewAnswers } from './review-answers.mjs';
import { createJson, readJsonDir, saveJson } from './store.mjs';

const reportDir = (root, id) => join(root, 'data', id, 'reviews', 'rounds');
const fixDir = (root, id) => join(root, 'data', id, 'fixes', 'rounds');

// A commit comes from a file that a session wrote, and it becomes part of a file name: letters and digits only.
const COMMIT = /^[0-9a-z]+$/i;
const reportName = (pr, commit, security) => `${Number(pr)}-${commit}${security ? '-security' : ''}.json`;
const commitOf = (value) => (typeof value?.headSha === 'string' && COMMIT.test(value.headSha) ? value.headSha : null);
// A file or folder that is not there is expected; every other error goes on, with the file.
const missing = (value) => (e) => {
  if (e.code === 'ENOENT') return value;
  throw e;
};
const readJson = async (file) => {
  const text = await readFile(file, 'utf8').catch(missing(null));
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
};

/** A request to fix that sends the ticket back to the coder. Not one with only a merge conflict, and not one that went out of date before it was sent. */
const isRound = (fix) => Boolean(fix && fix.kind !== 'reviewed' && fix.status !== 'outdated' && (fix.findings?.length || fix.securityFindings?.length || fix.answers?.length || fix.note));

/** Keeps this report as the copy of its commit; a later version about the same commit replaces it. */
export async function keepReport(root, id, pr, report, security = false) {
  const commit = commitOf(report);
  if (!commit) return;
  await mkdir(reportDir(root, id), { recursive: true });
  await saveJson(join(reportDir(root, id), reportName(pr, commit, security)), report);
}

/**
 * Makes a copy of each report that has none yet; an existing copy is left as it is (`check-report` replaces it).
 * `reports` and `security` are as `readReports` gives them. Returns a notice when a copy could not be made.
 */
export async function keepReports(root, id, { reports = {}, security = {} }) {
  const dir = reportDir(root, id);
  const wanted = [[reports, false], [security, true]].flatMap(([byPr, sec]) =>
    Object.entries(byPr).flatMap(([pr, report]) => {
      const commit = commitOf(report);
      const name = commit && reportName(pr, commit, sec);
      return name ? [{ name, report }] : [];
    }),
  );
  try {
    const have = new Set(await readdir(dir).catch(missing([])));
    const absent = wanted.filter((w) => !have.has(w.name));
    if (absent.length) await mkdir(dir, { recursive: true });
    for (const { name, report } of absent) await createJson(join(dir, name), report);
    return [];
  } catch (e) {
    return [`The board could not keep a copy of a review report: ${e.message}`];
  }
}

const fixFile = (root, id, fix) => join(fixDir(root, id), reportName(fix.pr, commitOf(fix)));

/**
 * Keeps a copy of a request to fix. "My review is done" is none. A request that went out of date leaves no copy. The copy
 * of a sent request that sends the ticket back stays when the new one about the same commit is not sent, or sends nothing back.
 * `late`: the request this one replaces had a `late` copy that is gone now. The mark is about the pull request, so a copy
 * that has it keeps it, whatever request takes its place.
 */
export async function keepFix(root, id, fix, late = false) {
  if (fix.kind === 'reviewed' || !commitOf(fix)) return;
  if (fix.status === 'outdated') return dropFix(root, id, fix);
  const file = fixFile(root, id, fix);
  const old = await readJson(file);
  if (old?.status === 'sent' && isRound(old) && (fix.status !== 'sent' || !isRound(fix))) {
    if (late) await saveJson(file, { ...old, late: true });
    return;
  }
  await mkdir(fixDir(root, id), { recursive: true });
  await saveJson(file, late || old?.late ? { ...fix, late: true } : fix);
}

/**
 * As `keepReports`, for the requests to fix: makes the copy that is missing or behind. `fixes` is as `readFixes` gives them.
 * Returns a notice for each copy that could not be made; the request itself is not touched.
 */
export async function keepFixes(root, id, fixes = {}) {
  const notices = [];
  for (const fix of Object.values(fixes)) {
    if (fix.kind === 'reviewed' || fix.status === 'outdated' || !commitOf(fix)) continue;
    try {
      const copy = await readJson(fixFile(root, id, fix));
      if (!copy) {
        await mkdir(fixDir(root, id), { recursive: true });
        await createJson(fixFile(root, id, fix), { ...fix, late: true });
      } else if (copy.requestedAt !== fix.requestedAt || copy.status !== fix.status) await keepFix(root, id, fix);
    } catch (e) {
      notices.push(`The board could not keep a copy of the request to fix PR #${fix.pr}: ${e.message}`);
    }
  }
  return notices;
}

/** The user withdrew this request: its copy goes too, unless it was sent. Returns true when the copy that went was `late`. */
export async function dropFix(root, id, fix) {
  if (!fix || fix.status === 'sent' || !commitOf(fix)) return;
  const file = fixFile(root, id, fix);
  const copy = await readJson(file);
  // The copy can be of an earlier request about the same commit that was sent; that one stays.
  if (!copy || copy.requestedAt !== fix.requestedAt || copy.status === 'sent') return;
  await rm(file, { force: true });
  return Boolean(copy.late);
}

/**
 * Everything `roundsOf` needs: `byPr` is { [pr]: { reports, security, fixes, request, answers, broken } }. `reports` and `security`
 * are the copies, oldest first; the last report on disk is the newest word about its commit. `request` is the request on
 * disk when its commit has no copy. `answers` are the user's answers to the questions of the reports. `last` is what `readReports` and `readFixes` give. A copy that can't be read is named
 * in `notices`, and its pull request is `broken`. With `only` (a set of pull request numbers) no other copy is opened:
 * the folders keep every round ever.
 */
export async function readRounds(root, id, last = {}, only = null) {
  const byPr = {};
  const notices = [];
  const of = (pr) => (byPr[pr] ??= { reports: [], security: [], fixes: [], request: null, answers: [], broken: false });
  const readCopies = (dir, match) => readJsonDir(dir, {
    match: only ? { test: (name) => only.has(Number(match.exec(name)?.[1])), exec: (name) => match.exec(name) } : match,
    together: 16,
    strict: true,
    unread: notices,
    line: (name, why) => {
      of(match.exec(name)[1]).broken = true;
      return `The board can’t read an earlier review round: ${join(dir, name)} ${why}`;
    },
  });

  const dir = reportDir(root, id);
  const REPORT = /^(\d+)-([0-9a-z]+?)(-security)?\.json$/i;
  // When the copy was written says which round came first; `createdAt` is typed by the reviewer and can be off.
  const copies = await Promise.all((await readCopies(dir, REPORT)).map(async ({ name, value: report }) => {
    const m = REPORT.exec(name);
    return { pr: m[1], security: Boolean(m[3]), report, at: (await stat(join(dir, name))).mtimeMs };
  }));
  for (const c of copies.sort((a, b) => a.at - b.at)) of(c.pr)[c.security ? 'security' : 'reports'].push(c.report);
  for (const [kind, reports] of [['reports', last.reports], ['security', last.security]]) {
    for (const [pr, report] of Object.entries(reports ?? {})) {
      const list = of(pr)[kind];
      const at = list.findIndex((r) => r.headSha === report?.headSha);
      list.splice(at < 0 ? list.length : at, at < 0 ? 0 : 1, report);
    }
  }

  const FIX = /^(\d+)-[0-9a-z]+\.json$/i;
  for (const { name, value: fix } of await readCopies(fixDir(root, id), FIX)) of(FIX.exec(name)[1]).fixes.push(fix);
  for (const [pr, fix] of Object.entries(last.fixes ?? {})) {
    if (!of(pr).fixes.some((f) => f.headSha === fix?.headSha)) of(pr).request = fix;
  }
  for (const [pr, answers] of Object.entries(await readReviewAnswers(root, id))) of(pr).answers = answers;
  return { byPr, notices };
}

const findingsOf = (report) => (Array.isArray(report?.findings) ? report.findings : []);
const isOpen = (finding) => finding?.status !== 'resolved';

/**
 * Do the reports and answers tell that solving this finding took a change? A question can be closed without one, so only a
 * picked answer that asks a change says so. Gives 'no' when the answer asks nothing of the pull request, and else true or false.
 */
function askedChange(finding, sha, answers) {
  if (finding.severity !== 'question') return true;
  const given = answers.filter((a) => a.question === finding.title);
  const answer = given.findLast((a) => a.headSha === sha) ?? given.at(-1);
  if (answer && ['nothing', 'later'].includes(answer.asks)) return 'no';
  return Boolean(answer && answer.asks === 'fix' && !answer.own);
}

/**
 * How often the ticket of this pull request went back to the coder: the number of different commits for which a fix was
 * asked, or whose findings a later report calls resolved. `byPr` is what `readRounds` gives.
 * Returns { rounds, atLeast }; `atLeast` when there may have been more: the reports can't tell, something is from before
 * the copies were kept, or a copy can't be read.
 */
export function roundsOf(pr, byPr) {
  const { reports = [], security = [], fixes = [], request = null, answers = [], broken = false } = byPr[pr] ?? {};
  const commits = new Set(fixes.filter(isRound).map((f) => f.headSha));
  let atLeast = broken || fixes.some((f) => f.late);
  if (isRound(request)) {
    commits.add(request.headSha);
    atLeast = true;
  }

  const reviewed = new Set();
  const doubtful = new Set(); // commits that may or may not have gone back
  let unknown = false; // a finding is resolved and no earlier report says about which commit it was
  for (const list of [reports, security]) {
    const earlier = [];
    const resolved = new Set(); // titles that are solved and not open again
    for (const report of list) {
      const findings = findingsOf(report);
      const before = earlier.filter((r) => r.headSha !== report?.headSha);
      const previous = before.at(-1);
      // Open in the report before this one and not named in this one: it can stand here under another title.
      const gone = findingsOf(previous).filter((x) => isOpen(x) && !findings.some((f) => f?.title === x?.title));
      // Open here under a title the report before did not have: that can be where it went instead.
      const renamed = findings.some((f) => isOpen(f) && !findingsOf(previous).some((x) => x?.title === f?.title));
      const solvedBefore = resolved.size > 0;
      for (const f of findings) {
        if (isOpen(f)) {
          resolved.delete(f?.title); // it came back: solving it again is another round
          continue;
        }
        if (resolved.has(f.title)) continue;
        resolved.add(f.title);
        // The newest earlier report that had it open.
        const open = before.findLast((r) => findingsOf(r).some((x) => x?.title === f.title && isOpen(x)));
        let commit = open?.headSha;
        let asked = askedChange(f, commit, answers);
        if (asked === 'no') continue;
        if (!open) {
          if (!previous) {
            if (asked) unknown = true;
            else atLeast = true;
            continue;
          }
          // A title no earlier report had open. It is either one of those that are gone now, or a solved one said in other words.
          const was = gone.pop();
          if (!was) {
            if (!solvedBefore) atLeast = true;
            continue;
          }
          commit = previous.headSha;
          asked = askedChange(was, commit, answers);
          if (asked === 'no') continue;
          asked &&= !renamed;
        }
        if (!commit) unknown = true;
        else (asked ? commits : doubtful).add(commit);
        // The report before this one did not have it open any more: the repair can have been asked on that one.
        if (open && open !== previous) doubtful.add(previous.headSha);
      }
      // Gone without being called resolved: it may have been repaired, unless an answer asks nothing of the pull request.
      if (gone.some((x) => askedChange(x, previous.headSha, answers) !== 'no')) doubtful.add(previous.headSha);
      earlier.push(report ?? {});
      if (report?.headSha) reviewed.add(report.headSha);
    }
  }
  if ([...doubtful].some((c) => !commits.has(c))) atLeast = true;
  // The round nobody can place came before the oldest report. A counted commit without a report can be that one.
  if (unknown) {
    atLeast = true;
    if ([...commits].every((c) => reviewed.has(c))) commits.add(Symbol('before the copies'));
  }
  return { rounds: commits.size, atLeast };
}
