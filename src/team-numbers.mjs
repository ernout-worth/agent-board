// The numbers of "The last 14 days" on Team (AB-127): repair rounds and findings of the finished tickets, per period. Pure:
// it gets the cards of the board, the reports and the review rounds, reads no file and asks GitHub nothing. It gives
// numbers and card ids; the page takes the names from the cards.
import { isLead } from './agents.mjs';
import { periodOf, periodsAt } from './periods.mjs';
import { findingsOf, kindOf, NO_KIND } from './review-stats.mjs';
import { roundsOf } from './rounds.mjs';
import { roleOf } from './session-titles.mjs';
import { tokenSteps } from './token-steps.mjs';
import { stillWaiting, waitingNumbers } from './waiting-time.mjs';
import { KIND_KEYS } from '../public/kinds.js';

/** A kind is named as the one that comes back the most from this many tickets and this many pull requests on: one shared one is once. */
export const COMES_BACK = 2;

/** Only a merged pull request has a time of merge. */
const mergedPrs = (card) => [card.pr, ...(card.otherPrs ?? [])].filter((p) => p && Number.isFinite(Date.parse(p.mergedAt)));

/**
 * The finished tickets: on Done, not dropped, with a merged pull request. A pull request without a ticket is none. Each
 * comes with those pull requests and the time of the last merge: the day it belongs to.
 */
export function finishedTickets(cards) {
  return cards.flatMap((card) => {
    if (card.column !== 'done' || card.dropped || card.number == null) return [];
    const prs = mergedPrs(card);
    return prs.length ? [{ id: card.id, prs: prs.map((p) => p.number), mergedAt: Math.max(...prs.map((p) => Date.parse(p.mergedAt))) }] : [];
  });
}

/** The pull requests of the finished tickets of the two periods: the only ones whose review rounds are asked for. */
export function prsOfPeriods(cards, now = Date.now()) {
  const periods = periodsAt(now);
  return new Set(finishedTickets(cards).filter((t) => periodOf(t.mergedAt, periods)).flatMap((t) => t.prs));
}

/** The most first; with the same number the ticket that was merged last. */
const most = (list, key) => [...list].sort((a, b) => b[key] - a[key] || b.mergedAt - a.mergedAt).map(({ mergedAt, ...row }) => row);

/** Does the board know a review of this pull request? */
export const reviewedBy = (reports, security, byPr) => (pr) => Boolean(reports[pr] || security[pr] || byPr[pr]?.reports?.length || byPr[pr]?.security?.length);

/** `of` are the tickets the board knows a review or a round of; `unreviewed` the others, which say nothing about rounds. */
export function roundsIn(tickets, byPr, reviewed, unreadable) {
  const all = tickets.map((t) => {
    const found = t.prs.map((pr) => roundsOf(pr, byPr));
    // A report that can't be read may hold a round that nothing else shows.
    const atLeast = found.some((r) => r.atLeast) || t.prs.some((pr) => unreadable.has(pr));
    return { id: t.id, mergedAt: t.mergedAt, rounds: found.reduce((n, r) => n + r.rounds, 0), atLeast, seen: atLeast || t.prs.some(reviewed) };
  });
  const rows = all.filter((r) => r.rounds > 0 || r.seen).map(({ seen, ...row }) => row);
  const list = most(rows.filter((r) => r.rounds > 0), 'rounds');
  // A ticket that may have had a round that nothing shows makes the total "at least" too.
  // For these the board can't tell whether there was a round (AB-132).
  const unsure = rows.filter((r) => r.atLeast && !r.rounds).length;
  return { tickets: list.length, of: rows.length, unreviewed: tickets.length - rows.length, atLeast: unsure > 0, unsure, list };
}

/**
 * The findings of the reports and security reports of these tickets. A ticket without any report is not counted, and
 * neither is one with a report that can't be read, or its number would be too low: `of` are the counted ones, `noReport`
 * and `unread` the others. A pull request of several tickets gives its findings to each of them, and counts once in
 * `points`; `shared` says that happened. `kinds` has per kind { points, tickets, prs }.
 */
export function findingsIn(tickets, reports, security, unreadable) {
  const counted = new Set(); // pull requests whose findings are in the total
  const kinds = new Map();
  const rows = [];
  let points = 0;
  let noReport = 0;
  let unread = 0;
  let shared = false;
  for (const t of tickets) {
    if (t.prs.some((pr) => unreadable.has(pr))) {
      unread += 1;
      continue;
    }
    if (!t.prs.some((pr) => reports[pr] || security[pr])) {
      noReport += 1;
      continue;
    }
    let count = 0;
    const seen = new Set();
    for (const pr of t.prs) {
      const found = [...findingsOf(reports[pr]), ...findingsOf(security[pr])];
      count += found.length;
      const fresh = !counted.has(pr);
      counted.add(pr);
      if (fresh) points += found.length;
      else if (found.length) shared = true;
      for (const f of found) {
        const kind = kindOf(f);
        const c = kinds.get(kind) ?? { points: 0, tickets: 0, prs: new Set() };
        c.prs.add(pr);
        kinds.set(kind, c);
        if (fresh) c.points += 1;
        if (!seen.has(kind)) c.tickets += 1;
        seen.add(kind);
      }
    }
    rows.push({ id: t.id, mergedAt: t.mergedAt, count });
  }
  const list = most(rows.filter((r) => r.count > 0), 'count');
  return { points, tickets: list.length, of: rows.length, noReport, unread, shared, list, kinds };
}

