// One baseline in the block "Compared with the baselines" on Security: its row with a square for every item and the counts
// in words, and what is behind it. The board only shows what the file says: no score and no percentage. Text in, text out.
import { countsOf, isAnswered, waitsFor } from './baselines.js';
import { againOf, counts as stillCounts, dueOf, localDay } from './baselines-again.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { requestsOnItems, RUNNING } from './request.js';
import { measureState } from './security.js';

export const many = (n, word, words = `${word}s`) => `${n} ${n === 1 ? word : words}`;
export const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const listed = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]);

/** The names and links come from a file: only an https address is ever a link. */
const https = (url) => typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url);
export const out = (url, html) => (https(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${html}</a>` : html);
/** A link in the words of the file reads as its text. */
export const plain = (text) => String(text ?? '').replace(/\[([^\]]+)\]\([^()]*\)/g, '$1').replace(/[*`]/g, '');

/** Every outcome: its mark and words, its square, how a row counts it and what it means. The order is that of `ORDER`. */
const OUTCOMES = {
  gap: { mark: 'open', words: 'Gap', square: 'gap', counted: (n) => many(n, 'gap'), means: 'nothing in place', open: true },
  partly: { mark: 'partly', words: 'Partly covered', square: 'partly', counted: (n) => `${n} partly`, means: 'a measure is missing or not built', open: true },
  'not looked at': { mark: 'later', words: 'Not looked at', square: 'nl', counted: (n) => `${n} not looked at`, means: 'says nothing about how safe it is', open: true },
  covered: { mark: 'holds', words: 'Covered', square: 'cov', counted: (n) => `${n} covered`, means: 'nothing found missing' },
  'arranged elsewhere': { mark: 'elsewhere', words: 'Arranged elsewhere', square: 'else', counted: (n) => `${n} arranged elsewhere`, means: 'the file names where; the board did not see it itself' },
  'does not apply': { mark: 'apart', words: 'Does not apply', square: 'na', counted: (n) => `${n} ${n === 1 ? 'does' : 'do'} not apply`, means: 'with the reason' },
};
const NOT_KNOWN = { mark: 'later', words: 'Not known', square: 'unk', counted: (n) => `${n} not known`, open: true };
// No outcomes: what "not looked at" splits into in the row of a baseline and of a group (AB-347).
const SPLIT = {
  asks: { square: 'ask', counted: (n) => `${n} ${n === 1 ? 'waits' : 'wait'} for your answer`, open: true },
  answered: { square: 'ans', counted: (n) => `${n} answered, no outcome`, open: true },
};
const kindOf = (outcome) => OUTCOMES[outcome] ?? SPLIT[outcome] ?? NOT_KNOWN;

/** The counts of a row: as `countsOf`, with "not looked at" split by what became of a question. */
const rowCounts = (items) => countsOf(items).flatMap((c) => {
  if (c.outcome !== 'not looked at') return [c];
  const of = items.filter((x) => x.outcome === c.outcome);
  // Answered on this computer counts as answered, also before it is sent; a question put aside was not looked at (AB-348).
  const asks = of.filter((x) => waitsFor(x) && (x.local ?? 'waits') === 'waits').length;
  const answered = of.filter((x) => isAnswered(x) || ['answered', 'sent'].includes(x.local)).length;
  return [{ outcome: 'asks', n: asks }, { outcome: 'answered', n: answered }, { outcome: c.outcome, n: c.n - asks - answered }].filter((x) => x.n);
});
export const markOf = (outcome) => markHtml(kindOf(outcome).mark, kindOf(outcome).words);

