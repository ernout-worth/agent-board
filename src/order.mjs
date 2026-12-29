// The order you once gave the accepted reports by hand: data/<project>/feedback-order.json, a list of numbers. Your stars
// are the order now (src/stars.mjs); this list is only read, to keep rows with the same stars as they were.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const fileOf = (root, id) => join(root, 'data', id, 'feedback-order.json');

export async function readOrder(root, id) {
  const list = await readFile(fileOf(root, id), 'utf8').then(JSON.parse).catch(() => []);
  return Array.isArray(list) ? list.filter((n) => Number.isInteger(n)) : [];
}
