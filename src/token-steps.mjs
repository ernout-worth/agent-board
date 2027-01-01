// Where the tokens go (AB-129): which step of the process each session worked on, and how many tokens each step and each
// ticket took per period. Pure: it gets the numbers that src/tokens.mjs keeps, the cards of the board and the review rounds,
// reads no file and gives numbers, steps and card ids only. New tokens and those from memory are never added up.
// What the board can't know it says: `gone`, `part` and `split` count the sessions that make a number "at least", and `unsure`
// those whose tokens are known while the board did not see what they worked on then (AB-301).
import { roundsOf } from './rounds.mjs';
import { workParts } from './tokens.mjs';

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
    const found = [...all.map((r) => time(r?.createdAt)), ...asked.map((f) => time(f.requestedAt))];
    const times = found.filter((t) => t !== null);
    if (times.length) at = Math.min(at ?? Infinity, ...times);
    // The oldest one that is left names something that is solved already, so there was one before it.
    const later = [reports[0], security[0]].some((r) => list(r?.findings).some((f) => f?.status === 'resolved'));
    if (broken || later || asksRepair(request) || fixes.some((f) => f?.late) || (asked.length && !all.length) || found.includes(null)) sure = false;
  }
  return { at, sure };
}

/** The tickets of a session in one of its parts: { cards, several, whole }. `whole` is false when it names a ticket that is not on the board. */
function ticketsOf({ id, about, job }, cards) {
  const keys = job === 'ticket' || job === 'design' ? (about.keys ?? []) : [];
  let found;
  if (keys.length) found = cards.filter((c) => keys.includes(c.key));
  else if (about?.pr) found = cards.filter((c) => prsOf(c).includes(about.pr));
  else if (about?.ticket) found = cards.filter((c) => c.number === about.ticket);
  // Its title says no work at all: the ticket the board shows it at, by its branch.
  else found = job ? [] : cards.filter((c) => c.sessions?.some((s) => s.id === id));
  return { cards: found, several: keys.length > 1 || found.length > 1, whole: keys.every((key) => found.some((c) => c.key === key)) };
}

/**
 * Where the tokens of one work of a session belong (the session with the `role`, `job` and `about` of that work), as { parts: [{ step, from, to }], sure }. `step` is one of STEPS, 'lead' or 'other'.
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

/** What a session worked on after each other, as `workParts` gives it, each with why it is not sure: 'early', 'off' or null. The lead is one whole. */
function worksOf(s) {
  if (s.lead) return [{ from: ALWAYS[0], to: ALWAYS[1], doubt: null }];
  // Not known when it was made: then it was there from its first tokens on, and before that nothing can be in doubt.
  return workParts(s, time(s.createdAt) ?? Math.min(...Object.keys(s.tens ?? {}).map(Date.parse))).map((w) => ({ ...w, doubt: w.sure ? null : w.from === ALWAYS[0] ? 'early' : 'off' }));
}

const cell = () => ({ fresh: 0, memory: 0, doubt: 0, sessions: new Set(), gone: new Set(), part: new Set(), split: new Set(), early: new Set(), off: new Set() });
const cells = () => ({ last: cell(), before: cell() });

/** A cell as numbers. `measured` is false when nothing was counted and something is missing: then it is no 0. */
function said({ fresh, memory, doubt, sessions, gone, part, split, early, off }, splitCounts = false) {
  const atLeast = gone.size + part.size > 0 || (splitCounts && split.size > 0);
  const unsure = { unsure: new Set([...early, ...off]).size, early: early.size, off: off.size, doubt };
  return { fresh, memory, sessions: sessions.size, gone: gone.size, part: part.size, split: split.size, ...unsure, atLeast, measured: fresh + memory > 0 || !atLeast };
}

const middle = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/**
 * The ticket that took far more than the others, or null. `rows` are the tickets of the last period, the most first, also those
 * of which nothing was counted and something is missing. `doubt` is how many new tokens of that period can be of another ticket
 * than where they count. `rest` are the ids of the tickets that took more than their row says: in a session with other tickets, or before
 * the last period. `older` are those of which a part of the work is from before the last period.
 */
function standsOut(rows, finished, cards, byPr, doubt, rest, older, since) {
  const top = rows.find((r) => !r.unsure);
  // Of a ticket in `rest` only a part is seen, and that would make the middle one too low. Is something missing here too, then it can have been the largest.
  const compare = rows.filter((r) => finished.has(r.id) && (!rest.has(r.id) || r.atLeast));
  if (!top || compare.filter((r) => !r.unsure && !r.atLeast).length < ENOUGH) return null;
  // One of which something is missing can have been the largest. What is in doubt can lift the middle one by that much, and not more.
  if (top.fresh < TIMES * (middle(compare.map((r) => (r.atLeast ? Infinity : r.fresh))) + doubt)) return null;
  const card = cards.find((c) => c.id === top.id);
  const found = prsOf(card).map((pr) => roundsOf(pr, byPr));
  // A report from before says the same, also when the board never saw the session that built it.
  const before = older.has(top.id) || (firstReport(card, byPr).at ?? Infinity) < since;
  return {
    id: top.id,
    fresh: top.fresh,
    repair: top.repair,
    // Of a ticket with something missing, or with work from before, nobody knows what more than half is. What is in doubt can be its building.
    mostRepair: !before && !top.atLeast && top.repair > (top.fresh + doubt) / 2,
    rounds: found.reduce((n, r) => n + r.rounds, 0),
    roundsAtLeast: found.some((r) => r.atLeast),
  };
}

