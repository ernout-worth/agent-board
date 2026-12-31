// The numbers of each plan, for "Per plan" on Team (AB-134): over the whole time of a plan and all its tickets. Pure: it gets
// what the board read, reads no file and asks GitHub nothing. It counts with the functions of "The last 14 days", so a plan
// and Team never count in another way. It gives numbers and card ids; the page takes the names from the cards.
import { isLead } from './agents.mjs';
import { testerBugs } from './bugs.mjs';
import { findingsIn, notMeasured, reviewedBy, roundsIn } from './team-numbers.mjs';
import { cutTitle, roleOf, titleOf } from './session-titles.mjs';
import { tokenSteps } from './token-steps.mjs';
import { markOf, workParts } from './tokens.mjs';
import { waitingNumbers } from './waiting-time.mjs';
import { outcomeCounts } from '../public/outcomes.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ALWAYS = { from: 0, to: 8.64e15 };

const prsOf = (card) => [card.pr, ...(card.otherPrs ?? [])].filter(Boolean);
/** Those that count: merged, and of a ticket that is not done also the one that is open. One closed without a merge does not. */
const countedPrs = (card) => prsOf(card).filter((p) => p.mergedAt || (card.column !== 'done' && p.state === 'OPEN'));
/** A pull request of several tickets once: its rounds are those of the plan only one time. */
const oncePerPr = (tickets) => [...new Set(tickets.flatMap((t) => t.prs))].map((pr) => ({ id: String(pr), mergedAt: 0, prs: [pr] }));
const roundsOfList = (list) => list.reduce((n, r) => n + r.rounds, 0);
const mergeTimes = (card) => prsOf(card).map((p) => Date.parse(p.mergedAt ?? '')).filter(Number.isFinite);

/**
 * The plans the board lists, each with its brief and tickets: those whose brief has an epic with a ticket. The tickets are
 * those of that epic that were not dropped.
 */
export function listedPlans(cards, briefs, plans) {
  return (plans ?? []).flatMap((plan) => {
    const brief = briefs.find((b) => b.slug === plan.slug && b.epic);
    const tickets = brief ? cards.filter((c) => c.epic === brief.epic && c.number != null && !c.dropped) : [];
    return tickets.length ? [{ plan, brief, tickets }] : [];
  });
}

/** The ticket ids and pull requests of the listed plans: whose times and review rounds the server has to read too. */
export function planTickets(cards, briefs, plans) {
  const tickets = listedPlans(cards, briefs, plans).flatMap((p) => p.tickets);
  return { ids: tickets.map((c) => c.id), prs: tickets.flatMap((c) => prsOf(c).map((p) => p.number)) };
}

const markFor = (job, subject) => markOf(cutTitle(titleOf(job, subject)));

/** The tickets of the plan that a work of a session names. */
function namedBy(work, session, tickets) {
  const { about, job } = work;
  if (about?.keys?.length) return tickets.filter((c) => about.keys.includes(c.key));
  if (about?.pr) return tickets.filter((c) => prsOf(c).some((p) => p.number === about.pr));
  if (about?.ticket) return tickets.filter((c) => c.number === about.ticket);
  // A title that names no work: the ticket the board shows the session at, by its branch.
  return job ? [] : tickets.filter((c) => c.sessions?.some((s) => s.id === session.id));
}

/** Is this a work for the plan as a whole, by the name in its title? */
function ofBrief({ role, job, about }, brief) {
  const jobs = { architect: ['plan'], designer: ['design'], security: ['securityPlan'] }[role] ?? [];
  return jobs.includes(job) && about?.mark === markFor(job, brief.name);
}

const tensIn = (session, spans) => Object.fromEntries(Object.entries(session.tens ?? {}).filter(([at]) => spans.some((w) => Date.parse(at) >= w.from && Date.parse(at) < w.to)));

/**
 * The look-back session of each plan: a look-back is titled by the project, so only the time `lookback.md` was written says
 * which one wrote it: the session with a look-back at work then, or up to a day before. Gives a map slug -> session id.
 */
