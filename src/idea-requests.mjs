// New ideas the lead has not sorted yet, on disk: data/<project>/ideas/<issue number>.json
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dirOf = (root, id) => join(root, 'data', id, 'ideas');

export async function readIdeaRequests(root, id) {
  const dir = dirOf(root, id);
  const found = {};
  for (const name of (await readdir(dir).catch(() => [])).filter((n) => /^\d+\.json$/.test(n))) {
    const idea = await readFile(join(dir, name), 'utf8').then(JSON.parse).catch(() => null);
    if (idea?.number) found[idea.number] = idea;
  }
  return found;
}

export async function writeIdeaRequest(root, id, { number, title, url }) {
  const file = join(dirOf(root, id), `${Number(number)}.json`);
  await mkdir(dirOf(root, id), { recursive: true });
  // Written next to it first, so a reader never sees half a file.
  await writeFile(`${file}.tmp`, JSON.stringify({ number: Number(number), title, url, requestedAt: new Date().toISOString(), status: 'new' }, null, 2));
  await rename(`${file}.tmp`, file);
}

/** Sets the status of one request ("sent" or "outdated"). Gives false when there is no such request. */
export async function markIdeaRequest(root, id, number, status) {
  const idea = (await readIdeaRequests(root, id))[Number(number)];
  if (!idea) return false;
  const file = join(dirOf(root, id), `${Number(number)}.json`);
  await writeFile(`${file}.tmp`, JSON.stringify({ ...idea, status, ...(status === 'sent' ? { sentAt: new Date().toISOString() } : {}) }, null, 2));
  await rename(`${file}.tmp`, file);
  return true;
}
