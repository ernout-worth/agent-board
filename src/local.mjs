// Reads what only exists on this computer: Claude desktop sessions, review reports and briefs.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { keysInTitle, parseBrief, reviewedPr, securityPr } from './board.mjs';
import { listFiles } from './files.mjs';
import { roleOf } from './session-titles.mjs';
import { readJsonDir, readJsonFile, saveJson } from './store.mjs';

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

/** How the last turn ended, in one word of Claude desktop such as 'completed', or null when its summary is not about the last answer. */
function lastTurnOf(j) {
  const p = j.postTurnSummary;
  const about = p && typeof p === 'object' && typeof j.lastAssistantUuid === 'string' && j.lastAssistantUuid && p.summarizes_uuid === j.lastAssistantUuid;
  return about && /^[a-z_]{1,40}$/.test(text(p.status_category)) ? p.status_category : null;
}

async function parseSession(file) {
  const j = JSON.parse(await readFile(file, 'utf8'));
  // Only these fields are kept: the file also holds settings that have no place on a board.
  // `spawnedBy` and `waitsFor` were added for the chats that wait for the user: who started the session, and the line of
  // Claude desktop's own summary of the last turn. Both are read defensively; anything unexpected means "does not wait".
  return {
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
      // For the tab Team (src/agents.mjs): since when a turn runs, how the last one ended, and which transcript is of this session.
      turnOpenAt: Number(j.turnOpenAt) || null,
      lastTurn: lastTurnOf(j),
      transcript: /^[\w-]+$/.test(text(j.cliSessionId)) ? j.cliSessionId : null,
      // For counting tokens (src/tokens.mjs): also those from before the session began again.
      transcripts: [...new Set([].concat(j.priorCliSessionIds ?? [], j.cliSessionId))].filter((id) => /^[\w-]+$/.test(text(id))),
    },
  };
}

/** The form of the kept sessions. Change it when what `parseSession` gives changes: a file in another form is ignored. */
export const SESSIONS_FORM = 3;
/** The least time between two saves of them. */
export const SESSIONS_SAVE_GAP = 60_000;
/** Files read at the same time, so that a first start leaves the server room to answer in between. */
const AT_ONCE = 8;

function fewAtATime(most) {
  let busy = 0;
  const waiting = [];
  return async (work) => {
    if (busy >= most) await new Promise((go) => waiting.push(go));
    else busy++;
    try {
      return await work();
    } finally {
      // The place goes to the one that waits longest.
      if (waiting.length) waiting.shift()();
      else busy--;
    }
  };
}

const isKept = (x) => Number.isFinite(x?.mtimeMs) && Number.isFinite(x.size) && typeof x.session?.id === 'string' && typeof x.session.work === 'object';

/**
 * Reads session files, each again only when its time or size changes: they are large and mostly unchanged. With a `file`
 * what the board needs of them is kept there, so that after a restart only changed files are read (AB-282). Nothing of a
 * conversation goes into it: a chat that waits has a line of one, so it is left out and read again. `dirs` gives the
 * folders of the projects; the title of a session that is in none of them shows nowhere, so it is not kept either.
 */
