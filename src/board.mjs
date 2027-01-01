// Turns GitHub issues, pull requests, sessions and review reports into board cards.
// Pure functions only: no network, no disk. The tests cover this file.
import { isFeedback, isLoneFeedback, isTicket } from './feedback.mjs';
import { isIdea, isLoneIdea } from './ideas.mjs';
import { mapWithModules, partsOf } from '../public/parts.js';
import { sinceText } from '../public/shared.js';
import { roleOf } from './session-titles.mjs';
// team.mjs imports BUNDLE_MAX from here: fine, as neither uses the other before both are loaded.
import { reportProblems } from './team.mjs';
import { starsOf } from './stars.mjs';
import { accounts, split } from './writers.mjs';
import { briefTurn, ticketTurn } from './turns.mjs';
import { applyPriority } from './priority.mjs';
import { earlierHolds, factsFor, noReviewBlocks, noReviewListOf, wordFor } from './no-review.mjs';

export const COLUMNS = [
  { id: 'brief', title: 'Brief', hint: 'Agree what it is, and what it is not' },
  { id: 'ready', title: 'Ready', hint: 'Written up, not started' },
  { id: 'building', title: 'Building', hint: 'An agent is on it' },
  { id: 'prereview', title: 'Pre-review', hint: 'PR open, a report still to come' },
  { id: 'review', title: 'Your review', hint: 'Report is in, waiting for you' },
  { id: 'done', title: 'Done', hint: 'Merged or closed' },
];

/** "PW-9 · Visual editing" -> { key: "PW-9", name: "Visual editing" } */
export function splitTitle(title) {
  title = title.replaceAll('`', '');
  const m = /^([A-Z][A-Z0-9]*-\d+)\s*[·:–-]\s*(.+)$/.exec(title.trim());
  return m ? { key: m[1], name: m[2] } : { key: null, name: title.trim() };
}

/** The key of an issue: the one in its title. A ticket made from a report is FB-<number>, one from an idea IDEA-<number>, without one in the title, so it is still found. */
export const keyOf = (issue) => splitTitle(issue.title).key ?? (isTicket(issue) ? `${isIdea(issue) ? 'IDEA' : 'FB'}-${issue.number}` : null);

