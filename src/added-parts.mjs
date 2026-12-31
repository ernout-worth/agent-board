// The parts a pull request adds to the map (AB-300): a report may name one, although the map on the main branch does not
// have it yet. Text in, names out: who asks GitHub for the text is elsewhere.
import { MAIN_FILE, PIECE_FOLDER, parseMap } from '../public/map.js';

/** Whether one of the changed paths is of the map: docs/map.md or a piece in docs/map/. Only then is the map asked for. */
export const changesMap = (paths) => paths.some((p) => p === MAIN_FILE || (p.startsWith(`${PIECE_FOLDER}/`) && p.endsWith('.md')));

// A part outside the product is no answer for `part`.
const namesOf = (text) => parseMap(text).parts.filter((p) => !p.outside).map((p) => p.name);

/**
 * The names that `reviewed`, the text of the map at the reviewed commit, has and `before` has not. `before` is the map
 * the branch started from (the merge base): against the main branch as it is now, a part that main renamed or removed
 * meanwhile would count as added. Both are the whole map, with its pieces.
 */
export function addedParts(before, reviewed) {
  const had = new Set(namesOf(before));
  return [...new Set(namesOf(reviewed))].filter((name) => !had.has(name));
}
