// When the board says that it is a good moment to compare with the baselines again: a build for production was merged on a
// later day than a baseline was compared. The board reads merges and never whether something runs, so it says no more than
// that. Security and Releases both ask here. Text in, text out.
import { counts, laterDay, localDay } from './baselines-again.js';
import { RUNNING } from './request.js';

/** How many days the advice stays away after "Put aside": it comes back at the first production build after them. */
export const PUT_ASIDE_DAYS = 30;

const sameCommit = (a, b) => a.startsWith(b) || b.startsWith(a);

/**
 * The builds of one environment that stand, newest first. A build that was rolled back is left out: the one that stands then
 * counts with its own day. Rolled back to a commit that was never a build among what was read, nothing older is known.
 */
function standing(rows) {
  const builds = rows.filter((r) => r.kind === 'build');
  const out = [];
  for (let i = 0; i < builds.length; i++) {
    const row = builds[i];
    if (row.status !== 'behind') {
      out.push(row);
      continue;
    }
    const back = builds.findIndex((r, k) => k > i && r.status !== 'behind' && sameCommit(r.built, row.built));
    if (back < 0) break;
    i = back - 1;
  }
  return out;
}

/**
 * The days of the builds for production, of every environment with `kind: production`, newest first: { days, more, on }.
 * `on` names the environment with the newest of them. `more`
 * says that GitHub has commits the board did not read. Null when the builds could not be read: then nothing is known.
 */
export function productionBuilds(releases) {
  if (releases?.error) return null;
  const production = (releases?.environments ?? []).filter((e) => e.kind === 'production');
  if (production.some((e) => e.error)) return null;
  const built = production.flatMap((e) => standing(e.rows).map((r) => ({ day: localDay(r.at), on: e.name }))).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return { days: built.map((x) => x.day), more: production.some((e) => e.more), on: built[0]?.on ?? null };
}

const covers = (request, list) => request.lists?.some((l) => l.name === list.name && l.edition === list.edition) ?? (request.baseline === list.name && request.edition === list.edition);

/**
 * What both screens say about the builds, for the baselines of a comparison (`lists`, as `parseBaselines` gives them):
 * - `builds`: as `productionBuilds`; `since` gives per baseline that counts and was compared how many builds came after it;
 * - `whole`: the running request to compare whole baselines, or null;
 * - `build`: the day of the newest build, `behind` the baselines that were compared before it;
 * - `aside`: { at, until } while the advice is put aside, else null;
 * - `offer`: the baselines the advice is about now, `busy` those of `behind` that a running request holds;
 * - `closed`: the last request for whole baselines ended without a merge, and nothing was compared since.
 * `putAside` is { at, compared } as the board keeps it.
 */
export function adviceOf({ lists = [], releases = null, requests = [], putAside = null }) {
  const builds = productionBuilds(releases);
  const compared = lists.filter((l) => counts(l) && l.compared);
  const since = new Map(builds ? compared.map((l) => [l, builds.days.filter((day) => day > l.compared).length]) : []);
  const behind = compared.filter((l) => since.get(l) > 0);
  const running = (requests ?? []).filter((r) => r.kind === 'check' && RUNNING.includes(r.state));
  const whole = running.filter((r) => r.lists).sort((a, b) => b.n - a.n)[0] ?? null;
  const last = (requests ?? []).filter((r) => r.kind === 'check' && r.lists).sort((a, b) => b.n - a.n)[0];
  const latest = compared.map((l) => l.compared).sort().at(-1) ?? null;
  // A new comparison ends it: then the board knows of a later day than when it was put aside.
  const put = putAside && !(latest > putAside.compared) ? putAside : null;
  const until = put && laterDay(localDay(put.at), 0, PUT_ASIDE_DAYS);
  const aside = until && behind.length && !(builds.days[0] > until) ? { at: put.at, until } : null;
  const busy = behind.filter((l) => running.some((r) => covers(r, l)));
  const offer = whole || aside ? [] : behind.filter((l) => !busy.includes(l));
  return { builds, since, whole, build: builds?.days[0] ?? null, behind, aside, offer, busy, closed: !whole && last?.state === 'closed' && !(latest > localDay(last.at)), compared: latest };
}
