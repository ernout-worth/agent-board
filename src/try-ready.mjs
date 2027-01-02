// What the user can try after an epic (AB-262): where they try it, and what the lead put ready there. What is ready is on
// this computer only, in data/<project>/ready/<brief>.json. It names an account and where its password is kept, and it
// has no field for a password; one typed in a text field can't be recognised for sure. Nothing here prints what it was given: every message names a thing by its place in the list.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { looksSecret } from './password-like.mjs';
import { thingName, triesOf } from './test-reports.mjs';
import { readJsonDir, saveJson } from './store.mjs';

export { looksSecret };
export const HERE = 'this computer';
/** A password typed in a text field can't be told apart for sure, so "keptIn" is kept short and the command says this. */
export const KEPT_IN = '"keptIn" is the name of the place where the password is kept, never the password itself';
export const KEPT_MAX = 120;
export const NO_FILL = 'There is no command yet that fills this environment ("- fill:" in docs/testing.md): propose a ticket for it in this project.';
const HEADING = 'Try it yourself';
const PLACE_FIELDS = ['where', 'fill', 'start', 'address'];
// The name of a brief is what a tester wrote, and it ends up in a command the lead may paste: letters, digits, - _ . only.
// A Mac may give an accent apart from its letter (\p{M}).
const BRIEF = /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.-]*$/u;
const plain = (brief) => typeof brief === 'string' && BRIEF.test(brief);
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/;
const filled = (x) => typeof x === 'string' && x.trim() !== '';
const isObject = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

