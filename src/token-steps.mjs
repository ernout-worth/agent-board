// Where the tokens go (AB-129): which step of the process each session worked on, and how many tokens each step and each
// ticket took per period. Pure: it gets the numbers that src/tokens.mjs keeps, the cards of the board and the review rounds,
// reads no file and gives numbers, steps and card ids only. New tokens and those from memory are never added up.
// What the board can't know it says: `gone`, `part` and `split` count the sessions that make a number "at least".
import { roundsOf } from './rounds.mjs';
import { keysAtStart } from './session-titles.mjs';

/** The steps, in the order of the process. */
export const STEPS = ['brief', 'design', 'plan', 'build', 'review', 'repair', 'lookback'];
/** At most this many tickets are named. */
export const MOST = 5;
/** A ticket stands out from this many times the middle one on, when there are at least so many finished tickets to compare with. */
export const TIMES = 3;
export const ENOUGH = 5;

const PERIODS = ['last', 'before'];
const ALWAYS = [-Infinity, Infinity];

const time = (value) => {
  const t = typeof value === 'number' ? value : Date.parse(value ?? '');
  return Number.isFinite(t) ? t : null;
};
const list = (value) => (Array.isArray(value) ? value : []);
const prsOf = (card) => [card.pr, ...(card.otherPrs ?? [])].filter(Boolean).map((p) => p.number);

/** The step of a session that is in one step only, or null. A coder is in two: see `partsOf`. */
export function stepOf({ role, job } = {}) {
  // No title says this yet: a brief is written in the chat with the lead.
  if (role === 'brief' || job === 'brief') return 'brief';
  if (role === 'designer') return 'design';
  if (role === 'architect') return { plan: 'plan', lookback: 'lookback' }[job] ?? null;
  return role === 'reviewer' || role === 'security' ? 'review' : null;
}

/** A request that sends the ticket back after a review. One about only a merge conflict can come before the first report. */
const asksRepair = (fix) => Boolean(fix && fix.kind !== 'reviewed' && (list(fix.findings).length || list(fix.securityFindings).length || list(fix.answers).length || fix.note));

/**
 * When the first report about a pull request of this ticket came: { at, sure }, `at` null when there was none. It is not
 * `sure` when an earlier report can be lost: then a part of what counts as building was repair. `byPr` as `readRounds` gives it.
 */
export function firstReport(card, byPr = {}) {
  let at = null;
  let sure = true;
  for (const pr of prsOf(card)) {
    const { reports = [], security = [], fixes = [], request = null, broken = false } = byPr[pr] ?? {};
    const asked = [...fixes, request].filter(asksRepair);
    const all = [...reports, ...security];
    const times = [...all.map((r) => time(r?.createdAt)), ...asked.map((f) => time(f.requestedAt))].filter((t) => t !== null);
    if (times.length) at = Math.min(at ?? Infinity, ...times);
    // The oldest one that is left names something that is solved already, so there was one before it.
    const later = [reports[0], security[0]].some((r) => list(r?.findings).some((f) => f?.status === 'resolved'));
    if (broken || later || asksRepair(request) || fixes.some((f) => f?.late) || (asked.length && !all.length) || (all.length && !times.length)) sure = false;
  }
  return { at, sure };
}

/** The tickets of a session: { cards, several, whole }. `whole` is false when it names a ticket that is not on the board. */
function ticketsOf({ id, about, job }, cards) {
  const keys = about?.keys ?? (job === 'design' ? keysAtStart(about?.name ?? '') : []);
  let found;
  if (keys.length) found = cards.filter((c) => keys.includes(c.key));
  else if (about?.pr) found = cards.filter((c) => prsOf(c).includes(about.pr));
  else if (about?.ticket) found = cards.filter((c) => c.number === about.ticket);
  // Its title says no work at all: the ticket the board shows it at, by its branch.
  else found = job ? [] : cards.filter((c) => c.sessions?.some((s) => s.id === id));
  return { cards: found, several: keys.length > 1 || found.length > 1, whole: keys.every((key) => found.some((c) => c.key === key)) };
}

/**
 * Where the tokens of a session belong, as { parts: [{ step, from, to }], sure }. `step` is one of STEPS, 'lead' or 'other'.
 * A coder builds until the first report and repairs after it. With tickets in pull requests of their own nobody can tell
 * which one it worked on between the first report about one and the first about the last: that is 'other'.
 */
export function partsOf(session, cards, byPr = {}) {
  const whole = (step) => ({ parts: [{ step, from: ALWAYS[0], to: ALWAYS[1] }], sure: true });
  if (session.lead) return whole('lead');
  if (session.role !== 'coder') return whole(stepOf(session) ?? 'other');
  const tickets = ticketsOf(session, cards);
  if (!tickets.cards.length) return whole('other');
  const firsts = tickets.cards.map((c) => firstReport(c, byPr));
  const times = firsts.map((f) => f.at ?? Infinity);
  const [first, last] = [Math.min(...times), tickets.whole ? Math.max(...times) : Infinity];
  const parts = [{ step: 'build', from: ALWAYS[0], to: first }, { step: 'other', from: first, to: last }, { step: 'repair', from: last, to: ALWAYS[1] }];
  return { parts: parts.filter((p) => p.from < p.to), sure: firsts.every((f) => f.sure) };
}

const cell = () => ({ fresh: 0, memory: 0, sessions: new Set(), gone: new Set(), part: new Set(), split: new Set() });
const cells = () => ({ last: cell(), before: cell() });

