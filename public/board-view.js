// What the tab Board shows: which cards, and how. Only text in, text out: no page needed, so a test can read the markup.
// What is chosen (and every click) is in board.js.
import { noReviewMarkHtml } from './no-review.js';
import { autoChoiceHtml, backText, mergeQuestionHtml, NAMES, positionOf, widens } from './auto-choice.js';
import { switchSignHtml } from './pause.js';
import { ago, checksTag, conflictTag, href, modelName, openFindings, refOf, sinceText, SWITCH_NAMES } from './shared.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { workHtml } from './report-view.js';
import { ownTicketLineHtml } from './own-tickets.js';
import { advisedMarkHtml, autoFixText, briefTurnHtml, bundleOf, checksWaitText, flagWordsHtml, inSequence, keysText, laterOf, mergeOrderText, openMarksHtml, priorityButtonHtml, priorityTagHtml, rowCountsText, securityWaitOf, unreadOf, unsaidMarkHtml, verdictHtml, waitingOf, waitsLater } from './decision.js';
import { laterHtml, laterRowHtml } from './waiting.js';
import { partFilterOf, partTagsHtml } from './parts.js';

/* What holds for the whole pull request. A card says it itself; a group of one pull request says it once, under its last card. */
function reviewerBit(card) {
  if (!['prereview', 'review'].includes(card.column)) return '';
  // The specialist looks after the reviewer: before that, what is left of an earlier round says nothing.
  const security = card.reportCurrent || card.securityWork?.state === 'working' ? workHtml(card.securityWork, 'Security specialist', ago) : '';
  const wait = securityWaitOf(card);
  return `${wait ? markHtml('later', wait) : ''}${workHtml(card.reviewerWork, 'Reviewer', ago)}${security}`;
}
const fixBit = (card) => (card.fix && card.column === 'building' ? markHtml('making', card.fix.status === 'sent' ? 'Fix sent to the agent' : 'Fix asked for') : '');
/** Whether the board merges it by itself (D76). Nothing with auto-merge off. */
const mergeBit = ({ autoMerge }) => (autoMerge?.on ? (autoMerge.blocks.length ? markHtml('later', 'Held') : markHtml('making', 'Goes by itself')) : '');
/** What auto-fix did and does: where it goes, which attempt, and why it stays with you. */
function autoBits(card) {
  const n = autoFixText(card);
  return `${card.goesBack ? markHtml('making', 'Goes back to the coder') : ''}${n ? `<span class="tag">${esc(n)}</span>` : ''}${
    card.noLead ? markHtml('you', card.noLead) : ''}${card.autoHeld ? `<span class="muted auto-held">${esc(card.autoHeld)}</span>` : ''}${mergeBit(card)}`;
}
/** What its checks wait for, in a sentence: it says more than the mark "No checks" or "Checks running". */
const checksWaitHtml = (card) => { const text = checksWaitText(card); return text ? `<span class="muted checks-wait">${esc(text)}</span>` : ''; };
const checksBits = (card) => (card.pr && card.column !== 'done' ? `${advisedMarkHtml(card)}${checksWaitHtml(card) || checksTag(card.pr.checksState)}${conflictTag(card.pr)}` : '');
function reportBits(card) {
  if (!card.reportCurrent || card.column !== 'review') return '';
  const findings = openFindings(card).length;
  const found = findings ? `${findings} finding${findings > 1 ? 's' : ''}` : 'No findings';
  // Advised to wait, or its checks are not done: it asks nothing of the user yet, so the count is quiet.
  const from = card.reportFromReviewer ? '<span class="tag">Report from the reviewer</span>' : '';
  return `${waitsLater(card) ? `<span class="muted">${found}</span>` : markHtml('you', found)}${verdictHtml(card)}${from}`;
}

/** Under the card, not in it: a card is a link itself, and each number is one too (D95). */
function ownBit(card, r) {
  const line = card.column === 'done' ? '' : ownTicketLineHtml(card, (n) => href({ ...r, item: String(n) }));
  return line ? `<p class="own-tickets">${line}</p>` : '';
}

/** The other tickets of the card's bundle: those built in one pull request with it, or else those a plan names with it. */
const matesOf = (card) => (card.together?.length ? card.together : card.plannedWith ?? []);

/** Why it stands where it does: the order of the lead (AB-278). */
const orderBit = (card) => {
  const text = card.column === 'done' ? '' : mergeOrderText(card);
  return text ? `<span class="muted holds-up merge-order">${esc(text)}</span>` : '';
};

