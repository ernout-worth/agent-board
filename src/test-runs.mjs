// Heavy test runs take turns (AB-269): one queue for the whole computer, over all projects. `node team.mjs turn` runs it.
// Each run is a file of its own, data/<project>/test-runs/<id>.json, so the board knows what waits, goes on, ended or was
// cut off. Nothing here says whether a test passed for merging: only what GitHub says about a commit does that.
// The projects take turns, and only the newest run of one command in one folder waits (AB-288).
// data/test-runs-lock/ makes sure that two programs never take a place at the same moment.
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, stat, statfs, unlink } from 'node:fs/promises';
import { constants, cpus, getPriority, setPriority, uptime } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { readPause, writeNote } from './pause.mjs';
import { createJson, readFolders, readJsonDir, readJsonFile, saveJson } from './store.mjs';

const run = promisify(execFile);
export const PAUSED_EXIT = 75;
/** A newer run of the same command in the same folder took its place: nothing was tested. */
export const REPLACED_EXIT = 76;
/** The longest a full computer holds a light run back. */
const LIGHT_HELD = 10 * 60_000;
/** The part of the processors that must have been free for a second heavy run, and for a light run next to a heavy one. */
const FREE_FOR_HEAVY = 1 / 4;
const FREE_FOR_LIGHT = 1 / 20;
/** A measurement covers 30 to 60 seconds. */
const SHORTEST = 30_000;
const LONGEST = 60_000;
/** Longer between two looks, and the computer slept or nobody looked: what came before says nothing about now. */
const GAP = 20_000;
export const MIN_FREE = 4 * 1024 ** 3;
const KEPT = 24 * 3600_000;
const RECORD = /^[\w-]+\.json$/;
const LOCK = /^\d+\.json$/;

const runsDir = (root, id) => join(root, 'data', id, 'test-runs');
const lockDir = (root) => join(root, 'data', 'test-runs-lock');

/** How many heavy runs may go on at once, from team/settings.json. Anything but a whole number from 1 on counts as 1. */
export function testRunsOf(settings) {
  const value = settings?.testRuns;
  if (Number.isInteger(value) && value >= 1) return { runs: value, problem: null };
  return { runs: 1, problem: `team/settings.json: "testRuns" must be a whole number from 1, ${value === undefined ? 'and it is missing' : `not ${JSON.stringify(value)}`}. It counts as 1.` };
}

/**
 * What `testQueue` in config.json says for this computer, as `{ runs, free, problem }`: how many heavy runs may go on at once,
 * before `testRuns`, and the part of the processors that must be free for a next one. One that is left out or wrong is null.
 */
export function testQueueOf(config) {
  const own = config?.testQueue;
  if (own === undefined) return { runs: null, free: null, problem: null };
  const wrong = [];
  const read = (key, fits, must) => {
    const value = own?.[key];
    if (value === undefined || fits(value)) return value ?? null;
    wrong.push(`"testQueue.${key}" must be ${must}, not ${JSON.stringify(value)}`);
    return null;
  };
  if (typeof own !== 'object' || own === null || Array.isArray(own)) wrong.push(`"testQueue" must be like {"runs": 3, "free": 0.15}, not ${JSON.stringify(own)}`);
  const runs = read('runs', (v) => Number.isInteger(v) && v >= 1 && v <= 6, 'a whole number from 1 to 6');
  const free = read('free', (v) => typeof v === 'number' && v >= 0.1 && v <= 0.5, 'a number from 0.1 to 0.5');
  return { runs, free, problem: wrong.length ? `config.json: ${wrong.join('; ')}. What is wrong counts as if it isn’t there.` : null };
}

/** The same, from the file itself, which is only read here. Without a file that can be read nothing is chosen. */
export const readTestQueue = (root) => readFile(join(root, 'config.json'), 'utf8').then(JSON.parse).catch(() => null).then(testQueueOf);

