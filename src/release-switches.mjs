// "Release by itself" per environment (AB-313): a switch and a time, in data/<project>/auto-merge/release-switches.json.
// It is the right to have something released without a click for each release, so it is guarded as auto-merge is
// (src/auto.mjs): only a click on the page changes it, there is no command, and "off" is what remains whenever the board
// can't tell. Only this module writes the file.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { lineUp } from './auto.mjs';
import { ownRecord } from './own-record.mjs';
import { Refused } from './requests.mjs';
import { saveJson } from './store.mjs';

/** Whether the board can do something with it yet. Until AB-315 opens it, nobody can turn it on for a real project. */
export const BUILT = false;
export const FIRST_TIME = '07:00';
export const RECORD = 'release-switches';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** The kinds that can release by itself. Anything else counts as production. */
const TESTING = ['test', 'sandbox'];

const plain = (path) => String(path).replace(/^(?:\.?\/)+|\/+$/g, '').replace(/^\.$/, '').toLowerCase();
const isUnder = (path, folder) => folder === '' || path === folder || path.startsWith(`${folder}/`);
const overlap = (a, b) => isUnder(plain(a), plain(b)) || isUnder(plain(b), plain(a));

/** Whether this one entry of the releases document can have the switch: null when it can, else why not. */
function barOf(env, environments) {
  if (env.kind === 'production') return { why: 'production' };
  if (!TESTING.includes(env.kind)) return { why: 'unknown' };
  const others = environments.filter((e) => e !== env && !TESTING.includes(e.kind));
  // A path that can't be read may be any folder: that of production, or the test environment's own around production's.
  const unread = others.find((e) => e.odd) ?? (env.odd && others.some((e) => e.path != null) ? env : null);
  if (unread) return { why: 'unclear', with: unread.name };
  // Not knowing where production is, the board can’t tell that this one stays out of it (AB-315).
  const nowhere = others.find((e) => e.path == null);
  if (nowhere) return { why: 'nopath', with: nowhere.name };
  if (env.path != null) {
    const other = others.find((e) => e.path != null && overlap(env.path, e.path));
    if (other) return { why: 'around', with: other.name };
  } else if (!env.reports) return { why: 'unfollowable' };
  return null;
}

/**
 * The one rule for who can have the switch, for the page and for the server. `environments` are those of the releases
 * document. A name that stands there twice can have it only when both entries can.
 */
export function mayRelease(name, environments) {
  const named = environments.filter((e) => e.name === name);
  if (!named.length) return { can: false, why: 'gone' };
  const bar = named.map((env) => barOf(env, environments)).find(Boolean);
  return bar ? { can: false, ...bar } : { can: true };
}

/**
 * The environments of a releases document that was read, or null when its text could not be: a document that is too large or
 * is no text says nothing about who may, and nothing changes. No document at all names no environment.
 */
export const environmentsRead = (releases) => (releases?.doc && releases.doc.text == null ? null : [...(releases?.environments ?? []), ...(releases?.unreadable ?? [])]);

/** The first time the clock of this computer says `at` after `now`. On a day the clock changes there is one too. */
export function nextMoment(at, now = new Date()) {
  const [hours, minutes] = at.split(':').map(Number);
  const moment = new Date(now);
  moment.setHours(hours, minutes, 0, 0);
  if (moment <= now) {
    moment.setDate(moment.getDate() + 1);
    moment.setHours(hours, minutes, 0, 0);
  }
  return moment;
}

const dirOf = (root, id) => join(root, 'data', id, 'auto-merge');
const fileOf = (root, id) => join(dirOf(root, id), 'release-switches.json');
const textOf = (state) => JSON.stringify(state, null, 2);
const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

