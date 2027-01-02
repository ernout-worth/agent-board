// The board's own record of what a file held when the board itself saved it (AB-330). It stands in the user's own folder,
// outside the folder of the board: a folder per copy of the board, in it one per kind of record, in that a file per project. It holds a
// fingerprint and the time, or a number that only goes up (AB-315), and no name and no path. Only the server writes it: no
// command does.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { saveJson } from './store.mjs';

/** Another folder for the records, for the tests. */
export const RECORD_ENV = 'AGENT_BOARD_OWN_RECORD';
export const recordDir = (env = process.env) => env[RECORD_ENV] || join(homedir(), '.agent-board');

const hash = (text) => createHash('sha256').update(text).digest('hex');

const fileName = (id, kind) => `${hash(`${id}\0${kind}`)}.json`;

/** The records of the copy of the board in `root`. `id` is a project, `kind` what is recorded, `text` what a file holds. */
export function ownRecord(root, dir = recordDir()) {
  const at = async (id, kind) => {
    // The real path: the same folder by another road is the same copy.
    const copy = await realpath(root);
    const folder = join(dir, hash(copy), kind);
    return { folder, file: join(folder, fileName(id, kind)), print: (text) => hash([copy, id, kind, text].join('\0')) };
  };
  return {
    async keep(id, kind, text) {
      const { folder, file, print } = await at(id, kind);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await saveJson(file, { fingerprint: print(text), at: new Date().toISOString() });
    },
    /** A number the board has to know also when the file it numbers is gone. */
    async keepNumber(id, kind, number) {
      const { folder, file } = await at(id, kind);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await saveJson(file, { number, at: new Date().toISOString() });
    },
    /** The number kept last, or 0. Anything it can’t read is 0. */
    async number(id, kind) {
      const { file } = await at(id, kind);
      try {
        const { number } = Object(JSON.parse(await readFile(file, 'utf8')));
        return Number.isSafeInteger(number) && number > 0 ? number : 0;
      } catch (e) {
        if (!e.code && !(e instanceof SyntaxError)) throw e;
        return 0;
      }
    },
    async forget(id, kind) {
      await rm((await at(id, kind)).file, { force: true });
    },
    /** Takes away the records of this kind of every project that is not in `ids`. */
    async keepOnly(ids, kind) {
      const { folder } = await at('', kind);
      const stay = new Set(ids.map((id) => fileName(id, kind)));
      const names = await readdir(folder).catch((e) => {
        if (e.code === 'ENOENT') return [];
        throw e;
      });
      await Promise.all(names.filter((name) => /^[0-9a-f]{64}\.json$/.test(name) && !stay.has(name)).map((name) => rm(join(folder, name), { force: true })));
    },
    /** Whether the board saved exactly this last. Anything it can't read is no. */
    async holds(id, kind, text) {
      const { file, print } = await at(id, kind);
      try {
        return JSON.parse(await readFile(file, 'utf8'))?.fingerprint === print(text);
      } catch (e) {
        if (!e.code && !(e instanceof SyntaxError)) throw e;
        return false;
      }
    },
  };
}
