// Counts the tokens of the sessions of Claude on this computer and keeps only numbers and times, in data/<project>/numbers/.
// The transcripts hold whole conversations. Of a line only its type, its time, the id of the answer and four numbers are
// used: nothing else of it is kept, logged, thrown or given to anyone. An error of `JSON.parse` quotes the line, so it is
// never looked at. Where Claude Code keeps the transcripts, and what is in them, is not documented.
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, readFile, realpath, rm, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { claudeProjects, homesOf, readAllSessions } from './local.mjs';
import { keysAtStart, roleOf, titleOf } from './session-titles.mjs';
import { saveJson } from './store.mjs';

const TEN = 10 * 60_000;
/** Form 1 (AB-126) had one role and work, as first known, in place of the list `work`. It is still read. */
const FORM = 2;
/** The board counts every ten minutes. When there was more than this between two counts it was off, or busy: a title can have changed long before it was seen. */
const GAP = 2 * TEN;
/** Read at once. Between two pieces the server answers a page. */
const PIECE = 256 * 1024;
/** A longer line is skipped, and counted as one that can't be read. The longest real ones are a few megabytes. */
const MAX_LINE = 64 * 1024 * 1024;
/** What may become a part of a path. */
const ID = /^[\w-]{1,128}$/;
const NEWLINE = 10;

const gone = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR';
const amount = (n) => (n == null ? 0 : Number.isSafeInteger(n) && n >= 0 ? n : NaN);

/** One line: { id, at, fresh, memory } of an answer, null when it is none, undefined when it can't be read. */
function answerIn(line) {
  let x;
  try {
    x = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (x?.type !== 'assistant' || x.message?.usage == null) return null;
  const { id, usage } = x.message;
  const at = Date.parse(x.timestamp);
  const fresh = amount(usage.input_tokens) + amount(usage.cache_creation_input_tokens) + amount(usage.output_tokens);
  const memory = amount(usage.cache_read_input_tokens);
  return typeof id === 'string' && ID.test(id) && Number.isFinite(at + fresh + memory) ? { id, at, fresh, memory } : undefined;
}

/** What is known of one transcript: how far it was read, how many lines could not be, and id of an answer -> [ten minutes, new, from memory]. */
const blank = () => ({ read: 0, broken: 0, answers: new Map() });

/** Opens a plain file inside `root`, or gives null. Never through a link, and never waiting on a pipe. */
export async function openPlain(path, root) {
  if (!(await lstat(path)).isFile() || !(await realpath(path)).startsWith((await realpath(root)) + sep)) return null;
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  if ((await handle.stat()).isFile()) return handle;
  await handle.close();
  return null;
}

/**
 * Reads on in a transcript from where `known` stopped, and gives what is known of it then. An
 * answer from before `since` is a copy. A line without its end waits for the next time.
 */
async function readOn(handle, known, { since, stopped, longest }) {
  const before = Buffer.alloc(1);
  if (known.read) await handle.read(before, 0, 1, known.read - 1);
  // No end of a line where the reading stopped: it is shorter than it was, or another file. Then from the start.
  const part = known.read === 0 || before[0] === NEWLINE ? { ...known } : blank();
  const take = (line) => {
    if (!line.trim()) return;
    const answer = answerIn(line);
    if (answer === undefined) part.broken++;
    if (!answer || answer.at < since) return;
    // One answer stands on several lines, and the number of the last can be higher.
    const [ten, fresh, memory] = part.answers.get(answer.id) ?? [Math.floor(answer.at / TEN), 0, 0];
    part.answers.set(answer.id, [ten, Math.max(fresh, answer.fresh), Math.max(memory, answer.memory)]);
  };

  const piece = Buffer.alloc(PIECE);
  let at = part.read;
  let rest = []; // the pieces of a line that has not ended yet
  let length = 0;
  for (;;) {
    if (stopped()) return null;
    const { bytesRead } = await handle.read(piece, 0, PIECE, at);
    if (!bytesRead) return part;
    const got = piece.subarray(0, bytesRead);
    let from = 0;
    for (let end; (end = got.indexOf(NEWLINE, from)) >= 0; from = end + 1) {
      if (length > longest) part.broken++;
      else take(Buffer.concat([...rest, got.subarray(from, end)]).toString('utf8'));
      rest = [];
      length = 0;
      part.read = at + end + 1;
    }
    length += bytesRead - from;
    if (length > longest) rest = [];
    else if (from < bytesRead) rest.push(Buffer.from(got.subarray(from)));
    at += bytesRead;
  }
}

/** The folders and files in a folder; a link is neither. `odd` hears that a folder could not be opened. */
async function entriesOf(dir, odd) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (!e.code) throw e;
    if (!gone(e)) odd();
    return [];
  }
}