const WHY = ['production', 'unknown', 'around', 'unclear', 'nopath', 'unfollowable', 'gone', 'outside', 'record'];
/** What the board says about all switches of a project together: 'outside' or 'record'. */
const SAYS = ['outside', 'record'];
const anyOn = (state) => Object.values(state.environments).some((e) => e.on);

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
  const state = { environments: {} };
  if (text === null) return { state, broken: false };
  let value = null;
  try {
    value = JSON.parse(text);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  if (!isObject(value) || !isObject(value.environments)) return { state, broken: true };
  state.environments = Object.fromEntries(Object.entries(value.environments).flatMap(([name, entry]) => {
    const { on, changedAt, at, since, why } = Object(entry);
    if (!isTime(changedAt) || typeof at !== 'string' || !TIME.test(at)) return [];
    const isOn = on === true && isTime(since);
    return [[name, { on: isOn, changedAt, at, ...(isOn && { since }), ...(!isOn && WHY.includes(why) && { why }) }]];
  }));
  if (SAYS.includes(value.says) && !anyOn(state)) state.says = value.says;
  return { state, broken: false };
}

/**
 * The switches as the server keeps them, as `createSwitches` of src/auto.mjs does: read at the start, kept here after
 * that, everything of one project one after the other. `atStart` are the projects on the board at the start: only their
 * files are believed. `demo` keeps everything in memory and can turn them on.
 */