/** A cell as numbers. `measured` is false when nothing was counted and something is missing: then it is no 0. */
function said({ fresh, memory, sessions, gone, part, split }, splitCounts = false) {
  const atLeast = gone.size + part.size > 0 || (splitCounts && split.size > 0);
  return { fresh, memory, sessions: sessions.size, gone: gone.size, part: part.size, split: split.size, atLeast, measured: fresh + memory > 0 || !atLeast };
}

const middle = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/** The ticket that took far more than the others, or null. `rows` are the tickets of the last period, the most first. */
function standsOut(rows, finished, cards, byPr) {
  const [top] = rows;
  // One that took nothing here, or of which something is missing, would make the middle one too low.
  const compare = rows.filter((r) => finished.has(r.id) && !r.atLeast);
  if (!top || compare.length < ENOUGH || top.fresh < TIMES * middle(compare.map((r) => r.fresh))) return null;
  const found = prsOf(cards.find((c) => c.id === top.id)).map((pr) => roundsOf(pr, byPr));
  return {
    id: top.id,
    fresh: top.fresh,
    repair: top.repair,
    // Of a ticket with something missing nobody knows what more than half is.
    mostRepair: !top.atLeast && top.repair > top.fresh / 2,
    rounds: found.reduce((n, r) => n + r.rounds, 0),
    roundsAtLeast: found.some((r) => r.atLeast),
  };
}

/**
 * `sessions` are what src/tokens.mjs keeps of each session of the project, with its `id`, `createdAt`, `lastActivityAt` and
 * `lead` (whether it is the lead). `finished` are the ids of the tickets finished in the last period, `periods` as
 * `periodsAt` gives them, `counting` whether the first count is still going on.
 *
 * Gives { counting, steps: [{ step, last, before }], total, lead, other: { last, before }, most, tickets }. Each last and before is
 * { fresh, memory, sessions, gone, part, split, atLeast, measured }: `gone` sessions were never counted, of `part` something is
 * missing, and of `split` a part of the building may have been repair. A total has no `memory`. The brief has `inLead` when no session of its own wrote one.
 * `most` is { step, sure } or null: not `sure` when another step can have taken more. `tickets` is { list: [{ id, fresh, memory, repair, atLeast }], several, atLeast,
 * standsOut }, all of the last period.
 */
export function tokenSteps({ sessions, cards, byPr = {}, finished = [], periods, counting = false }) {
  const rows = Object.fromEntries([...STEPS, 'lead', 'other'].map((step) => [step, cells()]));
  const total = cells();
  const tickets = new Map(); // card id -> { all, repair }
  const several = cell();

  for (const s of sessions) {
    const { parts, sure } = partsOf(s, cards, byPr);
    const tens = Object.entries(s.tens ?? {}).map(([at, [fresh, memory]]) => ({ at: Date.parse(at), fresh, memory }));
    const missing = s.gone ? 'gone' : s.missing || s.unread || s.broken ? 'part' : null;
    // When it can have used what is missing. Not known: at any time.
    const [born, died] = [time(s.createdAt) ?? 0, time(s.lastActivityAt) || Infinity];
    const own = s.lead ? { cards: [] } : ticketsOf(s, cards);

    for (const { step, from, to } of parts) {
      for (const name of PERIODS) {
        const [start, end] = [Math.max(from, periods[name].from), Math.min(to, periods[name].to)];
        if (start >= end) continue;
        // Ten minutes count whole where they begin, so a step or a day is right to ten minutes.
        const used = tens.filter((t) => t.at >= start && t.at < end);
        const fresh = used.reduce((n, t) => n + t.fresh, 0);
        const memory = used.reduce((n, t) => n + t.memory, 0);
        const lost = missing && born < end && died >= start ? missing : null;
        const into = [rows[step][name]];
        if (STEPS.includes(step)) into.push(total[name]);
        let ticket = null;
        if (name === 'last' && own.several) into.push(several);
        else if (name === 'last' && own.cards.length) {
          const { id } = own.cards[0];
          if (!tickets.has(id)) tickets.set(id, { all: cell(), repair: 0 });
          ticket = tickets.get(id);
          into.push(ticket.all);
        }
        for (const c of into) {
          c.fresh += fresh;
          c.memory += memory;
          if (fresh + memory > 0) c.sessions.add(s.id);
          if (lost) c[lost].add(s.id);
        }
        if (ticket && step === 'repair') ticket.repair += fresh;
        if (!sure && step === 'build' && fresh + memory > 0) for (const c of [rows.build[name], rows.repair[name]]) c.split.add(s.id);
      }
    }
  }

  const both = (row, change = (c) => said(c)) => ({ last: change(row.last), before: change(row.before) });
  const steps = STEPS.map((step) => {
    const row = { step, ...both(rows[step], (c) => said(c, step === 'repair')) };
    const own = PERIODS.some((name) => row[name].sessions || row[name].atLeast);
    return step === 'brief' ? { ...row, inLead: !own } : row;
  });
  const [first, second] = [...steps].sort((a, b) => b.last.fresh - a.last.fresh);
  const all = [...tickets].map(([id, t]) => {
    const { fresh, memory, atLeast } = said(t.all);
    return { id, fresh, memory, repair: t.repair, atLeast };
  });
  const most = all.filter((r) => r.fresh > 0).sort((a, b) => b.fresh - a.fresh);
  return {
    counting,
    steps,
    total: both(total, (c) => {
      const { memory, ...rest } = said(c);
      return rest;
    }),
    lead: both(rows.lead),
    other: both(rows.other),
    most: first.last.fresh > second.last.fresh ? { step: first.step, sure: steps.every((r) => r === first || !r.last.atLeast) } : null,
    tickets: { list: most.slice(0, MOST), several: said(several), atLeast: all.some((r) => r.atLeast), standsOut: standsOut(most, new Set(finished), cards, byPr) },
  };
}
