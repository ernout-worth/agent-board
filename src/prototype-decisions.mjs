// The stories of a prototype the user left out, because they don't go into the product:
// data/<project>/prototype/decisions.json, on this computer only. One file per project: { leftOut: { "P26": <when> } },
// and `kept`: { "P15": { version, at } }, the built stories the user keeps as they are although the prototype changed.
// A new version of the stories changes nothing in it. Leaving out and bringing back are in prototype-asks.mjs, which
// looks at everything again first.
import { join } from 'node:path';
import { readJsonFile } from './store.mjs';

export const decisionsFile = (root, id) => join(root, 'data', id, 'prototype', 'decisions.json');

const isObject = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const isDecisions = (d) => isObject(d) && isObject(d.leftOut)
  && Object.entries(d.leftOut).every(([id, at]) => /^P[1-9]\d*$/.test(id) && typeof at === 'string')
  && (d.kept === undefined || (isObject(d.kept) && Object.entries(d.kept).every(([id, k]) => /^P[1-9]\d*$/.test(id) && isObject(k) && Number.isInteger(k.version) && typeof k.at === 'string')));

/** What the user decided: { leftOut, kept? }. A file that can't be read gets a line in `unread` and gives null. */
export async function readDecisions(root, id, unread = []) {
  const found = await readJsonFile(decisionsFile(root, id), {
    check: (d) => (isDecisions(d) ? null : 'does not have the form of the decisions'),
    line: (name, why) => `The file ${name} of the prototype ${why}, so no story counts as left out or as kept as it is.`,
    unread,
  });
  return found === undefined ? { leftOut: {} } : found;
}

/**
 * The view of `prototypeView` without what is left out: such a story is no longer among the stories of its epic, stands
 * in the `leftOut` of that epic with the moment (`at`), and counts nowhere. `view.leftOut` is how many there are. A
 * story that a ticket names after all is on the board or built, and counts as before.
 */
export function withoutLeftOut(view, leftOut = {}) {
  if (!view?.epics) return view;
  const out = (s) => Object.hasOwn(leftOut, s.id) && (s.state === 'todo' || s.state === null);
  const count = (list) => (view.unread ? null : list.filter((s) => s.state === 'built').length);
  const epics = view.epics.map((e) => {
    const stories = e.stories.filter((s) => !out(s));
    return { ...e, stories, built: count(stories), total: stories.length, leftOut: e.stories.filter(out).map((s) => ({ ...s, at: leftOut[s.id] })) };
  });
  const all = epics.flatMap((e) => e.stories);
  return { ...view, epics, built: count(all), total: all.length, leftOut: epics.reduce((n, e) => n + e.leftOut.length, 0) };
}

/** Whether a choice is an update of the stories that is under way (`done`: `readAsks` saw a newer version). */
export const updating = (ask) => ask.kind === 'update' && ask.status !== 'dropped' && !ask.done;

/** For how long the tab Prototype says that the stories of a dropped choice are back. */
export const BACK_SAID_FOR = 7 * 24 * 60 * 60 * 1000;

/** The lines of "changes" that the product may have to follow: not about the description, and not there already. */
export const productLines = (story) => (story.changes ?? []).filter((c) => c.kind === 'prototype' && !c.inProduct);

/**
 * The lines of a built story the user still has to choose about: no choice to build it was made at their version or
 * later (a story given free is not in one), and the user did not keep the product as it is at that version or later.
 */
export function openChange(story, { asks = [], kept = {} } = {}) {
  const chosen = asks.filter((a) => a.kind === 'build' && a.stories.includes(story.id) && !(a.free ?? []).includes(story.id));
  const from = Math.max(0, ...chosen.map((a) => a.version), kept[story.id]?.version ?? 0);
  return productLines(story).filter((c) => c.in > from);
}

/**
 * A story with what stands of its change: on the board, `outdated` names the tickets that are about how it was. Built, one of
 * `change` (to choose: { lines, at }), `changing` (a plan is asked and has no ticket yet: { n, at }) or `keptAt`.
 */
function withChange(s, { asks, kept }) {
  if (s.state === 'board') {
    const older = [...new Set((s.changes ?? []).flatMap((c) => c.afterTicket ?? []))];
    return older.length ? { ...s, outdated: older } : s;
  }
  const lines = s.state === 'built' ? productLines(s) : [];
  if (!lines.length) return s;
  const open = openChange(s, { asks, kept });
  if (open.length) return { ...s, change: { lines: open, at: open.at(-1).at } };
  // A plan that is still being made is said, also when the user kept the product as it is for a later line.
  const ticketed = (ask) => (s.changeTickets ?? []).some((t) => Date.parse(t.createdAt) > Date.parse(ask.at));
  const ask = asks.find((a) => a.changed && Object.hasOwn(a.changed, s.id) && !a.free.includes(s.id) && !ticketed(a));
  if (ask) return { ...s, changing: { n: ask.n, at: ask.at } };
  return kept[s.id]?.version >= lines.at(-1).in ? { ...s, keptAt: kept[s.id].at } : s;
}

/**
 * The view of `prototypeView` with what the user chose and left out. A story that waits in a choice (`asks`, from
 * `readAsks`) gets the state 'plan' and `plan`: { n, at }. `view.back` names the stories of choices that were dropped a
 * short while ago and are to be chosen again: [{ ids, at }]. What is left out goes as in `withoutLeftOut`.
 * `view.updating`, { at }, is there while the stories are being brought up to date, also when there are none yet.
 */
export function withChoices(view, { asks = [], leftOut = {}, kept = {}, now = Date.now() } = {}) {
  const ask = asks.find(updating);
  const told = view && ask ? { ...view, updating: { at: ask.at } } : view;
  if (!told?.epics) return told;
  const waiting = new Map();
  // A dropped choice has every story of it free, so it adds nothing here.
  for (const ask of asks) {
    for (const id of ask.stories.filter((s) => !(ask.free ?? []).includes(s))) waiting.set(id, { n: ask.n, at: ask.at });
  }
  const of = (s) => (s.state === 'todo' && waiting.has(s.id) ? { ...s, state: 'plan', plan: waiting.get(s.id) } : s);
  const changed = (s) => withChange(s, { asks, kept });
  const epics = told.epics.map((e) => ({ ...e, stories: e.stories.map((s) => changed(of(s))) }));
  const gone = (told.gone ?? []).map(changed);
  const todo = new Set(epics.flatMap((e) => e.stories).filter((s) => s.state === 'todo' && !Object.hasOwn(leftOut, s.id)).map((s) => s.id));
  const back = asks
    .filter((a) => a.status === 'dropped' && now - Date.parse(a.droppedAt) < BACK_SAID_FOR)
    .map((a) => ({ ids: a.stories.filter((s) => todo.has(s)), at: a.droppedAt }))
    .filter((b) => b.ids.length);
  return withoutLeftOut({ ...told, epics, gone, back }, leftOut);
}