function lookbackSessions(sessions, plans) {
  const works = sessions.flatMap((s) => s.works.filter((w) => w.job === 'lookback').map((w) => ({ id: s.kept.id, times: Object.keys(tensIn(s.kept, [w])).map((t) => Date.parse(t)) })));
  return new Map(plans.flatMap((plan) => {
    if (!plan.lookback?.trim() || !plan.lookbackAt) return [];
    const at = Date.parse(plan.lookbackAt);
    let best = null;
    for (const { id, times } of works) {
      for (const time of times) if (time <= at && at - time < DAY && (!best || time > best.time)) best = { id, time };
    }
    return best ? [[plan.slug, best.id]] : [];
  }));
}

/** With nothing counted and something missing it is no 0. */
const measured = (cell) => ({ ...cell, measured: cell.fresh + cell.memory > 0 || !cell.atLeast });
const spent = (cell) => measured({ fresh: cell.fresh, memory: cell.memory ?? 0, sessions: cell.sessions, gone: cell.gone, part: cell.part, atLeast: cell.atLeast, unsure: cell.unsure });

/** `tokenSteps` over all time, of the given blocks of the sessions. */
function stepsOf(list, cards, byPr) {
  const sessions = list.map(({ kept, spans, createdAt, lastActivityAt }) => ({ ...kept, createdAt, lastActivityAt, lead: false, tens: tensIn(kept, spans) }));
  return tokenSteps({ sessions, cards, byPr, periods: { last: ALWAYS, before: { from: 0, to: 0 } } });
}

/** New tokens and those from memory of all steps, also what a coder spent that is building or repair. */
function together(result) {
  const cells = [...result.steps.map((s) => s.last), result.other.last];
  const sum = (key) => cells.reduce((n, c) => n + c[key], 0);
  // A session stands in more than one step, so these are not added: the total counts each session once.
  const { sessions, gone, part, atLeast, unsure } = result.total.last;
  const other = result.other.last;
  return measured({ fresh: sum('fresh'), memory: sum('memory'), sessions: Math.max(sessions, other.sessions), gone: Math.max(gone, other.gone), part: Math.max(part, other.part), atLeast: atLeast || other.atLeast, unsure: Math.max(unsure, other.unsure) });
}

/**
 * The tokens of one plan. `sessions` are all of the project, each with `kept`, `works`, `createdAt` and `lastActivityAt`.
 * Gives { total, steps: [{ step, ... }], other, rows: Map(card id -> numbers), built: ids a coder session names,
 * shared: ids of those in a session with other tickets, lookback: { together } | { unknown } | null }.
 */
function tokensOf({ plan, brief, tickets }, sessions, lookbacks, cards, byPr) {
  const mine = [];
  const own = new Map(tickets.map((c) => [c.id, []]));
  const wrote = lookbacks.get(plan.slug);
  const built = new Set();
  const shared = new Set();
  for (const s of sessions) {
    const spans = [];
    const perTicket = new Map();
    for (const work of s.works) {
      if (work.job === 'lookback') {
        if (s.kept.id === wrote) spans.push(work);
        continue;
      }
      const named = namedBy(work, s.kept, tickets);
      if (!named.length && !ofBrief(work, brief)) continue;
      spans.push(work);
      // A session with several tickets is in no ticket's row: nobody can tell which of them it worked on.
      const alone = named.length === 1 && (work.about?.keys?.length ?? 1) === 1;
      if (alone) perTicket.set(named[0].id, [...(perTicket.get(named[0].id) ?? []), work]);
      for (const c of named) {
        if (!alone) shared.add(c.id);
        if (work.role === 'coder') built.add(c.id);
      }
    }
    if (!spans.length) continue;
    mine.push({ ...s, spans });
    for (const [id, list] of perTicket) own.get(id).push({ ...s, spans: list });
  }
  const all = stepsOf(mine, cards, byPr);
  const rows = new Map([...own].map(([id, list]) => [id, together(stepsOf(list, cards, byPr))]));
  const written = Boolean(plan.lookback?.trim());
  const lookback = !written ? null : wrote ? { together: [...lookbacks].filter(([slug, id]) => id === wrote && slug !== plan.slug).length } : { unknown: true };
  return {
    total: together(all),
    steps: all.steps.filter((row) => row.last.sessions || row.last.atLeast).map((row) => ({ step: row.step, ...spent(row.last) })),
    other: spent(all.other.last),
    rows,
    built,
    shared,
    lookback,
  };
}

/** Why the waiting of a plan is not measured, when none of its tickets is. */
const noWaiting = (began, mergedAt) => (!began || (mergedAt && mergedAt < Date.parse(began)) ? 'kept' : 'followed');

