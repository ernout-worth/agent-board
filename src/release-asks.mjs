// The releases that were asked (AB-314), in data/<project>/auto-merge/release-asks.json: per environment the last ask and
// what came of the last daily moment. Asking is writing it down, nothing more: nothing here merges or rolls out. Only the
// server writes here, through this module. A file that can't be read, or that changed outside the board while it runs,
// holds every ask. A file that at the start is gone, or is not what the board saved last, is not believed about a daily
// moment that had passed by then. The file keeps that time (`unprovenBefore`), so a later start knows it too. Its asks are
// marked `unproven` (AB-315): nobody acts on them. The next number is in the record too, so none is used twice.
import { lstat, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { lineUp } from './auto.mjs';
import { dueMoment, dueWant, FAR_AHEAD, holdOf, makeAsk, outcomeOf, progressOf, standingOf, tendedAsk } from './release-round.mjs';
import { ownRecord } from './own-record.mjs';
import { saveJson } from './store.mjs';

const dirOf = (root, id) => join(root, 'data', id, 'auto-merge');
const fileOf = (root, id) => join(dirOf(root, id), 'release-asks.json');
const pathOf = (id) => `data/${id}/auto-merge/release-asks.json`;

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isAsk = (a) => isObject(a) && Number.isInteger(a.n) && isTime(a.at) && ['daily', 'you', 'lead'].includes(a.by);
const isState = (v) => isObject(v) && Number.isInteger(v.next) && isObject(v.environments)
  && (v.unprovenBefore === undefined || isTime(v.unprovenBefore))
  && Object.values(v.environments).every((e) => isObject(e) && (e.ask === undefined || isAsk(e.ask)) && (e.moment === undefined || isTime(e.moment?.moment)) && (e.wanted === undefined || isTime(e.wanted?.moment)));

/** The kind of the board's own record of this file. */
export const RECORD = 'release-asks';
export const NUMBERS = 'release-numbers';

const empty = () => ({ next: 1, environments: {} });
const textOf = (state) => JSON.stringify(state, null, 2);
/** Every ask of a file the board can’t stand behind. The mark is saved with the next write, and stays. */
const doubted = (state) => ({ ...state, environments: Object.fromEntries(Object.entries(state.environments).map(([name, one]) => [name, one.ask ? { ...one, ask: { ...one.ask, unproven: true } } : one])) });

async function readText(file) {
  try {
    return { text: await readFile(file, 'utf8') };
  } catch (e) {
    if (!e.code) throw e;
    // A link that points nowhere is something that is there, not "no file".
    if (e.code === 'ENOENT' && !(await lstat(file).then(() => true, () => false))) return { text: null };
    return { text: null, why: `can’t be opened (${e.code})` };
  }
}

function parse(text) {
  if (text === null) return { state: empty() };
  try {
    const value = JSON.parse(text);
    return isState(value) ? { state: value } : { why: 'is not a file of asks' };
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return { why: 'is no JSON' };
  }
}

/** The asks as the server keeps them, everything of one project one after the other. `demo` keeps them in memory. */
export function createReleaseAsks({ root, demo = false, now = () => new Date() }) {
  const projects = new Map(); // id -> { state, seen }
  const inLine = lineUp();
  const record = demo ? null : ownRecord(root);
  const started = now().toISOString();

  async function check(id) {
    let entry = projects.get(id);
    const file = demo ? { text: entry?.seen ?? null } : await readText(fileOf(root, id));
    if (!entry) {
      const { state, why } = file.why ? { why: file.why } : parse(file.text);
      if (!state) return { notice: `The board can’t read ${pathOf(id)} (it ${why}), so it asks no release.` };
      // Nothing is kept in the demo, so there is nothing to prove.
      const proven = demo || (file.text !== null && (await record.holds(id, RECORD, file.text)));
      const kept = proven ? state : { ...doubted(state), unprovenBefore: started };
      const next = demo ? kept.next : Math.max(kept.next, await record.number(id, NUMBERS));
      entry = { state: { ...kept, next }, seen: file.text };
      projects.set(id, entry);
    } else if (file.why || file.text !== entry.seen) {
      return { notice: `${pathOf(id)} was changed outside the board, so it asks no release until it starts again.` };
    }
    // Written while the clock stood far ahead, it would hold the daily moment for as long.
    if (Date.parse(entry.state.unprovenBefore ?? '') - now() > FAR_AHEAD) entry.state = { ...entry.state, unprovenBefore: now().toISOString() };
    return entry;
  }

  return {
    /** { environments, notice }: with a notice nothing is known and nothing is asked. */
    look: (id) => inLine(id, async () => {
      const { state, notice = null } = await check(id);
      return { environments: state?.environments ?? {}, notice };
    }),
    /**
     * `work(one, n, about)` gets what is kept of one environment and the next number, and gives { one, value }: `one` is
     * saved when it changed. `about`: `has`, whether the environment is in the file, and `unprovenBefore`, the time before
     * which the file says nothing about daily moments, or null. Gives { value }, or { notice } when nothing can be written.
     */
    change: (id, environment, work) => inLine(id, async () => {
      const entry = await check(id);
      if (entry.notice) return { notice: entry.notice };
      const has = Object.hasOwn(entry.state.environments, environment);
      const known = has ? entry.state.environments[environment] : {};
      const before = entry.state.unprovenBefore;
      const { one = known, value } = work(known, entry.state.next, { has, unprovenBefore: before ? Date.parse(before) : null });
      if (one !== known) {
        const next = { ...entry.state, next: entry.state.next + (one.ask?.n === entry.state.next ? 1 : 0), environments: { ...entry.state.environments, [environment]: one } };
        if (!demo) {
          // Before the file: a number too high does no harm, one used twice does.
          if (next.next !== entry.state.next) await record.keepNumber(id, NUMBERS, next.next).catch((e) => {
            if (!e.code) throw e;
          });
          await mkdir(dirOf(root, id), { recursive: true });
          await saveJson(fileOf(root, id), next);
        }
        // As saveJson writes it. Reading the file back could take over a change that came in between.
        entry.seen = textOf(next);
        entry.state = next;
        // Without the record the next start believes less, never more.
        await record?.keep(id, RECORD, entry.seen).catch((e) => {
          if (!e.code) throw e;
        });
      }
      return { value };
    }),
  };
}

/** The ask with the reason of the lead for it, which is in the lead’s own file. Never saved with the ask. */
export const withNote = (ask, note) => (ask && note?.n === ask.n ? { ...ask, note: note.text } : ask);

/**
 * One try to ask a release, for the daily moment ('daily'), the button ('you') or the lead ('lead'). The pause, the
 * switch, what the document allows and the ask are looked at and saved in one go, so a click comes before or after all of
 * it, and there is never a second ask. `facts` were read just before: { environments, reports, takes, deployments,
 * readAt, rows, news, checks, commit, tickets, unread }. `environments` are those of the releases document, or null when
 * it could not be read; `unread`: GitHub could not be read just now; `note`: { n, text }, what the lead wrote about the ask. Gives { asked: <ask> }, { held: <why> }, or for a
 * daily moment that isn't due {}. With `facts.want`, the lead's own moment (AB-315): it counts once, as a daily moment
 * does, and what came of it is kept as `wanted`.
 */
export async function askRelease({ pauses, switches, asks, id, environment, by, facts, now = Date.now(), reason = null }) {
  const paused = await pauses.whilePlaying(id, (pause) => switches.whileOn(id, environment, facts.environments ?? null, (sw) => asks.change(id, environment, (kept, n, about) => {
    // An ask from before the switch went off and on again is withdrawn first.
    const before = tendedAsk(kept.ask, { sw, pause, progress: progressOf(kept.ask, { ...facts, now }), now });
    const one = before === kept.ask ? kept : { ...kept, ask: before };
    let due = null;
    if (by === 'daily') {
      due = dueMoment({ at: sw.at, changedAt: sw.changedAt, pause, kept: one.moment, now });
      if (!due) return { one, value: {} };
    }
    const own = by === 'lead' && Boolean(facts.want);
    if (own) {
      due = dueWant({ want: facts.want, kept: one.wanted, sw, pause, now });
      if (!due) return { one, value: {} };
    }
    const slot = own ? 'wanted' : 'moment';
    // What was never read, or not just now, is not known: it holds.
    const unread = facts.unread || !facts.environments || !(facts.reports ? facts.deployments : facts.rows);
    // Then nothing else of it counts either: a release that seems to go on may be done long ago.
    const hold = unread ? 'news-unknown' : holdOf({ ...facts, on: true, paused: false, standing: standingOf({ ...facts, ask: withNote(one.ask, facts.note), now }) }, by);
    let moment = due && outcomeOf(due, hold, now);
    // The file can't say whether a moment from before the start was asked already.
    if (moment && !due.reset && about.unprovenBefore !== null && Date.parse(due.moment) <= about.unprovenBefore) moment = { moment: due.moment, first: due.first, late: due.late, result: 'held', why: 'no-record' };
    const goes = moment ? moment.result === 'asked' : !hold;
    if (!goes) return { one: moment ? { ...one, [slot]: moment } : one, value: { held: moment?.why ?? hold } };
    const ask = makeAsk({ ...facts, n, by, now, reason: own ? facts.want.reason : reason, ...(due && !own && { moment: due.moment, late: due.late }) });
    return { one: { ...one, ask, ...(moment && { [slot]: moment }) }, value: { asked: ask } };
  })));
  if (paused.held) return { held: 'paused' };
  const on = paused.value;
  if (on.held) return { held: 'off' };
  return on.value.notice ? { held: 'unread', notice: on.value.notice } : on.value.value;
}

/**
 * After a look: withdraws an ask that the switch (`sw`, { on, since }, as `look` gives it) no longer stands behind, and
 * adds up the time on pause. `create` puts the environment in the file when it is not there.
 */
export const tendRelease = ({ asks, id, environment, sw, pause, facts, create = false, now = Date.now() }) =>
  asks.change(id, environment, (one, n, { has }) => {
    const ask = tendedAsk(one.ask, { sw, pause, progress: progressOf(one.ask, { ...facts, now }), now });
    if (ask !== one.ask) return { one: { ...one, ask }, value: ask };
    return { one: create && !has ? {} : one, value: ask ?? null };
  });

/**
 * A click on the switch, as `set` of the switches takes it, and in the same go what it means for an open ask. Turning it
 * on writes the file of asks, so a later start can tell that nothing was asked yet. Gives the sentence for the page.
 */
export async function clickSwitch({ switches, asks, id, request, environments, pause, facts, now = Date.now() }) {
  const { environment } = Object(request);
  try {
    return await switches.set(id, request, environments);
  } finally {
    // Also after "off" that could not be saved: it counts.
    if (typeof environment === 'string' && environment) {
      const sw = (await switches.look(id)).environments[environment] ?? { on: false };
      // The switch moved, so a file of asks that can't be written says nothing to the click: the next look tends the ask.
      await tendRelease({ asks, id, environment, sw, pause, facts, create: sw.on, now }).catch((e) => {
        if (!e.code) throw e;
      });
    }
  }
}