/** Where the transcripts are: `files` and `folders`, each a Map from the id of a transcript to its paths. */
async function transcriptsIn(root, odd) {
  const [files, folders] = [new Map(), new Map()];
  const add = (map, id, path) => map.set(id, [...(map.get(id) ?? []), path]);
  for (const folder of await entriesOf(root, odd)) {
    if (!folder.isDirectory()) continue;
    for (const e of await entriesOf(join(root, folder.name), odd)) {
      const path = join(root, folder.name, e.name);
      if (e.isDirectory()) add(folders, e.name, path);
      else if (e.isFile() && e.name.endsWith('.jsonl')) add(files, e.name.slice(0, -'.jsonl'.length), path);
    }
  }
  return { files, folders };
}

/** The transcripts of the agents a session started itself, as [name, path]. The name is a mark, since a file can be called after its task. */
async function agentsIn(dir, odd, below = '', deep = 0) {
  const found = [];
  for (const e of await entriesOf(join(dir, below), odd)) {
    const name = below ? `${below}/${e.name}` : e.name;
    if (e.isDirectory() && deep < 4) found.push(...(await agentsIn(dir, odd, name, deep + 1)));
    else if (e.isFile() && e.name.endsWith('.jsonl')) found.push([createHash('sha256').update(name).digest('hex').slice(0, 16), join(dir, name)]);
  }
  return found;
}

/** Every transcript of a session: name -> { path, size, mtimeMs }. The same name in two folders is one that moved: the newest counts. */
async function filesOf(ids, { files, folders }, odd) {
  const found = new Map();
  const add = async (name, path) => {
    try {
      const { size, mtimeMs } = await lstat(path);
      if (!(found.get(name)?.mtimeMs >= mtimeMs)) found.set(name, { path, size, mtimeMs });
    } catch (e) {
      if (!e.code) throw e;
      if (!gone(e)) odd();
    }
  };
  for (const id of ids) {
    for (const path of files.get(id) ?? []) await add(id, path);
    for (const folder of folders.get(id) ?? []) {
      // `readdir` goes through a link, so only a real folder is looked into.
      if (!(await entriesOf(folder, odd)).some((e) => e.name === 'subagents' && e.isDirectory())) continue;
      for (const [name, path] of await agentsIn(join(folder, 'subagents'), odd)) await add(`${id}/${name}`, path);
    }
  }
  return found;
}

/** Per ten minutes [new, from memory]. An answer that stands in two transcripts of the session counts once. */
function tensOf(parts) {
  const answers = new Map();
  for (const { answers: own } of parts.values()) {
    for (const [id, [ten, fresh, memory]] of own) {
      const was = answers.get(id) ?? [ten, 0, 0];
      answers.set(id, [was[0], Math.max(was[1], fresh), Math.max(was[2], memory)]);
    }
  }
  const tens = new Map();
  for (const [ten, fresh, memory] of answers.values()) {
    const was = tens.get(ten) ?? [0, 0];
    tens.set(ten, [was[0] + fresh, was[1] + memory]);
  }
  return Object.fromEntries([...tens].sort((a, b) => a[0] - b[0]).map(([ten, sum]) => [new Date(ten * TEN).toISOString(), sum]));
}

/** What a title is known by without keeping it: the same for the titles that `isFor` (src/session-titles.mjs) calls the same. */
export const markOf = (title) => createHash('sha256').update(title.trimEnd().toLowerCase()).digest('hex').slice(0, 16);

