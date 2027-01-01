// "Per plan" on Team (AB-134): the numbers of one plan next to what the architect learned from it, and its tickets. Text in,
// text out; the numbers come from src/plan-numbers.mjs, the names from the cards, the look-back from the file of the plan.
// Plans differ in size, so nothing here puts them next to each other. What the board does not know it says, and it never
// shows 0 in its place (docs/design/not-known.md).
import { esc, markdown, safeUrl } from './markdown.js';
import { markHtml } from './marks.js';
import { OUTCOMES, OUTCOME_KEYS } from './outcomes.js';
import { plural } from './report-view.js';
import { screenHeadHtml } from './screen-head.js';
import { href } from './shared.js';
import { whyText } from './team-numbers.js';
import { amount } from './team-tokens.js';
import { timeText } from './waiting-time.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PARTIES = { you: 'you', reviewer: 'the reviewer', coder: 'a coder', ticket: 'another ticket' };
const STEPS = { brief: 'Brief', design: 'Design', plan: 'Plan', build: 'Building', review: 'Review', repair: 'Repair', lookback: 'Look-back' };
/** The parts of a look-back that stand open, by the headings of team/templates/lookback.md. */
const PARTS = ['in short', 'what comes back', 'built twice', 'proposals'];

const dayText = (time) => `${new Date(time).getDate()} ${MONTHS[new Date(time).getMonth()]}`;
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const planHref = (d, slug, item = null) => href({ project: d.id, view: 'plans', item, query: { plan: slug } });
const cardOf = (d, id) => d.cards.find((c) => c.id === id);
const keyOf = (d, id) => cardOf(d, id)?.key ?? (cardOf(d, id)?.number != null ? `#${cardOf(d, id).number}` : id);
const refName = (d, ref) => (typeof ref === 'number' ? d.cards.find((c) => c.number === ref)?.key ?? `#${ref}` : ref);

const ticketLink = (d, plan, id, at) => `<a id="${esc(`plan-${at}-${id}`)}" href="${esc(planHref(d, plan.slug, id))}">${esc(keyOf(d, id))}</a>`;

/** "6 of 11 done", or "8 tickets, 22 December". */
const shortText = (p) => (p.finished ? `${plural(p.total, 'ticket')}${p.mergedAt ? `, ${dayText(p.mergedAt)}` : ''}` : `${p.done} of ${p.total} done`);

function listHtml(d, list, chosen) {
  const group = (name, plans) => (plans.length ? `<div><h2>${name}</h2><ul>${plans.map((p) => `<li><a id="${esc(`pp-pick-${p.slug}`)}" href="${esc(planHref(d, p.slug))}"${p === chosen ? ' aria-current="true"' : ''}><strong>${esc(p.name)}</strong> <span class="muted">${shortText(p)}</span></a></li>`).join('')}</ul></div>` : '');
  return `<nav class="pp-list" aria-label="Plans">${group('Finished', list.filter((p) => p.finished))}${group('Under way', list.filter((p) => !p.finished))}</nav>`;
}

const notMeasured = (why) => `<span class="muted">Not measured: ${why}.</span>`;
const so = (p) => (p.finished ? '' : ' so far');

function waitingSays(d, p) {
  const w = p.waiting;
  if (w.why) return notMeasured(w.why === 'kept' ? 'the board did not keep times yet' : 'the board did not follow these tickets from Ready');
  const [party, ms] = Object.entries(w.parties).sort((a, b) => b[1] - a[1])[0];
  const all = Object.values(w.parties).reduce((n, x) => n + x, 0);
  const top = w.longest;
  const what = !ms ? 'No ticket waited on anyone.' : `Most on ${PARTIES[party]}: ${timeText(ms)} of the ${timeText(all)} of waiting${so(p)}.`;
  const longest = top ? ` Longest: ${ticketLink(d, p, top.id, 'wait')}, ${timeText(top.ms)}.` : '';
  return `${what}${longest}${w.notMeasured ? ` <span class="muted">${plural(w.notMeasured, 'ticket')} ${w.notMeasured === 1 ? 'is' : 'are'} not measured.</span>` : ''}`;
}

/** Rounds and conflicts, unlike the table, count a pull request once. */
const SHARED = ' <span class="muted">A pull request of several tickets counts once here, and for each of them in the table.</span>';