const square = (outcome, due) => `<i class="q ${kindOf(outcome).square}${due ? ' due' : ''}">${outcome === null ? '?' : ''}</i>`;
/** One square for every item. They are decoration: the counts beside them say it all, so a screen reader skips them. `past` are the items past their date: as many squares of their outcome get a dotted edge. */
function squaresHtml(counts, past = []) {
  const due = (outcome) => past.filter((x) => x.outcome === outcome).length;
  return `<span class="sq" aria-hidden="true">${counts.map((c) => square(c.outcome, true).repeat(due(c.outcome)) + square(c.outcome).repeat(c.n - due(c.outcome))).join('')}</span>`;
}
const countsHtml = (counts) => `<span class="cnt">${counts.map((c) => `<span${kindOf(c.outcome).open ? ' class="open"' : ''}><span aria-hidden="true">${square(c.outcome)}</span>${kindOf(c.outcome).counted(c.n)}</span>`).join(' ')}</span>`;

export const outcomesHtml = (ui) => `<details class="words"${foldOf('security:baseline-words', ui)}><summary>What the six outcomes mean</summary><ul class="results-key">${Object.entries(OUTCOMES).map(([id, o]) => `<li><span aria-hidden="true">${square(id)}</span>${markOf(id)}${o.means}</li>`).join('')}</ul></details>`;

export const foldOf = (id, ui) => ` data-fold-id="${id}"${ui.folds?.[id] ? ' open' : ''}`;

/** The fold of the baseline at this place, and the start of the folds inside it. */
export const baselineId = (i) => `security:baseline-${i}`;

/** A link to an attack of the list above; a number that is not there stays text. */
export function riskLink(b, n, text = `Risk ${n}`) {
  return b.risks.some((r) => r.number === n) ? `<button type="button" class="link-like" data-open-attack="risk-${n}">${esc(text)}</button>` : esc(text);
}

export function ticketLink(d, number) {
  const card = d.cards.find((c) => c.number === number);
  return out(card?.url, esc(card?.key ?? `#${number}`));
}

const TICKET = { merged: 'Merged, not seen yet.', building: 'Being built.', closed: 'Closed, not seen.', unknown: 'Not on the board.' };

const stateOf = (d, number) => measureState({ state: 'ticket', ticket: number }, d.cards);

/** Where a ticket stands, in a few words. */
function stands(d, number) {
  const { state, card } = stateOf(d, number);
  return TICKET[state] ?? (card?.dropped ? 'Dropped, so nothing is being built.' : 'Not started.');
}

/** A ticket with its name and where it stands, as the gaps block and an item say it. */
export function ticketSpan(d, number) {
  const card = d.cards.find((c) => c.number === number);
  return `<span>${ticketLink(d, number)}${card?.name ? ` ${esc(card.name)}` : ''} <span class="muted">${stands(d, number)}</span></span>`;
}

/** In a few words what stands against an attack a gap hangs on. Nothing for a risk in the old form, which has its own text. */
function builtAgainst(d, risk) {
  if (risk.against !== null) return '';
  const all = risk.measures.map((m) => ({ state: measureState(m, d.cards).state, loose: m.state === null }));
  if (!all.length) return 'No measure named.';
  const built = all.filter((m) => m.state === 'built').length;
  const loose = all.filter((m) => m.state === 'waiting' && m.loose).length;
  const unread = risk.unread ? ' Some lines of this attack could not be read.' : '';
  if (loose === all.length) return `${many(all.length, 'measure')}, none started, no ticket yet.${unread}`;
  return `${built} of ${many(all.length, 'measure')} built${loose ? `, ${loose} without a ticket` : ''}.${unread}`;
}

const ticketsOf = (risk) => [...new Set(risk.measures.filter((m) => m.state === 'ticket').map((m) => m.ticket))];