/**
 * `cards` are those of the board, `reports` and `security` as `readReports` gives them, `byPr` as `readRounds` does.
 * `unreadable` are the pull requests with a report or security report that can't be read (`unreadableReviews` and
 * `unreadableSecurity` of `readReports`). With `roundsUnread` the kept rounds could not be read, and `rounds` is null.
 * Gives { periods, any (was a ticket ever finished), finished: { last, before }, rounds: { last, before },
 * findings: { last, before }, kinds: [{ kind, last, before }], comesBack: { kind, tickets } or null }.
 */
export function teamNumbers({ cards, reports = {}, security = {}, byPr = {}, unreadable = [], roundsUnread = false, now = Date.now() }) {
  const broken = new Set(unreadable.map(Number));
  const reviewed = reviewedBy(reports, security, byPr);
  const periods = periodsAt(now);
  const all = finishedTickets(cards);
  const inPeriod = (name) => all.filter((t) => periodOf(t.mergedAt, periods) === name);
  const [last, before] = [inPeriod('last'), inPeriod('before')];
  const findings = { last: findingsIn(last, reports, security, broken), before: findingsIn(before, reports, security, broken) };
  const none = { points: 0, tickets: 0, prs: new Set() };
  // The fixed order of the kinds, then the findings without a kind.
  const kinds = [...KIND_KEYS, NO_KIND]
    .filter((kind) => findings.last.kinds.has(kind) || findings.before.kinds.has(kind))
    .map((kind) => ({ kind, last: findings.last.kinds.get(kind) ?? none, before: findings.before.kinds.get(kind) ?? none }));
  const counts = ({ points, tickets }) => ({ points, tickets });
  const top = kinds
    .filter((k) => k.kind !== NO_KIND && k.last.tickets >= COMES_BACK && k.last.prs.size >= COMES_BACK)
    .sort((a, b) => b.last.tickets - a.last.tickets || b.last.points - a.last.points)[0];
  for (const period of Object.values(findings)) delete period.kinds;
  return {
    periods,
    any: all.length > 0,
    finished: { last: last.length, before: before.length },
    // Without the kept rounds nothing is said about them: not that there was none.
    rounds: roundsUnread ? null : { last: roundsIn(last, byPr, reviewed, broken), before: roundsIn(before, byPr, reviewed, broken) },
    findings,
    kinds: kinds.map((k) => ({ kind: k.kind, last: counts(k.last), before: counts(k.before) })),
    comesBack: top ? { kind: top.kind, tickets: top.last.tickets } : null,
  };
}

/**
 * The pull requests whose review rounds say what was building and what was repair (AB-129): those of `prsOfPeriods`, and of every ticket
 * whose pull request was not merged before the two periods.
 */
export function prsForTokens(cards, now = Date.now()) {
  const { from } = periodsAt(now).before;
  return new Set([...prsOfPeriods(cards, now), ...cards.flatMap((c) => [c.pr, ...(c.otherPrs ?? [])]).filter((p) => p && !(Date.parse(p.mergedAt) < from)).map((p) => p.number)]);
}

/**
 * "Where the tokens go" on Team (AB-129): what `tokenSteps` gives, with `missing` (sessions the board has no numbers of) and `roundsUnread`.
 * `counted` is what `readCounted` gives, `sessions` are those of Team (`teamSessionsOf`), `found` and `unread` whether they could be read.
 * The rest is as for `teamNumbers`. Gives { unknown: 'sessions' | 'numbers' } when the sessions or the kept numbers can't be read at all.
 */
export function tokenNumbers({ counted, sessions = [], found = true, unread = false, cards, byPr = {}, unreadable = [], roundsUnread = false, code = null, now = Date.now() }) {
  if (!counted) return { unknown: 'numbers' };
  if (!found) return { unknown: 'sessions' };
  const periods = periodsAt(now);
  const known = new Map(sessions.map((s) => [s.id, s]));
  const has = new Set([...counted.sessions.map((s) => s.id), ...counted.unreadable]);
  // Made before the last count and used since, and still without a file: it could not be counted. A newer one has its turn within ten minutes.
  const skipped = sessions.filter((s) => !has.has(s.id) && s.createdAt < counted.at && s.lastActivityAt >= periods.before.from);
  const broken = roundsUnread ? cards.flatMap((c) => [c.pr, ...(c.otherPrs ?? [])]).filter(Boolean).map((p) => p.number) : unreadable;
  const result = tokenSteps({
    sessions: counted.sessions.map((kept) => {
      const s = known.get(kept.id);
      // Claude does not have it any more: what is missing of it is missing up to when its file was last written.
      return { ...kept, createdAt: s?.createdAt, lastActivityAt: s?.lastActivityAt ?? kept.writtenAt, lead: Boolean(s && isLead(s, roleOf(s), code)) };
    }),
    cards,
    // Of a report or round that can't be read nobody knows when it came.
    byPr: { ...byPr, ...Object.fromEntries(broken.map((pr) => [pr, { ...byPr[pr], broken: true }])) },
    finished: finishedTickets(cards).filter((t) => periodOf(t.mergedAt, periods) === 'last').map((t) => t.id),
    periods,
    counting: counted.counting,
  });
  return { ...result, missing: counted.unreadable.length + skipped.length, unread, roundsUnread };
}

