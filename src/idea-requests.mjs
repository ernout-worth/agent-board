// New ideas the lead has not sorted yet, on disk: data/<project>/ideas/<issue number>.json
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readJsonDir, saveJson } from './store.mjs';

const dirOf = (root, id) => join(root, 'data', id, 'ideas');

export async function readIdeaRequests(root, id, unread = []) {
  const line = (name, why) => `The new idea ${name} ${why}, so the lead does not get it.`;
  const found = await readJsonDir(dirOf(root, id), { check: (i) => (i?.number ? null : 'has no number'), line, unread });
  return Object.fromEntries(found.map(({ value }) => [value.number, value]));
}

export async function writeIdeaRequest(root, id, { number, title, url }) {
  const file = join(dirOf(root, id), `${Number(number)}.json`);
  await mkdir(dirOf(root, id), { recursive: true });
  await saveJson(file, { number: Number(number), title, url, requestedAt: new Date().toISOString(), status: 'new' });
}

/** Sets the status of one request ("sent" or "outdated"). Gives false when there is no such request. */
export async function markIdeaRequest(root, id, number, status) {
  const idea = (await readIdeaRequests(root, id))[Number(number)];
  if (!idea) return false;
  const file = join(dirOf(root, id), `${Number(number)}.json`);
  await saveJson(file, { ...idea, status, ...(status === 'sent' ? { sentAt: new Date().toISOString() } : {}) });
  return true;
}
