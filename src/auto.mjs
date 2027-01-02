// The two switches per project: auto-fix and auto-merge, in data/<project>/auto-merge/switch.json on this computer,
// and next to it each attempt of auto-fix, fix-<pr>-<n>.json: n is the next free number, a file is never replaced by another attempt.
// Of auto-merge there is one attempt per commit, <pr>-<commit>.json, and sensitive.json has the tickets that were ever sensitive.
// Only this module writes there, through src/store.mjs. Only a click of the user on the page sets a switch: there is no
// command for it. The server reads the files of its projects at the start and keeps the switches itself after that, so
// whatever changes a file while it runs never turns anything on: it turns both off. The same goes for a project that
// joins later, and one that leaves the board has both off. At the start an "on" counts only when the board's own record
// (src/own-record.mjs) holds exactly what the file holds (AB-330). The same file holds what the user said about live, and
// what the board did when the project went live (AB-259): `notLive`, `merge.forLive` and `back`.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { namesMergingRules } from './actions.mjs';
import { writeFix } from './fixes.mjs';
import { ownRecord } from './own-record.mjs';
import { Refused } from './requests.mjs';
import { createJson, readJsonDir, readJsonFile, saveJson } from './store.mjs';

const NAMES = { fix: 'Auto-fix', merge: 'Auto-merge' };
const KEYS = Object.keys(NAMES);

/** Whether the work behind a switch exists. Until it does, nobody can turn it on: a later release would start it by itself. `mergeAll` is the widest position of auto-merge (AB-258, open since AB-259). */
export const BUILT = Object.freeze({ fix: true, merge: true, mergeAll: true });
// Nothing is real in the demo, so there everything can be tried.
const ALL = Object.freeze({ fix: true, merge: true, mergeAll: true });

/** The positions of auto-merge (AB-258), from narrow to wide: what the file holds is `merge.on`, and `merge.all` for the widest. */
const POSITIONS = ['off', 'ordinary', 'all'];
const SAYS = { off: 'Auto-merge is off.', ordinary: 'Auto-merge is on for ordinary tickets.', all: 'Auto-merge is on for almost all tickets.' };
const rankOf = ({ on, all }) => (on ? (all ? 2 : 1) : 0);

const TURN_ON = ' Turn them on here if you want them.';
export const CHANGED_OUTSIDE = `Auto-fix and auto-merge were turned off: their file was changed outside the board.${TURN_ON}`;
export const CANT_TELL = `Auto-fix and auto-merge are off: the board can’t tell that you set them.${TURN_ON}`;
/** The kind of record of the switches. */
export const RECORD = 'switches';
const textOf = (state) => JSON.stringify(state, null, 2);
const anyOn = (state) => KEYS.some((key) => state[key].on);
const isTime = (t) => typeof t === 'string' && !Number.isNaN(Date.parse(t));
/** Whether the file holds something that counts only as the board saved it: a switch that is on, or a word about live. */
const holdsSomething = (state) => anyOn(state) || Boolean(state.notLive || state.back);
const WHY_BACK = ['document', 'build', 'unsure', 'line', 'item'];
const cantRead = (id) => `The board could not read data/${id}/auto-merge/switch.json, so auto-fix and auto-merge are off.`;

const dirOf = (root, id) => join(root, 'data', id, 'auto-merge');
const fileOf = (root, id) => join(dirOf(root, id), 'switch.json');

const off = (changedAt = null) => ({ fix: { on: false, changedAt }, merge: { on: false, changedAt } });

/** The file as it is: its text, null when there is none, and `unread` with the code when it is there and can't be read. */
async function readText(file) {
  try {
    return { text: await readFile(file, 'utf8') };
  } catch (e) {
    if (e.code === 'ENOENT') return { text: null };
    if (!e.code) throw e;
    return { text: null, unread: e.code };
  }
}