export function sessionReader({ file = null, dirs = () => [], now = Date.now, parse = parseSession } = {}) {
  const cache = new Map(); // session file -> { mtimeMs, size, session: the session, or the reading that gives it }
  // The time and size a session was read at go with it: by the time it is saved its file may be further.
  const readAt = new WeakMap();
  const inTurn = fewAtATime(AT_ONCE);
  let loading = null;
  let changed = false;
  let savedAt = -Infinity;
  let saving = Promise.resolve();

  async function load() {
    const saved = await readJsonFile(file);
    if (saved?.form !== SESSIONS_FORM) return;
    for (const [name, x] of Object.entries(saved.files ?? {})) {
      if (!isKept(x)) continue;
      const session = x.session.untitled ? { ...x.session, title: 'Untitled session' } : x.session;
      cache.set(name, { mtimeMs: x.mtimeMs, size: x.size, session });
      readAt.set(session, { mtimeMs: x.mtimeMs, size: x.size });
    }
  }

  async function one(name) {
    const { mtimeMs, size } = await stat(name);
    const hit = cache.get(name);
    if (hit?.mtimeMs === mtimeMs && hit.size === size) return hit.session;
    // Kept as it starts, so two who ask at once read the file once.
    const entry = { mtimeMs, size, session: inTurn(() => parse(name)) };
    cache.set(name, entry);
    changed = true;
    entry.session.then((session) => readAt.set(session, { mtimeMs, size }), () => cache.get(name) === entry && cache.delete(name));
    return entry.session;
  }

  /** Whether a session is in one of the projects, so that its title can show. */
  function shownIn(all) {
    const folders = dirs();
    const ownerOf = ownersOf(byId(all), folders);
    return (s) => Boolean(ownerOf(s) ?? projectOf(s.originCwd, folders) ?? projectOf(s.cwd, folders));
  }

  async function write(names, all) {
    const shown = shownIn(all.filter(Boolean));
    const files = {};
    names.forEach((name, i) => {
      const s = all[i];
      const at = s && readAt.get(s);
      if (!s?.id || s.waitsFor || !at) return;
      const { title, untitled, ...rest } = s;
      files[name] = { mtimeMs: at.mtimeMs, size: at.size, session: shown(s) && !untitled ? { ...rest, title } : { ...rest, untitled: true } };
    });
    try {
      await mkdir(dirname(file), { recursive: true });
      await saveJson(file, { form: SESSIONS_FORM, files }, { indent: 0 });
    } catch (e) {
      // A disk that refuses it does not undo the reading: after a restart every file is read again.
      if (!e.code) throw e;
      console.error('The board could not keep what it read of the sessions:', e.message);
    }
  }

  async function read(names) {
    if (file) await (loading ??= load());
    let unreadAt = 0;
    const get = (name) => one(name).catch(async () => {
      // The wait comes first: several are looked at side by side, and each must go by what the others left.
      const at = await stat(name).then((s) => s.mtimeMs, () => 0);
      unreadAt = Math.max(unreadAt, at);
      return null;
    });
    const all = await Promise.all(names.map(get));
    // Of a file that went nothing stays, also not on disk.
    const there = new Set(names);
    for (const name of cache.keys()) if (!there.has(name)) changed = cache.delete(name);
    // One that was kept without its title and shows by now, as after a project was added: its file has the title.
    if (all.some((s) => s?.untitled)) {
      const shown = shownIn(all.filter(Boolean));
      await Promise.all(all.map(async (s, i) => {
        if (!s?.untitled || !shown(s)) return;
        cache.delete(names[i]);
        all[i] = await get(names[i]);
      }));
    }
    if (file && changed && now() - savedAt >= SESSIONS_SAVE_GAP) {
      changed = false;
      savedAt = now();
      // After the answer: nobody waits for it, and one save at a time.
      saving = saving.then(() => write(names, all));
    }
    return { all, unreadAt, saving };
  }

  return { read };
}

