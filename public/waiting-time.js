// "What work waits on" on Team (AB-130), part of "The last 14 days": how long the finished tickets stood still and on whom.
// Text in, text out; the numbers come from `waitingPeriods` in src/team-numbers.mjs, the names from the cards. What the board does not know it says, and it never
// shows 0 in its place (docs/design/not-known.md). No tag is amber: nothing here waits for a click.
import { markHtml } from './marks.js';
import { esc } from './markdown.js';
import { plural } from './report-view.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The tickets that stand in a row of their own; the others share one line of links. */
const ROWS = 5;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** In the order of a tie. */
const PARTIES = { you: 'You', reviewer: 'The reviewer', coder: 'A coder', ticket: 'Another ticket' };
const ON = { you: 'for you', reviewer: 'for the reviewer', coder: 'for a coder' };
const STEPS = { ready: 'Ready', building: 'Building', prereview: 'With the reviewer', review: 'Your review' };

/** Hours under a day, whole days from a day on. */
export function timeText(ms) {
  const hours = Math.round(ms / HOUR);
  if (hours < 1) return 'under an hour';
  return ms < DAY && hours < 24 ? plural(hours, 'hour') : plural(Math.max(1, Math.round(ms / DAY)), 'day');
}

const cardOf = (d, id) => d.cards.find((c) => c.id === id);

/** A ticket that was waited on: its key, its number when the board has no card of it, or "owner/repo#n" as it is. */
const refName = (d, ref) => (typeof ref === 'number' ? d.cards.find((c) => c.number === ref)?.key ?? `#${ref}` : ref);
const refNames = (d, refs) => {
  const names = refs.map((r) => esc(refName(d, r)));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
};

/** The time of one ticket behind a party, for another ticket with the names of those it waited on. */
function rowTime(d, row) {
  if (!row.on) return timeText(row.ms);
  if (row.on.length === 1) return `${timeText(row.ms)}, for ${refNames(d, row.on[0].for)}`;
  return `${timeText(row.ms)}: ${row.on.map((o) => `${timeText(o.ms)} for ${refNames(d, o.for)}`).join(', ')}`;
}

function behindHtml(d, party, tickets, link) {
  const at = `wait-${party}`;
  const rows = tickets.slice(0, ROWS).map((r) => `<li>${link(d, at, r.id)} <span class="muted">${rowTime(d, r)}</span></li>`).join('');
  const rest = tickets.slice(ROWS);
  let more = '';
  if (rest.length) {
    const [low, high] = [timeText(rest.at(-1).ms), timeText(rest[0].ms)];
    const range = low === high ? `${low}${rest.length > 1 ? ' each' : ''}` : `between ${low} and ${high}`;
    more = `<p>And ${plural(rest.length, 'ticket')} that waited ${range}: ${rest.map((r) => link(d, at, r.id, true)).join(' · ')}</p>`;
  }
  return `<ul class="tm-tickets">${rows}</ul>${more}`;
}

const barHtml = (ms, most, cls) => `<i class="${cls}" style="width:${most ? Math.round((ms / most) * 1000) / 10 : 0}%"></i>`;

function partiesHtml(d, last, before, folds, link) {
  const compared = before.measured > 0;
  const most = Math.max(...Object.keys(PARTIES).flatMap((p) => [last.parties[p].ms, compared ? before.parties[p].ms : 0]));
  const rows = Object.keys(PARTIES)
    .sort((a, b) => last.parties[b].ms - last.parties[a].ms)
    .map((party) => {
      const { ms, tickets } = last.parties[party];
      const earlier = compared ? before.parties[party].ms : 0;
      const value = `<b>${ms ? timeText(ms) : 'none'}</b>${compared ? ` <span class="muted">before: ${earlier ? timeText(earlier) : 'none'}</span>` : ''}`;
      const bars = `<span class="tm-bar" aria-hidden="true">${barHtml(ms, most, party === 'you' ? 'is-you' : 'is-last')}${compared ? barHtml(earlier, most, 'is-before') : ''}</span>`;
      const head = `<span class="tm-who">${PARTIES[party]}</span> <span class="tm-value">${value}</span>${bars}`;
      const id = `team/wait-${party}`;
      if (!tickets.length) return `<p class="tm-row" id="team-wait-${party}">${head}</p>`;
      return `<details class="tm-row" data-fold-id="${id}"${folds[id] ? ' open' : ''}><summary id="team-wait-${party}">${head}</summary>${behindHtml(d, party, tickets, link)}</details>`;
    })
    .join('');
  const key = compared ? '<p class="muted">The wide bar is the last 14 days, the thin one the 14 days before.</p>' : '';
  return `<h4>All waiting time together</h4>${key}${rows}`;
}

function longestHtml(d, longest, link) {
  if (!longest.length) return '';
  const rows = longest.map((w) => `<li>${link(d, 'longest', w.id)} <span class="tm-end">${markHtml('turn', w.party === 'ticket' ? w.for.map((r) => refName(d, r)).join(' and ') : PARTIES[w.party])} ${timeText(w.ms)}</span></li>`).join('');
  return `<h4>Stood still the longest</h4><ul class="tm-tickets">${rows}</ul>`;
}

