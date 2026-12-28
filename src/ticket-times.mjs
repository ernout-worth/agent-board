// What the board writes down about one ticket: when it changed column, whose turn it was and when its pull request had a
// merge conflict. Pure functions only: the recorder reads and writes the files.
//
// A file is { turns: [{ at, column, turn, for?, since? }], conflicts: [{ pr, from, until }] }. `for` holds the tickets it
// waits on: their numbers, or "owner/repo#n" for one in another repository. `until` is null while the conflict lasts.
// Every time is when it happened, if the board can know it, and otherwise when the board saw it.
import { turnOf } from './turns.mjs';

const ms = (v) => {
  const n = typeof v === 'number' ? v : Date.parse(v ?? '');
  return Number.isFinite(n) && n > 0 ? n : null;
};
const iso = (n) => new Date(n).toISOString();
const earliest = (times) => times.filter((t) => t != null).reduce((a, b) => Math.min(a, b), Infinity);
const firstSession = (card) => {
  const t = earliest((card.sessions ?? []).map((s) => ms(s.createdAt)));
  return t === Infinity ? null : t;
};

/** As `turnOf`, but a coder who ended their turn with a question waits for the user. Only for the numbers: the lead may answer it. */
export const recordedTurn = (card) => (card.column === 'building' && card.sessions?.find((s) => !s.isArchived)?.waiting ? 'you' : turnOf(card));

const waitsFor = (card) => (card.waitsOn ?? []).map((d) => d.number ?? d.ref).sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));

const lineOf = (at, column, turn, waits = []) => ({ at: iso(at), column, turn, ...(waits.length ? { for: waits } : {}) });
const same = (a, b) => a.column === b.column && a.turn === b.turn && String(a.for ?? '') === String(b.for ?? '');

/** When the ticket was finished: GitHub closed the issue or merged the pull request, whichever came last. */
function doneAt(card, issue) {
  const times = [ms(issue?.closedAt), ms(card.pr?.mergedAt)].filter((t) => t != null);
  return times.length ? Math.max(...times) : null;
}

/**
 * When the pull request was opened, unless a review or a request to fix came after it: then the ticket is back in
 * Pre-review, and nothing says since when.
 */
function openedForReview(card, { reportAt, fix }) {
  const opened = ms(card.pr?.createdAt);
  const later = [card.report ? reportAt : null, fix && fix.kind !== 'reviewed' ? ms(fix.requestedAt) : null];
  return later.some((t) => t > opened) ? null : opened;
}

/** When the ticket came into the column it is in now, or null when nothing says so. */
function enteredAt(card, context) {
  const { issue, reportAt } = context;
  if (card.column === 'building') return card.fix && card.fix.kind !== 'reviewed' ? ms(card.fix.requestedAt) : firstSession(card) ?? ms(card.pr?.createdAt);
  if (card.column === 'prereview') return openedForReview(card, context);
  if (card.column === 'review') return reportAt ?? null;
  if (card.column === 'done') return doneAt(card, issue);
  return null;
}

/**
 * The time of a new line. It never lies before the line above it or after now. A time from before the line above, for a
 * column the ticket has been in already, is the time of the earlier visit: then only "seen now" is true.
 */
function timeOf(t, column, turns, now) {
  const last = ms(turns.at(-1)?.at);
  if (t == null) return Math.max(now, last ?? now);
  if (last != null && t < last) return turns.some((l) => l.column === column) ? Math.max(now, last) : last;
  return Math.min(t, now);
}

/** The columns the ticket went through since the last line, each with the time of its own event. A step without one is left out. */
function passed(card, turns, { issue, reportAt, fix, now }, until) {
  const last = turns.at(-1);
  const after = ms(last.at);
  const asked = fix && fix.kind !== 'reviewed' ? ms(fix.requestedAt) : null;
  if (card.column === last.column && !(asked > after)) return [];
  const events = [
    ['building', turns.some((l) => l.column === 'building') ? null : firstSession(card)],
    ['prereview', card.pr && !card.pr.isDraft ? ms(card.pr.createdAt) : null],
    ['building', asked],
    ['review', card.report ? reportAt ?? null : null],
    ['done', card.column === 'done' ? doneAt(card, issue) : null],
  ];
  return events.filter(([, t]) => t != null && t > after && t < until && t <= now).sort((a, b) => a[1] - b[1]);
}

