// "The last 14 days" on Team (AB-127): repair rounds and findings, each next to the 14 days before. Text in, text out; the
// numbers come from src/team-numbers.mjs, the names from the cards. A number is never coloured or marked: it is no score.
// What the board does not know it says, and it never shows 0 in its place (docs/design/not-known.md).
import { BUGS_COUNTED, bugsRowHtml } from './bugs-row.js';
import { KIND_KEYS, kindLabel } from './kinds.js';
import { esc } from './markdown.js';
import { plural } from './report-view.js';
import { href, sinceText } from './shared.js';
import { STANDS_COUNTED, standsOutHtml } from './stands-out.js';
import { tokensHtml } from './team-tokens.js';
import { waitingHtml } from './waiting-time.js';

/** The tickets that stand in a row of their own; the others share one line of links. */
const ROWS = 5;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "20 December". */
const dayText = (time) => `${new Date(time).getDate()} ${MONTHS[new Date(time).getMonth()]}`;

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

/** `list` is [{ id }], the most first; `value` gives its number and `text` what stands behind it. A row with `atLeast` keeps that in the line. */
function ticketsHtml(d, fold, list, value, text, word) {
  if (!list.length) return '';
  const rows = list.slice(0, ROWS).map((r) => `<li>${ticketLink(d, fold, r.id)} <span class="muted">${text(r)}</span></li>`).join('');
  const rest = list.slice(ROWS);
  const more = rest.length ? `<p>And ${plural(rest.length, 'ticket')} ${rest.some((r) => r.atLeast) ? `with at least ${plural(Math.min(...rest.map(value)), word)}` : withText(rest.map(value), word)}: ${rest.map((r) => ticketLink(d, fold, r.id, true)).join(' · ')}</p>` : '';
  return `<ul class="tm-tickets">${rows}</ul>${more}`;
}

/** One subject: its name and what it says, and behind a click what belongs to it. Without that it is a plain row. */
function rowHtml(fold, name, says, body, folds) {
  const head = `<span class="tm-what">${name}</span> <span class="tm-says">${says}</span>`;
  if (!body) return `<p class="tm-row" id="team-${fold}" tabindex="-1">${head}</p>`;
  const id = `team/${fold}`;
  return `<details class="tm-row" data-fold-id="${id}"${folds[id] ? ' open' : ''}><summary id="team-${fold}">${head}</summary>${body}</details>`;
}

const left = (n, why) => (n ? ` ${plural(n, 'ticket')} ${why} and ${n === 1 ? 'is' : 'are'} not counted.` : '');
const without = (n) => left(n, 'had no report');
const unreadable = (n) => left(n, `${n === 1 ? 'has' : 'have'} a report the board can’t read`);

function roundsSays({ last, before }) {
  const back = !last.of ? 'No finished ticket had a review, so the board can’t tell.'
    : `${last.tickets ? `${last.atLeast ? 'At least ' : ''}${plural(last.tickets, 'ticket')} went back to the coder after a review.`
      : last.atLeast ? 'None seen, but the board can’t tell for every ticket.' : 'No ticket went back to the coder after a review.'}${left(last.unreviewed, 'had no review')}`;
  const earlier = before.of && before.atLeast && !before.tickets ? 'Before: none seen, but the board can’t tell for every ticket.'
    : before.of ? `Before: ${before.atLeast ? 'at least ' : ''}${before.tickets} of ${before.of}${before.unreviewed ? ' with a review' : ''}.`
    : before.unreviewed ? 'Before: no ticket had a review.' : 'Before: no ticket was finished.';
  return `${back} ${earlier}`;
}

