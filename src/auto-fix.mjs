// Auto-fix (D90): what goes back to the coder by itself, and why something else doesn't. Pure: no disk, no network.
// The server's timer makes the requests; `src/auto.mjs` saves the attempts. A request of the board is at most one per commit
// and at most two per pull request, and at most one of those is for minor findings only.
import { fixRequest } from './actions.mjs';
import { ticketTurn } from './turns.mjs';
import { allTicketed, ownTicketOf } from '../public/own-tickets.js';
import { conflictBase, placeOf, securityPicksOf } from '../public/review.js';

export const OF = 2;
/** A request of the board that no lead picked up in this time asks for the user. */
export const NO_LEAD_AFTER = 10 * 60_000;

export const HELD = {
  twice: 'The board sent this back twice and it isn’t solved. It waits for you.',
  withdrawn: 'You withdrew the board’s request on this commit.',
  reviewed: 'You said your own review is done. The lead reads your comments first.',
  waits: (keys) => `Waits on ${keys}, so the board doesn’t send this back yet.`,
  unread: 'The board can’t read everything of this project, so it doesn’t send this back. It waits for you.',
  failed: 'The board could not send this back to the coder, so it waits for you. It tries again.',
  paused: 'On pause: the board sends this back after Play.',
};

export const noLeadText = (code) => `No lead has picked this up. Type /team ${code} in Claude.`;

/** A request for minor findings that all got their own ticket, and that was neither sent nor withdrawn (D95): that attempt never happened. */
const dropped = (card, a) => !a.withdrawn && !a.sentAt && allTicketed(card, a.headSha, a.request);

/** Which of the two an attempt is: its number without the ones before it that never happened. */
const nthOf = (card, attempts, a) => a.n - attempts.filter((x) => x.n < a.n && dropped(card, x)).length;

/** An important finding always goes back; a minor one only when its writer would fix it now. A question never does. */
const goesNow = ({ f }) => f.severity === 'important' || (f.severity === 'minor' && f.advice?.do === 'now');

/** Whether a request is for a conflict with no important finding next to it: such a one takes turns (AB-91). */
export const conflictOnly = (request) => Boolean(request?.conflict) && ![...(request.findings ?? []), ...(request.securityFindings ?? [])].some((f) => f.severity === 'important');

/**
 * What has to be fixed now on a card whose reports are about the newest commit: the numbers of the findings in each report
 * and whether there is a conflict. `count` is 0 when there is nothing. `minorOnly`: no important finding and no conflict.
 * `alone`: a conflict without an important finding, whatever minor ones go along (AB-91).
 */
export function pointsNow(card) {
  const mine = (card.report?.findings ?? []).map((f, i) => ({ f, i })).filter(({ f }) => placeOf(f, card.reviewAnswers ?? []) === 'plain' && ownTicketOf(card, f) == null).filter(goesNow);
  const theirs = securityPicksOf(card.securityReport, card.securityCurrent).filter(goesNow);
  const conflict = Boolean(conflictBase(card.pr));
  const points = [...mine, ...theirs];
  const important = points.some(({ f }) => f.severity === 'important');
  return {
    findings: mine.map(({ i }) => i),
    securityFindings: theirs.map(({ i }) => i),
    conflict,
    minorOnly: !conflict && !important,
    alone: conflict && !important,
    count: points.length + (conflict ? 1 : 0),
  };
}

/**
 * What the board does with a card that would be in "Your review": null (nothing to fix, or nothing to say),
 * { held } (why it stays with the user) or { send: the attempt to save the request of, or null for a new one, attempt, n, points }.
 * `attempts` are those of this pull request, oldest first; `request` is the request on disk for it, about any commit.
 */
export function decide(card, attempts = [], request = null) {
  const points = pointsNow(card);
  if (!points.count) return null;
  // Saved but with no request: the board stopped in between, or the request is for this commit and would have the card in Building.
  const here = attempts.find((a) => a.headSha === card.pr.headSha && !dropped(card, a));
  if (here?.withdrawn) return { held: HELD.withdrawn };
  // An attempt whose findings all have their own ticket never happened (D95): it doesn't count, and its request isn't saved again.
  const counted = attempts.filter((a) => !dropped(card, a));
  // By the highest number, not by how many files there are: a number is never used again, also not of one that doesn't count.
  const used = Math.max(0, ...attempts.map((a) => a.n));
  const done = used - (attempts.length - counted.length);
  if (!here && points.minorOnly && (counted.some((a) => a.minorOnly) || done >= OF)) return null;
  if (card.fix?.kind === 'reviewed') return { held: HELD.reviewed };
  // A newer request on disk says that this attempt was saved already, and that the branch went back to its commit. One that was
  // sent is never saved again, also with no request left: after one that was done without a commit, the user can ask and withdraw (AB-290).
  if (here && (here.sentAt || (request && !(Date.parse(request.requestedAt) < Date.parse(here.requestedAt))))) return null;
  if (!here && done >= OF) return { held: HELD.twice };
  const waits = (card.waitsOn ?? []).map((d) => d.key ?? d.ref);
  if (waits.length) return { held: HELD.waits(waits.join(', ')) };
  // `attempt` is which one it is of the two, `n` the number of its file: not the same after an attempt that never happened.
  return { send: here ?? null, attempt: here ? nthOf(card, attempts, here) : done + 1, n: here?.n ?? used + 1, points };
}