/** The work a title says, as { role, job, about }, or null when it says none. The name in a title can be any text, so only its mark is kept, and the keys it starts with. */
function workIn(title) {
  const { role, job, about } = roleOf({ title });
  if (!job) return null;
  if (about.n) return { role, job, about: { n: about.n } };
  if (about.name === undefined) return { role, job, about };
  const keys = keysAtStart(about.name);
  return { role, job, about: { mark: markOf(title), ...(keys.length && { keys }) } };
}

const isSame = (a, b) => {
  const text = ({ job, about }) => JSON.stringify([job, about.pr, about.ticket, about.n, about.mark, [...(about.keys ?? [])].sort()]);
  return text(a) === text(b);
};

/** The one work of a file of form 1, which kept a name as it was. */
const oldWork = ({ role, job, about }) => (job ? [about?.name === undefined ? { role, job, about } : workIn(titleOf(job, about.n ? about : about.name))] : []);

/**
 * The list of what a session worked on, the oldest first, with what its title says now at `at`: a new entry only for other
 * work. `last` is when the board counted before this. Was that long ago, then `seen` says until when the work before was seen.
 */
function workNow(kept, title, at, last) {
  const list = kept?.form === 1 ? oldWork(kept).map((w) => ({ ...w, since: new Date(at).toISOString() })) : (kept?.work ?? []);
  const work = workIn(title);
  const before = list.at(-1);
  if (!work || (before && isSame(before, work))) return list;
  // A clock that was set back changes no order.
  const since = Math.max(at, before ? Date.parse(before.since) : at);
  const seen = before && !(at - last <= GAP) ? { seen: new Date(Math.max(last || 0, Date.parse(before.since))).toISOString() } : {};
  return [...list, { ...work, since: new Date(since).toISOString(), ...seen }];
}

/**
 * What a session worked on and when, as [{ role, job, about, from, to, sure }] that follow each other, `from` and `to` in milliseconds:
 * tokens of ten minutes that begin at or after `from` and before `to` are for that work. `kept` is the file of the session, `createdAt`
 * when it was made. The first work counts from the start and the last one without end. `sure` is false where the board did not see
 * the title: before it first saw work while the session was there already, and while it was off before a change.
 */
export function workParts(kept, createdAt) {
  const list = kept.form === 1 ? oldWork(kept).map((w) => ({ ...w, since: null })) : kept.work;
  if (!list.length) return [{ role: null, job: null, about: null, from: -Infinity, to: Infinity, sure: true }];
  // A change in the middle of ten minutes counts from the next ten on.
  const next = (time) => (time === null ? Infinity : Math.ceil(Date.parse(time) / TEN) * TEN);
  const parts = list.flatMap(({ role, job, about, since }, i) => {
    const from = i ? next(since) : -Infinity;
    const to = i + 1 < list.length ? next(list[i + 1].since) : Infinity;
    // Where in this part the board begins to be sure, and where it ends.
    const begins = Date.parse(since) - createdAt <= GAP ? from : next(since);
    const until = list[i + 1]?.seen ? Math.max(begins, Math.floor(Date.parse(list[i + 1].seen) / TEN) * TEN) : to;
    return [[from, begins, false], [begins, until, true], [until, to, false]].map(([a, b, sure]) => ({ role, job, about, from: a, to: b, sure }));
  });
  return parts.filter((p) => p.from < p.to);
}

const isWork = (v) => v.form === 1 || (Array.isArray(v.work) && v.work.every((w) => w?.job && w.about && Number.isFinite(Date.parse(w.since))));
const isKept = (v) => (v?.form === 1 || v?.form === FORM) && isWork(v) && v.transcripts && typeof v.transcripts === 'object' && Object.values(v.transcripts).every((t) => Number.isSafeInteger(t?.read) && Number.isSafeInteger(t.broken) && t.answers && typeof t.answers === 'object');

/** What the board kept: undefined when there is no file, null when it can't be read. */
async function readKept(file) {
  try {
    const value = JSON.parse(await readFile(file, 'utf8'));
    return isKept(value) ? value : null;
  } catch (e) {
    return e.code === 'ENOENT' ? undefined : null;
  }
}

const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
/** What the counter does not look at again, and the page adds up: the numbers per ten minutes. */
const hasTens = (v) => Boolean(v.tens) && typeof v.tens === 'object' && Object.entries(v.tens).every(([at, sum]) => Number.isFinite(Date.parse(at)) && Array.isArray(sum) && sum.length === 2 && sum.every(isCount));

