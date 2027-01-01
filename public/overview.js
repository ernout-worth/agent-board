// The overview: what waits for you in every project, on one page. It shows what Home shows under "Waiting for you", and nothing decides here:
// a row takes you to the ticket, the brief or the chat in its own project.
import { laterOf, waitingHeadHtml, waitingOf } from './decision.js';
import { esc } from './markdown.js';
import { pauseButtonHtml, pauseMarkHtml, standsShortHtml, switchIcon, waitWords } from './pause.js';
import { foldsOf, href, ic, SWITCH_NAMES } from './shared.js';
import { laterHtml, waitListHtml, waitRowHtml } from './waiting.js';

/** How many things wait in a project of the overview. A project that could not be read has none to count. */
export const countOf = (p) => (p.error ? 0 : waitingOf(p).length);
/** How many things wait in all of them. */
export const totalOf = (o) => (o?.projects ?? []).reduce((n, p) => n + countOf(p), 0);

/** The words behind "Overview" in the bar: the number, for a screen reader too. Empty when nothing waits or nothing is known yet. */
export const barCount = (o) => {
  const n = totalOf(o);
  return n ? `<span class="bar-count">${n}<span class="visually-hidden"> waiting for you</span></span>` : '';
};

/** A project the board could not read, or not all of: what waits there is not known, so "nothing" may not be said. */
export const unknownIn = (o) => (o?.projects ?? []).filter((p) => p.error || p.problem);
const stop = (t) => String(t).replace(/[.\s]+$/, '');
const nameList = (list) => list.map((p) => esc(p.name)).join(', ');

const projectLink = (p) => `<a href="${esc(href({ project: p.id, view: 'home' }))}">${esc(p.name)}</a>`;
/** What is wrong with the pause, such as why a click on it failed: said here too, where its button is. */
const pauseProblem = (p, tag = 'p') => (p.pause?.paused && p.pause.notice ? `<${tag} class="muted">${esc(p.pause.notice)}</${tag}>` : '');
/** The mark of a pause, what waits because of it, and the button for it, for every project of the overview. */
const pauseHtml = (p) => [pauseMarkHtml(p.pause), p.pause?.paused && waitWords(p.auto) ? `<span class="muted">${waitWords(p.auto)}</span>` : '', standsShortHtml(p.pause?.stands).trim(), pauseButtonHtml(p, `pause-${p.id}`)].filter(Boolean).map((x) => ` ${x}`).join('');

/** What the signs in the tabs say, in words. A switch is changed in the project, not here, and waits during a pause. */
function standsMarks(p) {
  const on = p.pause?.paused ? '' : Object.entries(SWITCH_NAMES).filter(([which]) => p.auto?.[which].on).map(([which, name]) => ` <span class="tag">${switchIcon(which)}${which === 'merge' ? `${name}: ${p.auto.merge.all === true ? 'almost all' : 'ordinary'} tickets` : `${name} on`}</span>`).join('');
  // On pause, those who are finishing their step are counted already.
  const work = p.atWork > 0 && !(p.pause?.paused && p.pause.stands?.kind === 'work') ? ` <span class="tag making">${p.atWork} at work</span>` : '';
  return on + work;
}

/** `o` is the answer of /api/overview: { projects: [{ id, name, cards, briefs, chats, choices, problem } or { id, name, error }] }. */
export function overviewHtml(o) {
  const projects = o?.projects ?? [];
  const total = totalOf(o);
  const unknown = unknownIn(o);
  const blocks = projects.filter((p) => p.error || p.problem || countOf(p) || laterOf(p).length);
  const quiet = projects.filter((p) => !blocks.includes(p));
  const block = (p) => {
    if (p.error) return `<section class="t tone you"><h2>${projectLink(p)}${pauseHtml(p)}</h2>${pauseProblem(p)}<p class="muted">Couldn’t read this project: ${esc(stop(p.error))}. Something may be waiting here.</p></section>`;
    const items = waitingOf(p);
    return `<section class="t tone you${items.length ? ' ask' : ''}"><h2>${projectLink(p)}${standsMarks(p)} <span class="muted">${items.length ? `${items.length} waiting` : p.problem ? 'can’t tell' : 'nothing waiting'}</span>${pauseHtml(p)}</h2>${pauseProblem(p)}${p.problem ? `<p class="muted">Not everything could be read: ${esc(items.length ? p.problem : `${stop(p.problem)}. Something may be waiting here.`)}</p>` : ''}${items.length ? waitListHtml(p, items, { buttons: false }) : ''}${laterHtml(laterOf(p).map((c) => waitRowHtml(p, c, { buttons: false })), items.length, { fold: 'overview/later', project: p.id, open: foldsOf(p)['overview/later'] })}</section>`;
  };
  return `<div class="home overview"><header class="home-head"><div><h1>Overview</h1>${total ? `<h2>${total} waiting for you</h2><p class="muted">In all your projects. Open a row to decide there.</p>` : waitingHeadHtml(0, ic('check'), unknown.length > 0)}${unknown.length ? `<p class="muted">Couldn’t read everything in ${nameList(unknown)}, so something may be waiting there.</p>` : ''}</div></header>
    ${blocks.length ? `<div class="fits"><div class="tiles">${blocks.map(block).join('')}</div></div>` : ''}
    ${quiet.length ? `<div class="quiet-projects muted"><p>Nothing is waiting in:</p><ul class="plain">${quiet.map((p) => `<li>${projectLink(p)}${standsMarks(p)}${pauseHtml(p)}${pauseProblem(p, 'span')}</li>`).join('')}</ul></div>` : ''}</div>`;
}
