// When a release may be asked (AB-314): what holds it, the daily moment, and how far an ask is. Pure functions: what
// they read they get from outside, and nothing here asks, merges or writes anything. In doubt it holds.
import { mainBlock } from './actions.mjs';
import { newestFirst, releaseOf } from './release-reports.mjs';
import { builtFrom, TAKES } from './releases.mjs';

/** Asked and no word of a beginning for this long: not begun. */
export const BEGIN_WAIT = 10 * 60_000;
/** How long tests that still run, and a GitHub that can't be read, are waited for at a daily moment. */
export const PATIENCE = 2 * 60 * 60_000;
/** A first look this long after the moment: the board was not running at the time. */
export const LATE = 5 * 60_000;
/** The reasons that can pass by themselves, so a daily moment waits for them. */
const PASSING = ['running', 'tests-unknown', 'news-unknown'];

/** What the checks of the main branch say: 'pass', 'none' (GitHub runs none), 'fail', 'running' or 'unknown'. */
export function checksOf(main, now) {
  const block = mainBlock(main, now);
  if (block) return { 'main-fails': 'fail', 'main-running': 'running' }[block.id] ?? 'unknown';
  return !main.usual.length && !main.checks.some((c) => c.result !== 'SKIPPED') ? 'none' : 'pass';
}

const builds = (rows) => (rows ?? []).filter((r) => r.kind === 'build');

/**
 * The commit that is out: of the last release that was done, or without reports that of the latest build. Null without
 * one, and then everything is new. Undefined when the deployments were never read, so it can't be told.
 * `deployments` as `deploymentsOf` gives them, `rows` those of the environment.
 */
export function sinceCommit({ reports, deployments, rows, takes = TAKES, now }) {
  if (!reports) return builds(rows)[0]?.built ?? null;
  if (!deployments) return undefined;
  const done = newestFirst(deployments).find((d) => releaseOf(d, { takes, at: now }).state === 'done');
  if (!done) return null;
  const all = builds(rows).find((r) => r.commit === done.commitOid);
  return all?.built ?? done.commitOid;
}

/**
 * Is there something new after `since`: true, false, or null when it can't be told. `compare` is { status, shas, total }
 * from `since` to the head of the default branch, or null. `rows` are those of all environments: a release never makes
 * itself new, so a pull request with `Built from:` doesn't count, and neither does a commit without a pull request that
 * stands under the path of an environment.
 */
export function newsOf({ since, compare, rows = [], prs = [] }) {
  if (since === undefined) return null;
  if (since === null) return true;
  if (!compare) return null;
  if (compare.status === 'behind' || compare.status === 'identical') return false;
  const prOf = new Map(prs.filter((p) => p.mergeCommit?.oid).map((p) => [p.mergeCommit.oid, p]));
  const ownCommits = new Set(rows.filter((r) => r.kind === 'build' || !r.prs.length).map((r) => r.commit));
  const counts = compare.shas.some((sha) => {
    const pr = prOf.get(sha);
    return pr ? !builtFrom(pr.body) : !ownCommits.has(sha);
  });
  if (counts) return true;
  // Cut off: what was not read may be new.
  return compare.total > compare.shas.length ? null : false;
}

/**
 * The ask as far as it got: { stage, release?, row? }. `stage` is null without an ask, 'withdrawn', 'begun' (the project
 * reports a deployment that is newer than the one the ask names), 'merged' (a project without reports), 'asked' or
 * 'not-begun'. No clocks of the project are compared with those of this computer.
 */
export function progressOf(ask, { reports, deployments, rows, now }) {
  if (!ask) return { stage: null };
  if (ask.withdrawn) return { stage: 'withdrawn' };
  if (reports) {
    const newer = newestFirst(deployments).filter((d) => ask.after == null || d.databaseId > ask.after);
    // The first one after the ask is the one that was asked for.
    if (newer.length) return { stage: 'begun', release: newer.at(-1) };
  } else {
    const all = builds(rows);
    const before = all.findIndex((r) => r.commit === ask.build);
    const newer = before < 0 ? all : all.slice(0, before);
    if (newer.length) return { stage: 'merged', row: newer.at(-1) };
  }
  const paused = (ask.pausedMs ?? 0) + (ask.pausedFrom ? now - Date.parse(ask.pausedFrom) : 0);
  return { stage: now - Date.parse(ask.at) - paused >= BEGIN_WAIT ? 'not-begun' : 'asked' };
}

/**
 * Where an environment stands: { progress, going, open, again, stands }. `going`: a release waits or goes on, also one
 * from outside the board. `open`: asked and not begun. `again`: not begun and no reason of the lead, so your click may
 * ask anew. `stands`: 'failed', 'quiet' or 'unknown' when the last one did not get there, else null. `readAt` is when
 * the deployments were read: quiet is judged at that moment.
 */
