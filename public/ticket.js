// The panel of a ticket: the pull request, the review report, and Your decision with its buttons.
import { aboutHtml } from './about.js';
import { answerParams, answerSaving, briefHtml, justAnswered } from './brief-view.js';
import { epicLineHtml } from './board-view.js';
import { MERGED_HERE, attemptText, advisedMarkHtml, advisedSinceText, approveButton, bundleOf, checksWaitText, conflictPickHtml, conflictUnknownHtml, explainHtml, flagWordsHtml, goesAlongText, justMerged, mergeOrderText, minorFoldHtml, openMarksHtml, openNoteHtml, reasonHtml, reviewQuestions, securityOlderHtml, securityPicksHtml, securityWaitOf, sentence, staysOpenText, ticketsText, tickedText, verdictHtml, verdictLineHtml, verdictOf, waitsLater, waitsLineHtml } from './decision.js';
import { markHtml, starsHtml } from './marks.js';
import { esc, markdown } from './markdown.js';
import { focusNextRow, rowPlace, sayMerged } from './merged.js';
import { outcomeOf } from './outcomes.js';
import { ownTicketLineHtml, ownTicketNoteHtml, ownTicketOf } from './own-tickets.js';
import { slugOf } from './map.js';
import { forgetChange, forgetMissed, mergedUnreviewedHtml, noReviewHeldHtml, noReviewHtml, printOf } from './no-review.js';
import { partTagsHtml } from './parts.js';
import { questionsHtml } from './questions.js';
import { advisedPicks, afterText, answerOf, conflictBase, conflictTitle, conventionsOf, decisionQuestions, hasOptions, placeOf, securityPicksOf } from './review.js';
import { adviceOf, coderPartHtml, findingHtml, fromText, kindTagHtml, securitySection, severityTagHtml, underDecisionHtml, workHtml } from './report-view.js';
import { $, ago, checksTag, conflictTag, href, keeps, link, load, loadOverview, modelName, refOf, render, route, sinceText, state } from './shared.js';

/** The verdict as a mark and the reviewer's conclusion, with a notice when the report is about an older commit. */
const staleHtml = (card) => (!card.reportCurrent ? `<p class="notice">The PR has new commits since this report. It was written about ${esc(card.report.headSha?.slice(0, 7))}.</p>` : '');
function conclusionHtml(card) {
  const rep = card.report;
  const verdict = verdictHtml(card);
  const from = card.reportFromReviewer ? `<p class="muted">${esc(fromText('reviewer'))}</p>` : '';
  return `${staleHtml(card)}${verdict ? `<p class="tags">${verdict}</p>` : ''}<p>${esc(rep.summary)}</p>${from}`;
}
/** Where the reviewer and the security specialist are, where you decide: a report that was not taken is said there. */
function atReviewHtml(card) {
  const lines = workHtml(card.reviewerWork, 'Reviewer', ago) + workHtml(card.securityWork, 'Security specialist', ago);
  return lines ? `<p class="tags">${lines}</p>` : '';
}
const byWhomHtml = (rep) => `<p class="muted">${esc(modelName(rep.model))}, ${esc(ago(rep.createdAt))}${rep.note ? `. ${esc(rep.note)}` : ''}</p>`;
const conventionsHtml = (rep) => (conventionsOf(rep) ? `<p class="muted">How we work here: ${esc(conventionsOf(rep))}</p>` : '');

/** The verdict in the panels of the other columns. */
function summaryHtml(card) {
  const rep = card.report;
  const work = card.reviewerWork && ['prereview', 'review'].includes(card.column) ? `<p class="tags">${workHtml(card.reviewerWork, 'Reviewer', ago)}</p>` : '';
  const wait = securityWaitOf(card);
  const waiting = wait ? `<p class="tags">${markHtml('later', wait)}</p>` : '';
  if (!rep) return card.pr ? waiting + (work || '<p class="muted">No review report yet.</p>') : '';
  return `${waiting}${work}${conclusionHtml(card)}
    ${conventionsHtml(rep)}
    ${byWhomHtml(rep)}`;
}

