// The tab Prototype: how you work with it, how you start it, and its stories with how far each one is in the product.
// Text in, text out. The board starts and stops nothing: a command is only copied.
import { esc } from './markdown.js';
import { markHtml, partTagHtml } from './marks.js';
import { screenHeadHtml } from './screen-head.js';
import { href, refTo, sayHtml } from './shared.js';

const EXPLAINED = 'Work on the prototype without pull requests, tests or rules, so you can try things fast. Happy with it? Bring it over to your product. From there the team’s normal steps apply: tickets, tests and a review.';
const STATES = { built: ['holds', 'Built'], board: ['making', 'On the board'], todo: ['later', 'Not brought over'] };

const notice = (text) => `<p class="notice" role="alert">${esc(text)}</p>`;
const stateMark = (state) => markHtml(...(Object.hasOwn(STATES, state) ? STATES[state] : ['later', 'Not known']));
const day = (at) => {
  const t = Date.parse(at);
  return t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

/** A block that opens and closes with Enter and Space, and is remembered like the lanes of the board. */
const foldHtml = (folds, id, summary, html, cls = '') => `<details class="more rest${cls}" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>${summary}</summary>${html}</details>`;

function ticketHtml(d, t) {
  const card = d.cards?.find((c) => c.number === t.number);
  const name = `<span class="key">${esc(t.key ?? `#${t.number}`)}</span> ${esc(t.name)}`;
  const link = card ? `<a href="${esc(href({ project: d.id, view: 'prototype', item: card.id }))}">${name}</a>` : `<a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${name}</a>`;
  return `<li>${link} <span class="muted">${t.open ? 'open' : 'done'}</span></li>`;
}

function storyHtml(d, s, folds) {
  const summary = `<span class="ref">${esc(s.id)}</span> <span class="name">${esc(s.title)}</span> ${stateMark(s.state)}`;
  const body = `<ul>${s.does.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
    <p>Where you find it: ${esc(s.where)}</p>
    ${s.files.length ? `<p>Files: ${s.files.map((f) => `<code>${esc(f)}</code>`).join(', ')}</p>` : ''}
    ${s.part ? `<p>Part: ${partTagHtml(s.part)}</p>` : ''}
    ${s.missing ? `<p>Still missing: ${esc(s.missing)}</p>` : ''}
    ${s.seen ? `<p>The architect saw it in the product: ${esc(s.seen)}</p>` : ''}
    ${s.tickets.length ? `<p>Tickets</p><ul>${s.tickets.map((t) => ticketHtml(d, t)).join('')}</ul>` : ''}`;
  return `<li>${foldHtml(folds, `prototype/${s.id}`, summary, body)}</li>`;
}

const storiesList = (d, list, folds) => `<ul class="stories">${list.map((s) => storyHtml(d, s, folds)).join('')}</ul>`;

function startHtml(view) {
  const { start, dir } = view;
  const where = dir ? `<p class="muted">Paste these in the folder of the project: <code>${esc(dir)}</code></p>` : '';
  const steps = start.steps.map((s) => `<li><p>${esc(s.text)}</p>${s.command ? sayHtml(s.command) : ''}</li>`).join('');
  return `<section class="epic"><h2>How you start it</h2>${where}<ol>${steps}</ol>${start.note ? `<p class="muted">${esc(start.note)}</p>` : ''}</section>`;
}

/** `folds`: what was open before, as `foldsOf` gives it. */
export function prototypeHtml(d, r, folds = {}) {
  const top = `${screenHeadHtml('prototype', d)}<p>${EXPLAINED}</p>`;
  const view = d.prototypeView;
  if (!view) return `${top}<p class="muted">Reading the stories…</p>`;
  const missing = view.there ? '' : notice(`The folder of the prototype, “${view.folder}”, is not on this computer.`);
  const note = view.note ? notice(view.note) : '';
  if (!view.epics) {
    const ask = view.note ? '' : `<p>There are no stories yet. The architect writes them. Ask the lead:</p>${sayHtml(`/team ${refTo(d)} write the stories of the prototype`)}`;
    return `${top}${missing}${note}${ask}`;
  }
  const unread = view.unread ? notice('The board could not read GitHub, so it does not know what is built.') : '';
  const commit = view.commit ? ` on commit <code>${esc(view.commit.slice(0, 7))}</code>` : '';
  const count = view.unread ? '' : `<p><strong>${view.built} of ${view.total} stories built</strong></p>`;
  const epics = view.epics.map((e) => {
    const n = e.built === null ? '' : ` <span class="muted">${e.built} of ${e.total} built</span>`;
    return `<section class="epic">${foldHtml(folds, `prototype/epic:${e.name}`, `<strong>${esc(e.name)}</strong>${n}`, `<p>${esc(e.about)}</p>${storiesList(d, e.stories, folds)}`)}</section>`;
  }).join('');
  const gone = view.gone.length ? `<section class="epic">${foldHtml(folds, 'prototype/gone', 'No longer in the prototype', storiesList(d, view.gone, folds))}</section>` : '';
  const unseen = view.unseen ? `<section class="epic"><h2>What the architect could not see</h2><p>${esc(view.unseen)}</p></section>` : '';
  return `${top}${missing}${note}${unread}${count}<p class="muted">Stories written ${esc(day(view.createdAt))}${commit}.</p>${startHtml(view)}${epics}${gone}${unseen}`;
}
