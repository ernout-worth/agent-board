// Where a question of a review report stands, once the user answered it. Pure: no page, no disk.
// The server, the page and the counts on the card and on Home all use this, so they say the same.
// An answer belongs to the pull request and the title of the question, from whatever round.
import { ownTicketOf } from './own-tickets.js';

/** The branch an open pull request conflicts with, or null: also when GitHub has not said yet. It is no finding of a report and counts nowhere. */
export const conflictBase = (pr) => (pr?.state === 'OPEN' && pr.mergeable === 'CONFLICTING' ? pr.baseRefName : null);

/** The words of the conflict as a point to fix: on the board and in the message for the coder. */
export const conflictTitle = (base) => `Fix the conflict with ${base}`;

/** A question that comes with answers to choose from. An older report has none, and its question keeps its tick box. */
/** The reviewer's one sentence about the project's agreements. A report from before the field has none: then nothing shows. */
export const conventionsOf = (report) => (typeof report?.conventions === 'string' ? report.conventions.trim() : '');

export const hasOptions = (f) => f?.severity === 'question' && Array.isArray(f.options) && f.options.length > 0;

/** The answer to a question: the first one given, by its title. */
export const answerOf = (answers, f) => (answers ?? []).find((a) => a.question === f?.title) ?? null;

/** What an answer asks of the pull request: nothing, a change (also for the user's own words) or work for later. */
export const asksOf = (a) => (a.choice ? a.asks : 'fix');

/**
 * Where a finding of the newest report stands:
 * 'resolved' (done), 'plain' (no question with answers: it has a tick box), 'open' (no answer yet),
 * 'fix' (an answer that asks a change, still to go to the coder) or 'gone' (an answer that asks nothing, or work for later).
 */
export function placeOf(f, answers) {
  if (f.status === 'resolved') return 'resolved';
  if (!hasOptions(f)) return 'plain';
  const a = answerOf(answers, f);
  if (!a) return 'open';
  return asksOf(a) === 'fix' ? 'fix' : 'gone';
}

/** The findings that are still open: a question with an answer that asks nothing, or work for later, is not. */
export const openFindingsOf = (report, answers) => (report?.findings ?? []).filter((f) => !['resolved', 'gone'].includes(placeOf(f, answers)));

/**
 * The findings of the security report that are still open, only when that report is about the newest commit (`current`).
 * A security finding has no answer buttons, so a question in it is a plain finding. Card, Home, "Your decision" and `status` all count with this.
 */
export const openSecurityOf = (report, current) => securityPicksOf(report, current).map(({ f }) => f);

/** The same, each with its number in the security report: what the tick boxes and the fix request use. */
export const securityPicksOf = (report, current) => (current ? (report?.findings ?? []).map((f, i) => ({ f, i })).filter(({ f }) => f.status !== 'resolved') : []);

/** When the review came in: since then the ticket waits for the user. A report that doesn't say goes last. */
export const reviewedAt = (card) => Date.parse(card.report?.createdAt || '') || Number.MAX_SAFE_INTEGER;

/**
 * The one verdict on a pull request (D62b): { merge, why }, or null when there is none to show. Every place uses this.
 * An important security finding turns it red, also one from a report about an older commit: the board can't tell if it is fixed.
 * `why` says in words what security does to it, and is empty when the verdict is the reviewer's own.
 */
export function verdictOf(card) {
  // Nobody reviewed this one: there is no verdict, whatever an older report says (D346).
  if (card.noReview) return null;
  if (card.securityUnreadable) return { merge: false, why: 'The security report can’t be read, so the board can’t tell what security found.' };
  // All findings not marked as fixed, whatever commit the report is about.
  const n = openSecurityOf(card.securityReport, true).filter((f) => f.severity === 'important').length;
  if (n) {
    const found = n === 1 ? 'important finding' : `${n} important findings`;
    return { merge: false, why: card.securityCurrent ? `Security: ${n === 1 ? `1 ${found} is` : `${found} are`} still open.` : `The security report is about an older commit, so the board can’t tell if its ${found} ${n === 1 ? 'is' : 'are'} fixed.` };
  }
  return typeof card.report?.wouldMerge === 'boolean' ? { merge: card.report.wouldMerge, why: '' } : null;
}

/**
 * What the writers of the reports advise to fix now, as a fix request takes it: the numbers of the findings in each report, and the conflict.
 * This chooses for "Fix recommended". Auto-fix chooses for itself, in `pointsNow` of src/auto-fix.mjs, because there an important finding goes
 * back whatever its advice says. Never a finding that is solved or left, and never
 * a question with answers: that stays the user's. `count` is 0 when nothing is advised, also with reports from before the advice.
 * `important` says one of the points is important.
 */
export function advisedPicks(card) {
  // While the review is about an older commit no fix can be asked, so nothing is advised.
  if (!card.reportCurrent) return { findings: [], securityFindings: [], conflict: false, important: false, count: 0 };
  const mine = (card.report?.findings ?? []).map((f, i) => ({ f, i })).filter(({ f }) => placeOf(f, []) === 'plain' && ownTicketOf(card, f) == null);
  const theirs = securityPicksOf(card.securityReport, card.securityCurrent);
  const now = ({ f }) => f.advice?.do === 'now';
  const [findings, security] = [mine.filter(now), theirs.filter(now)];
  const points = findings.length + security.length;
  // A conflict goes along, also alone. Not when an open finding comes without advice: nobody advised anything about that report.
  const conflict = Boolean(conflictBase(card.pr)) && (points > 0 || [...mine, ...theirs].every(({ f }) => f.advice));
  return {
    findings: findings.map(({ i }) => i),
    securityFindings: security.map(({ i }) => i),
    conflict,
    important: [...findings, ...security].some(({ f }) => f.severity === 'important'),
    count: points + (conflict ? 1 : 0),
  };
}

/** Everything that is open on a card: the reviewer's findings and those of the security report. */
export const allOpenOf = (card) => [...openFindingsOf(card.report, card.reviewAnswers).filter((f) => ownTicketOf(card, f) == null), ...openSecurityOf(card.securityReport, card.securityCurrent)];

/**
 * The questions that stay under "Your decision": [{ finding, answer }]. `answer` is null for a question without one.
 * `keep` is the title of a question that was answered just now with "nothing" or "later": it stays on the screen, as the line that says what you chose, until the page is left.
 */
export const decisionQuestions = (report, answers, keep = null) =>
  (report?.findings ?? []).filter((f) => ['open', 'fix'].includes(placeOf(f, answers)) || (keep != null && f.title === keep && placeOf(f, answers) === 'gone')).map((finding) => ({ finding, answer: answerOf(answers, finding) }));

/** The answers that ask a change in the newest report, as the fix request carries them. */
export const fixAnswers = (report, answers) =>
  decisionQuestions(report, answers).flatMap(({ finding, answer }) => (answer ? [{ question: finding.title, plain: String(finding.plain ?? ''), answer: answer.choice ?? null, then: answer.then ?? '', own: answer.own ?? '' }] : []));

/** What happens now, in the words under the question after the click. */
export function afterText(a) {
  const asks = asksOf(a);
  const hears = ' A lead that watches the board hears it now; otherwise at the next /team.';
  if (asks === 'nothing') return `Nothing changes in this pull request. You can merge.${hears}`;
  if (asks === 'later') return `The lead makes a ticket for later. You can merge.${hears}`;
  return 'It goes to the coder with Fix selected or Fix recommended.';
}