function findingsSays({ last, before }) {
  const now = !last.of ? `${last.unread ? 'There is nothing the board can count.' : 'No finished ticket had a report, so there is nothing to count.'}${last.unread ? `${without(last.noReport)}${unreadable(last.unread)}` : ''}`
    : `${last.points ? `${plural(last.points, 'finding')}, in ${plural(last.tickets, 'ticket')}.` : `No finding in ${plural(last.of, 'ticket')} with a report.`}${without(last.noReport)}${unreadable(last.unread)}`;
  const some = before.noReport || before.unread ? ' with a report' : '';
  const earlier = before.of ? `Before: ${before.points ? `${before.points}, in ${before.tickets} of ${before.of}${some}` : `no finding in ${plural(before.of, 'ticket')}${some}`}.`
    : before.unread ? `Before: there is nothing the board can count, for ${plural(before.unread, 'ticket')} with a report it can’t read.` : before.noReport ? 'Before: no ticket had a report.' : 'Before: no ticket was finished.';
  return `${now} ${earlier}${before.of && before.unread ? ` Of those days, ${plural(before.unread, 'ticket')} had a report the board can’t read.` : ''}`;
}

/** Why the conflicts of a period are not counted: never as 0. */
function whyText({ kind, at, from, to }) {
  if (kind === 'since') return `the board keeps merge conflicts only since ${dayText(at)}`;
  // Not "off": it writes down no look either while GitHub can't be read, although it is on.
  if (kind === 'off') return `the board was not looking from ${dayText(from)} until ${dayText(to)}, so it can’t say how many there were`;
  return kind === 'never' ? 'the board has not kept merge conflicts yet' : 'the board can’t read since when it kept merge conflicts';
}