function roundsSays(d, p) {
  const r = p.rounds;
  if (!r) return notMeasured('the board can’t read the kept review rounds');
  if (!r.of) return notMeasured('the board knows no review of these tickets');
  const what = r.rounds ? `${r.atLeast ? 'At least ' : ''}${r.rounds}${so(p)}, in ${plural(r.tickets, 'ticket')}.`
    : r.atLeast ? 'None seen, but the board can’t tell for every ticket.' : `None${so(p)}.`;
  const once = r.shared ? SHARED : '';
  const most = r.most?.rounds > 1 ? ` Most for ${ticketLink(d, p, r.most.id, 'rounds')}: ${r.most.rounds}.` : '';
  return `${what}${most}${r.unreviewed ? ` <span class="muted">${plural(r.unreviewed, 'ticket')} had no review and ${r.unreviewed === 1 ? 'is' : 'are'} not counted.</span>` : ''}${once}`;
}

function conflictsSays(p) {
  const c = p.conflicts;
  if (c.why) return notMeasured(whyText(c.why));
  const lost = c.unread ? ` <span class="muted">The board can’t read what it kept of ${plural(c.unread, 'ticket')}.</span>` : '';
  return `${c.count ? `At least ${c.count}${so(p)}, in ${plural(c.tickets, 'ticket')}.` : `None seen${so(p)}.`}${lost}${c.shared ? SHARED : ''}`;
}

function bugsSays(d, p) {
  const { reports, unread, list } = p.bugs;
  const lost = unread ? ' <span class="muted">A test report can’t be read, so there can be more.</span>' : '';
  const app = ' <span class="muted">A bug report from the app names no plan, so it is not here.</span>';
  if (!reports) return `${notMeasured(unread ? 'the board can’t read a test report' : 'the tester made no report about this plan')}${app}`;
  const one = (bug, i) => {
    const url = bug.url && safeUrl(bug.url);
    const title = esc(bug.title ?? 'A bug without a title');
    if (bug.card && cardOf(d, bug.card)) return `${ticketLink(d, p, bug.card, `bug${i}`)} ${title}`;
    return url ? `<a href="${esc(url)}" rel="noreferrer" target="_blank">${title}</a>` : title;
  };
  return `${list.length ? `${list.length}${so(p)}: ${list.map(one).join(' · ')}.` : `None ${unread ? 'seen' : `found by the tester${so(p)}`}.`}${lost}${app}`;
}

function findingsSays(p) {
  const f = p.findings;
  const left = [f.noReport && `${plural(f.noReport, 'ticket')} had no report`, f.unread && `the board can’t read a report of ${plural(f.unread, 'ticket')}`].filter(Boolean).join(', and ');
  const note = left ? ` <span class="muted">${capital(left)}: not counted.</span>` : '';
  const what = f.points ? `${f.points}${so(p)}, in ${plural(f.tickets, 'ticket')}.` : `None${so(p)}.`;
  // What the architect did with some of the points: a sentence of its own, which says so (AB-356).
  const written = OUTCOME_KEYS.reduce((n, k) => n + (p.outcomes?.[k] ?? 0), 0);
  const became = written ? ` The architect wrote down what became of ${plural(written, 'point')}. ${OUTCOME_KEYS.map((k) => `${OUTCOMES[k]}: ${p.outcomes[k]}.`).join(' ')}` : '';
  // What the architect wrote down of them stands without any report too.
  if (!f.of) return `${notMeasured('the board has no report of these tickets that it can read')}${became}`;
  return `${what}${became}${note}${f.shared ? SHARED : ''}`;
}

const sure = (cell) => (cell.unsure ? 'about ' : cell.atLeast ? 'at least ' : '');
const tokenText = (cell, key = 'fresh') => (cell.measured === false ? 'not measured' : `${sure(cell)}${amount(cell[key], key === 'memory')}`);
const TOKEN_WHY = { gone: 'no session of this plan is left to count', sessions: 'the board found no sessions of Claude on this computer', unread: 'the board can’t read the tokens it counted' };