/** `group` are the cards that stand with this one; `shared` says their pull request is told under the group. */
function cardHtml(card, r, { group = [card], shared = false } = {}) {
  const agent = card.sessions[0];
  const bits = [priorityTagHtml(card), partTagsHtml(card.parts), unsaidMarkHtml(card)];
  // A mate that stands elsewhere is named on the card.
  const elsewhere = matesOf(card).filter((t) => !group.some((c) => c.id === t.id));
  const together = card.together?.length ? 'Together with' : 'Planned together with';
  if (card.brief) bits.push(briefTurnHtml(card));
  if (!shared) bits.push(reviewerBit(card));
  if (card.waitsOn.length) bits.push(markHtml('later', `Waits on ${card.waitsOn.map((d) => d.key ?? d.ref).join(', ')}`));
  if (!shared) bits.push(fixBit(card), autoBits(card));
  if (card.leftOpen || card.wontClose || card.closedOpenPr) bits.push(openMarksHtml(card));
  bits.push(byBoardTag(card));
  if (card.dropped) bits.push('<span class="tag">Not planned</span>');
  const quiet = agent && card.column === 'building' ? Date.now() - agent.lastActivityAt : 0;
  if (quiet > 86_400_000) bits.push(markHtml('later', `Agent last active ${ago(agent.lastActivityAt)}`));
  if (!shared) bits.push(checksBits(card), reportBits(card));
  const tags = bits.join('');
  const own = shared ? '' : ownBit(card, r);
  return `<li${own ? ' class="has-own"' : ''} style="view-transition-name:card-${esc(card.id)}">
    <a class="card${card.waitsOn.length ? ' is-waiting' : ''}${waitsLater(card) ? ' is-later' : ''}" href="${esc(href({ ...r, item: card.id }))}">
      <span class="ref">${esc(refOf(card))}${flagWordsHtml(card)}</span>
      <span class="name">${esc(card.name)}</span>
      ${elsewhere.length ? `<span class="muted together">${together} ${esc(keysText(elsewhere))}</span>` : ''}${shared ? '' : orderBit(card)}
      ${tags ? `<span class="tags">${tags}</span>` : ''}
      <span class="foot"><span>${agent ? esc(modelName(agent.model)) : card.column === 'ready' || card.column === 'brief' ? '' : 'No own session'}</span><span>${esc(ago(card.movedAt))}</span></span>
    </a>${own}</li>`;
}

/** In Done: the board merged it, without a click (D77). */
const byBoardTag = (card) => (card.mergedByBoard ? markHtml('holds', 'Merged by the board') : '');

/* ---------- Compact: a line per ticket (AB-147). What needs you stays in sight. ---------- */
const failTag = (card) => (card.pr && card.column !== 'done' && card.pr.checksState === 'fail' ? checksTag('fail') : '');
const openConflictTag = (card) => (card.pr && card.column !== 'done' ? conflictTag(card.pr) : '');
const waitsOnTag = (card) => (card.waitsOn.length ? markHtml('later', `Waits on ${card.waitsOn.map((d) => d.key ?? d.ref).join(', ')}`) : '');

/** What a line and the heading of a closed epic never leave out: it waits for you, a conflict, a failing check, what it waits on. */
function keptMarks(card, needs) {
  const yours = card.noLead ? markHtml('you', card.noLead) : card.brief && card.turn?.who === 'you' ? briefTurnHtml(card) : needs.includes(card) ? markHtml('you', 'Waits for you') : '';
  return `${yours}${waitsOnTag(card)}${advisedMarkHtml(card)}${openConflictTag(card)}${failTag(card)}`;
}

const lineKey = (card) => `<span class="key">${esc(refOf(card))}${flagWordsHtml(card)}</span>`;

/** One ticket, one line. A brief says who has the turn, also when that is not you. */
function lineHtml(card, r, needs) {
  // A line says it only of a sensitive or large one: those are the ones to look back at (AB-258).
  const marked = card.sensitive || card.large || card.mergedRecord?.sensitive || card.mergedRecord?.large;
  const marks = `${priorityTagHtml(card)}${card.brief && card.turn?.who !== 'you' ? briefTurnHtml(card) : ''}${keptMarks(card, needs)}${unsaidMarkHtml(card)}${marked ? byBoardTag(card) : ''}`;
  const name = `<a href="${esc(href({ ...r, item: card.id }))}" title="${esc(card.name)}">${lineKey(card)} ${esc(card.name)}</a>`;
  // The tags stand after the name, and are the first to go when there is no room for both (style.css).
  const parts = partTagsHtml(card.parts);
  return `<li${card.waitsOn.length ? ' class="is-blocked"' : ''} style="view-transition-name:card-${esc(card.id)}">${parts ? `<span class="head">${name}${parts}</span>` : name}${marks ? `<span class="marks">${marks}</span>` : ''}</li>`;
}

/** "Your review" stays open, as a small card with the verdict and the counts. `shared`: its bundle says those once, under it. */
function slimCardHtml(card, r, { shared = false } = {}) {
  const marks = priorityTagHtml(card) + (shared ? `${partTagsHtml(card.parts)}${unsaidMarkHtml(card)}${waitsOnTag(card)}` : `${partTagsHtml(card.parts)}${unsaidMarkHtml(card)}${noReviewMarkHtml(card)}${verdictHtml(card)}${autoBits(card)}${openMarksHtml(card)}${waitsOnTag(card)}${advisedMarkHtml(card)}${checksWaitHtml(card)}${openConflictTag(card)}${failTag(card)}`);
  const counts = !shared && card.reportCurrent ? `${rowCountsText(card)} · ` : '';
  return `<li style="view-transition-name:card-${esc(card.id)}"><a class="card slim${waitsLater(card) ? ' is-later' : ''}" href="${esc(href({ ...r, item: card.id }))}"><span class="name">${lineKey(card)} ${esc(card.name)}</span>${marks ? `<span class="tags">${marks}</span>` : ''}${shared ? '' : orderBit(card)}<span class="slim-foot">${esc(`${counts}${ago(card.movedAt)}`)}</span></a></li>`;
}

