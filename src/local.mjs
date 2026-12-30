// Reads what only exists on this computer: Claude desktop sessions, review reports and briefs.
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { keysInTitle, parseBrief, reviewedPr, securityPr } from './board.mjs';
import { listFiles } from './files.mjs';
import { roleOf } from './session-titles.mjs';
import { readJsonDir } from './store.mjs';

// Claude desktop's own session files. This is not a documented format: if an update moves or
// changes it, sessions disappear from the board and the rest keeps working.
// Where they are differs per installation, so every known place is tried.
const LOCAL = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local');
const ROAMING = process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming');
const subfolders = async (dir, start = '') => (await readdir(dir).catch(() => [])).filter((n) => n.startsWith(start)).map((n) => join(dir, n));
async function sessionRoots() {
  if (process.env.AGENT_BOARD_SESSIONS) return [process.env.AGENT_BOARD_SESSIONS];
  const apps = [
    join(ROAMING, 'Claude'),
    ...(await subfolders(join(LOCAL, 'Packages'), 'Claude_')).map((d) => join(d, 'LocalCache', 'Roaming', 'Claude')),
    ...(await subfolders(join(LOCAL, 'Claude-Data'))),
    join(homedir(), 'Library', 'Application Support', 'Claude'),
    join(homedir(), '.config', 'Claude'),
  ];
  return apps.map((d) => join(d, 'claude-code-sessions'));
}

const norm = (p) => resolve(p).toLowerCase();
const inside = (child, parent) => norm(child) === norm(parent) || norm(child).startsWith(norm(parent) + sep);

// Session files are large and mostly unchanged, so each is parsed again only when it changes.
const cache = new Map();

const text = (v) => (typeof v === 'string' ? v : '');

/** The session that started this one, or null for a chat the user started. */
const spawnedByOf = (j) => (j.spawnedFrom && typeof j.spawnedFrom === 'object' ? text(j.spawnedFrom.sessionId) || null : null);

/** Longest line the board keeps from a chat. */
/** The address that opens a chat in Claude desktop. */
export const chatHref = (id) => `claude://claude.ai/epitaxy/${id}`;

export const WAIT_LINE = 240;

/**
 * What the chat needs from the user, as one line of plain text, or null when it does not wait. It waits when Claude desktop's
 * summary of the last turn says `blocked`, gives a line, and is about the chat's last answer. An archived chat never waits.
 */
export function waitsForOf(j) {
  const p = j?.postTurnSummary;
  if (j?.isArchived || !p || typeof p !== 'object' || p.status_category !== 'blocked') return null;
  if (typeof j.lastAssistantUuid !== 'string' || !j.lastAssistantUuid || p.summarizes_uuid !== j.lastAssistantUuid) return null;
  const line = text(p.needs_action).replace(/\s+/g, ' ').trim();
  return line ? (line.length > WAIT_LINE ? `${line.slice(0, WAIT_LINE - 1).trimEnd()}…` : line) : null;
}

async function readSession(file) {
  const { mtimeMs } = await stat(file);
  const hit = cache.get(file);
  if (hit?.mtimeMs === mtimeMs) return hit.session;
  const j = JSON.parse(await readFile(file, 'utf8'));
  // Only these fields are kept: the file also holds settings that have no place on a board.
  // `spawnedBy` and `waitsFor` were added for the chats that wait for the user: who started the session, and the line of
  // Claude desktop's own summary of the last turn. Both are read defensively; anything unexpected means "does not wait".
  const session = {
    id: j.sessionId,
    title: text(j.title) || 'Untitled session',
    branch: j.branch ?? null,
    cwd: text(j.cwd),
    originCwd: text(j.originCwd) || text(j.cwd),
    model: j.model ?? null,
    effort: j.effort ?? null,
    isArchived: Boolean(j.isArchived),
    createdAt: j.createdAt ?? 0,
    lastActivityAt: Number(j.lastActivityAt) || 0,
    link: chatHref(j.sessionId),
    spawnedBy: spawnedByOf(j),
    waitsFor: waitsForOf(j),
    // Only for finding a review report (src/found-reports.mjs). It never goes to the page.
    work: {
      cwd: text(j.cwd),
      originCwd: text(j.originCwd),
      // Every branch the session is known to have worked on. An entry of `writtenBranches` is "<folder>\0<branch>".
      branches: [j.branch, ...[].concat(j.writtenBranches ?? []).map((b) => text(b).split('\0').pop()), ...[].concat(j.workedBranches ?? [])].filter((b) => typeof b === 'string' && b),
      turnEdgeAt: Number(j.lastTurnEdgeAt) || 0,
      userAt: Number(j.latestUserFrameAt) || 0,
    },
  };
  cache.set(file, { mtimeMs, session });
  return session;
}

