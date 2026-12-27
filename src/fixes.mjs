// Fix requests on disk: data/<project>/fixes/<pr>.json
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { readJsonDir, saveJson } from './store.mjs';

const dirOf = (root, id) => join(root, 'data', id, 'fixes');

export async function readFixes(root, id) {
  const dir = dirOf(root, id);
  const fixes = {};
  for (const { value: fix } of await readJsonDir(dir)) if (fix?.pr) fixes[fix.pr] = fix;
  return fixes;
}

export async function writeFix(root, id, fix) {
  const file = join(dirOf(root, id), `${Number(fix.pr)}.json`);
  await mkdir(dirOf(root, id), { recursive: true });
  await saveJson(file, fix);
}

export const removeFix = (root, id, pr) => rm(join(dirOf(root, id), `${Number(pr)}.json`), { force: true });
