// "Extra review" (AB-261): every sensitive or large ticket that the board merged by itself. It comes from the files of
// those merges alone (`readMerges` in src/auto.mjs), so a ticket that GitHub no longer gives is on it too. Nothing waits
// for a tick.
import { readMerges } from './auto.mjs';
import { readTicks } from './ticks.mjs';

/** The kind the ticks of this list are kept under (src/ticks.mjs). */
export const KIND = 'review';

/** One row, and so one tick, per ticket of one pull request. */
export const rowName = (pr, ticket) => `${Number(pr)}-${Number(ticket)}`;

// A ticket's reason comes without its last full stop (`ticketSays`): each is made a sentence before they stand together.
const sentence = (x) => `${x.trim().charAt(0).toUpperCase()}${x.trim().slice(1)}${/[.!?]$/.test(x.trim()) ? '' : '.'}`;
const why = (t) => [t.sensitive === true && t.sensitiveWhy, t.large === true && t.largeWhy].filter((x) => typeof x === 'string' && x.trim()).map(sentence).join(' ');

/**
 * The list, newest first. `merges`, `broken` are what `readMerges` gave, `ticks` those of `readTicks` for `KIND`.
 * `unread` counts the pull requests of which a file of a merge can't be read: the list may miss their tickets.
 */
export function extraReview({ merges = {}, broken = new Set(), ticks = new Map() } = {}) {
  const rows = new Map();
  // Only what the board merged itself: not what it tried and GitHub refused, and not what you merged.
  for (const m of Object.values(merges).flat().filter((x) => x.result === 'merged')) {
    for (const t of m.tickets ?? []) {
      if (!Number.isInteger(t.number) || (t.sensitive !== true && t.large !== true)) continue;
      const name = rowName(m.pr, t.number);
      rows.set(name, {
        name, pr: m.pr, number: t.number, key: t.key ?? null, title: t.name ?? null,
        sensitive: t.sensitive === true, large: t.large === true, why: why(t),
        position: m.position, securityReport: m.securityReport === true, specialist: m.specialist,
        mergedAt: m.doneAt ?? m.at,
        tickedAt: ticks.get(name)?.at ?? null,
      });
    }
  }
  const list = [...rows.values()].sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt) || b.number - a.number);
  return { rows: list, unread: broken.size };
}

/**
 * The list of one project from its files. `notices` are the ticks that can't be read; the files of the merges that can't
 * be read are named by who reads them for auto-merge. `failed`: the folder of the merges can't be opened.
 */
export async function readExtraReview(root, id) {
  const { ticks, notices } = await readTicks(root, id, KIND);
  try {
    return { ...extraReview({ ...(await readMerges(root, id)), ticks }), notices };
  } catch (e) {
    if (!e.code) throw e;
    return { rows: [], unread: 0, failed: true, notices };
  }
}
