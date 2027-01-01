// How far a release is, on the card of one environment on Releases (AB-312): what the project reports, never what the
// board saw itself. Text in, text out. Every text from GitHub is shown as text, and a link only for a web address.
import { esc, safeUrl } from './markdown.js';
import { markHtml } from './marks.js';

const short = (sha) => String(sha ?? '').slice(0, 7);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const clock = (time) => new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
/** The calendar day of a time on this computer, as a number of days. */
const dayOf = (time) => {
  const at = new Date(time);
  return Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86_400_000;
};
/** The time of this computer: "today at 07:06", "yesterday at 07:06", or the date when it is neither. */
export function timeWords(at, now) {
  const days = dayOf(now) - dayOf(at);
  if (days === 0) return `today at ${clock(at)}`;
  if (days === 1) return `yesterday at ${clock(at)}`;
  return `${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })} ${clock(at)}`;
}
/** Only the time for a moment of today, as under the word of the project. */
const at = (time, now) => (dayOf(now) === dayOf(time) ? clock(time) : timeWords(time, now));

const ago = (time, now) => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(time)) / 60_000));
  if (minutes < 60) return count(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? count(hours, 'hour') : count(Math.floor(hours / 24), 'day');
};

/** What the project says, as a mark and the words next to it. */
const SAYS = {
  waiting: ['later', 'The project says: waiting to begin'],
  going: ['making', 'The project says: going on'],
  done: ['holds', 'The project says: done'],
  failed: ['open', 'The project says: failed'],
  unknown: ['later', 'Not known'],
};
const SAID = { waiting: 'waiting to begin', going: 'going on' };

function stateHtml(release, now) {
  const { state, since, lastWord, spoke, quiet } = release;
  let line;
  if (quiet) {
    const said = spoke ? `The project said “${SAID[state]}” at ${esc(at(lastWord, now))} and nothing after that` : `The project made this release at ${esc(at(lastWord, now))} and said nothing after that`;
    line = `${markHtml('later', `No word since ${at(lastWord, now)}`)} ${said}, ${ago(lastWord, now)} ago. Whether it is there, the board does not know.`;
  } else if (state === 'unknown') line = `${markHtml(...SAYS.unknown)} From what the project reported last, ${esc(timeWords(since, now))}, the board cannot tell how it went.`;
  else if (state === 'going' || state === 'waiting') line = `${markHtml(...SAYS[state])} Since ${esc(at(since, now))}, ${ago(since, now)} ago.`;
  else line = `${markHtml(...SAYS[state])} Since ${esc(timeWords(since, now))}.`;
  return `<p>${line}</p>`;
}

function factsHtml({ release, takes, takesNamed }, now) {
  const facts = [
    release.began && !release.quiet && `began at ${at(release.began, now)}`,
    release.tookMinutes !== null && `took ${release.tookMinutes ? count(release.tookMinutes, 'minute') : 'less than a minute'}`,
    release.quiet && (takesNamed ? `this project says a release takes at most ${count(takes, 'minute')}` : `the project names no time for a release, so the board counts ${count(takes, 'minute')}`),
  ].filter(Boolean);
  return facts.length ? `<p class="muted">${esc(facts.join(' · '))}</p>` : '';
}

/** How the tickets are told: it goes on, it is done, or it did not get there as far as the board knows. */
const alongWords = (release) => (release.quiet || release.state === 'failed' || release.state === 'unknown' ? ['was to go along', 'were to go along'] : release.state === 'done' ? ['went along', 'went along'] : ['goes along', 'go along']);

/**
 * `along`: null when there is no earlier release to count from, `{ failed: true }` when GitHub could not compare, or the
 * answer of `withTickets` for the two commits: { counts: { prs, tickets }, withLines, withoutLines, noTicket, more }.
 */
