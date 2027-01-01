// How far a release is, as the project reports it with GitHub deployments (AB-312). Pure functions: what they read they
// get from outside, and nothing here asks or writes anything. Never "done" on a guess.
import { safeUrl } from '../public/markdown.js';
import { builtFrom, TAKES, withTickets } from './releases.mjs';

export { TAKES };

/** How many deployments of an environment are read, and how many statuses of each. */
const RELEASES = 5;
const STATUSES = 10;

/**
 * The one question for the environments of `reportingEnvironments`, a part of its own for each. Only a question, never a
 * mutation. Deployments come oldest first, so `last` gives the newest ones. Statuses come newest first, so there it is
 * `first`.
 */
export function releaseReportsQuery(environments) {
  return `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${deploymentParts(environments)}}}`;
}

/** What is asked of a repository for these environments: their deployments, as `d<index>`. */
export function deploymentParts(environments) {
  const said = 'state description createdAt logUrl';
  const part = (e, i) => `d${i}:deployments(environments:[${JSON.stringify(e.name)}],last:${RELEASES}){nodes{databaseId createdAt commitOid description environment statuses(first:${STATUSES}){nodes{${said}}} latestStatus{${said}}}}`;
  return environments.map(part).join(' ');
}

/**
 * The answer on that question, per environment by name. A deployment counts only where its `environment` is exactly that
 * name: that is its latest one, which a status can change, and the filter of the question is not trusted with it.
 */
export const deploymentsOf = (repository, environments) =>
  Object.fromEntries(environments.map((e, i) => [e.name, (repository?.[`d${i}`]?.nodes ?? []).filter((d) => d?.environment === e.name)]));

/** While no release is going on, GitHub is asked at most this often. */
export const SLOW = 10 * 60_000;

/** The environments the board asks about: only where trying things out, and only where the project says it reports. */
export const reportingEnvironments = (environments) => environments.filter((e) => e.reports && (e.kind === 'test' || e.kind === 'sandbox'));

/** The states of a deployment status that GitHub has, without INACTIVE: that one is GitHub's own and says nothing of how a release went. */
const MEANING = { SUCCESS: 'done', FAILURE: 'failed', ERROR: 'failed', IN_PROGRESS: 'going', QUEUED: 'waiting', PENDING: 'waiting', WAITING: 'waiting' };
const meaningOf = (state) => (Object.hasOwn(MEANING, state) ? MEANING[state] : 'unknown');

/**
 * What words of the same second mean together: GitHub gives a time in whole seconds and documents no order, so which one
 * came last is not known. A failure counts. "Done" beside anything else is not known: never done on a guess. Of "going on"
 * and "waiting to begin" it goes on.
 */
function together(meanings) {
  const all = [...new Set(meanings)];
  if (all.length === 1) return all[0];
  if (all.includes('failed')) return 'failed';
  return all.includes('done') || all.includes('unknown') ? 'unknown' : 'going';
}

/** The statuses that count. `latestStatus` is asked as well, so the newest one is there whatever the order of the others. */
const wordsOf = (deployment) =>
  [...(deployment.statuses?.nodes ?? []), deployment.latestStatus].filter((s) => s && s.state !== 'INACTIVE');

/** One entry for each second something was said, oldest first, by time: { at, time, meaning, word }. */
function momentsOf(deployment) {
  const seconds = new Map();
  for (const word of wordsOf(deployment)) {
    const time = Date.parse(word.createdAt) || 0;
    seconds.set(time, [...(seconds.get(time) ?? []), word]);
  }
  return [...seconds]
    .sort(([a], [b]) => a - b)
    .map(([time, words]) => {
      const meaning = together(words.map((w) => meaningOf(w.state)));
      return { at: words[0].createdAt, time, meaning, words, word: words.find((w) => meaningOf(w.state) === meaning) ?? null };
    });
}

/** A web address that is one address, or null. */
const webAddress = (url) => (safeUrl(url) && !/\s/.test(url) ? url : null);