/**
 * The project a path belongs to: the deepest of `dirs` that holds it, or null. One project's folder can lie inside another's.
 */
export function projectOf(path, dirs) {
  let best = null;
  for (const d of dirs) if (inside(path, d) && (!best || norm(d).length > norm(best).length)) best = d;
  return best;
}

/**
 * The one project each session counts for, as a function of the session: a folder in `dirs`, or null. A session that was
 * started counts where it runs; a chat of the user where most of the sessions it started run (see `chatsByProject`).
 */
function ownersOf(seen, dirs) {
  const homeOf = (s) => projectOf(s.originCwd, dirs) ?? projectOf(s.cwd, dirs);
  const started = new Map(); // chat id -> Map(project folder -> how many of its sessions run there)
  for (const s of seen.values()) {
    const home = s.spawnedBy && homeOf(s);
    if (!home) continue;
    const counts = started.get(s.spawnedBy) ?? new Map();
    counts.set(home, (counts.get(home) ?? 0) + 1);
    started.set(s.spawnedBy, counts);
  }
  return (s) => {
    const own = homeOf(s);
    const counts = !s.spawnedBy && started.get(s.id);
    if (!counts) return own;
    const most = Math.max(...counts.values());
    const top = [...counts].filter(([, n]) => n === most).map(([d]) => d);
    return top.length === 1 ? top[0] : top.includes(own) ? own : null;
  };
}

/**
 * Which project each chat that waits belongs to: exactly one, or none. A chat is a session the user started himself.
 * It belongs to the project where most of the sessions it started run (archived ones count too). Equal counts: the project
 * it runs in itself, if that is one of the tied ones, otherwise none. It started none in any project: the project it runs in.
 * `all` are the sessions as `readSession` gives them, `dirs` the folders of all projects. Returns a Map from a folder in `dirs`
 * to its chats, newest first. A screen over all projects can use this as it is.
 */
export function chatsByProject(all, dirs) {
  const seen = byId(all);
  const ownerOf = ownersOf(seen, dirs);
  const result = new Map(dirs.map((d) => [d, []]));
  for (const s of seen.values()) {
    if (s.spawnedBy || !s.waitsFor) continue;
    const owner = ownerOf(s);
    if (owner) result.get(owner).push({ id: s.id, title: s.title, link: s.link, lastActivityAt: s.lastActivityAt, line: s.waitsFor });
  }
  for (const list of result.values()) list.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
  return result;
}

/** A session that says nothing for this long is not at work any more, whatever its file says. */
export const QUIET_AFTER = 30 * 60_000;

/**
 * Whether a session is busy with a turn. Claude desktop writes `lastTurnEdgeAt` when a turn starts and when it ends: it is
 * over when that was the last thing that happened, after the last message to the session. Not a documented format, so
 * anything else counts as at work, until the session has been quiet for QUIET_AFTER.
 */
export function atWork(s, now) {
  return turnOf(s, now) === 'work';
}

/** 'work' while in a turn, 'silent' when the turn never ended and nothing is said for QUIET_AFTER, null otherwise. */
function turnOf(s, now) {
  const { turnEdgeAt = 0, userAt = 0 } = s.work ?? {};
  if (s.isArchived || (turnEdgeAt > userAt && s.lastActivityAt - turnEdgeAt < 1000)) return null;
  return now - s.lastActivityAt > QUIET_AFTER ? 'silent' : 'work';
}

/** Per session id whether it is 'open' or 'archived'; one that is not in here has no file. */
export const sessionStates = (all) => new Map([...byId(all)].map(([id, s]) => [id, s.isArchived ? 'archived' : 'open']));

/** The lead: a chat that no other session started, with no title the team gives (`titleOf`) and no ticket in it. */
const isLead = (s) => !s.spawnedBy && !roleOf(s).job && !/^Request \d+:/i.test(s.title) && !keysInTitle(s.title).size;

/**
 * The sessions that are in a turn, of every role and the chat of the lead: a Map from a folder in `dirs` to
 * [{ id, title, link, lastActivityAt, state, lead }], `state` 'work' or 'silent'. Each session is under one project at most.
 * `lead` is only there on a chat of the lead (`isLead`).
 */
