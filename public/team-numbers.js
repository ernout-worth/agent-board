// "The last 14 days" on Team (AB-127): repair rounds and findings, each next to the 14 days before. Text in, text out; the
// numbers come from src/team-numbers.mjs, the names from the cards. A number is never coloured or marked: it is no score.
// What the board does not know it says, and it never shows 0 in its place (docs/design/not-known.md).
import { KIND_KEYS, kindLabel } from './kinds.js';
import { esc } from './markdown.js';
import { plural } from './report-view.js';
import { href, sinceText } from './shared.js';

/** The tickets that stand in a row of their own; the others share one line of links. */
const ROWS = 5;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "15 to 28 December", or "28 November to 11 December". `to` is the midnight after the last day. */
function datesText({ from, to }) {
  const [a, b] = [new Date(from), new Date(to - 1)];
  const start = a.getMonth() === b.getMonth() ? `${a.getDate()}` : `${a.getDate()} ${MONTHS[a.getMonth()]}`;
  return `${start} to ${b.getDate()} ${MONTHS[b.getMonth()]}`;
}

const untilText = (time, now) => `${new Date(time).toDateString() === new Date(now).toDateString() ? 'today ' : ''}${sinceText(time, now)}`;

function ticketLink(d, fold, id, short) {
  const card = d.cards.find((c) => c.id === id);
  const key = card?.key ?? (card?.number != null ? `#${card.number}` : id);
  const name = short || !card ? esc(key) : `<span class="key">${esc(key)}</span> ${esc(card.name)}`;
  return `<a id="${esc(`team-${fold}-${id}`)}" href="${esc(href({ project: d.id, view: 'team', item: id }))}">${name}</a>`;
}

/** "with 1 round", "with 1 or 2 findings", "with 2 to 4 findings". */
function withText(counts, word) {
  const [low, high] = [Math.min(...counts), Math.max(...counts)];
  if (low === high) return `with ${plural(low, word)}`;
  return `with ${low} ${high === low + 1 ? 'or' : 'to'} ${high} ${word}s`;
}

/** `list` is [{ id }], the most first; `value` gives its number and `text` what stands behind it. */
function ticketsHtml(d, fold, list, value, text, word) {
  if (!list.length) return '';
  const rows = list.slice(0, ROWS).map((r) => `<li>${ticketLink(d, fold, r.id)} <span class="muted">${text(r)}</span></li>`).join('');
  const rest = list.slice(ROWS);
  const more = rest.length ? `<p>And ${plural(rest.length, 'ticket')} ${withText(rest.map(value), word)}: ${rest.map((r) => ticketLink(d, fold, r.id, true)).join(' · ')}</p>` : '';
  return `<ul class="tm-tickets">${rows}</ul>${more}`;
}

/** One subject: its name and what it says, and behind a click what belongs to it. Without that it is a plain row. */
function rowHtml(fold, name, says, body, folds) {
  const head = `<span class="tm-what">${name}</span> <span class="tm-says">${says}</span>`;
  if (!body) return `<p class="tm-row" id="${fold}">${head}</p>`;
  const id = `team/${fold}`;
  return `<details class="tm-row" data-fold-id="${id}"${folds[id] ? ' open' : ''}><summary id="team-${fold}">${head}</summary>${body}</details>`;
}

function roundsSays({ last, before }) {
  const back = last.tickets ? `${last.atLeast ? 'At least ' : ''}${plural(last.tickets, 'ticket')} went back to the coder after a review.`
    : last.atLeast ? 'None seen, but the board can’t tell for every ticket.' : 'No ticket went back to the coder after a review.';
  const earlier = before.of ? `Before: ${before.atLeast ? 'at least ' : ''}${before.tickets} of ${before.of}.` : 'Before: no ticket was finished.';
  return `${back} ${earlier}`;
}

const without = (n) => (n ? ` ${plural(n, 'ticket')} had no report and ${n === 1 ? 'is' : 'are'} not counted.` : '');

function findingsSays({ last, before }) {
  const now = !last.of ? 'No finished ticket had a report, so there is nothing to count.'
    : `${last.points ? `${plural(last.points, 'finding')}, in ${plural(last.tickets, 'ticket')}.` : `No finding in ${plural(last.of, 'ticket')} with a report.`}${without(last.noReport)}`;
  const earlier = before.of ? `Before: ${before.points}${before.points ? `, in ${before.tickets} of ${before.of}` : ''}${before.noReport ? ' with a report' : ''}.`
    : before.noReport ? 'Before: no ticket had a report.' : 'Before: no ticket was finished.';
  return `${now} ${earlier}`;
}

