// The tab Prototype: how you work with it, its stories with how far each one is in the product, and how you open it.
// Text in, text out. The board starts and stops nothing: a command is only copied.
import { esc } from './markdown.js';
import { markHtml, partTagHtml } from './marks.js';
import { choiceFor, inChoice, mapWithModules, partFilterHtml, WHOLE } from './parts.js';
import { askedHtml, askHtml, notAskedHtml, stripHtml } from './prototype-pick.js';
import { screenHeadHtml } from './screen-head.js';
import { ago, href, refTo, sayHtml } from './shared.js';

/** Which stories are asked for, per project, as long as the page is: 'all', 'todo', 'plan', 'board' or 'built'. */
export const storyShown = new Map();

/** With more stories than this every epic starts closed. */
export const OPEN_UP_TO = 60;

const STATES = {
  todo: { kind: 'later', name: 'Not brought over', bar: 'b-todo' },
  plan: { kind: 'making', name: 'In a plan', bar: 'b-todo' },
  board: { kind: 'making', name: 'On the board', bar: 'b-busy' },
  built: { kind: 'holds', name: 'Built', bar: 'b-done' },
};
const SHOWS = [['all', 'All'], ['todo', 'Not brought over'], ['plan', 'In a plan'], ['board', 'On the board'], ['built', 'Built']];