/** What a closed epic still names in its heading. */
function keepHtml(cards, r, needs) {
  const kept = cards.map((c) => [c, keptMarks(c, needs)]).filter(([, marks]) => marks);
  return kept.length ? `<ul class="keep">${kept.map(([c, marks]) => `<li>${marks}${unsaidMarkHtml(c)}<a href="${esc(href({ ...r, item: c.id }))}">${lineKey(c)} ${esc(c.name)}</a></li>`).join('')}</ul>` : '';
}

/** The cards of one list, those of a bundle together, at the place of the first. Only a bundle that is built holds cards of two epics (AB-363). */
function groupsOf(cards) {
  const placed = new Set();
  return cards.flatMap((card) => {
    if (placed.has(card)) return [];
    const mates = new Set(matesOf(card).map((t) => t.id));
    const group = cards.filter((c) => c === card || (mates.has(c.id) && (card.together?.length || c.epic === card.epic) && !placed.has(c)));
    for (const c of group) placed.add(c);
    return [group];
  });
}

/** A bundle in one place: a line that says so, its cards joined into one strip, and under them what holds for their pull request. */
function groupHtml(group, r, draw = cardHtml) {
  const [first] = group;
  const built = Boolean(first.together?.length);
  const shared = built && Boolean(first.pr);
  const id = `bundle-${esc(first.id)}`;
  const foot = shared ? `${noReviewMarkHtml(first)}${reviewerBit(first)}${fixBit(first)}${autoBits(first)}${checksBits(first)}${reportBits(first)}${orderBit(first)}` : '';
  return `<li class="bundle"><p class="bundle-line" id="${id}">${built ? 'Built' : 'Planned'} together · ${tickets(group.length)}</p>
    <ul class="bundle-cards" aria-labelledby="${id}">${group.map((c) => draw(c, r, { group, shared })).join('')}</ul>${
      foot ? `<a class="bundle-foot tags${waitsLater(first) ? ' is-later' : ''}" href="${esc(href({ ...r, item: first.id }))}"><span class="visually-hidden">The pull request of ${esc(keysText(group))}: </span>${foot}</a>` : ''
    }${shared ? ownBit(first, r) : ''}</li>`;
}

/** The tickets that wait for the user: those of the list Home has under "Waiting for you", so the two never differ. A row of a bundle stands for every ticket in it. */
export const needsOf = (d, waiting = waitingOf(d)) => waiting.flatMap((x) => (x.card ? bundleOf(x.card).flatMap((t) => d.cards.filter((c) => c.id === t.id)) : []));

/** How long a finished ticket stays listed in Done. */
const DONE_LISTED_MS = 2 * 86_400_000;
/** When the ticket came to Done: its issue closed, or later when its pull request was merged after that. */
const doneAt = (card) => Math.max(Date.parse(card.movedAt) || 0, Date.parse(card.pr?.mergedAt) || 0);

/**
 * The epics that leave Board and Stories (AB-339): all their tickets are in Done and Done lists none of them any more.
 * A listed ticket that has no card here, such as one of another repository, is done when it is closed.
 */
export function finishedEpics(d, now) {
  const done = (c) => c.column === 'done' && now - doneAt(c) >= DONE_LISTED_MS;
  const finished = (e) => {
    const own = d.cards.filter((c) => c.epic === e.number);
    const listed = e.groups.flatMap((g) => g.items).map((i) => (i.number != null && d.cards.find((c) => c.number === i.number)) || i);
    return own.length > 0 && own.every(done) && listed.every((x) => (x.column ? done(x) : x.state === 'CLOSED'));
  };
  return new Set(d.epics.filter(finished).map((e) => e.number));
}

/**
 * The finished epics that "active epics" leaves out, the same answer on Board and on Stories (AB-344). With no epic
 * under way, one with a ticket here that is not finished, there is nothing to leave them out for: then they show.
 */
export function leftOutEpics(d, now) {
  const finished = finishedEpics(d, now);
  const underWay = d.epics.some((e) => !finished.has(e.number) && d.cards.some((c) => c.epic === e.number));
  return underWay ? finished : new Set();
}

const epicOption = (value, name, on) => `<option value="${value}"${on ? ' selected' : ''}>${esc(name)}</option>`;

/**
 * The first choices of the list of epics: `n` finished epics are left out until `all` is chosen. Without any there is
 * only "all epics", and it keeps the empty choice: the first epic that finishes later is left out.
 */
const wholeChoices = (n, all, on = true) => (n
  ? `${epicOption('', 'active epics', on && !all)}${epicOption('all', `all epics (${n} finished)`, on && all)}`
  : epicOption('', 'all epics', on));

const listHtml = (options) => `<p class="filter"><label>Show <select id="epic">${options}</select></label></p>`;

/** The list on Stories: only those two choices, and nothing when there is no finished epic to choose. */
export const epicChoiceHtml = (n, all) => (n ? listHtml(wholeChoices(n, all)) : '');