const countText = ({ points, tickets }) => (tickets ? `${points} in ${plural(tickets, 'ticket')}` : 'none');
const kindName = (kind) => (KIND_KEYS.includes(kind) ? kindLabel(kind) : 'No kind');

function kindsHtml({ kinds, comesBack }) {
  if (!kinds.length) return '';
  const rows = kinds.map((k) => `<tr><th scope="row">${esc(kindName(k.kind))}</th><td>${countText(k.last)}</td><td>${countText(k.before)}</td></tr>`).join('');
  return `${comesBack ? `<p>Comes back the most: <strong>${esc(kindName(comesBack.kind))}</strong>, in ${plural(comesBack.tickets, 'ticket')}.</p>` : ''}
    <table class="kinds"><caption>What the findings are about</caption><thead><tr><th scope="col">Kind</th><th scope="col">Last 14 days</th><th scope="col">Before</th></tr></thead><tbody>${rows}</tbody></table>
    ${kinds.some((k) => !KIND_KEYS.includes(k.kind)) ? '<p class="muted">“No kind” are findings from before every finding got a kind.</p>' : ''}`;
}

function wrongHtml(d, numbers, folds) {
  const { rounds, findings } = numbers;
  const n = numbers.finished.last;
  const roundsBody = ticketsHtml(d, 'rounds', rounds.last.list, (r) => r.rounds, (r) => `${r.atLeast ? 'at least ' : ''}${plural(r.rounds, 'round')}`, 'round');
  const tickets = ticketsHtml(d, 'findings', findings.last.list, (r) => r.count, (r) => plural(r.count, 'finding'), 'finding');
  const kinds = kindsHtml(numbers);
  const findingsBody = tickets || kinds ? `<p class="muted">Many findings can also mean the reviewer looked well. A review without findings is fine too.</p>${tickets}${kinds}` : '';
  return `<h3>What goes wrong</h3><p class="muted">Of the ${n === 1 ? 'one finished ticket' : `${n} finished tickets`}. Open a row for the tickets behind it.</p>
    ${rowHtml('rounds', 'Repair rounds', roundsSays(rounds), roundsBody, folds)}
    ${rowHtml('findings', 'Findings in reviews', findingsSays(findings), findingsBody, folds)}`;
}

function bodyHtml(d, folds, now) {
  if (!d.repo) return '<p>This project has no repository on GitHub, so the board sees no finished tickets.</p>';
  const unread = d.asOf ? `<p class="notice">GitHub can’t be read right now. These numbers run until ${esc(untilText(d.asOf, now))}. The board tries again by itself.</p>` : '';
  const numbers = d.numbers;
  if (!numbers) return '<p>Not known. GitHub has not been read yet, so there are no numbers.</p>';
  if (!numbers.any) return `${unread}<p><strong>Nothing to show yet</strong></p><p>The numbers start with the first merged ticket.</p>`;
  const { periods, finished } = numbers;
  const of = (name) => `${datesText(periods[name])}, ${finished[name] ? plural(finished[name], 'finished ticket') : 'no finished ticket'}`;
  const head = `<p>${of('last')} <span class="muted">· next to ${of('before')}</span></p>`;
  return `${unread}${head}${finished.last ? wrongHtml(d, numbers, folds) : '<p>No ticket was finished in these 14 days.</p>'}`;
}

/** What the words of this part mean, for "How this is counted". */
export const NUMBERS_COUNTED = `<h3>The last 14 days</h3>
  <p>Today and the 13 days before it, next to the 14 days before those, in whole days of this computer.</p>
  <p>A finished ticket is on Done with a merged pull request and was not dropped. It belongs to the day of the merge. A pull request without a ticket is no ticket.</p>
  <p>A finding is a point in the report of a review or of a security review of a merged pull request of the ticket: open, fixed or a question. A ticket without a report is not counted as one without findings.</p>
  <p>A repair round is one time the ticket went back to the coder after a review. “At least” means the board can’t see every round.</p>`;

/** The part. `d` is the project; `d.numbers` is what `teamNumbers` gave (null while GitHub was never read), `d.asOf` when what GitHub gave was read, only while it can’t be read. */
export function numbersHtml(d, { folds = {}, now = Date.now() } = {}) {
  return `<section class="tm-days" aria-labelledby="team-days"><h2 id="team-days" tabindex="-1">The last 14 days</h2>${bodyHtml(d, folds, now)}</section>`;
}
