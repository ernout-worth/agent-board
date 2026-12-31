// How long tickets stood still and on whom they waited, for "What work waits on" on Team (AB-130). Pure: the facts are
// handed in, so it reads no file, no clock and no GitHub.
//
// A ticket is { id, number, key, prs: [number], mergedAt, turns }: `turns` as src/ticket-times.mjs writes them, `mergedAt`
// in milliseconds. A session is what src/tokens.mjs keeps of one, so { form, work, tens }. All times given back are in
// milliseconds.
import { workParts } from './tokens.mjs';

const TEN = 10 * 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const LONGEST = 5;
/** The columns whose time is named: the steps of a ticket. */
export const STEPS = ['ready', 'building', 'prereview', 'review'];
/** Whom a ticket can wait on. 'nobody' is left: the board says nobody has the turn and it names no reason, so it is in no party. */
export const PARTIES = ['you', 'reviewer', 'coder', 'ticket'];

const isFor = (about, ticket) =>
  Boolean(about) &&
  (Boolean(about.keys?.includes(ticket.key)) || ticket.prs.includes(about.pr) || (about.ticket != null && about.ticket === ticket.number));

/** The ten minutes in which a session of this ticket was working, as [from, to] that do not touch each other. */
function busyOf(ticket, sessions) {
  const blocks = new Set();
  for (const session of sessions) {
    // Only `sure` asks when the session was made, and that is not looked at here.
    const parts = workParts(session, 0).filter((p) => isFor(p.about, ticket));
    if (!parts.length) continue;
    for (const time of Object.keys(session.tens ?? {})) {
      const from = Date.parse(time);
      if (parts.some((p) => from >= p.from && from < p.to)) blocks.add(from);
    }
  }
  const busy = [];
  for (const from of [...blocks].sort((a, b) => a - b)) {
    const last = busy.at(-1);
    if (last && from <= last[1]) last[1] = from + TEN;
    else busy.push([from, from + TEN]);
  }
  return busy;
}

/** What is left of [from, to] without the busy times. */
function without(from, to, busy) {
  const left = [];
  let at = from;
  for (const [a, b] of busy) {
    if (b <= at || a >= to) continue;
    if (a > at) left.push([at, a]);
    at = b;
  }
  if (at < to) left.push([at, to]);
  return left;
}

/**
 * The lines from the first time in Ready, or null when the board did not follow the ticket from there: it was there already
 * when the board first saw it, or it had been in another column than the one of a brief before.
 */
function fromReady(turns = []) {
  const i = turns.findIndex((l) => l.column === 'ready');
  if (i < 0 || turns[i].since === 'unknown' || turns.slice(0, i).some((l) => l.column !== 'brief')) return null;
  return turns.slice(i);
}

/** Each line with how long it lasted, until the next one and never past `end`. */
const spans = (lines, end) =>
  lines.map((l, i) => {
    const from = Math.min(Date.parse(l.at), end);
    return { ...l, from, to: Math.max(from, i + 1 < lines.length ? Math.min(Date.parse(lines[i + 1].at), end) : end) };
  });

/** Whom a line waits on: { party, for }, `for` the tickets it waited on when the party is 'ticket'. */
function whom({ column, turn, for: refs }) {
  if (turn === 'you' || turn === 'coder') return { party: turn, for: [] };
  if (turn === 'reviewer' || turn === 'security') return { party: 'reviewer', for: [] };
  if (column !== 'ready') return { party: 'nobody', for: [] };
  return refs?.length ? { party: 'ticket', for: refs } : { party: 'coder', for: [] };
}

const sameWhom = (a, b) => a.party === b.party && String(a.for) === String(b.for);

/**
 * The waits of one ticket from Ready until `end`, each { party, for, from, to, ms }: a stretch without a break on the same
 * party. Work of a session breaks one and takes its time off, except when the turn is yours. A time in Done, before a
 * second pull request was merged, is no waiting.
 */
function waitsOf(lines, end, busy) {
  const waits = [];
  for (const line of spans(lines, end)) {
    if (line.column === 'done') continue;
    const on = whom(line);
    for (const [from, to] of on.party === 'you' ? [[line.from, line.to]] : without(line.from, line.to, busy)) {
      if (to <= from) continue;
      const last = waits.at(-1);
      if (last && last.to === from && sameWhom(last, on)) {
        last.to = to;
        last.ms = to - last.from;
      } else waits.push({ ...on, from, to, ms: to - from });
    }
  }
  return waits;
}

