// What changed lately (AB-154). GitHub is not asked for the history of each file: the board keeps a fingerprint of every
// card's text in data/<project>/changes.json, with the day it first saw that text. A card is an ADR, a design rule or a
// decision of the map.
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseMap } from '../public/map.js';
import { readJsonFile, saveJson } from './store.mjs';

/** How long a card says that it is new or changed. */
export const RECENT_MS = 14 * 86_400_000;

const TABS = ['adr', 'design'];
// A new stamp on a short version says that somebody checked it, not that the text changed (AB-150).
const STAMP = /^[ \t]*[*_]*Short text checked[*_]*[ \t]*:.*$/gim;
const printOf = (text) => createHash('sha256').update(text.replace(STAMP, '').replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);

/** The cards of a reading as [{ key, print, version }]. `print` is null for a text that is not there to read. */
export function cardsOf({ docs = [], map = null }) {
  const files = docs.filter((t) => TABS.includes(t.id)).flatMap((t) => t.docs);
  // A number that stands twice in the map is one card: two lines must not take turns under one name.
  const decisions = Map.groupBy(map ? parseMap(map).decisions : [], (x) => x.id);
  return [
    ...files.map((x) => ({ key: x.path, print: x.text == null ? null : printOf(x.text), version: x.version })),
    ...[...decisions].map(([id, lines]) => ({ key: `decision:${id}`, print: printOf(lines.map((x) => x.raw).join('\n')), version: null })),
  ];
}

/**
 * One look: what was saved (undefined before the first look) with the cards of a fresh reading. `commit` is the time of the
 * newest commit that touched docs/, or null. Gives what to save, or null when nothing changed.
 */
export function look(saved, cards, { now, commit = null }) {
  const at = new Date(now).toISOString();
  const items = { ...saved?.items };
  // The newest commit since the one that was saved: a board that was off still names its day.
  const newer = Boolean(commit) && Date.parse(commit) > Date.parse(saved?.commit ?? saved?.since ?? 0);
  const when = newer ? commit : at;
  let changed = !saved;
  for (const { key, print, version } of cards) {
    const had = Object.hasOwn(items, key) ? items[key] : null;
    // A text that can't be read keeps what it had; a new file of that kind is known by the version GitHub gives it.
    const seen = print ?? had?.print ?? `v:${version}`;
    if (had?.print === seen) continue;
    changed = true;
    items[key] = { print: seen, ...(saved && { [had ? 'changed' : 'new']: when }) };
  }
  if (!changed) return null;
  const newest = !saved || newer ? commit : saved.commit;
  return { since: saved?.since ?? at, commit: newest ?? null, items };
}

/** What the page says of each card: { since, docs: { path: { kind, at } }, decisions: { id: { kind, at } } }. */
export function marksOf(saved, now) {
  const out = { since: saved.since, docs: {}, decisions: {} };
  for (const [key, item] of Object.entries(saved.items)) {
    const kind = item?.changed ? 'changed' : item?.new ? 'new' : null;
    const at = item?.changed ?? item?.new;
    if (!kind || !(now - Date.parse(at) <= RECENT_MS)) continue;
    const decision = key.startsWith('decision:') ? key.slice('decision:'.length) : null;
    (decision === null ? out.docs : out.decisions)[decision ?? key] = { kind, at };
  }
  return out;
}

const fileOf = (root, id) => join(root, 'data', id, 'changes.json');
const check = (value) => (typeof value?.since === 'string' && value.items && typeof value.items === 'object' ? null : 'is not a list of what the board saw');
// One look at a time for each file, and never an older reading over a newer one.
const queues = new Map();
const readTimes = new Map();

/**
 * The marks of a project, and the notice about a file the board can't read. `fresh` says that the documents and the map are
 * what GitHub has now: only then is something written. Before the first fresh reading there is nothing to say: null.
 */
export async function noteChanges(root, id, { fresh, readAt = 0, docs, map, commit, now = Date.now() }) {
  const file = fileOf(root, id);
  const run = async () => {
    const unread = [];
    let saved = await readJsonFile(file, { check, unread });
    if (saved === null) return { marks: null, notice: unread[0] };
    if (fresh && !(readAt < readTimes.get(file))) {
      readTimes.set(file, readAt);
      const next = look(saved, cardsOf({ docs, map }), { now, commit });
      if (next) {
        try {
          await mkdir(dirname(file), { recursive: true });
          await saveJson(file, next);
        } catch (e) {
          return { marks: null, notice: `The board can’t save what changed in data/${id}/changes.json (${e.code ?? e.message}).` };
        }
        saved = next;
      }
    }
    return { marks: saved ? marksOf(saved, now) : null };
  };
  const done = (queues.get(file) ?? Promise.resolve()).then(run);
  queues.set(file, done.catch(() => {}));
  return done;
}