const stateMark = (state) => (Object.hasOwn(STATES, state) ? markHtml(STATES[state].kind, STATES[state].name) : markHtml('later', 'Not known'));
const notice = (head, html) => `<p class="notice" role="alert"><strong>${head}</strong> ${html}</p>`;
const day = (at) => {
  const t = Date.parse(at);
  return t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
const inState = (list, state) => list.filter((s) => s.state === state).length;
const shortDay = (at) => {
  const t = Date.parse(at);
  return t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
};
// In the bar a story in a plan is still one that is not brought over.
const barHtml = (list) => `<span class="pt-bar" aria-hidden="true">${['built', 'board', 'todo'].map((s) => {
  const n = inState(list, s) + (s === 'todo' ? inState(list, 'plan') : 0);
  return n ? `<i class="${STATES[s].bar}" style="flex:${n}"></i>` : '';
}).join('')}</span>`;

/**
 * How far the product is with the prototype, for the tab and for Home: one count, so the two can never differ.
 * `{ why }` when the board does not know it, `{ none: [words, more] }` when there is no story to count, else the number.
 * A share is rounded down, so 100% means that all of it is built.
 */
export function farOf(view) {
  const unwritten = { none: ['No stories yet', 'The architect still has to write them'] };
  if (!view.epics) return view.note ? { why: view.note } : unwritten;
  // A broken file of stories is named before GitHub: that one you can have repaired.
  if (view.unread) return { why: view.note ?? 'The board could not read GitHub' };
  if (!view.total && view.leftOut) return { none: ['Every story is left out', 'So there is nothing to count'] };
  if (!view.total) return view.gone.length ? { none: ['No story is in the prototype any more', 'So there is nothing to count'] } : unwritten;
  const share = Math.floor((view.built * 100) / view.total);
  return {
    percent: view.built && !share ? 'Less than 1%' : `${share}%`,
    count: `${view.built} of ${view.total} stories built`,
    older: view.asOf ? `As it was ${ago(view.asOf)}, when the board last read GitHub` : null,
  };
}

/** Whether the board saw that files of the prototype changed since the stories were written (AB-117). */
const changed = (view) => Boolean(view.change?.compared && view.change.files.length);

/**
 * The line of the prototype on Home, or '' for a project without one. It stands by itself, so it goes along wherever
 * it is put. `above` draws the rule under it that sets it apart from what follows.
 */
export function prototypeLineHtml(d, { above = false } = {}) {
  const view = d.prototypeView;
  if (!view) return '';
  const far = farOf(view);
  const under = (text) => `<span class="muted">${esc(text)}</span>`;
  let body;
  if (far.why) body = `<span>How far it is, is not known</span>${under(far.why)}`;
  else if (far.none) body = `<span>${far.none[0]}</span>${under(far.none[1])}`;
  else {
    body = `${barHtml(view.epics.flatMap((e) => e.stories))}<span>${far.percent}, ${far.count}</span>${view.note ? under('The newest version of the stories can’t be read') : ''}${far.older ? under(far.older) : ''}`;
  }
  if (view.leftOut) body += under(`${view.leftOut} left out`);
  // Grey: a prototype changes often, and nothing waits for the user.
  if (changed(view)) body += under('The prototype changed since the stories were written');
  const rule = above ? ';padding-bottom:1rem;border-bottom:1px solid var(--line)' : '';
  return `<a class="pt-total" style="color:inherit;text-decoration:none${rule}" href="${esc(href({ project: d.id, view: 'prototype' }))}"><strong>Prototype</strong>${body}</a>`;
}

const HOW = `<section class="pt-how" aria-label="How working with a prototype goes"><div><h2>In the prototype</h2><p>You try things fast: no pull requests, no tests, no rules.</p></div><div class="to"><b aria-hidden="true">→</b><span>Happy with it?<br> Bring it over</span></div><div><h2>In your product</h2><p>It is built again by the rules of the project: a plan you approve, tickets, tests and a review.</p></div></section>`;

function ticketHtml(d, t) {
  const card = d.cards?.find((c) => c.number === t.number);
  const name = `<span class="key">${esc(t.key ?? `#${t.number}`)}</span> ${esc(t.name)}`;
  const link = card ? `<a href="${esc(href({ project: d.id, view: 'prototype', item: card.id }))}">${name}</a>` : `<a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${name}</a>`;
  const title = card && d.columns?.find((c) => c.id === card.column)?.title;
  return `<li>${link} ${title ? `<span class="tag state-${esc(card.column)}">${esc(title)}</span>` : `<span class="muted">${t.open ? 'open' : 'done'}</span>`}</li>`;
}

/** What the product has of a story, under where you find it. */
function productHtml(d, s) {
  if (s.state === null) return '<p>Not known: the board could not read the tickets.</p>';
  const all = s.tickets.length === 2 ? 'both tickets are' : s.tickets.length > 2 ? `all ${s.tickets.length} tickets are` : 'the ticket is';
  const lines = [
    s.tickets.length ? `<ul class="pt-tix">${s.tickets.map((t) => ticketHtml(d, t)).join('')}</ul>` : '',
    s.changeTickets?.length ? `<p class="muted">For the change:</p><ul class="pt-tix">${s.changeTickets.map((t) => ticketHtml(d, t)).join('')}</ul>` : '',
    s.state === 'board' && s.tickets.length ? `<p class="muted">Built when ${all} done.</p>` : '',
    s.missing ? `<p>Still missing: ${esc(s.missing)}</p>` : '',
    s.seen ? `<p>The architect saw it in the product: ${esc(s.seen)}</p>` : '',
    s.state === 'built' && !s.seen && !s.tickets.length ? '<p>The architect saw it in the product, and didn’t say where.</p>' : '',
  ].join('');
  // A plan changes nothing in what the product has already.
  if (s.state === 'plan') return `${lines}<p>${lines ? 'You' : 'Nothing yet. You'} asked for a plan${shortDay(s.plan.at) ? ` on ${shortDay(s.plan.at)}` : ''}, and the architect is writing it.</p>`;
  return lines || '<p class="muted">Nothing yet.</p>';
}

/** The tick box of a story that can go in a plan, or an empty place so the titles stay under each other. */
const choosable = (s, pick) => s.state === 'todo' || Boolean(pick?.changes && s.change && !s.gone);
const tickHtml = (s, pick) => (pick?.ticks && choosable(s, pick)
  ? `<label class="pt-tick"><input type="checkbox" id="pt-tick-${esc(s.id)}" data-pt-tick="${esc(s.id)}" aria-label="${esc(`${s.id} ${s.title}`)}"${pick.ticks.has(s.id) ? ' checked' : ''}></label>`
  : '<span></span>');

/** Why a "Leave out" or "Bring back" was refused, where you clicked: the keyboard can go to it. */
const failedHtml = (failed) => `<p id="pt-failed" tabindex="-1" role="alert"><strong>${failed.keep ? 'Not kept.' : failed.change ? 'Not chosen.' : failed.back ? 'Not brought back.' : 'Not left out.'}</strong> ${esc(failed.text)}</p>`;

/** "Leave out", in an open story that is not brought over and where nothing is on the way. */
const leaveHtml = (s, pick) => `<div class="wide"><h4>Not for your product?</h4><p><button type="button" class="quiet" id="pt-leave-${esc(s.id)}" data-pt-leave="${esc(s.id)}"${pick.busy ? ' disabled' : ''}>Leave out</button></p><p class="muted">It then no longer counts. You can bring it back.</p>${pick.failed?.id === s.id ? failedHtml(pick.failed) : ''}</div>`;

/** `pick`: what the user chose on the page, or null where nothing can be chosen (a story that is gone, no GitHub). */
function storyHtml(d, s, folds, gone = false, marked = [], pick = null, failed = null) {
  const leaves = pick && !gone && s.state === 'todo';
  // The story moved on, so the button is gone: the reason stays with the story.
  const why = !leaves && !(pick?.changes && (s.change || s.keptAt)) && failed?.id === s.id ? `<div class="wide">${failedHtml(failed)}</div>` : '';
  const id = `prototype/${s.id}`;
  const went = [s.since && day(s.since) ? `The architect no longer found it on ${day(s.since)}` : '', s.state === 'built' ? 'The product still does it' : ''].filter(Boolean).join('. ');
  const changed = lastChanges(s);
  const updated = changed.text ? `The architect updated the description${onDay(changed.text.at) ? ` ${onDay(changed.text.at)}` : ''}` : '';
  const piece = (s.state === 'todo' || s.state === 'plan') && s.missing ? 'The product has a piece of this already' : '';
  const sub = [gone ? went : piece, changeSub(s), updated].filter(Boolean).join('. ');
  const keys = s.state === 'plan' ? shortDay(s.plan.at) : s.tickets.map((t) => t.key ?? `#${t.number}`).join(', ');
  const files = s.files.length ? `<details><summary>${s.files.length === 1 ? '1 file' : `${s.files.length} files`}</summary><ul class="plain">${s.files.map((f) => `<li><code>${esc(f)}</code></li>`).join('')}</ul></details>` : '';
  return `<li class="pt-story">${gone ? '<span></span>' : tickHtml(s, pick)}<details data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary${s.change ? ` id="pt-story-${esc(s.id)}"` : ''}><span class="ref">${esc(s.id)}</span><span><span class="name">${esc(s.title)}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</span><span class="pt-end">${keys ? `<span class="ref">${esc(keys)}</span>` : ''}${stateMark(s.state)}${changeMark(s)}${marked.includes(s.id) ? markHtml('later', 'May have changed') : ''}</span><span class="chev" aria-hidden="true"></span></summary><div class="pt-more">${s.change ? s.change.lines.map((does) => changedHtml({ does })).join('') : changedHtml(changed)}${chooseHtml(s, pick)}
    <div><h3>What the prototype does</h3><ul>${s.does.map((line) => `<li>${esc(line)}</li>`).join('')}</ul></div>
    <div><h3>Where you find it in the prototype</h3><p class="path">${esc(s.where)}</p>${files}<h4>In the product</h4>${productHtml(d, s)}${s.part ? `<p><span class="muted">Part</span> ${partTagHtml(s.part)}</p>` : ''}</div>${leaves ? leaveHtml(s, pick) : ''}${why}
  </div></details></li>`;
}

const storiesList = (d, list, folds, gone, marked, pick, more = '', failed = null) => `<ul class="pt-stories">${list.map((s) => storyHtml(d, s, folds, gone, marked, pick, failed)).join('')}${more}</ul>`;

/** "today" or "on 4 Mar", or '' for a day that is not known. */
const onDay = (at) => (at && new Date(at).toDateString() === new Date().toDateString() ? 'today' : shortDay(at) ? `on ${shortDay(at)}` : '');

/** The newest line of "changes" of each kind: what the prototype does else, and a newer one about the description only. */
function lastChanges(s) {
  const does = s.changes?.findLast((c) => c.kind === 'prototype');
  const last = s.changes?.at(-1);
  return { does, text: last?.kind === 'text' ? last : null };
}

/** The mark of a change the user chooses about, or has chosen to have made. */
const changeMark = (s) => (s.change ? markHtml('you', s.gone ? 'Gone from the prototype' : 'Changed in the prototype') : s.changing ? markHtml('later', 'Change in a plan') : '');

/** The line under the title of a story about its change. */
function changeSub(s) {
  if (s.change && s.gone) return 'Open it to choose: take it out of the product too, or keep it';
  if (s.changing) return `You chose ${onDay(s.changing.at)} that the product changes too. The architect writes a plan for it`;
  if (s.keptAt) return `The product differs on purpose. You chose that ${onDay(s.keptAt)}`;
  if (!s.outdated) return '';
  const keys = s.tickets.filter((t) => s.outdated.includes(t.number)).map((t) => t.key ?? `#${t.number}`);
  return `The prototype changed after the ticket was written. ${esc(both(keys))} ${keys.length === 1 ? 'is' : 'are'} about how it was`;
}

/** What the board knows about a built story and the change: never more than the dates of its tickets say. */
function builtWay(lines) {
  const later = lines.at(-1)?.laterTickets;
  if (later) return `${esc(both(later))} built it, and ${later.length === 1 ? 'that ticket was' : 'those tickets were'} written after this change. Look whether it is in.`;
  return lines[0]?.oldWay ? 'It was built the old way.' : 'It was built, and the board doesn’t know if this change is in.';
}

/**
 * The question about a changed story, and its buttons. The buttons are there only where the page can save the answer
 * (`pick.changes`), and "Yes, make the plan" stands in their place after the first click.
 */
function chooseHtml(s, pick) {
  if (!s.change && !s.keptAt) return '';
  const id = esc(s.id);
  const off = pick?.busy ? ' disabled' : '';
  const button = (data, text, quiet = true) => `<button type="button"${quiet ? ' class="quiet"' : ''} id="pt-${data}-${id}" data-pt-${data}="${id}"${off}>${text}</button>`;
  const failed = pick?.failed?.id === s.id ? failedHtml(pick.failed) : '';
  let head;
  let buttons;
  if (s.keptAt) {
    head = `<p>The product differs here on purpose. You chose that ${onDay(s.keptAt)}. If the prototype changes here again, the board asks again.</p>`;
    buttons = button('change', 'Change it after all');
  } else {
    const since = onDay(s.change.at);
    head = `<p><strong>${s.gone ? 'Should this go out of the product too?' : 'Should the product change too?'}</strong> ${s.gone ? `The prototype no longer has it${since ? ` since ${since.replace(/^on /, '')}` : ''}.` : builtWay(s.change.lines)}</p><p class="muted">If it ${s.gone ? 'goes' : 'changes'}, the architect writes a plan first, and you say yes to that.</p>`;
    buttons = `${button('change', s.gone ? 'Take it out of the product' : 'Change the product too', false)} ${button('keep', s.gone ? 'Keep it in the product' : 'Keep the product as it is')}`;
  }
  if (pick?.confirm === s.id) {
    head = `<p><strong>Make a plan for this change?</strong> ${id} ${esc(s.title)}</p><p class="muted">The architect writes a plan with tickets. You read that plan and say yes to it first. Until then the product stays as it is.</p>`;
    buttons = `${button('change-yes', 'Yes, make the plan', false)} ${button('change-no', 'Cancel')}`;
  }
  return `<div class="wide pt-choose">${head}${pick?.changes ? `<p>${buttons}</p>${failed}` : ''}</div>`;
}

/** "It was" and "It is now" of a story, above what it does. */
function changedHtml({ does }) {
  if (!does) return '';
  const lines = (list) => `<ul>${list.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`;
  const day = shortDay(does.at);
  return `<div class="wide pt-changed"><h3>What changed in the prototype${day ? `, ${day}` : ''}</h3><div class="pt-diff"><div><h4>It was</h4>${lines(does.was)}</div><div class="now"><h4>It is now</h4>${does.now.length ? lines(does.now) : '<p>It is not in the prototype any more.</p>'}</div></div></div>`;
}

/** The folded group of the stories of an epic that the user left out. */
function leftHtml(epic, list, folds, pick) {
  if (!list.length) return '';
  const id = `prototype/out:${epic.name}`;
  const rows = list.map((s) => `<li><span class="ref">${esc(s.id)}</span><span>${esc(s.title)} <span class="muted">· you left it out ${onDay(s.at)}</span>${pick?.failed?.id === s.id ? `<span id="pt-failed" tabindex="-1" role="alert"><strong>Not brought back.</strong> ${esc(pick.failed.text)}</span>` : ''}</span><button type="button" class="quiet" id="pt-back-${esc(s.id)}" data-pt-back="${esc(s.id)}" aria-label="${esc(`Bring back ${s.id} ${s.title}`)}"${pick?.busy ? ' disabled' : ''}>Bring back</button></li>`).join('');
  return `<li class="pt-left"><details class="pt-out" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>Left out ${list.length} · ${list.length === 1 ? 'it doesn’t' : 'they don’t'} count</summary><ul>${rows}</ul></details></li>`;
}

/** An epic with the stories that are asked for. With a filter on, it is open and that is not remembered. */
function epicHtml(d, epic, list, { folds, filtered, open, marked, pick, rows, left, at }) {
  const id = `prototype/epic:${epic.name}`;
  const fold = filtered ? 'data-filter-fold' : 'data-fold-id';
  const busy = inState(epic.stories, 'board');
  const planned = inState(epic.stories, 'plan');
  let far = '<span class="muted">How far: not known</span>';
  const differs = epic.stories.filter((s) => s.change).length;
  if (epic.built !== null) far = !epic.total && left.length ? '<span class="muted">All left out: nothing to count</span>' : `${barHtml(epic.stories)}<span class="muted">${epic.built} of ${epic.total} built${busy ? `, ${busy} on the board` : ''}${planned ? `, ${planned} in a plan` : ''}</span>`;
  // One tick for all that can go in a plan, of the stories that are shown.
  const free = pick ? list.filter((s) => s.state === 'todo').map((s) => s.id) : [];
  const ticked = free.filter((s) => pick.ticks.has(s)).length;
  const tick = free.length
    ? `<label class="pt-tick"><input type="checkbox" id="pt-tick-epic-${at}" data-pt-tick-epic="${esc(free.join(' '))}" aria-label="${esc(`All ${free.length === 1 ? '1 story' : `${free.length} stories`} of ${epic.name} that ${free.length === 1 ? 'is' : 'are'} not brought over`)}"${ticked === free.length ? ' checked' : ''}${ticked && ticked < free.length ? ' data-some class="some"' : ''}></label>`
    : '<span></span>';
  return `<section class="pt-epic">${tick}<details ${fold}="${esc(id)}"${filtered || (folds[id] ?? open) ? ' open' : ''}><summary><h2>${esc(epic.name)}</h2> <span class="muted">${esc(epic.about)}</span></summary></details><div class="far">${far}${differs ? markHtml('you', `${differs} built ${differs === 1 ? 'story' : 'stories'} changed`) : ''}</div>${storiesList(d, list, folds, false, marked, pick, leftHtml(epic, left, folds, rows), rows?.failed)}</section>`;
}

/** The strip under the stories, the question in its place, or what was said after it. */
function chosenHtml(d, view, pick) {
  const ticked = view.epics.flatMap((e) => e.stories.filter((s) => choosable(s, pick) && pick.ticks.has(s.id)).map((s) => ({ id: s.id, title: s.title, epic: e.name })));
  // A tick on a story that got a ticket or was left out meanwhile is not seen any more, and would keep the page from reloading.
  for (const id of pick.ticks) if (!ticked.some((s) => s.id === id)) pick.ticks.delete(id);
  if (pick.asked) return askedHtml(pick.asked, href({ project: d.id, view: 'board' }));
  const refused = pick.refused ? notAskedHtml(pick.refused.reason, { ticked: ticked.length, dropped: ticked.length < pick.refused.had }) : '';
  if (pick.asking && ticked.length) return `${refused}${askHtml(ticked, { paused: Boolean(d.pause?.paused), busy: pick.busy })}`;
  return `${refused}${stripHtml(ticked)}`;
}

/** That the stories of a plan that stopped are back. Grey: nothing waits for the user. */
const backHtml = (back = []) => back.map((b) => `<p class="muted">No plan is made for ${esc(both(b.ids))}: ${b.ids.length === 1 ? 'it is' : 'they are'} back since ${shortDay(b.at)}. You can choose ${b.ids.length === 1 ? 'it' : 'them'} again.</p>`).join('');

/** The count, the filters and the epics. `shownPart` is the choice of the filter Part, `show` the state that is asked for. */
function mainHtml(d, view, { folds, part, show, pick }) {
  // Without the folder there is no card to jump to.
  const jump = view.there ? '<button type="button" class="quiet pt-jump" data-pt-jump>How you open it</button>' : '';
  const about = mapWithModules(d.map?.text);
  const on = about ? choiceFor(part, about.modules) : '';
  const partsOfStory = (s) => ({ parts: s.part && s.part !== WHOLE ? [s.part] : [], whole: s.part === WHOLE, unknown: [] });
  const ofPart = (s) => !on || inChoice(partsOfStory(s), on, about.modules);
  const all = view.epics.flatMap((e) => e.stories);
  const planned = inState(all, 'plan');
  // "In a plan" is there as long as there are such stories, also as a filter.
  const asked = !view.unread && Object.hasOwn(STATES, show) && (show !== 'plan' || planned) ? show : 'all';
  // Without the tickets nobody knows what can be chosen.
  const can = view.unread ? null : pick;

  const far = farOf(view);
  const number = far.percent ? `<span class="num">${far.percent}</span><strong>${far.count}</strong>` : `<strong>${far.none?.[0]}</strong>`;
  const total = view.unread ? '' : `<section class="pt-total"><div class="pt-far">${number}<span class="muted">${inState(all, 'board')} on the board, ${planned ? `${planned} in a plan, ` : ''}${inState(all, 'todo')} not brought over${view.leftOut ? `, ${view.leftOut} left out` : ''}</span>${jump}</div>${barHtml(all)}${far.older ? `<p class="muted">${far.older}.</p>` : ''}</section>`;

  const inPart = all.filter(ofPart);
  const buttons = view.unread ? '' : `<div class="seg" role="group" aria-label="Which stories">${SHOWS.filter(([id]) => id !== 'plan' || planned).map(([id, name]) => `<button type="button" id="story-show-${id}" data-story-show="${id}" aria-pressed="${id === asked}">${name} <span class="count">${id === 'all' ? inPart.length : inState(inPart, id)}</span></button>`).join('')}</div>`;
  const select = about ? partFilterHtml([...all, ...view.gone].map(partsOfStory), about.modules, on) : '';

  const keeps = (s) => ofPart(s) && (asked === 'all' || s.state === asked);
  const filtered = Boolean(on) || asked !== 'all';
  const epics = view.epics.map((e, at) => {
    const list = e.stories.filter(keeps);
    const left = asked === 'all' ? (e.leftOut ?? []).filter(ofPart) : [];
    // An epic whose stories are all gone has nothing left to show: they stand under "No longer in the prototype".
    return !list.length && !left.length && (filtered || !e.total) ? '' : epicHtml(d, e, list, { folds, filtered, open: view.total <= OPEN_UP_TO, marked: view.change?.stories, pick: can, rows: pick, left, at });
  }).join('');
  const none = filtered && !epics ? `<p class="muted">No story is like this. <button type="button" class="quiet" data-story-show="all" data-part-show="" data-then="${view.unread ? 'part-filter' : 'story-show-all'}">Show all stories</button></p>` : '';

  const gone = view.gone.filter(keeps);
  const rest = gone.length ? `<details class="pt-rest" data-fold-id="prototype/gone"${(folds['prototype/gone'] ?? gone.some((s) => s.change)) ? ' open' : ''}><summary><strong>No longer in the prototype</strong> <span class="count">${gone.length}</span> <span class="muted">· they don’t count</span></summary>${storiesList(d, gone, folds, true, [], can)}</details>` : '';

    // A filter, or the state the story has now, can keep it off the page: then the reason stands under the list.
  const f = pick?.failed;
  const unseen = f && !`${epics}`.includes('id="pt-failed"') ? `<div class="not-read" id="pt-failed" tabindex="-1" role="alert"><p><strong>${esc(f.id)} was not ${f.keep ? 'kept' : f.change ? 'chosen' : f.back ? 'brought back' : 'left out'}.</strong> ${esc(f.text)}</p></div>` : '';

  return `${backHtml(view.back)}${total}<div class="pt-tools">${select}${buttons}</div>${epics}${none}${rest}${unseen}${can ? chosenHtml(d, view, can) : ''}`;
}

const COUNTS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const inWords = (n) => COUNTS[n] ?? String(n);
const both = (ids) => (ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}` : ids.join(''));
const commitHtml = (commit) => `<code>${esc(commit.slice(0, 7))}</code>`;
const cannot = (head, more) => `<div class="pt-cant"><p><strong>${head}</strong> ${more}</p></div>`;

/** A button that asks the architect to update or write the stories. Only on the page itself (`pick`). */
const askButton = (words, pick) => (pick ? `<p><button type="button" id="pt-update" data-pt-update${pick.busy ? ' disabled' : ''}>${words}</button></p>` : '');

/** Instead of the notice, after the click and until there is a newer version of the stories. */
function updatingHtml(view) {
  const first = !view.epics;
  const head = first ? 'The stories are being written' : 'The stories are being updated';
  // The architect reads only the differences when the board could compare and found one. Otherwise all of it.
  const reads = first ? 'The architect reads the prototype, and the stories come here.'
    : `${changed(view) ? 'The architect reads only what changed in the prototype' : 'The architect reads the prototype again'}. Until then you see the stories as they were.`;
  const day = onDay(view.updating.at);
  return `<section class="pt-note" id="pt-updating" tabindex="-1" aria-label="${head}"><p>${markHtml('making', 'With the architect')}</p><h2>${head}</h2><p>You asked for it${day ? ` ${day}` : ''}. ${reads}</p></section>`;
}

/** Why the click on that button did nothing. */
const notUpdatedHtml = (pick) => (pick?.update ? `<div class="not-read" id="pt-update-failed" tabindex="-1" role="alert"><p><strong>The stories are not being updated.</strong> ${esc(pick.update)}</p></div>` : '');

/** The notice that the prototype changed, or why the board can't know. Grey: nothing waits for the user (AB-117). */
function changeHtml(view, folds, pick) {
  if (view.updating) return updatingHtml(view);
  const c = view.change;
  if (!c) return notUpdatedHtml(pick);
  // Without the folder the architect has nothing to read.
  const button = (words) => (view.there ? askButton(words, pick) : '');
  if (!c.compared) {
    const again = `${button('Read the prototype again')}${notUpdatedHtml(pick)}`;
    if (c.why === 'not-in-git') return `${cannot('The board can’t see whether the prototype changed.', 'Its folder is not in Git.')}${again}`;
    const why = c.why !== 'no-commit' ? 'Git gave an error.' : c.commit ? `The board can’t find the prototype on commit ${commitHtml(c.commit)} on this computer.` : 'The stories name no commit.';
    return `${cannot('Whether the prototype changed is not known.', why)}${again}`;
  }
  const dirty = c.dirty ? cannot('The prototype has changes that are not committed.', 'The board sees them once they are.') : '';
  if (!changed(view)) return `${notUpdatedHtml(pick)}${dirty}`;
  const some = (n, one, more) => (n ? `${inWords(n)} ${n === 1 ? one : more}` : '');
  const said = [
    c.stories.length ? `${some(c.stories.length, 'story', 'stories')} may no longer say what it does: ${both(c.stories)}.` : '',
    some(c.added, 'new file belongs to no story yet.', 'new files belong to no story yet.'),
    some(c.shared, 'shared file changed.', 'shared files changed.'),
  ].filter(Boolean).join(' ');
  const on = ({ commit, at }) => `commit ${commitHtml(commit)} of ${day(at) === day(new Date().toISOString()) ? 'today' : esc(day(at))}`;
  const rows = c.files.map((f) => `<li><code>${esc(f.path)}</code>: ${esc([both(f.stories), f.shared ? 'shared' : ''].filter(Boolean).join(', ') || 'new')}</li>`).join('');
  const more = c.more ? `<p class="muted">And ${c.more} more.</p>` : '';
  const compared = `<details data-fold-id="prototype/compared"${folds['prototype/compared'] ? ' open' : ''}><summary>What the board compared</summary><p class="muted">The prototype on this computer, ${c.branch ? `branch <code>${esc(c.branch)}</code>` : 'no branch'}, ${on(c.to)}, with ${on(c.from)}.</p><ul>${rows}</ul>${more}</details>`;
  return `<section class="pt-note" aria-label="The prototype changed"><h2>The prototype changed since these stories were written</h2>${said ? `<p>${esc(said)}</p>` : ''}${pick && view.there ? `${compared}${button('Update the stories')}<p class="muted">The architect reads only what changed. The other stories stay as they are.</p>` : `<p class="muted">The lead can have the stories updated.</p>${compared}`}</section>${notUpdatedHtml(pick)}${dirty}`;
}

/** Whether the stories still fit, in the block "These stories". */
function fitHtml(view) {
  const c = view.change;
  if (!c) return '';
  const n = c.stories?.length;
  const text = !c.compared ? 'Whether they still fit the prototype is not known.'
    : n ? `${inWords(n)} of them may no longer fit.`
      : changed(view) ? 'The prototype changed since then, in no file of a story.'
        : c.dirty ? 'Whether they fit what is not committed is not known.'
          : 'They fit the prototype as it is now.';
  return `<p class="small">${text}</p>`;
}

/** How you open it. With `running`, the port something runs on, the link stands first and how you start it is folded. */
function openHtml(view, folds) {
  const { start, dir, running } = view;
  const paste = dir && start.steps.some((s) => s.command) ? ` Paste each line in a terminal, in the folder <code>${esc(dir)}</code>.` : '';
  const steps = start.steps.map((s) => `<li><span>${esc(s.text)}</span>${s.command ? sayHtml(s.command) : ''}</li>`).join('');
  const how = `<p class="small">You start it yourself.${paste}</p><ol class="pt-steps">${steps}</ol>${start.note ? `<p class="muted small">${esc(start.note)}</p>` : ''}`;
  const id = 'prototype/start';
  const inside = running
    ? `<p><a class="button" id="pt-open" href="http://localhost:${esc(running)}" target="_blank" rel="noopener noreferrer">Open localhost:${esc(running)} <span aria-hidden="true">↗</span></a></p><p class="muted small">Something runs on that port. The board can’t see whether it is this prototype.</p><details data-fold-id="${id}"${folds[id] ? ' open' : ''}><summary>How you start it</summary>${how}</details>`
    : `${how}${start.port ? '<p class="muted small">Once it runs, a link to open it stands here.</p>' : ''}`;
  return `<section class="pt-card" id="pt-start" tabindex="-1"><h2>Open the prototype</h2>${inside}</section>`;
}

/**
 * Call it before the page is drawn again, and what it gives back after: a keyboard that was in "Open the prototype" stays
 * there, on the card itself when its control is gone or folded away by then. `find` gives the element with an id.
 */
export function keepStart(find) {
  const had = find('pt-start')?.contains?.(document.activeElement);
  return () => {
    const card = had ? find('pt-start') : null;
    if (card && !card.contains(document.activeElement)) card.focus({ preventScroll: true });
  };
}

function aboutHtml(view) {
  const from = view.commit ? `, from commit <code>${esc(view.commit.slice(0, 7))}</code>` : '';
  return `<section class="pt-card"><h2>These stories</h2><p class="small">The architect wrote them on ${esc(day(view.createdAt))}${from}.${view.note && view.version ? ` This is version ${esc(view.version)}.` : ''}</p>${fitHtml(view)}${view.unseen ? `<p class="small"><strong>What the architect couldn’t see:</strong> ${esc(view.unseen)}</p>` : ''}<p class="muted small">Is a story wrong? Tell the lead its number. The architect corrects it.</p></section>`;
}

/** `folds`: what was open before, as `foldsOf` gives it. `part`: the chosen part. `show`: the chosen state. `pick`: `pickOf` of prototype-act.js. */
export function prototypeHtml(d, r, { folds = {}, part = '', show = 'all', pick = null } = {}) {
  const page = (inner) => `<div class="proto">${screenHeadHtml('prototype', d)}${HOW}${inner}</div>`;
  const view = d.prototypeView;
  if (!view) return page('<p class="muted">Reading the stories…</p>');
  const missing = view.there ? '' : notice('The folder of the prototype is not there.', `The board looks for <code>${esc(view.folder)}/</code> in the folder of ${esc(d.name)} on this computer. Was it moved? Tell the lead where it is now.`);

  if (!view.epics) {
    const empty = view.note
      ? notice('The stories of the prototype can’t be shown.', `${esc(view.note)} Tell the lead; the architect repairs it.`)
      : view.updating ? updatingHtml(view)
        : `<div class="empty-state"><p><strong>No stories yet</strong></p><p>The architect reads the prototype and writes down what it can do, story by story. You read them here.</p>${view.there && pick ? askButton('Let the architect read the prototype', pick) : `<p>Ask the lead for it. Paste this in a session in Claude desktop, in the agent-board folder:</p>${sayHtml(`/team ${refTo(d)} write the stories of the prototype`)}`}</div>${notUpdatedHtml(pick)}`;
    return page(`${missing}${empty}`);
  }
  const broken = view.note ? notice('The newest version of the stories can’t be read.', `${esc(view.note)} Tell the lead; the architect repairs it.`) : '';
  const unread = view.unread ? notice('The board could not read GitHub.', 'So it doesn’t know which stories are built, and gives no number. You can read the stories.') : '';
  return page(`<div class="pt-cols"><div class="pt-main">${missing}${broken}${unread}${changeHtml(view, folds, pick)}${mainHtml(d, view, { folds, part, show, pick })}</div><aside class="pt-side" aria-label="About the prototype">${view.there ? openHtml(view, folds) : ''}${aboutHtml(view)}</aside></div>`);
}