const storiesOf = (e) => new Set(e.groups.flatMap((g) => g.items).map((i) => i.number).filter((n) => n != null));
const inEpic = (epic) => {
  if (epic === 'none') return (c) => c.epic === null;
  const stories = storiesOf(epic);
  return (c) => stories.has(c.number) || c.epic === epic.number;
};

/** The epic that is chosen, from what the browser remembered: an epic of the project, 'none' for the tickets in no epic, or null. */
function epicOf(d, value) {
  if (value === 'none') return d.epics.length && d.cards.some((c) => c.epic === null) ? 'none' : null;
  return d.epics.find((e) => e.number === Number(value)) ?? null;
}

function epicListHtml(d, chosen, n, all) {
  // An epic that only holds other epics has no cards to show.
  const useful = d.epics.filter((e) => e === chosen || (e.state !== 'CLOSED' && d.cards.some((c) => c.number != null && inEpic(e)(c))));
  // With one epic there is nothing to choose, unless a total chose it (then the list is the way back) or some are finished.
  if (useful.length < 2 && !chosen && !n) return '';
  const none = d.cards.some((c) => c.epic === null) ? epicOption('none', 'not in an epic', chosen === 'none') : '';
  return listHtml(`${wholeChoices(n, all, !chosen)}${useful.map((e) => epicOption(e.number, e.name, e === chosen)).join('')}${none}`);
}

/** The link to the brief an epic was made from (AB-198): one for each, when more than one ended up in the epic. */
function briefLinksHtml(d, r, number) {
  const briefs = (d.briefs ?? []).filter((b) => b.epic === number);
  return briefs.map((b) => {
    const rest = `: ${esc(b.name)}`;
    return `<a class="epic-brief" href="${esc(href({ ...r, item: `brief-${b.slug}` }))}" title="Brief${rest}">Brief${briefs.length > 1 ? rest : `<span class="visually-hidden">${rest}</span>`}</a>`;
  }).join('');
}

/** In the panel of a ticket: the name of its epic, with the same link. */
export function epicLineHtml(d, r, number) {
  const epic = number && (d.epics ?? []).find((e) => e.number === number);
  return epic ? `<p class="of-epic">Epic: ${esc(titleOf(epic))} ${briefLinksHtml(d, r, number)}</p>` : '';
}

/** A card and those built with it: the tickets of a bundle can come from several plans (AB-363). */
const builtWith = (d, card) => bundleOf(card).map((t) => d.cards.find((c) => c.id === t.id) ?? card);

/** The epic in whose lane a card stands: a bundle stands whole in one, that of the epic with priority when one of them is in it. */
function laneEpic(d, card) {
  const all = builtWith(d, card);
  return (all.find((c) => c.epic != null && c.epic === d.priority?.epic) ?? all[0]).epic;
}

/** One lane per epic. Lanes with work under way come first, finished ones last. */
function lanesOf(d) {
  const first = (l) => Boolean(l.epic) && l.epic.number === d.priority?.epic;
  const rank = (cards) => (cards.some((c) => !['ready', 'done'].includes(c.column)) ? 0 : cards.some((c) => c.column === 'ready') ? 1 : 2);
  return [...d.epics, null]
    .map((epic, i) => {
      const cards = d.cards.filter((c) => laneEpic(d, c) === (epic?.number ?? null));
      return { id: String(epic?.number ?? 'none'), epic, cards, rank: rank(cards), order: i };
    })
    .filter((l) => l.cards.length)
    // The epic with priority is the first lane (AB-209).
    .sort((a, b) => first(b) - first(a) || a.rank - b.rank || a.order - b.order);
}

function cellHtml(c, cards, r, folds, laneId, now, { short, needs }) {
  const draw = short ? slimCardHtml : cardHtml;
  // "Your review" stands in the one sequence of the pull requests (AB-278); the other columns by number.
  if (c.id === 'review') cards = [...cards].sort(inSequence);
  const list = short && c.id !== 'review'
    ? (some) => `<ul class="lines">${groupsOf(some).flat().map((x) => lineHtml(x, r, needs)).join('')}</ul>`
    : (some) => `<ul class="cards">${groupsOf(some).map((g) => (g.length > 1 ? groupHtml(g, r, draw) : draw(g[0], r))).join('')}</ul>`;
  let body = '';
  if (c.id === 'done') {
    // Finished tickets would make a lane very tall, so only those of the last two days are listed.
    const recent = cards.filter((x) => now - doneAt(x) < DONE_LISTED_MS);
    const older = cards.filter((x) => !recent.includes(x));
    const id = `${laneId}/older`;
    if (recent.length) body += list(recent);
    if (older.length) body += `<details class="more" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>${older.length} older</summary>${list(older)}</details>`;
  } else if (cards.length) body = list(cards);
  return `<section class="cell${cards.length ? '' : ' is-empty'}" aria-label="${esc(c.title)}" data-title="${esc(short ? `${c.title} · ${cards.length}` : c.title)}">${body}</section>`;
}

const titleOf = (epic) => (epic ? `${epic.key ? `${epic.key} · ` : ''}${epic.name}` : 'Not in an epic');