/**
 * What one deployment says: { id, commit, state, since, lastWord, began, tookMinutes, quiet, description, logUrl }.
 * `state` is `waiting`, `going`, `done`, `failed` or `unknown`. `quiet`: waiting or going on, and nothing new for longer
 * than `takes` minutes at `at`, the moment this was read. It stays waiting or going on: quiet is never done and never failed.
 */
export function releaseOf(deployment, { takes = TAKES, at }) {
  const moments = momentsOf(deployment);
  const last = moments.at(-1);
  // Only INACTIVE: the word it had is no longer among the last ten, so it is not known. No status at all: it waits to begin.
  const state = last?.meaning ?? (deployment.latestStatus || deployment.statuses?.nodes?.length ? 'unknown' : 'waiting');
  // Since when it says this: the first of the last moments that mean the same.
  let first = moments.length - 1;
  while (first > 0 && moments[first - 1].meaning === state) first--;
  const words = moments.flatMap((m) => m.words);
  // With the list full there may be older statuses: then the oldest "going on" read is not known to be the first one.
  const cut = (deployment.statuses?.nodes?.length ?? 0) >= STATUSES;
  const began = cut && meaningOf(words[0]?.state) === 'going' ? null : (words.find((w) => meaningOf(w.state) === 'going')?.createdAt ?? null);
  const lastWord = last?.at ?? deployment.createdAt;
  const took = state === 'done' && began ? Math.round((Date.parse(moments[first].at) - Date.parse(began)) / 60_000) : null;
  return {
    id: deployment.databaseId,
    commit: deployment.commitOid,
    state,
    since: (cut && first === 0 ? null : moments[first]?.at) ?? deployment.createdAt,
    lastWord,
    spoke: Boolean(last),
    began,
    tookMinutes: took,
    quiet: (state === 'waiting' || state === 'going') && at - Date.parse(lastWord) > takes * 60_000,
    description: last?.word?.description || deployment.description || null,
    logUrl: words.map((w) => webAddress(w.logUrl)).findLast(Boolean) ?? null,
  };
}

