// Reads what only exists on this computer: Claude desktop sessions, review reports and designs.
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { parseBrief } from './board.mjs';
import { listFiles } from './files.mjs';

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
 * Which project each chat that waits belongs to: exactly one, or none. A chat is a session the user started himself.
 * It belongs to the project where most of the sessions it started run (archived ones count too). Equal counts: the project
 * it runs in itself, if that is one of the tied ones, otherwise none. It started none in any project: the project it runs in.
 * `all` are the sessions as `readSession` gives them, `dirs` the folders of all projects. Returns a Map from a folder in `dirs`
 * to its chats, newest first. A screen over all projects can use this as it is.
 */
export function chatsByProject(all, dirs) {
  const seen = new Map();
  for (const s of all) {
    if (!s?.id) continue;
    const old = seen.get(s.id);
    if (!old || s.lastActivityAt > old.lastActivityAt) seen.set(s.id, s);
  }
  const homeOf = (s) => projectOf(s.originCwd, dirs) ?? projectOf(s.cwd, dirs);
  const started = new Map(); // chat id -> Map(project folder -> how many of its sessions run there)
  for (const s of seen.values()) {
    const home = s.spawnedBy && homeOf(s);
    if (!home) continue;
    const counts = started.get(s.spawnedBy) ?? new Map();
    counts.set(home, (counts.get(home) ?? 0) + 1);
    started.set(s.spawnedBy, counts);
  }
  const result = new Map(dirs.map((d) => [d, []]));
  for (const s of seen.values()) {
    if (s.spawnedBy || !s.waitsFor) continue;
    const own = homeOf(s);
    let owner = own;
    const counts = started.get(s.id);
    if (counts) {
      const most = Math.max(...counts.values());
      const top = [...counts].filter(([, n]) => n === most).map(([d]) => d);
      owner = top.length === 1 ? top[0] : top.includes(own) ? own : null;
    }
    if (owner) result.get(owner).push({ id: s.id, title: s.title, link: s.link, lastActivityAt: s.lastActivityAt, line: s.waitsFor });
  }
  for (const list of result.values()) list.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
  return result;
}

/** The sessions of one project and its chats that wait. `dirs` are the folders of all projects; without them the project is alone. */
export function sessionsOf(all, projectDir, dirs = [projectDir]) {
  const seen = new Map();
  for (const s of all) {
    if (!s?.id) continue;
    const old = seen.get(s.id);
    if (!old || s.lastActivityAt > old.lastActivityAt) seen.set(s.id, s);
  }
  const allDirs = dirs.includes(projectDir) ? dirs : [...dirs, projectDir];
  // That a session waits for an answer goes along as yes or no, never the line itself.
  const sessions = [...seen.values()].filter((s) => inside(s.originCwd, projectDir) || inside(s.cwd, projectDir)).map(({ cwd, originCwd, spawnedBy, waitsFor, ...s }) => ({ ...s, waiting: Boolean(waitsFor) }));
  return { sessions, chats: chatsByProject(all, allDirs).get(projectDir) };
}

export async function readSessions(projectDir, dirs) {
  const roots = await sessionRoots();
  const lists = await Promise.all(roots.map(async (root) => (await readdir(root, { recursive: true }).catch(() => [])).map((n) => join(root, n))));
  const files = lists.flat().filter((n) => /[\\/]local_[\w-]+\.json$/.test(n));
  const all = await Promise.all(files.map((n) => readSession(n).catch(() => null)));
  return { ...sessionsOf(all, projectDir, dirs), found: files.length > 0 };
}

/** data/<project>/reviews/<pr>.json -> { [pr]: report }, and <pr>-security.json -> { [pr]: report } */
export async function readReports(dir) {
  const reports = {};
  const security = {};
  const problems = [];
  const notices = [];
  const unreadableSecurity = []; // pull requests whose security report is there but can't be read
  for (const name of await readdir(dir).catch(() => [])) {
    const m = /^(\d+)(-security)?\.json$/.exec(name);
    if (!m) continue;
    try {
      (m[2] ? security : reports)[m[1]] = JSON.parse(await readFile(join(dir, name), 'utf8'));
    } catch (e) {
      // A broken security report is shown, but it never stops the board from merging or fixing.
      if (m[2]) unreadableSecurity.push(m[1]);
      (m[2] ? notices : problems).push(`${m[2] ? 'Security report' : 'Review report'} ${name} is not valid JSON: ${e.message}`);
    }
  }
  return { reports, security, unreadableSecurity, problems, notices };
}

/** Screens in the design folder, with titles and sizes from canvas.json when there is one. */
export async function readDesigns(dir) {
  const names = (await readdir(dir).catch(() => [])).filter((n) => n.endsWith('.html'));
  let boards = {};
  try {
    boards = JSON.parse(await readFile(join(dir, 'canvas.json'), 'utf8')).boards ?? {};
  } catch {
    /* no canvas: file names and a default size */
  }
  return names
    .map((file) => {
      const b = boards[file] ?? {};
      return { file, title: b.title ?? file.replace(/(\.dc)?\.html$/, ''), w: b.w ?? 1440, h: b.h ?? 900, x: b.x ?? 0, y: b.y ?? 0 };
    })
    .sort((a, b) => a.y - b.y || a.x - b.x || a.file.localeCompare(b.file));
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