const tickets = (n) => `${n} ticket${n === 1 ? '' : 's'}`;

/** "Compact" or "Cards": how the tickets are drawn. */
const viewHtml = (compact) => `<div class="seg" role="group" aria-label="View">${[['compact', 'Compact', compact], ['cards', 'Cards', !compact]].map(([id, name, on]) => `<button type="button" id="view-${id}" data-board-view="${id}" aria-pressed="${on}">${name}</button>`).join('')}</div>`;

/** "All tickets" and "Needs you", two buttons next to each other (docs/design/filters.md). */
const showHtml = (all, needs, on) => `<div class="seg" role="group" aria-label="Show"><button type="button" id="show-all" data-board-show="all" aria-pressed="${!on}">All tickets <span class="count">${all}</span></button><button type="button" id="show-needs" data-board-show="needs" aria-pressed="${on}">Needs you <span class="count">${needs}</span></button></div>`;

/** What "Needs you" says under the bar: nothing needs you, and what waits for you that is no ticket. */
function needsLinesHtml(d, r, waiting, needs, folds) {
  const later = laterHtml(laterOf(d).map((c) => laterRowHtml(c, href({ ...r, item: c.id }))), waiting.length, { fold: 'board/later', open: folds['board/later'] });
  const others = waiting.filter((x) => !x.card).length;
  const things = `${others} ${needs.length ? 'more ' : ''}thing${others === 1 ? ' waits' : 's wait'} for you that ${others === 1 ? 'is not a ticket' : 'are not tickets'}.`;
  // "Nothing" is only said when the board knows it (`unreadOf`, as on Home).
  const none = unreadOf(d) == null ? 'Nothing on this board needs you.' : 'Can’t tell if anything on this board needs you.';
  return `${needs.length ? '' : `<p class="none-line">${none}</p>`}${
    others ? `<p class="none-line">${things} <a href="${esc(href({ project: r.project, view: 'home' }))}">See ${others === 1 ? 'it' : 'them'} on Home</a></p>` : ''
  }${later}${d.mapUnread ? '<p class="none-line">The specs could not be read, so they may have questions for you too.</p>' : ''}`;
}

/** The tickets that wait for the user and that the chosen column or epic hides: how many, which, and the way to them. */
function hiddenHtml(d, hidden, ofEpic, ofPart) {
  if (!hidden.length) return '';
  const column = d.columns.find((c) => c.id === (hidden.find((x) => x.column === 'review') ?? hidden[0]).column);
  // The chosen epic can be what hides them: then the button lets go of it too.
  const clear = hidden.some((x) => x.column === column.id && !ofEpic(x));
  // Hidden by the part: the button lets go of that too.
  const part = hidden.some((x) => !ofPart(x)) ? ` data-part-show="" data-then="column-${column.id}"` : '';
  return `<p class="hides"><strong>This filter hides ${tickets(hidden.length)} that wait${hidden.length === 1 ? 's' : ''} for you:</strong> ${hidden.map((x) => esc(x.key || x.number || x.pr ? refOf(x) : x.name)).join(', ')}.
    <button type="button" class="quiet" id="show-hidden" data-board-hidden="${column.id}"${clear ? ' data-board-clear' : ''}${part}>Show “${esc(column.title)}”</button></p>`;
}

/** Instead of a mark on every card, when no open ticket says whether it is sensitive. */
function noneSaysHtml(n) {
  if (!n) return '';
  const text = n === 1 ? 'The one open ticket doesn’t say whether it is sensitive, so auto-merge leaves it to you.' : `None of the ${n} open tickets says whether it is sensitive, so auto-merge leaves them all to you.`;
  return `<p class="none-line">${text}</p>`;
}

/* What the board asks before auto-fix goes on. Auto-merge has its own questions (auto-choice.js). */
const SWITCH_ASKS = {
  fix: ['auto-fix', 'The board then sends important findings, conflicts and the minor findings the reviewer would fix now back to the coder by itself, at most twice per pull request and at most once for minor findings only. This also goes for the pull requests that wait for you now. The coder may commit and push these fixes to the pull request, and change the text of the pull request where the repair made it untrue or the report asks it. Instead of sending a minor finding back, the lead may give it its own ticket on GitHub, without asking you first. Merging doesn’t change.'],
};

/* The position of auto-merge that was asked for, while its question stands: only one that is built and wider. */
export const askedMerge = (d, asking) => {
  const merge = d.auto?.merge;
  return merge && widens(positionOf(merge), asking) && merge.built && (asking !== 'all' || merge.allBuilt) ? asking : null;
};

/** The switch whose panel is open. That of auto-fix lapses when it was turned on or off elsewhere since it opened:
    "Turn off" and "OK" must not change places under the pointer. */
export const openSwitch = (d, { open = null, was } = {}) => (!d.auto || (open === 'fix' && was !== undefined && was !== d.auto.fix.on) ? null : open);

const WORDS = { off: 'Off', ordinary: 'Ordinary', all: 'Almost all' };