const outcomeOfReview = (card, f) => outcomeOf(card.outcomes, 'review', f.title);
/** The address of a ticket on the board, on the tab that is open. */
const ticketUrl = (n) => href({ project: state.data.id, view: route().view, item: String(n) });
const ownNote = (card, f) => ownTicketNoteHtml(card, f, ticketUrl);
const findingOf = (card, f, i, apart = false) => findingHtml(f, i, card.report, 'f', hasOptions(f) ? answerOf(card.reviewAnswers, f) : null, outcomeOfReview(card, f), card.column === 'review', apart, ownNote(card, f));
const checkedHtml = (rep) => (rep?.checked?.length ? `<ul>${rep.checked.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '');

/** The findings and what was checked, with the agents that reviewed. */
function reportHtml(card) {
  const rep = card.report;
  if (!rep) return '';
  return `${(rep.findings ?? []).map((x, i) => findingOf(card, x, i)).join('') || '<p>No findings.</p>'}
    ${rep.checked?.length ? `<details class="checked" data-key="checked"><summary>What was checked</summary>${checkedHtml(rep)}</details>` : ''}`;
}

/** The last words about an advice to wait in the panel. */
const advisedSince = (card) => (advisedSinceText(card.advisedWait.at) ? ` Advised ${advisedSinceText(card.advisedWait.at)}.` : '');

/* What you ticked and typed for the open ticket. Gone when the PR gets a new commit. */
let draft = { id: null };
// The question before a merge, your note, a tick you changed, or what a click asked and is still on its way.
keeps(() => Boolean(draft.id && (draft.confirm || draft.touched || draft.note.trim() || draft.busy)));
/** The fix requests you took back, by the draft they belong to. Each fills in its form once; from then on that is a draft like any other. */
const takenBack = new Map();
const draftId = (card) => `${state.data.id}/${bundleOf(card)[0].id}/${card.pr.headSha}`;
/** The points that start ticked, by their number: the important ones, or those of a request you took back that are still there. */
const tickedIn = (points, asked) => {
  const titles = asked && new Set(asked.map((f) => f.title));
  return new Set(points.flatMap(({ f, i }) => ((titles ? titles.has(f.title) : f.severity === 'important') ? [i] : [])));
};
// A pull request nobody reviewed (D346) has no report, so nothing to tick.
const reviewTicks = (card, fix) => tickedIn((card.report?.findings ?? []).map((f, i) => ({ f, i })).filter(({ f }) => f.status !== 'resolved'), fix?.findings);
const securityTicks = (card, fix) => tickedIn(securityPicksOf(card.securityReport, card.securityCurrent), fix && (fix.securityFindings ?? []));
/** The security ticks are set again when a new security report arrives; the rest of the draft stays. */
function draftFor(card) {
  const id = draftId(card);
  const securityId = card.securityCurrent ? JSON.stringify(card.securityReport) : '';
  const reportId = JSON.stringify(card.report);
  const seen = `${card.reportSeen} ${card.securitySeen}`;
  if (draft.id !== id) {
    const back = takenBack.get(id);
    takenBack.delete(id);
    // The security report's findings are ticked by their number in that report, apart from the reviewer's.
    draft = { id, securityId, reportId, seen, picked: reviewTicks(card, back), pickedSecurity: securityTicks(card, back), conflict: back ? Boolean(back.conflict) : true, note: back?.note ?? '', touched: Boolean(back), confirm: false, busy: false, error: null };
  } else if (draft.reportId !== reportId || draft.securityId !== securityId || draft.seen !== seen) {
    // Another report: its ticks are set again. That, or a new line about one that was not taken, asks about merging again.
    if (draft.reportId !== reportId) draft.picked = reviewTicks(card);
    if (draft.securityId !== securityId) draft.pickedSecurity = securityTicks(card);
    Object.assign(draft, { reportId, securityId, seen, confirm: false });
  }
  return draft;
}

/** Where a ticket this one waits on is on the board, for the line above the choices. */
const waitsTarget = (card, r, d) => (dep) => { const t = dep.number != null && d.cards.find((c) => c.number === dep.number); return t ? href({ ...r, item: t.id }) : null; };

/** The title of the question answered just now: it stays under "Your decision" until the page is left. */
const keptOf = (card) => (justAnswered.to === `${state.data.id}/prs/${card.pr.number}` ? justAnswered.item : null);

/**
 * The points "Your decision" shows, by their number in the review report and in the security report. The reports under Details leave them out,
 * so every point stands once. None while there is nothing to choose: after a merge, and during the question before it.
 */
function aboveOf(card) {
  const none = { review: new Set(), security: new Set() };
  if (fixAsked(card) || justMerged.has(card.pr?.url) || draftFor(card).confirm) return none;
  const answers = card.reviewAnswers ?? [];
  const asked = new Set(decisionQuestions(card.report, answers, keptOf(card)).map((q) => q.finding));
  return {
    review: new Set((card.report.findings ?? []).flatMap((f, i) => (placeOf(f, answers) === 'plain' || asked.has(f) ? [i] : []))),
    security: new Set(securityPicksOf(card.securityReport, card.securityCurrent).map(({ i }) => i)),
  };
}

/** The two buttons, for a ticket in "Your review". */
function decisionHtml(card, r, d) {
  const x = draftFor(card);
  const { pr } = card;
  const answers = card.reviewAnswers ?? [];
  // "My review is done" is said already: that line, with Withdraw, stands above the buttons.
  const reviewed = card.fix?.kind === 'reviewed' ? reviewedHtml(card) : '';
  const open = (card.report.findings ?? []).map((f, i) => ({ f, i })).filter(({ f }) => placeOf(f, answers) === 'plain');
  const security = securityPicksOf(card.securityReport, card.securityCurrent);
  const unanswered = reviewQuestions(card.report, answers).filter((q) => !answerOf(answers, { title: q.item })).length;
  const toCoder = reviewQuestions(card.report, answers).length - unanswered;
  const off = x.busy ? ' disabled' : '';
  const error = x.error ? `<p class="notice" role="alert">${esc(x.error)}</p>` : '';
  if (x.confirm) {
    const count = open.filter(({ f }) => ownTicketOf(card, f) == null).length + security.length;
    const left = count ? ` ${count === 1 ? 'One finding is' : `${count} findings are`} still open.` : '';
    const asks = `${unanswered ? ` ${unanswered === 1 ? 'One question has' : `${unanswered} questions have`} no answer yet.` : ''}${toCoder ? ` Your ${toCoder === 1 ? 'answer to one question has' : `answers to ${toCoder} questions have`} not gone to the coder. ${toCoder === 1 ? 'It goes' : 'They go'} with Fix selected or Fix recommended.` : ''}`;
    const stays = staysOpenText(card);
    const waits = card.waitsOn.length ? ` ${card.together?.length ? 'These tickets still wait' : 'The ticket still waits'} on ${esc(card.waitsOn.map((d) => d.key ?? d.ref).join(', '))}.` : '';
    // What security does to the verdict is said again here: the mark above may be scrolled out of view.
    const why = verdictOf(card)?.why;
    const warning = why ? ` ${esc(why)}` : '';
    // The advice comes first: it is why the board did not ask for this merge.
    const advised = card.advisedWait ? `<strong>The advice is to wait for ${esc(card.advisedWait.ref)}: ${esc(card.advisedWait.reason)}</strong><br>` : '';
    return `${reviewed}<div class="confirm" role="group" aria-labelledby="confirm-text"><p id="confirm-text">${advised}<strong>Merge PR #${pr.number} into ${esc(pr.baseRefName)}?</strong>${goesAlongText(card)}${left}${warning}${asks}${stays}${waits} The commits become one commit. You can't undo this here.</p>
      <p class="actions"><button type="button" id="merge-now" data-act="merge"${off}>${x.busy ? 'Merging…' : 'Merge now'}</button><button type="button" class="quiet" data-cancel${off}>Cancel</button></p></div>${error}`;
  }
  const to = `${state.data.id}/prs/${pr.number}`;
  const asked = reviewQuestions(card.report, answers, keptOf(card));
  const answer = answerParams(to, 'panel-', (x) => answers.find((a) => a.question === x.item) ?? null, { says: afterText, head: pr.headSha, off: Boolean(x.busy) });
  // A question keeps its own form, and gets the kind and the explanation a tick box has.
  const findingAt = (q) => { const i = card.report.findings.findIndex((f) => hasOptions(f) && f.title === q.item); return [card.report.findings[i], i]; };
  const questions = asked.length ? `<div class="review-questions">${questionsHtml(asked, { inline: esc, by: 'reviewer', answer, tag: (q) => ` ${severityTagHtml(findingAt(q)[0], { answered: Boolean(answerOf(answers, { title: q.item })) })}${kindTagHtml(findingAt(q)[0])}`, more: (q) => explainHtml(...findingAt(q), 'f', { plain: false, outcome: outcomeOfReview(card, findingAt(q)[0]) }) })}</div>` : '';
  const older = securityOlderHtml(card);
  // Minor findings of both reports stand together in one fold; everything else that is open stands in the box, the conflict first.
  const minor = ({ f }) => f.severity === 'minor';
  const rows = (mine, theirs) => mine.map(({ f, i }) => `<li><label><input type="checkbox" id="pick-${i}" data-pick="${i}"${off}> ${severityTagHtml(f)}${kindTagHtml(f)} <span>${esc(f.title)}</span></label>${explainHtml(f, i, 'f', { outcome: outcomeOfReview(card, f) })}${ownNote(card, f)}</li>`).join('') + securityPicksHtml(theirs, off, card.outcomes);
  const big = conflictPickHtml(pr, off) + rows(open.filter((p) => !minor(p)), security.filter((p) => !minor(p)));
  const [small, smallSecurity] = [open.filter(minor), security.filter(minor)];
  const doNow = (list) => list.filter(({ f }) => adviceOf(f)?.do === 'now' && ownTicketOf(card, f) == null).length;
  const securityNow = doNow(smallSecurity);
  const fold = minorFoldHtml(rows(small, smallSecurity), {
    of: small.length + smallSecurity.length,
    ticked: small.filter(({ i }) => x.picked.has(i)).length + smallSecurity.filter(({ i }) => x.pickedSecurity.has(i)).length,
    now: (card.reportCurrent ? doNow(small) : 0) + securityNow,
    reviewers: securityNow > 0,
  });
  const box = big ? `<ul class="plain picks choose">${big}</ul>` : '';
  const advised = advisedPicks(card);
  // With an important finding or a conflict the advice is the thing to do, so its button stands out instead of the merge.
  const stands = advised.count > 0 && (advised.important || advised.conflict);
  const saving = answerSaving(to);
  const fixOff = saving ? ' disabled aria-describedby="fix-wait"' : off;
  const recommended = advised.count ? `<button type="button" id="fix-recommended"${stands ? '' : ' class="quiet"'} data-act="fix-recommended"${fixOff}>${x.busy === 'fix-recommended' ? 'Asking…' : `Fix recommended (${advised.count})`}</button>` : '';
  return `${waitsLineHtml(card, waitsTarget(card, r, d))}${questions}${box}${fold}${box || fold || questions ? '' : '<p>Nothing to fix.</p>'}${conflictUnknownHtml(pr)}${older}
    <details class="drop note-fold" data-key="note"${x.note ? ' open' : ''}><summary id="note-summary">Something else that should change?</summary>
      <label class="visually-hidden" for="fix-note">Something else that should change (optional)</label>
      <textarea id="fix-note" rows="2" maxlength="4000"${off}></textarea></details>
    ${reviewed}
    ${recommended ? openQuestionsHtml(card) : ''}${saving ? '<p class="muted" id="fix-wait">Your answer is being saved. You can ask for a fix when it is.</p>' : ''}
    <p class="actions"><button type="button" id="fix" class="quiet" data-act="fix"${fixOff}>${x.busy === 'fix' ? 'Asking…' : 'Fix selected'}</button>${recommended}${approveButton(card, 'panel', stands ? 'data-confirm class="quiet"' : 'data-confirm', off)}</p>
    ${reasonHtml(card, 'panel')}${error}`;
}

/** A line per question without an answer, above the buttons: "Fix recommended" leaves it to you. */
const openQuestionsHtml = (card) => (card.report.findings ?? []).filter((f) => placeOf(f, card.reviewAnswers ?? []) === 'open')
  .map((f) => {
    const advised = f.options.find((o) => o.advice === true);
    return `<p class="muted fix-open">No answer yet: “${esc(f.title)}”.${advised ? ` The reviewer’s advice: “${esc(advised.text)}”.` : ''} Fix recommended does not answer it for you.</p>`;
  }).join('');

/** For a PR you looked at yourself on GitHub. The lead hears it and reads your comments there. */
function reviewedHtml(card) {
  const { pr, fix } = card;
  if (pr?.state !== 'OPEN' || pr.isDraft || (fix && fix.kind !== 'reviewed')) return '';
  const error = draft.fixError === card.id ? `<p class="notice" role="alert">${esc(draft.error)}</p>` : '';
  if (fix) {
    return `<p class="signal" id="reviewed-line" tabindex="-1"><strong>You said your review is done</strong>, ${esc(ago(fix.requestedAt))}. ${fix.status === 'sent' ? 'The lead has picked it up.' : 'The lead hears it when it watches the board, or the next time you use /team.'}</p>
      <p class="actions"><button type="button" class="quiet" data-act="withdraw">Withdraw</button></p>${error}`;
  }
  return `<p>${link(`${pr.url}/files`, `Review PR #${pr.number} on GitHub`)} and write your comments there. Click the button when you are done, and the lead takes it from there.</p>
    <p class="actions"><button type="button" id="reviewed" class="quiet" data-act="reviewed"${draft.busy ? ' disabled' : ''}>${draft.busy ? 'Sending…' : 'My review is done'}</button></p>${error}`;
}

/** A fix was asked for the newest commit of an open pull request: until the agent pushes, there is nothing to choose and nothing to merge. */
const fixAsked = (card) => card.pr?.state === 'OPEN' && Boolean(card.fix) && card.fix.kind !== 'reviewed' && card.fix.headSha === card.pr.headSha;

const fixErrorHtml = (card) => (draft.fixError === card.id ? `<p class="notice" role="alert">${esc(draft.error)}</p>` : '');

/** What the user asked for: the findings, those of security, the conflict, the answers and their own words. */
function fixPointsHtml(fix) {
  const points = `${fix.conflict ? `<li>${esc(conflictTitle(fix.conflict.base))}</li>` : ''}${fix.findings.map((f) => `<li>${esc(f.title)}</li>`).join('')}${(fix.securityFindings ?? []).map((f) => `<li><span class="tag security">Security</span> ${esc(f.title)}<span class="visually-hidden"> (from the security report)</span></li>`).join('')}`;
  const answers = (fix.answers ?? []).map((a) => `<li>${esc(a.question)} <strong>${esc(a.own ? `Your own answer: ${a.own}` : `You chose “${a.answer}”`)}</strong></li>`).join('');
  const items = `${points}${answers}${fix.note ? `<li>Your note: “${esc(fix.note)}”</li>` : ''}`;
  return items ? `<ul>${items}</ul>` : '';
}

const copyFixHtml = (card) => `<button type="button" id="copy-fix" class="quiet" data-copy="${esc(card.fixMessage)}" data-label="Copy message">Copy message</button>`;

/** After "Fix selected", until the agent pushes a new commit. */
function fixHtml(card) {
  const { fix } = card;
  const agent = card.sessions.find((s) => !s.isArchived);
  const where = fix.status === 'sent' ? `Sent to the agent ${esc(ago(fix.sentAt))}.` : `Asked ${esc(ago(fix.requestedAt))}. A lead that watches the board sends it to the agent.${agent ? ' No lead open? Copy the message and paste it in the agent’s session.' : ' No session is open for this ticket, so the lead has to start one.'}`;
  return `<p>${where}</p>
    ${fixPointsHtml(fix)}
    <p class="actions">${copyFixHtml(card)}<button type="button" class="quiet" data-act="withdraw">Withdraw</button></p>${fixErrorHtml(card)}`;
}

/** A request that is done without a new commit (AB-290): kept here to read. The board's own are listed per attempt. */
function fixDoneHtml({ fixDone, autoFix }) {
  if (!fixDone) return '';
  return `<p>Done without a new commit. The reviewer looked again.</p>${fixDone.by === 'board' && autoFix ? '' : fixPointsHtml(fixDone)}`;
}

/** Why a ticket stays in Building after the reviewer looked again on the same commit. */
const stillOpenHtml = ({ fixStillOpen: n }) => (n ? `<p class="notice">The reviewer looked again. Still open: ${n} ${n === 1 ? 'point' : 'points'}.</p>` : '');

/** Why it still stays although the asked points are solved (`fixWaits`, of `fixWithoutCommit`). */
const WAITS = { conflict: 'the conflict needs a new commit', note: 'the board can’t tell whether your note is done', important: 'an important point is open' };
const fixWaitsHtml = ({ fixWaits }) => (fixWaits ? `<p class="notice">The reviewer looked again and the asked points are solved. It stays here because ${fixWaits.map((w) => WAITS[w]).join(', and ')}. You can withdraw the fix request.</p>` : '');

const FIX_BLOCKS = 'A fix was asked for on this commit.';

/** "Your decision" after a fix was asked: what was asked and where the request is, in place of the points. The merge button is off, as the server refuses it. */
function askedHtml(card, r, d) {
  const { fix } = card;
  const agent = card.sessions.find((s) => !s.isArchived);
  const sent = fix.status === 'sent';
  const where = sent ? ` The lead sent it to the agent ${esc(ago(fix.sentAt))}.` : ` A lead that watches the board sends it to the agent.${agent ? ' No lead open? Copy the message under Notes for the agent and paste it in the agent’s session.' : ' No session is open for this ticket, so the lead has to start one. The message is under Notes for the agent.'}`;
  const blocks = card.mergeBlocks?.length ? card.mergeBlocks : [FIX_BLOCKS];
  const off = { ...card, mergeBlocks: [...blocks, 'Withdraw the fix request first.'] };
  return `${waitsLineHtml(card, waitsTarget(card, r, d))}<div class="signal fix-status">
      <p><strong>${fix.by === 'board' ? 'The board asked for a fix' : 'You asked for a fix'}</strong>, ${esc(ago(fix.requestedAt))}.${fix.by === 'board' ? ` ${esc(attemptText(card))}.` : ''}${where}</p>
      ${card.noLead ? `<p class="notice">${esc(card.noLead)}</p>` : ''}
      ${fixPointsHtml(fix)}
      ${stillOpenHtml(card)}
      ${fixWaitsHtml(card) || '<p class="muted">A new review comes here when the agent has pushed the fix.</p>'}
    </div>
    <p class="actions"><button type="button" id="withdraw" class="quiet" data-act="withdraw"${draft.busy ? ' disabled' : ''}>Withdraw the fix request</button>${approveButton(off, 'panel', 'data-confirm')}</p>
    ${reasonHtml(off, 'panel')}${fixErrorHtml(card)}`;
}

/** Each attempt of auto-fix on this pull request: what was asked and when. */
function attemptsHtml(card) {
  const { autoFix } = card;
  if (!autoFix) return '';
  return `<ul class="attempts">${autoFix.attempts.map((a) => `<li><strong>Fix ${a.n} of ${autoFix.of}</strong>, asked by the board ${esc(ago(a.at))}${a.minorOnly ? ', minor findings only' : ''}.${a.withdrawn ? ' You withdrew it.' : ''}<ul>${a.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></li>`).join('')}</ul>`;
}

/** Where auto-fix has this card now, under the head of the panel. */
const ownLineHtml = (card) => { const line = ownTicketLineHtml(card, ticketUrl); return line ? `<p class="own-tickets">${line}</p>` : ''; };
const autoLineHtml = (card) => `${card.goesBack ? `<p class="tags">${markHtml('making', 'Goes back to the coder')}</p>` : ''}${card.autoHeld ? `<p class="notice">${esc(card.autoHeld)}</p>` : ''}`;

/** Of a ticket the board merged: that it did, without a click, and when (D77), and what was looked at (AB-258). */
function mergedByBoardHtml(card) {
  const { mergedByBoard: at, mergedRecord: record = {} } = card;
  if (!at) return '';
  const was = record.sensitive || record.large ? widely({ sensitive: record.sensitive, large: record.large }, 'was', record.position) : '';
  // A security report that was there had nothing important: with one the board merges nothing.
  const looked = record.securityReport ? 'The checks passed, the reviewer said “Would merge”, and the security review found nothing important.' : `The checks passed and the reviewer said “Would merge”.${record.specialist === false ? ' This project has no security specialist.' : ''}`;
  return `<p class="auto-merge">The board merged this by itself, <time datetime="${esc(at)}">${esc(sinceText(at))}</time>.${was} ${looked}</p>`;
}

/** " It is sensitive, and auto-merge is on “Almost all tickets”.", '' for an ordinary ticket (AB-258). */
function widely(card, is, position = 'all') {
  const words = [(card.sensitive || card.prSensitive) && 'sensitive', (card.large || card.prLarge) && 'large'].filter(Boolean).join(' and ');
  return words ? ` It ${is} ${words}, and auto-merge ${is} on “${position === 'all' ? 'Almost all tickets' : 'Ordinary tickets'}”.` : '';
}

/** Whether the board merges it by itself, and why not (D76): above "Your decision". With auto-merge off only that a check on the main branch fails. */
function autoMergeHtml(card) {
  const { autoMerge, mainFails, mergeBlocks = [] } = card;
  if (!autoMerge?.on) return mainFails ? `<p class="notice">${esc(mainFails)}${mergeBlocks.length ? '' : ' You can still merge this.'}</p>` : '';
  if (!autoMerge.blocks.length) return `<p class="auto-merge">The board merges this by itself at its next look.${autoMerge.position === 'all' ? widely(card, 'is') : ''}</p>`;
  return `<div class="auto-merge"><p>The board won't merge this by itself:</p><ul>${autoMerge.blocks.map((b) => `<li>${esc(b.text)}${b.files ? ` ${b.files.map((f) => `<code>${esc(f)}</code>`).join(', ')}` : ''}</li>`).join('')}</ul></div>`;
}