let reader = sessionReader();
/** From now on what is read of the sessions is kept in `data/` of `root`. For the server, not for `team.mjs`. */
export function keepSessions(root, dirs) {
  reader = sessionReader({ file: join(root, 'data', 'sessions.json'), dirs });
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

/** Every session once, as { session, dir }: `dir` is the folder in `dirs` of the one project it counts for, or null. */
export function homesOf(all, dirs) {
  const seen = byId(all);
  const ownerOf = ownersOf(seen, dirs);
  return [...seen.values()].map((session) => ({ session, dir: ownerOf(session) }));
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
    // A reviewer who stands by waits for the coder, never for you, also when you started it yourself.
    if (s.spawnedBy || !s.waitsFor || roleOf(s).job === 'standBy') continue;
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

/** Every session by its id, with what is needed to judge a report in its folder. `pr` is that of its title: null when it is no reviewer. `role` is that of its title too, also without a pull request in it. `here`: it is of this project. */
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
      role: roleOf(s).role,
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

/**
 * The sessions of one project for the tab Team, as `agentsOf` (src/agents.mjs) wants them. Each session is under one project at most, as for
 * the pause: a chat of the user where most of the sessions it started run. That one waits goes along as yes or no, never the line.
 */
export async function teamSessionsOf(all, projectDir, dirs = [projectDir]) {
  const seen = byId(all);
  const ownerOf = ownersOf(seen, dirs.includes(projectDir) ? dirs : [...dirs, projectDir]);
  const mine = [...seen.values()].filter((s) => ownerOf(s) === projectDir);
  const starters = new Set(mine.map((s) => s.spawnedBy).filter(Boolean));
  return Promise.all(mine.map(async (s) => ({
    id: s.id,
    title: s.title,
    link: s.link,
    isArchived: s.isArchived,
    createdAt: s.createdAt,
    lastActivityAt: s.lastActivityAt,
    chat: !s.spawnedBy,
    startedSessions: starters.has(s.id),
    turnOpenAt: s.work?.turnOpenAt ?? null,
    lastTurn: s.work?.lastTurn ?? null,
    waiting: Boolean(s.waitsFor),
    // Asked on every reading, and only while a turn runs: it changes while the session file does not.
    writtenAt: s.work?.turnOpenAt && !s.isArchived ? await writtenAtOf(s.work) : null,
  })));
}

/** Where Claude Code keeps the transcripts: each in a folder with the name of the folder the session works in. Not documented either. */
export const claudeProjects = () => join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects');

/** When the transcript of a session was written last, or null when it is not found. Only its time is asked for, never its content. */
async function writtenAtOf({ transcript, cwd, originCwd }) {
  if (!transcript) return null;
  const projects = claudeProjects();
  const newestIn = async (folders) => Math.max(0, ...(await Promise.all(folders.map((f) => stat(join(projects, f, `${transcript}.jsonl`)).then((s) => s.mtimeMs, () => 0)))));
  const own = [...new Set([cwd, originCwd])].filter(Boolean).map((d) => d.replace(/[^a-zA-Z0-9]/g, '-'));
  // A session that went on in another folder keeps the transcript where it began: then every folder is asked for it.
  return (await newestIn(own)) || (await newestIn(await readdir(projects).catch(() => []))) || null;
}

/** Every session on this computer, and when the newest file that could not be read was changed (0 when all were). */
export async function readAllSessions() {
  const roots = await sessionRoots();
  const lists = await Promise.all(roots.map(async (root) => (await readdir(root, { recursive: true }).catch(() => [])).map((n) => join(root, n))));
  const files = lists.flat().filter((n) => /[\\/]local_[\w-]+\.json$/.test(n));
  return reader.read(files);
}

export async function readSessions(projectDir, dirs) {
  const { all, unreadAt } = await readAllSessions();
  // Not found, or not one file could be read: either way the board does not know the sessions.
  return { ...sessionsOf(all, projectDir, dirs), reviewSessions: reviewSessionsOf(all, projectDir), folderSessions: folderSessionsOf(all, projectDir), teamSessions: await teamSessionsOf(all, projectDir, dirs), found: all.some(Boolean), unreadAt };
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
  const briefs = await Promise.all(
    names.map(async (file) => {
      const path = join(dir, file);
      const dirOfFiles = path.slice(0, -3);
      const [text, { mtime }, files] = await Promise.all([readFile(path, 'utf8'), stat(path), listFiles(dirOfFiles)]);
      const slug = file.slice(0, -3).toLowerCase();
      // The brief of a choice of which all stories were given free (src/prototype-asks.mjs): the plan stopped.
      if (/^from-prototype-\d+$/.test(slug) && /^Status:[ \t]*dropped\b/im.test(text)) return null;
      return { slug, ...parseBrief(text, slug), path: path.replaceAll('\\', '/'), dir: dirOfFiles.replaceAll('\\', '/'), files, updatedAt: mtime.toISOString() };
    }),
  );
  return briefs.filter(Boolean);
}