/** An attack with its title and what is built against it. With `tickets` also those of its measures, each with where it stands; without, only those not on the board. */
export function riskSpan(d, b, n, { tickets = false } = {}) {
  const risk = b.risks.find((r) => r.number === n);
  if (!risk) return `<span>Risk ${n} <span class="muted">${b.unnumbered ? '' : 'is not in docs/security.md'}</span></span>`;
  const built = builtAgainst(d, risk);
  // A ticket the board doesn't know is named everywhere: it is why no mark stands there.
  const its = ticketsOf(risk).filter((t) => tickets || stateOf(d, t).state === 'unknown').map((t) => ` ${ticketLink(d, t)} <span class="muted">${stands(d, t)}</span>`).join('');
  return `<span>${riskLink(b, n)} ${esc(plain(risk.title))}${built ? ` <span class="muted">${built}</span>` : ''}${its}</span>`;
}

/**
 * The one rule for "Needs a ticket": it is not for the organisation, and no ticket runs for it, its own or one of a measure of
 * its attacks. Running is not started, being built or merged. Of a ticket or an attack the board doesn't know, also one with lines
 * it could not read, it says nothing.
 */
export function needsTicket(d, b, { tickets, risks, organisation }) {
  const attacks = risks.map((n) => b.risks.find((r) => r.number === n));
  if (organisation || attacks.some((r) => !r || r.unread)) return false;
  return [...tickets, ...attacks.flatMap(ticketsOf)].every((n) => {
    const { state, card } = stateOf(d, n);
    return state === 'closed' || (state === 'waiting' && Boolean(card?.dropped));
  });
}

/** What an item hangs on, at the item itself and in the lines under "Gaps" that name it. */
function followUp(b, x) {
  const lines = b.model.gaps.filter((g) => g.asks.some((a) => a.items.includes(x)));
  const both = (key) => [...new Set([x, ...lines].flatMap((of) => of[key]))];
  return { tickets: both('tickets'), risks: both('risks'), organisation: lines.length > 0 && lines.every((g) => g.organisation) };
}

const isMissing = (x) => x.outcome === 'gap' || x.outcome === 'partly';
const lacksTicket = (d, b, x) => isMissing(x) && !b.model.lists[x.list].closed && needsTicket(d, b, followUp(b, x));

/** "3 need a ticket", with the space before it, or nothing. */
function needMark(d, b, items) {
  const n = items.filter((x) => lacksTicket(d, b, x)).length;
  return n ? ` ${markHtml('later', `${n} ${n === 1 ? 'needs' : 'need'} a ticket`)}` : '';
}

/** What is being done about a gap or a partly covered item, as the lines under what it says. */
function doneAbout(d, b, x) {
  if (!isMissing(x)) return [];
  const { tickets, risks, organisation } = followUp(b, x);
  return [
    lacksTicket(d, b, x) ? markHtml('later', 'Needs a ticket') : '',
    organisation ? 'For the organisation. No ticket needed.' : '',
    ...risks.map((n) => riskSpan(d, b, n, { tickets: true })),
    ...tickets.map((n) => ticketSpan(d, n)),
  ];
}

