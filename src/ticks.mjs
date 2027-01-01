// What you ticked off on the board (AB-261): data/<project>/ticks/<kind>/, one file per tick. Only a click on the page
// ticks or takes a tick off: there is no command for it, and no agent does it.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readJsonDir, readJsonFile, saveJson } from './store.mjs';

const FILE = /^[\w-]+\.json$/;
const KIND = /^[a-z]+$/;

/** The folder of one kind. Each kind of list has its own, so the ticks of two lists never meet. */
function dirOf(root, id, kind) {
  if (!KIND.test(kind)) throw new Error(`There is no kind of tick "${kind}".`);
  return join(root, 'data', id, 'ticks', kind);
}
function fileOf(root, id, kind, name) {
  if (!FILE.test(`${name}.json`)) throw new Error(`A tick can't be named "${name}".`);
  return join(dirOf(root, id, kind), `${name}.json`);
}

/** A tick may hold more than any function here knows. `at` is when it was ticked; without one it is not. A list is no tick: its `at` is a method. */
const isTick = (v) => Boolean(v) && typeof v === 'object' && (v.at === undefined || !Number.isNaN(Date.parse(v.at)));

/**
 * The ticks of one kind: `ticks` by name, and `notices` with one line per file or folder that can't be read. What can't
 * be read counts as not ticked. A folder that is not there holds nothing.
 */
export async function readTicks(root, id, kind) {
  const notices = [];
  const files = await readJsonDir(dirOf(root, id, kind), {
    match: FILE,
    check: (v) => (isTick(v) ? null : 'is no tick'),
    line: (name) => `The board can’t read data/${id}/ticks/${kind}/${name}, so it counts as not ticked.`,
    unread: notices,
  });
  return { ticks: new Map(files.map(({ name, value }) => [name.slice(0, -'.json'.length), value])), notices };
}

/** Ticks it off. `more` is what the list writes down with it; what the file already holds besides stays. */
export async function tick(root, id, kind, name, more = {}, now = new Date()) {
  const file = fileOf(root, id, kind, name);
  const before = await readJsonFile(file, { check: (v) => (isTick(v) ? null : 'is no tick') });
  await mkdir(dirOf(root, id, kind), { recursive: true });
  await saveJson(file, { ...before, ...more, at: now.toISOString() });
}

/** Takes the tick off: the time goes, the rest stays. A file that isn't there or can't be read is left as it is. */
export async function untick(root, id, kind, name) {
  const file = fileOf(root, id, kind, name);
  const before = await readJsonFile(file, { check: (v) => (isTick(v) ? null : 'is no tick') });
  if (!before?.at) return;
  const { at: _, ...rest } = before;
  await saveJson(file, rest);
}
