// The "Approve and merge" button and what is said around it. Used in the ticket's panel and on Home, so both say the same.
// Only text in, text out: no page needed, so a test can read the markup.
import { answersOf, tallyOf } from './baseline-questions-tab.js';
import { parseBaselines } from './baselines.js';
import { aboutOf } from './about.js';
import { questions, readBrief } from './brief.js';
import { parseMap } from './map.js';
import { outcomeOf } from './outcomes.js';
import { ownTicketLineHtml, ownTicketOf } from './own-tickets.js';
import { markHtml } from './marks.js';
import { esc } from './markdown.js';
import { questionsHtml } from './questions.js';
import { requestsOnQuestion } from './request.js';
import { adviceOf, adviceText, kindTagHtml, outcomeHtml, severityTagHtml } from './report-view.js';
import { conflictBase, conflictTitle, allOpenOf, decisionQuestions, openFindingsOf, openSecurityOf } from './review.js';

const KINDS = [['important', 'important'], ['minor', 'minor'], ['question', 'questions']];

/** "Fix 1 of 2": how often auto-fix sent this pull request back, from the first request until the merge (D90). Empty before. */
export const attemptText = (card) => (card.autoFix ? `Fix ${card.autoFix.n} of ${card.autoFix.of}` : '');

/** The same with what the card in Building adds about the request that is there: asked by the board, and whether for minor findings only. */
export function autoFixText(card) {
  const fix = card.fix?.by === 'board' && card.column === 'building' ? card.fix : null;
  if (!fix) return attemptText(card);
  const only = card.autoFix?.attempts.find((a) => a.n === fix.attempt)?.minorOnly;
  return [attemptText(card), 'asked by the board', only && 'minor findings only'].filter(Boolean).join(', ');
}

/** What a card in Pre-review with a security review still waits for (D59b): which report is in and which is to come. null otherwise. */
export function securityWaitOf(card) {
  if (card.column !== 'prereview' || !card.securityReview) return null;
  const broken = card.securityUnreadable ? 'the security report can’t be read' : null;
  if (card.reportCurrent) return `Review is in, ${broken ?? 'waiting for the security report'}`;
  if (card.securityCurrent) return 'Security report is in, waiting for the review';
  return broken ? `Waiting for the review, and ${broken}` : 'Waiting for the review and the security report';
}

/** "1 important, 2 minor" for the findings that are still open. A question the user answered with "nothing" or "later" is not. `security` are the open findings of a security report about the newest commit. */
export function countsText(report, answers = [], security = [], card = {}) {
  // A minor finding with its own ticket no longer counts as open (D95).
  const open = [...openFindingsOf(report, answers).filter((f) => ownTicketOf(card, f) == null), ...security];
  const text = KINDS.map(([kind, many]) => [open.filter((f) => f.severity === kind).length, kind, many]).filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  const other = open.filter((f) => !KINDS.some(([kind]) => kind === f.severity)).length;
  if (other) text.push(`${other} other`);
  return text.length ? text.join(', ') : 'No findings';
}

/**
 * The one verdict on a pull request (D62b): { merge, why }, or null when there is none to show. Every place uses this.
 * An important security finding turns it red, also one from a report about an older commit: the board can't tell if it is fixed.
 * `why` says in words what security does to it, and is empty when the verdict is the reviewer's own.
 */