/** Newest first, by the time each was made. GitHub gives whole seconds: then the higher id is the newer one. */
export const newestFirst = (deployments) => [...(deployments ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.databaseId - a.databaseId);

/** The release that counts, the one the card shows: the newest, or null when the project made none. */
export const currentRelease = (deployments) => newestFirst(deployments)[0] ?? null;

/** The last release before this one that was done, or null. One that GitHub made inactive since stays done. */
export const doneBefore = (deployments, release) => {
  const all = newestFirst(deployments);
  return all.slice(all.indexOf(release) + 1).find((d) => momentsOf(d).at(-1)?.meaning === 'done') ?? null;
};

/** The commit a release was made from. Is its commit the merge of a build, then the one that build was `Built from:`. */
export function countedCommit(commitOid, prs = []) {
  const merge = prs.find((p) => p.mergeCommit?.oid === commitOid);
  return (merge && builtFrom(merge.body)) || commitOid;
}

/** The two commits to compare for the tickets that went along with a release, or null when no earlier release was done. */
export function releaseCompare(deployments, release, prs) {
  const before = doneBefore(deployments, release);
  return before ? [countedCommit(before.commitOid, prs), countedCommit(release.commitOid, prs)] : null;
}

const sameCommit = (a, b) => Boolean(a && b) && (a.startsWith(b) || b.startsWith(a));

/**
 * Is it time to ask GitHub again? Always at Refresh, at the first reading and for an environment that was never asked;
 * at every reading while a release waits or goes on and is not quiet; otherwise at most once in ten minutes.
 * `known` is what `afterAsking` kept, `environments` those of `reportingEnvironments`.
 */
export function askAgain({ known, environments, now, refresh = false }) {
  if (!environments.length) return false;
  if (refresh || !known?.askedAt) return true;
  if (environments.some((e) => !Object.hasOwn(known.asked ?? {}, e.name))) return true;
  const going = environments.some((e) => {
    const newest = currentRelease(known.environments[e.name]);
    if (!newest) return false;
    const { state, quiet } = releaseOf(newest, { takes: e.takes, at: known.readAt });
    return (state === 'waiting' || state === 'going') && !quiet;
  });
  return going || now - known.askedAt >= SLOW;
}

/**
 * What is kept after a question: { askedAt, readAt, asked, environments: { <name>: [deployment] }, error }.
 * `answer` is { environments } or, when it could not be read, { error }: then what was known stays, with the time it was
 * read. `asked` names what was asked, so a question that failed is not repeated at every reading.
 */
export function afterAsking(known, names, answer, now) {
  const asked = Object.fromEntries(names.map((n) => [n, true]));
  if (answer.error) return { environments: {}, readAt: null, ...known, askedAt: now, asked, error: answer.error };
  return { askedAt: now, readAt: now, asked, environments: answer.environments, error: null };
}

/**
 * What the card of one environment needs: { release, commit, compare, readAt, error, takes, takesNamed }, or null when
 * the project does not report there. `release` is null when it made none, or when nothing was ever read (`readAt` null).
 */
export function environmentReport(env, known, prs = []) {
  if (!reportingEnvironments([env]).length || !known) return null;
  const deployments = known.environments?.[env.name] ?? [];
  const newest = currentRelease(deployments);
  return {
    // Judged at the moment it was read: a board that cannot read does not know that nothing more was said.
    release: newest ? releaseOf(newest, { takes: env.takes, at: known.readAt }) : null,
    commit: newest ? countedCommit(newest.commitOid, prs) : null,
    compare: newest ? releaseCompare(deployments, newest, prs) : null,
    readAt: known.readAt,
    error: known.error,
    takes: env.takes,
    takesNamed: env.takesNamed,
  };
}

/** The commits to compare for the tickets of the release that counts, for each environment that has two: [name, from, to]. */
export const reportCompares = (known, environments, prs) =>
  environments.flatMap((e) => {
    const deployments = known.environments?.[e.name] ?? [];
    const newest = currentRelease(deployments);
    const pair = newest && releaseCompare(deployments, newest, prs);
    return pair ? [[e.name, ...pair]] : [];
  });

/** The tickets among the commits of a compare, as `withTickets` gives them for what is in no build yet. */
export function ticketsAlong(env, compare, board) {
  if (!compare) return { failed: true };
  // The release goes back to an earlier commit: nothing new goes along.
  if (compare.status === 'behind') return { back: true };
  const pending = { result: { shas: compare.shas, more: compare.total > compare.shas.length } };
  return withTickets({ environments: [{ name: env.name, rows: [], pending }] }, board).environments[0].pending;
}

/** Each build the project reported on gets `said`. A build merged twice from one commit: the newest row, unless the release names its merge. */
function said(rows, env, known, prs) {
  const builds = rows.filter((r) => r.kind === 'build');
  const word = new Map();
  for (const deployment of newestFirst(known.environments?.[env.name])) {
    const built = countedCommit(deployment.commitOid, prs);
    const row = builds.find((r) => r.commit === deployment.commitOid) ?? builds.find((r) => sameCommit(r.built, built));
    if (row && !word.has(row)) word.set(row, releaseOf(deployment, { takes: env.takes, at: known.readAt }));
  }
  return rows.map((row) => (word.has(row) ? { ...row, said: word.get(row) } : row));
}

/**
 * The releases for the page with what the project reported: an environment that reports gets `report` (with `along`, the
 * tickets that went along, or null without an earlier release) and `said` on the builds. `rel` is what `withTickets` gave,
 * `known` what was kept with its `compares`. `unread`: why the last reading of GitHub failed as a whole, when it did, so
 * the card says that what it shows is old. An environment that does not report stays as it is.
 */
export function withReports(rel, kept, { cards, epics, prs, unread = null }) {
  if (!rel?.environments || !kept) return rel;
  const known = unread ? { ...kept, error: kept.error ?? unread } : kept;
  return {
    ...rel,
    environments: rel.environments.map((env) => {
      const report = environmentReport(env, known, prs);
      if (!report) return env;
      const along = report.compare ? ticketsAlong(env, known.compares?.[env.name]?.result ?? null, { cards, epics, prs }) : null;
      return { ...env, rows: said(env.rows, env, known, prs), report: { ...report, along } };
    }),
  };
}