/** When a program started, as the system says it, or null where it can't be asked. Tells it from a later one with its number. */
export async function bornOf(pid, platform = process.platform) {
  try {
    const [file, args] = platform === 'win32'
      ? ['powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${Number(pid)}).StartTime.ToFileTimeUtc()`]]
      : ['ps', ['-o', 'lstart=', '-p', String(Number(pid))]];
    const { stdout } = await run(file, args, { env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, timeout: 10_000 });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/** Whether the program `{ pid, born }`, seen at `at`, still runs. In doubt it does. */
async function alive({ pid, born, at }, { bornAt = bornOf } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  // From before the computer started: gone, whatever has that number now. A minute for a clock that was set.
  if (Date.parse(at) < Date.now() - uptime() * 1000 - 60_000) return false;
  try {
    process.kill(pid, 0);
  } catch (e) {
    if (e.code === 'ESRCH') return false;
  }
  if (!born) return true;
  const now = await bornAt(pid);
  return now === null || now === born;
}

const isRecord = (v) => typeof v?.ticket === 'string' && ['waits', 'goes', 'ended', 'cut'].includes(v.state) && typeof v.askedAt === 'string';

/** A run that waits or goes on is cut off when neither its program nor its command runs any more. */
async function stateOf(record, deps) {
  if (record.state !== 'waits' && record.state !== 'goes') return record.state;
  for (const who of [record, record.child]) if (who && (await alive({ ...who, at: who.at ?? record.askedAt }, deps))) return record.state;
  return 'cut';
}

/** The runs of one project, oldest first, with the state they have now, and a line in `unread` for a file that can't be read. */
export async function readRuns(root, id, deps) {
  const unread = [];
  const found = await readJsonDir(runsDir(root, id), {
    match: RECORD,
    // A day of runs can be some hundreds of files, and the page reads them all.
    together: 32,
    check: (v) => (isRecord(v) ? null : 'is no test run'),
    line: (name, why) => `The board can’t read data/${id}/test-runs/${name} (it ${why}).`,
    unread,
  });
  const runs = [];
  // Asked together: each live run asks the system about its program.
  const states = await Promise.all(found.map(({ value }) => stateOf(value, deps)));
  for (const [i, { name, value }] of found.entries()) {
    let record = value;
    let state = states[i];
    if (state === 'cut' && record.state !== 'cut') {
      // It may have written its end and gone between the reading and the asking: its own word counts.
      record = await readJsonFile(join(runsDir(root, id), name), { check: (v) => (isRecord(v) ? null : 'no'), unread: [] });
      if (!record) continue;
      if (record.state === 'ended' || record.state === 'cut') state = record.state;
    }
    runs.push({ ...record, name, project: id, state });
  }
  runs.sort((a, b) => a.askedAt.localeCompare(b.askedAt) || a.name.localeCompare(b.name));
  return { runs, unread };
}

/** What `status` says of the runs of a project, or nothing when none waits or goes on. */
export async function runsText(root, id, deps) {
  const { runs, unread } = await readRuns(root, id, deps);
  const waits = runs.filter((r) => r.state === 'waits');
  const goes = runs.filter((r) => r.state === 'goes');
  const one = (r) => `- ${r.ticket}${r.commit ? ` at ${r.commit.slice(0, 7)}` : ''}${r.light ? ', light' : ''}, since ${r.since ?? r.askedAt}`;
  const queue = queueText(await everyRun(root, deps));
  const lines = waits.length || goes.length || queue ? ['## Test runs', `${waits.length} waiting, ${goes.length} going on.`, ...goes.map(one), ...(queue ? [queue] : [])] : [];
  return [...lines, ...unread.map((u) => `Problem: ${u}`)].join('\n');
}

/** How many runs wait per project on the whole computer and which is next, or nothing when none waits. */
function queueText(runs) {
  const per = new Map();
  for (const r of runs) if (r.state === 'waits') per.set(r.project, (per.get(r.project) ?? 0) + 1);
  if (!per.size) return '';
  const order = expectedOrder(runs);
  const next = [['Next', false], ['Next light run', true]].flatMap(([label, light]) => {
    const r = order.find((r) => Boolean(r.light) === light);
    return r ? [`${label}: ${r.ticket} of ${r.project}.`] : [];
  });
  return [`Waiting on this computer, per project: ${[...per].map(([id, n]) => `${id} ${n}`).join(', ')}.`, ...next].join(' ');
}

/**
 * Runs of every project on this computer, also one that is not on the board any more: the queue is the computer's. `unread`
 * holds a line for each file or folder that can't be read, and `by` those lines per project.
 */
export async function readQueue(root, deps) {
  const unread = [];
  // A folder that can't be read holds no run that can be counted: it gives a line, and never stops anyone's tests.
  const ids = await readFolders(join(root, 'data'), { unread });
  const found = await Promise.all(ids.map((id) => readRuns(root, id, deps)));
  const runs = found.flatMap((f) => f.runs).sort((a, b) => a.askedAt.localeCompare(b.askedAt) || a.name.localeCompare(b.name));
  unread.push(...found.flatMap((f) => f.unread));
  return { runs, unread, by: new Map(ids.map((id, i) => [id, found[i].unread])) };
}

/** How long the page takes the system's word for when a program started: asking it costs a program of its own each time. */
const BORN_KEPT = 30_000;
const bornSeen = new Map(); // pid -> { at, born }
export function bornSoon(pid, ask = bornOf, now = Date.now()) {
  const hit = bornSeen.get(pid);
  if (hit && now - hit.at < BORN_KEPT) return hit.born;
  const born = ask(pid);
  bornSeen.set(pid, { at: now, born });
  // No answer is not kept.
  born.then((value) => value === null && bornSeen.delete(pid));
  return born;
}

const reading = new Map(); // root -> the reading of the queue that goes on
/** What the page knows of the processors: a look each time it asks for the queue. */
const pageMeter = meter();

/**
 * The queue for the page: what `readQueue` gives, with what `queueOnPage` needs besides. Who asks while a reading goes on
 * gets that one, so the projects of one round share it. `projects` are those of the board, for their names.
 */
export async function pageQueue(root, projects, { meter: processors = pageMeter, ...deps } = {}) {
  processors.look();
  let found = reading.get(root);
  if (!found) {
    const settings = readFile(join(root, 'team', 'settings.json'), 'utf8').then(JSON.parse).catch(() => null);
    found = Promise.all([readQueue(root, { bornAt: bornSoon, ...deps }), settings, readTestQueue(root)]).then(([queue, s, own]) => ({ ...queue, max: own.runs ?? testRunsOf(s).runs, free: processors.free, ...(own.free && { spare: own.free }) }));
    reading.set(root, found);
    found.finally(() => reading.delete(root)).catch(() => {});
  }
  return { ...(await found), names: Object.fromEntries(projects.map((p) => [p.id, p.name])) };
}

const everyRun = async (root, deps) => (await readQueue(root, deps)).runs;

/** Removes runs that are over for a day, and writes down as cut off what is. Only while holding the lock. */
async function tidy(root, runs, now) {
  for (const r of runs) {
    const file = join(runsDir(root, r.project), r.name);
    const over = r.state === 'ended' || r.state === 'cut';
    if (!over) continue;
    const { name: _, project: __, ...record } = r;
    if (!record.endedAt) await saveJson(file, { ...record, endedAt: now.toISOString() }).catch(() => {});
    else if (now - Date.parse(record.endedAt) > KEPT) await unlink(file).catch(() => {});
  }
  // A file nobody can read says nothing about a run. After a day it goes.
  for (const id of await readFolders(join(root, 'data'))) {
    for (const name of await readdir(runsDir(root, id)).catch(() => [])) {
      const file = join(runsDir(root, id), name);
      const unread = [];
      if ((await readJsonFile(file, { check: (v) => (isRecord(v) ? null : 'no'), unread })) !== null) continue;
      const at = await stat(file).catch(() => null);
      if (at && now - at.mtimeMs > KEPT) await unlink(file).catch(() => {});
    }
  }
}

/**
 * Runs `work` as the only one on this computer, or gives `{ busy: true }` while another does. The lock is the file with
 * the highest number in data/test-runs-lock/. Who finds its holder gone makes the next number, which only one can; the
 * highest is never removed, so who was slow sees that there is a higher one and steps back.
 */
export async function locked(root, me, work, deps) {
  const dir = lockDir(root);
  await mkdir(dir, { recursive: true });
  const numbers = async () => (await readdir(dir)).filter((n) => LOCK.test(n)).map((n) => Number.parseInt(n, 10)).sort((a, b) => a - b);
  const top = (await numbers()).at(-1) ?? 0;
  if (top) {
    // A lock that can't be read holds nothing: it is written whole, so it was damaged.
    const holder = await readJsonFile(join(dir, `${top}.json`), { unread: [] });
    if (holder && !holder.free && (await alive(holder, deps))) return { busy: true };
  }
  const mine = join(dir, `${top + 1}.json`);
  if (!(await createJson(mine, { ...me, at: new Date().toISOString() }))) return { busy: true };
  const all = await numbers();
  if (all.at(-1) > top + 1) {
    await unlink(mine).catch(() => {});
    return { busy: true };
  }
  for (const n of all.filter((n) => n < top + 1)) await unlink(join(dir, `${n}.json`)).catch(() => {});
  try {
    return { value: await work() };
  } finally {
    // Left as it is, it would hold the queue for as long as this program runs.
    await saveJson(mine, { free: true }).catch(() => unlink(mine).catch(() => {}));
  }
}

/** One look at the processors: what all of them did since they started, and how much of that was nothing. */
export function lookAt(processors = cpus(), at = Date.now()) {
  const sum = (of) => processors.reduce((all, { times }) => all + of(times), 0);
  return { at, processors: processors.length, idle: sum((t) => t.idle), total: sum((t) => t.user + t.nice + t.sys + t.idle + t.irq) };
}

/** The looks to measure from, with `now` added. After a clock that went back, a sleep or other processors it starts again. */
function keepLooks(looks, now) {
  const last = looks.at(-1);
  const broken = last && (now.at < last.at || now.at - last.at > GAP || now.processors !== last.processors);
  return [...(broken ? [] : looks), now].filter((l) => now.at - l.at <= LONGEST);
}

/** The part of the processors that was free, 0 to 1, by the looks made from `from` on. Null where that can't be said. */
function freeOver(looks, from) {
  const now = looks.at(-1);
  const then = looks.find((l) => l.at >= from);
  if (!then || now.at - then.at < SHORTEST) return null;
  const [idle, total] = [now.idle - then.idle, now.total - then.total];
  // More than the processors can do in that time: the clock was set back a little.
  const most = (now.at - then.at) * now.processors * 1.5;
  return total > 0 && total <= most && idle >= 0 && idle <= total ? idle / total : null;
}

/**
 * Measures how much of the computer is free, on every system: `look` remembers what the processors did until now, and
 * `free(from)` gives the free part over the last 30 to 60 seconds, of looks made from `from` on, or null without one.
 */
export function meter(see = lookAt) {
  let looks = [];
  return { look: () => { looks = keepLooks(looks, see()); }, free: (from = 0) => freeOver(looks, from) };
}

/**
 * When the newest run began: a second heavy one waits for a measurement made wholly after it, so that two don't begin on
 * the same free part. A time far ahead is from a clock that was changed, and says nothing.
 */
const lastBegan = (runs, now) => Math.max(0, ...runs.map((r) => Date.parse(r.since)).filter((at) => at <= now + LONGEST));
const freeOn = async (dir) => statfs(dir).then((s) => s.bavail * s.bsize, () => null);

/**
 * The waiting run whose turn it is: `runs` are the heavy or the light ones, in the order they were asked for. Of the heavy
 * ones it is the first of the project whose last run began longest ago, or that had none.
 */
function nextOf(runs, light) {
  const waits = runs.filter((r) => r.state === 'waits');
  // Without `same` an older command asked it, and that one begins only when it asked first: any other answer here, and
  // both would wait for each other.
  if (light || !waits[0]?.same) return waits[0];
  const began = new Map();
  for (const r of runs) if (r.since && !(began.get(r.project) >= r.since)) began.set(r.project, r.since);
  const last = (r) => began.get(r.project) ?? '';
  return waits.filter((r) => r.same).reduce((a, b) => (last(b) < last(a) ? b : a));
}

/** The waiting runs of one kind in the order `nextOf` would choose them, each taken as begun before the next is chosen. */
function laneOrder(runs, light) {
  let left = runs.filter((r) => Boolean(r.light) === light);
  const order = [];
  for (let next = nextOf(left, light); next; next = nextOf(left, light)) {
    order.push(next);
    // A time later than any real one, so this project counts as the one that began last.
    const since = `9999-${String(order.length).padStart(6, '0')}`;
    left = left.map((r) => (r === next ? { ...r, state: 'goes', since } : r));
  }
  return order;
}

/**
 * The runs that wait on this computer, in the order in which they are expected to begin. `runs` are those of the whole
 * computer, in the order they were asked for. Heavy and light runs have a turn of their own, each in the order `nextOf`
 * would choose; of the two that are up next the one asked first stands first. A new run or a busy computer can change it.
 */
export function expectedOrder(runs) {
  const [heavy, light] = [false, true].map((kind) => laneOrder(runs, kind));
  const order = [];
  while (heavy.length && light.length) order.push((light[0].askedAt < heavy[0].askedAt ? light : heavy).shift());
  return [...order, ...heavy, ...light];
}

/** Whether a run waits for no other reason than that the computer is busy, though a place of its kind is free. */
function heldByLoad({ runs, max, free, spare, now }) {
  return [false, true].some((light) => {
    const next = nextOf(runs.filter((r) => Boolean(r.light) === light), light);
    if (!next || runs.filter((r) => Boolean(r.light) === light && r.state === 'goes').length >= (light ? 1 : max)) return false;
    // Without a measurement nothing says that the computer is busy.
    return free(light ? 0 : lastBegan(runs, now)) !== null && !mayBegin({ runs, me: { ...next, light }, max, free, spare, now });
  });
}

/**
 * The queue as the tab Team shows it: how many runs go on and wait, per project, and each run, those going on first and then
 * those waiting in the expected order. Of a run only its ticket, project, kind and time go to the page. `runs` and `unread`
 * are what `readQueue` gave, `names` the name of each project by its id; `max`, `free` and `spare` as `mayBegin` takes them.
 */
export function queueOnPage({ runs, unread = [], names = {}, max = 1, free = () => null, spare }, { project, cards = [], now = Date.now() } = {}) {
  const going = runs.filter((r) => r.state === 'goes').sort((a, b) => String(a.since).localeCompare(String(b.since)));
  const waiting = expectedOrder(runs);
  const nameOf = (id) => (Object.hasOwn(names, id) ? names[id] : id);
  const per = new Map();
  for (const r of [...going, ...waiting]) {
    const of = per.get(r.project) ?? { project: nameOf(r.project), going: 0, waiting: 0 };
    of[r.state === 'goes' ? 'going' : 'waiting'] += 1;
    per.set(r.project, of);
  }
  // Only a run of this project has a ticket the page can open.
  const cardOf = (r) => (r.project === project ? cards.find((c) => c.key?.toLowerCase() === r.ticket.toLowerCase() || String(c.number) === r.ticket.replace(/^#/, '')) : null);
  const row = (r) => {
    const card = cardOf(r);
    return { ticket: r.ticket, ...(card && { id: card.id }), project: nameOf(r.project), since: Date.parse(r.state === 'goes' ? r.since : r.askedAt) || 0, goes: r.state === 'goes', light: Boolean(r.light) };
  };
  return { going: going.length, waiting: waiting.length, per: [...per.values()], list: [...going, ...waiting].map(row), busy: heldByLoad({ runs, max, free, spare, now }), unread: unread.length > 0 };
}

/**
 * Whether a run may begin: `runs` are those of the whole computer, `me` waits among them, `free` is that of a `meter` and
 * `spare` the part that must have been free for a next heavy run.
 */
export function mayBegin({ runs, me, max, free, spare = FREE_FOR_HEAVY, now = Date.now() }) {
  const same = runs.filter((r) => Boolean(r.light) === me.light);
  const next = nextOf(same, me.light);
  if (next && next.name !== me.name) return false;
  // A light run next to a heavy one, on a computer with next to nothing free: it waits, though never for long. It has
  // only just started, so until it has measured nothing says that there is room.
  const heavyGoes = runs.some((r) => !r.light && r.state === 'goes');
  if (me.light && heavyGoes && now - Date.parse(next?.askedAt) < LIGHT_HELD) {
    const left = free();
    if (left === null || left < FREE_FOR_LIGHT) return false;
  }
  const going = same.filter((r) => r.state === 'goes').length;
  if (going === 0) return true;
  if (me.light || going >= max) return false;
  const left = free(lastBegan(runs, now));
  return left !== null && left >= spare;
}

/** Whether a run asked after `me`, of the same command in the same folder of its project, waits or has begun. */
export function replaced(runs, me) {
  return runs.some((r) => r.project === me.project && r.same === me.same && r.askedAt > me.askedAt && (r.state === 'waits' || r.since));
}

/** The program to start: on Windows `npm` and `npx` are scripts, which only a shell can start, so Node runs them itself. */
export function commandOf([file, ...args], platform = process.platform, node = process.execPath) {
  const npm = platform === 'win32' && /^(npm|npx)(\.cmd)?$/i.exec(file)?.[1];
  return npm ? [node, [join(dirname(node), 'node_modules', 'npm', 'bin', `${npm.toLowerCase()}-cli.js`), ...args]] : [file, args];
}

/**
 * What a run in this folder tests: { commit, clean }. `clean` only when git says that nothing in it differs from the commit, new
 * files included: otherwise the run says nothing about that commit.
 */
async function folderOf(cwd) {
  const git = (...args) => run('git', ['--no-optional-locks', ...args], { cwd }).then((r) => r.stdout.trim(), () => null);
  return { commit: await git('rev-parse', 'HEAD'), clean: (await git('status', '--porcelain')) === '' };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clock = () => new Date().toTimeString().slice(0, 8);

/**
 * Waits until it is its turn, runs `command` in `cwd` and gives the exit code to end with: that of the command, 75 when the
 * project is on pause and 76 when a newer run replaced it (then nothing began), 1 when the disk is too full. Its own
 * lines go to `say`, never to the output of the command. `signals` is where it hears that it has to stop.
 */
export async function takeTurn({ root, project, ticket, command, cwd, light = false, max = 1, session = null, say = (line) => console.error(line), every = 2000, stdio = 'inherit', signals = process, deps = {} }) {
  const { processorsFree = meter(), freeNow = freeOn, bornAt = bornOf, save = saveJson, timeNow = Date.now } = deps;
  const id = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const self = { pid: process.pid, born: await bornAt(process.pid) };
  // Which command in which folder, without writing either down.
  const same = createHash('sha256').update(JSON.stringify([cwd, command])).digest('hex').slice(0, 16);
  // The session is what the tab Team shows the run at (AB-303): only its id.
  const record = { ticket, ...(session && { session }), ...(await folderOf(cwd)), light, same, state: 'waits', askedAt: new Date().toISOString(), ...self };
  const file = join(runsDir(root, project.id), `${id}.json`);
  let written = true;
  /** Writing down is for the board; it never stops the run. */
  const write = async (more) => {
    Object.assign(record, more);
    try {
      await mkdir(runsDir(root, project.id), { recursive: true });
      await save(file, record);
    } catch (e) {
      if (!e.code) throw e;
      if (written) say(`The board can’t write down this run (${e.code}).`);
      written = false;
      // What it says now is no longer true, and a run that "waits" would hold up those behind it.
      await unlink(file).catch(() => {});
    }
  };

  let stopped = null;
  let child = null;
  const stop = (signal) => {
    stopped = signal;
    // A program that never started has no number, and signalling it would reach the whole group.
    if (child?.pid) child.kill(signal);
  };
  const heard = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const signal of heard) signals.on(signal, stop);

  /** On pause: says so, notes it for after Play and gives the code to end with. */
  const held = async () => {
    const pause = await readPause(root, project.id);
    if (!pause.paused) return false;
    if (session) await writeNote(root, project.id, { session, step: `run again in ${basename(cwd)}: ${command.join(' ')}` }).catch(() => say('The board could not note this run.'));
    say(`${project.name} is on pause, so this run did not begin and nothing was tested. Save what you have, say in your handoff that it is still to do, and end your turn. After Play the lead sends you on: then start this same run again.${session ? '' : ' Name this run in your report.'}`);
    return true;
  };

  const full = async () => {
    const free = await freeNow(cwd);
    return free !== null && free < MIN_FREE;
  };

  try {
    await write({});
    let told = false;
    for (;;) {
      if (stopped) return await end({ state: 'cut', signal: stopped }, 128 + (constants.signals[stopped] ?? 0));
      if (await held()) return await remove(PAUSED_EXIT);
      // Without a record the others can't see this run, so there is no turn to take.
      if (!written) break;
      processorsFree.look();
      let turn = null;
      try {
        turn = await locked(root, self, async () => {
          const runs = await everyRun(root, { bornAt });
          await tidy(root, runs, new Date());
          const me = { name: `${id}.json`, project: project.id, light, same, askedAt: record.askedAt };
          if (replaced(runs, me)) return 'replaced';
          // Read at every look, so a change counts for a run that waits already.
          const chosen = await readTestQueue(root);
          if (!mayBegin({ runs, me, max: chosen.runs ?? max, free: processorsFree.free, spare: chosen.free ?? undefined, now: timeNow() })) return 'wait';
          if (await full()) return 'full';
          if (await held()) return 'paused';
          await write({ state: 'goes', since: new Date().toISOString() });
          return 'go';
        }, { bornAt });
      } catch (e) {
        if (!e.code) throw e;
        say(`The queue can’t be used (${e.code}), so this run does not wait.`);
        break;
      }
      if (turn.value === 'go') break;
      if (turn.value === 'paused') return await remove(PAUSED_EXIT);
      if (turn.value === 'full') return await noRoom();
      if (turn.value === 'replaced') {
        say('A newer run of this command in this folder took its place, so this run did not begin and nothing was tested.');
        return await remove(REPLACED_EXIT);
      }
      if (!told) say(`Waiting for a turn since ${clock()}.`);
      told = true;
      // Only busy with another's look: try again soon.
      await sleep(turn.busy ? Math.min(100, every) : every);
    }
    // A full disk is also what keeps a run from being written down.
    if (record.state !== 'goes' && (await full())) return await noRoom();
    say(`It is your turn, since ${clock()}.`);
    // The folder can have changed while it waited: what it holds now is what is tested.
    const now = await folderOf(cwd);
    await write({ ...now, ...(record.state !== 'goes' && { state: 'goes', since: new Date().toISOString() }) });
    return await go();
  } finally {
    for (const signal of heard) signals.off(signal, stop);
  }

  async function remove(code) {
    await unlink(file).catch(() => {});
    return code;
  }

  async function noRoom() {
    say('Less than 4 GB is free on the disk, so this run did not begin and nothing was tested. Make room and start it again.');
    return remove(1);
  }

  async function end(more, code) {
    await write({ ...more, child: undefined, endedAt: new Date().toISOString() });
    return code;
  }

  async function go() {
    if (stopped) return end({ state: 'cut', signal: stopped }, 128 + (constants.signals[stopped] ?? 0));
    // The command inherits it. Raising a priority is not allowed, so only ever lower it.
    if (getPriority() < constants.priority.PRIORITY_BELOW_NORMAL) setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
    const [exe, args] = commandOf(command);
    child = spawn(exe, args, { cwd, stdio, shell: false });
    const done = new Promise((resolve) => {
      child.on('error', (e) => resolve({ error: e }));
      child.on('close', (code, signal) => resolve({ code, signal }));
    });
    if (child.pid) await write({ child: { pid: child.pid, born: await bornAt(child.pid), at: new Date().toISOString() } });
    const { error, code, signal } = await done;
    if (error) {
      say(`The command could not be started: ${error.message}`);
      return end({ state: 'ended', code: 127 }, 127);
    }
    const by = stopped ?? signal;
    if (by) return end({ state: 'cut', signal: by }, 128 + (constants.signals[by] ?? 0));
    return end({ state: 'ended', code }, code);
  }
}
