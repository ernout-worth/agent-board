// Fix requests on disk: data/<project>/fixes/<pr>.json. The last one only; `rounds.mjs` keeps a copy of each.
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { dropFix, keepFix } from './rounds.mjs';
import { readJsonDir, saveJson } from './store.mjs';

const dirOf = (root, id) => join(root, 'data', id, 'fixes');

export async function readFixes(root, id) {
  const dir = dirOf(root, id);
  const fixes = {};
  for (const { value: fix } of await readJsonDir(dir)) if (fix?.pr) fixes[fix.pr] = fix;
  return fixes;
}

/**
 * The pull requests whose request is on disk and can't be read. `readFixes` leaves them out, so auto-fix asks here:
 * what looks like no request would be written over.
 */
export async function brokenFixes(root, id) {
  const dir = dirOf(root, id);
  const names = (await readdir(dir).catch(() => [])).filter((n) => /^\d+\.json$/.test(n));
  const good = new Set((await readJsonDir(dir)).flatMap(({ name, value }) => (value?.pr ? [name] : [])));
  return names.filter((n) => !good.has(n)).map((n) => Number.parseInt(n, 10));
}

export async function writeFix(root, id, fix) {
  const file = join(dirOf(root, id), `${Number(fix.pr)}.json`);
  await mkdir(dirOf(root, id), { recursive: true });
  // The request this one replaces. One that was never sent never reaches the coder, so its copy goes.
  const replaced = await readFile(file, 'utf8').then(JSON.parse).catch((e) => {
    if (e.code !== 'ENOENT') console.error(`The board could not read the earlier fix request in ${file}: ${e.message}`);
    return null;
  });
  await saveJson(file, fix);
  // The request stands also when its copy can't be made: the server tries again when it reads it, and says so on the page.
  const said = (e) => console.error(`The board could not keep a copy of the fix request for PR #${fix.pr}: ${e.message}`);
  const late = replaced && replaced.requestedAt !== fix.requestedAt ? await dropFix(root, id, replaced).catch(said) : false;
  await keepFix(root, id, fix, late).catch(said);
}

export async function removeFix(root, id, pr) {
  const file = join(dirOf(root, id), `${Number(pr)}.json`);
  // Withdrawing works also when the request or its copy can't be read; the window the board runs in says why.
  try {
    await dropFix(root, id, JSON.parse(await readFile(file, 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT') console.error(`The board could not remove the copy of the fix request in ${file}: ${e.message}`);
  }
  await rm(file, { force: true });
}