/** "Fix asked for" under Details: one line, the rest stands with the decision. */
const fixLineHtml = (fix) => `<p>Asked ${esc(ago(fix.requestedAt))}. ${fix.status === 'sent' ? `The lead sent it to the agent ${esc(ago(fix.sentAt))}.` : 'Not sent to the agent yet.'}</p>`;

/** The "Depends on" line has its own section with names and states, so it is left out of the text. */
const storyText = (card) => (card.dependsOn.length ? card.body.replace(/^\W*depends on\b.*$/im, '') : card.body);

/** "the pull request, the review report and the ticket", with a capital: the line under the title of a fold. */
const inOneLine = (names) => { const text = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]; return text[0].toUpperCase() + text.slice(1); };

/** A fold under the choice: `parts` are [name, html]. Its line names only what is really in it. Nothing in it, no fold. */
function dropHtml(key, title, parts) {
  const there = parts.filter(([, html]) => html);
  if (!there.length) return '';
  return `<details class="drop more-fold" data-key="${key}"><summary id="${key}-summary">${title}<span class="muted">${esc(inOneLine(there.map(([name]) => name)))}</span></summary>${there.map(([, html]) => html).join('')}</details>`;
}

const section = (title, html) => (html ? `<section><h3>${title}</h3>${html}</section>` : '');