/** The turns with what is new in them, or the same list when nothing changed. */
function addTurns(turns, card, context) {
  const { now } = context;
  const own = enteredAt(card, context);
  const added = [...turns];
  for (const [column, t] of passed(card, turns, context, own == null ? now + 1 : Math.min(own, now + 1))) {
    if (added.at(-1).column !== column) added.push(lineOf(t, column, turnOf({ column })));
  }
  const line = { column: card.column, turn: recordedTurn(card), for: waitsFor(card) };
  const last = added.at(-1);
  if (!same(last, line)) {
    // Only a new column has a time of its own; a change of turn or of what it waits on is seen now.
    const t = last.column === card.column ? null : own;
    added.push(lineOf(timeOf(t, card.column, added, now), line.column, line.turn, line.for));
  }
  return added.length === turns.length ? turns : added;
}

/** The first lines of a ticket the board has not seen before, or null when it gets no file. */
function firstTurns(card, context) {
  const { issue, began, now } = context;
  const finished = card.column === 'done' ? doneAt(card, issue) : null;
  if (card.column === 'done' && !(finished > began)) return null;
  const made = ms(issue ? issue.createdAt : card.pr?.createdAt);
  // Made while the board kept times: it is known where the ticket started, so what it passed is filled in from there.
  if (made > began) {
    const column = issue ? (card.labels?.includes('brief') ? 'brief' : 'ready') : card.pr.isDraft ? 'building' : 'prereview';
    const start = lineOf(Math.min(made, now), column, turnOf({ column }), column === card.column && column === 'ready' ? waitsFor(card) : []);
    return addTurns([start], card, context);
  }
  return [{ ...lineOf(finished ? Math.min(finished, now) : now, card.column, recordedTurn(card), waitsFor(card)), since: 'unknown' }];
}

/**
 * The conflicts with what is new: one starts when GitHub says CONFLICTING and ends when it says MERGEABLE, or when the
 * pull request closes. UNKNOWN starts and ends nothing: GitHub says that while it is still working it out.
 * `prs` are the pull requests of the ticket as GitHub has them.
 */
export function addConflicts(conflicts, prs, now) {
  let next = conflicts;
  for (const pr of prs) {
    const open = next.find((c) => c.pr === pr.number && !c.until);
    if (pr.state !== 'OPEN') {
      if (open) next = next.map((c) => (c === open ? { ...c, until: iso(Math.max(ms(c.from) ?? now, Math.min(ms(pr.mergedAt) ?? now, now))) } : c));
    } else if (pr.mergeable === 'CONFLICTING' && !open) next = [...next, { pr: pr.number, from: iso(now), until: null }];
    else if (pr.mergeable === 'MERGEABLE' && open) next = next.map((c) => (c === open ? { ...c, until: iso(now) } : c));
  }
  return next;
}

/**
 * The file of a pull request without a ticket that has left the board and is no longer open, such as one closed without
 * merging, or null when there is nothing to write. No card says it any more. GitHub is not asked when it was closed, so
 * `done` is from when the board saw it.
 */
export function closeTimes(file, pr, now) {
  const last = file.turns.at(-1);
  const turns = last && last.column !== 'done' ? [...file.turns, lineOf(timeOf(null, 'done', file.turns, now), 'done', null)] : file.turns;
  const conflicts = addConflicts(file.conflicts, [pr], now);
  return turns === file.turns && conflicts === file.conflicts ? null : { turns, conflicts };
}

/**
 * The file of one ticket after a look, or null when there is nothing to write. `file` is what is there now, or null.
 * `context`: { now, began (when the board began to keep times), issue, prs, reportAt (when the report file was written),
 * fix (the last request to fix of the pull request) }, times in milliseconds.
 */
export function updateTimes(file, card, context) {
  const turns = file?.turns.length ? addTurns(file.turns, card, context) : firstTurns(card, context);
  if (!turns) return null;
  const mine = new Set([card.pr, ...(card.otherPrs ?? [])].filter(Boolean).map((p) => p.number));
  for (const c of file?.conflicts ?? []) mine.add(c.pr);
  const conflicts = addConflicts(file?.conflicts ?? [], (context.prs ?? []).filter((p) => mine.has(p.number)), context.now);
  if (file && turns === file.turns && conflicts === file.conflicts) return null;
  return { turns, conflicts };
}