function tokensSays(p) {
  const t = p.tokens;
  if (t.why) return notMeasured(t.why === 'missing' ? `the board has no numbers of ${plural(t.missing, 'session')} of this project` : TOKEN_WHY[t.why]);
  const row = (name, cell) => `<tr><th scope="row">${name}</th><td>${capital(tokenText(cell))}</td><td>${capital(tokenText(cell, 'memory'))}</td></tr>`;
  const other = t.other.fresh ? row('Building or repair, not split', t.other) : '';
  const look = !t.lookback ? '' : t.lookback.unknown ? ' The look-back is not in it: the board can’t tell which session wrote it.'
    : t.lookback.together ? ` The look-back was written together with ${plural(t.lookback.together, 'other plan')}: its tokens stand here once, and are not divided.` : '';
  const gone = t.total.gone ? ` ${plural(t.total.gone, 'session')} ${t.total.gone === 1 ? 'is' : 'are'} gone.` : '';
  const missed = t.missed ? ` Of ${plural(t.missed, 'finished ticket')} the board has no session.` : '';
  const lacking = [
    t.missing && ` The board has no numbers of ${plural(t.missing, 'session')} of this project, so ${t.missing === 1 ? 'it is' : 'they are'} not in here.`,
    t.unreadSessions && ' The board could not read every session just now, so tokens can be missing here.',
    t.roundsUnread && ' The board can’t read the kept review rounds, so repair can stand under Building.',
  ].filter(Boolean).join('');
  const counting = t.counting ? ' The board is still counting the tokens of this computer.' : '';
  return `${capital(tokenText(t.total))} new${so(p)}.
    <table class="pp-steps"><thead><tr><th scope="col">Step</th><th scope="col">New tokens</th><th scope="col">Also from memory</th></tr></thead><tbody>${t.steps.filter((s) => s.fresh || s.memory || s.atLeast).map((s) => row(STEPS[s.step], s)).join('')}${other}</tbody></table>
    <span class="muted">M is a million. Without the lead, who works on several plans at once.${look}${gone}${missed}${lacking}${counting}</span>`;
}

function numbersHtml(d, p) {
  const rows = [['Waiting', waitingSays(d, p)], ['Repair rounds', roundsSays(d, p)], ['Merge conflicts', conflictsSays(p)], ['Bugs found', bugsSays(d, p)], ['Findings', findingsSays(p)], ['New tokens', tokensSays(p)]];
  return `<section class="pp-numbers" aria-labelledby="plan-numbers"><h3 id="plan-numbers">The numbers</h3><dl>${rows.map(([name, says]) => `<div><dt>${name}</dt><dd>${says}</dd></div>`).join('')}</dl></section>`;
}

/** The "## " parts of a text, each with its heading and its lines. */
function sections(text) {
  const out = [];
  let code = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) code = !code;
    const heading = !code && /^##\s+(.+?)\s*$/.exec(line)?.[1];
    if (heading) out.push({ heading, lines: [] });
    // A heading of the first level ends a part.
    else if (!code && /^#\s/.test(line)) out.push({ heading: '', lines: [] });
    else out.at(-1)?.lines.push(line);
  }
  return out;
}

function learnedHtml(d, p, folds) {
  const text = d.plans.find((x) => x.slug === p.slug)?.lookback;
  const head = '<section class="pp-learned" aria-labelledby="plan-learned"><h3 id="plan-learned">What the architect learned</h3>';
  if (!text?.trim()) return `${head}<p class="muted">${p.finished ? 'The look-back is not written yet.' : 'Follows when the last ticket is merged.'} The architect writes it.</p></section>`;
  const written = d.plans.find((x) => x.slug === p.slug).lookbackAt;
  const date = /^Updated:\s*([^,\r\n]+)/m.exec(text)?.[1].trim() ?? (written ? dayText(written) : null);
  const md = (source) => `<div class="md page">${markdown(source, d.repo, { levels: true })}</div>`;
  const all = sections(text).filter((s) => s.heading);
  const english = all.filter((s) => PARTS.includes(s.heading.toLowerCase()));
  // A look-back in the language of the project has other words, in the order of the template: then its first four parts.
  const open = english.length ? english : all.length >= PARTS.length ? all.slice(0, PARTS.length) : [];
  const parts = open.filter((s) => s.lines.join('').trim());
  const id = `plans/lookback-${p.slug}`;
  const body = !parts.length ? md(text)
    : `${md(parts.map((s) => `## ${s.heading}\n${s.lines.join('\n')}`).join('\n'))}<details class="rest" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>Read the whole look-back</summary>${md(text)}</details>`;
  return `${head}${date ? `<p class="muted">Look-back of ${esc(date)}</p>` : ''}${body}</section>`;
}

