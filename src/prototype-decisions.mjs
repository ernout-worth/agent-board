// The stories of a prototype the user left out, because they don't go into the product:
// data/<project>/prototype/decisions.json, on this computer only. One file per project: { leftOut: { "P26": <when> } }.
// A new version of the stories changes nothing in it. Leaving out and bringing back are in prototype-asks.mjs, which
// looks at everything again first.
import { join } from 'node:path';
import { readJsonFile } from './store.mjs';

export const decisionsFile = (root, id) => join(root, 'data', id, 'prototype', 'decisions.json');

const isObject = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const isDecisions = (d) => isObject(d) && isObject(d.leftOut)
  && Object.entries(d.leftOut).every(([id, at]) => /^P[1-9]\d*$/.test(id) && typeof at === 'string');

/** What the user decided: { leftOut }. A file that can't be read gets a line in `unread` and gives null. */
export async function readDecisions(root, id, unread = []) {
  const found = await readJsonFile(decisionsFile(root, id), {
    check: (d) => (isDecisions(d) ? null : 'does not have the form of the decisions'),
    line: (name, why) => `The file ${name} of the prototype ${why}, so no story counts as left out.`,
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