function ticketsHtml(release, along, ticketLink, fold) {
  if (!along) return '<p>Which tickets went along is not known: the board sees no earlier release that was done.</p>';
  if (along.failed) return '<p class="notice">GitHub could not say which tickets went along.</p>';
  if (along.back) return '<p>It went back to an earlier commit than the last release that was done, so no new ticket goes with it.</p>';
  const [one, many] = alongWords(release);
  const tickets = [...along.withLines, ...along.withoutLines].flatMap((g) => g.tickets).sort((a, b) => a.number - b.number);
  const loose = along.noTicket.length;
  const more = along.more ? ' The first 1000 commits were read; there are more.' : '';
  if (!tickets.length) return `<p>${loose ? `${count(loose, 'pull request')} without a ticket ${loose === 1 ? one : many}.` : `No ticket ${one}.`}${more}</p>`;
  return `<p>${count(tickets.length, 'ticket')} ${tickets.length === 1 ? one : many}${loose ? `, and ${count(loose, 'pull request')} without a ticket` : ''}.${more}</p>${list(tickets.map((t) => `<li>${ticketLink(t)}</li>`), fold)}`;
}

/** The first tickets by name, and the rest in a fold, as for what is in no build. */
function list(lines, { id, open }) {
  const shown = lines.length > FIRST + 1 ? FIRST : lines.length;
  const rest = lines.length - shown;
  return `<ul class="lines">${lines.slice(0, shown).join('')}</ul>${rest ? `<details class="more rest" data-fold-id="${esc(id)}"${open ? ' open' : ''}><summary>and ${count(rest, 'more ticket')}</summary><ul class="lines">${lines.slice(shown).join('')}</ul></details>` : ''}`;
}

/** How many tickets stand by name before the rest is folded. */
const FIRST = 3;

const cell = (title, html) => `<div class="env-cell release"><h3>${title}</h3>${html}</div>`;

/**
 * The block above "Latest build": "This release" while it goes on, "The last release" after that. `report` is what
 * `withReports` put on the environment (`report`, with `along` as for `ticketsHtml`), or null where the project does not
 * report.
 */
export function releaseBlockHtml(report, { now, ticketLink, fold = { id: 'releases/release', open: false } }) {
  if (!report) return '';
  const { release, readAt, error } = report;
  const notRead = error ? `<p class="notice">${readAt ? `GitHub could not say how the release is now. What stands here was read ${esc(timeWords(readAt, now))}.` : 'How the release went could not be read, so it is not known.'}</p>` : '';
  if (!release) return cell('The last release', notRead || '<p class="muted">The project has reported no release here yet.</p>');
  const going = (release.state === 'going' || release.state === 'waiting') && !release.quiet;
  const wrote = release.description ? `<p class="muted">The project wrote: “${esc(release.description)}”</p>` : '';
  const log = safeUrl(release.logUrl) ? `<p><a href="${esc(release.logUrl)}" target="_blank" rel="noopener noreferrer">What the project reported<span class="visually-hidden"> (opens in a new window)</span></a></p>` : '';
  return cell(going ? 'This release' : 'The last release', `${notRead}${stateHtml(release, now)}${wrote}${factsHtml(report, now)}${ticketsHtml(release, report.along, ticketLink, fold)}${log}`);
}

/** What each environment with a release says now, as a short line by name: the page says a changed one quietly (AB-312). */
export const releaseLines = (environments = []) =>
  new Map(environments.filter((e) => e.report?.release).map((e) => {
    const { id, state, quiet } = e.report.release;
    return [e.name, { key: `${id}:${state}:${quiet}`, text: `${e.name}: ${quiet ? 'No word from the project any more' : SAYS[state][1]}.` }];
  }));

/** The sentence next to "Open" after a report that says done; null otherwise, and the card keeps its own sentence. */
export function saysPutHtml(report, now) {
  if (report?.release?.state !== 'done') return null;
  return `The project says it put <code>${esc(short(report.commit))}</code> here, ${esc(timeWords(report.release.since, now))}.`;
}

/** The word of the project on a build in "What was merged". `release` is what `releaseOf` gives for that very build, or null. */
export function buildWordHtml(release, now) {
  if (!release) return '';
  if (release.quiet) return markHtml('later', `No word since ${at(release.lastWord, now)}`);
  if (release.state === 'unknown') return markHtml('later', 'How the release went is not known');
  const [kind, words] = SAYS[release.state];
  return markHtml(kind, `${words}, ${at(release.since, now)}`);
}