export function createReleaseSwitches({ root, atStart = [], demo = false, built = BUILT, now = () => new Date() }) {
  const open = demo || built;
  const believed = new Set(atStart);
  const projects = new Map(); // id -> { state, seen, unread, failed, unsaved, stale, again }
  const inLine = lineUp();
  const record = demo ? null : ownRecord(root);
  const tolerate = (e) => {
    if (!e.code) throw e;
    return e;
  };
  const stamp = () => now().toISOString();
  /** Everything off. With `says` each switch that was on keeps that as its own reason, until its "OK". */
  const allOff = (state, says) => ({
    environments: Object.fromEntries(Object.entries(state.environments).map(([name, { on, at, why }]) => {
      const reason = says && (on ? says : why);
      return [name, { on: false, changedAt: stamp(), at, ...(reason && { why: reason }) }];
    })),
    says,
  });

  /** The file first and then the record. `narrower`: the record goes first, so that whatever fails, no "on" is left. */
  async function save(id, entry, state, { narrower = false } = {}) {
    if (!demo) {
      if (narrower) await record.forget(id, RECORD).catch(tolerate);
      await mkdir(dirOf(root, id), { recursive: true });
      await saveJson(fileOf(root, id), state);
    }
    entry.seen = { text: demo ? null : textOf(state) };
    await record?.keep(id, RECORD, textOf(state));
    Object.assign(entry, { unsaved: false, stale: false, failed: null });
  }

  /** Saves an "off" that counts already. When that fails, the next look tries again. */
  async function saveOff(id, entry) {
    entry.unsaved = true;
    try {
      await save(id, entry, entry.state, { narrower: true });
    } catch (e) {
      entry.failed = tolerate(e).code;
    }
  }

  async function turnOff(id, entry, says) {
    entry.state = allOff(entry.state, says);
    entry.again = says;
    try {
      await save(id, entry, entry.state, { narrower: true });
    } catch (e) {
      // Not remembered as seen, so the next look tries to save it again, and says the same.
      entry.seen = null;
      entry.failed = tolerate(e).code;
    }
  }

  /** The switches of a project, after looking whether the file was changed by someone else. */
  async function check(id) {
    const file = demo ? { text: null } : await readText(fileOf(root, id));
    let entry = projects.get(id);
    if (entry) {
      if (!demo && (!entry.seen || entry.seen.text !== file.text || entry.seen.unread !== file.unread)) await turnOff(id, entry, entry.seen ? 'outside' : entry.again);
      else if (entry.unsaved) await saveOff(id, entry);
      else if (entry.stale) await record.forget(id, RECORD).then(() => { entry.stale = false; }, tolerate);
      return entry;
    }
    const { state, broken } = parse(file.text);
    entry = { state, seen: file, unread: Boolean(file.unread) || broken };
    projects.set(id, entry);
    if (!entry.unread && anyOn(state) && !(believed.has(id) && open)) await turnOff(id, entry, 'outside');
    else if (!entry.unread && record && anyOn(state) && !(await record.holds(id, RECORD, file.text))) await turnOff(id, entry, 'record');
    else {
      if (entry.unread) entry.state = { environments: {} };
      // Nothing on: the record goes, so an earlier file that comes back doesn't count.
      if (record && !anyOn(entry.state)) {
        entry.stale = true;
        await record.forget(id, RECORD).then(() => { entry.stale = false; }, tolerate);
      }
    }
    return entry;
  }

  /** Turns off what the releases document no longer allows. It doesn't come back by itself. */
  async function follow(id, entry, environments) {
    const barred = Object.entries(entry.state.environments).filter(([name, e]) => e.on && !mayRelease(name, environments).can);
    if (!barred.length) return;
    const next = { environments: { ...entry.state.environments } };
    for (const [name, { at }] of barred) next.environments[name] = { on: false, changedAt: stamp(), at, why: mayRelease(name, environments).why };
    entry.state = next;
    await saveOff(id, entry);
  }

  const viewOf = (entry) => ({
    built: open,
    environments: Object.fromEntries(Object.entries(entry.state.environments).map(([name, e]) => [name, { on: open && e.on, at: e.at, since: e.since ?? null, changedAt: e.changedAt ?? null, why: e.why ?? null }])),
    says: entry.unread ? 'unread' : entry.state.says ?? null,
    failed: entry.failed ?? null,
  });

  return {
    /** `environments` are those of the releases document as it was just read, or null when it could not be read. */
    look: (id, environments = null) => inLine(id, async () => {
      const entry = await check(id);
      if (environments) await follow(id, entry, environments);
      return viewOf(entry);
    }),

    /**
     * Runs `work({ on, at, changedAt, since })` only while this switch is on, in the line of the project: a click on the
     * switch comes before all of it or after it (AB-314). `environments` are those of the releases document as just read:
     * one that may no longer have the switch is turned off first. With null the document could not be read, and the
     * caller must hold. Gives { value } or { held: true }.
     */
    whileOn: (id, name, environments, work) => inLine(id, async () => {
      const entry = await check(id);
      if (environments) await follow(id, entry, environments);
      const one = Object.hasOwn(entry.state.environments, name) ? entry.state.environments[name] : null;
      return open && one?.on ? { value: await work({ on: true, at: one.at, changedAt: one.changedAt, since: one.since }) } : { held: true };
    }),

    /**
     * One click on the card: `{ environment, on }`, `{ environment, at }`, or both to turn on at that time. Gives the
     * sentence for the page; throws `Refused` with the reason. "Off" on a switch that is off puts a sentence away.
     */
    set: (id, request, environments) => inLine(id, async () => {
      const { environment: name, on, at } = Object(request);
      if (typeof name !== 'string' || !name) throw new Refused('Say which environment.');
      if (on !== undefined && typeof on !== 'boolean') throw new Refused('Say "on": true or "on": false.');
      if (on === undefined && at === undefined) throw new Refused('Say "on" or "at".');
      if (at !== undefined && !(typeof at === 'string' && TIME.test(at))) throw new Refused('Write the time as 07:00, from 00:00 to 23:59.');
      const entry = await check(id);
      // Off is always allowed. Anything else asks that the board can do it and that the document allows it.
      if (on !== false) {
        if (!open) throw new Refused('Release by itself is coming later: the board can’t do this yet.');
        if (!environments) throw new Refused('The board has not read docs/releases.md, so nothing changed. Try again after Refresh.');
        if (!mayRelease(name, environments).can) throw new Refused(`${name} can’t release by itself. Nothing changed.`);
      }
      const known = Object.hasOwn(entry.state.environments, name) ? entry.state.environments[name] : null;
      if (on === false && !known?.on) {
        // Nothing to turn off: what was said about it is read.
        if (known?.why || entry.state.says || entry.unread) {
          const rest = { ...entry.state.environments };
          if (known) rest[name] = { on: false, changedAt: known.changedAt, at: known.at };
          entry.state = { environments: rest };
          entry.unread = false;
          await saveOff(id, entry);
        }
        return 'Release by itself is off.';
      }
      const isOn = on ?? Boolean(known?.on);
      const changedAt = stamp();
      // A new time on a switch that is off is no click on the switch: why the board turned it off stays.
      const why = on === undefined && !isOn ? known?.why : undefined;
      const one = { on: isOn, changedAt, at: at ?? known?.at ?? FIRST_TIME, ...(isOn && { since: known?.on ? known.since : changedAt }), ...(why && { why }) };
      const next = { environments: { ...entry.state.environments, [name]: one } };
      const narrower = !isOn;
      try {
        await save(id, entry, next, { narrower });
      } catch (e) {
        tolerate(e);
        if (narrower) {
          Object.assign(entry, { state: next, unsaved: true, failed: e.code });
          throw new Refused(`Release by itself of ${name} is off now, but that could not be saved (${e.code}). It may be on again after a restart.`);
        }
        // The file may have the new choice and the record not: the file goes back, so it stays as it was.
        if (entry.seen?.text === textOf(next)) await save(id, entry, entry.state).catch((again) => {
          tolerate(again);
          entry.unsaved = true;
        });
        throw new Refused(`The switch did not move: the board could not write it down (${e.code}). Try again.`);
      }
      entry.state = next;
      entry.unread = false;
      if (on === false) return 'Release by itself is off. Nothing new is asked from now on.';
      return on ? `${name} releases by itself now, every day at ${one.at}.` : `The time of ${name} is ${one.at}.${isOn ? '' : ' Release by itself is off.'}`;
    }),

    /** At the start: the record of a project that is not on the list goes, so it starts off when it comes back. */
    forgetOthers: async (ids) => record?.keepOnly(ids, RECORD),

    /** The project is no longer on the board. One that comes back under this id starts off. */
    leave: (id) => inLine(id, async () => {
      const entry = await check(id);
      if (anyOn(entry.state)) {
        entry.state = allOff(entry.state);
        delete entry.state.says;
        await saveOff(id, entry);
      }
      believed.delete(id);
    }),
  };
}

