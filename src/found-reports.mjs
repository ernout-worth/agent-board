// A reviewer writes its report in its own folder. The board takes it from there to data/<project>/reviews/, and from that
// folder only: the one of the newest "Review of PR #n" (or "Security review of PR #n") session. Nothing in that folder
// is changed, and nothing in it is trusted. In doubt the board takes nothing and says why in one line.
import { constants } from 'node:fs';
import { lstat, mkdir, open, readFile, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { atWork, digestOf } from './local.mjs';
import { keepReport, keepReports } from './rounds.mjs';
import { saveJson } from './store.mjs';
import { reportProblems } from './team.mjs';

/** A report that changed this short a time ago may still be written. */
export const SETTLED = 30_000;
/** A real report is some tens of kilobytes. */
export const MAX_REPORT = 1_000_000;
/** A report dated further ahead than this would hold every later one back. */
const AHEAD = 86_400_000;
const COMMIT = /^[0-9a-f]{40}$/i;

/** The name of a report, and of the note about it. */
const nameOf = (number, security) => `${number}${security ? '-security' : ''}.json`;

/**
 * A report that is not taken: why, in one line, and what kind of refusal that is, so nobody reads it out of the sentence.
 * Ordinary between two rounds: 'older-commit', 'earlier-file' and 'changing'. Somebody has to do something: 'report' (the
 * reviewer can correct it), 'session' (this session can't give a report) and 'board' (it is on the board's side).
 */
const no = (why, kind = 'report') => ({ why, kind });

/**
 * The report file in a session's folder: { report }, { why, kind } when it can't be taken, or null when there is none.
 * `at` is when the file last changed, where that could be asked.
 * No link anywhere on the way to it, a plain file, not too large, written by this session's time and left alone since.
 */
async function readFound(folder, parts, since, now) {
  let handle;
  let at;
  const found = (got) => ({ ...got, ...(at !== undefined && { at }) });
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
    at = info.mtimeMs;
    if (info.mtimeMs < since) return found({ leftover: true, ...no('it was there before this session started', 'earlier-file') });
    if (now - info.mtimeMs < SETTLED) return found(no('it changed less than 30 seconds ago', 'changing'));
    const buffer = Buffer.alloc(MAX_REPORT + 1);
    let length = 0;
    for (let read; length < buffer.length && (read = (await handle.read(buffer, length, buffer.length - length, length)).bytesRead); length += read);
    if (length > MAX_REPORT) return found(no('it is larger than 1 MB'));
    return found({ report: JSON.parse(buffer.toString('utf8', 0, length)) });
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null;
    if (e instanceof SyntaxError) return found(no('it is not complete (not valid JSON)'));
    if (e.code) return found(no(`it can’t be read (${e.code})`));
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

/** Why a report of this session is not taken, or null. `builders`: the ids of the sessions the board shows as building the pull request. */
function refusal(s, branch, builders) {
  if (!s.ownFolder) return 'its session has no folder of its own';
  if (s.shares) return 'another session works in the same folder';
  if (branch && s.branches.includes(branch)) return 'its session worked on the branch of this pull request';
  if (s.starters.some((x) => builders.has(x.id) || (branch && x.branches.includes(branch)))) return 'its session was started by the one that builds this pull request';
  return null;
}

/** Why the report is not right, as `no` gives it, or null: the same check as `check-report`. */
function wrong(report, pr, { security, parts, now }) {
  if (report && typeof report === 'object' && report.headSha !== pr.headSha) {
    // Only a full name of another commit is what is left between two rounds. Anything else the reviewer has to correct.
    const other = typeof report.headSha === 'string' && COMMIT.test(report.headSha) && report.headSha.toLowerCase() !== pr.headSha.toLowerCase();
    return other ? no('it is about an older commit', 'older-commit') : no('"headSha" is not the full commit of the pull request, as GitHub writes it');
  }
  if (!security && parts === null) return no('the map could not be read, so it can’t be checked', 'board');
  let problems;
  try {
    problems = reportProblems(report, pr, { security, parts });
  } catch (e) {
    // Odd shapes the check does not expect.
    return no(`it could not be checked (${e.message})`);
  }
  // The card has one line for them; the notice to the lead names them all, up to five.
  if (problems.length) return { ...no(`it is not complete: ${problems[0]}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}`), mistakes: problems };
  if (Date.parse(report.createdAt) - now > AHEAD) return no('its date is in the future');
  return null;
}

/** `wrong`, with the names "part" may have for this report: they can ask GitHub, so only when the report says which commit. */
async function checked(report, pr, { security, partsOf, now }) {
  let parts;
  try {
    if (!security) parts = report?.headSha === pr.headSha ? await partsOf(report) : await partsOf();
  } catch (e) {
    if (!e.partsUnread) throw e;
    // The error of GitHub in it differs from one try to the next, and it stays one reason.
    return { ...no(e.message, 'board'), about: 'parts-unread' };
  }
  return wrong(report, pr, { security, parts, now });
}

/**
 * Why `report`, which is about the newest commit, may not take the place of `own`, as `no` gives it, or null. A report of an older commit
 * makes way whatever its date: a reviewer types that date and it can be off. Between two of the same commit only the date
 * can tell which is newer.
 */
function notBetter(report, own) {
  if (own === undefined) return no('the board’s own report can’t be read', 'board');
  if (own && own.headSha === report.headSha && Date.parse(report.createdAt) <= Date.parse(own.createdAt)) return no('it differs from the report the board has and is not dated later');
  return null;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** What the board writes down about a report it took: which one, a mark of all that is in it, and the session that wrote it. */
const noteOf = (report, s) => ({ headSha: report.headSha, createdAt: report.createdAt, digest: digestOf(report), session: s.id });

// One copy at a time per file: a second reader at the same moment waits and then finds it done.
const writing = new Map();
function inTurn(file, job) {
  const next = (writing.get(file) ?? Promise.resolve()).then(job, job);
  writing.set(file, next.catch(() => {}));
  return next;
}

/**
 * Looks at the newest session of one pull request and takes its report when it is right. Gives { report } when it was
 * taken, `work`: what to say about the session, and `notice`: what went wrong on this computer. Each only when there is one.
 */
async function look({ root, id, s, pr, builders, partsOf, now }) {
  const name = nameOf(pr.number, s.security);
  const dir = join(root, 'data', id, 'reviews');
  const file = join(dir, name);
  const own = await readOwn(file);
  const current = own?.headSha === pr.headSha;
  // While it works there is nothing wrong to show, and its file is not looked at: it may still change.
  if (atWork(s, now)) return current ? {} : { work: { state: 'working', since: s.createdAt } };
  // Without a `why` there is no report to speak of. With one, the session goes along, and when its file last changed.
  const say = (bad, at) => ({ work: { state: 'stopped', why: bad?.why ?? null, ...(bad && { kind: bad.kind, ...(bad.mistakes && { mistakes: bad.mistakes }), ...(bad.about && { about: bad.about }), session: s.id, ...(at !== undefined && { at }), stoppedAt: s.lastActivityAt }) } });

  const refused = refusal(s, pr.branch, builders);
  // Read also when refused, to tell whether anything is left behind. Nothing of a refused session is taken.
  const got = await readFound(s.cwd, ['data', id, 'reviews', name], s.createdAt, now);
  const unchanged = Boolean(own) && got?.report !== undefined && same(got.report, own);
  if (unchanged && current) return {};
  // The board got this report, of an earlier commit, after this session was last active: it is done with that round.
  // Nothing is wrong. Active since, or another file there, and something may have stayed behind.
  if (own && !current && (!got || unchanged) && s.lastActivityAt <= (await stat(file)).mtimeMs) return { work: { state: 'done' } };
  const barred = refused && no(refused, 'session');
  // Nothing was written: what speaks against the session is shown, and it is no report that was refused.
  if (!got) return current ? {} : { work: { state: 'stopped', why: refused } };
  if (got.leftover) return current ? {} : say(barred ? { why: barred.why, kind: got.kind } : got, got.at);
  if (barred) return say(barred, got.at);
  if (got.why) return say(got, got.at);
  const { report, at } = got;
  const bad = await checked(report, pr, { security: s.security, partsOf, now });
  // Beside a good report of the newest commit, one of another full commit is just what is left of an earlier round.
  if (bad) return current && COMMIT.test(report?.headSha) && report.headSha !== pr.headSha ? {} : say(bad, at);

  return inTurn(file, async () => {
    // Read again: another reader, or the lead, may have saved one meanwhile.
    const before = await readOwn(file);
    if (same(report, before)) return {};
    const worse = notBetter(report, before);
    if (worse) return say(worse, at);
    await mkdir(join(dir, 'found'), { recursive: true });
    // The round before is kept, as `check-report` does. No copy, no new report: it would be gone for good.
    const unkept = before ? await keepReports(root, id, { [s.security ? 'security' : 'reports']: { [pr.number]: before } }) : [];
    if (unkept.length) return { ...say(no('the earlier round could not be saved', 'board'), at), notice: unkept.join(' ') };
    // The note first: until the report is there, it matches nothing.
    const note = noteOf(report, s);
    await saveJson(join(dir, 'found', name), note);
    await saveJson(file, report);
    const notice = await keepReport(root, id, pr.number, report, s.security).then(() => undefined, (e) => {
      if (!e.code) throw e;
      return `The board took over a report of PR #${pr.number} but could not keep a copy of it: ${e.message}`;
    });
    return { report, note, notice };
  });
}

/**
 * The pull requests with a report in a stopped reviewer's folder that the board does not have as it is: only then there
 * can be a refusal to tell of. Reads only, and asks GitHub nothing.
 */
export async function unheardReports({ root, id, sessions, now = Date.now() }) {
  const found = [];
  for (const s of sessions) {
    if (atWork(s, now)) continue;
    const name = nameOf(s.pr, s.security);
    const got = await readFound(s.cwd, ['data', id, 'reviews', name], s.createdAt, now);
    // A file from before the session is what an earlier one left there.
    if (!got || got.kind === 'earlier-file') continue;
    const own = await readOwn(join(root, 'data', id, 'reviews', name));
    if (got.report === undefined || !own || !same(got.report, own)) found.push(s.pr);
  }
  return found;
}

/** The open pull requests: number -> { pr, builders, card }. */
function openPulls(cards) {
  const open = new Map();
  for (const card of cards.filter((c) => c.pr?.state === 'OPEN')) {
    const at = open.get(card.pr.number) ?? { pr: card.pr, builders: new Set() };
    // A bundle has a card per ticket, each with the sessions that build it.
    for (const x of card.sessions ?? []) at.builders.add(x.id);
    open.set(card.pr.number, { ...at, card });
  }
  return open;
}

/**
 * Takes the reports that are ready, for the open pull requests of one project. `cards` are those of the board as it is
 * now, `partsOf(card)` the names `check-report` accepts for "part". Asks GitHub nothing.
 * Gives { reports, security } that were taken, `notes` about them ({ review, security }), `fromReviewer` and `fromSpecialist` for those, `atReview` per pull request
 * ({ review, security }, each { state: 'working', since }, { state: 'stopped', why } or { state: 'done' }), and `notices`.
 * A report that was refused also has `kind` (see `no`), `session`, `stoppedAt`: when that session was last active, and,
 * where known, `at`: when its file last changed.
 */
export async function takeReports({ root, id, cards, sessions = [], partsOf, now = Date.now() }) {
  const result = { reports: {}, security: {}, notes: { review: {}, security: {} }, fromReviewer: {}, fromSpecialist: {}, atReview: {}, notices: [] };
  const open = openPulls(cards);
  for (const s of sessions) {
    if (!open.has(s.pr)) continue;
    const { pr, builders, card } = open.get(s.pr);
    const kind = s.security ? 'security' : 'review';
    try {
      const { report, note, work, notice } = await look({ root, id, s, pr, builders, partsOf: (report) => partsOf(card, report), now });
      if (notice) result.notices.push(notice);
      if (report) {
        result[s.security ? 'security' : 'reports'][s.pr] = report;
        result[s.security ? 'fromSpecialist' : 'fromReviewer'][s.pr] = true;
        result.notes[kind][s.pr] = note;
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

const WHO = { review: 'reviewer', security: 'security specialist' };

/**
 * Whether the board can tell that the report it has was written by a reviewer, whatever the title of that session is now:
 * {} when it can, { why } when something speaks against it, and null when the board didn't take it itself. `sessions` are all sessions, by id.
 * The session it came from has to be a reviewer of this project by its title, of any pull request or standing by, or for a security report
 * the security specialist. It passes the checks a new report gets (`refusal`), and the report still lies in its folder.
 */
async function proofOf({ root, id, pr, builders, report, note, security, sessions, now }) {
  if (!note?.digest || note.headSha !== report.headSha || note.createdAt !== report.createdAt) return null;
  const who = WHO[security ? 'security' : 'review'];
  if (note.digest !== digestOf(report)) return no(`The report was changed after the board took it from the ${who}.`);
  const s = sessions.get(note.session);
  if (!s?.cwd) return no(`The session of the ${who} is gone, so the board can't check that this is the last report.`);
  if (!s.here) return no(`The session this report came from is not of this project, so you decide.`);
  if (s.role !== (security ? 'security' : 'reviewer')) return no(`The session this report came from is no ${who} by its title, so you decide.`);
  const refused = refusal(s, pr.branch, builders);
  if (refused) return no(`The board can't go by the report of the ${who}: ${refused}.`);
  try {
    await stat(s.cwd);
  } catch (e) {
    if (!e.code) throw e;
    return no(e.code === 'ENOENT' ? `The folder of the ${who} is gone, so the board can't check that this is the last report.` : `The board can't read the folder of the ${who} (${e.code}).`);
  }
  // A later report in there that the board did not take, for example because the session got the title of its next pull request.
  const got = await readFound(s.cwd, ['data', id, 'reviews', nameOf(pr.number, security)], s.createdAt, now);
  if (got?.why) return no(`The board can't use the report in the folder of the ${who}: ${got.why}.`);
  if (!got) return no(`The report is no longer in the folder of the ${who}.`);
  return same(got.report, report) ? {} : no(`There is another report about this pull request in the folder of the ${who}.`);
}

/**
 * A note from before the board wrote down who wrote a report gets that now, only when the same report still lies in the folder
 * of a session with the title of a reviewer (of any pull request), and every check of a new report passes. Gives the new note or null.
 */
async function renewed({ root, id, pr, builders, partsOf, report, note, security, sessions, now }) {
  if (!note || note.digest || note.headSha !== report.headSha || note.createdAt !== report.createdAt || (await checked(report, pr, { security, partsOf, now }))) return null;
  for (const s of sessions.values()) {
    if (!s.here || !s.pr || s.security !== security || atWork(s, now) || refusal(s, pr.branch, builders)) continue;
    const got = await readFound(s.cwd, ['data', id, 'reviews', nameOf(pr.number, security)], s.createdAt, now);
    if (!got?.report || !same(got.report, report)) continue;
    const next = noteOf(report, s);
    const dir = join(root, 'data', id, 'reviews');
    const file = join(dir, nameOf(pr.number, security));
    // In the line of `look`: another reader may have taken a newer report meanwhile, and its note stays.
    return inTurn(file, async () => {
      if (!same(await readOwn(file), report)) return null;
      await saveJson(join(dir, 'found', nameOf(pr.number, security)), next);
      return next;
    });
  }
  return null;
}

/**
 * Puts on each card with an open pull request whether its reports have a known writer: `reportProof` and `securityProof`, as `proofOf`
 * gives them. `notes` are those of reviews/found ({ review, security }, by pull request). `renew` false: nothing is written.
 */
export async function proveReports({ root, id, cards, notes, sessions = new Map(), partsOf, renew = false, now = Date.now() }) {
  for (const [number, { pr, builders, card }] of openPulls(cards)) {
    for (const security of [false, true]) {
      const report = security ? card.securityReport : card.report;
      const note = notes?.[security ? 'security' : 'review']?.[number];
      if (!report || !note) continue;
      const about = { root, id, pr, builders, report, note, security, sessions, now };
      const next = renew ? await renewed({ ...about, partsOf: (report) => partsOf(card, report) }).catch((e) => { if (!e.code) throw e; return null; }) : null;
      const proof = await proofOf({ ...about, note: next ?? note });
      if (proof) for (const c of cards) if (c.pr?.number === number) c[security ? 'securityProof' : 'reportProof'] = proof;
    }
  }
}