const opened = new Map(); // folder -> name of a file -> { looks, value }: only what changed is read again, or could not be read

/**
 * What was kept of the sessions of project `id`, for the page: { sessions, unreadable, counting, at }. A session is what its file holds,
 * without the answers, with its `id` and `writtenAt`: when the file was last written. `unreadable` are the ids of the files that can't be read, `counting` says the first
 * count has not ended yet, and `at` is when the last one began, or null.
 */
export async function readCounted(root, id) {
  const dir = join(root, 'data', id, 'numbers', 'sessions');
  const names = (await readdir(dir).catch((e) => (e.code === 'ENOENT' ? [] : Promise.reject(e)))).filter((n) => n.endsWith('.json'));
  const before = opened.get(dir) ?? new Map();
  const now = new Map();
  for (const name of names) {
    const file = join(dir, name);
    const s = await stat(file).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
    if (!s) continue; // it moved to another project just now
    const looks = `${s.mtimeMs} ${s.size}`;
    if (before.get(name)?.value && before.get(name).looks === looks) now.set(name, before.get(name));
    else {
      const kept = await readKept(file);
      if (kept === undefined) continue;
      const { transcripts, ...value } = kept ?? {};
      now.set(name, { looks, value: kept && hasTens(kept) ? { ...value, id: name.slice(0, -5), writtenAt: s.mtimeMs } : null });
    }
  }
  opened.set(dir, now);
  const all = [...now];
  // Not there, or not to be read: the counter makes it again, and until then the first count has not ended.
  const status = await readFile(join(root, 'data', id, 'numbers', 'counted.json'), 'utf8').then(JSON.parse).catch(() => null);
  const at = Date.parse(status?.at);
  return {
    sessions: all.flatMap(([, { value }]) => (value ? [value] : [])),
    unreadable: all.flatMap(([name, { value }]) => (value ? [] : [name.slice(0, -5)])),
    counting: status?.counting !== false,
    at: Number.isFinite(at) ? at : null,
  };
}

/**
 * Counts for the server. `root` is the board's folder; `transcripts`, `sessions` and `longest` (a line) are there for the tests. `log` gets lines that
 * name a session by its id and say how many, never what.
 */