function conflictsSays({ last, before }) {
  const lost = (n) => `the board can’t read what it kept of ${plural(n, 'ticket')}`;
  const now = last.why ? `Not measured: ${whyText(last.why)}.`
    : last.tickets ? `At least ${plural(last.tickets, 'ticket')} had one.`
      : last.unread ? `None seen, but ${lost(last.unread)}.` : 'None seen.';
  const earlier = !before.of ? 'Before: no ticket was finished.'
    : before.why ? `Before: not measured, ${whyText(before.why)}.`
      : before.tickets ? `Before: at least ${before.tickets} of ${before.of}.`
        : before.unread ? `Before: none seen, but ${lost(before.unread)}.` : 'Before: none seen.';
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

const SHARED = 'A pull request of more than one ticket counts its findings once in the total, and for each of its tickets. So the tickets can add up to more than the total.';

function wrongHtml(d, numbers, folds) {
  const { rounds, findings } = numbers;
  const n = numbers.finished.last;
  const roundsBody = ticketsHtml(d, 'rounds', rounds?.last.list ?? [], (r) => r.rounds, (r) => `${r.atLeast ? 'at least ' : ''}${plural(r.rounds, 'round')}`, 'round');
  const tickets = ticketsHtml(d, 'findings', findings.last.list, (r) => r.count, (r) => plural(r.count, 'finding'), 'finding');
  const kinds = kindsHtml(numbers);
  const shared = findings.last.shared || findings.before.shared ? `<p class="muted">${SHARED}</p>` : '';
  const findingsBody = tickets || kinds ? `<p class="muted">Many findings can also mean the reviewer looked well. A review without findings is fine too.</p>${shared}${tickets}${kinds}` : '';
  // Without a count there is no ticket to open either: a part of the conflicts would read as all of them.
  const { conflicts } = numbers;
  const conflictList = conflicts && !conflicts.last.why ? conflicts.last.list : [];
  const conflictsBody = ticketsHtml(d, 'conflicts', conflictList, (r) => r.count, (r) => plural(r.count, 'conflict'), 'conflict');
  // A bug is found on any day, also in 14 days in which nothing was finished (AB-131).
  const bugs = numbers.bugs ? bugsRowHtml(d, numbers.bugs, { folds }) : '';
  if (!n) return bugs && `<h3>What goes wrong</h3>${bugs}`;
  return `<h3>What goes wrong</h3><p class="muted">Of the ${n === 1 ? 'one finished ticket' : `${n} finished tickets`}. Open a row for the tickets behind it.</p>
    ${conflicts ? rowHtml('conflicts', 'Merge conflicts', conflictsSays(conflicts), conflictsBody, folds) : ''}
    ${rowHtml('rounds', 'Repair rounds', rounds ? roundsSays(rounds) : 'The board can’t read the kept review rounds, so it can’t tell.', roundsBody, folds)}
    ${bugs}
    ${rowHtml('findings', 'Findings in reviews', findingsSays(findings), findingsBody, folds)}`;
}

function bodyHtml(d, folds, now) {
  if (!d.repo) return '<p>This project has no repository on GitHub, so the board sees no finished tickets.</p>';
  // `reading`: what was saved before this start is shown while the first new reading runs, so nothing has failed.
  const until = d.asOf ? `These numbers run until ${esc(untilText(d.asOf, now))}.` : '';
  const unread = !d.asOf ? '' : d.reading ? `<p class="muted">${until} The board is reading GitHub now.</p>`
    : `<p class="notice">GitHub can’t be read right now. ${until} The board tries again by itself.</p>`;
  const numbers = d.numbers;
  if (!numbers) return '<p>Not known. GitHub has not been read yet, so there are no numbers.</p>';
  if (!numbers.any) return `${unread}<p><strong>Nothing to show yet</strong></p><p>The numbers start with the first merged ticket. From 10 finished tickets in two periods of 14 days, the board also says what goes better or worse.</p>`;
  const { periods, finished } = numbers;
  const of = (name) => `${datesText(periods[name])}, ${finished[name] ? plural(finished[name], 'finished ticket') : 'no finished ticket'}`;
  const head = `<p>${of('last')} <span class="muted">· next to ${of('before')}</span></p>`;
  const waits = waitingHtml(d, numbers.waiting, ticketLink, { folds });
  // Only to a block that is there, a line of the list links.
  const rows = finished.last > 0;
  const stands = standsOutHtml(d, numbers, { waiting: waits !== '', conflicts: rows && Boolean(numbers.conflicts), rounds: rows, findings: rows, bugs: Boolean(numbers.bugs) });
  return `${unread}${head}${finished.last ? '' : '<p>No ticket was finished in these 14 days.</p>'}${stands}${waits}${wrongHtml(d, numbers, folds)}${tokensHtml(d, numbers.tokens, ticketLink)}`;
}

/** What the words of this part mean, for "How this is counted". */
export const NUMBERS_COUNTED = `<h3>The last 14 days</h3>
  <p>Today and the 13 days before it, next to the 14 days before those, in whole days of this computer.</p>
  ${STANDS_COUNTED}
  <p>A finished ticket is on Done with a merged pull request and was not dropped. It belongs to the day of the merge. A pull request without a ticket is no ticket.</p>
  <p>The board counts a merge conflict when it sees one. One that came and went while the board was not looking is missing, so the text says “at least”. It is not measured for 14 days that began before the board kept conflicts, or in which it was not looking for a day or longer while a pull request was opened or merged.</p>
  <p>A finding is a point in the report of a review or of a security review of a merged pull request of the ticket: open, fixed or a question. A ticket without a report is not counted as one without findings, and one with a report the board can’t read is not counted either.</p>
  <p>A pull request of more than one ticket counts its findings once in the total, and for each of its tickets, so the tickets can add up to more than the total. A kind comes back from two tickets and two pull requests on.</p>
  <p>A repair round is one time the ticket went back to the coder after a review, counted on its merged pull requests only: rounds of a pull request that was closed without a merge don’t count. A ticket the board knows no review of is not counted. “At least” means the board can’t see every round.</p>
  ${BUGS_COUNTED}`;

/** The part. `d` is the project; `d.numbers` is what `teamNumbers` gave (null while GitHub was never read), `d.asOf` when what GitHub gave was read, while it is older than this start or GitHub can’t be read, `d.reading` while the first new reading runs. */
export function numbersHtml(d, { folds = {}, now = Date.now() } = {}) {
  return `<section class="tm-days" aria-labelledby="team-days"><h2 id="team-days" tabindex="-1">The last 14 days</h2>${bodyHtml(d, folds, now)}</section>`;
}
