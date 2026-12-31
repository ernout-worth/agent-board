// The version of the board: one short mark from the content of the code it runs on. A page that is still open compares it
// with the mark it started with (public/version.js).
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const CODE = ['server.mjs', 'src', 'public'];

/** The files under `path`, in a fixed order. Hidden files are left out: the computer writes those itself. */
async function filesOf(root, path, isFolder) {
  if (!isFolder) return [path];
  const entries = (await readdir(join(root, path), { withFileTypes: true })).filter((e) => !e.name.startsWith('.'));
  const found = await Promise.all(entries.map((e) => filesOf(root, `${path}/${e.name}`, e.isDirectory())));
  return found.flat().sort();
}

/** The mark of the code in `root`, or null when a file of it can't be read. `code`: the files and folders it is of. */
export async function markOf(root, code = CODE) {
  try {
    const hash = createHash('sha256');
    for (const top of code) {
      for (const file of await filesOf(root, top, !top.endsWith('.mjs'))) {
        const content = await readFile(join(root, file));
        hash.update(`${file}\0${content.length}\0`).update(content);
      }
    }
    return hash.digest('hex').slice(0, 12);
  } catch (e) {
    if (!e.code) throw e;
    return null;
  }
}

/**
 * Reads the mark once, now. What it gives back says which headers an answer gets: that mark, and whether the files on disk
 * give another one by now. The disk is looked at no more often than `every`. Without a mark there are no headers.
 */
export async function boardVersion(root, { now = Date.now, every = 60_000 } = {}) {
  const start = await markOf(root);
  let lookedAt = now();
  // The look itself is kept, so an answer that comes during a look waits for it and says the same.
  let changed = false;
  return async () => {
    if (!start) return {};
    if (now() - lookedAt >= every) {
      lookedAt = now();
      changed = markOf(root).then((disk) => disk !== null && disk !== start);
    }
    return { 'x-board-version': start, ...((await changed) && { 'x-board-restart': '1' }) };
  };
}