/** What an item hangs on, with its risks and tickets as links and its files as text. */
function hangsOn(d, b, note) {
  const words = (text) => plain(text).split(/(\brisks?\s+#?\d+(?:\s*(?:[,&]|\band\b)\s*\d+)*|#\d+)/i).map((part, i) => {
    if (i % 2 === 0) return esc(part);
    if (part.startsWith('#')) return ticketLink(d, Number(part.slice(1)));
    return part.split(/(#?\d+)/).map((x, j, all) => (j % 2 === 0 ? esc(x) : riskLink(b, Number(x.replace('#', '')), j === 1 ? `${all[0]}${x}` : x))).slice(1).join('');
  }).join('');
  return note.split(/`([^`]+)`/).map((part, i) => (i % 2 ? `<code>${esc(part)}</code>` : words(part))).join('');
}

const mergedDays = (card) => [card.pr, ...(card.otherPrs ?? [])].filter((p) => p?.state === 'MERGED' && p.mergedAt).map((p) => localDay(p.mergedAt));

/** The tickets marked sensitive with a pull request merged after the day of the comparison. */
export function changedSince(cards, compared) {
  if (!compared) return [];
  return cards.filter((c) => c.sensitive && mergedDays(c).some((d) => d > compared));
}

/** Those merged on the day itself and not after it: the board cannot know which came first. */
export function changedThatDay(cards, compared) {
  if (!compared) return [];
  return cards.filter((c) => c.sensitive && mergedDays(c).includes(compared) && !mergedDays(c).some((d) => d > compared));
}

const sinceMark = (n, when) => markHtml('later', `${many(n, 'sensitive change')} ${when}`);

function sinceHtml(d, compared) {
  const line = (cards, when, said) => {
    if (!cards.length) return '';
    const one = cards.length === 1;
    return `<p class="since">${sinceMark(cards.length, when)}<span>${listed(cards.map((c) => out(c.url, esc(c.key ?? `#${c.number}`))))} ${one ? 'is' : 'are'} marked sensitive and ${one ? 'was' : 'were'} merged ${said(one)}</span></p>`;
  };
  return line(changedSince(d.cards, compared), 'since', (one) => `after ${esc(day(compared))}. The comparison does not cover ${one ? 'it' : 'them'}.`)
    + line(changedThatDay(d.cards, compared), 'that day', (one) => `on ${esc(day(compared))}, the day of the comparison itself. ${one ? 'It' : 'They'} may or may not be in the comparison.`);
}

const every = (term) => (term.months === 1 ? 'month' : `${term.months} months`);

/** The term of an item, with the day it is next due or since when it is past. Without such a day only the term and its reason. */
function termText(x, at, today) {
  if (!at?.term) return `Check again every ${every(x.term)}: ${esc(plain(x.term.reason))}.`;
  const past = today >= at.term;
  return `${past ? `${markHtml('later', 'Check again')} ` : ''}Every ${every(x.term)}, ${past ? 'past since' : 'next on'} ${esc(day(at.term))}: ${esc(plain(x.term.reason))}.`;
}

/** What the user answered at an item. Somebody's words: plain text, no markdown and no link. */
function answerText(x) {
  if (!x.answer) return [];
  if (x.answer.words === null) {
    const button = (action, label) => (x.bq ? ` <span data-bq-version="${esc(x.bq.version)}"><span data-bq-q="${esc(x.bq.key)}"><button type="button" class="quiet" id="bq-${action}-${x.list}-${esc(x.code)}" data-bq="${action}">${label}</button></span></span>` : '');
    const where = x.here !== undefined ? `It is kept on this computer: “${esc(x.here)}”${['answered', 'sent'].includes(x.local) ? '' : button('put', 'Put in the file')}`
      : x.bq?.sentFromHere ? `The answer can’t be found on this computer any more.${button('again', 'Answer again')}` : 'It is on the computer it was given on.';
    return [`Answered by the user, ${esc(day(x.answer.day))}. The answer is not in the file. ${where}`, x.askedAgain ? `Asked again after ${esc(day(x.askedAgain))}.` : ''];
  }
  return [`Answered by the user, ${esc(day(x.answer.day))}: “${esc(x.answer.words)}”`, 'An answer, no proof: nobody saw it in the software.'];
}

function itemHtml(d, b, x) {
  const elsewhere = x.outcome === 'arranged elsewhere';
  // Only what counts has a day that can pass.
  const at = counted(b, x) ? dueOf(x, b.today) : null;
  const said = [
    elsewhere ? esc(plain(x.where)) : hangsOn(d, b, x.note),
    ...doneAbout(d, b, x),
    x.until ? `${at?.past && b.today >= at.ends ? 'Ended on' : 'Until'} ${esc(day(x.until))}.` : '',
    x.term ? termText(x, at, b.today) : '',
    ...answerText(x),
  ].filter(Boolean).map((part) => `<span>${part}</span>`).join('');
  const checked = x.checked ? `Checked ${esc(day(x.checked))}` : x.outcome === 'not looked at' ? 'Never checked' : 'Not known when it was checked';
  return `<li>${markOf(x.outcome)}<span>${out(x.url, `<span class="code">${esc(x.code)}</span> ${esc(x.name)}`)}</span><span class="on">${said}</span><span class="at">${checked}</span></li>`;
}

const counted = (b, x) => stillCounts(b.model.lists[x.list]);

/** What one item past its date says: since when, and where the request to check it stands. `r` is the latest request for it. */
function dueText(b, x, r, alone) {
  const at = dueOf(x, b.today);
  const ended = at.ends && b.today >= at.ends;
  const checked = `${x.checked ? `Checked ${esc(day(x.checked))}` : 'Not known when it was checked'}${x.term ? `, every ${every(x.term)}` : ''}. `;
  const since = ended ? `${esc(plain(x.where))}. Ended on ${esc(day(x.until))}.` : `${checked}Past since ${esc(day(at.term))}.`;
  const pr = r?.pr ? (r.pr.url ? out(r.pr.url, `PR #${esc(r.pr.number)}`) : `PR #${esc(r.pr.number)}`) : 'a pull request';
  const stands = {
    new: alone ? '' : ` You asked on ${esc(day(localDay(r?.at ?? 0)))}.`,
    taken: ' The security specialist is checking it.',
    pr: ` The answer is in ${pr}. It counts once you merge it.`,
    closed: ' The pull request for your last request was closed without merging, so nothing changed.',
  }[r?.state] ?? '';
  return `${since}${stands}`;
}

const STANDS = { new: ['turn', 'Asked'], taken: ['making', 'Being checked'], pr: ['you', 'Waits for you'] };

/**
 * First in an opened baseline: every item past its date, each with a button to ask the security specialist to check it again,
 * and one button for all that nobody is at. The keyboard goes back to the row, or to the heading, after a click.
 */
function againHtml(d, b, l, i, past, ui) {
  if (!past.length) return '';
  const requests = requestsOnItems(d.requests, l.name, l.edition, l.items.map((x) => x.code));
  // While the advice stands there is one way to ask for all: the items only keep a way to be checked alone, together.
  const advised = b.advice.offer.includes(l);
  const running = (x) => RUNNING.includes(requests.get(x.code)?.state);
  const free = past.filter((x) => !running(x));
  const allNew = past.every((x) => requests.get(x.code)?.state === 'new');
  const button = (codes, focus, words, cls = '') => `<button type="button"${cls} data-req="check" data-baseline="${esc(l.name)}" data-edition="${esc(l.edition ?? '')}" data-codes="${esc(codes.join(','))}" data-version="${esc(b.doc.version)}" data-focus="${esc(focus)}"${ui.req?.busy ? ' disabled' : ''}>${words}</button>`;
  // The places repeat from project to project.
  const refused = (focus) => (ui.req?.kind === 'check' && (ui.req.project ?? d.id) === d.id && ui.req.focus === focus && ui.req.error ? `<span class="refused" role="alert">${esc(ui.req.error)}</span>` : '');
  const head = `again-${i}`;
  const rows = past.map((x) => {
    const r = requests.get(x.code);
    const focus = `${head}-${x.code}`;
    const stands = running(x) ? markHtml(...STANDS[r.state]) : advised ? '' : button([x.code], focus, 'Ask to check again', ' class="quiet small"');
    return `<li id="${esc(focus)}" tabindex="-1">${markOf(x.outcome)}<span>${out(x.url, `<span class="code">${esc(x.code)}</span> ${esc(x.name)}`)}</span><span class="on"><span>${dueText(b, x, r, allNew)}</span>${refused(focus)}</span><span class="at">${stands}</span></li>`;
  }).join('');
  const codes = free.map((x) => x.code);
  const only = free.length === 1 ? 'this one' : `these ${free.length}`;
  const all = advised ? (free.length ? button(codes, head, `Only check ${only}`, ' class="quiet"') : '')
    : free.length > 1 ? button(codes, head, `Ask to check ${free.length === past.length ? 'these' : 'the other'} ${free.length} again`, b.advice.offer.length ? ' class="quiet"' : '') : '';
  const asked = allNew ? localDay(Math.max(...past.map((x) => Date.parse(requests.get(x.code).at)))) : null;
  const said = asked ? `You asked on ${esc(day(asked))} to check ${past.length === 1 ? 'this one' : `these ${past.length}`} again. The lead starts the security specialist. Until the answer is there, every outcome stays as it was.`
    : advised && free.length ? `${free.length === 1 ? 'This one comes' : `These ${free.length} come`} along when you ask to compare again, at the top of this block.`
    : free.length ? 'Their date has passed. Their outcome stays as it was. Nothing starts by itself: checking again is a job for the security specialist and uses tokens, so it waits for your click.' : '';
  return `<div class="due-head"><h3 id="${head}" tabindex="-1">To check again <span class="count">${past.length}</span></h3>${all}</div>${refused(head)}${said ? `<p class="muted">${said}</p>` : ''}<ul class="r">${rows}</ul>`;
}

const rowsHtml = (d, b, items) => (items.length ? `<ul class="r">${items.map((x) => itemHtml(d, b, x)).join('')}</ul>` : '');

/**
 * The end of what is arranged in one place. They can differ: then the first one is named, and each item says its own.
 * With `today`, an end that is over says so.
 */
function untilText(items, today) {
  const [first, ...later] = new Set(items.map((x) => x.until).sort()); // one without a date comes last
  if (!first) return '';
  const words = today > first ? 'ended on' : 'until';
  return `${later.length ? `the first ${words}` : words} ${esc(day(first))}`;
}

/** With the space before it, so a summary without one reads as it did. */
const pastMark = (n) => (n ? ` ${markHtml('later', `${n} to check again`)}` : '');

/** The items of a baseline or of one group: what is open first, and the rest folded. */
function itemsHtml(d, b, items, id, ui) {
  const counts = countsOf(items);
  const of = (outcome) => items.filter((x) => x.outcome === outcome);
  const open = counts.filter((c) => kindOf(c.outcome).open).flatMap((c) => of(c.outcome));
  const folded = counts.filter((c) => !kindOf(c.outcome).open).map(({ outcome, n }) => {
    const { square: name } = kindOf(outcome);
    let said = outcome === 'does not apply' ? 'each with its reason' : '';
    let inside = rowsHtml(d, b, of(outcome));
    if (outcome === 'arranged elsewhere') {
      // Places are the same only when their text is exactly the same.
      const places = Map.groupBy(of(outcome), (x) => x.where);
      said = `in ${many(places.size, 'place')}. The board did not see it itself: the file says so.`;
      inside = [...places].map(([where, at], i) => {
        const due = at.filter((x) => counted(b, x));
        const past = due.filter((x) => dueOf(x, b.today)?.past).length;
        return `<details class="sub"${foldOf(`${id}:${name}-${i}`, ui)}><summary><strong>${esc(plain(where))}</strong> <span class="count">${at.length}</span>${pastMark(past)} <span class="muted">${untilText(at, due.length ? b.today : undefined)}</span></summary>${rowsHtml(d, b, at)}</details>`;
      }).join('');
    }
    return `<details class="sub"${foldOf(`${id}:${name}`, ui)}><summary>${markOf(outcome)} <strong>${n}</strong> <span class="muted">${said}</span></summary>${inside}</details>`;
  }).join('');
  return rowsHtml(d, b, open) + folded;
}

export const editionOf = (l) => (l.edition ? `${l.label} ${l.edition}` : '');
/** How a baseline names another: only its edition when it is the same list. */
const besides = (l, other) => (other.name.toLowerCase() === l.name.toLowerCase() && other.edition ? editionOf(other) : [other.name, editionOf(other)].filter(Boolean).join(', '));
/** The one that counts now in the place of an older one, over those between that were replaced as well. */
function takenBy(b, l) {
  let newer = b.model.lists[l.newer];
  while (newer?.closed === 'replaced') newer = b.model.lists[newer.newer];
  return newer;
}

function closedMark(b, l) {
  if (l.closed === 'replaced') return markHtml('apart', `Replaced by ${besides(l, takenBy(b, l))}`);
  return markHtml('apart', `No longer used since ${day(l.dropped)}`);
}

/** Of a baseline without an outcome that was read: is there a line or an item that was not understood? Then the board can't say that nobody compared it. */
export const isUnclear = (l) => l.unread > 0 || l.items.some((x) => x.outcome === null);

/** How many builds for production came after the comparison of a baseline that counts, or that the board does not know. */
function buildsSince(b, l) {
  const { builds, since } = b.advice;
  if (!builds) return stillCounts(l) && l.compared ? '<span>Production builds since: not known</span>' : '';
  const n = since.get(l);
  return n ? `<span>${n}${builds.more ? ' or more' : ''} production build${n === 1 && !builds.more ? '' : 's'} since</span>` : '';
}

/** A baseline that the specialist looked at, or has items of: the row, and behind it everything in it. */
function compared(d, b, l, i, ui, trend) {
  const id = baselineId(i);
  const counts = countsOf(l.items);
  // A replaced or dropped one has no questions that wait. One with nothing settled yet has.
  const inRow = l.closed ? countsOf : rowCounts;
  const looked = l.state === 'compared';
  const by = b.by ? '' : l.by ? ` by ${esc(plain(l.by))}` : '; the file does not say by whom';
  const when = !looked ? markHtml('later', isUnclear(l) ? 'Not known if it was compared' : 'Not compared yet') : `<span>${l.compared ? `${l.closed ? 'Last compared' : 'Compared'} on ${esc(day(l.compared))}${by}` : 'The file does not say when it was compared'}</span>`;
  const since = l.closed ? 0 : changedSince(d.cards, l.compared).length;
  const same = l.closed ? 0 : changedThatDay(d.cards, l.compared).length;
  const newer = l.closed ? null : b.model.lists[l.newer];
  const again = againOf(l, b.today);
  const requests = requestsOnItems(d.requests, l.name, l.edition, l.items.map((x) => x.code));
  const asked = again.past.filter((x) => RUNNING.includes(requests.get(x.code)?.state)).length;
  const foot = [
    when,
    again.again.length ? `<span>${again.again.length} checked again since, last on ${esc(day(again.last))}</span>` : '',
    again.past.length ? markHtml('later', `${again.past.length} to check again`) : again.next ? `<span>First to check again on ${esc(day(again.next))}</span>` : '',
    asked ? markHtml('turn', `${asked} asked`) : '',
    needMark(d, b, l.items).trim(),
    buildsSince(b, l),
    since ? sinceMark(since, 'since') : '', same ? sinceMark(same, 'that day') : '',
    newer?.state === 'not yet' && !newer.closed ? markHtml('later', `Newer: ${besides(l, newer)}, ${isUnclear(newer) ? 'could not be read' : 'not compared yet'}`) : '', l.closed ? closedMark(b, l) : '',
  ].filter(Boolean).join(' ');
  const elsewhere = l.items.filter((x) => x.outcome === 'arranged elsewhere').length;
  const nothingOpen = !counts.some((c) => kindOf(c.outcome).open) && !l.unread
    ? `<p><strong>The specialist found nothing open${l.compared ? ` on ${esc(day(l.compared))}` : ''}.</strong> That is not the same as safe: it says what was seen that day${elsewhere ? `, and ${many(elsewhere, 'item')} ${elsewhere === 1 ? 'is' : 'are'} arranged elsewhere, which the board did not see itself` : ''}.</p>` : '';
  const groups = l.groups.map((g, j) => ({ name: g.name, id: `${id}:g${j}`, items: l.items.filter((x) => x.group === g.name) })).filter((g) => g.items.length);
  const loose = l.items.filter((x) => x.group === null);
  const inside = [
    l.closed ? `<p class="muted">Its last comparison. It does not count any more, not at the top of this screen and not among the gaps.</p>` : '',
    l.reason === null ? '' : `<p class="muted">The file also says this list is not compared: ${esc(plain(l.reason))}</p>`,
    againHtml(d, b, l, i, again.past, ui), nothingOpen, l.closed ? '' : sinceHtml(d, l.compared), trend.fold, itemsHtml(d, b, loose, id, ui),
    groups.length ? `<h3>${many(groups.length, 'group')} <span class="muted">What is open stands first in each.</span></h3><div class="gs">${groups.map((g) => {
      const own = inRow(g.items);
      const past = again.past.filter((x) => x.group === g.name);
      return `<details class="g"${foldOf(g.id, ui)}><summary><strong>${esc(plain(g.name))} <span class="count">${g.items.length}</span></strong> <span class="stand">${squaresHtml(own, past)} ${countsHtml(own)}${pastMark(past.length)}${needMark(d, b, g.items)}</span></summary><div class="g-in">${itemsHtml(d, b, g.items, g.id, ui)}</div></details>`;
    }).join('')}</div>` : '',
    https(l.url) ? `<p class="muted">${out(l.url, 'Open the list')}</p>` : '',
  ].join('');
  // The links stand inside: one in the line that opens the baseline could not be told from opening it.
  return `<details class="b-card${l.closed ? ' b-old' : ''}"${foldOf(id, ui)}><summary><span class="b-main"><span class="b-name"><strong>${esc(l.name)}</strong> <span class="muted">${[esc(editionOf(l)), many(l.items.length, 'item')].filter(Boolean).join(' · ')}</span></span> ${squaresHtml(inRow(l.items), again.past)} ${countsHtml(inRow(l.items))} <span class="b-foot">${foot}</span></span>${trend.side}</summary><div class="b-in">${inside}</div></details>`;
}

/**
 * One baseline, whatever its state. `i` is its place in the file. `trend` is what changed since the comparison before,
 * drawn already (public/baselines-trend.js): beside the row and as a fold inside.
 */
export function baselineHtml(d, b, l, i, ui, trend = { side: '', fold: '' }) {
  if (l.items.length) return compared(d, b, l, i, ui, trend);
  const name = `<strong>${out(l.url, esc(l.name))}</strong> <span class="muted">${esc(editionOf(l))}</span>`;
  if (l.closed) return `<div class="b-empty"><p class="b-name">${name} ${closedMark(b, l)}</p><p>It was never compared.</p></div>`;
  if (l.state === 'not used') return `<div class="b-empty"><p class="b-name">${name} ${markHtml('later', 'Not used')}</p><p>${esc(plain(l.reason) || 'The file does not say why.')}</p></div>`;
  if (isUnclear(l)) return `<div class="b-empty"><p class="b-name">${name} ${markHtml('later', 'Not known if it was compared')}</p><p>${many(l.unread, 'line')} of this baseline could not be read, and nothing else is in it.</p></div>`;
  const older = b.model.lists.find((x) => x.newer === i && !x.closed && x.state === 'compared');
  const said = older
    ? `This is the newer one. Until it is compared, ${esc(besides(l, older))} still counts at the top of this screen.`
    : `Nobody has laid ${esc(d.name)} next to this list. That does not mean all is fine. Ask the lead to start the comparison.`;
  return `<div class="b-empty"><p class="b-name">${name} ${markHtml('later', 'Not compared yet')}</p><p>${said}</p></div>`;
}