/** The two switches under the name of "Your review": a sign and one word each. A press only opens the panel. */
function switchesHtml(d, ui) {
  const open = openSwitch(d, ui);
  const at = positionOf(d.auto.merge);
  const button = (which, sign, word, state) => `<button type="button" class="sw" id="auto-${which}" data-switch="${which}" aria-expanded="${open === which}"${open === which ? ' aria-controls="switch-panel"' : ''} aria-label="${SWITCH_NAMES[which]}: ${state}">${sign}<span>${word}</span></button>`;
  const fix = d.auto.fix.on;
  return `<div class="sws" role="group" aria-label="What the board does by itself">${button('fix', switchSignHtml('fix', d.auto.fix), fix ? 'On' : 'Off', fix ? 'on' : 'off')}${button('merge', switchSignHtml('merge', { on: at !== 'off', all: at === 'all' }), WORDS[at], NAMES[at].toLowerCase())}</div>`;
}

/** The question before auto-merge goes wider, with the tickets that would go then. */
function mergeAskHtml(d, r, to, { busy, saidLive, read }, now) {
  // One entry per pull request: tickets built together are one merge. In the order they would merge in (AB-278).
  const going = (position) => {
    const pulls = new Map();
    for (const c of d.cards.filter((c) => c.column === 'review' && c.autoMerge?.goes?.[position]).sort(inSequence)) pulls.set(c.pr.number, [...(pulls.get(c.pr.number) ?? []), c]);
    return [...pulls.values()].map((cards) => ({ key: cards.map(refOf).join(' with '), href: href({ ...r, item: cards[0].id }) }));
  };
  return mergeQuestionHtml({ from: positionOf(d.auto.merge), to, name: d.name, ready: going(to), ordinary: going('ordinary'), specialist: d.securityRole, busy: Boolean(busy), live: d.live ?? null, notLive: d.auto.notLive ?? null, saidLive, read, now });
}

const CLOSE = '<button type="button" class="quiet" id="switch-close" data-switch-close>Close</button>';

/** What auto-fix says when its switch is pressed: the question, what it does while on, or that it comes later. */
function fixPanelHtml(d, { busy }, now) {
  const { on, since, built } = d.auto.fix;
  const off = busy ? ' disabled' : '';
  if (on) {
    const when = since ? `Since ${esc(sinceText(since, now))}. ` : '';
    return `<p class="ask-title">Auto-fix is on</p><p id="auto-fix-says">${when}The board sends important findings, conflicts and the minor findings the reviewer would fix now back to the coder by itself, at most twice per pull request and at most once for minor findings only. Merging doesn’t change.</p><p class="actions"><button type="button" class="quiet" id="auto-fix-off" data-auto-off="fix"${off}>Turn off</button>${CLOSE}</p>`;
  }
  if (!built) return `<p>Auto-fix is coming later.</p><p class="actions">${CLOSE}</p>`;
  const [name, then] = SWITCH_ASKS.fix;
  return `<div class="confirm" id="auto-ask" role="group" aria-labelledby="auto-ask-text"><p id="auto-ask-text"><strong>Turn on ${name} for ${esc(d.name)}?</strong> ${esc(then)}</p><p class="actions"><button type="button" id="auto-fix-yes" data-auto-yes="fix"${off}>${busy === 'fix' ? 'Turning on…' : 'OK'}</button><button type="button" class="quiet" id="auto-fix-no" data-auto-no="fix"${off}>Cancel</button></p></div>`;
}

/** The panel right under the column heads, over the width of the board: that of the switch that was pressed, and what the
    board has to say about the switches, which shows without a press. */
function switchPanelHtml(d, r, ui = {}, now) {
  if (!d.auto) return '';
  const { asking = null, busy = null, error = null } = ui;
  const open = openSwitch(d, ui);
  let inside = '';
  if (open === 'fix') inside = fixPanelHtml(d, { busy }, now);
  else if (open === 'merge') {
    const to = askedMerge(d, asking);
    inside = `<div class="switches">${autoChoiceHtml(d.auto.merge, { now, asking: to, busy: Boolean(busy), name: d.name, live: d.live })}${CLOSE}</div>${to ? mergeAskHtml(d, r, to, ui, now) : ''}`;
  }
  // A sentence about a change from outside is put away by saying "off" again to a switch that is off: that changes nothing.
  const still = ['fix', 'merge'].find((w) => !d.auto[w].on);
  const ok = d.auto.notice && still ? `<button type="button" class="quiet" id="auto-ok" data-auto-ok="${still}"${busy ? ' disabled' : ''}>OK</button>` : '';
  const said = (t) => (t ? `<p class="notice" role="alert">${esc(t)}</p>` : '');
  // Auto-merge went back by itself: it stays until the user says they read it.
  const back = d.auto.back ? `${said(backText(d.name, d.auto.back, now))}<button type="button" class="quiet" id="auto-back-ok" data-back-ok${busy ? ' disabled' : ''}>OK</button>` : '';
  const all = `${inside}${said(d.auto.notice)}${ok}${back}${said(error)}`;
  if (!all) return '';
  // The keyboard goes to the panel and never to a button in it: Enter twice must change nothing.
  // A screen reader reads what auto-fix asks or does with it: the panel has the keyboard, not the words in it.
  const says = open === 'fix' && ['auto-ask-text', 'auto-fix-says'].find((id) => inside.includes(`id="${id}"`));
  const group = open ? ` tabindex="-1" role="group" aria-label="${SWITCH_NAMES[open]}"${says ? ` aria-describedby="${says}"` : ''}` : '';
  const framed = open === 'merge' || (open === 'fix' && (d.auto.fix.on || !d.auto.fix.built));
  return `<div class="sw-panel${framed ? ' framed' : ''}" id="switch-panel"${group}>${all}</div>`;
}