export function verdictOf(card) {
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
 * Whether a pull request stays quiet: it is in no list of "Waiting for you" and its marks don't ask. The one place that decides this
 * (AB-206, AB-275); `advisedWait` and `checksWait` themselves only say what it waits for, and that is shown either way.
 * With an open important finding, of the reviewer or of security, it asks all the same: choosing the fix can start now. So it does
 * when the board can't tell whether security's important finding is solved (`verdictOf` says why). Only in "Your review" can that be chosen; once a fix is asked for, the card is the agent's again and stays quiet.
 */
export const waitsLater = (card) => advisedLater(card) || checksLater(card);

/** There is an important finding to choose about, or the board can't tell whether there is. */
const asksImportant = (card) => Boolean(verdictOf(card)?.why) || allOpenOf(card).some((f) => f.severity === 'important');

/** Quiet because of the advice to merge another one first. */
export const advisedLater = (card) => Boolean(card.advisedWait) && !(card.column === 'review' && asksImportant(card));

/**
 * Quiet because its checks are not done, and not for so long that it asks all the same (AB-275). With a question it asks at once, and
 * with a conflict: then GitHub often runs no checks at all, and the fix can be asked now. Advice to wait comes first.
 */
export const checksLater = (card) => card.column === 'review' && Boolean(card.checksWait) && !card.checksWait.over && !advisedLater(card) &&
  !asksImportant(card) && !conflictBase(card.pr) && !allOpenOf(card).some((f) => f.severity === 'question');

/** What the checks of a pull request in "Your review" wait for, in words. Empty when they are done, or never come. */
export const checksWaitText = (card) => (card.column === 'review' ? card.checksWait?.text ?? '' : '');

/** `verdictOf` as a small mark, always with words, and the reason after it when security turns it red. Advised to wait: in quiet text (AB-206). */
export function verdictHtml(card) {
  const v = verdictOf(card);
  if (!v) return '';
  const mark = verdictTag(v, waitsLater(card));
  return v.why ? `${mark} <span class="muted verdict-why">${esc(v.why)}</span>` : mark;
}
/** The words of a verdict as a mark. `quiet`: in grey text, on a pull request that asks nothing yet (`waitsLater`). */
const verdictTag = (v, quiet) => {
  const words = v.merge ? 'Would merge' : 'Would not merge yet';
  return quiet ? `<span class="muted verdict-quiet">${words}</span>` : `<span class="tag verdict-${v.merge ? 'yes' : 'no'}">${words}</span>`;
};

/**
 * The verdict in one line, above the choices: the mark, and the reviewer's one sentence after it. A report from before `verdictLine` has the whole conclusion there.
 * When security turns a verdict red that the reviewer gave green, the reason stands there instead, and that the reviewer would merge.
 */
export function verdictLineHtml(card) {
  const rep = card.report;
  const v = verdictOf(card);
  const line = typeof rep.verdictLine === 'string' ? rep.verdictLine.trim() : '';
  const words = line ? `<span class="conclusion">${esc(line)}</span>` : `<span>The reviewer’s conclusion: ${esc(rep.summary)}</span>`;
  const why = v?.why ? `<span class="conclusion">${esc(v.why)}</span>` : '';
  const parts = why && rep.wouldMerge === true ? [why, '<span>The reviewer would merge it.</span>', line ? '' : words] : [words, why];
  return `<p class="verdict-line">${v ? `${verdictTag(v, waitsLater(card))} ` : ''}${parts.filter(Boolean).join(' ')}</p>`;
}

const ASKS = { nothing: 'Asks nothing of this pull request', fix: 'Asks a change in this pull request', later: 'Work for later, not in this pull request' };

/** The questions that stay under "Your decision": the open ones with answers to choose from, and those with an answer that asks a change. In the form `questionsHtml` draws. */
export function reviewQuestions(report, answers = [], keep = null) {
  return decisionQuestions(report, answers, keep)
    .map(({ finding: f }) => ({ item: f.title, q: String(f.title), about: String(f.plain ?? ''), options: f.options.map((o) => ({ text: String(o.text), detail: String(o.then ?? ''), line: ASKS[o.asks] ?? '', advised: o.advice === true })) }));
}

/** The marks about a ticket and its pull request that stay open after a merge. Words, not only a colour. A ticket left open is for the lead, and the other two ask the user only in Your review. */
export function openMarksHtml(card) {
  const asks = (!card.column || card.column === 'review') && !waitsLater(card) ? 'you' : 'later';
  return `${card.closedOpenPr ? markHtml(asks, 'Issue closed, PR still open') : ''}${card.leftOpen ? markHtml('later', 'PR merged, issue still open') : ''}${card.wontClose ? markHtml(asks, "Won't close the ticket") : ''}`;
}

/** What the panel says under "Pull request" about those marks. */
export const openNoteHtml = (card) => `${card.closedOpenPr ? '<p>The issue is already closed, but this pull request is still open. It is open work, so the ticket is not in Done.</p>' : ''}${card.leftOpen ? '<p>The pull request is merged but the issue is still open. The lead closes the ticket, or writes a new ticket for what is left.</p>' : ''}${card.wontClose ? `<p>This pull request doesn't say <code>Closes #${card.number}</code>, so the ticket stays open after the merge. The coder adds the line.</p>` : ''}`;

/** The advice to wait, as a grey mark (AB-206). Empty without the advice. */
export const advisedMarkHtml = (card) => (card.advisedWait ? markHtml('later', `Advised to wait for ${card.advisedWait.ref}`) : '');

/** "since today", "since yesterday" or "since 27 December": how long an advice to wait stands. Empty without a time that can be read. */
export function advisedSinceText(at, now = Date.now()) {
  const then = new Date(at ?? NaN);
  if (Number.isNaN(then.getTime())) return '';
  const day = (d) => new Date(d).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(then)) / 86_400_000);
  if (days <= 1) return days < 1 ? 'since today' : 'since yesterday';
  const year = then.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' };
  return `since ${then.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...year })}`;
}

