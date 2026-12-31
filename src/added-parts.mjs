// The parts a pull request adds to the map (AB-300): a report may name one, although the map on the main branch does not
// have it yet. This widens what is accepted for "part" and nothing else.
import { MAIN_FILE, PIECE_FOLDER, parseMap } from '../public/map.js';
import { readMapAt, readMergeBase } from './github.mjs';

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

/** How long a question that failed is not asked again, at least: the board reads a project every few seconds. */
export const ASK_AGAIN = 60_000;

/**
 * Asks GitHub which parts a pull request adds: (project, pr) => names. A commit never changes, so each is asked once
 * and kept in memory, also when two readings ask at the same moment. A question that failed gives the same error for a
 * minute, or until a used up limit of GitHub starts again.
 */
export function addedPartsReader({ base = readMergeBase, map = readMapAt, now = Date.now, keep = 200 } = {}) {
  const known = new Map(); // repository and commit -> { names }, { asking } or { error, until }
  const ask = async ({ repo, account }, pr) => {
    const from = await base(repo, pr.baseRefName, pr.headSha, account);
    return addedParts(await map(repo, from, account), await map(repo, pr.headSha, account));
  };
  return async (project, pr) => {
    const key = `${project.repo}|${pr.headSha}`.toLowerCase();
    const had = known.get(key);
    if (had?.names) return had.names;
    if (had?.asking) return had.asking;
    if (had && now() < had.until) throw had.error;
    const asking = ask(project, pr).then(
      (names) => {
        known.set(key, { names });
        return names;
      },
      (error) => {
        known.set(key, { error, until: Math.max(now() + ASK_AGAIN, error.limitUntil ?? 0) });
        throw error;
      },
    );
    known.delete(key);
    if (known.size >= keep) known.delete(known.keys().next().value);
    known.set(key, { asking });
    return asking;
  };
}

export const readAddedParts = addedPartsReader();

/**
 * The names "part" may have in the report on one pull request. `parts` are those of the map on the main branch
 * (`partNames`). GitHub is asked only when the report names none of them and the pull request can have changed the map.
 * Throws with `partsUnread` when the map could not be read at the reviewed commit.
 */
export async function partsFor({ project, pr, report, parts, read = readAddedParts }) {
  const part = report?.part;
  // No list: any name is right, or the map of the main branch could not be read at all.
  if (!parts?.length || typeof part !== 'string' || !part.trim() || parts.includes(part) || !project.repo) return parts;
  // A list of files that is cut off says nothing about what is not in it.
  if (pr.filesComplete && !changesMap(pr.files)) return parts;
  try {
    return [...parts, ...(await read(project, pr))];
  } catch (e) {
    const why = `"part" is not on the map of the main branch, and the map of this pull request could not be read: ${e.message}`;
    throw Object.assign(new Error(why), { partsUnread: true });
  }
}
