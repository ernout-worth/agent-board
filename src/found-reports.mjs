// A reviewer writes its report in its own folder. The board takes it from there to data/<project>/reviews/, and from that
// folder only: the one of the newest "Review of PR #n" (or "Security review of PR #n") session. Nothing in that folder
// is changed, and nothing in it is trusted. In doubt the board takes nothing and says why in one line.
import { constants } from 'node:fs';
import { lstat, mkdir, open, readFile, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { atWork } from './local.mjs';
import { keepReport, keepReports } from './rounds.mjs';
import { saveJson } from './store.mjs';
import { reportProblems } from './team.mjs';

/** A report that changed this short a time ago may still be written. */
export const SETTLED = 30_000;
/** A real report is some tens of kilobytes. */
export const MAX_REPORT = 1_000_000;
/** A report dated further ahead than this would hold every later one back. */
const AHEAD = 86_400_000;

/** A report that is not taken, with why. */
const no = (why) => ({ why });

/**
 * The report file in a session's folder: { report }, { why } when it can't be taken, or null when there is none.
 * No link anywhere on the way to it, a plain file, not too large, written by this session's time and left alone since.
 */
async function readFound(folder, parts, since, now) {
  let handle;
  try {
    let path = folder;
    for (const part of parts) {
      path = join(path, part);
      if ((await lstat(path)).isSymbolicLink()) return no('it is reached through a link');
    }
    if (!(await realpath(path)).startsWith((await realpath(folder)) + sep)) return no('it lies outside the reviewer’s folder');
    // Never follows a link that was put there just now, and never waits on a pipe.
    handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const info = await handle.stat();
    if (!info.isFile()) return no('it is not a file');
    // Claude desktop gives a folder to a new session again, so an older file can lie there.
    if (info.mtimeMs < since) return no('it was there before this session started');
    if (now - info.mtimeMs < SETTLED) return no('it changed less than 30 seconds ago');
    const buffer = Buffer.alloc(MAX_REPORT + 1);
    let length = 0;
    for (let read; length < buffer.length && (read = (await handle.read(buffer, length, buffer.length - length, length)).bytesRead); length += read);
    if (length > MAX_REPORT) return no('it is larger than 1 MB');
    return { report: JSON.parse(buffer.toString('utf8', 0, length)) };
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null;
    if (e instanceof SyntaxError) return no('it is not complete (not valid JSON)');
    if (e.code) return no(`it can’t be read (${e.code})`);
    throw e;
  } finally {
    await handle?.close();
  }
}

/** The board's own report: the object, null when there is none, undefined when it can't be read. */
async function readOwn(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    if (e instanceof SyntaxError) return undefined;
    throw e;
  }
}

/** Why this session's folder is not read, or null. */
function refusal(s, branch) {
  if (!s.ownFolder) return 'its session has no folder of its own';
  if (s.shares) return 'another session works in the same folder';
  if (branch && s.branches.includes(branch)) return 'its session worked on the branch of this pull request';
  if (branch && s.spawnerBranches.includes(branch)) return 'its session was started by the one that builds this pull request';
  return null;
}

/** Why the report is not right, in one line, or null: the same check as `check-report`. */
function wrong(report, pr, { security, parts, now }) {
  if (report && typeof report === 'object' && report.headSha !== pr.headSha) return 'it is about an older commit';
  if (!security && parts === null) return 'the map could not be read, so it can’t be checked';
  let problems;
  try {
    problems = reportProblems(report, pr, { security, parts });
  } catch (e) {
    // Odd shapes the check does not expect.
    return `it could not be checked (${e.message})`;
  }
  if (problems.length) return `it is not complete: ${problems[0]}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}`;
  if (Date.parse(report.createdAt) - now > AHEAD) return 'its date is in the future';
  return null;
}