/** A reason as a sentence of its own, for where more text follows it. */
export const sentence = (text) => (/[.!?…]["'”’)\]]*$/.test(text) ? text : `${text}.`);

/** The reason of an advice to wait and since when, as text for a row. */
export const advisedWhyText = (card) => [card.advisedWait.reason, advisedSinceText(card.advisedWait.at)].filter(Boolean).join(' · ');

/** The reviews that would wait for the user, but are better merged later: one per pull request. */
export const laterOf = (d) => oneRowEach(d.cards.filter((c) => c.column === 'review' && advisedLater(c)));

/** "1 more is better merged later". `others` is how many things wait for the user. */
export const laterText = (n, others) => `${n}${others ? ' more' : ` pull request${n === 1 ? '' : 's'}`} ${n === 1 ? 'is' : 'are'} better merged later`;

/** The ticket and those built together with it, in the order of their numbers. A ticket built alone is the only one. */
export const bundleOf = (card) => [card, ...(card.together ?? [])].sort((a, b) => (a.number ?? 0) - (b.number ?? 0));

/** One pull request is one row: a card whose bundle has an earlier card in the list is left out. */
export const oneRowEach = (cards) => cards.filter((c, i) => !cards.slice(0, i).some((x) => (c.together ?? []).some((t) => t.id === x.id)));

/** "AB-1", or "AB-1, AB-2 and AB-3". */
export function keysText(cards) {
  const all = cards.map((c) => c.key ?? `#${c.number}`);
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0];
}
/** Every ticket of a bundle, the card's own too. */
export const ticketsText = (card) => keysText(bundleOf(card));

/** The sentences in the question before a merge. */
export const goesAlongText = (card) => (card.together?.length ? ` It is one pull request for ${ticketsText(card)}: all of them go along.` : '');
export function staysOpenText(card) {
  // Of a bundle only the tickets the pull request does not close, whichever card is open.
  const open = bundleOf(card).filter((c) => c.wontClose);
  if (!open.length) return '';
  return ` PR #${card.pr.number} doesn't say ${open.map((c) => `Closes #${c.number}`).join(' or ')}, so ${open.length > 1 ? 'those tickets stay' : 'the ticket stays'} open after the merge.`;
}

/**
 * The fold next to a tick box, closed at first: what the user notices, what happens if it stays and what the writer of the report would do.
 * It stands outside the label, so opening it ticks nothing. A report from before these fields shows what it has.
 */
export function explainHtml(f, i, key = 'f', { plain = true, outcome = null } = {}) {
  const advice = adviceOf(f);
  const id = `explain-${key}${i}`;
  const part = (head, text) => (text ? `<h4>${head}</h4><p>${esc(text)}</p>` : '');
  // A question with answers says what it is about under its own line already, so it asks for no `plain`.
  const what = plain ? (f.ifLeft || advice ? part('What you notice', f.plain) : `<p>${esc(f.plain)}</p>`) : '';
  const body = what + part('If you leave it', f.ifLeft) + (advice ? part(advice.do === 'now' ? 'Why now' : 'Why it can wait', advice.because) : '') + part('Why it matters', f.why) + outcomeHtml(outcome, f);
  if (!body) return '';
  return `<details class="explain" data-key="${id}"><summary id="${id}">What it means${advice ? ` · ${esc(adviceText(advice, key))}` : ''}<span class="visually-hidden">: ${esc(f.title)}</span></summary>${body}</details>`;
}

/** The tick boxes of the open findings of the security report, under the reviewer's: `picks` is [{ f, i }] as `securityPicksOf` gives it, `i` the number in that report. The kind "Security" is not said twice. */
export const securityPicksHtml = (picks, off = '', outcomes = []) => picks.map(({ f, i }) => `<li><label><input type="checkbox" id="pick-s${i}" data-pick-security="${i}"${off}> ${severityTagHtml(f)} <span class="tag security">Security</span>${f.kind === 'security' ? '' : kindTagHtml(f)} <span>${esc(f.title)}<span class="visually-hidden"> (from the security report)</span></span></label>${explainHtml(f, i, 's', { outcome: outcomeOf(outcomes, 'security', f.title) })}</li>`).join('');

/** The tick box of a conflict with the branch the pull request goes into, the first point of "Your decision". Empty without one. */
export const conflictPickHtml = (pr, off = '') => {
  const base = conflictBase(pr);
  if (!base) return '';
  // No report has it, so the board explains it itself. No reviewer gave advice about it.
  const why = { plain: `This pull request conflicts with ${base}, so you can’t merge it.`, ifLeft: 'The pull request keeps waiting until the conflict is fixed.', title: conflictTitle(base) };
  return `<li><label><input type="checkbox" id="pick-conflict" data-pick-conflict${off}> ${markHtml('open', 'Conflict')} <span>${esc(conflictTitle(base))}</span></label>${explainHtml(why, '', 'conflict')}</li>`;
};

/** ", 1 ticked" or ", all ticked" behind the line of the minor findings, so no tick is hidden while the fold is closed. */
export const tickedText = (ticked, of) => (!ticked ? '' : ticked === of && of > 1 ? ', all ticked' : `, ${ticked} ticked`);

/** The minor findings of both reports, one line until it is opened. `now` is how many of them the writers would do now, `reviewers` when security is one of those. */
export function minorFoldHtml(rows, { of, ticked, now, reviewers }) {
  if (!of) return '';
  const would = now ? ` · the ${reviewers ? 'reviewers' : 'reviewer'} would do ${now} now` : '';
  return `<details class="drop minor-fold" data-key="minor"${ticked ? ' open' : ''}><summary id="minor-summary">${of === 1 ? 'One minor finding' : `${of} minor findings`}<span id="minor-ticked">${tickedText(ticked, of)}</span><span class="muted"> · not needed for a merge${would}</span></summary><ul class="plain picks">${rows}</ul></details>`;
}

/** GitHub works out a conflict a moment after a push. Until then there is no point, and the panel says why. */
export const conflictUnknownHtml = (pr) => (pr.state === 'OPEN' && pr.mergeable === 'UNKNOWN' ? `<p class="muted">GitHub hasn’t said yet whether this conflicts with ${esc(pr.baseRefName)}.</p>` : '');

/** One line when the security report is about an older commit: its findings have no tick boxes. */
export const securityOlderHtml = (card) => (card.securityReport && !card.securityCurrent ? '<p class="muted">The security report is about an older commit, so its findings can’t be chosen here.</p>' : '');

/** The pull requests (by address) merged from this page: what was read from GitHub may still say they are open. */
export const justMerged = new Set();
/** What stands where the buttons were, for as long as GitHub still says so. */
export const MERGED_HERE = 'You merged this pull request. The board has not read that from GitHub yet.';

const reasonId = (card, where) => `${where}-why-${card.id}`;

/** The reason a merge is not possible, in plain words. Empty when it is. */
export const reasonHtml = (card, where) => {
  const blocks = card.mergeBlocks ?? [];
  return blocks.length ? `<p class="muted merge-why" id="${esc(reasonId(card, where))}">Can't merge from here: ${esc(blocks.join(' '))}</p>` : '';
};

/** The button is off when the PR can't be merged; `attrs` says what a click does and `off` when something is busy. */
export const approveButton = (card, where, attrs, off = '') => {
  const blocks = card.mergeBlocks ?? [];
  const id = where === 'panel' ? 'approve' : `${where}-approve-${card.id}`;
  return `<button type="button" id="${esc(id)}" ${attrs}${blocks.length ? ` disabled aria-describedby="${esc(reasonId(card, where))}"` : off}>Approve and merge</button>`;
};

/** The open tickets this one waits on, as "AB-3, AB-5": a link where `targetUrl(dep)` knows the ticket on the board, plain text otherwise. Empty without `waitsOn`. */
export function waitsOnHtml(card, targetUrl = () => null) {
  return (card.waitsOn ?? []).map((d) => {
    const text = esc(d.key ?? d.ref);
    const to = targetUrl(d);
    return to ? `<a href="${esc(to)}">${text}</a>` : text;
  }).join(', ');
}

/** One line above the choices in the ticket's panel when it waits on another open ticket. The button stays on: the board holds nothing back (D25). Empty without `waitsOn`. */
export function waitsLineHtml(card, targetUrl) {
  const many = (card.waitsOn ?? []).length > 1;
  const list = waitsOnHtml(card, targetUrl);
  return list ? `<p class="waits-on">${markHtml('later', 'Waits on')} This pull request waits on ${list}: merge ${many ? 'those tickets' : 'that ticket'} first.</p>` : '';
}

/** What the row says a review is about: the part and the first sentence. A report from before them says so, with the reviewer's conclusion. */
function rowAboutHtml(report) {
  const { part, about } = aboutOf(report);
  if (about.length) return `<span class="about-line">${part ? `<span class="tag part">${esc(part)}</span> ` : ''}${esc(about[0])}</span>`;
  return `<span class="muted">No summary yet.${report?.summary ? ` The reviewer’s conclusion: ${esc(report.summary)}` : ''}</span>`;
}

/** The counts on the row. A conflict stands in front and counts with no finding: `countsText` is about the reports only. */
export function rowCountsText(card) {
  const counts = countsText(card.report, card.reviewAnswers, openSecurityOf(card.securityReport, card.securityCurrent), card);
  if (!conflictBase(card.pr)) return counts;
  return counts === 'No findings' ? '1 conflict' : `1 conflict, ${counts}`;
}

/** "· Sensitive · Large" behind the number of a ticket, so it is read out with it. Empty for a ticket that is neither. */
export function flagWordsHtml(c) {
  const words = [c.sensitive && 'Sensitive', c.large && 'Large'].filter(Boolean);
  return words.length ? `<span class="flags"> · ${words.join(' · ')}</span>` : '';
}

/** On an open ticket that doesn't say clearly whether it is sensitive, unless none does: the board says that once. */
export const unsaidMarkHtml = (c) => (c.unsaidMark ? markHtml('later', 'Not clear if sensitive') : '');

/** A space and the mark, or nothing: behind the name of a ticket on a row. */
export const unsaidAfterHtml = (c) => (c.unsaidMark ? ` ${unsaidMarkHtml(c)}` : '');

/** Why a ticket goes first (AB-209), in words: on a row, a line and a card. */
export const priorityTagHtml = (c) => (c.priority ? `<span class="tag priority">${esc(c.priority)}</span>` : '');

/**
 * What stands at an epic on Home and on Board: the button that gives it priority, or "Priority" with "Remove". While another
 * epic has it, a click asks first. `ui` is { asking: '<project>/<epic>', failed: { at, why } }.
 */
export function priorityButtonHtml(d, epic, { asking = null, failed = null } = {}) {
  if (!epic?.takesPriority) return '';
  const n = Number(epic.number);
  const at = `${d.id}/${n}`;
  const of = (words) => `<span class="visually-hidden">${words} ${esc(epic.name)}</span>`;
  const why = failed?.at === at ? `<span class="notice" role="alert">${esc(failed.why)}</span>` : '';
  if (d.priority?.epic === n) return `<span class="priority-at"><span class="tag priority">Priority</span> <button type="button" class="quiet" id="priority-${n}" data-priority-remove="${n}">Remove${of(' priority from')}</button>${why}</span>`;
  if (asking === at && d.priority) return `<span class="priority-at" role="group" aria-labelledby="priority-ask"><span id="priority-ask">Give ${esc(epic.name)} priority instead of ${esc(d.priority.name)}?</span> <button type="button" id="priority-yes" data-priority-yes="${n}">OK</button> <button type="button" class="quiet" id="priority-no" data-priority-no="${n}">Cancel</button>${why}</span>`;
  return `<span class="priority-at"><button type="button" class="quiet" id="priority-${n}" data-priority-give="${n}">Give priority${of(' to')}</button>${why}</span>`;
}

/** The key and name of a ticket on a row; a bundle names every ticket. */
export const rowNameHtml = (card) => bundleOf(card).map((c) => `${c.key ? `<span class="key">${esc(c.key)}${flagWordsHtml(c)}</span> ${esc(c.name)}` : `${esc(c.name)}${flagWordsHtml(c)}`}${unsaidAfterHtml(c)}${c.priority ? ` ${priorityTagHtml(c)}` : ''}`).join(', ');

/** A ticket waiting for the user on Home: what it is about, the verdict with the counts, and the two buttons. `url` opens the ticket's panel. With `buttons: false` (the overview) there are no buttons: the link takes you to the ticket, where you decide. `targetUrl` finds the board address of a ticket this one waits on. */
export function waitingReviewHtml(card, url, { buttons = true, targetUrl, ownUrl } = {}) {
  const own = ownTicketLineHtml(card, ownUrl);
  const waits = waitsOnHtml(card, targetUrl);
  const auto = autoFixText(card);
  const holdsUp = holdsUpText(card);
  const order = mergeOrderText(card);
  const verdict = verdictHtml(card);
  return `<li class="verdict"><a href="${esc(url)}">${rowNameHtml(card)}</a>
    ${rowAboutHtml(card.report)}
    <span class="state-line">${card.advisedWait ? `${advisedMarkHtml(card)} ` : ''}${verdict ? `${verdict} ` : ''}<span class="muted counts">${esc(rowCountsText(card))}</span>${auto ? ` <span class="tag">${esc(auto)}</span>` : ''}</span>${card.autoHeld ? `
    <span class="muted auto-held">${esc(card.autoHeld)}</span>` : ''}${own ? `
    <span class="muted own-tickets">${own}</span>` : ''}${card.advisedWait ? `
    <span class="muted advised-why">${esc(advisedWhyText(card))}</span>` : ''}${holdsUp ? `
    <span class="muted holds-up">${holdsUp}</span>` : ''}${order ? `
    <span class="muted holds-up merge-order">${esc(order)}</span>` : ''}${waits ? `
    <span class="muted waits-on">waits on ${waits}</span>` : ''}
    ${!buttons ? checksWaitText(card) && `<span class="muted">${esc(checksWaitText(card))}</span>` : justMerged.has(card.pr?.url) ? `<span class="muted">${MERGED_HERE}</span>` : `<span class="actions"><a class="button quiet" href="${esc(url)}" data-want="decision" data-item="${esc(card.id)}">Choose what to fix</a>${approveButton(card, 'home', `data-home-merge="${esc(card.id)}"`)}</span>
    ${reasonHtml(card, 'home')}`}</li>`;
}

/** Where a brief stands for the user: 'approved' (his approval is given, or the lead set it), 'questions' (`n` open questions he has not answered), 'working' (he answered them all, the lead is working it in), 'empty' (a draft that says nothing yet, so the lead is next) or 'ready' (nothing open, waits for his approval). `b` is the brief as the page has it: { status, body, answers, approval }. */
export function briefState(b) {
  if (b.status === 'approved' || b.approval) return { kind: 'approved' };
  const open = readBrief(b.body).open;
  const asked = open ? (questions(open) ?? [{ item: open }]) : [];
  // A question with an answer on its way is not waiting for the user any more.
  const n = asked.filter((x) => !(b.answers ?? []).some((a) => a.question === x.item)).length;
  if (n) return { kind: 'questions', n };
  if ((b.answers ?? []).length) return { kind: 'working' };
  // Without why, what it is or a goal there is nothing to approve yet.
  const { why, is, goal } = readBrief(b.body);
  return { kind: why || is || goal ? 'ready' : 'empty' };
}

/**
 * Is there something for the user to do on this brief? `turn` is its card's (src/turns.mjs): only when it is theirs.
 * Without one, or when the board does not know who is on it, the brief itself says: an open question, or the approval.
 */
export const briefWaitsForUser = (b, turn = null) => (turn && !turn.unknown ? turn.who === 'you' : ['questions', 'ready'].includes(briefState(b).kind));

/** "with the architect: writing the plan and the tickets" when a session of a designer or architect is on a brief, else null. */
export function withRoleText(card) {
  const { who, line } = card.turn ?? {};
  return who === 'designer' || who === 'architect' ? `with the ${who}: ${line[0].toLowerCase()}${line.slice(1)}` : null;
}

/** The mark of a brief's card on Board: whose turn it is. */
export function briefTurnHtml(card) {
  const t = card.turn;
  if (!t) return '';
  if (t.unknown) return markHtml('later', 'Not known who is on it');
  if (t.who === 'you') return markHtml('you', `${t.line[0].toUpperCase()}${t.line.slice(1)}`);
  return markHtml('turn', `With the ${t.who}`);
}

/** What a brief on Home waits for, in plain words. */
export function briefWaitsFor(b) {
  const { kind, n } = briefState(b);
  if (kind === 'approved') return 'approved, the lead takes it from here';
  if (kind === 'empty') return 'nothing is worked out yet, the lead takes it from here';
  if (kind === 'questions') return `${n} open question${n === 1 ? '' : 's'}`;
  return kind === 'working' ? 'the lead is working in your answers' : 'ready for your approval';
}

/**
 * The tickets an epic lists, each with its card when there is one and its state: 'done', 'busy' (being made or in review) or
 * 'todo'. One reading for "How far each epic is" and the line "Now" of a brief, so both give the same numbers. Empty for an
 * epic that mostly lists other epics: that is a map, not a part.
 */
export function epicTickets(d, epic) {
  const all = [...new Map(epic.groups.flatMap((g) => g.items).map((i) => [i.ref ?? i.number, i])).values()];
  const own = all.filter((i) => !d.epics.some((x) => x.number === i.number));
  if (own.length * 2 <= all.length) return [];
  return own.map((i) => {
    const card = (i.number != null && d.cards.find((c) => c.number === i.number)) || null;
    const state = (card ? card.column === 'done' : i.state === 'CLOSED') ? 'done' : card && ['building', 'prereview', 'review'].includes(card.column) ? 'busy' : 'todo';
    return { card, state };
  });
}

/** A brief waiting for the user on Home, in the same form as a ticket in review. `url` opens the brief; the button goes to its questions and "Approve the brief". With `buttons: false` there is no button. */
export function waitingBriefHtml(card, brief, url, { buttons = true } = {}) {
  const key = card.key ? `<span class="key">${esc(card.key)}</span> ` : '';
  return `<li class="verdict"><a href="${esc(url)}">${key}${esc(card.name)}</a>
    <span class="muted">Brief, ${esc(briefWaitsFor(brief))}</span>
    ${!buttons ? '' : `<span class="actions"><a class="button quiet" href="${esc(url)}" data-want-brief data-item="${esc(card.id)}">Go to the brief</a></span>`}</li>`;
}

/** "3 tickets wait for this", for a ticket that others wait for. Empty when none do. */
export const holdsUpText = (card) => (card.holdsUp ? `${card.holdsUp} ticket${card.holdsUp === 1 ? ' waits' : 's wait'} for this` : '');

/** When the review came in: since then the ticket waits for the user. A report that doesn't say goes last. */
export const reviewedAt = (card) => Date.parse(card.report?.createdAt || '') || Number.MAX_SAFE_INTEGER;
// What has priority comes before what holds up the most (AB-209).
const mostHeldUpFirst = (a, b) => Boolean(b.priority) - Boolean(a.priority) || (b.holdsUp ?? 0) - (a.holdsUp ?? 0) || reviewedAt(a) - reviewedAt(b);
/** By the one sequence of the pull requests, with the orders of the lead (AB-278): the board gives each card its `place`. */
export const inSequence = (a, b) => (a.place ?? Number.MAX_SAFE_INTEGER) - (b.place ?? Number.MAX_SAFE_INTEGER) || mostHeldUpFirst(a, b);
/** "Best after AB-10, before AB-12: the reason", or nothing for a pull request without an order. */
export function mergeOrderText(card) {
  const { after, before, reason } = card.mergeOrder ?? {};
  const places = [after && `after ${after.ref}`, before && `before ${before.ref}`].filter(Boolean);
  return places.length ? `Best ${places.join(', ')}: ${sentence(reason)}` : '';
}

/**
 * Everything on a project that waits for the user, in the order Home lists it: the choices the lead put to him in the chat first, in the order he asked them,
 * then chats in Claude desktop, then requests of auto-fix that no lead picked up, then tickets with a review (what holds up the most other tickets first, then what waited longest), then briefs. One list, so a screen over all projects can use the same one. `d` is the project as the page has it.
 * A chat that belongs to a choice that still waits has no row of its own: the choice has the button to it.
 */
export function waitingOf(d) {
  const specs = specQuestionsOf(d);
  const baselines = baselineQuestionsOf(d);
  const unsent = baselineUnsentOf(d);
  const cards = (column) => d.cards.filter((c) => c.column === column);
  const open = (d.choices ?? []).filter((c) => c.status !== 'done');
  // An answered choice waits for the lead, not for the user; its chat stays away until the lead has handled it.
  const asked = new Set(open.map((c) => c.chat).filter(Boolean));
  const choices = open.filter((c) => !c.answer);
  // A request of the board that no lead picked up (`noLead`) asks for the user too: the board can't start a coder itself.
  return [...choices.map((choice) => ({ choice })), ...(d.chats ?? []).filter((chat) => !asked.has(chat.id)).map((chat) => ({ chat })), ...oneRowEach(d.cards.filter((c) => c.noLead)).map((card) => ({ card })), ...oneRowEach(cards('review').filter((c) => !waitsLater(c))).sort(inSequence).map((card) => ({ card })), ...cards('brief').filter((c) => !leadsBrief(d, c)).map((card) => ({ card })), ...(specs ? [{ specs }] : []), ...(baselines || unsent ? [{ baselineQuestions: baselines, ...(unsent && { baselineUnsent: unsent }) }] : [])];
}

/**
 * How many open questions of the specs the user can answer on the Specs tab: a question with options and no answer on its way.
 * One without options is work for the team first. A map that is only a draft on this computer counts none: an answer needs docs/map.md on GitHub.
 * The overview has no map; it holds the number as `specQuestions`.
 */
export function specQuestionsOf(d) {
  if (d.specQuestions != null) return d.specQuestions;
  if (!d.map || d.map.draft) return 0;
  return parseMap(d.map.text).questions.filter((q) => q.options.length && !requestsOnQuestion(d.requests, q).running).length;
}

/**
 * How many questions about the baselines wait for the user (AB-347): those on Security, so only with the security specialist
 * and a private repository. What they answered or put aside does not wait (AB-348). The overview holds the number as
 * `baselineQuestions`, and never the words.
 */
export function baselineQuestionsOf(d) {
  return d.baselineQuestions ?? baselineTally(d).waiting;
}

/** How many answers are on this computer and not sent. The overview holds the number as `baselineUnsent`. */
export function baselineUnsentOf(d) {
  // The overview has the numbers and not the file.
  return d.baselineQuestions != null ? (d.baselineUnsent ?? 0) : baselineTally(d).unsent;
}

function baselineTally(d) {
  if (!(d.securityRole && d.privateRepo && d.baselines?.text)) return { waiting: 0, unsent: 0 };
  return tallyOf(answersOf(parseBaselines(d.baselines.text), d.baselineAnswers));
}

/** The brief of a card in the column Brief when someone of the team is next, not the user (`card.turn`). A card for which the page has no brief is not one. */
export function leadsBrief(d, card) {
  const b = card.column === 'brief' && d.briefs?.find((x) => `brief-${x.slug}` === card.id);
  return b && !briefWaitsForUser(b, card.turn) ? b : null;
}

/** A chat in Claude desktop that waits for the user: its title, the line that says what is needed, and the button that opens it. `when` is how long ago, in words. The line is plain text from a chat, so it is escaped and never made into markup. */
export function waitingChatHtml(chat, when) {
  return `<li class="verdict chat"><span class="chat-title"><span class="tag waits">Chat</span> <strong>${esc(chat.title)}</strong></span>
    <span class="muted chat-line">${esc(chat.line)}</span>
    <span class="muted">Waiting ${esc(when)}</span>
    <span class="actions"><a class="button quiet" href="${esc(chat.link)}">Open in Claude<span class="visually-hidden">: ${esc(chat.title)}</span></a></span></li>`;
}

/** The choices the user answered and the lead has not handled yet. */
export const answeredChoices = (d) => (d.choices ?? []).filter((c) => c.status !== 'done' && c.answer);

/**
 * A choice of the lead on Home: the question as in a brief, with its options and his advice marked, how long ago he asked it, and, when he asked it in a chat, the button to that chat.
 * With `answer` (as `questionsHtml` takes it) it has a button per option and a field for own words, or, when `answer.given` has one, what the user chose.
 * Without it there is nothing to answer with. `inline` turns the Markdown of the question into inline HTML and must escape text; `to` is where the row goes on the overview, where nothing is decided.
 */
export function waitingChoiceHtml(choice, when, { inline = esc, to = null, answer = null } = {}) {
  const items = [{ item: choice.item, q: choice.q, advice: choice.advice, options: choice.options }];
  const chat = choice.href ? `<a class="button quiet" href="${esc(choice.href)}">Open in Claude</a>` : '';
  const go = to ? `<a class="button quiet" href="${esc(to)}">Go to the project</a>` : '';
  return `<li class="verdict choice"><span class="chat-title"><span class="tag waits">Choice</span></span>
    ${questionsHtml(items, { inline, large: false, answer })}
    <span class="muted">Asked ${esc(when)}</span>${chat || go ? `
    <span class="actions">${chat}${go}</span>` : ''}</li>`;
}

/** Notices about files that hold no work for the user, by how they begin: the outcomes of a look-back, a copy the board only keeps for later (also when it can't be read), the times of tickets, the tokens, the sketches of a design, the planned bundles, and advice to wait (a pull request then asks as usual). */
const HOLDS_NO_WORK = [/^The outcomes of the plan /, /^The board could not keep a copy /, /^The board can’t read an earlier review round/, /^The board can’t read the kept review rounds/, /^The board can’t read the tokens it counted/, /^The times in data\//, /^The board could not write down the times /, /^The sketches in /, /^canvas\.json of the design /, /^The bundles in the plan /, /^The advice to wait in /, /^The advice to wait goes round/, /^The order of merging in /];

/**
 * The first thing the board could not read of a project that could hold work for the user, or null. `d` is the project as the server gives it.
 * With one, "nothing is waiting" may not be said: Home and the overview both ask here. A notice counts too, unless it is known to hold no work.
 */
export const unreadOf = (d) => d.problems?.[0] ?? d.notices?.find((n) => !HOLDS_NO_WORK.some((r) => r.test(n))) ?? null;

/** The heading of the box on Home: "Waiting for you", or the line that says nothing is. `check` is the tick icon. */
export const waitingHeadHtml = (n, check = '', unread = false) => `<h2>${n ? 'Waiting for you' : unread ? 'Can’t tell if anything is waiting for you' : `${check}Nothing is waiting for you`}</h2>`;
