// The numbers of "The last 14 days" on Team (AB-127): repair rounds and findings of the finished tickets, per period. Pure:
// it gets the cards of the board, the reports and the review rounds, reads no file and asks GitHub nothing. It gives
// numbers and card ids; the page takes the names from the cards.
import { periodOf, periodsAt } from './periods.mjs';
import { findingsOf, kindOf, NO_KIND } from './review-stats.mjs';
import { roundsOf } from './rounds.mjs';
import { KIND_KEYS } from '../public/kinds.js';

/** A kind is named as the one that comes back the most from this many tickets on. */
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

/** The most first; with the same number the ticket that was merged last. */
const most = (list, key) => [...list].sort((a, b) => b[key] - a[key] || b.mergedAt - a.mergedAt).map(({ mergedAt, ...row }) => row);

function roundsIn(tickets, byPr) {
  const rows = tickets.map((t) => {
    const all = t.prs.map((pr) => roundsOf(pr, byPr));
    return { id: t.id, mergedAt: t.mergedAt, rounds: all.reduce((n, r) => n + r.rounds, 0), atLeast: all.some((r) => r.atLeast) };
  });
  const list = most(rows.filter((r) => r.rounds > 0), 'rounds');
  // A ticket that may have had a round that nothing shows makes the total "at least" too.
  return { tickets: list.length, of: tickets.length, atLeast: rows.some((r) => r.atLeast && !r.rounds), list };
}

/**
 * The findings of the reports and security reports of these tickets. A ticket without any report is not counted: `of` are
 * those with one, `noReport` the others. A pull request of several tickets gives its findings to each of them, and counts
 * once in `points`. `kinds` has per kind { points, tickets }.
 */
function findingsIn(tickets, reports, security) {
  const counted = new Set(); // pull requests whose findings are in the total
  const kinds = new Map();
  const rows = [];
  let points = 0;
  let noReport = 0;
  for (const t of tickets) {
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
      for (const f of found) {
        const kind = kindOf(f);
        const c = kinds.get(kind) ?? { points: 0, tickets: 0 };
        kinds.set(kind, c);
        if (fresh) c.points += 1;
        if (!seen.has(kind)) c.tickets += 1;
        seen.add(kind);
      }
    }
    rows.push({ id: t.id, mergedAt: t.mergedAt, count });
  }
  const list = most(rows.filter((r) => r.count > 0), 'count');
  return { points, tickets: list.length, of: rows.length, noReport, list, kinds };
}

/**
 * `cards` are those of the board, `reports` and `security` as `readReports` gives them, `byPr` as `readRounds` does.
 * Gives { periods, any (was a ticket ever finished), finished: { last, before }, rounds: { last, before },
 * findings: { last, before }, kinds: [{ kind, last, before }], comesBack: { kind, tickets } or null }.
 */
export function teamNumbers({ cards, reports = {}, security = {}, byPr = {}, now = Date.now() }) {
  const periods = periodsAt(now);
  const all = finishedTickets(cards);
  const inPeriod = (name) => all.filter((t) => periodOf(t.mergedAt, periods) === name);
  const [last, before] = [inPeriod('last'), inPeriod('before')];
  const findings = { last: findingsIn(last, reports, security), before: findingsIn(before, reports, security) };
  const none = { points: 0, tickets: 0 };
  // The fixed order of the kinds, then the findings without a kind.
  const kinds = [...KIND_KEYS, NO_KIND]
    .filter((kind) => findings.last.kinds.has(kind) || findings.before.kinds.has(kind))
    .map((kind) => ({ kind, last: findings.last.kinds.get(kind) ?? none, before: findings.before.kinds.get(kind) ?? none }));
  const top = kinds
    .filter((k) => k.kind !== NO_KIND && k.last.tickets >= COMES_BACK)
    .sort((a, b) => b.last.tickets - a.last.tickets || b.last.points - a.last.points)[0];
  for (const period of Object.values(findings)) delete period.kinds;
  return {
    periods,
    any: all.length > 0,
    finished: { last: last.length, before: before.length },
    rounds: { last: roundsIn(last, byPr), before: roundsIn(before, byPr) },
    findings,
    kinds,
    comesBack: top ? { kind: top.kind, tickets: top.last.tickets } : null,
  };
}
