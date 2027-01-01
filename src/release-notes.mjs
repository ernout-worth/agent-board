// What the lead says about a release (AB-315), in data/<project>/release-notes.json, and what the board has to tell the
// lead. The lead's commands write here and nowhere else: never in data/<project>/auto-merge/. Nothing here asks, merges
// or rolls out. What the lead wrote is shown as plain text, and is never an order to the board.
import { lstat, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { progressOf } from './release-round.mjs';
import { releaseOf } from './release-reports.mjs';
import { saveJson } from './store.mjs';

export const TEXT_MAX = 300;

const dirOf = (root, id) => join(root, 'data', id);
const fileOf = (root, id) => join(dirOf(root, id), 'release-notes.json');
const pathOf = (id) => `data/${id}/release-notes.json`;

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isNumber = (n) => Number.isInteger(n) && n > 0;
const isText = (v) => typeof v === 'string' && v.trim() !== '' && v.length <= TEXT_MAX && !/[\r\n]/.test(v);

/** One environment as the file has it: only what is written as a command writes it. */
function entryOf(value) {
  const { want, taken, note, warn } = Object(value);
  return {
    ...(isText(want?.reason) && isTime(want?.at) && { want: { reason: want.reason, at: want.at } }),
    ...(isNumber(taken) && { taken }),
    ...(isNumber(note?.n) && isText(note?.text) && isTime(note?.at) && { note: { n: note.n, text: note.text, at: note.at } }),
    ...(isText(warn?.text) && isTime(warn?.at) && { warn: { text: warn.text, at: warn.at } }),
  };
}

/** { environments, notice }: with a notice the file is there and says nothing. */
export async function readReleaseNotes(root, id) {
  const unread = (why) => ({ environments: {}, notice: `${pathOf(id)} ${why}, so what the lead said about releases is not shown.` });
  let text;
  try {
    text = await readFile(fileOf(root, id), 'utf8');
  } catch (e) {
    if (!e.code) throw e;
    if (e.code === 'ENOENT' && !(await lstat(fileOf(root, id)).then(() => true, () => false))) return { environments: {}, notice: null };
    return unread(`can’t be opened (${e.code})`);
  }
  let value = null;
  try {
    value = JSON.parse(text);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  if (!isObject(value?.environments)) return unread('is not a file of notes');
  return { environments: Object.fromEntries(Object.entries(value.environments).map(([name, entry]) => [name, entryOf(entry)])), notice: null };
}

const textOf = (words) => {
  const text = String(words ?? '').trim();
  if (!isText(text)) throw new Error(`Give it in one line of at most ${TEXT_MAX} characters.`);
  return text;
};

/**
 * `known` is what the caller knows of the project: `environments`, the names that have the switch or an ask, and `asks`,
 * the last ask per name as the file of asks has it. `change(entry)` gives the entry as it is saved.
 */
async function write(root, id, environment, known, change) {
  if (!known.environments.includes(environment)) throw new Error(`“${environment}” is no environment with “Release by itself” here.`);
  const { environments, notice } = await readReleaseNotes(root, id);
  // Writing over it would lose what it held.
  if (notice) throw new Error(`${pathOf(id)} can’t be read, so nothing was written. Look at the file first.`);
  const entry = change(Object.hasOwn(environments, environment) ? environments[environment] : {});
  await mkdir(dirOf(root, id), { recursive: true });
  await saveJson(fileOf(root, id), { environments: { ...environments, [environment]: entry } });
  return entry;
}

const theAsk = (known, environment, n) => {
  const ask = Object.hasOwn(known.asks, environment) ? known.asks[environment] : null;
  if (!ask || ask.n !== n) throw new Error(`There is no release ${n} asked for “${environment}”${ask ? `: the last one is ${ask.n}` : ''}.`);
};

/** `release`: the lead finds this a good moment. The board decides at its next look. */
export function wantRelease(root, id, { environment, reason, known, now = new Date() }) {
  const words = textOf(reason);
  return write(root, id, environment, known, (entry) => ({ ...entry, want: { reason: words, at: now.toISOString() } }));
}

/** `release-taken`: the lead has this one. */
export function takeRelease(root, id, { environment, n, known }) {
  return write(root, id, environment, known, (entry) => {
    theAsk(known, environment, n);
    return { ...entry, taken: n };
  });
}

/** `release-note`: why it hasn't begun, or what went wrong. */
export function noteRelease(root, id, { environment, n, why, known, now = new Date() }) {
  const words = textOf(why);
  return write(root, id, environment, known, (entry) => {
    theAsk(known, environment, n);
    return { ...entry, note: { n, text: words, at: now.toISOString() } };
  });
}

/** `release-warn`: what the next release changes about test data, or 'off'. It holds nothing back. */
export function warnRelease(root, id, { environment, what, known, now = new Date() }) {
  const words = textOf(what);
  return write(root, id, environment, known, ({ warn, ...entry }) => (words === 'off' ? entry : { ...entry, warn: { text: words, at: now.toISOString() } }));
}

/** Whether a warning still stands: until a release is done that became so after it. Without reports: until a build is merged. */
export function warnStands(warn, { reports, deployments, rows = [], now = Date.now() }) {
  if (!warn) return false;
  const after = (time) => Date.parse(time) > Date.parse(warn.at);
  if (!reports) return !rows.some((r) => r.kind === 'build' && after(r.at));
  return !(deployments ?? []).some((d) => {
    const release = releaseOf(d, { at: now });
    return release.state === 'done' && after(release.since);
  });
}

/**
 * What `watch` wakes the lead for. Each has a `key` that stays the same, so it is told once, also after a restart. Per
 * environment: { name, sw: { on, since }, ask, wanted (what came of the lead’s own moment), facts: { deployments, rows,
 * takes, readAt } }. None on pause.
 */
export function releaseEvents({ environments, notes, paused, now = Date.now() }) {
  if (paused) return [];
  return environments.flatMap(({ name, sw, ask, wanted, facts }) => {
    // Without what the project reported nobody knows whether it has begun.
    const known = Boolean(facts.reports ? facts.deployments : facts.rows);
    const note = Object.hasOwn(notes, name) ? notes[name] : {};
    const events = [];
    const progress = progressOf(ask, { ...facts, now });
    const open = progress.stage === 'asked' || progress.stage === 'not-begun';
    // The look may not have withdrawn it yet.
    if (known && open && sw.on && Date.parse(ask.at) >= Date.parse(sw.since) && note.taken !== ask.n) {
      events.push({ key: `release:${name}:${ask.n}`, kind: 'release', environment: name, n: ask.n, by: ask.by, reason: ask.reason ?? null, commit: ask.commit, tickets: ask.tickets });
    }
    if (progress.stage === 'begun') {
      const release = releaseOf(progress.release, { takes: facts.takes, at: facts.readAt ?? now });
      if (release.state === 'failed' || release.quiet) events.push({ key: `release-ended:${name}:${release.id}`, kind: 'release-ended', environment: name, n: ask.n, how: release.quiet ? 'quiet' : 'failed', commit: release.commit });
    }
    if (wanted?.result === 'held') events.push({ key: `release-refused:${name}:${wanted.moment}`, kind: 'release-refused', environment: name, why: wanted.why });
    return events;
  });
}

// What the server says of each release, for `watch` and `status` to read without asking anyone. It stands with the
// switches, where only the server writes. It only tells: whether a release may begin, `may-release` asks the board.
const stateOf = (root, id) => join(dirOf(root, id), 'auto-merge', 'release-now.json');

export async function saveReleaseState(root, id, state) {
  await mkdir(join(dirOf(root, id), 'auto-merge'), { recursive: true });
  await saveJson(stateOf(root, id), state);
}

/** At a start of the board: what stood there is of before it. */
export const dropReleaseState = (root, id) => rm(stateOf(root, id), { force: true });

/** { environments, events }, both empty when the board said nothing or it can’t be read. */
export async function readReleaseState(root, id) {
  const value = await readJson(stateOf(root, id));
  return { environments: Array.isArray(value?.environments) ? value.environments.filter(isObject) : [], events: Array.isArray(value?.events) ? value.events.filter(isObject) : [] };
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (!e.code && !(e instanceof SyntaxError)) throw e;
    return null;
  }
}

/** What the commands of the lead know of a project, from what the board said. */
export const knownOf = ({ environments }) => ({
  environments: environments.map((e) => e.name),
  asks: Object.fromEntries(environments.filter((e) => e.n).map((e) => [e.name, { n: e.n }])),
});

const toldOf = (root, id) => join(root, 'data', id, 'release-told.json');
/** How many events are remembered, so each is told once, also after a restart. */
const TOLD = 200;

export async function readTold(root, id) {
  const value = await readJson(toldOf(root, id));
  return new Set(Array.isArray(value) ? value.filter((key) => typeof key === 'string') : []);
}

export async function markTold(root, id, keys) {
  const told = await readTold(root, id);
  await mkdir(dirOf(root, id), { recursive: true });
  await saveJson(toldOf(root, id), [...new Set([...told, ...keys])].slice(-TOLD));
}

/** The lines of `status`: what was asked and not taken, goes on, failed or went quiet, and each switch that is on. */
export function releaseStatus({ environments }, notes) {
  return environments.flatMap((e) => {
    const taken = Object.hasOwn(notes, e.name) && notes[e.name].taken === e.n;
    const words = [
      e.open && !taken && `release ${e.n} is asked and not taken`,
      e.going && 'a release is going on',
      e.stands === 'failed' && 'the last release failed',
      e.stands === 'quiet' && 'the last release went quiet',
      e.on && 'releases by itself',
    ].filter(Boolean);
    return words.length ? [`\`${e.name}\`: ${words.join('; ')}.`] : [];
  });
}