const total = (list) => list.reduce((n, x) => n + x.ms, 0);
/** The longest first; with the same time the ticket that was merged last. */
const longestFirst = (a, b) => b.ms - a.ms || (b.mergedAt ?? 0) - (a.mergedAt ?? 0);
const bare = (rows) => rows.sort(longestFirst).map(({ mergedAt, ...row }) => row);

function middle(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** The time a ticket stood in each column it was in, work and all. A column it was not in is not there. */
function stepsOf(lines, end) {
  const steps = {};
  for (const { column, from, to } of spans(lines, end)) if (to > from) steps[column] = (steps[column] ?? 0) + to - from;
  return steps;
}

/** Per party { ms, tickets: [{ id, ms, on }] }, `on` only for 'ticket': [{ for, ms }], the ticket it waited on first. */
function partiesOf(measured) {
  return Object.fromEntries(
    PARTIES.map((party) => {
      const rows = [];
      for (const { id, mergedAt, waits } of measured) {
        const own = waits.filter((w) => w.party === party);
        if (!own.length) continue;
        const on = new Map();
        for (const w of own) on.set(String(w.for), { for: w.for, ms: (on.get(String(w.for))?.ms ?? 0) + w.ms });
        rows.push({ id, mergedAt, ms: total(own), ...(party === 'ticket' && { on: [...on.values()] }) });
      }
      return [party, { ms: total(rows), tickets: bare(rows) }];
    }),
  );
}

/**
 * The numbers of the finished tickets of one period. Gives { measured, notMeasured, overDay (the tickets that waited more
 * than a day together), parties, longest: [{ id, ms, party, for }] (at most LONGEST, each ticket with its longest single
 * wait), steps: { ready, building, prereview, review } (the middle ticket, or null when none was in that column) }.
 */
export function waitingNumbers(tickets, sessions = []) {
  const measured = [];
  for (const ticket of tickets) {
    const lines = fromReady(ticket.turns);
    if (!lines) continue;
    measured.push({ id: ticket.id, mergedAt: ticket.mergedAt, waits: waitsOf(lines, ticket.mergedAt, busyOf(ticket, sessions)), steps: stepsOf(lines, ticket.mergedAt) });
  }
  const longest = measured.flatMap(({ id, mergedAt, waits }) => {
    const [top] = waits.filter((w) => w.party !== 'nobody').sort((a, b) => b.ms - a.ms);
    return top ? [{ id, mergedAt, ms: top.ms, party: top.party, for: top.for }] : [];
  });
  return {
    measured: measured.length,
    notMeasured: tickets.length - measured.length,
    overDay: measured.filter((t) => total(t.waits) > DAY).length,
    parties: partiesOf(measured),
    longest: bare(longest).slice(0, LONGEST),
    steps: Object.fromEntries(STEPS.map((step) => [step, middle(measured.flatMap((t) => (step in t.steps ? [t.steps[step]] : [])))])),
  };
}

/**
 * Of the tickets that are started and not finished, the one whose wait of this moment has lasted longest:
 * { id, ms, party, for }, or null when none waits. `open` has no dropped tickets. One in Ready is not started: an old one
 * that nobody takes would stand there for ever. A ticket with an agent at work waits for nobody, unless it is your turn.
 * A wait under an hour is not named: work is counted some minutes later, so an agent at work looks like that. `ms` is in
 * whole hours, or the page would get other data on every reading.
 */
export function stillWaiting(open, sessions = [], now) {
  let top = null;
  for (const ticket of open) {
    const lines = fromReady(ticket.turns);
    if (!lines || lines.at(-1).column === 'ready') continue;
    const wait = waitsOf(lines, now, busyOf(ticket, sessions)).at(-1);
    if (!wait || wait.to !== now || wait.party === 'nobody' || wait.ms < HOUR) continue;
    if (!top || wait.ms > top.ms) top = { id: ticket.id, ms: wait.ms, party: wait.party, for: wait.for };
  }
  return top && { ...top, ms: Math.round(top.ms / HOUR) * HOUR };
}