/** Reads the "Depends on:" line. Returns [{ repo, number }], repo null for this repository. */
export function parseDependencies(body = '') {
  const line = body.split(/\r?\n/).find((l) => /^\W*depends on\b/i.test(l));
  if (!line) return [];
  return [...line.matchAll(/([\w.-]+\/[\w.-]+)?#(\d+)/g)].map((m) => ({ repo: m[1] ?? null, number: Number(m[2]) }));
}

/** Reads an epic's "## heading" sections with "- [ ] #n" lines. */
export function parseEpic(body = '') {
  const groups = [];
  let current = null;
  for (const line of body.split(/\r?\n/)) {
    const h = /^##\s+(.+)$/.exec(line);
    if (h) {
      current = { title: h[1].trim(), refs: [] };
      groups.push(current);
      continue;
    }
    const item = /^\s*[-*]\s+\[[ xX]\]\s+([\w.-]+\/[\w.-]+)?#(\d+)/.exec(line);
    if (item && current) current.refs.push({ repo: item[1] ?? null, number: Number(item[2]) });
  }
  return groups.filter((g) => g.refs.length);
}

/** Reads a brief: "# Name", "Status: draft", "Epic: #12", then the text. */
export function parseBrief(text, slug) {
  const status = /^Status:[ \t]*(\w+)/im.exec(text)?.[1].toLowerCase();
  return {
    name: /^#\s+(.+)$/m.exec(text)?.[1].trim() ?? slug,
    status: status === 'approved' ? 'approved' : 'draft',
    epic: Number(/^Epic:[ \t]*#?(\d+)/im.exec(text)?.[1]) || null,
    body: text.replace(/^#\s+.+$/m, '').replace(/^(Status|Epic):.*$/gim, '').trim(),
  };
}

/**
 * The approved briefs without their line "Epic:" of which tickets from the plan are on GitHub: the lead forgot the line (AB-198).
 * `epics` are the epics of those tickets, null for a ticket in none. `epic` is set only when all of them are in the same one:
 * the board never guesses.
 */
export function forgottenEpics(cards, briefs, plans) {
  return briefs.filter((b) => !b.epic && b.status === 'approved').flatMap((b) => {
    const keys = new Set(plans.find((p) => p.slug === b.slug)?.keys ?? []);
    const tickets = cards.filter((c) => c.number != null && !c.dropped && keys.has(c.key));
    if (!tickets.length) return [];
    const epics = [...new Set(tickets.map((c) => c.epic))].sort((x, y) => (x ?? Infinity) - (y ?? Infinity));
    return [{ slug: b.slug, name: b.name, path: b.path, epic: epics.length === 1 ? epics[0] : null, epics }];
  });
}

/** The briefs, each with the epic that `buildBoard` found for it, so every screen goes by the same one. */
export const withFoundEpics = (briefs, forgotten = []) => briefs.map((b) => {
  const epic = forgotten.find((f) => f.slug === b.slug)?.epic;
  return epic ? { ...b, epic } : b;
});

/** The most tickets one coder builds together (a bundle). */
export const BUNDLE_MAX = 5;

/** The keys a title starts with, before "·" or ":": "PW-1, PW-2 · Two things". */
const startKeys = (title = '') => keysInTitle(/^[A-Z][A-Z0-9]*-\d+[^·:]*(?=[·:])/.exec(title)?.[0] ?? '');

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Ticket keys in a session title. One session can take several tickets:
 * "UX-10 to UX-15", "BUILD-19 and 20", "ARCH-1, 2, 4".
 */
export function keysInTitle(title = '') {
  const keys = new Set();
  for (const m of title.matchAll(/\b([A-Z][A-Z0-9]*)-(\d+)((?:\s*(?:,|to|and|&)\s*(?:\1-)?\d+\b)*)/gi)) {
    const prefix = m[1].toUpperCase();
    let last = Number(m[2]);
    keys.add(`${prefix}-${last}`);
    for (const next of m[3].matchAll(/(,|to|and|&)\s*(?:[A-Z][A-Z0-9]*-)?(\d+)/gi)) {
      const n = Number(next[2]);
      // A range of more than 50 is more likely a misread title than one agent's work.
      if (next[1].toLowerCase() === 'to' && n > last && n - last <= 50) for (let i = last + 1; i < n; i++) keys.add(`${prefix}-${i}`);
      keys.add(`${prefix}-${n}`);
      last = n;
    }
  }
  return keys;
}

/** `read`, asked once for each session. For one build only: a session can get another title at any moment, so nothing is kept longer. */
const oncePer = (read) => {
  const seen = new Map();
  return (s) => (seen.has(s) ? seen : seen.set(s, read(s))).get(s);
};

/** Sessions that belong to a ticket: same branch as its PR, or its key in the title or branch. `keysOf` gives the keys of a title. */
export function matchSessions(sessions, { key, number, branches }, keysOf = (s) => keysInTitle(s.title)) {
  const keyRe = key ? new RegExp(`(^|[^a-z0-9])${escapeRe(key)}(?![0-9])`, 'i') : null;
  const issueRe = new RegExp(`(^|/)issue-${number}(?![0-9])`, 'i');
  return sessions
    .filter((s) => {
      if (s.branch && branches.includes(s.branch)) return true;
      if (keyRe && (keysOf(s).has(key.toUpperCase()) || keyRe.test(s.branch ?? ''))) return true;
      return number != null && issueRe.test(s.branch ?? '');
    })
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt);
}

/** Only the latest run of each check: GitHub also returns runs that a newer one replaced. */
export function latestChecks(checks) {
  const latest = new Map();
  for (const c of checks) {
    const id = `${c.source}/${c.name}`;
    const old = latest.get(id);
    // A run without a start time is still queued, so it is the newest.
    if (!old || (c.startedAt ? Date.parse(c.startedAt) : Infinity) >= (old.startedAt ? Date.parse(old.startedAt) : Infinity)) latest.set(id, c);
  }
  return [...latest.values()];
}

/** One word for a PR's checks: pass, fail, running or none. */
export function checksState(checks = []) {
  if (!checks.length) return 'none';
  const bad = ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'];
  if (checks.some((c) => bad.includes(c.result))) return 'fail';
  if (checks.some((c) => !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(c.result))) return 'running';
  return 'pass';
}

/** How long after a test run on this computer its check can still come. */
const CHECK_COMES_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;
/** How long a pull request stays quiet while nothing is known of its checks, and while they run. */
const NOTHING_HOURS = 1;
const RUNNING_HOURS = 3;
/** How many of the newest other pull requests say whether a project gets checks. */
const RECENT_PRS = 10;

/** The pull requests of a new reading, where an open one keeps that an earlier commit of it had checks: GitHub is only asked for the newest. */
export function rememberChecks(prs, before = []) {
  const had = new Set(before.filter((p) => p.hadChecks || p.checks?.length).map((p) => p.number));
  return prs.map((p) => (p.state === 'OPEN' && had.has(p.number) ? { ...p, hadChecks: true } : p));
}

/**
 * What an open pull request waits for before its checks are done (AB-275): { text, over }, or null when they are done, one fails, or the
 * project never gets any. `over`: it lasts so long, or nobody can tell since when, that the user is asked all the same. `runs` are the
 * test runs on this computer (src/test-runs.mjs). One counts only when its folder held this commit and nothing else, and it is
 * only ever a reason to wait: what passed is for GitHub to say. `waitsLater` decides with this whether the user is asked.
 */
export function checksWaitOf(pr, { prs = [], runs = [], now = Date.now() } = {}) {
  const state = checksState(pr.checks);
  if (pr.state !== 'OPEN' || state === 'pass' || state === 'fail') return null;
  // A time that is still to come is as good as one that can't be read: it would wait for ever.
  const read = (time) => { const at = Date.parse(time ?? ''); return at <= now + CHECK_COMES_MS ? at : NaN; };
  const lasts = (at) => { const n = Math.floor((now - at) / HOUR_MS); return `${n} hour${n === 1 ? '' : 's'}`; };
  const isOver = (at, hours) => !(now - at < hours * HOUR_MS);
  const UNKNOWN = 'The board can’t tell since when.';
  const mine = runs.filter((r) => r.clean === true && r.commit === pr.headSha);
  const going = mine.filter((r) => r.state === 'goes').map((r) => read(r.since));

  if (state === 'running') {
    // A check that has not started yet has no time of its own.
    const since = Math.min(...pr.checks.filter((c) => checksState([c]) === 'running').map((c) => read(c.since ?? c.startedAt ?? pr.committedAt)), ...going);
    if (Number.isNaN(since)) return { over: true, text: `The checks are still running. ${UNKNOWN}` };
    return isOver(since, RUNNING_HOURS) ? { over: true, text: `The checks are still running, after ${lasts(since)}.` } : { over: false, text: `The checks are still running, since ${sinceText(since, now)}.` };
  }
  if (going.length) {
    const since = Math.min(...going);
    if (Number.isNaN(since)) return { over: true, text: `The tests run on this computer. ${UNKNOWN}` };
    return isOver(since, RUNNING_HOURS) ? { over: true, text: `The tests run on this computer, for ${lasts(since)} now.` } : { over: false, text: `The tests run on this computer since ${sinceText(since, now)}.` };
  }
  // Its program is still there, so it gets its turn: no limit.
  if (mine.some((r) => r.state === 'waits')) return { over: false, text: 'The tests wait for their turn on this computer.' };

  const recent = prs.filter((p) => p.number !== pr.number).sort((a, b) => b.number - a.number).slice(0, RECENT_PRS);
  if (!pr.hadChecks && !recent.some((p) => p.checks?.length)) return null;
  // Of one that was cut off without a word, its end is only when another run found it gone (`tidy`): its start counts.
  const endOf = (r) => (r.state === 'cut' && !r.signal ? null : r.endedAt);
  const done = mine.map((r) => ({ cut: r.state === 'cut', at: read(endOf(r) ?? r.since ?? r.askedAt) }));
  const last = done.find((r) => Number.isNaN(r.at)) ?? done.sort((a, b) => b.at - a.at)[0];
  const since = last ? last.at : read(pr.committedAt);
  const over = isOver(since, NOTHING_HOURS);
  const known = !Number.isNaN(since);
  const here = last?.cut ? 'The tests on this computer were cut off' : last && !(now - since < CHECK_COMES_MS) ? `The tests on this computer ended${known ? ` at ${sinceText(since, now)}` : ''}` : null;
  if (!over) return { over, text: here ? `${here}, and no check has reported since.` : 'The checks on the newest commit have not reported yet.' };
  return { over, text: `${here ? `${here}. No check has reported` : 'No check has reported on the newest commit'}${known ? ` for ${lasts(since)}.` : `. ${UNKNOWN}`}` };
}

/** A report only counts for the commit it was written about. */
export const reportIsCurrent = (report, pr) => Boolean(report && pr && report.headSha === pr.headSha);

/** The names of files that say what comes from outside: a package, a base image, another repository. In any folder. */
const DEPENDENCY_FILES = new RegExp(`^(?:${[
  'package\\.json', 'package-lock\\.json', 'npm-shrinkwrap\\.json', 'yarn\\.lock', 'pnpm-lock\\.yaml', 'bun\\.lockb',
  'requirements.*\\.txt', 'Pipfile(?:\\.lock)?', 'pyproject\\.toml', 'poetry\\.lock', 'uv\\.lock', 'setup\\.(?:py|cfg)',
  'Gemfile(?:\\.lock)?', 'go\\.(?:mod|sum)', 'Cargo\\.(?:toml|lock)', 'composer\\.(?:json|lock)', 'pom\\.xml', 'build\\.gradle(?:\\.kts)?',
  '.*\\.csproj', 'packages\\.config', 'packages\\.lock\\.json', 'Directory\\.Packages\\.props',
  '(?:.*\\.)?Dockerfile', 'Containerfile', '(?:docker-)?compose.*\\.ya?ml', '\\.gitmodules',
].join('|')})$`, 'i');

/** Whether an open pull request changes a dependency. When not all its files are known, the board counts it as one that does. */
export const changesDependency = (pr) => pr?.state === 'OPEN' && (pr.filesComplete !== true || (pr.files ?? []).some((path) => DEPENDENCY_FILES.test(path.split('/').pop())));

/**
 * Whether a security review belongs to a pull request (D59b). Only in a project with the security role on: then for a sensitive
 * ticket or a change to a dependency, or when the security specialist has a session or a report for it already. With the role off
 * nothing waits, also not for what is there. The one place that asks: the column and the ticket's panel go by it.
 */
export const securityBelongs = ({ sensitive, roleOn, dependency = false, sessions, report, unreadable }) => Boolean(roleOn && (sensitive || dependency || sessions.length || report || unreadable));

/** A report the board can go by: the check of `check-report`, apart from which commit it is about. */
function isSound(report, pr, security) {
  try {
    return reportProblems(report, { number: pr.number, headSha: report?.headSha }, { security }).length === 0;
  } catch (e) {
    // A shape the check does not expect.
    if (e instanceof TypeError) return false;
    throw e;
  }
}

/**
 * Where a request to fix stands while the branch has no new commit (AB-290): { done, stillOpen, waits }. `fix` is the request on the
 * newest commit. `done`: the reviewer looked again and nothing is left, so the request no longer holds the column or a merge.
 * The one place that decides this: `buildBoard` then puts the request on the card as `fixDone` in place of `fix`, and everything
 * else goes by `fix`. In doubt it is not done. `stillOpen`: how many of the asked points a newer report does not call solved. `waits`: with none left, what still holds it, of
 * 'conflict', 'note' and 'important', for the ticket to say.
 */
export function fixWithoutCommit(fix, { pr, report = null, securityReport = null, securityUnreadable = false }) {
  if (!Array.isArray(fix.findings) || ![fix.securityFindings, fix.answers].every((list) => Array.isArray(list ?? []))) return { done: false, stillOpen: 0, waits: [] };
  // Not sent gives NaN, as a time that can't be read does: no report is later than that.
  const sentAt = fix.status === 'sent' ? Date.parse(fix.sentAt) : NaN;
  // An answer asks a change too: its question is a finding of the reviewer's report.
  const asked = [
    { points: [...fix.findings, ...(fix.answers ?? []).map((a) => ({ title: a?.question }))], report, security: false },
    { points: fix.securityFindings ?? [], report: securityReport, security: true },
  ].filter((s) => s.points.length);
  const newer = (s) => isSound(s.report, pr, s.security) && s.report.headSha === pr.headSha && Date.parse(s.report.createdAt) > sentAt;
  // By title, as a report keeps it from round to round. One that is not there any more is not solved.
  const solved = (found, point) => {
    const same = found.filter((f) => f.title === point?.title);
    return same.length > 0 && same.every((f) => f.status === 'resolved');
  };
  const stillOpen = asked.filter(newer).reduce((n, s) => n + s.points.filter((p) => !solved(s.report.findings, p)).length, 0);
  const looked = asked.length > 0 && asked.every(newer) && stillOpen === 0;
  const importantOpen = (r) => Array.isArray(r?.findings) && r.findings.some((f) => f?.severity === 'important' && f.status !== 'resolved');
  // A conflict always needs a new commit, and the board can't tell from a report whether the user's own note is done.
  const waits = !looked ? [] : [fix.conflict && 'conflict', fix.note && 'note', [report, securityReport].some(importantOpen) && 'important'].filter(Boolean);
  const done = looked && !waits.length
    && !securityUnreadable && isSound(report, pr, false) && (!securityReport || isSound(securityReport, pr, true));
  return { done, stillOpen, waits };
}

export function columnFor({ issue, pr, sessions, report, fix, securityReview = false, securityReport = null }) {
  const labels = issue?.labels ?? [];
  // A closed issue is done, unless a pull request for it is still open: that one is still work.
  if (issue ? issue.state === 'CLOSED' && pr?.state !== 'OPEN' : pr.state !== 'OPEN') return 'done';
  // A fix was asked for this commit, so the ticket is the agent's again until it pushes a new one, or the request is done without (AB-290).
  if (pr?.state === 'OPEN' && fix?.headSha === pr.headSha && fix.kind !== 'reviewed') return 'building';
  if (pr?.state === 'OPEN' && !pr.isDraft) return reportIsCurrent(report, pr) && (!securityReview || reportIsCurrent(securityReport, pr)) ? 'review' : 'prereview';
  if (pr?.state === 'OPEN') return 'building';
  if (labels.includes('brief')) return 'brief';
  // A merged PR on an issue that is still open: the lead closes the ticket or writes a new one for what is left. It is never Ready again.
  if (pr?.state === 'MERGED' || labels.includes('building') || sessions.some((s) => !s.isArchived)) return 'building';
  return 'ready';
}

/** An epic has the label, or sub-issues, or is an unnumbered issue with a checklist of issues. */
export function isEpic(issue) {
  if (isIdea(issue)) return false;
  if (issue.labels.includes('epic') || issue.subIssues?.length) return true;
  return !splitTitle(issue.title).key && parseEpic(issue.body).flatMap((g) => g.refs).length > 1;
}

/** The epic's checklists, then sub-issues that no checklist names. */
function epicGroups(issue, repo) {
  const id = (x) => `${x.repo ?? repo}#${x.number}`.toLowerCase();
  const groups = parseEpic(issue.body);
  const listed = new Set(groups.flatMap((g) => g.refs).map(id));
  const rest = (issue.subIssues ?? []).filter((s) => !listed.has(id(s)));
  return rest.length ? [...groups, { title: groups.length ? 'Other sub-issues' : 'Stories', refs: rest }] : groups;
}

/** Reviewer sessions judge a ticket, they don't build it. */
export const reviewedPr = (s) => (roleOf(s).job === 'review' ? roleOf(s).about.pr : null);

/** The security specialist's review of a pull request: neither builder nor reviewer. */
export const securityPr = (s) => (roleOf(s).job === 'securityReview' ? roleOf(s).about.pr : null);

/** Comments and pieces of code taken out: what is there is not what the ticket says. */
export const ownText = (body) => body.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/^[ \t]*(```|~~~)[\s\S]*?(?:^[ \t]*\1|$(?![\s\S]))/gm, '');

/** The lines "<word>: <value>" of a body, in any notation: [{ value, why }]. `why` keeps what the ticket wrote, HTML too: the page shows it as text. */
function linesAbout(body, word) {
  const line = new RegExp(`^(?:[-+#]+ +|\\d+[.)] +|\\[.\\] +)*${word}\\s*:\\s*(.*)$`, 'i');
  return body.split(/\r\n|\r|\n/).flatMap((raw) => {
    const value = line.exec(raw.replace(/<\/?\w+>|[*_`>]/g, '').trim())?.[1];
    if (value == null) return [];
    const written = raw.replace(/<!--.*?(?:-->|$)/g, '').replace(/\*\*|__|`/g, '');
    const why = (new RegExp(`${word}[*_\\s]*:(.*)$`, 'i').exec(written)?.[1] ?? '')
      .replace(/^(?:\s|<\/?\w+>|[*_])*(?:yes\b)?[\s,;:.—–-]*/i, '').replace(/[\s.*_]+$/, '').replace(/^\((.*)\)$/, '$1');
    return [{ value, why }];
  });
}

const saysNo = (x) => /^no *(?:[.,;(]|$)/i.test(x.value);
const saysYes = (x) => /^yes\b/i.test(x.value);
/** The line of before "Large": a yes whose whole reason is that it touches many files, also as written: a tag counts as a word. */
const oldLarge = (x) => /^yes[\s,;:.(—–-]*(?:it +)?touches +many +files[\s.)]*$/i.test(x.value) && /^(?:it +)?touches +many +files$/i.test(x.why);

/**
 * What a ticket says in its lines "Sensitive" and "Large":
 * { sensitive: 'yes' | 'no' | null, sensitiveWhy, large, largeWhy, oldLine }. null is "not clear". A yes counts in any notation, so
 * a small difference never hides it. A no only counts as the line the team writes, `**Sensitive:** no`, with no other line that
 * says something else, and not in a comment or a piece of code. A "Large" line counts unless it says no. `oldLine`: it says
 * "Sensitive: yes, touches many files", which is read as large.
 */
export function ticketSays(issue) {
  const body = String(issue?.body ?? '');
  const sensitive = linesAbout(body, 'sensitive');
  const yes = sensitive.filter((x) => saysYes(x) && !oldLarge(x));
  const old = sensitive.filter(oldLarge);
  const large = [...linesAbout(body, 'large').filter((x) => !saysNo(x)), ...old];
  let answer = 'yes';
  if (!yes.length) {
    const own = ownText(body);
    const clear = /^(?:[-*] +)?\*\*Sensitive:\*\*[ \t]*no[ \t]*(?:[.,;(]|\r?$)/im.test(own) || linesAbout(own, 'sensitive').some(oldLarge);
    answer = clear && sensitive.every((x) => saysNo(x) || oldLarge(x)) ? 'no' : null;
  }
  return {
    sensitive: answer,
    sensitiveWhy: yes.find((x) => x.why)?.why ?? '',
    large: large.length > 0,
    largeWhy: large.find((x) => x.why)?.why ?? '',
    oldLine: old.length > 0,
  };
}

export const sensitiveSays = (issue) => ticketSays(issue).sensitive;

/** The line `**Sensitive:** yes` in the issue says the security specialist looks at it too. */
export const isSensitive = (issue) => sensitiveSays(issue) === 'yes';

export function buildBoard({ repo, issues: everyIssue, prs: everyPr, writers = null, sessions: all, reports, security = {}, unreadableSecurity = [], briefs = [], fixes = {}, reviewAnswers = {}, outcomes = {}, external = {}, answers = {}, approvals = {}, plans = [], found = true, now = Date.now(), fromReviewer = {}, fromSpecialist = {}, atReview = {}, testRuns = [], mapText = null, securityRole = false, memory = {}, priority = null, conventions = null, noReviewWords = {}, noReviewMerged = {}, noReviewUnread = false, unreadReports = {}, own }) {
  const about = mapWithModules(mapText);
  // What is not the user's is left out before there is a card, so nothing below has to remember it: no card, no epic,
  // no key and no ticket of a pull request. Only whether such an issue is closed is still looked at (`stateOf`).
  const { issues, prs, others, onInput } = split(everyIssue, everyPr, writers);
  // Where the reviewer and the security specialist of a pull request are, and whether their report came out of their own folder. Only there when there is something to say.
  const reviewOf = (pr) => ({
    // 'done': that session is finished with an earlier round, so there is nothing to show, and nobody is on the new one.
    ...(pr && atReview[pr.number]?.review && (atReview[pr.number].review.state === 'done' ? { reviewerDone: true } : { reviewerWork: atReview[pr.number].review })),
    ...(pr && atReview[pr.number]?.security && atReview[pr.number].security.state !== 'done' && { securityWork: atReview[pr.number].security }),
    ...(pr && fromReviewer[pr.number] && { reportFromReviewer: true }),
    ...(pr && fromSpecialist[pr.number] && { securityFromSpecialist: true }),
  });
  // Each title is read once per build, however many tickets there are (AB-256): what it says is looked up from here.
  const roles = new Map(all.map((s) => [s, roleOf(s)]));
  const keysOf = oncePer((s) => keysInTitle(s.title));
  const startKeysOf = oncePer((s) => startKeys(s.title));
  const sessions = all.filter((s) => !['review', 'securityReview', 'standBy'].includes(roles.get(s).job));
  // A brief's turn is only ever that of a designer or an architect (src/turns.mjs), so it gets no other sessions to read.
  const drawing = all.filter((s) => ['designer', 'architect'].includes(roles.get(s).role));
  /** pull request -> its sessions of one job, the one last active first. */
  const byPull = (job) => {
    const found = new Map();
    for (const s of all) {
      const { job: its, about: at } = roles.get(s);
      if (its === job) found.set(at.pr, [...(found.get(at.pr) ?? []), s]);
    }
    for (const list of found.values()) list.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    return found;
  };
  const reviewing = byPull('review');
  const securing = byPull('securityReview');
  // The request on the newest commit: `fix` while it holds, `fixDone` once it is done without a new commit.
  const askedOf = (pr) => {
    const fix = pr && fixes[pr.number]?.headSha === pr.headSha ? fixes[pr.number] : null;
    if (!fix) return { fix };
    const { done, stillOpen, waits } = fixWithoutCommit(fix, { pr, report: reports[pr.number], securityReport: security[pr.number], securityUnreadable: unreadableSecurity.includes(String(pr.number)) });
    return done ? { fix: null, fixDone: fix } : { fix, ...(stillOpen && { fixStillOpen: stillOpen }), ...(waits.length && { fixWaits: waits }) };
  };
  // Each card gets a list of its own.
  const reviewersOf = (pr) => [...(reviewing.get(pr?.number) ?? [])];
  const securityOf = (pr) => [...(securing.get(pr?.number) ?? [])];
  const byNumber = new Map(issues.map((i) => [i.number, i]));
  const stateByNumber = new Map(everyIssue.map((i) => [i.number, i.state]));
  // What each ticket says about "Sensitive" and "Large" is read once per build; the cards look it up here.
  const says = new Map(issues.map((i) => [i.number, ticketSays(i)]));
  // With what the board remembers (`memory`, src/auto.mjs): a ticket that was sensitive or large stays it, also when its line is gone.
  const flagsOf = (n) => {
    const said = says.get(n);
    const before = memory[n] ?? {};
    const sensitive = said?.sensitive === 'yes' || before.sensitive != null;
    const large = Boolean(said?.large) || before.large != null;
    return {
      sensitive,
      large,
      ...(sensitive && { sensitiveWhy: said?.sensitive === 'yes' ? said.sensitiveWhy : before.sensitive, ...(said?.sensitive !== 'yes' && { sensitiveBefore: true }) }),
      ...(large && { largeWhy: said?.large ? said.largeWhy : before.large, ...(!said?.large && { largeBefore: true }) }),
    };
  };
  const stateOf = (d) => {
    const here = !d.repo || d.repo.toLowerCase() === repo.toLowerCase();
    return here ? stateByNumber.get(d.number) : external[`${d.repo}#${d.number}`.toLowerCase()]?.state;
  };
  const describe = (d) => {
    const here = !d.repo || d.repo.toLowerCase() === repo.toLowerCase();
    const found = here ? byNumber.get(d.number) : external[`${d.repo}#${d.number}`.toLowerCase()];
    return {
      ref: here ? `#${d.number}` : `${d.repo}#${d.number}`,
      number: here ? d.number : null,
      key: found ? splitTitle(found.title).key : null,
      name: found ? splitTitle(found.title).name : null,
      url: `https://github.com/${d.repo ?? repo}/issues/${d.number}`,
      state: stateOf(d) ?? 'UNKNOWN',
    };
  };

  // A PR belongs to the issues it closes. One that closes none goes by the keys its title starts with. A title that starts with the
  // keys of a bundle counts beside what it closes: a forgotten `Closes` line leaves that ticket on the pull request, marked as not closing.
  const numberOf = new Map(issues.filter((i) => !isEpic(i) && !isLoneFeedback(i) && !isLoneIdea(i)).map((i) => [keyOf(i), i.number]));
  const ticketsOf = new Map(
    prs.map((p) => {
      const closes = p.closes.filter((n) => byNumber.has(n));
      const keys = startKeys(p.title);
      const titled = [...keys].map((k) => numberOf.get(k)).filter(Boolean);
      const bundle = keys.size > 1 && keys.size <= BUNDLE_MAX;
      return [p, !closes.length ? titled : bundle ? [...new Set([...closes, ...titled])] : closes];
    }),
  );
  /**
   * What keeps the board from knowing for sure which tickets an open pull request is for, and whether one is sensitive: 'unsaid' (a ticket
   * doesn't clearly say it), 'title' (its title names a ticket that is not looked at) and 'unknown' (it closes one that is not on the board).
   */
  const doubtsOf = (pr) => {
    if (pr?.state !== 'OPEN') return {};
    const tickets = ticketsOf.get(pr);
    const ticketDoubts = [
      tickets.some((n) => (says.get(n)?.sensitive ?? null) === null) && 'unsaid',
      ([...startKeys(pr.title)].some((k) => !tickets.includes(numberOf.get(k))) || [...keysInTitle(pr.title)].some((k) => numberOf.has(k) && !tickets.includes(numberOf.get(k)))) && 'title',
      (pr.closesElsewhere !== false || pr.closes.some((n) => !byNumber.has(n))) && 'unknown',
    ].filter(Boolean);
    return ticketDoubts.length ? { ticketDoubts } : {};
  };
  const prsFor = (n) =>
    prs
      .filter((p) => ticketsOf.get(p).includes(n))
      .sort((a, b) => (b.state === 'OPEN') - (a.state === 'OPEN') || b.number - a.number);

  // `sensitive` is true when any ticket of the pull request is: a bundle is reviewed and merged as one.
  const securityFor = (pr, sensitive) => securityBelongs({ sensitive, roleOn: securityRole, dependency: changesDependency(pr), sessions: securityOf(pr), report: pr ? security[pr.number] : null, unreadable: Boolean(pr) && unreadableSecurity.includes(String(pr.number)) });

  // A report from the app or an idea is no card until it is a ticket; they have their own tab.
  const cards = issues
    .filter((i) => !isEpic(i) && !isLoneFeedback(i) && !isLoneIdea(i))
    .map((issue) => {
      const { name } = splitTitle(issue.title);
      const key = keyOf(issue);
      const mine = prsFor(issue.number);
      const pr = mine[0] ?? null;
      const own = matchSessions(sessions, { key, number: issue.number, branches: mine.map((p) => p.branch) }, keysOf);
      const report = pr ? reports[pr.number] ?? null : null;
      const dependsOn = parseDependencies(issue.body).map(describe);
      // Every issue the pull request belongs to counts, also one that has no card or shows a newer pull request.
      const flags = flagsOf(issue.number);
      const prSensitive = Boolean(pr && ticketsOf.get(pr).some((n) => flagsOf(n).sensitive));
      const prLarge = Boolean(pr && ticketsOf.get(pr).some((n) => flagsOf(n).large));
      const securityReview = securityFor(pr, flags.sensitive || prSensitive);
      const asked = askedOf(pr);
      const column = columnFor({ issue, pr, sessions: own, report, fix: asked.fix, securityReview, securityReport: pr ? security[pr.number] : null });
      return {
        id: String(issue.number),
        number: issue.number,
        key,
        name,
        url: issue.url,
        body: issue.body,
        labels: issue.labels,
        // What came from Input keeps its stars: its panel shows them.
        ...((isFeedback(issue) || isIdea(issue)) && starsOf(issue.labels) && { stars: starsOf(issue.labels) }),
        column,
        leftOpen: issue.state === 'OPEN' && pr?.state === 'MERGED',
        closedOpenPr: issue.state === 'CLOSED' && pr?.state === 'OPEN',
        // Found by the key in its title only: merging it leaves the issue open.
        wontClose: issue.state === 'OPEN' && pr?.state === 'OPEN' && !pr.closes.includes(issue.number),
        dropped: issue.stateReason === 'NOT_PLANNED',
        dependsOn,
        waitsOn: column === 'done' ? [] : dependsOn.filter((d) => d.state !== 'CLOSED'),
        movedAt: issue.closedAt ?? pr?.updatedAt ?? issue.updatedAt,
        pr: pr && { ...pr, checksState: checksState(pr.checks) },
        otherPrs: mine.slice(1).map((p) => ({ number: p.number, url: p.url, state: p.state, title: p.title, mergedAt: p.mergedAt })),
        sessions: own,
        reviewers: reviewersOf(pr),
        ...asked,
        report,
        reportCurrent: reportIsCurrent(report, pr),
        reviewAnswers: pr ? reviewAnswers[pr.number] ?? [] : [],
        outcomes: pr ? outcomes[pr.number] ?? [] : [],
        ...flags,
        ...(prSensitive && { prSensitive }),
        ...(prLarge && { prLarge }),
        // Only an open ticket can still say it.
        ...(issue.state === 'OPEN' && column !== 'brief' && !flags.sensitive && says.get(issue.number).sensitive === null && { sensitiveUnsaid: true }),
        ...doubtsOf(pr),
        ...(securityReview && { securityReview }),
        // Only on a project with modules on its map.
        ...(about && { parts: partsOf(issue.body, about.map) }),
        securityReport: pr ? security[pr.number] ?? null : null,
        securityCurrent: reportIsCurrent(pr ? security[pr.number] : null, pr),
        securitySessions: securityOf(pr),
        // Only there when true: a report that can't be read is never taken for no report.
        ...(unreadableSecurity.includes(String(pr?.number)) && { securityUnreadable: true }),
        ...reviewOf(pr),
      };
    });

  // Pull requests that close no issue still took work, so they get a card too.
  for (const pr of prs.filter((p) => !ticketsOf.get(p).length)) {
    if (pr.state === 'CLOSED') continue;
    const { key, name } = splitTitle(pr.title);
    const own = matchSessions(sessions, { key: null, number: null, branches: [pr.branch] }, keysOf);
    const report = reports[pr.number] ?? null;
    const securityReview = securityFor(pr, false);
    const asked = askedOf(pr);
    cards.push({
      id: `pr-${pr.number}`,
      number: null,
      key,
      name,
      url: pr.url,
      body: pr.body,
      labels: [],
      column: columnFor({ issue: null, pr, sessions: own, report, fix: asked.fix, securityReview, securityReport: security[pr.number] }),
      dropped: false,
      dependsOn: [],
      waitsOn: [],
      movedAt: pr.mergedAt ?? pr.updatedAt,
      pr: { ...pr, checksState: checksState(pr.checks) },
      otherPrs: [],
      sessions: own,
      reviewers: reviewersOf(pr),
      ...asked,
      report,
      reportCurrent: reportIsCurrent(report, pr),
      reviewAnswers: reviewAnswers[pr.number] ?? [],
      outcomes: outcomes[pr.number] ?? [],
      sensitive: false,
      ...doubtsOf(pr),
      ...(securityReview && { securityReview }),
      securityReport: security[pr.number] ?? null,
      securityCurrent: reportIsCurrent(security[pr.number], pr),
      securitySessions: securityOf(pr),
      ...(unreadableSecurity.includes(String(pr.number)) && { securityUnreadable: true }),
      ...reviewOf(pr),
    });
  }

  // A brief stays on the board until its tickets exist ("Epic: #12").
  for (const b of briefs.filter((x) => !x.epic)) {
    cards.push({
      id: `brief-${b.slug}`, number: null, key: null, name: b.name, url: null, body: b.body, labels: [], column: 'brief', dropped: false,
      dependsOn: [], waitsOn: [], movedAt: b.updatedAt, pr: null, otherPrs: [], sessions: [], reviewers: [], report: null, reportCurrent: false, reviewAnswers: [], outcomes: [],
      sensitive: false, securityReport: null, securityCurrent: false, securitySessions: [], brief: { status: b.status, path: b.path },
      // Only what the lead has not handled counts: the rest is in the brief itself.
      turn: briefTurn({ ...b, answers: (answers[b.slug] ?? []).filter((a) => a.status === 'new'), approval: approvals[b.slug]?.status === 'new' ? approvals[b.slug] : null }, { sessions: drawing, planned: plans.some((p) => p.slug === b.slug), read: found, now }),
    });
  }

  dropRequestCards(cards);
  // When no open ticket says whether it is sensitive, the board says that once and the cards have no mark.
  const open = cards.filter((c) => c.number != null && !['done', 'brief'].includes(c.column) && !c.closedOpenPr);
  const noneSays = open.length && open.every((c) => c.sensitiveUnsaid) ? open.length : 0;
  for (const c of cards) if (c.sensitiveUnsaid && !noneSays) c.unsaidMark = true;
  holdTogether(cards, startKeysOf);
  // The word of the lead takes the place of a report, where the limit allows it (D346). Only from Pre-review: a report about
  // the newest commit goes before it, and a request or a draft holds the card where it is.
  const noReviewFacts = { list: noReviewListOf(conventions), writers, own, unread: noReviewUnread, unreadReports: Object.keys(unreadReports) };
  for (const card of cards) {
    const merged = card.pr?.state === 'MERGED' && noReviewMerged[card.pr.number];
    if (merged && merged.headSha === card.pr.headSha) card.mergedUnreviewed = { why: merged.why, at: merged.at };
    const held = card.column === 'prereview' && noReviewFacts.list.length && earlierHolds(card, factsFor(noReviewFacts, card.pr, cards));
    if (held) card.noReviewHeld = held;
    const word = card.column === 'prereview' && wordFor(noReviewWords, card.pr);
    if (!word || noReviewBlocks(card, factsFor(noReviewFacts, card.pr, cards)).length) continue;
    card.column = 'review';
    card.noReview = { why: word.why, at: word.at };
  }
  // Before the turns: who has it goes by this too.
  for (const card of cards) {
    const wait = card.pr && checksWaitOf(card.pr, { prs, runs: testRuns, now });
    if (wait) card.checksWait = wait;
  }
  // A brief has its turn already. A card of an issue with the label `brief` and no brief file gets none named.
  for (const card of cards) card.turn ??= ticketTurn(card, { read: found });

  // What each ticket holds up: the reverse of "depends on".
  for (const card of cards) {
    card.unblocks = cards
      .filter((c) => card.number != null && c.dependsOn.some((d) => d.number === card.number))
      .map((c) => ({ id: c.id, key: c.key, name: c.name, number: c.number }));
  }
  countHeldUp(cards);
  cards.sort((a, b) =>
    a.column === 'done' && b.column === 'done'
      ? Date.parse(b.movedAt) - Date.parse(a.movedAt)
      : (a.waitsOn.length > 0) - (b.waitsOn.length > 0) || (a.number ?? 1e9) - (b.number ?? 1e9),
  );

  const epics = issues.filter(isEpic).sort((a, b) => (a.state === 'CLOSED') - (b.state === 'CLOSED') || a.number - b.number).map((e) => ({
    number: e.number,
    ...splitTitle(e.title),
    url: e.url,
    state: e.state,
    body: e.body,
    groups: epicGroups(e, repo).map((g) => ({ title: g.title, items: g.refs.map(describe) })),
  }));

  // A ticket can be listed by several epics but sits in one group: its parent on GitHub first,
  // otherwise the first epic that lists it. Open epics come before closed ones.
  const parentOf = new Map(
    issues.filter(isEpic).flatMap((e) => (e.subIssues ?? []).filter((s) => s.repo.toLowerCase() === repo.toLowerCase()).map((s) => [s.number, e.number])),
  );
  for (const card of cards) {
    const listed = epics.find((e) => e.groups.some((g) => g.items.some((i) => i.number != null && i.number === card.number)));
    // An idea that became a ticket keeps its label epic:<n>, when #n is an epic. A sub-issue or a list of an epic wins.
    const labelled = (card.labels ?? []).map((l) => /^epic:(\d+)$/.exec(l.trim())?.[1]).filter(Boolean).map(Number).find((n) => epics.some((e) => e.number === n));
    card.epic = parentOf.get(card.number) ?? listed?.number ?? labelled ?? null;
  }

  // Only now it is known which epic each ticket is in: a brief with a forgotten line leaves the column Brief.
  const forgotten = forgottenEpics(cards, briefs, plans);
  const placed = new Set(forgotten.filter((f) => f.epic).map((f) => `brief-${f.slug}`));

  // Which epic goes first, and what waits with it (AB-209).
  return applyPriority({ columns: COLUMNS, cards: cards.filter((c) => !placed.has(c.id)), epics, forgotten, noneSays, closed: everyIssue.filter((i) => i.state === 'CLOSED').map((i) => i.number), others, onInput, accounts: writers ? accounts(writers) : [], ...(writers?.problem && { writersProblem: writers.problem }), noReviewFacts }, priority);
}

/**
 * The issue of a request is no ticket. A pull request that closes it too, for an answer that went along with a ticket, is on the card
 * of that ticket already: the request's card would show the same pull request a second time, so it is taken out.
 */
function dropRequestCards(cards) {
  const isRequest = (card) => card.labels?.includes('board-request');
  const ticketPrs = new Set(cards.filter((c) => !isRequest(c) && c.pr).map((c) => c.pr.number));
  for (let i = cards.length - 1; i >= 0; i--) if (isRequest(cards[i]) && ticketPrs.has(cards[i].pr?.number)) cards.splice(i, 1);
}

/**
 * Tickets that are built together name each other in `together`, so their cards move as one. An open or merged pull request says which
 * they are: its tickets. Before there is one, the coder's session does: its title starts with the keys of the tickets.
 * What one of them waits on within the bundle is nothing to wait for; what one waits on outside it, holds them all.
 */
function holdTogether(cards, startKeysOf) {
  const builtBy = (card) => {
    if (card.pr && card.pr.state !== 'CLOSED') return `pr-${card.pr.number}`;
    // The newest session that is named after this ticket: one started for it alone takes it out of the bundle.
    const session = card.key && card.sessions.find((s) => !s.isArchived && startKeysOf(s).has(card.key.toUpperCase()));
    const n = session ? startKeysOf(session).size : 0;
    return n > 1 && n <= BUNDLE_MAX ? session.id : null;
  };
  const bundles = new Map();
  for (const card of cards) {
    card.together = [];
    const by = card.number != null && builtBy(card);
    if (by) bundles.set(by, [...(bundles.get(by) ?? []), card]);
  }
  for (const bundle of [...bundles.values()].filter((b) => b.length > 1)) {
    const inside = new Set(bundle.map((c) => c.number));
    const outside = [...new Map(bundle.flatMap((c) => c.waitsOn).filter((d) => !inside.has(d.number)).map((d) => [d.ref, d])).values()];
    for (const card of bundle) {
      card.together = bundle.filter((c) => c !== card).sort((a, b) => a.number - b.number).map(({ id, key, name, number, url, wontClose, sensitive, large, unsaidMark }) => ({ id, key, name, number, url, wontClose, ...(sensitive && { sensitive }), ...(large && { large }), ...(unsaidMark && { unsaidMark }) }));
      card.waitsOn = card.column === 'done' ? [] : outside;
    }
  }
}

/**
 * How many open tickets wait for each card (`holdsUp`), also through another ticket, and each one once. A bundle holds up what waits
 * for any of its tickets, and does not count its own. Tickets that wait for each other in a circle are walked once.
 */
function countHeldUp(cards) {
  const waitingFor = new Map();
  for (const c of cards.filter((x) => x.column !== 'done')) {
    for (const d of c.waitsOn) if (d.number != null) waitingFor.set(d.number, [...(waitingFor.get(d.number) ?? []), c.number]);
  }
  for (const card of cards) {
    const own = [card, ...card.together].map((c) => c.number).filter((n) => n != null);
    const reached = new Set(own);
    // A set also visits what is added to it while it is walked, and adds nothing twice.
    for (const n of reached) for (const next of waitingFor.get(n) ?? []) reached.add(next);
    card.heldUpBy = [...reached].filter((n) => !own.includes(n));
    card.holdsUp = card.heldUpBy.length;
  }
}

/** Every dependency or epic item that points at another repository. */
export function externalRefs(issues, repo) {
  const refs = new Map();
  for (const i of issues) {
    const all = [...parseDependencies(i.body), ...parseEpic(i.body).flatMap((g) => g.refs), ...(i.subIssues ?? [])];
    for (const r of all) {
      if (r.repo && r.repo.toLowerCase() !== repo.toLowerCase()) refs.set(`${r.repo}#${r.number}`.toLowerCase(), r);
    }
  }
  return [...refs.values()];
}