/** The lines `- name: value` under `## Try it yourself`, outside pieces of code, or null when there is no such heading. */
function placeLines(text) {
  const found = [];
  let there = false;
  let inside = false;
  let fence = false;
  for (const line of String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    const heading = line.match(/^(#{1,6}) +(.+?) *#*\s*$/);
    if (heading) {
      inside = heading[1].length === 2 && heading[2].toLowerCase() === HEADING.toLowerCase();
      there ||= inside;
      continue;
    }
    const item = inside && line.match(/^[-*+] +([a-z]+) *: *(.*?) *$/i);
    if (item) found.push([item[1].toLowerCase(), item[2].replace(/^`+|`+$/g, '').trim()]);
  }
  return there ? found : null;
}

/** Whether the address is one of this computer. */
function onThisComputer(text) {
  const url = URL.canParse(text) ? new URL(text) : null;
  return Boolean(url) && ['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost'].includes(url.hostname);
}

/**
 * Where the user tries, from the text of docs/testing.md: null when it is not said, { wrong } with what is wrong with it,
 * or the place: { where: <environment>, fill } or { where: 'this computer', start, address }. `fill` is the command or
 * button; without one it is null and `note` says so, for the lead.
 */
export function tryPlaceOf(text) {
  const lines = placeLines(text);
  if (!lines) return null;
  const wrong = (why) => ({ wrong: `"## ${HEADING}" in docs/testing.md ${why}` });
  const found = {};
  for (const [name, value] of lines) {
    if (!PLACE_FIELDS.includes(name)) continue;
    if (Object.hasOwn(found, name)) return wrong(`says "- ${name}:" twice`);
    if (value) found[name] = value;
  }
  const { where, fill, start, address } = found;
  if (!where) return wrong('needs "- where:" with the name of an environment, or "this computer"');
  if (where.toLowerCase() !== HERE) {
    if (start || address) return wrong('names an environment and also how to start on this computer: keep one of the two');
    return fill ? { where, fill } : { where, fill: null, note: NO_FILL };
  }
  if (fill) return wrong('names this computer and also "- fill:", which is for an environment: keep one of the two');
  if (!start || !address) return wrong('needs "- start:" and "- address:" for this computer');
  if (!onThisComputer(address)) return wrong('has an address that is not on this computer: 127.0.0.1 or localhost');
  return { where: HERE, start, address };
}

/**
 * The newest things to try about each brief, `main` for the main routes. `reports` are those of `readTests`, newest first.
 * For a brief that is its newest report that has the list; for the main routes the newest report without a brief that has things in the list.
 */
export function newestThings(reports) {
  const out = new Map();
  for (const r of reports) {
    const brief = r.brief ?? 'main';
    // Without a brief only a test of the main routes has things: an empty list of another test replaces nothing.
    if (plain(brief) && !out.has(brief) && (r.brief != null ? Array.isArray(r.try) : triesOf(r).length)) out.set(brief, triesOf(r));
  }
  return out;
}

/** The fields of one thing of the list, or null and its lines in `problems`. */
function thingOf(given, where, known, problems) {
  if (!isObject(given)) return problems.push(`${where}is not an object`), null;
  const fields = given.ready === true ? ['id', 'ready', 'account', 'keptIn', 'data'] : ['id', 'ready', 'waitsFor', 'ticket'];
  const before = problems.length;
  if (typeof given.ready !== 'boolean') return problems.push(`${where}"ready" must be true or false`), null;
  if (Object.keys(given).some((k) => !fields.includes(k))) problems.push(`${where}has a field the command doesn't know. With "ready": ${given.ready} it has only ${fields.join(', ')}`);
  if (!known.has(given.id)) problems.push(`${where}"id" is not a thing in the newest report about this brief`);
  const texts = given.ready ? ['account', 'keptIn', 'data'] : ['waitsFor'];
  for (const k of texts) {
    if (given[k] != null && !filled(given[k])) problems.push(`${where}"${k}" must be a text or null`);
    else if (given[k] != null && looksSecret(given[k])) problems.push(`${where}"${k}" looks like it has a password in it. ${KEPT_IN}`);
  }
  if (given.ready && typeof given.keptIn === 'string' && given.keptIn.length > KEPT_MAX) problems.push(`${where}"keptIn" is longer than ${KEPT_MAX} characters. ${KEPT_IN}`);
  if (given.ready && (given.account == null) !== (given.keptIn == null)) problems.push(`${where}an account needs "keptIn" and "keptIn" needs an account. ${KEPT_IN}`);
  if (!given.ready && !filled(given.waitsFor)) problems.push(`${where}"waitsFor" is missing`);
  if (!given.ready && given.ticket != null && !(typeof given.ticket === 'string' && TICKET.test(given.ticket))) problems.push(`${where}"ticket" must be the key of a ticket, such as D2XY-12, or null`);
  if (problems.length > before) return null;
  return Object.fromEntries(fields.map((k) => [k, given[k] ?? null]));
}

/**
 * What `try-ready` saves, from the text on its stdin: { at, where, brief, things }. `reports` are those of `readTests`,
 * `place` is what `tryPlaceOf` gave. Throws an Error with one line per mistake, which holds nothing of what was given.
 */
export function readyFrom(text, { brief, reports, place, now = new Date() }) {
  if (place?.wrong) throw new Error(place.wrong);
  if (!place) throw new Error(`docs/testing.md does not say where the user tries: "## ${HEADING}".`);
  if (place.where === HERE) throw new Error(`docs/testing.md says "${HERE}": nothing has to be put ready there.`);
  const newest = newestThings(reports).get(brief);
  if (!newest) throw new Error('There is no test report with things to try about this brief.');
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    // The message of JSON.parse quotes what it read.
    throw new Error('The list on stdin is not valid JSON. See team/templates/try-ready.json.');
  }
  if (!isObject(list) || Object.keys(list).some((k) => k !== 'things') || !Array.isArray(list.things) || !list.things.length) {
    throw new Error('Give an object with "things" and nothing else: a list with one entry per thing. See team/templates/try-ready.json.');
  }
  const known = new Set(newest.map((t) => t.id));
  const problems = [];
  const seen = new Set();
  const things = list.things.map((given, i) => {
    const thing = thingOf(given, `Thing ${i + 1}: `, known, problems);
    if (thing && seen.has(thing.id)) problems.push(`Thing ${i + 1}: this thing is in the list twice`);
    if (thing) seen.add(thing.id);
    return thing;
  });
  if (problems.length) throw new Error(`The list is not right, so nothing is saved:\n- ${problems.join('\n- ')}`);
  return { at: now.toISOString(), where: place.where, brief, things };
}

const dirOf = (root, id) => join(root, 'data', id, 'ready');

/** Saves what `readyFrom` gave; the next time replaces it. */
export async function saveReady(root, id, ready) {
  await mkdir(dirOf(root, id), { recursive: true });
  await saveJson(join(dirOf(root, id), `${ready.brief}.json`), ready);
}

/** What was put ready, by brief, and one line in `unread` for each file that can't be read. */
export async function readReady(root, id) {
  const unread = [];
  const found = await readJsonDir(dirOf(root, id), {
    match: /\.json$/,
    check: (r, name) => (isObject(r) && `${r.brief}.json` === name && Array.isArray(r.things) && r.things.every(isObject) ? null : 'is no list of what is ready'),
    // Not why: that can quote a piece of the file, and one may have been typed there by hand.
    line: (name) => `The board can’t read data/${id}/ready/${name}, so what it says is ready doesn’t count.`,
    unread,
  });
  return { ready: Object.fromEntries(found.map(({ value }) => [value.brief, value])), unread };
}

/**
 * The rows of `status` under "To put ready for the user". `testing` is docs/testing.md as GitHub gave it (null when there
 * is none) and `unread` why the documents could not be read.
 */
export function readyRows({ project, reports, problems = [], ready, testing, unread }) {
  const odd = reports.some((r) => r.brief != null && !plain(r.brief) && triesOf(r).length);
  if (!odd && ![...newestThings(reports).values()].some((t) => t.length)) return [];
  if (unread) return ['Not known: docs/testing.md could not be read.'];
  if (testing && testing.text == null) return ['Not known: docs/testing.md is too large, or is not text, to read.'];
  const place = tryPlaceOf(testing?.text);
  if (place?.wrong) return [place.wrong];
  if (!place || place.where === HERE) return [];
  const rows = toPutReady({ reports, ready, place }).map(({ brief, names }) => `${brief === 'main' ? 'The main routes' : `Brief ${brief}`}: ${names.length} ${names.length === 1 ? 'thing has' : 'things have'} nothing noted yet. node team.mjs try-ready ${project} ${brief}`);
  if (problems.length) rows.push('Not every test report can be read, so the newest things to try may not be counted here.');
  return odd ? [...rows, 'A test report is about a brief whose name can’t stand in a command (only letters, digits, - _ .), so what it has to try is not counted.'] : rows;
}

/**
 * The things the lead has not noted anything about yet, per brief: [{ brief, names }]. Only an environment has something
 * to put ready. `ready` is what `readReady` gave.
 */
export function toPutReady({ reports, ready, place }) {
  if (!place || place.wrong || place.where === HERE) return [];
  return [...newestThings(reports)].flatMap(([brief, things]) => {
    const here = Object.hasOwn(ready, brief) && String(ready[brief].where).toLowerCase() === place.where.toLowerCase();
    const noted = new Set((here ? ready[brief].things : []).map((t) => t.id));
    const names = things.filter((t) => !noted.has(t.id)).map((t) => thingName(brief === 'main' ? null : brief, t.id));
    return names.length ? [{ brief, names }] : [];
  });
}