export function workByProject(all, dirs, now = Date.now()) {
  const seen = byId(all);
  const ownerOf = ownersOf(seen, dirs);
  const result = new Map(dirs.map((d) => [d, []]));
  for (const s of seen.values()) {
    const state = turnOf(s, now);
    const owner = state && ownerOf(s);
    if (owner) result.get(owner).push({ id: s.id, title: s.title, link: s.link, lastActivityAt: s.lastActivityAt, state, ...(isLead(s) && { lead: true }) });
  }
  return result;
}

/** One file per session: the newest, when the app keeps more than one for the same id. */
function byId(all) {
  const seen = new Map();
  for (const s of all) {
    if (!s?.id) continue;
    const old = seen.get(s.id);
    if (!old || s.lastActivityAt > old.lastActivityAt) seen.set(s.id, s);
  }
  return seen;
}

/** Every session above this one, as far as the files tell: [{ id, branches }]. */
function startersOf(s, seen) {
  const found = [];
  const been = new Set([s.id]);
  for (let id = s.spawnedBy; id && !been.has(id); id = seen.get(id)?.spawnedBy) {
    been.add(id);
    found.push({ id, branches: seen.get(id)?.work?.branches ?? [] });
  }
  return found;
}

/**
 * The newest "Review of PR #n" and "Security review of PR #n" session of each pull request of one project: the only
 * sessions whose folder a report is taken from. `shares`: another session that is not archived works in the same folder
 * (Claude desktop gives the folder of an archived session to a new one). `ownFolder`: it has a folder apart from the
 * project's. `branches` and `starters`: what it worked on, and the sessions above it with theirs.
 */
export function reviewSessionsOf(all, projectDir) {
  const newest = new Map();
  for (const s of folderSessionsOf(all, projectDir).values()) {
    if (!s.pr || !s.here) continue;
    const key = `${s.pr}${s.security ? '-security' : ''}`;
    if (!newest.has(key) || s.createdAt > newest.get(key).createdAt) newest.set(key, s);
  }
  return [...newest.values()];
}

/** Every session by its id, with what is needed to judge a report in its folder. `pr` is that of its title: null when it is no reviewer. `here`: it is of this project. */
export function folderSessionsOf(all, projectDir) {
  const seen = byId(all);
  const folders = new Map(); // folder -> ids of the sessions that are not archived and work there
  for (const s of seen.values()) {
    if (s.isArchived || !s.work?.cwd) continue;
    folders.set(norm(s.work.cwd), [...(folders.get(norm(s.work.cwd)) ?? []), s.id]);
  }
  return new Map([...seen].map(([id, s]) => {
    const security = securityPr(s);
    const { cwd, originCwd, branches } = s.work ?? {};
    return [id, {
      pr: security ?? reviewedPr(s),
      security: Boolean(security),
      here: inside(originCwd || cwd || '.', projectDir) || inside(cwd || '.', projectDir),
      cwd: cwd ?? '',
      createdAt: s.createdAt,
      lastActivityAt: s.lastActivityAt,
      isArchived: s.isArchived,
      work: s.work,
      ownFolder: Boolean(cwd) && norm(cwd) !== norm(originCwd || projectDir) && norm(cwd) !== norm(projectDir),
      shares: Boolean(cwd) && (folders.get(norm(cwd)) ?? []).some((id) => id !== s.id),
      branches: branches ?? [],
      id: s.id,
      // The session that started it, the one that started that one, and so on: a helper in between hides nothing.
      starters: startersOf(s, seen),
    }];
  }));
}

/** The sessions of one project and its chats that wait. `dirs` are the folders of all projects; without them the project is alone. */
export function sessionsOf(all, projectDir, dirs = [projectDir]) {
  const seen = byId(all);
  const allDirs = dirs.includes(projectDir) ? dirs : [...dirs, projectDir];
  // That a session waits for an answer goes along as yes or no, never the line itself. Of `work` only the two times that say whether it is in a turn (`atWork`).
  const sessions = [...seen.values()].filter((s) => inside(s.originCwd, projectDir) || inside(s.cwd, projectDir)).map(({ cwd, originCwd, spawnedBy, waitsFor, work, ...s }) => ({ ...s, waiting: Boolean(waitsFor), ...(work && { work: { turnEdgeAt: work.turnEdgeAt, userAt: work.userAt } }) }));
  return { sessions, chats: chatsByProject(all, allDirs).get(projectDir), inTurn: workByProject(all, allDirs).get(projectDir) };
}