/** The tickets that are merged and in no build yet. 0 when only a part was read: then the card names no number. */
const waiting = (env) => (env.pending?.more ? 0 : [...(env.pending?.withLines ?? []), ...(env.pending?.withoutLines ?? [])].reduce((n, g) => n + g.tickets.length, 0));

/**
 * What the page gets on each environment: `auto`, with `show` for what the card says ('switch', 'never', 'around',
 * 'unclear', 'unknown', 'unfollowable' or null), and `switchNotes` for environments that are gone from the document. `view` is what
 * `look` gave.
 */
export function withSwitches(releases, view) {
  if (!releases) return releases;
  const cards = releases.environments;
  // Who may also goes by the items that are no card: a document without text has neither.
  const all = environmentsRead(releases) ?? cards;
  const tries = cards.some((e) => TESTING.includes(e.kind));
  const environments = cards.map((env) => {
    const may = mayRelease(env.name, all);
    const known = Object.hasOwn(view.environments, env.name) ? view.environments[env.name] : null;
    const on = may.can && Boolean(known?.on);
    const show = may.can ? 'switch' : may.why === 'production' ? (tries ? 'never' : null) : may.why;
    return {
      ...env,
      auto: {
        show,
        ...(may.with && { with: may.with }),
        on,
        since: on ? known.since : null,
        at: known?.at ?? FIRST_TIME,
        built: view.built,
        why: known?.why ?? null,
        says: may.can ? view.says : null,
        failed: may.can ? view.failed : null,
        waits: waiting(env),
      },
    };
  });
  const gone = Object.entries(view.environments).filter(([name, e]) => e.why === 'gone' && !cards.some((env) => env.name === name)).map(([name]) => name);
  return { ...releases, environments, ...(gone.length && { switchNotes: gone }) };
}