const SINCE_KIND = { issue: 'Issue', pr: 'Pull request' };
/**
 * The open issues and pull requests that are not the user's (src/writers.mjs), in a fold under the columns. Nothing in it
 * waits for the user, so nothing in it is amber. Title and account are somebody else's words: only ever text.
 */
export function othersHtml(others = [], folds = {}, now = Date.now()) {
  if (!others.length) return '';
  const rows = others.map((o) => `<li><span class="other-title">${esc(o.title)}</span><span class="muted">${SINCE_KIND[o.kind]} by ${o.account ? `<span class="other-account">${esc(o.account)}</span>` : 'an unknown account'}, since ${esc(sinceText(o.createdAt, now))}</span>${o.unknown ? markHtml('later', 'Not known') : ''}<a href="${esc(o.url)}" target="_blank" rel="noopener">#${esc(o.number)} on GitHub<span class="visually-hidden">: ${esc(o.title)}</span></a></li>`);
  return `<details class="others" data-fold-id="board/others"${folds['board/others'] ? ' open' : ''}><summary>From someone else (${others.length})</summary><p>The team doesn’t start these, and the board doesn’t merge them. Do you want one? Tell the lead.</p><ul>${rows.join('')}</ul></details>`;
}

/**
 * The whole tab. `d` is the project as the page has it, `r` the address of this screen.
 * `epic` is the chosen epic: from the list, or from a total (`ofTotal`). `needs` and `column` are the other two filters,
 * `folds` what the user opened and closed, `filterFolds` the same for the lanes while a filter is on,
 * and `now` the time that decides what is older in Done.
 */