/** Why `report` may not take the place of `own`, or null. */
function notBetter(report, own) {
  if (own === undefined) return 'the board’s own report can’t be read';
  if (own && Date.parse(report.createdAt) <= Date.parse(own.createdAt)) return 'it is not newer than the report the board has';
  return null;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// One copy at a time per file: a second reader at the same moment waits and then finds it done.
const writing = new Map();
function inTurn(file, job) {
  const next = (writing.get(file) ?? Promise.resolve()).then(job, job);
  writing.set(file, next.catch(() => {}));
  return next;
}

/**
 * Looks at the newest session of one pull request and takes its report when it is right. Gives { report } when it was
 * taken, and `work`: what to say about the session, or nothing.
 */
async function look({ root, id, s, pr, parts, now }) {
  const name = `${pr.number}${s.security ? '-security' : ''}.json`;
  const dir = join(root, 'data', id, 'reviews');
  const file = join(dir, name);
  const own = await readOwn(file);
  const current = own?.headSha === pr.headSha;
  const busy = atWork(s, now);
  // While it works there is nothing wrong to show, and its file is not looked at: it may still change.
  if (busy) return current ? {} : { work: { state: 'working', since: s.createdAt } };
  // Stopped: what is said when the board has no report of this commit, or when a report was refused that is not an old one.
  const stopped = (why, quiet = false) => (current && (quiet || !why) ? {} : { work: { state: 'stopped', why } });

  const refused = refusal(s, pr.branch);
  if (refused) return stopped(refused, true);
  const got = await readFound(s.cwd, ['data', id, 'reviews', name], s.createdAt, now);
  if (!got) return stopped(null);
  if (got.why) return stopped(got.why, true);
  const { report } = got;
  if (same(report, own)) return stopped(wrong(report, pr, { security: s.security, parts, now }));
  const bad = wrong(report, pr, { security: s.security, parts, now });
  if (bad) return stopped(bad, current && Date.parse(report?.createdAt) <= Date.parse(own.createdAt));

  return inTurn(file, async () => {
    // Read again: another reader, or the lead, may have saved one meanwhile.
    const before = await readOwn(file);
    if (same(report, before)) return {};
    const worse = notBetter(report, before);
    if (worse) return current ? {} : { work: { state: 'stopped', why: worse } };
    await mkdir(join(dir, 'found'), { recursive: true });
    // The round before is kept, as `check-report` does.
    if (before) await keepReports(root, id, { [s.security ? 'security' : 'reports']: { [pr.number]: before } });
    // The note first: until the report is there, it matches nothing.
    await saveJson(join(dir, 'found', name), { headSha: report.headSha, createdAt: report.createdAt });
    await saveJson(file, report);
    await keepReport(root, id, pr.number, report, s.security);
    return { report };
  });
}

/**
 * Takes the reports that are ready, for the open pull requests of one project. `cards` are those of the board as it is
 * now, `partsOf(card)` the names `check-report` accepts for "part". Asks GitHub nothing.
 * Gives { reports, security } that were taken, `fromReviewer` and `fromSpecialist` for those, `atReview` per pull request
 * ({ review, security }, each { state: 'working', since } or { state: 'stopped', why }), and `notices`.
 */
export async function takeReports({ root, id, cards, sessions = [], partsOf, now = Date.now() }) {
  const result = { reports: {}, security: {}, fromReviewer: {}, fromSpecialist: {}, atReview: {}, notices: [] };
  const open = new Map(cards.filter((c) => c.pr?.state === 'OPEN').map((c) => [c.pr.number, c]));
  for (const s of sessions) {
    const card = open.get(s.pr);
    if (!card) continue;
    const kind = s.security ? 'security' : 'review';
    try {
      const { report, work } = await look({ root, id, s, pr: card.pr, parts: s.security ? undefined : partsOf(card), now });
      if (report) {
        result[s.security ? 'security' : 'reports'][s.pr] = report;
        result[s.security ? 'fromSpecialist' : 'fromReviewer'][s.pr] = true;
      }
      if (work) (result.atReview[s.pr] ??= {})[kind] = work;
    } catch (e) {
      // One pull request never stops the others. What went wrong on this computer is said, with the pull request.
      if (!e.code) throw e;
      result.notices.push(`The board could not take over the ${s.security ? 'security' : 'review'} report of PR #${s.pr}: ${e.message}`);
    }
  }
  return result;
}