/** The switches a file says. Anything the board did not write itself counts as off. `broken` when it is not such a file at all. */
function parse(text) {
  if (text === null) return { state: off(), broken: false };
  let value = null;
  try {
    value = JSON.parse(text);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { state: off(), broken: true };
  const state = off();
  for (const key of KEYS) {
    const { on, changedAt, all } = Object(value[key]);
    // The widest position counts only when it is exactly true and auto-merge is on.
    // `forLive`: the widest position was accepted for a live project, which only that position can be.
    const widest = key === 'merge' && on === true && all === true;
    if (isTime(changedAt)) state[key] = { on: on === true, changedAt, ...(widest && { all: true }), ...(widest && value[key].forLive === true && { forLive: true }) };
  }
  if (isTime(value.notLive)) state.notLive = value.notLive;
  const { at, why } = Object(value.back);
  if (isTime(at) && WHY_BACK.includes(why)) state.back = { at, why };
  // The board turned both off because it could not tell, and no click came since: it still says so.
  if (value.asks === true && !anyOn(state)) state.asks = true;
  return { state, broken: false };
}

/** What the page and `status` get: per switch whether it is on, since when, and whether it can be turned on. */
const viewOf = (state, built, notice) => ({
  ...Object.fromEntries(KEYS.map((key) => {
    const on = built[key] && state[key].on;
    // `all`: auto-merge stands on the widest position. `allBuilt`: that position can be chosen.
    const widest = key === 'merge' && built.mergeAll;
    return [key, { on, since: on ? state[key].changedAt : null, built: built[key], ...(widest && on && state[key].all && { all: true }), ...(widest && on && state[key].forLive && { forLive: true }), ...(widest && { allBuilt: true }) }];
  })),
  // What goes with the widest position, only where it can be chosen.
  ...(built.mergeAll && state.notLive && { notLive: state.notLive }),
  ...(built.mergeAll && state.back && { back: state.back }),
  // Only asks for a click while there is a switch to click.
  notice: KEYS.some((key) => built[key]) ? notice : notice?.replace(TURN_ON, '') ?? null,
});

/** Whether the file says on for something this board would not have saved. `known`: the project was there at the start. */
const fromOutside = (state, open, known) => KEYS.some((key) => state[key].on && !(known && open[key])) || Boolean(state.merge.all && !open.mergeAll)
  || Boolean((state.notLive || state.back) && !(known && open.mergeAll));

/**
 * The first look at a file of switches: what it holds, and `off` with the sentence when what it says is on can't count.
 * `record` is null in the demo.
 */
async function firstLook(file, id, { open, known, record }) {
  const { state, broken } = parse(file.text);
  if (file.unread || broken) return { state, notice: cantRead(id) };
  if (fromOutside(state, open, known)) return { state, off: CHANGED_OUTSIDE };
  if (record && holdsSomething(state) && !(await record.holds(id, RECORD, file.text))) return { state, off: CANT_TELL };
  return { state, notice: state.asks ? CANT_TELL : null };
}

/** The switches of a project as the board would take them at a start, for a command that only shows them. It writes nothing. */
export async function readSwitches(root, id, built = BUILT) {
  const seen = await firstLook(await readText(fileOf(root, id)), id, { open: built, known: true, record: ownRecord(root) });
  return viewOf(seen.off ? off() : seen.state, built, seen.off ?? seen.notice);
}

/** A line per project: what is done with `inLine(id, work)` for one id goes one after the other, also after one that threw. */
export function lineUp() {
  const lines = new Map(); // id -> the last thing in line
  return (id, work) => {
    const done = (lines.get(id) ?? Promise.resolve()).then(work);
    lines.set(id, done.catch(() => {}));
    return done;
  };
}

/**
 * The switches as the server keeps them. `look` and `set` of one project go one after the other: two clicks at the same
 * moment both count, and the board never takes its own half-finished save for a change from outside.
 * `atStart` are the ids of the projects that are on the board when the server starts: only their files are believed.
 * `demo` keeps everything in memory and can turn both on.
 */
export function createSwitches({ root, atStart = [], demo = false, built = BUILT, now = () => new Date() }) {
  const open = demo ? ALL : built;
  const believed = new Set(atStart);
  const projects = new Map(); // id -> { state, seen, notice, unsaved } (unsaved: an "off" the file doesn't have yet)
  const inLine = lineUp();
  const record = demo ? null : ownRecord(root);
  const tolerate = (e) => {
    if (!e.code) throw e;
    return e;
  };

  /**
   * Saves the state, the file first and then the record, and remembers what the file holds then. `narrower`: the record
   * goes first, so that whatever fails after it, no record of an "on" is left and off is what remains.
   */
  async function save(id, entry, state, { narrower = false } = {}) {
    if (!demo) {
      entry.forgot = narrower && (await record.forget(id, RECORD).then(() => true, (e) => !tolerate(e)));
      await mkdir(dirOf(root, id), { recursive: true });
      await saveJson(fileOf(root, id), state);
    }
    // As saveJson writes it. Reading the file back could take over a change that came in between.
    entry.seen = { text: demo ? null : textOf(state) };
    await record?.keep(id, RECORD, textOf(state));
    entry.unsaved = false;
    entry.stale = false;
  }

  /** Takes away the record of an "on" that no longer stands. What fails is tried again at a later look. */
  async function forgetStale(id, entry) {
    entry.stale = true;
    await record.forget(id, RECORD).then(() => { entry.stale = false; }, tolerate);
  }

  async function turnOff(id, entry, says = CHANGED_OUTSIDE) {
    entry.state = { ...off(now().toISOString()), ...(says === CANT_TELL && { asks: true }) };
    entry.notice = says;
    try {
      await save(id, entry, entry.state, { narrower: true });
    } catch (e) {
      tolerate(e);
      // Not remembered as seen, so the next look tries to save it again, and says the same.
      entry.seen = null;
      entry.again = says;
      entry.notice = `${says} The board could not save that (${e.code}).`;
    }
  }

  /** Saves a narrower state that counts already, such as an "off". When that fails, the next look tries again. */
  async function saveOff(id, entry) {
    entry.unsaved = true;
    try {
      await save(id, entry, entry.state, { narrower: true });
    } catch (e) {
      tolerate(e);
    }
  }

  /** The switches of a project, after looking whether the file was changed by someone else. `changed` says it was. */
  async function check(id) {
    const file = demo ? { text: null } : await readText(fileOf(root, id));
    let entry = projects.get(id);
    if (!entry) {
      // The board saves a switch on only for a project it has, and only when it is built: any other "on" came from outside.
      const first = await firstLook(file, id, { open, known: believed.has(id), record });
      entry = { state: first.state, seen: file, notice: first.notice ?? null };
      projects.set(id, entry);
      if (first.off) await turnOff(id, entry, first.off);
      // Both off without a save, as with a file that is gone or broken: the record goes, so an earlier file that comes back
      // doesn't count.
      else if (record && !holdsSomething(first.state)) await forgetStale(id, entry);
      return { entry, changed: Boolean(first.off) };
    }
    const changed = !demo && (!entry.seen || entry.seen.text !== file.text || entry.seen.unread !== file.unread);
    if (changed) await turnOff(id, entry, entry.seen ? CHANGED_OUTSIDE : entry.again);
    else if (entry.unsaved) await saveOff(id, entry);
    else if (entry.stale) await forgetStale(id, entry);
    return { entry, changed };
  }

  /**
   * Refuses the widest position where the board can't let it through: it isn't sure whether the project is live, or it is
   * live and the user didn't tick that they read what that means. `live` is what `liveOf` gave (src/live.mjs). The tick
   * counts only for a project that is live at this click: by the document, or because the user said so (`saidLive`).
   */
  function refuseWidest({ live, accepted, saidLive }) {
    if (accepted === true) {
      if (live?.is === 'live' || saidLive === true) return;
      throw new Refused('The board does not know this project to be in production now, so there is nothing to accept. Open the question again.');
    }
    if (live?.is !== 'live' && live?.unread) throw new Refused('The board can’t read whether this project is in production just now, so it does not turn this on.');
    if (live?.is === 'live') throw new Refused('This project is in production. Read what that means and tick that you read it first.');
    if (live?.is !== 'not-live') throw new Refused('The board can’t tell whether this project is in production. Say that first.');
  }

  /**
   * One click: puts `which` to `to` ({ on, all }). Narrower counts at once, also when it can't be saved, and is saved at a
   * later look. Wider only counts once it is saved. `says` is the sentence for the page.
   */
  async function change(id, which, to, says, told = {}) {
    const name = NAMES[which];
    const { entry, changed } = await check(id);
    if (to.on && !open[which]) throw new Refused(`${name} is coming later: the board can’t do this yet.`);
    if (to.all && !open.mergeAll) throw new Refused('Auto-merge for almost all tickets is coming later: the board can’t do this yet.');
    if (to.all) refuseWidest(told);
    const was = entry.state[which];
    const same = was.on === to.on && Boolean(was.all) === Boolean(to.all);
    const { asks, ...before } = entry.state;
    const accepted = Boolean(to.all && told.accepted === true);
    const next = { ...before, [which]: { on: to.on, changedAt: same && was.changedAt ? was.changedAt : now().toISOString(), ...(to.all && { all: true }), ...(accepted && { forLive: true }) } };
    // A click on auto-merge answers what the board said about going back. Accepting it for live takes back "not live".
    if (which === 'merge') delete next.back;
    if (accepted) delete next.notLive;
    const narrower = !to.on || rankOf(to) < rankOf(was);
    try {
      await save(id, entry, next, { narrower });
    } catch (e) {
      tolerate(e);
      if (narrower) {
        entry.state = next;
        entry.unsaved = true;
      } else if (entry.seen?.text === textOf(next)) {
        // The file has the new choice and the record has not: the file goes back, so "on" stays off.
        await save(id, entry, entry.state).catch((again) => {
          tolerate(again);
          entry.unsaved = entry.seen.text === textOf(next);
        });
      }
      const after = entry.forgot ? 'After a restart both may be off.' : 'It may be as before after a restart.';
      const stays = rankOf(was) ? `${name} stays as it was` : `${name} stays off`;
      throw new Refused(narrower ? `${says.replace(/\.$/, '')} now, but that could not be saved (${e.code}). ${after}` : `${stays}: it could not be saved (${e.code}).`);
    }
    entry.state = next;
    // A click that found the file changed leaves that sentence: the user has not read it yet.
    if (!changed) entry.notice = null;
    return says;
  }

  return {
    look: (id) => inLine(id, async () => {
      const { entry } = await check(id);
      // `unread`: the file could not be read, so off is not what the user chose, and the page shows no sign for it.
      return { ...viewOf(entry.state, open, entry.notice), ...(entry.notice === cantRead(id) && { unread: true }) };
    }),
    /**
     * Runs `work` only while this switch is on, in the project's line: a click on the switch comes before all of it or after it.
     * `position` is the position of auto-merge the ticket was judged with: a narrower one since then holds it, and so does none.
     */
    whileOn: (id, which, work, position) => inLine(id, async () => {
      const { entry } = await check(id);
      const still = which !== 'merge' || position === 'ordinary' || (position === 'all' && open.mergeAll && entry.state.merge.all);
      return open[which] && entry.state[which].on && still ? { value: await work() } : { held: true };
    }),
    /**
     * At the start: `ids` are the projects on the list. The record of any other goes, so one that was taken off the list by
     * hand starts with both off when it comes back.
     */
    forgetOthers: async (ids) => record?.keepOnly(ids, RECORD),

    /** The project is no longer on the board. One that comes back under this id starts with both off. */
    leave: (id) => inLine(id, async () => {
      const { entry } = await check(id);
      if (holdsSomething(entry.state) || entry.state.asks) {
        entry.state = off(now().toISOString());
        await saveOff(id, entry);
      }
      // What was said about the old project is not for the next one.
      entry.notice = null;
    }),
    /** A click of the user. Gives the sentence for the page; throws `Refused` with the reason in plain words. */
    set: (id, which, on) => inLine(id, async () => {
      if (!KEYS.includes(which)) throw new Refused('There is no such switch.');
      if (typeof on !== 'boolean') throw new Refused('Say "on": true or "on": false.');
      // "On" without a position is the narrow one.
      return change(id, which, { on }, `${NAMES[which]} is ${on ? 'on' : 'off'}.`);
    }),
    /** A click on one of the three positions of auto-merge (AB-258). */
    setPosition: (id, position, told) => inLine(id, async () => {
      if (!POSITIONS.includes(position)) throw new Refused('Say "off", "ordinary" or "all".');
      return change(id, 'merge', { on: position !== 'off', all: position === 'all' }, SAYS[position], told);
    }),
    /** The user says the project isn't live yet (AB-259). It counts once it is saved, as it lets more through. */
    notYet: (id, live, readAt = null) => inLine(id, async () => {
      if (!open.mergeAll) throw new Refused('Auto-merge for almost all tickets is coming later: the board can’t do this yet.');
      if (!live) throw new Refused('The board can’t tell whether this project is in production.');
      if (live.is === 'live') throw new Refused('The releases document says this project is in production.');
      if (live.why === 'item') throw new Refused(`The board isn’t sure: the line “${live.line}” under “Environments” in docs/releases.md isn’t read as an environment.`);
      if (live.why === 'line') throw new Refused('A “live” line in docs/releases.md can’t be read. Write “- live: yes” or “- live: no” under an environment, under the heading “## Environments”.');
      const { entry, changed } = await check(id);
      const { asks, ...before } = entry.state;
      // From when the reading the board went by started: what was merged since then counts, also during it and before the click.
      const at = Math.min(now().getTime(), readAt ? new Date(readAt).getTime() : Infinity);
      const next = { ...before, notLive: new Date(at).toISOString() };
      try {
        await save(id, entry, next);
      } catch (e) {
        tolerate(e);
        if (entry.seen?.text === textOf(next)) {
          await save(id, entry, entry.state).catch((again) => {
            tolerate(again);
            entry.unsaved = entry.seen.text === textOf(next);
          });
        }
        throw new Refused(`That could not be saved (${e.code}).`);
      }
      entry.state = next;
      if (!changed) entry.notice = null;
      return 'Noted: this project is not in production yet.';
    }),
    /**
     * Each time the board has read the project, and before it merges anything (AB-259). A document that says live ends what the
     * user said before. The widest position that was not accepted for live goes back to ordinary tickets when the project is no
     * longer "not live". When something can't be read nothing goes back: the caller then merges nothing on that position.
     */
    followLive: (id, live) => inLine(id, async () => {
      const { entry } = await check(id);
      if (!open.mergeAll || !live) return;
      const { state } = entry;
      const forgets = live.is === 'live' && Boolean(state.notLive);
      const goes = state.merge.on && state.merge.all === true && !state.merge.forLive && live.is !== 'not-live' && !live.unread;
      if (!forgets && !goes) return;
      const next = { ...state };
      if (forgets) delete next.notLive;
      if (goes) {
        const at = now().toISOString();
        next.merge = { on: true, changedAt: at };
        next.back = { at, why: live.why ?? 'unsure' };
      }
      // Counts at once, also when it can't be saved.
      entry.state = next;
      await saveOff(id, entry);
    }),
    /** The user has read that auto-merge went back. */
    seenBack: (id) => inLine(id, async () => {
      const { entry } = await check(id);
      if (!entry.state.back) return;
      const next = { ...entry.state };
      delete next.back;
      entry.state = next;
      await saveOff(id, entry);
    }),
  };
}

const attemptName = /^fix-(\d+)-(\d+)\.json$/;
const attemptFile = (root, id, attempt) => join(dirOf(root, id), `fix-${Number(attempt.pr)}-${Number(attempt.n)}.json`);
const isAttempt = (a, pr, n) => Boolean(a) && a.pr === pr && a.n === n && typeof a.headSha === 'string' && !Number.isNaN(Date.parse(a.requestedAt)) && typeof a.request === 'object' && a.request !== null;

/**
 * The attempts of a project by pull request, oldest first, and what could not be read. A pull request with a file that
 * can't be read is `broken`: the board can't tell how often it was sent back, so it sends it back no more.
 */
export async function readAttempts(root, id) {
  const attempts = {};
  const broken = new Set();
  const notices = [];
  const at = (name) => attemptName.exec(name).slice(1, 3).map(Number);
  const check = (value, name) => {
    const [pr, n] = at(name);
    return n >= 1 && isAttempt(value, pr, n) ? null : 'is no attempt';
  };
  const line = (name) => {
    const [pr] = at(name);
    broken.add(pr);
    return `The board can’t read data/${id}/auto-merge/${name}, so it sends PR #${pr} back no more by itself.`;
  };
  // `strict`: without the folder the board can't tell how often it sent something back.
  for (const { value } of await readJsonDir(dirOf(root, id), { match: attemptName, check, line, unread: notices, strict: true })) (attempts[value.pr] ??= []).push(value);
  for (const list of Object.values(attempts)) list.sort((a, b) => a.n - b.n);
  return { attempts, broken, notices };
}

/** Saves an attempt before its request. False when this number is taken already. */
export async function createAttempt(root, id, attempt) {
  await mkdir(dirOf(root, id), { recursive: true });
  return createJson(attemptFile(root, id, attempt), attempt);
}

/** Writes in the newest attempt of this commit that the user withdrew it: an older one of the same commit never happened (D95). It still counts. */
export async function withdrawAttempt(root, id, pr, headSha, now = new Date()) {
  const { attempts } = await readAttempts(root, id);
  const attempt = (attempts[pr] ?? []).findLast((a) => a.headSha === headSha);
  if (attempt) await saveJson(attemptFile(root, id, attempt), { ...attempt, withdrawn: now.toISOString() });
}

/**
 * Writes in its attempt that a request of the board went to the coder, while the request is still on disk: from then on the
 * attempt counts, whatever a file of a small ticket says (D95). The server does this; no command writes in this folder.
 * Gives a notice for each that could not be written.
 */
export async function noteSent(root, id, fixes = {}) {
  const sent = Object.values(fixes).filter((f) => f.by === 'board' && f.status === 'sent');
  if (!sent.length) return [];
  const { attempts } = await readAttempts(root, id);
  const notices = [];
  for (const fix of sent) {
    const attempt = (attempts[fix.pr] ?? []).find((a) => a.requestedAt === fix.requestedAt);
    if (!attempt || attempt.sentAt) continue;
    try {
      await saveJson(attemptFile(root, id, attempt), { ...attempt, sentAt: fix.sentAt ?? fix.requestedAt });
    } catch (e) {
      if (!e.code) throw e;
      notices.push(`The board could not note in data/${id}/auto-merge/ that the request of PR #${fix.pr} was sent: ${e.message}`);
    }
  }
  return notices;
}

/**
 * Saves a request of the board: the attempt first, so a board that stops in between saves the request from it later.
 * `attempt` is null when it is saved already. False when its number is taken: then nothing is written.
 */
export async function saveBoardRequest(root, id, attempt, fix) {
  if (attempt && !(await createAttempt(root, id, attempt))) return false;
  await writeFix(root, id, fix);
  return true;
}

/** Why the last try for a pull request made no request: { [pr]: 'unread' or 'failed' }. Next to the folders, which may be what fails. */
const stuckFile = (root, id) => join(root, 'data', id, 'auto-fix-stuck.json');

export async function readStuck(root, id) {
  const file = await readText(stuckFile(root, id));
  try {
    return { ...JSON.parse(file.text) };
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return {};
  }
}

export async function saveStuck(root, id, stuck) {
  await mkdir(join(root, 'data', id), { recursive: true });
  await saveJson(stuckFile(root, id), stuck);
}

/* ---------- Auto-merge (D77): what the board tried, and which tickets were ever sensitive. ---------- */

const mergeName = /^(\d+)-([0-9a-f]{40})\.json$/;
const mergeFile = (root, id, { pr, headSha }) => join(dirOf(root, id), `${Number(pr)}-${headSha}.json`);
const RESULTS = ['merging', 'merged', 'refused', 'interrupted'];
const isMerge = (m) => RESULTS.includes(m?.result) && !Number.isNaN(Date.parse(m.at))
  // A file from before AB-258 has no tickets.
  && (m.tickets === undefined || (Array.isArray(m.tickets) && m.tickets.every((t) => typeof t === 'object' && t !== null)));

/**
 * What the board tried to merge by itself, by pull request, oldest first: { pr, headSha, ticket, at, result, doneAt, reason }.
 * A pull request with a file that can't be read is `broken`: the board can't tell what it tried, so it merges that one no more.
 */
export async function readMerges(root, id) {
  const merges = {};
  const broken = new Set();
  const notices = [];
  const check = (value, name) => {
    const [, pr, headSha] = mergeName.exec(name);
    return isMerge(value) && value.pr === Number(pr) && value.headSha === headSha ? null : 'is no attempt';
  };
  const line = (name) => {
    const pr = Number(mergeName.exec(name)[1]);
    broken.add(pr);
    return `The board can’t read data/${id}/auto-merge/${name}, so it does not merge PR #${pr} by itself.`;
  };
  // `strict`: without the folder the board can't tell what it tried.
  for (const { value } of await readJsonDir(dirOf(root, id), { match: mergeName, check, line, unread: notices, strict: true })) (merges[value.pr] ??= []).push(value);
  for (const list of Object.values(merges)) list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { merges, broken, notices };
}

/** Writes down that the board starts to merge, before it does. False when it tried this commit already: then it must not. */
export async function createMerge(root, id, merge) {
  await mkdir(dirOf(root, id), { recursive: true });
  return createJson(mergeFile(root, id, merge), merge);
}

/** Writes down how an attempt ended. */
export const endMerge = (root, id, merge) => saveJson(mergeFile(root, id, merge), merge);

/*
 * sensitive.json: per ticket whether it was ever sensitive or large, with the last reason it gave:
 * { "<number>": { sensitive?: "<reason>", large?: "<reason>", rules?: true } }. It only grows. Before "Large" it was a list of
 * numbers. `rules`: a reason once had the words "rules for merging" (AB-258); a later reason without them changes nothing.
 */
const isNumbers = (v) => Array.isArray(v) && v.every((n) => Number.isInteger(n));
const isEntry = ([n, t]) => /^\d+$/.test(n) && ['sensitive', 'large', 'rules'].some((k) => k in Object(t)) && ['sensitive', 'large'].every((k) => !(k in t) || typeof t[k] === 'string') && (!('rules' in t) || t.rules === true);
const isMemory = (v) => isNumbers(v) || (Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(isEntry));

/**
 * The memory after a reading. `saved` is what the file holds, `said` the tickets as they are now ([number, what `ticketSays`
 * gives]), or null while GitHub has not been read. A list of numbers is taken over here: a ticket that has exactly the old line
 * for many files becomes large, every other number stays sensitive, also one that can't be found.
 */
export function remember(saved, said) {
  const now = new Map(said ?? []);
  const tickets = {};
  if (Array.isArray(saved)) {
    for (const n of saved) {
      const t = now.get(n);
      tickets[n] = t?.oldLine && t.sensitive === 'no' ? { large: t.largeWhy } : { sensitive: t?.sensitiveWhy ?? '' };
    }
  } else for (const [n, t] of Object.entries(saved)) tickets[n] = { ...t };
  // A reason written down before is replaced below: the words in it are noted first.
  for (const t of Object.values(tickets)) if (namesMergingRules(t.sensitive) || namesMergingRules(t.large)) t.rules = true;
  for (const [n, t] of now) {
    if (t.sensitive === 'yes') tickets[n] = { ...tickets[n], sensitive: t.sensitiveWhy };
    if (t.large) tickets[n] = { ...tickets[n], large: t.largeWhy };
    if (t.rules || (t.sensitive !== 'no' && namesMergingRules(t.sensitiveWhy)) || (t.large && namesMergingRules(t.largeWhy))) tickets[n] = { ...tickets[n], rules: true };
  }
  return tickets;
}

/** What the file holds. `unread` is the line about one that can't be read: then none may go by itself. */
export async function readSensitive(root, id) {
  const why = [];
  const line = (name, it) => `The board can’t read data/${id}/auto-merge/${name} (it ${it}), so it merges nothing by itself.`;
  const saved = await readJsonFile(join(dirOf(root, id), 'sensitive.json'), { check: (v) => (isMemory(v) ? null : 'is no list of tickets'), line, unread: why });
  return { saved: saved ?? {}, unread: why[0] ?? null };
}

/**
 * The memory as the server keeps it. What was seen counts at once, also when it can't be saved; the next look tries again. A
 * file that can't be read is never replaced. A list from before is not taken over while GitHub has not been read.
 */
export function createSensitive({ root, demo = false }) {
  const known = new Map(); // project id -> what was seen since the server started
  const inLine = lineUp();
  return (id, said) => inLine(id, async () => {
    const file = demo ? { saved: {}, unread: null } : await readSensitive(root, id);
    const tickets = remember(file.saved, said);
    for (const [n, t] of Object.entries(known.get(id) ?? {})) tickets[n] = { ...t, ...tickets[n] };
    const takeOver = Array.isArray(file.saved);
    // All of it, also what only the file held: it stays when the file goes away. A list not taken over yet is left out.
    known.set(id, takeOver && !said ? known.get(id) ?? {} : tickets);
    let { unread } = file;
    if (!demo && !unread && !(takeOver && !said) && (takeOver || JSON.stringify(tickets) !== JSON.stringify(file.saved))) {
      try {
        await mkdir(dirOf(root, id), { recursive: true });
        await saveJson(join(dirOf(root, id), 'sensitive.json'), tickets);
      } catch (e) {
        if (!e.code) throw e;
        unread = `The board could not save data/${id}/auto-merge/sensitive.json (${e.code}), so it merges nothing by itself.`;
      }
    }
    return { tickets, unread };
  });
}