export function createTokenCounter({ root, now = Date.now, log = console.error, transcripts = claudeProjects, sessions = readAllSessions, longest = MAX_LINE }) {
  const seen = new Map(); // session id -> what its files looked like when it was counted
  const said = new Set();
  let stopped = false;
  const once = (line) => {
    if (said.has(line)) return;
    said.add(line);
    log(line);
  };
  const numbers = (id) => join(root, 'data', id, 'numbers');
  const fileOf = (id, session) => join(numbers(id), 'sessions', `${session}.json`);

  /** Counts one session of `project`. `others`: projects that have a file of it from before it moved here. `at` is when the titles were read, `lasts` when each project was counted before. Gives false when not all could be read. */
  async function countOne(s, project, others, places, folder, { at, lasts }) {
    let whole = true;
    const odd = () => (whole = false);
    const ids = s.work?.transcripts ?? [];
    // A folder that could not be opened may be the one that has it.
    if (!places.whole && ids.some((id) => !places.files.has(id))) odd();
    const files = await filesOf(ids, places, odd);
    const looks = JSON.stringify([project, s.title, s.createdAt, ids, [...files].map(([name, f]) => [name, f.path, f.size, f.mtimeMs])]);
    if (seen.get(s.id) === looks && !others.length) return true;

    const file = fileOf(project, s.id);
    let kept = await readKept(file);
    if (kept === undefined && others.length) kept = await readKept(fileOf(others[0], s.id));
    if (kept === null) {
      once(`Tokens: what the board kept of session ${s.id} can’t be read. It is left as it is.`);
      return false;
    }
    const parts = new Map(Object.entries(kept?.transcripts ?? {}).map(([name, t]) => [name, { read: t.read, broken: t.broken, answers: new Map(Object.entries(t.answers)) }]));
    for (const [name, { path }] of files) {
      let handle = null;
      try {
        handle = await openPlain(path, folder);
        const part = handle && (await readOn(handle, parts.get(name) ?? blank(), { since: s.createdAt, stopped: () => stopped, longest }));
        if (stopped) return false;
        if (part) parts.set(name, part);
        else whole = false;
      } catch (e) {
        if (!e.code) throw e;
        whole = false;
        once(`Tokens: a transcript of session ${s.id} can’t be read (${e.code}).`);
      } finally {
        await handle?.close();
      }
    }
    const broken = [...parts.values()].reduce((n, t) => n + t.broken, 0);
    if (broken) once(`Tokens: ${broken} line${broken === 1 ? '' : 's'} of session ${s.id} can’t be read, so ${broken === 1 ? 'it is' : 'they are'} not counted.`);

    const missing = whole ? ids.filter((id) => !parts.has(id)).length : 0;
    const next = {
      form: FORM,
      work: workNow(kept, s.title, at, lasts.get(others[0] ?? project)),
      chat: !s.spawnedBy,
      // Never counted and not there any more: all of it, or some of the transcripts it had.
      ...(whole && !parts.size ? { gone: true } : missing && { missing }),
      ...(!whole && { unread: true }),
      ...(broken && { broken }),
      tens: tensOf(parts),
      transcripts: Object.fromEntries([...parts].map(([name, t]) => [name, { read: t.read, broken: t.broken, answers: Object.fromEntries(t.answers) }])),
    };
    if (others.length || JSON.stringify(next) !== JSON.stringify(kept)) {
      await mkdir(join(numbers(project), 'sessions'), { recursive: true });
      await saveJson(file, next, { indent: 0 });
      // Only now: a chat of the lead can move to another project, and it counts in one.
      for (const id of others) await rm(fileOf(id, s.id), { force: true });
    }
    // What could not be read is tried again, also when it looks the same.
    if (whole) seen.set(s.id, looks);
    return whole;
  }

  /** Counts what is new in every session of these projects ({ id, dir }), the newest first and one file at a time. */
  async function count(projects) {
    const at = now();
    const { all } = await sessions();
    // No session at all could be read: then nothing is known, also not that they are gone.
    if (!all.some(Boolean)) return;
    const status = async (id, value) => {
      await mkdir(numbers(id), { recursive: true });
      await saveJson(join(numbers(id), 'counted.json'), value);
    };
    const keeps = new Map(); // session id -> the projects that have a file of it
    const lasts = new Map(); // project -> when its last count began, NaN when there was none
    for (const { id } of projects) {
      const known = await readFile(join(numbers(id), 'counted.json'), 'utf8').then(JSON.parse).catch(() => null);
      if (!known) await status(id, { counting: true });
      lasts.set(id, Date.parse(known?.at));
      for (const name of await readdir(join(numbers(id), 'sessions')).catch((e) => (gone(e) ? [] : Promise.reject(e)))) {
        if (name.endsWith('.json')) keeps.set(name.slice(0, -5), [...(keeps.get(name.slice(0, -5)) ?? []), id]);
      }
    }
    const folder = transcripts();
    let whole = true;
    const places = await transcriptsIn(folder, () => (whole = false));
    const unread = new Map(projects.map((p) => [p.id, 0]));
    for (const { session, dir } of homesOf(all, projects.map((p) => p.dir)).sort((a, b) => b.session.lastActivityAt - a.session.lastActivityAt)) {
      if (stopped) return;
      if (!ID.test(session.id)) continue;
      const has = keeps.get(session.id) ?? [];
      // Started as much here as there: it stays where it is counted already.
      const home = projects.find((p) => p.dir === dir)?.id ?? has[0];
      if (!home) continue;
      try {
        if (!(await countOne(session, home, has.filter((id) => id !== home), { ...places, whole }, folder, { at, lasts }))) unread.set(home, unread.get(home) + 1);
      } catch (e) {
        unread.set(home, unread.get(home) + 1);
        once(`Tokens: session ${session.id} could not be counted (${e.code ?? e.name}).`);
      }
    }
    if (stopped) return;
    for (const [id, n] of unread) await status(id, { counting: false, at: new Date(at).toISOString(), ...(n && { unread: n }) });
  }

  return { count, stop: () => (stopped = true) };
}
