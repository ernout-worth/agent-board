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

const WHO = { daily: 'the daily moment', you: 'you', lead: 'the lead' };
/** "Asked at 07:00 by the daily moment", with the moment it stands for when the board was not running then. */
function askedWords(ask, now) {
  const late = ask.late ? ` of ${clock(ask.moment)}: the board was not running then` : '';
  return `Asked ${dayOf(now) === dayOf(ask.at) ? 'at ' : ''}${timeWords(ask.at, now).replace(/^today at /, '')} by ${WHO[ask.by]}${late}`;
}
const leadSays = (text) => (text ? ` The lead: “${esc(text)}”` : '');

function factsHtml({ release, takes, takesNamed }, now, asked) {
  const facts = [
    asked,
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

/** The tickets an ask wrote down, told as those of a release. Null: there was no earlier release to count from. */
function askedTicketsHtml(tickets, state, ticketLink, fold) {
  if (!tickets) return '';
  return ticketsHtml({ state }, { withLines: [{ tickets }], withoutLines: [], noTicket: [], more: false }, ticketLink, fold);
}

/** An ask the project said nothing about (yet): asked, not begun, merged without reports, or withdrawn. */
function askHtml({ record, progress, reports }, { report, notRead, now, ticketLink, fold }) {
  const { stage } = progress;
  // An ask the board can’t prove (AB-315): nothing it says is shown.
  if (stage === 'unproven') return cell('This release', `${notRead}<p>${markHtml('later', 'Ask again')}</p><p>A release is written down here that the board can’t tell it asked itself, so nobody acts on it. It has to be asked again.</p>`);
  const who = `${askedWords(record, now)}`;
  let kind = ['turn', 'Asked'];
  let text = `${esc(who)}${record.reason ? `: “${esc(record.reason)}”` : ''}.${record.note ? leadSays(record.note) : record.by === 'lead' ? '' : ' The lead picks it up.'}`;
  let when = reports ? 'Not begun yet' : 'This project does not report how far a release is, so the next thing you see here is that it was merged.';
  if (stage === 'not-begun') {
    kind = ['later', 'Asked, not begun'];
    const since = reports ? '' : ', and no build was merged since';
    text = `${esc(who)}, ${ago(record.at, now)} ago${since}.${record.note ? leadSays(record.note) : reports ? ' The lead has not said why. Is a session of the lead open?' : ''}`;
    when = reports ? 'The board has heard nothing from the project yet' : 'This project does not report how far a release is';
  } else if (stage === 'merged') {
    kind = ['holds', 'Merged'];
    const merged = timeWords(progress.row.at, now);
    text = `${esc(merged[0].toUpperCase() + merged.slice(1))}. Whether it is there, the board does not know: this project does not report that.`;
    when = who;
  } else if (stage === 'withdrawn') {
    kind = ['later', 'Withdrawn'];
    text = 'The switch was turned off before it began, so the ask was withdrawn.';
    when = who;
  }
  // Not read: that the project said nothing is then not known either.
  if (report?.error && (stage === 'asked' || stage === 'not-begun')) {
    kind = ['later', 'Asked'];
    text = `${esc(who)}.${record.note ? leadSays(record.note) : ''}`;
    when = 'Whether it has begun, the board does not know';
  }
  const tickets = stage === 'withdrawn' ? '' : askedTicketsHtml(record.tickets, stage === 'merged' ? 'done' : 'going', ticketLink, fold);
  const title = stage === 'merged' || stage === 'withdrawn' ? 'The last release' : 'This release';
  return cell(title, `${notRead}<p>${markHtml(...kind)}</p><p>${text}</p><p class="muted">${esc(when)}</p>${tickets}`);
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
export function releaseBlockHtml(report, { now, ticketLink, fold = { id: 'releases/release', open: false }, ask = null }) {
  // `ask`, where the board asks releases (AB-314): { record, progress, reports }, of `standingOf`.
  const { release, readAt, error } = report ?? {};
  const notRead = error ? `<p class="notice">${readAt ? `GitHub could not say how the release is now. What stands here was read ${esc(timeWords(readAt, now))}.` : 'How the release went could not be read, so it is not known.'}</p>` : '';
  if (ask?.record && ['asked', 'not-begun', 'merged', 'withdrawn', 'unproven'].includes(ask.progress.stage)) return askHtml(ask, { report, notRead, now, ticketLink, fold });
  if (!report) return '';
  if (!release) return cell('The last release', notRead || '<p class="muted">The project has reported no release here yet.</p>');
  const going = (release.state === 'going' || release.state === 'waiting') && !release.quiet;
  const wrote = release.description ? `<p class="muted">The project wrote: “${esc(release.description)}”</p>` : '';
  const log = safeUrl(release.logUrl) ? `<p><a href="${esc(release.logUrl)}" target="_blank" rel="noopener noreferrer">What the project reported<span class="visually-hidden"> (opens in a new window)</span></a></p>` : '';
  // The release that was asked for is the first one after the ask: any other one was started outside the board.
  const its = ask && ask.progress.release?.databaseId === release.id ? ask.record : null;
  const asked = ask && (its ? askedWords(its, now) : 'Not asked by the board');
  return cell(going ? 'This release' : 'The last release', `${notRead}${stateHtml(release, now)}${its?.note ? `<p>${leadSays(its.note).trim()}</p>` : ''}${wrote}${factsHtml(report, now, asked)}${ticketsHtml(release, report.along, ticketLink, fold)}${log}`);
}

/** What is said of an ask that the project reported nothing of yet (AB-314). */
const ASK_SAYS = { asked: 'Asked', 'not-begun': 'Asked, not begun', merged: 'Merged', unproven: 'Has to be asked again' };

/** What each environment says now of its release, as a short line by name: the page says a changed one quietly (AB-312). */
export const releaseLines = (environments = []) =>
  new Map(environments.flatMap((e) => {
    const stage = e.ask?.record && e.ask.progress.stage;
    if (ASK_SAYS[stage]) return [[e.name, { key: `ask:${e.ask.record.n}:${stage}`, text: `${e.name}: ${ASK_SAYS[stage]}.` }]];
    if (!e.report?.release) return [];
    const { id, state, quiet } = e.report.release;
    return [[e.name, { key: `${id}:${state}:${quiet}`, text: `${e.name}: ${quiet ? 'No word from the project any more' : SAYS[state][1]}.` }]];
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

/** The next daily moment in words: today or tomorrow. */
const momentWords = (next, now) => `${dayOf(next) === dayOf(now) ? 'today' : 'tomorrow'} at ${clock(next)}`;

/** The id of one part of the block "By itself" of an environment. A name can have a space, and an id can't. */
export const partId = (env, part) => `rs-${encodeURIComponent(env)}-${part}`;

/** Why nothing went at a daily moment, for a card that no longer holds by that reason. */
const WENT_WHY = {
  busy: 'a release was asked or going on then',
  nothing: 'there was nothing new then',
  fails: 'the tests of the main branch failed then',
  running: 'the tests of the main branch were not done then',
  'tests-unknown': 'GitHub could not say then whether the tests pass',
  'news-unknown': 'what was new could not be read then',
  stands: 'the release before had not got through then',
  clock: 'the clock of this computer stood wrong then',
};

/** Why nothing is asked, or what comes next: the words in the block "By itself", with what came of today’s moment. */
function holdWords(view, now) {
  const { hold, moment, stands, again } = view;
  const words = nowWords(view, now);
  if (moment?.result !== 'held' || dayOf(now) !== dayOf(moment.moment) || !WENT_WHY[moment.why]) return words;
  // Some of the words of now name the moment themselves.
  const named = (moment.why === hold && ['nothing', 'fails', 'tests-unknown', 'news-unknown'].includes(hold))
    || (moment.why === 'stands' && !hold && !again && stands && stands !== 'quiet');
  return named ? words : `Nothing went today at ${clock(moment.moment)}, because ${WENT_WHY[moment.why]}. ${words}`.trim();
}

function nowWords({ hold, at, next, reports, moment, checksUrl, stands, again, waits, noted }, now) {
  const today = moment && moment.result !== 'asked' && dayOf(now) === dayOf(moment.moment);
  const went = today && moment.result === 'held' && moment.why === hold ? `Nothing went today at ${clock(moment.moment)}` : null;
  const then = next ? ` Next try: ${momentWords(next, now)}.` : '';
  // A moment that is still waited for goes by its time, which can be the day after it.
  const looks = moment?.result === 'waiting' && now < Date.parse(moment.until) ? ` The board looks again until ${clock(moment.until)}.` : then;
  if (hold === 'paused') return `On pause: nothing is asked, also not at ${esc(at)}. It goes on at the first daily moment after Play.`;
  // The lead wrote why it does not go: “done” alone would not be true.
  if (hold === 'busy' && noted) return `One release at a time, and this one does not go yet. What the lead wrote above has to be solved first: the button comes back when this release is ${reports ? 'done' : 'merged'}. Turning the switch off withdraws the ask.`;
  if (hold === 'busy') return `One release at a time. The button comes back when this one is ${reports ? 'done' : 'merged'}.`;
  if (hold === 'nothing') return `Nothing new since the last release${went ? `, so ${went[0].toLowerCase()}${went.slice(1)}` : ''}.${next ? ` Next: ${momentWords(next, now)}.` : ''}`;
  if (hold === 'fails') {
    const link = safeUrl(checksUrl) ? ` <a href="${esc(checksUrl)}" target="_blank" rel="noopener noreferrer">See the tests<span class="visually-hidden"> (opens in a new window)</span></a>` : '';
    return `${markHtml('open', 'Tests fail')} ${went ? `${went}, because the tests of the main branch fail.` : 'The tests of the main branch fail.'}${looks} The button comes back as soon as they pass.${link}`;
  }
  if (hold === 'running') return `${markHtml('later', 'Tests still running')} The tests of the main branch are not done yet.${looks} The button comes back as soon as they pass.`;
  if (hold === 'tests-unknown') return `${markHtml('later', 'Tests not known')} ${went ? `${went}: GitHub could not say whether the tests pass.` : 'GitHub could not say whether the tests pass.'}${looks} The button comes back as soon as it is known.`;
  if (hold === 'news-unknown') return `${markHtml('later', 'Not known')} What is new could not be read from GitHub${went ? `, so ${went[0].toLowerCase()}${went.slice(1)}` : ''}.${looks} The button comes back as soon as it is known.`;
  if (again) return reports ? 'This one has not begun, so you can ask again.' : 'Nothing more is asked by itself until this one is merged. You can ask again.';
  if (stands === 'quiet') return `${markHtml('later', 'Stands still')} The board waits for word from the project. “Release now” asks again.`;
  if (stands) {
    const because = today && moment.why === 'stands' ? `Nothing went today at ${clock(moment.moment)}, because the last release ${stands === 'failed' ? 'failed' : 'ended in a way that is not known'}. It waits for your click on “Release now”, or for a release that is done.` : 'No daily moment until you click “Release now” or a release is done.';
    return `${markHtml('later', 'Stands still')} ${because}`;
  }
  const many = waits ? ` ${count(waits, 'ticket')} ${waits === 1 ? 'waits' : 'wait'} now.` : '';
  return next ? `Next: ${momentWords(next, now)}, with what is new by then.${many}` : '';
}

/**
 * What the block "By itself" says under a switch that is on, with the quiet button "Release now" (AB-314). `view` is
 * { hold, at, next, reports, checks, checksUrl, moment, stands, again, waits, notice }: `hold` is what `holdOf` says for your
 * click, `noted` that the lead wrote why the asked one does not go, `warn` what the lead said the next release changes,
 * `moment` what came of the last daily moment, `notice` why the file of asks can't be read, `unwritten` that the
 * last try could not be written down. The server decides
 * again at the click.
 */
export function releaseNowHtml(name, view, { now, busy = false }) {
  const id = partId(name, 'why');
  const words = view.notice ? '' : holdWords(view, now);
  const why = view.notice ? `<p class="notice" id="${esc(id)}" role="alert">${esc(view.notice)}</p>` : words ? `<p id="${esc(id)}">${words}</p>` : '';
  const none = view.checks === 'none' ? '<p class="muted">GitHub runs no tests on the main branch. The project’s own checks decide.</p>' : '';
  const held = Boolean(view.notice || view.hold);
  const skipped = view.moment?.why === 'no-record' && now - Date.parse(view.moment.moment) < 86_400_000 ? `<p class="muted">The board has no record of the daily moment of ${esc(timeWords(view.moment.moment, now))}, so it asked nothing then.</p>` : '';
  const attrs = `${held || busy ? ' disabled' : ''}${held && why ? ` aria-describedby="${esc(id)}"` : ''}`;
  const unsaved = view.unwritten ? `<p class="notice" role="alert">${esc(view.unwritten)}</p>` : '';
  const warn = view.warn ? `<p>${markHtml('later', 'Test data may change')} The lead: “${esc(view.warn)}”</p>` : '';
  const notes = view.unreadNotes ? `<p class="notice">${esc(view.unreadNotes)}</p>` : '';
  return `${warn}${notes}${unsaved}${why}${skipped}${none}<p><button type="button" class="quiet" id="${esc(partId(name, 'release'))}" data-rs="release" data-env="${esc(name)}"${attrs}>Release now</button></p>`;
}