/**
 * `sessions` are what src/tokens.mjs keeps of each session of the project, with its `id`, `createdAt`, `lastActivityAt` and
 * `lead` (whether it is the lead). `finished` are the ids of the tickets finished in the last period, `periods` as
 * `periodsAt` gives them, `counting` whether the first count is still going on. For a session that Claude does not have any more
 * `lastActivityAt` is when its file was last written: without a time, what is missing of it would be missing in every period for ever.
 *
 * Gives { counting, steps: [{ step, last, before }], total, lead, other: { last, before }, most, tickets }. Each last and before is
 * { fresh, memory, sessions, gone, part, split, unsure, early, off, doubt, atLeast, measured }: `gone` sessions were never counted,
 * of `part` something is missing, and of `split` a part of the building may have been repair. Of `unsure` sessions tokens count here
 * that can be of other work: `early` from before the board first saw what it worked on, `off` from while the board was off before it
 * changed; one session can be both. `doubt` is how many new tokens that are. A total has no `memory`, and has `unsettled` when more
 * than half of it is in doubt: say that once then, not at every row. The brief has `inLead` when no session of its own wrote one.
 * `most` is { step, sure } or null: not `sure` when another step can have taken more. `tickets` is { list: [{ id, fresh, memory,
 * repair, atLeast, unsure, early, off, doubt }], several, atLeast, standsOut }, all of the last period.
 */
export function tokenSteps({ sessions, cards, byPr = {}, finished = [], periods, counting = false }) {
  const rows = Object.fromEntries([...STEPS, 'lead', 'other'].map((step) => [step, cells()]));
  const total = cells();
  const tickets = new Map(); // card id -> { all, repair }
  const several = cell();
  const rest = new Set(); // ids of the tickets that took more than what counts for them in the last period
  const older = new Set(); // ids of the tickets with work from before the last period
  let unplaced = 0; // new tokens of coders in the last period that are building or repair, and nobody can say which

  for (const s of sessions) {
    const tens = Object.entries(s.tens ?? {}).map(([at, [fresh, memory]]) => ({ at: Date.parse(at), fresh, memory }));
    const missing = s.gone ? 'gone' : s.missing || s.unread || s.broken ? 'part' : null;
    // When it can have used what is missing. Not known: at any time.
    const [born, died] = [time(s.createdAt) ?? 0, time(s.lastActivityAt) || Infinity];

    for (const work of worksOf(s)) {
      const doing = { ...s, role: work.role, job: work.job, about: work.about };
      const { parts, sure } = partsOf(doing, cards, byPr);
      const own = s.lead ? { cards: [] } : ticketsOf(doing, cards);
      const edge = own.several ? Infinity : periods.last.from;
      const earlier = tens.some((t) => t.at >= work.from && t.at < Math.min(work.to, edge) && t.fresh + t.memory > 0);
      if (earlier || (missing && died < edge)) for (const c of own.cards) rest.add(c.id);
      // What is missing of a session that was there before can be from then.
      const old = (missing && born < periods.last.from) || tens.some((t) => t.at >= work.from && t.at < Math.min(work.to, periods.last.from) && t.fresh + t.memory > 0);
      if (old) for (const c of own.cards) older.add(c.id);
      for (const { step, from, to } of parts) {
        for (const name of PERIODS) {
          const [start, end] = [Math.max(from, work.from, periods[name].from), Math.min(to, work.to, periods[name].to)];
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
            if (work.doubt && fresh + memory > 0) {
              c.doubt += fresh;
              c[work.doubt].add(s.id);
            }
          }
          if (name === 'last' && step === 'other' && work.role === 'coder') unplaced += lost ? Infinity : work.doubt ? 0 : fresh;
          if (ticket && step === 'repair') ticket.repair += fresh;
          if (!sure && step === 'build' && fresh + memory > 0) for (const c of [rows.build[name], rows.repair[name]]) c.split.add(s.id);
        }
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
    const { fresh, memory, atLeast, unsure, early, off, doubt } = said(t.all);
    return { id, fresh, memory, repair: t.repair, atLeast, unsure, early, off, doubt };
  });
  // What is in doubt can be of any step or ticket, also what stands under "other".
  const doubt = total.last.doubt + rows.other.last.doubt;
  const ranked = all.filter((r) => r.fresh > 0 || r.atLeast).sort((a, b) => b.fresh - a.fresh);
  return {
    counting,
    steps,
    total: both(total, (c) => {
      const { memory, ...rest } = said(c);
      return { ...rest, unsettled: c.doubt > c.fresh / 2 };
    }),
    lead: both(rows.lead),
    other: both(rows.other),
    most: first.last.fresh > second.last.fresh ? { step: first.step, sure: steps.every((r) => r === first || (!r.last.atLeast && first.last.fresh - first.last.doubt > r.last.fresh - r.last.doubt + doubt + unplaced)) } : null,
    tickets: { list: ranked.filter((r) => r.fresh > 0).slice(0, MOST), several: said(several), atLeast: all.some((r) => r.atLeast), standsOut: standsOut(ranked, new Set(finished), cards, byPr, doubt, rest, older, periods.last.from) },
  };
}
