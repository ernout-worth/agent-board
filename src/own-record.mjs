// The board's own record of what a file held when the board itself saved it (AB-330). It stands in the user's own folder,
// outside the folder of the board, one file per copy of the board, per project and per kind of record. It holds a
// fingerprint and the time, and no name and no path. Only the server writes it: no command does.
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { saveJson } from './store.mjs';

/** Another folder for the records, for the tests. */
export const RECORD_ENV = 'AGENT_BOARD_OWN_RECORD';
export const recordDir = (env = process.env) => env[RECORD_ENV] || join(homedir(), '.agent-board');

const hash = (text) => createHash('sha256').update(text).digest('hex');

/** The records of the copy of the board in `root`. `id` is a project, `kind` what is recorded, `text` what a file holds. */
export function ownRecord(root, dir = recordDir()) {
  const at = async (id, kind) => {
    // The real path: the same folder by another road is the same copy.
    const copy = await realpath(root);
    const folder = join(dir, hash(copy));
    return { folder, file: join(folder, `${hash(`${id}\0${kind}`)}.json`), print: (text) => hash([copy, id, kind, text].join('\0')) };
  };
  return {
    async keep(id, kind, text) {
      const { folder, file, print } = await at(id, kind);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await saveJson(file, { fingerprint: print(text), at: new Date().toISOString() });
    },
    async forget(id, kind) {
      await rm((await at(id, kind)).file, { force: true });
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
