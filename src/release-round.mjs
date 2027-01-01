// When a release may be asked (AB-314): what holds it, the daily moment, and how far an ask is. Pure functions: what
// they read they get from outside, and nothing here asks, merges or writes anything. In doubt it holds.
import { isUnder, mainBlock, plainPath } from './actions.mjs';
import { countedCommit, newestFirst, releaseOf } from './release-reports.mjs';
import { builtFrom, TAKES } from './releases.mjs';
import { checksState } from './board.mjs';
import { mayRelease } from './release-switches.mjs';

/** Asked and no word of a beginning for this long: not begun. */
export const BEGIN_WAIT = 10 * 60_000;
/** How long tests that still run, and a GitHub that can't be read, are waited for at a daily moment. */
export const PATIENCE = 2 * 60 * 60_000;
/** A first look this long after the moment: the board was not running at the time. */
export const LATE = 5 * 60_000;
/** A time this far ahead of the clock was written when the clock stood wrong. */
export const FAR_AHEAD = 24 * 60 * 60_000;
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
 * one, and then everything is new. Undefined when what it goes by was never read or could not be (`unread`): that is
 * another answer, and it holds. `deployments` as `deploymentsOf` gives them, `rows` those of the environment, `prs` all
 * pull requests.
 */
export function sinceCommit({ reports, deployments, rows, prs, unread = false, takes = TAKES, now }) {
  if (unread) return undefined;
  if (!reports) return rows ? (builds(rows)[0]?.built ?? null) : undefined;
  if (!deployments || !prs) return undefined;
  const done = newestFirst(deployments).find((d) => releaseOf(d, { takes, at: now }).state === 'done');
  // A release made from the merge of a build counts as what that build was `Built from:`.
  return done ? countedCommit(done.commitOid, prs) : null;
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
export function progressOf(ask, { deployments, rows, now }) {
  if (!ask) return { stage: null };
  // The ask says how it is followed: one made before the document said `reports` names no deployment.
  const reported = ask.after !== undefined;
  const newer = reported
    ? newestFirst(deployments).filter((d) => ask.after === null || d.databaseId > ask.after)
    : builds(rows).filter((r) => r.commit !== ask.build && (!ask.buildAt || Date.parse(r.at) > Date.parse(ask.buildAt)));
  // A withdrawn ask says nothing any more once something came after it.
  if (ask.withdrawn) return { stage: newer.length ? null : 'withdrawn' };
  // The board can’t tell that it made this one (AB-315): nobody acts on it, and it holds no new one.
  if (ask.unproven) return { stage: newer.length ? null : 'unproven' };
  // The first one after the ask is the one that was asked for.
  if (newer.length) return reported ? { stage: 'begun', release: newer.at(-1) } : { stage: 'merged', row: newer.at(-1) };
  const paused = (ask.pausedMs ?? 0) + (ask.pausedFrom ? now - Date.parse(ask.pausedFrom) : 0);
  const waited = now - Date.parse(ask.at) - paused;
  return { stage: waited >= BEGIN_WAIT || waited < -FAR_AHEAD ? 'not-begun' : 'asked' };
}

/**
 * Where an environment stands: { progress, going, open, again, noted, stands }. `noted`: asked, not begun, and the lead wrote down why. `going`: a release waits or goes on, also one
 * from outside the board, also an older one next to a newer one. `open`: asked and not begun. `again`: not begun and no reason of the lead, so your click may
 * ask anew. `stands`: 'failed', 'quiet' or 'unknown' when the last one did not get there, else null. `readAt` is when
 * the deployments were read: quiet is judged at that moment.
 */
export function standingOf({ ask, reports, takes = TAKES, deployments, readAt, rows, now }) {
  const progress = progressOf(ask, { deployments, rows, now });
  const newest = reports ? newestFirst(deployments)[0] : null;
  const release = newest ? releaseOf(newest, { takes, at: readAt ?? now }) : null;
  const going = reports && newestFirst(deployments).some((d) => {
    const one = releaseOf(d, { takes, at: readAt ?? now });
    return (one.state === 'going' || one.state === 'waiting') && !one.quiet;
  });
  const open = progress.stage === 'asked' || progress.stage === 'not-begun';
  const stands = !release ? null : release.quiet ? 'quiet' : release.state === 'failed' || release.state === 'unknown' ? release.state : null;
  return { progress, going, open, again: progress.stage === 'not-begun' && !ask.note, noted: open && Boolean(ask.note), stands };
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
 * The daily moment that asks for a look now, or null. Only the last one counts, never one at or before the one that is
 * kept, and only when the switch was on (`changedAt`, of the last change of the switch or its time) and the project
 * played before it. `kept` is what `outcomeOf` gave for the moment before. `expired`: it waited, and the time for that
 * is over. `reset`: the kept moment lies more than a day ahead, so the clock once stood wrong: it is replaced by the last
 * moment there was, without asking.
 */
export function dueMoment({ at, changedAt, pause, kept, now }) {
  const moment = lastMoment(at, now);
  const stamp = new Date(now).toISOString();
  if (kept && Date.parse(kept.moment) - now > FAR_AHEAD) return { moment: moment.toISOString(), first: stamp, late: false, reset: true };
  const after = (time, one) => Boolean(time) && Date.parse(time) >= Date.parse(one);
  const played = pause.paused ? null : pause.changedAt;
  // One that was waited for and is no longer looked at, after Play or a change of the switch, is over.
  if (kept?.result === 'waiting' && (after(played, kept.moment) || after(changedAt, kept.moment))) return { ...kept, expired: true };
  if (!changedAt || after(changedAt, moment) || after(played, moment)) return null;
  const same = kept?.moment === moment.toISOString();
  if (kept && !same && moment <= Date.parse(kept.moment)) return null;
  if (same && kept.result !== 'waiting') return null;
  const first = same ? kept.first : stamp;
  const late = same ? kept.late : now - moment > LATE;
  // A computer that just woke up often has no network yet: then the two hours start at the first look.
  const until = new Date((late ? Date.parse(first) : moment.getTime()) + PATIENCE).toISOString();
  return { moment: moment.toISOString(), first, late, until, expired: same && now >= Date.parse(until), ...(same && { why: kept.why }) };
}

/** What came of a look at a due moment, to keep: `result` is 'asked', 'waiting' (until `until`) or 'held' (with `why`). */
export function outcomeOf(due, hold, now) {
  const { moment, first, late, until, expired, reset } = due;
  const one = { moment, first, late };
  if (reset) return { ...one, result: 'held', why: 'clock' };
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
    ...(reports && { after: Math.max(0, ...(deployments ?? []).map((d) => d.databaseId)) || null }),
    // The latest build at the ask, also with reports (AB-315): one merged since is this release already. The time is
    // GitHub's own, so it is only compared with that of other builds.
    build: builds(rows)[0]?.commit ?? null,
    buildAt: builds(rows)[0]?.at ?? null,
    ...(moment && { moment, ...(late && { late }) }),
    ...(reason && { reason }),
  };
}

/**
 * The ask as it is after a look: the time on pause is added up, so it doesn't count for "not begun". An ask that did not
 * begin is withdrawn when the switch (`sw`, { on, since }) is off, or went off and on again after it. The same object
 * when nothing changed.
 */
export function tendedAsk(ask, { sw, pause, progress, now }) {
  if (!ask || (progress.stage !== 'asked' && progress.stage !== 'not-begun')) return ask;
  if (!sw.on || Date.parse(ask.at) < Date.parse(sw.since)) return { ...ask, withdrawn: new Date(now).toISOString() };
  if (pause.paused && !ask.pausedFrom) return { ...ask, pausedFrom: new Date(Math.max(Date.parse(ask.at), Date.parse(pause.since ?? '') || now)).toISOString() };
  if (!pause.paused && ask.pausedFrom) {
    const { pausedFrom, ...rest } = ask;
    return { ...rest, pausedMs: (ask.pausedMs ?? 0) + Math.max(0, (Date.parse(pause.changedAt ?? '') || now) - Date.parse(pausedFrom)) };
  }
  return ask;
}

/**
 * The lead’s own moment (AB-315) as `outcomeOf` takes it, or null when there is none to look at. `want` is { reason, at },
 * `kept` what came of the want before. It counts once, is waited for as a daily moment is, and is over after Play. One
 * from before the switch went on is not looked at: turning it on asks for nothing that was said earlier.
 */
export function dueWant({ want, kept, sw, pause, now }) {
  if (!want || pause.paused) return null;
  const moment = want.at;
  if (sw.on && Date.parse(moment) < Date.parse(sw.since)) return null;
  if (kept && Date.parse(moment) <= Date.parse(kept.moment) && (kept.moment !== moment || kept.result !== 'waiting')) return null;
  const same = kept?.moment === moment;
  const played = Date.parse(pause.changedAt ?? '') >= Date.parse(moment);
  const first = same ? kept.first : new Date(now).toISOString();
  const late = same ? kept.late : now - Date.parse(moment) > LATE;
  // As for the daily moment: a board that was not running then starts the two hours at its first look.
  const until = new Date((late ? Date.parse(first) : Date.parse(moment)) + PATIENCE).toISOString();
  return { moment, first, late, until, expired: played || (same && now >= Date.parse(until)), ...(played ? { why: 'paused' } : same && { why: kept.why }) };
}

/** Why a release may not begin, in the words `may-release` prints. */
export const NOT_NOW = {
  paused: 'the project is on pause',
  off: 'Release by itself is off',
  unknown: 'the board can’t say how far it is',
  none: 'nothing is asked here',
  number: 'it is not the last one that was asked',
  unproven: 'the board can’t tell that it asked this one itself',
  withdrawn: 'it was withdrawn',
  begun: 'it has begun or ended',
  busy: 'another release is going on',
};

/**
 * May release `n` begin right now: null, or the key of why not in `NOT_NOW`. `sw` is { on, since }, `facts` what was read
 * just before: { reports, deployments, rows, takes, readAt }. What is not known is no.
 */
export function notNow({ sw, paused, ask, n, facts, now = Date.now() }) {
  if (paused) return 'paused';
  if (!sw.on) return 'off';
  if (!(facts.reports ? facts.deployments : facts.rows)) return 'unknown';
  // Asked when the project reported: without its deployments there is no telling whether it began.
  if (ask?.after !== undefined && !facts.deployments) return 'unknown';
  if (!ask) return 'none';
  if (ask.n !== n) return 'number';
  const { progress, going } = standingOf({ ...facts, ask, now });
  if (progress.stage === 'unproven') return 'unproven';
  // The look may not have withdrawn it yet.
  if (progress.stage === 'withdrawn' || Date.parse(ask.at) < Date.parse(sw.since)) return 'withdrawn';
  if (progress.stage !== 'asked' && progress.stage !== 'not-begun') return 'begun';
  return going ? 'busy' : null;
}

/** Whether a build was merged under this path since the ask, or may have been: an ask that did not keep the latest one. */
export const builtSince = (ask, rows) => ask.build === undefined || !rows || builds(rows).some((r) => (ask.buildAt ? Date.parse(r.at) > Date.parse(ask.buildAt) : r.commit !== ask.build));

/**
 * May the lead merge this pull request as the release to `environment` (AB-315): { no: <why> }, or { commit, checks }:
 * the commit it looked at, and whether any check ran. `pr` is as `readPull` gives it, `environments` those of the releases
 * document. Every condition stands by itself, and what can’t be seen is no. The merge is at exactly `commit`.
 */
export function prMayGo(pr, environment, environments) {
  const no = (why) => ({ no: why });
  const may = mayRelease(environment, environments);
  if (!may.can) return no('this environment can’t release by itself');
  const named = environments.filter((e) => e.name === environment);
  if (named.length !== 1 || named[0].path == null || named[0].odd) return no('this environment names no one folder');
  const folder = plainPath(named[0].path);
  const shared = environments.find((e) => {
    if (e === named[0] || e.path == null) return false;
    const [mine, theirs] = [folder.toLowerCase(), plainPath(e.path).toLowerCase()];
    return isUnder(mine, theirs) || isUnder(theirs, mine);
  });
  if (shared) return no(`its folder also belongs to “${shared.name}”`);
  const vague = environments.find((e) => e !== named[0] && e.odd);
  if (vague) return no(`the folder of “${vague.name}” can’t be read as one, so it may be this one`);
  if (folder === '') return no('the folder of this environment is the whole repository');
  if (pr.state !== 'OPEN') return no('the pull request is not open');
  if (pr.intoMain !== true) return no('it does not go into the default branch');
  if (pr.fromFork !== false) return no('it comes from a fork, or GitHub did not say');
  if (pr.isDraft !== false) return no('it is a draft');
  if (pr.mergeQueue !== false) return no('GitHub merges there from a queue, on its own time, or did not say');
  if (pr.mergeable !== 'MERGEABLE') return no(pr.mergeable === 'CONFLICTING' ? 'it has a conflict' : 'GitHub has not said yet whether it has a conflict');
  if (!builtFrom(pr.body)) return no('its text has no line “Built from:”');
  if (!pr.restComplete) return no('not all its checks can be seen');
  const state = checksState(pr.checks);
  if (state === 'fail') return no('a check fails');
  if (state === 'running') return no('a check still runs');
  if (!pr.filesComplete || !pr.files.length) return no('not all its files can be seen');
  if (pr.filesMoved) return no('it moves a file, and where from is not known');
  const outside = pr.files.find((file) => !isUnder(plainPath(file), folder));
  if (outside !== undefined) return no(`it changes “${outside}”, which is not under the folder of this environment`);
  const rules = pr.files.find((file) => /^(docs\/releases\.md$|\.github\/)/i.test(file));
  if (rules !== undefined) return no(`it changes “${rules}”, which says how releases go`);
  if (!pr.headSha) return no('GitHub did not say its commit');
  return { commit: pr.headSha, checks: pr.checks.some((c) => c.result !== 'SKIPPED') };
}
