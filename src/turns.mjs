// Who has the turn on a card, why and since when. Pure: it looks only at what `buildBoard` gives it.
import { briefState, checksLater, waitsLater } from '../public/decision.js';
import { isFor, roleOf } from './session-titles.mjs';

const DAY = 86_400_000;

/** 'you', a role of the team, or null for nobody. A brief's turn is worked out when the board is built (`briefTurn`). */
export function turnOf(card) {
  if (card.column === 'building') return 'coder';
  // With the reviewer's report in, what a security review still misses is the security specialist's (D59b).
  if (card.column === 'prereview') return card.pr?.checksState === 'fail' ? 'coder' : card.securityReview && card.reportCurrent ? 'security' : 'reviewer';
  // Better merged later (AB-206), or its checks are not done (AB-275): nobody has the turn until then.
  if (card.column === 'review') return waitsLater(card) ? null : 'you';
  if (card.column === 'brief') return card.turn?.who ?? null;
  return null;
}

const iso = (t) => {
  const ms = typeof t === 'number' ? t : Date.parse(t ?? '');
  return ms > 0 ? new Date(ms).toISOString() : null;
};
const turn = (who, line, since = null) => ({ who, line, since: iso(since) });
/** Nobody can tell: never the same as "nobody". */
const notKnown = () => ({ ...turn(null, 'Not known who is on it: the sessions of Claude desktop could not be read'), unknown: true });
const newest = (sessions = []) => sessions.filter((s) => !s.isArchived).sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0];

/** `card.turn` of a ticket, or of a pull request without one. `read` is false when the sessions could not be read. */
export function ticketTurn(card, { read = true } = {}) {
  const who = turnOf(card);
  if (card.column === 'review') return turn(who, who ? (card.noReview ? 'nobody reviewed this' : 'the review report is in') : checksLater(card) ? 'its checks are not done' : `better merged after ${card.advisedWait.ref}`, card.noReview?.at ?? card.report?.createdAt);
  if (card.column === 'prereview') {
    if (who === 'coder') return turn(who, 'a check fails');
    if (who === 'security') {
      const work = card.securityWork?.state;
      const line = work === 'working' ? 'the security specialist is on it' : work === 'stopped' ? 'the security specialist has stopped' : 'waiting for the security report';
      return turn(who, line, newest(card.securitySessions)?.lastActivityAt);
    }
    const reviewer = newest(card.reviewers);
    // What the board read in the reviewer's own session, where it could (src/found-reports.mjs).
    if (card.reviewerDone) return turn(who, 'waiting for the review');
    if (card.reviewerWork?.state === 'stopped') return turn(who, 'the reviewer has stopped', reviewer?.lastActivityAt);
    return turn(who, reviewer ? 'the reviewer is on it' : 'waiting for the review', reviewer?.lastActivityAt);
  }
  if (card.column === 'building') {
    if (card.fix && card.fix.kind !== 'reviewed') return turn(who, 'a fix was asked for', card.fix.requestedAt);
    return turn(who, 'being built', newest(card.sessions)?.lastActivityAt);
  }
  if (card.column === 'done') return turn(null, 'finished', card.movedAt);
  // A ticket in Ready may have a session the board could not read.
  if (card.column === 'ready') return read ? turn(null, card.waitsOn?.length ? 'waits on another ticket' : 'nobody has started it') : notKnown();
  return turn(null, null);
}

const WORK = { designer: ['design', 'Drawing the screens'], architect: ['plan', 'Writing the plan and the tickets'] };

/**
 * `card.turn` of a brief: the first rule that fits. `brief` is { name, status, body, updatedAt, answers, approval }, the last
 * two only while the lead has not handled them. `sessions` are those of the project, `planned` says there is a plan.
 */
export function briefTurn(brief, { sessions = [], planned = false, read = true, now = Date.now() } = {}) {
  const state = briefState(brief);
  if (state.kind === 'questions') return turn('you', `${state.n} open question${state.n === 1 ? '' : 's'}`, brief.updatedAt);
  // A session keeps a brief for a day after its last activity. Longer quiet, or no time at all: the brief itself says, so in doubt it is yours.
  const session = newest(sessions.filter((s) => {
    const { role } = roleOf(s);
    return Object.hasOwn(WORK, role) && isFor(s, WORK[role][0], brief.name) && s.lastActivityAt > 0 && now - s.lastActivityAt <= DAY;
  }));
  if (session) {
    const { role } = roleOf(session);
    return turn(role, WORK[role][1], session.lastActivityAt);
  }
  if (!read) return notKnown();
  if (state.kind === 'working') return turn('lead', 'working in your answers', Math.max(0, ...brief.answers.map((a) => Date.parse(a.at) || 0)));
  if (state.kind === 'ready') return turn('you', 'ready for your approval', brief.updatedAt);
  // A draft that says nothing yet has nothing to approve.
  if (state.kind === 'empty') return turn('lead', 'nothing is worked out yet', brief.updatedAt);
  return planned
    ? turn('lead', 'the plan is written, the tickets are not placed yet')
    : turn('lead', 'approved, the architect has not started', brief.approval?.at ?? brief.updatedAt);
}
