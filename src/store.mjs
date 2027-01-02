// The one way the board keeps JSON files on this computer (data/ and config.json). Nothing else in src/ writes them.
// Every file is written whole under a temporary name that differs each time and ends in .tmp (git ignores that), then
// put in place, so a reader never sees half a file.
import { randomUUID } from 'node:crypto';
import { link, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

const tmpName = (file) => `${file}.${randomUUID()}.tmp`;
const textOf = (value, { indent = 2, newline = false } = {}) => `${JSON.stringify(value, null, indent || undefined)}${newline ? '\n' : ''}`;

/** Saves a value as JSON, replacing the file if there is one. `indent` (default 2) and `newline` set how it looks. */
export async function saveJson(file, value, options) {
  const tmp = tmpName(file);
  try {
    await writeFile(tmp, textOf(value, options));
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}

/**
 * Saves a value only if there is no file yet. Gives true when it was saved, false when something is there already (also a broken link).
 * The file is put in place whole. A disk without hard links (FAT, exFAT) gets a direct, exclusive write instead.
 */
export async function createJson(file, value, options) {
  const tmp = tmpName(file);
  const text = textOf(value, options);
  try {
    await writeFile(tmp, text);
    try {
      await link(tmp, file);
      return true;
    } catch (e) {
      if (e.code === 'EEXIST') return false;
      if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK'].includes(e.code)) throw e;
    }
    try {
      await writeFile(file, text, { flag: 'wx' });
      return true;
    } catch (e) {
      if (e.code === 'EEXIST') return false;
      throw e;
    }
  } finally {
    await rm(tmp, { force: true });
  }
}

/** Saves a value as `<n>.json` in `dir`, at the first free number from `n` on. A file is never replaced. Gives the number used. */
export async function saveNext(dir, n, value) {
  for (let at = n; ; at++) {
    if (await createJson(join(dir, `${at}.json`), typeof value === 'function' ? value(at) : value)) return at;
  }
}

// The one reader of the board's files in data/<project>/. What it can't read is never dropped: it gets one line, which the
// page and `status` show. The place that reads says what a file must have (`check`) and writes that line (`line`).

/**
 * Every folder in data/<project>/ whose JSON files the board reads here when it answers for a project; `*` is a folder of
 * any name. A new folder goes in this list: test/unread-files.test.mjs walks it and puts a broken file in each.
 */
export const DATA_FOLDERS = ['answers/*', 'auto-merge', 'baseline-answers', 'choice-answers/*', 'choices', 'fixes', 'ideas', 'no-review', 'own-tickets', 'plans/*', 'prototype/asks', 'ready', 'requests', 'review-answers/*', 'reviews', 'reviews/found', 'test-points', 'tests', 'ticks/*', 'waits'];

const NUMBERED = /^\d+\.json$/;
const cannot = (e) => `can’t be opened (${e.code})`;
/** A folder as a line names it: from data/ on. */
const fromData = (dir) => {
  const path = dir.replaceAll('\\', '/');
  return path.slice(path.lastIndexOf('/data/') + 1);
};

/** What is in a folder; nothing when it is not there. `strict` throws on a folder that can't be opened, otherwise it gets a line. */
async function entriesOf(dir, { unread = [], strict = false, folderLine = (code) => `The board can’t read the folder ${fromData(dir)} (${code}).` } = {}) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    if (strict || !e.code) throw e;
    unread.push(folderLine(e.code));
    return [];
  }
}

/** The names of the folders in a folder. */
export const readFolders = async (dir, options) => (await entriesOf(dir, options)).filter((e) => !e.isFile()).map((e) => e.name);

/**
 * One JSON file: its value, undefined when there is none, and null when it can't be read. Then `unread` gets
 * `line(name, why)`; `check(value, name)` gives why a file that is JSON will not do, or nothing.
 */
export async function readJsonFile(file, { check = () => null, line = (name, why) => `The board can’t read ${fromData(file)}: it ${why}.`, unread = [] } = {}) {
  const name = basename(file);
  const no = (why) => {
    unread.push(line(name, why));
    return null;
  };
  let value;
  try {
    value = JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return undefined;
    if (e instanceof SyntaxError) return no(`is not valid JSON: ${e.message}`);
    if (!e.code) throw e;
    return no(cannot(e));
  }
  const why = check(value, name) ?? (value === null ? 'holds nothing' : null);
  return why ? no(why) : value;
}

/**
 * The JSON files of a folder as [{ name, value }]. `match` picks the names. What can't be read is left out and named in
 * `unread`, one line each (`check` and `line` as in `readJsonFile`). A folder that is not there holds nothing.
 */
export async function readJsonDir(dir, { match = NUMBERED, check, line, unread = [], strict, folderLine, together = 1 } = {}) {
  const names = (await entriesOf(dir, { unread, strict, folderLine })).map((e) => e.name).filter((n) => match.test(n)).sort();
  const found = [];
  // One after another, or a few `together` for who is in a hurry: opening a large folder at once runs out of file handles,
  // and then a whole file reads as broken. The lines stay in the order of the files.
  for (let i = 0; i < names.length; i += together) {
    const read = await Promise.all(
      names.slice(i, i + together).map(async (name) => {
        const lines = [];
        return { name, value: await readJsonFile(join(dir, name), { check, line, unread: lines }), lines };
      }),
    );
    for (const { name, value, lines } of read) {
      unread.push(...lines);
      if (value != null) found.push({ name, value });
    }
  }
  return found;
}