const unknown = '<span class="muted">Not measured</span>';
const count = (n) => (n === null ? unknown : n || 'none');

function waitedText(d, waited) {
  if (!waited) return unknown;
  if (!waited.party) return 'none';
  const who = waited.party === 'ticket' ? waited.for.map((ref) => esc(refName(d, ref))).join(' and ') : capital(PARTIES[waited.party]);
  return `${who}, ${timeText(waited.ms)}`;
}

function ticketsHtml(d, p) {
  const spent = (row) => row.tokens?.fresh ?? -1;
  const rows = [...p.rows].sort((a, b) => spent(b) - spent(a));
  const cells = (row) => [
    ['Findings', count(row.findings)],
    ['Repair rounds', row.rounds ? (row.rounds.rounds ? `${row.rounds.atLeast ? 'at least ' : ''}${row.rounds.rounds}` : row.rounds.atLeast ? unknown : 'none') : unknown],
    ['Conflicts', count(row.conflicts)],
    ['Waited longest on', waitedText(d, row.waited)],
    ['New tokens', row.tokens ? capital(tokenText(row.tokens)) : row.shared ? '<span class="muted">In a session with other tickets</span>' : unknown],
  ];
  const tr = (row) => `<tr><th scope="row">${ticketLink(d, p, row.id, 'row')} ${esc(cardOf(d, row.id)?.name ?? '')}</th>${cells(row).map(([label, value]) => `<td data-label="${label}">${value}</td>`).join('')}</tr>`;
  return `<section class="pp-tickets" aria-labelledby="plan-tickets"><h3 id="plan-tickets">The ${plural(p.total, 'ticket')}</h3>
    <table><thead><tr><th scope="col">Ticket</th>${cells(rows[0]).map(([label]) => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows.map(tr).join('')}</tbody></table>
    <p class="muted">The tokens of a session with several tickets, and of work for the plan as a whole, are in the numbers above and in no row.</p></section>`;
}

function planHtml(d, p, folds) {
  const state = p.finished
    ? `${markHtml('holds', 'Finished')} ${p.mergedAt ? `${dayText(p.mergedAt)}. ` : ''}${plural(p.total, 'ticket')}${p.from && p.mergedAt ? `, from ${dayText(p.from)} to ${dayText(p.mergedAt)}` : ''}.`
    : `${markHtml('making', 'Under way')} ${p.done} of ${p.total} tickets done. These are the numbers so far.`;
  return `<article class="pp-plan" aria-labelledby="plan-name"><h2 id="plan-name" tabindex="-1">${esc(p.name)}</h2>
    <p>${state} <a id="plan-open" href="${esc(href({ project: d.id, view: 'home' }))}" data-want-spot="${esc(`home-plan-${p.slug}`)}" data-home-worse="${esc(`home/plan-${p.slug}`)}">Open the plan</a></p>
    <div class="pp-both">${numbersHtml(d, p)}${learnedHtml(d, p, folds)}</div>${ticketsHtml(d, p)}</article>`;
}

/** The screen. `d` is the project; `d.numbers.plans` is what `planNumbers` gave. `r.query.plan` names the plan that is chosen. */
export function plansHtml(d, r, { folds = {} } = {}) {
  const page = (inner) => `<div class="pp-page">${screenHeadHtml('plans', d)}${inner}</div>`;
  const list = d.numbers?.plans;
  if (!list) return page(d.repo ? '<p>Not known. GitHub has not been read yet, so there are no numbers.</p>' : '<p>This project has no repository on GitHub, so the board sees no plans with tickets.</p>');
  if (!list.length) return page('<p><strong>No plan to show yet</strong></p><p>A plan stands here once the brief of it has an epic on GitHub with a ticket.</p>');
  const chosen = list.find((p) => p.slug === r.query?.plan) ?? list[0];
  return page(`${listHtml(d, list, chosen)}${planHtml(d, chosen, folds)}`);
}