/**
 * The tickets "What work waits on" (AB-130) looks at: `finished` of the two periods, and `open` of those not done and not
 * dropped. Only their times have to be read.
 */
export function ticketsForWaiting(cards, now = Date.now()) {
  const periods = periodsAt(now);
  const byId = new Map(cards.map((c) => [c.id, c]));
  // Every pull request, also one closed without a merge: work on it was work on the ticket.
  const ticket = (card) => ({ id: card.id, number: card.number, key: card.key, prs: [card.pr, ...(card.otherPrs ?? [])].filter(Boolean).map((p) => p.number) });
  return {
    finished: finishedTickets(cards).filter((t) => periodOf(t.mergedAt, periods)).map((t) => ({ ...ticket(byId.get(t.id)), mergedAt: t.mergedAt })),
    open: cards.filter((c) => c.number != null && c.column !== 'done' && !c.dropped).map(ticket),
  };
}

/**
 * "What work waits on" on Team: `turns` per card id and `began` as `readTurns` (src/recorder.mjs) gives them, `counted` as
 * `readCounted` does, or nothing when it could not be read. Gives what `waitingHtml` (public/waiting-time.js) takes.
 */
export function waitingPeriods({ cards, turns = {}, began = null, counted, now = Date.now() }) {
  const periods = periodsAt(now);
  const { finished, open } = ticketsForWaiting(cards, now);
  const timed = (t) => ({ ...t, turns: turns[t.id] });
  const sessions = counted?.sessions ?? [];
  const inPeriod = (name) => waitingNumbers(finished.filter((t) => periodOf(t.mergedAt, periods) === name).map(timed), sessions);
  return {
    last: inPeriod('last'),
    before: inPeriod('before'),
    still: stillWaiting(open.map(timed), sessions, now),
    began,
    unreadSessions: counted ? counted.unreadable.length : null,
    counting: Boolean(counted?.counting),
  };
}

/** From this long without a look on, what happened in the meantime may have been missed (AB-128). */
const OFF = 24 * 3_600_000;

/** Why the conflicts of this period can't be counted, or null. */
export function notMeasured(period, looked, prs, now) {
  if (looked === null) return { kind: 'unread' };
  if (!looked) return { kind: 'never' };
  const began = Date.parse(looked.began);
  if (began > period.from) return { kind: 'since', at: began };
  // A computer that is off while nothing happens misses nothing: only a gap in which a pull request was opened or merged counts.
  const events = prs.flatMap((p) => [p.createdAt, p.mergedAt]).map((t) => Date.parse(t ?? '')).filter(Number.isFinite);
  const starts = [began, ...looked.stretches.map((s) => Date.parse(s.until))];
  const ends = [...looked.stretches.map((s) => Date.parse(s.from)), now];
  for (let i = 0; i < starts.length; i++) {
    const [from, to] = [starts[i], ends[i]];
    if (to - from >= OFF && from < period.to && to > period.from && events.some((t) => t > from && t < to)) return { kind: 'off', from, to };
  }
  return null;
}

/**
 * "Merge conflicts" on Team (AB-128). `conflicts` per card id, `unread` and `looked` as `readTurns` (src/recorder.mjs) gives
 * them, `prs` the pull requests as GitHub has them. Gives per period { why, of, tickets, list: [{ id, count }], unread }:
 * `why` is null, or why it is not measured: { kind: 'since', at }, { kind: 'off', from, to }, { kind: 'never' } or
 * { kind: 'unread' }. `of` are the finished tickets, `unread` how many of them have a file that can't be read.
 */
export function conflictPeriods({ cards, conflicts = {}, unread = [], looked, prs = [], now = Date.now() }) {
  const periods = periodsAt(now);
  const finished = finishedTickets(cards);
  const inPeriod = (name) => {
    const tickets = finished.filter((t) => periodOf(t.mergedAt, periods) === name);
    const list = most(tickets.map((t) => ({ id: t.id, mergedAt: t.mergedAt, count: conflicts[t.id]?.length ?? 0 })).filter((r) => r.count > 0), 'count');
    return { why: notMeasured(periods[name], looked, prs, now), of: tickets.length, tickets: list.length, list, unread: tickets.filter((t) => unread.includes(t.id)).length };
  };
  return { last: inPeriod('last'), before: inPeriod('before') };
}
