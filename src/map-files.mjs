// A map can be in more than one file: docs/map.md, and one small file per ticket in docs/map/. This puts them
// together into the one text that parseMap reads (public/map.js), and reads them from disk.
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { PIECE_FOLDER, PIECE_MARK } from '../public/map.js';

const isPiece = (name) => /\.md$/i.test(name);

/** The order of the pieces: by name, with numbers read as numbers (AB-9 before AB-10). Never the order they were listed in. */
const byName = (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }) || (a.name < b.name ? -1 : 1);

/** docs/map.md and the pieces ([{ name, text }]) as one text, with a marker line before each piece. No pieces: the text as it is. */
export function joinMap(main, pieces = []) {
  if (!pieces.length) return main;
  const clean = (text) => text.replaceAll(PIECE_MARK, '');
  return [clean(main), ...[...pieces].sort(byName).map((p) => `${PIECE_MARK}${PIECE_FOLDER}/${p.name}\n${clean(p.text)}`)].join('\n');
}

/** The part of a GitHub question that asks for every piece at once. */
export const FOLDER_QUERY = `mapFolder:object(expression:"HEAD:${PIECE_FOLDER}"){... on Tree{entries{name type object{... on Blob{oid isBinary isTruncated text}}}}}`;

const unread = (what, why) => new Error(`Couldn’t read ${what} on GitHub: ${why}`);

/** The pieces in the answer to FOLDER_QUERY, or none without the folder. Throws when one of them is not there whole: never half a map. */
export function piecesOf(folder) {
  return (folder?.entries ?? [])
    .filter((e) => e.type === 'blob' && isPiece(e.name))
    .map(({ name, object }) => {
      if (object?.text == null || object.isBinary || object.isTruncated) throw unread(`${PIECE_FOLDER}/${name}`, 'it is too large, or is not text.');
      return { name, text: object.text, version: object.oid };
    });
}

/** The map of docs/map.md ({ url, text, version }) with its pieces. `folder` says there are some; `version` changes when any piece does. */
export function withPieces(map, pieces) {
  if (!pieces.length) return map;
  const version = createHash('sha1').update([map.version, ...[...pieces].sort(byName).flatMap((p) => [p.name, p.version])].join('\n')).digest('hex');
  return { ...map, text: joinMap(map.text, pieces), version, folder: true };
}

/** The map at `file` on this computer. A file called map.md takes the pieces in the folder map/ next to it along. */
export async function readMapFiles(file) {
  const main = await readFile(file, 'utf8');
  if (basename(file) !== 'map.md') return main;
  const folder = join(dirname(file), 'map');
  const names = await readdir(folder).catch((e) => {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return [];
    throw e;
  });
  const pieces = await Promise.all(names.filter(isPiece).map(async (name) => {
    const path = join(folder, name);
    return (await stat(path)).isFile() ? { name, text: await readFile(path, 'utf8') } : null;
  }));
  return joinMap(main, pieces.filter(Boolean));
}