/**
 * One row per listed plan, finished plans first with the newest merge first. `tokens` is { counted, sessions, found } as
 * `tokenNumbers` takes them; `times` is what `readTurns` gives; `prs` are the pull requests as GitHub has them; `reports`,
 * `security`, `byPr`, `unreadable` and `roundsUnread` are as for `teamNumbers`; `tests` are the test reports of the page and
 * `testsUnread` says one of them can't be read, `saved` the clicks on their points.
 *
 * Gives [{ slug, name, epic, finished, total, done, from, mergedAt, rows, findings, outcomes, rounds, conflicts, waiting,
 * bugs, tokens }]. A number the board does not know is null or says why, never 0.
 */
export function planNumbers({ cards, briefs, plans, reports = {}, security = {}, byPr = {}, unreadable = [], roundsUnread = false, tokens = {}, times = {}, prs = [], tests = [], testsUnread = false, saved = [], code = null, now = Date.now() }) {
  const broken = new Set(unreadable.map(Number));
  const reviewed = reviewedBy(reports, security, byPr);
  // Without the kept rounds nobody knows what was repair: every pull request counts as one with a round that can't be read.
  const unsplit = roundsUnread ? cards.flatMap(prsOf).map((p) => p.number) : [...broken];
  // Whole hours, or an open wait would give the page other data on every reading.
  const hour = Math.floor(now / HOUR) * HOUR;
  const { counted, sessions: known = [], found = true } = tokens;
  const byId = new Map(known.map((s) => [s.id, s]));
  const sessions = (found && counted?.sessions || []).flatMap((kept) => {
    const s = byId.get(kept.id);
    if (s && isLead(s, roleOf(s), code)) return [];
    const createdAt = s?.createdAt;
    return [{ kept, createdAt, lastActivityAt: s?.lastActivityAt ?? kept.writtenAt, works: workParts(kept, createdAt ?? Math.min(...Object.keys(kept.tens ?? {}).map((t) => Date.parse(t)))) }];
  });
  // Sessions the board has no numbers of: nobody knows to which plan they belong, so every amount is "at least".
  const has = new Set([...(counted?.sessions ?? []).map((s) => s.id), ...(counted?.unreadable ?? [])]);
  const missing = counted ? (counted.unreadable?.length ?? 0) + known.filter((s) => !has.has(s.id) && s.createdAt < counted.at).length : 0;
  const short = missing > 0 || Boolean(tokens.unread);
  const least = (cell) => (short ? measured({ ...cell, atLeast: true }) : cell);
  const listed = listedPlans(cards, briefs, plans);
  const lookbacks = lookbackSessions(sessions, plans ?? []);
  // Of a report or round that can't be read nobody knows when it came.
  const rounds = { ...byPr, ...Object.fromEntries(unsplit.map((pr) => [pr, { ...byPr[pr], broken: true }])) };

  const out = listed.map((entry) => {
    const { plan, brief, tickets } = entry;
    const finished = tickets.every((c) => c.column === 'done');
    const merged = tickets.flatMap(mergeTimes);
    const mergedAt = merged.length ? Math.max(...merged) : null;
    const opened = tickets.flatMap((c) => prsOf(c).map((p) => Date.parse(p.createdAt ?? ''))).filter(Number.isFinite);
    const counting = tickets.map((c) => ({ id: c.id, mergedAt: Math.max(0, ...mergeTimes(c)), prs: countedPrs(c).map((p) => p.number) }));
    const waits = tickets.flatMap((c) => {
      const end = c.column === 'done' ? Math.max(...mergeTimes(c)) : hour;
      return Number.isFinite(end) ? [{ id: c.id, number: c.number, key: c.key, prs: prsOf(c).map((p) => p.number), mergedAt: end, turns: times.turns?.[c.id] }] : [];
    });
    const waitSessions = counted?.sessions ?? [];
    const waiting = waitingNumbers(waits, waitSessions);
    const findings = findingsIn(counting, reports, security, broken);
    const back = roundsUnread ? null : roundsIn(counting, byPr, reviewed, broken);
    const why = notMeasured({ from: opened.length ? Math.min(...opened) : hour, to: (finished && mergedAt) || now }, times.looked, prs, now);
    const spentOn = found && counted ? tokensOf(entry, sessions, lookbacks, cards, rounds) : null;
    const perPr = back && roundsIn(oncePerPr(counting), byPr, reviewed, broken);
    const rows = tickets.map((card) => {
      const one = counting.find((t) => t.id === card.id);
      const mine = findingsIn([one], reports, security, broken);
      const turned = roundsUnread ? null : roundsIn([one], byPr, reviewed, broken);
      const wait = waits.find((t) => t.id === card.id);
      const own = wait && waitingNumbers([wait], waitSessions);
      const countedRow = spentOn?.rows.get(card.id);
      const tokensOfRow = countedRow && least(countedRow);
      return {
        id: card.id,
        findings: mine.of ? mine.points : null,
        rounds: turned?.of ? { rounds: turned.list[0]?.rounds ?? 0, atLeast: turned.unsure > 0 || Boolean(turned.list[0]?.atLeast) } : null,
        conflicts: why || times.unread?.includes?.(card.id) ? null : times.conflicts?.[card.id]?.length ?? 0,
        // null: not measured. `party` null: it waited on nobody.
        waited: own?.measured ? own.longest[0] ?? { party: null, ms: 0 } : null,
        // What a session with other tickets spent on it is in no row, so what is left is "at least".
        tokens: tokensOfRow && (tokensOfRow.sessions || tokensOfRow.gone) ? { ...tokensOfRow, atLeast: tokensOfRow.atLeast || spentOn.shared.has(card.id) } : null,
        shared: spentOn?.shared.has(card.id) ?? false,
      };
    });
    const lost = tickets.filter((c) => times.unread?.includes?.(c.id)).length;
    const conflicted = tickets.map((c) => times.conflicts?.[c.id] ?? []).filter((list) => list.length);
    // The same conflict is kept with every ticket of its pull request.
    const conflicts = new Set(conflicted.flat().map((c) => `${c.pr} ${c.from}`)).size;
    const bugs = tests.filter((r) => r.brief === plan.slug);
    const { kinds: _, list: __, ...totals } = findings;
    const { rows: ___, built, shared, ...plain } = spentOn ?? {};
    // A finished ticket whose building no session tells: the total misses it.
    const missed = built ? tickets.filter((c) => c.column === 'done' && !built.has(c.id)).length : 0;
    return {
      slug: plan.slug,
      name: brief.name,
      epic: brief.epic,
      finished,
      total: tickets.length,
      done: tickets.filter((c) => c.column === 'done').length,
      from: opened.length ? Math.min(...opened) : null,
      mergedAt,
      rows,
      findings: totals,
      outcomes: (plan.outcomes ?? []).length ? outcomeCounts(plan.outcomes) : null,
      rounds: back && { rounds: roundsOfList(perPr.list), shared: roundsOfList(back.list) > roundsOfList(perPr.list), tickets: back.tickets, of: back.of, unreviewed: back.unreviewed, atLeast: back.atLeast || perPr.list.some((r) => r.atLeast), most: back.list[0] ?? null },
      conflicts: why ? { why } : { count: conflicts, shared: conflicted.flat().length > conflicts, tickets: conflicted.length, unread: lost },
      waiting: waiting.measured
        ? { measured: waiting.measured, notMeasured: tickets.length - waiting.measured, parties: Object.fromEntries(Object.entries(waiting.parties).map(([k, v]) => [k, v.ms])), longest: waiting.longest[0] ?? null }
        : { why: noWaiting(times.began, finished && mergedAt) },
      bugs: { reports: bugs.length, unread: testsUnread || bugs.some((r) => !r.findings), list: testerBugs(bugs, saved, cards).map(({ title, number, url, card, report }) => ({ title, number, url, card, report })) },
      tokens: !found ? { why: 'sessions' } : !counted ? { why: 'unread' }
        : (!plain.total.sessions && !plain.total.gone) || !plain.total.measured ? (missing ? { why: 'missing', missing } : { why: 'gone' })
        : {
          ...plain,
          total: least({ ...plain.total, atLeast: plain.total.atLeast || missed > 0 || Boolean(counted.counting) }),
          steps: plain.steps.map(least),
          other: least(plain.other),
          missed,
          missing,
          unreadSessions: Boolean(tokens.unread),
          roundsUnread,
          counting: Boolean(counted.counting),
        },
    };
  });
  return out.sort((a, b) => b.finished - a.finished || (a.finished ? (b.mergedAt ?? 0) - (a.mergedAt ?? 0) : a.name.localeCompare(b.name)));
}
