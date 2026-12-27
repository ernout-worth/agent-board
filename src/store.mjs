// The one way the board keeps JSON files on this computer (data/ and config.json). Nothing else in src/ writes them.
// Every file is written whole under a temporary name that differs each time and ends in .tmp (git ignores that), then
// put in place, so a reader never sees half a file.
import { randomUUID } from 'node:crypto';
import { link, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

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

/** The JSON files of a folder as [{ name, value }], skipping what is not there, not JSON or can't be read. `match` picks the names. */
export async function readJsonDir(dir, match = /^\d+\.json$/) {
  const found = [];
  for (const name of (await readdir(dir).catch(() => [])).filter((n) => match.test(n))) {
    const value = await readFile(join(dir, name), 'utf8').then(JSON.parse).catch(() => null);
    if (value !== null) found.push({ name, value });
  }
  return found;
}