export function standingOf({ ask, reports, takes = TAKES, deployments, readAt, rows, now }) {
  const progress = progressOf(ask, { reports, deployments, rows, now });
  const newest = reports ? newestFirst(deployments)[0] : null;
  const release = newest ? releaseOf(newest, { takes, at: readAt ?? now }) : null;
  const going = Boolean(release && (release.state === 'going' || release.state === 'waiting') && !release.quiet);
  const open = progress.stage === 'asked' || progress.stage === 'not-begun';
  const stands = !release ? null : release.quiet ? 'quiet' : release.state === 'failed' || release.state === 'unknown' ? release.state : null;
  return { progress, going, open, again: progress.stage === 'not-begun' && !ask.note, stands };
}

/**
 * What holds an ask, or null: the same for the daily moment ('daily'), the button ('you') and the lead ('lead'). With
 * more reasons the first of these counts. `news` is what `newsOf` gave, `checks` what `checksOf` gave.
 */
export function holdOf({ on, paused, standing, news, checks }, by) {
  if (!on) return 'off';
  if (paused) return 'paused';
  if (standing.going || (standing.open && !(by === 'you' && standing.again))) return 'busy';
  if (news === false) return 'nothing';
  if (checks === 'fail') return 'fails';
  if (checks === 'running') return 'running';
  if (checks !== 'pass' && checks !== 'none') return 'tests-unknown';
  if (news !== true) return 'news-unknown';
  if (standing.stands && by !== 'you') return 'stands';
  return null;
}

/** The last time the clock of this computer said `at`, at or before `now`. */
export function lastMoment(at, now) {
  const [hours, minutes] = at.split(':').map(Number);
  const moment = new Date(now);
  moment.setHours(hours, minutes, 0, 0);
  if (moment > now) {
    moment.setDate(moment.getDate() - 1);
    moment.setHours(hours, minutes, 0, 0);
  }
  return moment;
}

/**
 * The daily moment that asks for a look now, or null. Only the last one counts, only once, and only when the switch was
 * on (`changedAt`, of the last change of the switch or its time) and the project played before it. `kept` is what
 * `outcomeOf` gave for the moment before. `expired`: it waited, and the time for that is over.
 */
export function dueMoment({ at, changedAt, pause, kept, now }) {
  const moment = lastMoment(at, now);
  if (!changedAt || moment <= Date.parse(changedAt)) return null;
  if (!pause.paused && pause.changedAt && moment <= Date.parse(pause.changedAt)) return null;
  const same = kept?.moment === moment.toISOString();
  if (same && kept.result !== 'waiting') return null;
  const first = same ? kept.first : new Date(now).toISOString();
  const late = same ? kept.late : now - moment > LATE;
  // A computer that just woke up often has no network yet: then the two hours start at the first look.
  const until = new Date((late ? Date.parse(first) : moment.getTime()) + PATIENCE).toISOString();
  return { moment: moment.toISOString(), first, late, until, expired: same && now >= Date.parse(until), ...(same && { why: kept.why }) };
}

/** What came of a look at a due moment, to keep: `result` is 'asked', 'waiting' (until `until`) or 'held' (with `why`). */
export function outcomeOf(due, hold, now) {
  const { moment, first, late, until, expired } = due;
  const one = { moment, first, late };
  if (expired) return { ...one, result: 'held', why: due.why };
  if (!hold) return { ...one, result: 'asked' };
  return PASSING.includes(hold) && now < Date.parse(until) ? { ...one, result: 'waiting', why: hold, until } : { ...one, result: 'held', why: hold };
}

/** The ask to write down. `deployments` and `rows` are those just read: what comes after them belongs to this ask. */
export function makeAsk({ n, by, now, commit = null, tickets = null, reports, deployments, rows, moment = null, late = false, reason = null }) {
  return {
    n,
    by,
    at: new Date(now).toISOString(),
    commit,
    tickets,
    ...(reports ? { after: Math.max(0, ...(deployments ?? []).map((d) => d.databaseId)) || null } : { build: builds(rows)[0]?.commit ?? null }),
    ...(moment && { moment, ...(late && { late }) }),
    ...(reason && { reason }),
  };
}

/**
 * The ask as it is after a look: the time on pause is added up, so it doesn't count for "not begun", and a switch that is
 * off withdraws an ask that did not begin. The same object when nothing changed.
 */
export function tendedAsk(ask, { on, pause, progress, now }) {
  if (!ask || (progress.stage !== 'asked' && progress.stage !== 'not-begun')) return ask;
  if (!on) return { ...ask, withdrawn: new Date(now).toISOString() };
  if (pause.paused && !ask.pausedFrom) return { ...ask, pausedFrom: new Date(Math.max(Date.parse(ask.at), Date.parse(pause.since ?? '') || now)).toISOString() };
  if (!pause.paused && ask.pausedFrom) {
    const { pausedFrom, ...rest } = ask;
    return { ...rest, pausedMs: (ask.pausedMs ?? 0) + Math.max(0, (Date.parse(pause.changedAt ?? '') || now) - Date.parse(pausedFrom)) };
  }
  return ask;
}