/** Every session on this computer, and when the newest file that could not be read was changed (0 when all were). */
export async function readAllSessions() {
  const roots = await sessionRoots();
  const lists = await Promise.all(roots.map(async (root) => (await readdir(root, { recursive: true }).catch(() => [])).map((n) => join(root, n))));
  const files = lists.flat().filter((n) => /[\\/]local_[\w-]+\.json$/.test(n));
  let unreadAt = 0;
  const all = await Promise.all(files.map((n) => readSession(n).catch(async () => {
    unreadAt = Math.max(unreadAt, await stat(n).then((s) => s.mtimeMs, () => 0));
    return null;
  })));
  return { all, unreadAt };
}

export async function readSessions(projectDir, dirs) {
  const { all, unreadAt } = await readAllSessions();
  // Not found, or not one file could be read: either way the board does not know the sessions.
  return { ...sessionsOf(all, projectDir, dirs), reviewSessions: reviewSessionsOf(all, projectDir), folderSessions: folderSessionsOf(all, projectDir), found: all.some(Boolean), unreadAt };
}

/** A mark of all that is in a report: another text gives another mark. */
export const digestOf = (report) => createHash('sha256').update(JSON.stringify(report)).digest('hex');

/**
 * data/<project>/reviews/<pr>.json -> { [pr]: report }, and <pr>-security.json -> { [pr]: report }. `notices` has one line for
 * each report that could not be read, `noteNotices` for each note in reviews/found. `unreadableReviews` has that line by pull request for a review report: the board does
 * nothing with that pull request then. A broken security report is shown, but it never stops the board from merging or fixing.
 */
export async function readReports(dir) {
  const reports = {};
  const security = {};
  const notices = [];
  const noteNotices = []; // apart: a broken note is not a broken report
  const unreadableSecurity = []; // pull requests whose security report is there but can't be read
  const unreadableReviews = {};
  const NAME = /^(\d+)(-security)?\.json$/;
  // What the board goes by in a report: without the list of findings it would read as one without any.
  const check = (report) => (Array.isArray(report?.findings) ? null : 'has no list of findings');
  const line = (name, why) => {
    const [, pr, sec] = NAME.exec(name);
    const text = `${sec ? 'Security report' : 'Review report'} ${name} ${why}`;
    if (sec) unreadableSecurity.push(pr);
    else unreadableReviews[pr] = text;
    return text;
  };
  for (const { name, value } of await readJsonDir(dir, { match: NAME, check, line, unread: notices })) {
    const [, pr, sec] = NAME.exec(name);
    (sec ? security : reports)[pr] = value;
  }
  // Which of them the board took from the reviewer's own folder: the note of that says which report it was about.
  const fromReviewer = {};
  const fromSpecialist = {};
  const notes = { review: {}, security: {} };
  const found = await readJsonDir(join(dir, 'found'), {
    match: NAME,
    check: (note) => (note?.headSha ? null : 'has no commit'),
    // A note that is broken marks nothing.
    line: (name, why) => `The note reviews/found/${name}, which says where a report came from, ${why}`,
    unread: noteNotices,
  });
  for (const { name, value: note } of found) {
    const [, pr, sec] = NAME.exec(name);
    const report = (sec ? security : reports)[pr];
    notes[sec ? 'security' : 'review'][pr] = note;
    if (report && note.headSha === report.headSha && note.createdAt === report.createdAt && (!note.digest || note.digest === digestOf(report))) (sec ? fromSpecialist : fromReviewer)[pr] = true;
  }
  return { reports, security, notes, fromReviewer, fromSpecialist, unreadableSecurity, unreadableReviews, notices, noteNotices };
}

/** data/<project>/briefs/<slug>.md -> [{ slug, name, status, epic, body, path, dir, files, updatedAt }] */
export async function readBriefs(dir) {
  const names = (await readdir(dir).catch(() => [])).filter((n) => n.endsWith('.md'));
  return Promise.all(
    names.map(async (file) => {
      const path = join(dir, file);
      const dirOfFiles = path.slice(0, -3);
      const [text, { mtime }, files] = await Promise.all([readFile(path, 'utf8'), stat(path), listFiles(dirOfFiles)]);
      const slug = file.slice(0, -3).toLowerCase();
      return { slug, ...parseBrief(text, slug), path: path.replaceAll('\\', '/'), dir: dirOfFiles.replaceAll('\\', '/'), files, updatedAt: mtime.toISOString() };
    }),
  );
}
