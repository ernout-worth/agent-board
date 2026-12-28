// Every review round is kept, because a new report and a new request to fix overwrite the one before:
// data/<project>/reviews/rounds/<pr>-<commit>[-security].json and data/<project>/fixes/rounds/<pr>-<commit>.json.
// One copy per commit. `roundsOf` says from them how often a ticket went back to the coder.
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createJson, saveJson } from './store.mjs';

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

/** A request to fix that sends the ticket back to the coder. One with only a merge conflict does not: that is a conflict. */
const isRound = (fix) => Boolean(fix && fix.kind !== 'reviewed' && (fix.findings?.length || fix.securityFindings?.length || fix.answers?.length || fix.note));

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
 * Keeps a copy of a request to fix. "My review is done" is none. A copy of a request that sends the ticket back stays when
 * the new request about the same commit does not (only a conflict), or when the old one was sent and the new one is not yet.
 */
export async function keepFix(root, id, fix) {
  if (fix.kind === 'reviewed' || !commitOf(fix)) return;
  const file = fixFile(root, id, fix);
  const old = await readJson(file);
  if (old && isRound(old) && (!isRound(fix) || (old.status === 'sent' && fix.status !== 'sent'))) return;
  await mkdir(fixDir(root, id), { recursive: true });
  await saveJson(file, fix);
}

/** The user withdrew this request: its copy goes too, unless it was sent. */
export async function dropFix(root, id, fix) {
  if (!fix || fix.status === 'sent' || !commitOf(fix)) return;
  const file = fixFile(root, id, fix);
  const copy = await readJson(file);
  // The copy can be of an earlier request about the same commit that was sent; that one stays.
  if (copy && copy.requestedAt === fix.requestedAt) await rm(file, { force: true });
}

/**
 * Everything `roundsOf` needs: `byPr` is { [pr]: { reports, security, fixes, request, broken } }. `reports` and `security`
 * are the copies, oldest first; the last report on disk is the newest word about its commit. `request` is the request on
 * disk when its commit has no copy. `last` is what `readReports` and `readFixes` give. A copy that can't be read is named
 * in `notices`, and its pull request is `broken`.
 */
export async function readRounds(root, id, last = {}) {
  const byPr = {};
  const notices = [];
  const of = (pr) => (byPr[pr] ??= { reports: [], security: [], fixes: [], request: null, broken: false });
  const readCopy = async (file, pr) => {
    try {
      return await readJson(file);
    } catch (e) {
      notices.push(`The board can’t read an earlier review round: ${e.message}`);
      of(pr).broken = true;
      return null;
    }
  };

  const dir = reportDir(root, id);
  const copies = [];
  for (const name of await readdir(dir).catch(missing([]))) {
    const m = /^(\d+)-([0-9a-z]+?)(-security)?\.json$/i.exec(name);
    if (!m) continue;
    const report = await readCopy(join(dir, name), m[1]);
    // When the copy was written says which round came first; `createdAt` is typed by the reviewer and can be off.
    if (report) copies.push({ pr: m[1], security: Boolean(m[3]), report, at: (await stat(join(dir, name))).mtimeMs });
  }
  for (const c of copies.sort((a, b) => a.at - b.at)) of(c.pr)[c.security ? 'security' : 'reports'].push(c.report);
  for (const [kind, reports] of [['reports', last.reports], ['security', last.security]]) {
    for (const [pr, report] of Object.entries(reports ?? {})) {
      const list = of(pr)[kind];
      const at = list.findIndex((r) => r.headSha === report?.headSha);
      list.splice(at < 0 ? list.length : at, at < 0 ? 0 : 1, report);
    }
  }

  for (const name of await readdir(fixDir(root, id)).catch(missing([]))) {
    const m = /^(\d+)-[0-9a-z]+\.json$/i.exec(name);
    const fix = m && (await readCopy(join(fixDir(root, id), name), m[1]));
    if (fix) of(m[1]).fixes.push(fix);
  }
  for (const [pr, fix] of Object.entries(last.fixes ?? {})) {
    if (!of(pr).fixes.some((f) => f.headSha === fix?.headSha)) of(pr).request = fix;
  }
  return { byPr, notices };
}

/**
 * How often the ticket of this pull request went back to the coder: the number of different commits for which a fix was
 * asked, or whose findings a later report calls resolved. `byPr` is what `readRounds` gives.
 * Returns { rounds, atLeast }; `atLeast` when there may have been more: something is from before the copies were kept, or a copy can't be read.
 */
export function roundsOf(pr, byPr) {
  const { reports = [], security = [], fixes = [], request = null, broken = false } = byPr[pr] ?? {};
  const commits = new Set(fixes.filter(isRound).map((f) => f.headSha));
  let atLeast = broken;
  if (isRound(request)) {
    commits.add(request.headSha);
    atLeast = true;
  }

  const reviewed = new Set();
  let unknown = false; // a finding is resolved and no earlier report says about which commit it was
  for (const list of [reports, security]) {
    const earlier = [];
    const resolved = new Set();
    for (const report of list) {
      const findings = Array.isArray(report?.findings) ? report.findings : [];
      const before = earlier.filter((r) => r.headSha !== report?.headSha);
      for (const f of findings) {
        if (f?.status !== 'resolved' || resolved.has(f.title)) continue;
        resolved.add(f.title);
        // The newest earlier report that had it open; a finding under another title counts for the report before this one.
        const open = before.findLast((r) => r.findings?.some((x) => x?.title === f.title && x.status !== 'resolved'));
        const commit = (open ?? before.at(-1))?.headSha;
        if (commit) commits.add(commit);
        else unknown = true;
      }
      earlier.push(report ?? {});
      if (report?.headSha) reviewed.add(report.headSha);
    }
  }
  // The round nobody can place came before the oldest report. A counted commit without a report can be that one.
  if (unknown) {
    atLeast = true;
    if ([...commits].every((c) => reviewed.has(c))) commits.add(Symbol('before the copies'));
  }
  return { rounds: commits.size, atLeast };
}