function stillHtml(d, still, link) {
  if (!still) return '';
  const on = still.party === 'ticket' ? `for ${refNames(d, still.for)}` : ON[still.party];
  return `<p class="tm-still">Still waiting now, so not counted yet: ${link(d, 'still', still.id, true)}, ${timeText(still.ms)} so far, ${on}.</p>`;
}

function stepsHtml(last, before, folds) {
  const cell = (numbers, step) => {
    if (numbers.steps[step] !== null) return timeText(numbers.steps[step]);
    if (numbers.measured) return 'none';
    return numbers.notMeasured ? 'not measured' : 'no finished ticket';
  };
  const rows = Object.entries(STEPS).map(([step, name]) => `<tr><th scope="row">${name}</th><td>${cell(last, step)}</td><td>${cell(before, step)}</td></tr>`).join('');
  return `<details class="rest" data-fold-id="team/steps"${folds['team/steps'] ? ' open' : ''}><summary id="team-steps">How long a ticket stands in each step</summary>
    <table class="kinds"><caption>The middle ticket: half took longer, half was quicker</caption><thead><tr><th scope="col">Step</th><th scope="col">Last 14 days</th><th scope="col">Before</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}

const sinceDay = (began) => {
  const day = new Date(began ?? NaN);
  return Number.isFinite(day.getTime()) ? ` since ${day.getDate()} ${MONTHS[day.getMonth()]}` : '';
};

function earlierText(before) {
  if (before.measured) return `Before: ${before.overDay} of ${before.measured}${before.notMeasured ? `, and ${before.notMeasured} not measured` : ''}.`;
  return before.notMeasured ? 'Before: not measured.' : 'Before: no ticket was finished.';
}

/** Empty when no ticket was finished: the part around this block says that already. */
function periodHtml(d, waiting, folds, link) {
  const { last, before, began } = waiting;
  if (!last.measured) {
    if (!last.notMeasured) return '';
    return `<p>${markHtml('later', 'Not measured')} The board keeps these times${sinceDay(began)}, and no finished ticket of these 14 days was followed from Ready on.</p>`;
  }
  const head = `<p>${last.overDay} of ${plural(last.measured, 'ticket')} waited more than a day. <span class="muted">${earlierText(before)}</span></p>`;
  const n = last.notMeasured;
  const missed = n ? `<p class="muted">${n} not measured: the board did not follow ${n === 1 ? 'it' : 'them'} from Ready on, or can’t read ${n === 1 ? 'its' : 'their'} times.</p>` : '';
  return `${head}${missed}${partiesHtml(d, last, before, folds, link)}${longestHtml(d, last.longest, link)}`;
}

/** What can make the waiting look longer than it was: work the board could not take off. */
function doubtText({ unreadSessions: n, counting }) {
  if (n === null) return 'The board can’t read the sessions it counted, so no work is taken off and the waiting can look longer.';
  if (n) return `${plural(n, 'session')} can’t be read, so work in ${n === 1 ? 'it' : 'them'} is not taken off and the waiting can look longer.`;
  return counting ? 'The board is still counting the sessions, so the waiting can look longer.' : '';
}

/** What the words of this block mean, for "How this is counted". */
export const WAITING_COUNTED = `<h3>What work waits on</h3>
  <p>Waiting runs from the moment a ticket is Ready until it is merged, less the ten minutes in which one of its sessions was working. The clock also runs at night and in the weekend. A session counts for a ticket when its title says so. Work of a session that was gone before the board counted it is not known, and stays in the waiting.</p>
  <p>Each stretch belongs to whose turn it was. In Ready it belongs to the ticket it waited on, or to a coder when it waited on none; two tickets at once are named together. The security specialist counts with the reviewer. Work of an agent takes nothing off while it is your turn.</p>
  <p>A question an agent asks in the middle of its work counts as waiting for you, also when the lead answers it. While nobody has the turn, such as in Your review while its checks run, the time is in no line but does count for “more than a day”.</p>
  <p>Only tickets the board followed from Ready on are counted. The one that still waits is a ticket that was started and has waited an hour or longer. A step is the whole time in its column, work and all.</p>`;

/**
 * The block, or nothing when there is nothing to say. `waiting` is what `waitingPeriods` gave: { last, before (both from
 * `waitingNumbers`), still (from `stillWaiting`), began (since when the board keeps times), unreadSessions (null when
 * none could be read), counting }. `link(d, fold, id, short)` makes the link to a ticket.
 */
export function waitingHtml(d, waiting, link, { folds = {} } = {}) {
  if (!waiting) return '';
  const { last, before } = waiting;
  const period = periodHtml(d, waiting, folds, link);
  const still = stillHtml(d, waiting.still, link);
  const steps = last.measured || before.measured ? stepsHtml(last, before, folds) : '';
  if (!period && !still && !steps) return '';
  const doubt = doubtText(waiting);
  return `<div class="tm-waiting"><h3 id="team-waiting">What work waits on</h3>${doubt ? `<p class="notice">${doubt}</p>` : ''}${period}${still}${steps}</div>`;
}