const agentRows = (list) => list
  .map(
    (s) => `<li class="agent"><div><strong>${esc(s.title)}</strong>
      <span class="muted">${esc(modelName(s.model))}${s.effort ? `, ${esc(s.effort)} effort` : ''}. Last active ${esc(ago(s.lastActivityAt))}${s.isArchived ? ', archived' : ''}</span></div>
      <a class="button" href="${esc(s.link)}">Open in Claude</a></li>`,
  )
  .join('');

const noSessionText = (card) => (card.column === 'ready' || card.column === 'brief' ? 'Nobody has started on this yet.' : 'No session matches this ticket. The work was probably done inside another session.');

const issueHtml = (card) => (card.number ? link(card.url, `Issue #${card.number} on GitHub`) : `<span class="muted">${card.brief ? esc(card.brief.path) : 'This PR closes no issue.'}</span>`);

/** The pull request: its link, where it stands and what is wrong with it. */
function pullHtml(card) {
  const { pr } = card;
  return pr && `<p>${link(pr.url, `#${pr.number} ${pr.title}`)}</p>
      <p class="tags"><span class="tag">${pr.isDraft ? 'Draft' : pr.state === 'MERGED' ? `Merged ${esc(ago(pr.mergedAt))}` : pr.state === 'OPEN' ? 'Open' : 'Closed'}</span>${checksWaitText(card) ? '' : checksTag(pr.checksState)}${conflictTag(pr)}${openMarksHtml(card)}<span class="tag">${pr.changedFiles} files, +${pr.additions} −${pr.deletions}</span></p>
      ${openNoteHtml(card)}
      ${pr.checks.filter((c) => !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(c.result)).map((c) => `<p>${link(c.url, c.name)}: ${esc(String(c.result).toLowerCase().replaceAll('_', ' '))}</p>`).join('')}
      ${card.otherPrs.map((p) => `<p class="muted">Also ${link(p.url, `#${p.number} ${p.title}`)} (${esc(p.state.toLowerCase())})</p>`).join('')}`;
}

/**
 * What waits for this ticket itself, and how many more wait through those: together the number on its row on Home (`holdsUp`).
 * A bundle is one row, so what waits for any of its tickets counts, and not its own tickets. A finished ticket waits for nothing;
 * on a ticket that is finished itself the list still says what it unblocked.
 */
function unblocksHtml(card, d, r) {
  const own = new Set([card, ...(card.together ?? [])].map((c) => c.number).filter((n) => n != null));
  const tickets = [card, ...d.cards.filter((c) => c !== card && own.has(c.number))];
  const done = (u) => card.column !== 'done' && d.cards.find((c) => c.id === u.id)?.column === 'done';
  const direct = [...new Map(tickets.flatMap((c) => c.unblocks).filter((u) => !own.has(u.number) && !done(u)).map((u) => [u.id, u])).values()];
  const more = (card.holdsUp ?? 0) - direct.length;
  const items = direct.map((u) => `<li><a href="${esc(href({ ...r, item: u.id }))}">${esc(u.key ? `${u.key} · ${u.name}` : u.name)}</a></li>`).join('');
  return direct.length ? `<ul class="plain">${items}</ul>${more > 0 ? `<p class="muted">and ${more} more through these</p>` : ''}` : '';
}

/** What the ticket waits on, what waits on it, and the ticket itself: the end of every panel. */
function ticketParts(card, d, r) {
  const dep = (x) => {
    const target = x.number != null && d.cards.find((c) => c.number === x.number);
    const text = x.name ? (x.key ? `${x.key} · ${x.name}` : x.name) : x.ref;
    return `<li>${markHtml(x.state === 'CLOSED' ? 'holds' : 'later', x.state === 'CLOSED' ? 'Done' : x.state === 'OPEN' ? 'Open' : 'Unknown')} ${target ? `<a href="${esc(href({ ...r, item: target.id }))}">${esc(text)}</a>` : link(x.url, text)}</li>`;
  };
  return {
    waits: section('Depends on', card.dependsOn.length && `<ul class="plain">${card.dependsOn.map(dep).join('')}</ul>`),
    unblocks: section('Unblocks', unblocksHtml(card, d, r)),
    story: card.brief ? section('Brief', briefHtml(d.briefs.find((b) => `brief-${b.slug}` === card.id), d, 'panel-')) : section(card.number ? 'Story' : 'Description', `<div class="md">${markdown(storyText(card), d.repo) || '<p class="muted">No description.</p>'}</div>`),
  };
}

/** Under the choice of a review: everything there is to know. The points that stand under "Your decision" are not listed again. */
function detailsHtml(card, d, r, own) {
  const above = aboveOf(card);
  const rep = card.report;
  const findings = rep.findings ?? [];
  const rest = findings.map((f, i) => (above.review.has(i) ? '' : findingOf(card, f, i, true))).join('') || (findings.length ? '' : '<p>No findings.</p>');
  const open = [...above.review].filter((i) => placeOf(findings[i], card.reviewAnswers ?? []) !== 'gone').length;
  const { waits, unblocks, story } = ticketParts(card, d, r);
  return dropHtml('details', 'Details', [
    ['the pull request', section('Pull request', `${pullHtml(card)}<p>${issueHtml(card)}</p>`)],
    ['your own review', section('Your own review', own)],
    ['the review report', section('Review report', `${conclusionHtml(card)}${byWhomHtml(rep)}${underDecisionHtml(open)}${rest}`)],
    ['the security report', securitySection(card, ago, modelName, agentRows, above.security)],
    [card.autoFix ? 'the fix that was asked' : 'the fix you asked for', section('Fix asked for', `${fixAsked(card) ? fixLineHtml(card.fix) : ''}${fixDoneHtml(card)}${attemptsHtml(card)}`)],
    ['what it waits on', waits],
    ['what it unblocks', unblocks],
    ['the ticket', story],
  ]);
}

/** The second fold of a review: what an agent needs, and nothing you have to read to decide. */
function notesHtml(card) {
  const reports = [[card.report, 'f'], [card.securityReport, 's']];
  const forCoder = reports.flatMap(([rep, key]) => (rep?.findings ?? []).flatMap((f, i) => (f.file || f.code || f.comment
    ? [`<div class="for-coder"><strong>${key === 's' ? '<span class="tag security">Security</span> ' : ''}${esc(f.title)}</strong>${coderPartHtml(f, rep, `copy-${key}${i}`)}</div>`] : [])));
  const securityChecked = checkedHtml(card.securityReport);
  const checked = `${checkedHtml(card.report)}${securityChecked ? `<h4>By the security specialist</h4>${securityChecked}` : ''}${conventionsHtml(card.report)}`;
  const sessions = agentRows([...card.sessions, ...card.reviewers, ...(card.securitySessions ?? [])]);
  const none = !card.brief && !card.sessions.length ? `<p class="muted">${noSessionText(card)}</p>` : '';
  return dropHtml('agent', 'Notes for the agent', [
    ['the fix message', fixAsked(card) && card.fixMessage ? section('The fix message', `<p class="actions">${copyFixHtml(card)}</p>`) : ''],
    ['the text for the pull request and the code', section('Per finding, for the coder', forCoder.join(''))],
    ['what was checked', section('What was checked', checked)],
    ['the sessions', section('Sessions', `${none}${sessions ? `<ul class="plain">${sessions}</ul>` : ''}`)],
  ]);
}

/** Under the name, in every column: why the ticket is sensitive or large, or that it doesn't say clearly. */
function flagsWhyHtml(card) {
  const line = (word, why, before) => `<strong>${word}:</strong> ${esc(why || 'the ticket doesn’t say why')}.${before ? ' The ticket said this before.' : ''}`;
  const lines = [
    card.sensitive && line('Sensitive', card.sensitiveWhy, card.sensitiveBefore),
    card.large && line('Large', card.largeWhy, card.largeBefore),
    card.sensitiveUnsaid && `${markHtml('later', 'Not clear if sensitive')} Ask the lead to write it in the ticket.`,
  ].filter(Boolean);
  return lines.length ? `<p class="flags-why">${lines.join('<br>')}</p>` : '';
}

export function ticketHtml(current, d, r) {
  const card = asChosen(current);
  const column = d.columns.find((c) => c.id === card.column).title;
  // A review has its own form: what it is about, the choice, and the rest behind two folds.
  // A ticket that went back to Building because you asked for a fix keeps that form; the header says Building.
  const asked = card.column === 'building' && Boolean(card.report) && fixAsked(card);
  const review = card.column === 'review' || asked;
  const { pr } = card;
  const others = (card.together ?? []).map((t) => `<a href="${esc(href({ ...r, item: t.id }))}">${t.key ? `${esc(t.key)}${flagWordsHtml(t)} · ${esc(t.name)}` : `${esc(t.name)}${flagWordsHtml(t)}`}</a>`).join(', ');
  const head = `<header class="panel-head">
      <p><span class="ref">${esc(refOf(card))}${flagWordsHtml(card)}</span> <span class="tag${waitsLater(card) ? '' : ` state-${card.column}`}">${esc(column)}</span> ${advisedMarkHtml(card)}</p>
      <button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(card.name)}</h2>
      ${flagsWhyHtml(card)}
      ${mergedByBoardHtml(card)}
      ${mergedUnreviewedHtml(card)}
      ${noReviewHeldHtml(card)}
      ${card.parts ? `<p>${partTagsHtml(card.parts, { href: (name) => href({ project: r.project, view: 'specs', item: slugOf(name) }), all: true })}</p>` : ''}
      ${card.stars ? `<p>${starsHtml(card.stars)}</p>` : ''}
      ${epicLineHtml(d, r, card.epic)}
      ${review ? '' : `<p>${issueHtml(card)}</p>`}
    </header>
    ${card.advisedWait ? `<p class="advised">${esc(sentence(card.advisedWait.reason))} ${card.advisedWait.id ? `<a href="${esc(href({ ...r, item: card.advisedWait.id }))}">Open ${esc(card.advisedWait.ref)}</a>. ` : ''}You can still merge or choose what to fix.${advisedSince(card)}</p>` : ''}
    ${card.column !== 'done' && mergeOrderText(card) ? `<p class="merge-order">${esc(mergeOrderText(card))}</p>` : ''}
    ${checksWaitText(card) ? `<p class="checks-wait">${esc(checksWaitText(card))}</p>` : ''}
    ${autoLineHtml(card)}${ownLineHtml(card)}
    ${others ? `<p class="together">Together with ${others}. ${pr ? 'One pull request for all of them: what you choose here holds for every one.' : 'They are built in one pull request.'}</p>` : ''}`;
  // In a review, "My review is done" that is said already stands with the buttons, not once more under Details.
  const own = justMerged.has(pr?.url) || (review && card.fix?.kind === 'reviewed') ? '' : reviewedHtml(card);
  if (card.column === 'review' && card.pr && (card.report || card.noReview)) {
    draftFor(card);
    draft.shown = card;
  }
  // Nobody reviewed this one (D346): no report, verdict or finding, only the change itself.
  if (card.noReview && card.column === 'review') {
    const { waits, unblocks, story } = ticketParts(card, d, r);
    return `${head}
    ${justMerged.has(pr?.url) ? '' : autoMergeHtml(card)}
    <section><h3 id="decision" tabindex="-1">Your decision</h3>${waitsLineHtml(card, waitsTarget(card, r, d))}${noReviewHtml(card, { project: d.id, x: draftFor(card), merged: justMerged.has(pr.url) })}</section>
    ${section('Pull request', `${pullHtml(card)}<p>${issueHtml(card)}</p>`)}
    ${waits}
    ${unblocks}
    ${story}`;
  }
  if (review) {
    return `${head}
    ${aboutHtml(card.report)}
    ${justMerged.has(pr?.url) ? '' : autoMergeHtml(card)}
    <section><h3 id="decision" tabindex="-1">Your decision</h3>${atReviewHtml(card)}${staleHtml(card)}${verdictLineHtml(card)}${asked ? askedHtml(card, r, d) : justMerged.has(pr?.url) ? `<p>${MERGED_HERE}</p>` : decisionHtml(card, r, d)}</section>
    ${detailsHtml(card, d, r, own)}
    ${notesHtml(card)}`;
  }
  const sessions = agentRows(card.sessions);
  const { waits, unblocks, story } = ticketParts(card, d, r);
  return `${head}
    ${section('Agent', card.brief ? '' : sessions ? `<ul class="plain">${sessions}</ul>` : `<p class="muted">${noSessionText(card)}</p>`)}
    ${section('Pull request', pullHtml(card))}
    ${section('Review report', card.mergedUnreviewed ? '' : summaryHtml(card))}
    ${section('Findings', reportHtml(card) + (card.reviewers.length ? `<ul class="plain">${agentRows(card.reviewers)}</ul>` : ''))}
    ${securitySection(card, ago, modelName, agentRows)}
    ${section('Your own review', own)}
    ${section('Fix asked for', `${card.fix && card.fix.kind !== 'reviewed' ? `${fixHtml(card)}${stillOpenHtml(card)}${fixWaitsHtml(card)}` : ''}${fixDoneHtml(card)}${attemptsHtml(card)}`)}
    ${waits}
    ${unblocks}
    ${story}`;
}

/**
 * While you are choosing, a card that auto-fix takes does not change under your hands: the panel keeps showing it as it
 * was, so what you typed stays readable, until you close it. A click in it is still checked by the server.
 */
function asChosen(card) {
  const taken = card.goesBack || (card.fix?.by === 'board' && card.fix.headSha === card.pr?.headSha);
  const was = draft.shown;
  if (!taken || was?.id !== card.id || was.pr.headSha !== card.pr.headSha || !(draft.chose || draft.confirm)) return card;
  return was;
}

/** The panel was closed or shows something else: from now on it shows the card as it is. */
export function letGo() {
  forgetMissed();
  draft.chose = false;
  draft.shown = null;
}

/** Merge, fix, reviewed or withdraw. The server checks everything again before it does anything. */
async function act(card, action) {
  if (draft.busy) return;
  draft.busy = action;
  draft.error = null;
  draft.fixError = null;
  render();
  const project = state.data.id;
  const id = draftId(card);
  // "Fix recommended" is a fix request with the advised points in place of your ticks. Your note goes along.
  const advised = action === 'fix-recommended' ? advisedPicks(card) : null;
  const verb = advised ? 'fix' : action;
  const picks = advised ?? (action === 'fix' ? { findings: [...draft.picked], securityFindings: [...draft.pickedSecurity], conflict: draft.conflict && Boolean(conflictBase(card.pr)) } : null);
  try {
    const res = await fetch(`/api/projects/${project}/prs/${card.pr.number}/${verb}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ headSha: card.pr.headSha, report: card.reportSeen, securityReport: card.securitySeen, findings: picks?.findings, securityFindings: picks?.securityFindings, note: verb === 'fix' ? draft.note : undefined, conflict: Boolean(picks?.conflict), change: card.noReview ? printOf(project, card) : undefined }),
    });
    if (!res.ok) throw new Error(await res.text());
    const done = (await res.json()).message;
    draft = { id: null };
    if (action === 'withdraw' && card.fix && card.fix.kind !== 'reviewed') takenBack.set(id, card.fix);
    else takenBack.delete(id);
    if (action === 'merge') return await afterMerge(card, project);
    $('said').textContent = done;
    // The button that was clicked is gone, so the keyboard goes to what says it went through: the line about your review,
    // which moves to above the buttons, or else the heading of the block that changed.
    await load();
    if (route().item !== card.id) return;
    const to = $(action === 'reviewed' ? 'reviewed-line' : 'decision');
    if (action === 'reviewed') to?.scrollIntoView({ block: 'center' });
    to?.focus({ preventScroll: action === 'reviewed' });
    return;
  } catch (e) {
    if (card.noReview) forgetChange(project, card);
    Object.assign(draft, { busy: false, confirm: false, fixError: ['withdraw', 'reviewed'].includes(action) ? card.id : null });
    draft.error = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  await load();
}

/**
 * The merge went through: the data is read again, the ticket closes on whatever tab it was open, and one sentence says what happened.
 * The data is read while the panel is still open, so the page under it is drawn at once and not as a moving transition. On Home the keyboard goes to the next row that waits.
 */
async function afterMerge(card, project) {
  justMerged.add(card.pr.url);
  const onHome = { project, view: 'home' };
  // A bundle has one row, which links to one of its tickets: not always the one that was open.
  const urls = [card, ...(card.together ?? [])].map((c) => href({ ...onHome, item: c.id }));
  const url = urls.find((u) => rowPlace(u) >= 0) ?? urls[0];
  const place = rowPlace(url);
  await load();
  loadOverview(); // its rows and its number are read again too
  sayMerged(project, card.together?.length ? `${ticketsText(card)} were merged` : `${refOf(card)} was merged`);
  const r = route();
  // Meanwhile the user may have closed the panel or opened something else: that stays as it is.
  const open = r.project === project && r.item === card.id;
  if (open) history.replaceState(null, '', href({ project, view: r.view, query: r.query }));
  render();
  if (open && r.view === 'home') focusNextRow(place, url);
}

/** What was ticked and typed is put back when the panel is drawn again. */
export function applyDraft(panel) {
  for (const x of panel.querySelectorAll('[data-pick]')) x.checked = draft.picked.has(Number(x.dataset.pick));
  for (const x of panel.querySelectorAll('[data-pick-security]')) x.checked = draft.pickedSecurity.has(Number(x.dataset.pickSecurity));
  for (const x of panel.querySelectorAll('[data-pick-conflict]')) x.checked = draft.conflict;
  if ($('fix-note')) $('fix-note').value = draft.note;
}

/** Where the keyboard goes when a panel is opened from Home: the decision, or the question before a merge. */
export const want = { item: null, id: null };

/** "Approve and merge" on Home: the panel opens with the same question as its own button gives. */
export function askMerge(card) {
  const x = draftFor(card);
  x.confirm = true;
  x.error = null;
  Object.assign(want, { item: card.id, id: 'merge-now' });
}

/** "Go to the brief" on Home: the brief's window opens on that heading. */
export function askBrief(card) {
  Object.assign(want, { item: card.id, id: `panel-open-${card.id.replace(/^brief-/, '')}` });
}

/** "Choose what to fix" on Home: the panel opens on the tick boxes, also when a merge question was left open before. */
export function askFix(card) {
  const x = draftFor(card);
  x.confirm = false;
  x.error = null;
  Object.assign(want, { item: card.id, id: 'decision' });
}

/** A click in the panel of a ticket that is none of the shared ones. */
export function ticketClick(e) {
  const card = state.data?.cards.find((c) => c.id === route().item);
  if (!card) return;
  const action = e.target.closest('[data-act]')?.dataset.act;
  if (action) return act(card, action);
  const ask = e.target.closest('[data-confirm]');
  if (ask || e.target.closest('[data-cancel]')) {
    draft.confirm = Boolean(ask);
    draft.error = null;
    render();
    $(ask ? 'merge-now' : 'approve')?.focus();
  }
}
$('panel').addEventListener('input', (e) => {
  // Anything you did in the form keeps it as it is while the board takes the card (`asChosen`).
  draft.chose = true;
  if (e.target.id === 'fix-note') draft.note = e.target.value;
  const pick = e.target.dataset.pick;
  if (e.target.dataset.pickConflict != null) draft.conflict = e.target.checked;
  if (e.target.dataset.pickConflict != null || pick != null || e.target.dataset.pickSecurity != null) draft.touched = true;
  if (pick != null) draft.picked[e.target.checked ? 'add' : 'delete'](Number(pick));
  const pickSecurity = e.target.dataset.pickSecurity;
  if (pickSecurity != null) draft.pickedSecurity[e.target.checked ? 'add' : 'delete'](Number(pickSecurity));
  // The line of the minor findings counts along right away, without drawing the panel again.
  const fold = e.target.closest?.('.minor-fold');
  if (fold) {
    const boxes = [...fold.querySelectorAll('input[type="checkbox"]')];
    $('minor-ticked').textContent = tickedText(boxes.filter((b) => b.checked).length, boxes.length);
  }
});
