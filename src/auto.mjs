// The two switches per project: auto-fix and auto-merge, in data/<project>/auto-merge/switch.json on this computer.
// Only this module writes there, through src/store.mjs. Only a click of the user on the page sets a switch: there is no
// command for it. The server reads the file once and keeps the switches itself after that, so whatever changes the file
// while it runs never turns anything on: it turns both off.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Refused } from './requests.mjs';
import { saveJson } from './store.mjs';

const NAMES = { fix: 'Auto-fix', merge: 'Auto-merge' };
const KEYS = Object.keys(NAMES);

/** Whether the work behind a switch exists. Until it does, nobody can turn it on: a later release would start it by itself. */
export const BUILT = Object.freeze({ fix: false, merge: false });
// Nothing is real in the demo, so there both can be tried.
const ALL = Object.freeze({ fix: true, merge: true });

export const CHANGED_OUTSIDE = 'Auto-fix and auto-merge were turned off: their file was changed outside the board. Turn them on here if you want them.';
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
    const { on, changedAt } = Object(value[key]);
    if (typeof changedAt === 'string' && !Number.isNaN(Date.parse(changedAt))) state[key] = { on: on === true, changedAt };
  }
  return { state, broken: false };
}

/** What the page and `status` get: per switch whether it is on, since when, and whether it can be turned on. */
const viewOf = (state, built, notice) => ({
  ...Object.fromEntries(KEYS.map((key) => {
    const on = built[key] && state[key].on;
    return [key, { on, since: on ? state[key].changedAt : null, built: built[key] }];
  })),
  notice,
});

/** The switches of a project as its file has them, for a command that only shows them. It writes nothing. */
export async function readSwitches(root, id, built = BUILT) {
  const file = await readText(fileOf(root, id));
  const { state, broken } = parse(file.text);
  return viewOf(state, built, file.unread || broken ? cantRead(id) : null);
}

/**
 * The switches as the server keeps them. `look` and `set` of one project go one after the other: two clicks at the same
 * moment both count, and the board never takes its own half-finished save for a change from outside.
 * `demo` keeps everything in memory and can turn both on.
 */
export function createSwitches({ root, demo = false, built = BUILT, now = () => new Date() }) {
  const open = demo ? ALL : built;
  const projects = new Map(); // id -> { state, seen, notice }
  const lines = new Map(); // id -> the last thing in line

  function inLine(id, work) {
    const done = (lines.get(id) ?? Promise.resolve()).then(work);
    lines.set(id, done.catch(() => {}));
    return done;
  }

  /** Saves the state and gives what the file holds then. */
  async function save(id, state) {
    if (demo) return { text: null };
    await mkdir(dirOf(root, id), { recursive: true });
    await saveJson(fileOf(root, id), state);
    // As saveJson writes it. Reading the file back could take over a change that came in between.
    return { text: JSON.stringify(state, null, 2) };
  }

  async function turnOff(id, entry) {
    entry.state = off(now().toISOString());
    entry.notice = CHANGED_OUTSIDE;
    try {
      entry.seen = await save(id, entry.state);
    } catch (e) {
      if (!e.code) throw e;
      // Not remembered as seen, so the next look tries to save it again.
      entry.seen = null;
      entry.notice = `${CHANGED_OUTSIDE} The board could not save that (${e.code}).`;
    }
  }

  /** The switches of a project, after looking whether the file was changed by someone else. `changed` says it was. */
  async function check(id) {
    const file = demo ? { text: null } : await readText(fileOf(root, id));
    let entry = projects.get(id);
    if (!entry) {
      const { state, broken } = parse(file.text);
      entry = { state, seen: file, notice: file.unread || broken ? cantRead(id) : null };
      projects.set(id, entry);
      // The board never saves a switch on that is not built, so this came from outside.
      if (KEYS.some((key) => state[key].on && !open[key])) {
        await turnOff(id, entry);
        return { entry, changed: true };
      }
      return { entry, changed: false };
    }
    const changed = !demo && (!entry.seen || entry.seen.text !== file.text || entry.seen.unread !== file.unread);
    if (changed) await turnOff(id, entry);
    return { entry, changed };
  }

  return {
    look: (id) => inLine(id, async () => {
      const { entry } = await check(id);
      return viewOf(entry.state, open, entry.notice);
    }),
    /** A click of the user. Gives the sentence for the page; throws `Refused` with the reason in plain words. */
    set: (id, which, on) => inLine(id, async () => {
      if (!KEYS.includes(which)) throw new Refused('There is no such switch.');
      if (typeof on !== 'boolean') throw new Refused('Say "on": true or "on": false.');
      const name = NAMES[which];
      const { entry, changed } = await check(id);
      if (on && !open[which]) throw new Refused(`${name} is coming later: the board can’t do this yet.`);
      const was = entry.state[which];
      const next = { ...entry.state, [which]: { on, changedAt: was.on === on && was.changedAt ? was.changedAt : now().toISOString() } };
      try {
        entry.seen = await save(id, next);
      } catch (e) {
        if (!e.code) throw e;
        // Off counts at once, also when it can't be saved. On only counts once it is.
        if (!on) entry.state = next;
        throw new Refused(on ? `${name} stays off: it could not be saved (${e.code}).` : `${name} is off now, but that could not be saved (${e.code}). It may be on again after a restart.`);
      }
      entry.state = next;
      // A click that found the file changed leaves that sentence: the user has not read it yet.
      if (!changed) entry.notice = null;
      return `${name} is ${on ? 'on' : 'off'}.`;
    }),
  };
}
