// The order of the accepted reports, on this computer only: data/<project>/feedback-order.json, a list of numbers.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { saveJson } from './store.mjs';

const fileOf = (root, id) => join(root, 'data', id, 'feedback-order.json');

export async function readOrder(root, id) {
  const list = await readFile(fileOf(root, id), 'utf8').then(JSON.parse).catch(() => []);
  return Array.isArray(list) ? list.filter((n) => Number.isInteger(n)) : [];
}

export async function writeOrder(root, id, order) {
  const file = fileOf(root, id);
  await mkdir(join(root, 'data', id), { recursive: true });
  await saveJson(file, order, { indent: 0 });
}