/** The request the board saves for a card that goes back: the same as "Fix selected" makes, marked as the board's. */
export function boardRequest(card, { attempt, points }, now = new Date()) {
  const fix = fixRequest({
    pr: card.pr, report: card.report, picked: points.findings, note: '', answers: card.reviewAnswers ?? [],
    pickedSecurity: points.securityFindings, securityReport: card.securityReport, conflict: points.conflict, now,
  });
  return { ...fix, by: 'board', attempt, of: OF };
}

/** An attempt as the page shows it: what was asked, and when. */
const attemptView = (a) => ({
  n: a.n,
  at: a.requestedAt,
  minorOnly: Boolean(a.minorOnly),
  withdrawn: Boolean(a.withdrawn),
  points: [
    ...(a.request?.conflict ? [`Fix the conflict with ${a.request.conflict.base}`] : []),
    ...[...(a.request?.findings ?? []), ...(a.request?.securityFindings ?? [])].map((f) => f.title),
    ...(a.request?.answers ?? []).map((x) => x.question),
  ],
});

/**
 * Sets what auto-fix does on each card, the one place for the page and for `status`: after `buildBoard`, on the board of one project.
 * A card that goes back is in Building at once. `on` is the switch, `attempts` what is saved per pull request, `fixes` the requests on disk.
 * Gives the decisions that need a request, by pull request.
 * A card only says it goes back when the board can ask: not when the project can't be read (`blocked`), and not after a try
 * that failed (`failed`, 'unread' or 'failed' per pull request). Then it stays, with the reason, and the board tries again.
 * A pull request in `broken` has a file that can't be read: nothing goes back.
 * `pause` is that of the project (src/pause.mjs): on pause nothing goes back, and the time a lead has starts again at Play.
 */
export function applyAutoFix(cards, { on = false, attempts = {}, fixes = {}, code = '', now = Date.now(), blocked = false, failed = {}, broken = new Set(), pause = {} } = {}) {
  const send = new Map();
  for (const card of cards) {
    const { pr } = card;
    if (!pr) continue;
    // A request of the board ends with its pull request: nothing of it is sent, said or copied after that.
    // One that was marked outdated (a reopened pull request) reaches nobody either, so the card goes by its reports again.
    if (card.fix?.by === 'board' && (pr.state !== 'OPEN' || card.fix.status === 'outdated' || (card.fix.status === 'new' && allTicketed(card, card.fix.headSha, card.fix)))) {
      const asked = card.turn?.line === 'a fix was asked for';
      card.fix = null;
      if (pr.state === 'OPEN' && card.column === 'building' && !pr.isDraft) card.column = card.reportCurrent ? 'review' : 'prereview';
      if (asked) card.turn = ticketTurn(card);
    }
    const { fix } = card;
    const request = fixes[pr.number] ?? null;
    // A request that is on disk as sent says so itself, also before the server has noted it in the attempt.
    const mine = (attempts[pr.number] ?? []).map((a) => (request?.status === 'sent' && request.requestedAt === a.requestedAt ? { ...a, sentAt: request.sentAt ?? a.requestedAt } : a));
    // Numbered as they count: an attempt that never happened is not shown.
    const shown = mine.filter((a) => !dropped(card, a)).map((a) => ({ ...a, n: nthOf(card, mine, a) }));
    if (shown.length && pr.state !== 'MERGED') card.autoFix = { n: shown.at(-1).n, of: OF, attempts: shown.map(attemptView) };
    const since = Math.max(Date.parse(fix?.requestedAt), Date.parse(pause.changedAt ?? fix?.requestedAt));
    if (!pause.paused && fix?.by === 'board' && fix.status === 'new' && now - since >= NO_LEAD_AFTER) card.noLead = noLeadText(code);
    if (!on || card.column !== 'review' || broken.has(pr.number)) continue;
    const what = decide(card, mine, request);
    if (what?.held) card.autoHeld = what.held;
    else if (what && pause.paused) card.autoHeld = HELD.paused;
    else if (what) {
      send.set(pr.number, what);
      const why = blocked ? 'unread' : failed[pr.number];
      if (why) {
        card.autoHeld = HELD[why === 'unread' ? 'unread' : 'failed'];
        continue;
      }
      card.column = 'building';
      card.goesBack = true;
      // Since the report that sends it back, so Home does not put it behind everything else.
      card.turn = { who: 'coder', line: 'goes back to the coder', since: card.report?.createdAt ?? null };
    }
  }
  return send;
}

export const TURN_LINE = 'Conflict: waits its turn';

/**
 * Takes out of `send` what has to wait for its turn (`conflictTurns` of src/side-by-side.mjs) and says so on its cards. They
 * stay in Building: nothing is asked of the user, and no request is made until it is their turn.
 */
export function holdTurns(cards, send, turns) {
  for (const [number, wait] of turns) {
    send.delete(number);
    for (const card of cards.filter((c) => c.pr?.number === number)) {
      delete card.goesBack;
      card.conflictWaits = wait;
      card.turn = { who: null, line: `${TURN_LINE}, after ${wait.for}`, since: card.turn?.since ?? null };
    }
  }
}
