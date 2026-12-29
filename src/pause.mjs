// Pause and play per project, in data/<project>/auto-merge/pause.json: { paused, changedAt }. The folder of the switches, on
// purpose: no role may write there. Only a click of the user on the page pauses or plays: there is no command for it.
// The server reads the files at the start and keeps the state itself after that. In doubt a project is on pause: a file
// that is there and can't be read or is not right, and one that is changed or removed outside the board while it runs.
import { lstat, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { lineUp } from './auto.mjs';
import { Refused } from './requests.mjs';
import { readJsonFile, saveJson } from './store.mjs';

const dirOf = (root, id) => join(root, 'data', id, 'auto-merge');
const fileOf = (root, id) => join(dirOf(root, id), 'pause.json');
const pathOf = (id) => `data/${id}/auto-merge/pause.json`;

const isPause = (v) => typeof v?.paused === 'boolean' && typeof v.changedAt === 'string' && !Number.isNaN(Date.parse(v.changedAt));
const stays = 'so the project is on pause.';

/** The file as it is: its value, undefined when there is none, and null with `why` when it can't be read or is not right. */
async function readFileOf(root, id) {
  const file = fileOf(root, id);
  const why = [];
  let value = await readJsonFile(file, { check: (v) => (isPause(v) ? null : 'does not say "paused" and "changedAt"'), line: (name, it) => it, unread: why });
  // A link that points nowhere is something that is there, not "no file".
  if (value === undefined && (await lstat(file).then(() => true, () => false))) {
    value = null;
    why.push('can’t be opened (a link to nothing)');
  }
  return { value, why: why[0] };
}

const unreadNotice = (id, why) => `The board can’t read ${pathOf(id)} (it ${why}), ${stays}`;

/** For the commands: it only reads. A file it can't read counts as on pause, with no time since when. */
export async function readPause(root, id) {
  const { value, why } = await readFileOf(root, id);
  if (value === null) return { paused: true, since: null, changedAt: null, notice: unreadNotice(id, why) };
  const paused = value?.paused ?? false;
  return { paused, since: paused ? value.changedAt : null, changedAt: value?.changedAt ?? null, notice: null };
}

/** What the page gets. `changedAt` of a project that plays is when Play was pressed. */
const viewOf = (entry) => ({ paused: entry.paused, since: entry.paused ? entry.changedAt : null, changedAt: entry.changedAt, notice: entry.notice });

/** What a file holds, to tell a change from outside: the two things the board saves, and anything else about it. */
const markOf = (value) => (value === undefined ? 'none' : value === null ? 'unread' : JSON.stringify(value));

/**
 * The pause as the server keeps it. Everything about one project goes one after the other, so two clicks both count and
 * the board never takes its own half-finished save for a change from outside. `demo` keeps everything in memory.
 */
export function createPauses({ root, demo = false, now = () => new Date() }) {
  const projects = new Map(); // id -> { paused, changedAt, notice, seen, unsaved } (unsaved: a pause the file doesn't have yet)
  const inLine = lineUp();
  const read = async (id) => (demo ? { value: undefined } : readFileOf(root, id));
  const stamp = () => now().toISOString();

  async function save(id, entry, state) {
    if (!demo) {
      await mkdir(dirOf(root, id), { recursive: true });
      await saveJson(fileOf(root, id), state);
    }
    // As saveJson writes it. Reading the file back could take over a change that came in between.
    entry.seen = demo ? 'none' : markOf(state);
    entry.unsaved = false;
  }

  /** Saves a pause that counts already. When that fails the page says so and the next look tries again. */
  async function savePause(id, entry, said) {
    entry.unsaved = true;
    try {
      await save(id, entry, { paused: true, changedAt: entry.changedAt });
      entry.notice = said;
    } catch (e) {
      if (!e.code) throw e;
      entry.notice = `${said ? `${said} ` : ''}The board waits, but the team can’t see that yet: the pause could not be saved (${e.code}).`;
    }
  }

  /** The state of a project, after looking whether someone else changed the file. */
  async function check(id) {
    const { value, why } = await read(id);
    let entry = projects.get(id);
    if (entry) entry.changed = false;
    if (!entry) {
      entry = value === null ? { paused: true, changedAt: stamp(), notice: unreadNotice(id, why) } : { paused: value?.paused ?? false, changedAt: value?.changedAt ?? null, notice: null };
      Object.assign(entry, { seen: markOf(value), unsaved: false, said: null });
      projects.set(id, entry);
      return entry;
    }
    if (!demo && markOf(value) !== entry.seen) {
      const what = value === null ? `The board can’t read ${pathOf(id)} (it ${why})` : `${pathOf(id)} was ${value === undefined ? 'removed' : 'changed'} outside the board`;
      if (!entry.paused) entry.changedAt = stamp();
      entry.paused = true;
      entry.changed = true;
      // Kept for the next look, which would otherwise see the same change again.
      entry.seen = markOf(value);
      entry.said = `${what}, ${stays}`;
      await savePause(id, entry, entry.said);
    } else if (entry.unsaved) await savePause(id, entry, entry.said);
    return entry;
  }

  return {
    look: (id) => inLine(id, async () => viewOf(await check(id))),
    /** Runs `work` only while the project plays, in its line: a click on Pause comes before all of it or after it. */
    whilePlaying: (id, work) => inLine(id, async () => ((await check(id)).paused ? { held: true } : { value: await work() })),
    /** A click of the user. Gives the sentence for the page; throws `Refused` with the reason in plain words. */
    set: (id, paused) => inLine(id, async () => {
      if (typeof paused !== 'boolean') throw new Refused('Say "paused": true or "paused": false.');
      const entry = await check(id);
      if (paused) {
        if (!entry.paused) entry.changedAt = stamp();
        entry.paused = true;
        entry.changedAt ??= stamp();
        entry.said = null;
        await savePause(id, entry, null);
        if (entry.unsaved) throw new Refused(`On pause. ${entry.notice}`);
        return 'On pause.';
      }
      // A Play that itself finds the change would play before the user has read of it.
      if (entry.changed) throw new Refused(`${entry.notice} Press Play again if you still want it.`);
      const next = { paused: false, changedAt: entry.paused ? stamp() : entry.changedAt ?? stamp() };
      try {
        await save(id, entry, next);
      } catch (e) {
        if (!e.code) throw e;
        entry.notice = `The project stays on pause: Play could not be saved (${e.code}).`;
        throw new Refused(entry.notice);
      }
      Object.assign(entry, next, { notice: null, said: null });
      return 'Playing again.';
    }),
  };
}
