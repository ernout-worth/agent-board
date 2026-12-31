// The releases that were asked (AB-314), in data/<project>/auto-merge/release-asks.json: per environment the last ask and
// what came of the last daily moment. Asking is writing it down, nothing more: nothing here merges or rolls out. Only the
// server writes here, through this module. A file that can't be read, or that changed outside the board while it runs,
// holds every ask.
import { lstat, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { lineUp } from './auto.mjs';
import { dueMoment, holdOf, makeAsk, outcomeOf, progressOf, standingOf, tendedAsk } from './release-round.mjs';
import { saveJson } from './store.mjs';

const dirOf = (root, id) => join(root, 'data', id, 'auto-merge');
const fileOf = (root, id) => join(dirOf(root, id), 'release-asks.json');
const pathOf = (id) => `data/${id}/auto-merge/release-asks.json`;

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isAsk = (a) => isObject(a) && Number.isInteger(a.n) && isTime(a.at) && ['daily', 'you', 'lead'].includes(a.by);
const isState = (v) => isObject(v) && Number.isInteger(v.next) && isObject(v.environments)
  && Object.values(v.environments).every((e) => isObject(e) && (e.ask === undefined || isAsk(e.ask)) && (e.moment === undefined || isTime(e.moment?.moment)));

const empty = () => ({ next: 1, environments: {} });
const textOf = (state) => JSON.stringify(state, null, 2);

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
export function createReleaseAsks({ root, demo = false }) {
  const projects = new Map(); // id -> { state, seen }
  const inLine = lineUp();

  async function check(id) {
    let entry = projects.get(id);
    const file = demo ? { text: entry?.seen ?? null } : await readText(fileOf(root, id));
    if (!entry) {
      const { state, why } = file.why ? { why: file.why } : parse(file.text);
      if (!state) return { notice: `The board can’t read ${pathOf(id)} (it ${why}), so it asks no release.` };
      entry = { state, seen: file.text };
      projects.set(id, entry);
    } else if (file.why || file.text !== entry.seen) {
      return { notice: `${pathOf(id)} was changed outside the board, so it asks no release until it starts again.` };
    }
    return entry;
  }

  return {
    /** { environments, notice }: with a notice nothing is known and nothing is asked. */
    look: (id) => inLine(id, async () => {
      const { state, notice = null } = await check(id);
      return { environments: state?.environments ?? {}, notice };
    }),
    /**
     * `work(one, n)` gets what is kept of one environment and the next number, and gives { one, value }: `one` is saved
     * when it changed. Gives { value }, or { notice } when nothing can be written.
     */
    change: (id, environment, work) => inLine(id, async () => {
      const entry = await check(id);
      if (entry.notice) return { notice: entry.notice };
      const known = Object.hasOwn(entry.state.environments, environment) ? entry.state.environments[environment] : {};
      const { one = known, value } = work(known, entry.state.next);
      if (one !== known) {
        const next = { next: entry.state.next + (one.ask?.n === entry.state.next ? 1 : 0), environments: { ...entry.state.environments, [environment]: one } };
        if (!demo) {
          await mkdir(dirOf(root, id), { recursive: true });
          await saveJson(fileOf(root, id), next);
        }
        // As saveJson writes it. Reading the file back could take over a change that came in between.
        entry.seen = textOf(next);
        entry.state = next;
      }
      return { value };
    }),
  };
}

/**
 * One try to ask a release, for the daily moment ('daily'), the button ('you') or the lead ('lead'). The pause, the
 * switch and the ask are looked at and saved in one go, so a click on either comes before or after all of it, and there is
 * never a second ask. `facts` were read just before: { reports, takes, deployments, readAt, rows, news, checks, commit,
 * tickets, pause }. Gives { asked: <ask> }, { held: <why> }, or for a daily moment that isn't due {}.
 */
export async function askRelease({ pauses, switches, asks, id, environment, by, facts, now = Date.now(), reason = null }) {
  const paused = await pauses.whilePlaying(id, () => switches.whileOn(id, environment, (sw) => asks.change(id, environment, (one, n) => {
    let due = null;
    if (by === 'daily') {
      due = dueMoment({ at: sw.at, changedAt: sw.changedAt, pause: facts.pause, kept: one.moment, now });
      if (!due) return { value: {} };
    }
    const standing = standingOf({ ...facts, ask: one.ask, now });
    const hold = holdOf({ ...facts, on: true, paused: false, standing }, by);
    const moment = due && outcomeOf(due, hold, now);
    const goes = moment ? moment.result === 'asked' : !hold;
    if (!goes) return { one: moment ? { ...one, moment } : one, value: { held: moment?.why ?? hold } };
    const ask = makeAsk({ ...facts, n, by, now, reason, ...(due && { moment: due.moment, late: due.late }) });
    return { one: { ...one, ask, ...(moment && { moment }) }, value: { asked: ask } };
  })));
  if (paused.held) return { held: 'paused' };
  const on = paused.value;
  if (on.held) return { held: 'off' };
  return on.value.notice ? { held: 'unread', notice: on.value.notice } : on.value.value;
}

/** After a look: withdraws an ask whose switch went off before it began, and adds up the time on pause. */
export const tendRelease = ({ asks, id, environment, on, facts, now = Date.now() }) =>
  asks.change(id, environment, (one) => {
    const ask = tendedAsk(one.ask, { on, pause: facts.pause, progress: progressOf(one.ask, { ...facts, now }), now });
    return { one: ask === one.ask ? one : { ...one, ask }, value: ask ?? null };
  });