export function boardViewHtml(d, r, { epic = null, ofTotal = false, needs: needsOn = false, column = null, part = '', folds = {}, filterFolds = {}, auto, priorityUi = {}, now = Date.now() } = {}) {
  const chosen = epicOf(d, epic);
  const only = d.columns.find((c) => c.id === column) ?? null;
  const waiting = waitingOf(d);
  const needs = needsOf(d, waiting);
  const inChosen = chosen ? inEpic(chosen) : () => true;
  // One of a bundle that is in the chosen epic brings the others with it (AB-363).
  const ofEpic = (c) => builtWith(d, c).some(inChosen);
  const byPart = partFilterOf(d, part);
  const ofPart = byPart?.keeps ?? (() => true);
  const asked = (c) => !needsOn || needs.includes(c);
  const wanted = (c) => asked(c) && ofPart(c);
  const all = chosen
    ? [{ id: String(chosen.number ?? 'none'), epic: chosen === 'none' ? null : chosen, cards: d.cards.filter(ofEpic), rank: 0 }]
    : lanesOf(d);
  // What the headings count: everything but the column, so each says what a click on it would show.
  const counted = all.flatMap((l) => l.cards).filter(wanted);
  const lanes = all.map((l) => ({ ...l, cards: l.cards.filter(wanted) })).filter((l) => l.cards.some((c) => !only || c.column === only.id));
  // With a filter on you asked for what is shown, so nothing is hidden. The list keeps its choices.
  const forced = Boolean(chosen || needsOn || only || byPart?.name);
  const leftOut = leftOutEpics(d, now);
  const wholeList = epic === 'all';
  const boxed = forced ? [] : lanes.filter((l) => leftOut.has(l.epic?.number));
  const rest = lanes.filter((l) => !boxed.includes(l));
  const drawn = wholeList ? [...rest, ...boxed] : rest;
  const shown = lanes.flatMap((l) => l.cards).filter((c) => !only || c.column === only.id);
  const count = (cards, c) => cards.filter((x) => x.column === c.id).length;
  // "Your review" stays wide enough for its two switches, also when it is empty.
  const widths = d.columns.map((c) => `minmax(${c.id === 'review' && d.auto ? '13rem' : '0'},${count(counted, c) ? 1 : 0.6}fr)`).join(' ');
  const columns = only ? [only] : d.columns;
  // Compact is how the board opens. A column chosen with its heading shows as cards.
  const compact = !folds['board/cards'];
  const short = compact && !only;
  const someWork = all.some((l) => l.rank < 2);
  const heads = d.columns
    .map((c) => {
      const listed = c.id === 'done' ? counted.filter((x) => x.column === c.id && now - doneAt(x) < DONE_LISTED_MS).length : count(counted, c);
      const hint = c.id === 'done' ? `${listed} from the last 2 days ${listed === 1 ? 'is' : 'are'} listed` : c.hint;
      return `<div class="col-head head-${c.id}"><h2><button type="button" id="column-${c.id}" data-board-column="${c.id}" aria-pressed="${c === only}">${esc(c.title)} <span class="count">${listed}</span></button></h2>${c.id === 'review' && d.auto ? `<p class="visually-hidden">${esc(hint)}</p>${switchesHtml(d, auto)}` : `<p class="hint">${esc(hint)}</p>`}</div>`;
    })
    .join('');
  const rows = drawn.map((l) => {
    const title = titleOf(l.epic);
    // With a filter on, every lane that is left is open: what you asked for is in sight. A fold lasts as long as the filter.
    const open = forced ? (filterFolds[l.id] ?? true) : (folds[l.id] ?? (l.rank < 2 || (!someWork && !boxed.includes(l))));
    // A total is a button outside the fold: that column, for that epic.
    const totals = columns.filter((c) => count(l.cards, c)).map((c) => {
      const text = `${count(l.cards, c)} ${c.title.toLowerCase()}`;
      const pressed = c === only && Boolean(chosen || !d.epics.length);
      return `<button type="button" class="total" id="total-${esc(l.id)}-${c.id}" data-board-total="${c.id}" data-board-lane="${esc(l.id)}" aria-pressed="${pressed}">${c.id === 'review' && l.cards.some((x) => x.column === 'review' && !waitsLater(x)) ? markHtml('you', text) : `<span>${esc(text)}</span>`}<span class="visually-hidden"> in ${esc(title)}</span></button>`;
    });
    return `<div class="lane"><details ${forced ? 'data-filter-fold' : 'data-fold-id'}="${esc(l.id)}"${open ? ' open' : ''}><summary><h3>${esc(title)}</h3></summary></details>${l.epic ? `${briefLinksHtml(d, r, l.epic.number)}${priorityButtonHtml(d, d.epics.find((e) => e.number === l.epic.number), priorityUi)}` : ''}<div class="totals">${totals.join('')}</div>
      ${compact ? keepHtml(l.cards, r, needs) : ''}
      <div class="row">${columns.map((c) => cellHtml(c, l.cards.filter((x) => x.column === c.id), r, folds, l.id, now, { short, needs })).join('')}</div></div>`;
  });
  const tools = drawn.length > 1 ? '<p class="fold"><button type="button" class="quiet" data-fold="collapse">Collapse all</button><button type="button" class="quiet" data-fold="expand">Expand all</button></p>' : '';
  // The list of epics says which epic was picked there; the epic of a total is said in the line, as it goes with the column.
  const ofEpicText = ofTotal && chosen ? (chosen === 'none' ? ', not in an epic' : ` of ${titleOf(chosen)}`) : '';
  // With a part chosen the line names every filter that is on, and one click shows everything again.
  const everything = 'class="quiet" data-board-everything data-part-show="" data-then="part-filter"';
  const briefs = byPart?.name && (!only || only.id === 'brief') ? all.flatMap((l) => l.cards).filter((c) => c.column === 'brief' && asked(c)).length : 0;
  // An epic picked in the list is named by itself; the epic of a total is said with its column.
  const picked = chosen && !ofEpicText && (chosen === 'none' ? 'only what is not in an epic' : `only ${titleOf(chosen)}`);
  const on = [`Part: ${byPart?.name}`, picked, only && `only the column ${only.title}${ofEpicText}`, needsOn && 'only what needs you'].filter(Boolean).join(', ');
  const filterLine = byPart?.name
    ? `<p class="filter-line"><span class="chip">${esc(on)} <button type="button" id="all-everything-cross" ${everything} aria-label="Show everything">✕</button></span><button type="button" id="all-everything" ${everything}>Show everything</button>${briefs ? `<span class="muted">${briefs} brief${briefs === 1 ? ' is' : 's are'} not shown.</span>` : ''}</p>`
    : only
    ? `<p class="filter-line"><span class="chip">Only the column ${esc(only.title)}${esc(ofEpicText)} <button type="button" class="quiet" id="all-cross" data-board-all="${only.id}" aria-label="Show all columns">✕</button></span><button type="button" class="quiet" id="all-columns" data-board-all="${only.id}">All columns</button></p>`
    : '';
  const nothing = !shown.length && (only || chosen || byPart?.name) && !(needsOn && !needs.length) ? `<p class="none-line">No tickets to show${only ? ` in “${esc(only.title)}”` : ''}.</p>` : '';
  const hidden = needs.filter((c) => !shown.includes(c));
  return `<div class="tools"><div class="bar-left">${viewHtml(compact)}${byPart?.html ?? ''}${showHtml(d.cards.length, needs.length, needsOn)}${epicListHtml(d, chosen, leftOut.size, wholeList)}</div>${tools}</div>
    ${noneSaysHtml(d.noneSays)}${filterLine}${needsOn ? needsLinesHtml(d, r, waiting, needs, folds) : ''}${only || chosen || byPart?.name ? hiddenHtml(d, hidden, ofEpic, ofPart) : ''}
    <div class="board${only ? ' one' : ''}${short ? ' compact' : ''}" style="--cols:${widths}"><div class="heads">${heads}</div>${switchPanelHtml(d, r, auto, now)}${rows.join('')}${nothing}</div>
    ${othersHtml(d.others, folds, now)}`;
}
