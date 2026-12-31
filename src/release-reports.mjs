// How far a release is, as the project reports it with GitHub deployments (AB-312). Pure functions: what they read they
// get from outside, and nothing here asks or writes anything. Never "done" on a guess.
import { safeUrl } from '../public/markdown.js';
import { builtFrom } from './releases.mjs';

/** How long a release takes at most, in minutes, when the project names no time. */
export const TAKES = 30;
const LONGEST = 720;
/** While no release is going on, GitHub is asked at most this often. */
export const SLOW = 10 * 60_000;

/** An indented `- reports: …` or `- takes: …` under an environment, as [name, value], or null for any other line. */
export function reportLine(line) {
  const m = String(line).replace(/`/g, '').match(/^\s+[-*+] +(reports|takes) *:(.*)$/i);
  return m ? [m[1].toLowerCase(), m[2].trim().toLowerCase()] : null;
}

/** The one value that lines of the same name give: none, or lines that differ, give null. */
const one = (values) => (new Set(values).size === 1 ? [...values][0] : null);

/**
 * What the values of those lines mean: { reports, takes, takesNamed }. Only `deployments` makes the board ask. `takes`
 * is whole minutes, 1 to 720; with anything else the board counts 30 and `takesNamed` is false.
 */
export function reportingOf(lines) {
  const values = (name) => lines.filter(([n]) => n === name).map(([, v]) => v);
  const minutes = Number(/^(\d{1,3}) +minutes?$/.exec(one(values('takes')) ?? '')?.[1]);
  const named = minutes >= 1 && minutes <= LONGEST;
  return { reports: one(values('reports')) === 'deployments', takes: named ? minutes : TAKES, takesNamed: named };
}

/** The environments the board asks about: only where trying things out, and only where the project says it reports. */
export const reportingEnvironments = (environments) => environments.filter((e) => e.reports && (e.kind === 'test' || e.kind === 'sandbox'));

/** The states of a deployment status that GitHub has, without INACTIVE: that one is GitHub's own and says nothing of how a release went. */
const MEANING = { SUCCESS: 'done', FAILURE: 'failed', ERROR: 'failed', IN_PROGRESS: 'going', QUEUED: 'waiting', PENDING: 'waiting', WAITING: 'waiting' };
/** Of two words at the same moment: an end goes before "going on", and a failure before a success. */
const WEIGHT = { waiting: 0, going: 1, unknown: 2, done: 3, failed: 4 };
const meaningOf = (state) => (Object.hasOwn(MEANING, state) ? MEANING[state] : 'unknown');

/** The statuses that count, oldest first, by their time: the order of GitHub's answer says nothing. */
const wordsOf = (deployment) =>
  (deployment.statuses?.nodes ?? [])
    .filter((s) => s && s.state !== 'INACTIVE')
    .map((s) => ({ ...s, meaning: meaningOf(s.state), time: Date.parse(s.createdAt) || 0 }))
    .sort((a, b) => a.time - b.time || WEIGHT[a.meaning] - WEIGHT[b.meaning]);

/** A web address that is one address, or null. */
const webAddress = (url) => (safeUrl(url) && !/\s/.test(url) ? url : null);

/**
 * What one deployment says: { id, commit, state, since, lastWord, began, tookMinutes, quiet, description, logUrl }.
 * `state` is `waiting`, `going`, `done`, `failed` or `unknown`. `quiet`: waiting or going on, and nothing new for longer
 * than `takes` minutes at `at`, the moment this was read. It stays waiting or going on: quiet is never done and never failed.
 */
export function releaseOf(deployment, { takes = TAKES, at }) {
  const words = wordsOf(deployment);
  const last = words.at(-1);
  // Only INACTIVE: the word it had is no longer among the last ten, so it is not known. No status at all: it waits to begin.
  const state = last?.meaning ?? ((deployment.statuses?.nodes ?? []).length ? 'unknown' : 'waiting');
  // Since when it says this: the first of the last words that mean the same.
  let first = words.length - 1;
  while (first > 0 && words[first - 1].meaning === state) first--;
  const began = words.find((w) => w.meaning === 'going')?.createdAt ?? null;
  const lastWord = last?.createdAt ?? deployment.createdAt;
  const took = state === 'done' && began ? Math.round((Date.parse(words[first].createdAt) - Date.parse(began)) / 60_000) : null;
  return {
    id: deployment.databaseId,
    commit: deployment.commitOid,
    state,
    since: words[first]?.createdAt ?? deployment.createdAt,
    lastWord,
    spoke: Boolean(last),
    began,
    tookMinutes: took,
    quiet: (state === 'waiting' || state === 'going') && at - Date.parse(lastWord) > takes * 60_000,
    description: last?.description || deployment.description || null,
    logUrl: words.map((w) => webAddress(w.logUrl)).findLast(Boolean) ?? null,
  };
}

/** Newest first, by the time each was made. */
const newestFirst = (deployments) => [...(deployments ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

/** The release that counts, the one the card shows: the newest, or null when the project made none. */
export const currentRelease = (deployments) => newestFirst(deployments)[0] ?? null;

/** The last release before this one that was done, or null. One that GitHub made inactive since stays done. */
export const doneBefore = (deployments, release) => {
  const all = newestFirst(deployments);
  return all.slice(all.indexOf(release) + 1).find((d) => wordsOf(d).at(-1)?.meaning === 'done') ?? null;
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

/** The newest release of exactly this build (a row of kind `build`), or null: another build gets no word of it. */
export const releaseOfBuild = (deployments, row, prs) => newestFirst(deployments).find((d) => sameCommit(countedCommit(d.commitOid, prs), row.built)) ?? null;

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
