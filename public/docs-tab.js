// The tabs with documents: Specs, ADR, Design system and Security. What each draws is in specs.js and docs.js.
import { docsHtml } from './docs.js';
import { keepScroll } from './place.js';
import { releaseLines } from './release-block.js';
import { releaseSwitchClick, releaseSwitchInput, releaseSwitchKey } from './release-switch.js';
import { releasesHtml } from './releases.js';
import { read, specsHtml } from './specs.js';
import { slugOf } from './map.js';
import { choiceIn, KEYS, moved, VIEWS } from './specs-views.js';
import { answerUi } from './baseline-answer-act.js';
import { requestDraft } from './request-tab.js';
import { answerParams } from './brief-view.js';
import { answerSaysHtml } from './request.js';
import { $, ago, foldsOf, href, ic, keeps, render, route, sayHtml, state } from './shared.js';

/** What the page lends to the Specs tab. */
export const drawSpecs = (d, r) => specsHtml(d, r, route().item, { recent: recentOn(r), ic, href, say: sayHtml, folds: foldsOf(d), ago, ...placesOf(r.project), at: specsAt(d), requests: d.requests, privateRepo: d.privateRepo === true, req: requestDraft(), answer: (given) => answerParams(d.id, 'specs-', given, { kind: 'answer', tab: 'specs', saysHtml: (x) => answerSaysHtml(x, (item) => href({ project: d.id, view: 'board', item })) }) });
/** What the page lends to the tab Releases. */
export const drawReleases = (d) => (sayReleases(d), releasesHtml(d, d.releases, { ago, part: partChosen(route().project), env: releasesEnv.get(route().project), req: requestDraft() }));
// What the project reported as it was last drawn: a new state is said quietly, and nothing on the first look (AB-312).
const releaseSaid = new Map();
function sayReleases(d) {
  const lines = releaseLines(d.releases?.environments);
  const before = releaseSaid.get(d.id);
  // Merged over what was known: a reading without releases does not make every state new again.
  releaseSaid.set(d.id, new Map([...(before ?? []), ...lines]));
  if (!before?.size) return;
  const news = [...lines].filter(([name, line]) => before.get(name)?.key !== line.key).map(([, line]) => line.text);
  if (news.length) $('said').textContent = news.join(' ');
}
// Whose rows Releases shows, per project, as long as the page is.
const releasesEnv = new Map();
/** A click on Releases: the rows of an environment, the steps of a build, or the document. */
function releasesClick(e) {
  // A link from Tests to a build, or from a build to its report: what it names is open when you arrive.
  const there = e.target.closest('a[data-open-fold]');
  if (there) {
    const folds = foldsOf(state.data);
    folds[there.dataset.openFold] = true;
    keep(`lanes:${state.data.id}`, JSON.stringify(folds));
    if (there.dataset.openEnv) releasesEnv.set(route().project, there.dataset.openEnv);
    return;
  }
  const doc = e.target.closest('[data-rel-doc]');
  if (doc) {
    $('rel-doc')?.focus({ preventScroll: true });
    $('rel-doc')?.scrollIntoView();
    return;
  }
  const button = e.target.closest('[data-rel-env]');
  if (!button) return;
  const { project } = route();
  releasesEnv.set(project, button.dataset.relEnv);
  const fold = button.dataset.relSteps;
  if (fold) {
    const folds = foldsOf(state.data);
    folds[fold] = true;
    keep(`lanes:${state.data.id}`, JSON.stringify(folds));
  }
  render();
  const to = fold ? [...$('view').querySelectorAll('[data-fold-id]')].find((el) => el.dataset.foldId === fold)?.querySelector('summary') : $(button.id) ?? $('rel-history');
  to?.focus({ preventScroll: true });
  to?.scrollIntoView({ block: fold || !button.id ? 'start' : 'nearest' });
}
let docQuery = '';
keeps(() => Boolean(docQuery.trim()));
// What is chosen is kept per project, in this browser: the part (on every screen with the filter) and the view of Specs.
const chosenHere = new Map(); // for a browser that keeps nothing
const kept = (key) => {
  try {
    return localStorage.getItem(key) ?? chosenHere.get(key) ?? '';
  } catch {
    return chosenHere.get(key) ?? '';
  }
};
const keep = (key, value) => {
  chosenHere.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch { /* kept until the page is closed */ }
};
export const partChosen = (project) => kept(`part:${project}`);
/** For a link that has to show what it names: a part that is chosen could hide it. */
export const forgetPart = (project) => keep(`part:${project}`, '');
const keepPart = (value) => keep(`part:${route().project}`, value);
function choosePart(value, then = 'part-filter') {
  keepPart(value);
  render();
  $(then)?.focus();
}
// Where the blocks of the drawing stood, so a small change of the map leaves them there. Saved when it changed.
const placesOf = (project) => {
  const key = `specs-places:${project}`;
  return { memory: kept(key), remember: (memory) => memory !== kept(key) && keep(key, memory) };
};

/* What is chosen on Specs (the view, the part or the line, the flow) stands in the address. */
const flows = new Map(); // project -> the flow that was read last, as long as the page is
const shown = new Map(); // project -> what was drawn last
// The part is the same choice as the filter Part: "m:<name>" for a module, "p:<name>" for another part.
const slugKept = (value) => (/^[mp]:/.test(value) ? slugOf(value.slice(2)) : undefined);

const write = (project, at) => globalThis.history?.replaceState(null, '', href({ project, view: 'specs', query: at }));

/** What the address says. An address that says nothing takes what you had last, and writes it there when there is something to say. */
function specsAt(d) {
  const { project, view, item, query = {} } = route();
  if (view !== 'specs' || item || !d.map) return query;
  const said = KEYS.some((key) => query[key]);
  const at = said
    ? { ...query, view: query.view || kept(`specs-view:${project}`) }
    : { view: kept(`specs-view:${project}`) || 'made', part: slugKept(partChosen(project)), flow: flows.get(project) };
  const map = read(d.map.text);
  const { view: seenAs, part: chosen = null, marked, line, step, place } = choiceIn(map, at);
  if (said) {
    // A view the board does not have is no reason to forget the one you had.
    if (VIEWS.some(([id]) => id === query.view)) keep(`specs-view:${project}`, seenAs);
    if (chosen) keep(`part:${project}`, `${chosen.module && !chosen.outside ? 'm' : 'p'}:${chosen.name}`);
    // No part in the address: none is chosen. A choice such as "Whole product" is the other screens' own.
    else if (slugKept(partChosen(project))) keep(`part:${project}`, '');
  } else if (seenAs !== 'made' || chosen || at.flow) write(project, { ...at, view: seenAs });
  if (at.flow) flows.set(project, at.flow);
  // What the map does not have is not chosen: Escape has nothing to clear there.
  shown.set(project, { ...at, view: seenAs, part: chosen?.slug, mark: marked?.slug, step: step ? at.step : undefined, line: line ? at.line : undefined, place: place ?? undefined });
  return at;
}

const seen = (el) => el && (el.checkVisibility?.() ?? true);
/** The first of these places that is on the screen gets the keyboard. */
const focusOn = (...ids) => ids.map((id) => id && $(id)).find(seen)?.focus();

/**
 * "Show" takes you to the line (AB-354): to its two parts in the drawing or, where no lines are drawn, to the text about
 * it. The keyboard goes to that text, so a next Tab goes on from there. Less motion asked: a jump, not a slide.
 */
function toLine() {
  const title = $('chosen-title');
  title?.focus({ preventScroll: true });
  const panel = title?.closest?.('.s-panel');
  if (!panel) return;
  const drawing = $('view').querySelector('.d-svg');
  const ends = seen(drawing) ? [...panel.querySelectorAll('[data-choose-part]')].map((b) => $(`part-${b.dataset.choosePart}`)).filter(seen) : [];
  const boxes = (ends.length ? ends : [panel]).map((el) => el.getBoundingClientRect());
  const top = Math.min(...boxes.map((b) => b.top));
  const bottom = Math.max(...boxes.map((b) => b.bottom));
  // While the sentence about a merge shows, the page ends above it and scrolls in its body (merged.js).
  const said = $('merged');
  const held = said && !said.hidden;
  const end = held ? said.getBoundingClientRect().top : innerHeight;
  if (top >= 0 && bottom <= end) return;
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
  // Both in the middle; too far apart for one screen, the upper one first.
  (held ? document.body : window).scrollBy({ top: bottom - top <= end ? (top + bottom - end) / 2 : top - 16, behavior });
}

/** One choice is one step for Back. `keyboard`: the places the keyboard may go, the first that is there. */
function go(changes, ...keyboard) {
  const { project } = route();
  const was = shown.get(project) ?? {};
  const at = moved(was, changes);
  shown.set(project, at);
  keep(`specs-view:${project}`, at.view || 'made');
  if (changes.flow) flows.set(project, at.flow);
  // With nothing in the middle the list Part says so, on every screen that has it.
  if (!at.part && slugKept(partChosen(project))) keep(`part:${project}`, '');
  const chosen = state.data?.map && read(state.data.map.text).parts.find((p) => p.slug === at.part);
  if (chosen) keep(`part:${project}`, `${chosen.module && !chosen.outside ? 'm' : 'p'}:${chosen.name}`);
  const address = href({ project, view: 'specs', query: at });
  // An entry that says nothing takes what you had: the one you leave says what it showed, so Back shows that again.
  if (!globalThis.location.hash.includes('?')) write(project, { view: 'made', ...was });
  if (globalThis.location.hash !== address) {
    if (globalThis.history) globalThis.history.pushState(null, '', address);
    else globalThis.location.hash = address;
  }
  render();
  // The control that was used; gone with the redraw, what stands for it now.
  if (keyboard[0] !== null) focusOn(...keyboard, was.part && `part-${was.part}`, was.mark && `part-${was.mark}`, 'chosen-title', `view-${at.view || 'made'}`, 'specs-view');
  // Filled after the drawing, so a screen reader hears it as news.
  const says = chosen && at.part !== was.part && $('middle-says');
  if (says) says.textContent = `${chosen.name} is in the middle`;
}

// Escape goes back to the whole product and then shows everything again, except while you type or a panel of the board is open: there it has its own work.
globalThis.addEventListener?.('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
  const { project, view, item } = route();
  const at = shown.get(project);
  if (view !== 'specs' || item || !(at?.part || at?.mark || at?.line || at?.place) || document.querySelector?.('dialog[open]')) return;
  if (at.part) return go({ mark: at.part }, `part-${at.part}`);
  // With the keyboard nowhere, or on something above the page, it stays there, and so does what you are reading.
  const held = document.activeElement;
  go({ mark: undefined, line: undefined, place: undefined }, $('view').contains?.(held) ? held.id : null);
});
/** "All" or "High, not fully covered" on Security, per project, as long as the page is. */
const securityShown = new Map();
/** From a gap or an item to its attack: opened and in view. A filter that hides it is taken off; one that does not stays. */
function openAttack(id) {
  if (!$(id)) {
    securityShown.set(route().project, 'all');
    keepPart('');
    render();
  }
  const at = $(id);
  if (!at) return;
  at.closest('details').open = true;
  at.focus({ preventScroll: true });
  at.scrollIntoView();
}
let docQueryFor = '';
// Where "Changed in 14 days" is chosen instead of "All", until another screen with that choice is opened.
let recentAt = '';
const recentOn = (r) => {
  const here = `${r.project}/${r.view}`;
  if (recentAt !== here) recentAt = '';
  return recentAt === here;
};
export const drawDocs = (d, r) => {
  // Each tab starts with an empty search.
  if (docQueryFor !== `${r.project}/${r.view}`) [docQuery, docQueryFor] = ['', `${r.project}/${r.view}`];
  return docsHtml(d, r, d.docs.find((t) => t.id === r.view), route().item, docQuery, { ic, href, ago, folds: foldsOf(d), requests: d.requests, privateRepo: d.privateRepo === true, req: requestDraft(), part: partChosen(r.project), recent: recentOn(r), show: securityShown.get(r.project), ...(r.view === 'security' && { bq: answerUi(d.id) }) });
};

$('view').addEventListener('input', (e) => {
  if (e.target.id !== 'doc-q') return;
  docQuery = e.target.value;
  render();
});

$('view').addEventListener('change', (e) => {
  if (e.target.id === 'rel-env') {
    releasesEnv.set(route().project, e.target.value);
    render();
    $('rel-env')?.focus();
  }
  if (e.target.id === 'part-filter' && route().view === 'specs') go({ part: slugKept(e.target.value), mark: undefined, line: undefined }, 'part-filter');
  else if (e.target.id === 'part-filter') choosePart(e.target.value);
  if (e.target.id === 'specs-view') go({ view: e.target.value }, 'specs-view');
});
$('view').addEventListener('click', releasesClick);
$('view').addEventListener('click', releaseSwitchClick);
$('view').addEventListener('input', releaseSwitchInput);
$('view').addEventListener('keydown', releaseSwitchKey);
$('view').addEventListener('click', (e) => {
  // Before the part filter: one button can set both, and choosing the part draws the page.
  const show = e.target.closest('[data-security-show]');
  if (show) securityShown.set(route().project, show.dataset.securityShow);
  const button = e.target.closest('[data-part-show]');
  if (button) {
    // "Show all parts" and "Show <part>" leave the page where it is.
    const stay = keepScroll($('view'));
    if (route().view === 'specs') go({ part: undefined, line: undefined }, button.dataset.then, 'part-filter');
    else choosePart(button.dataset.partShow, button.dataset.then);
    stay();
  } else if (show && !show.hasAttribute('data-part-choose')) {
    render();
    $(show.id)?.focus();
  }
  // On the page of a module: a link to ADR or Design system opens it with this part chosen, a count goes to its block.
  const link = e.target.closest('[data-part-choose]');
  if (link) keepPart(link.dataset.partChoose);
  const view = e.target.closest('[data-specs-view]');
  const flow = e.target.closest('[data-specs-flow]');
  // A button under the drawing that opens another view hands the keyboard to the switch (`data-focus`).
  if (view || flow) {
    const asked = { ...(view && { view: view.dataset.specsView }), ...(flow && { flow: flow.dataset.specsFlow }) };
    const from = view ?? flow;
    go(asked, from.dataset.focus ?? from.id, `view-${asked.view}`);
  }
  // A part you click goes to the middle, and the keyboard to its name.
  const part = e.target.closest('[data-choose-part]');
  if (part) go({ part: part.dataset.choosePart }, 'chosen-title');
  // A button that says where it goes, in the words of the address (KEYS).
  const to = e.target.closest('[data-specs-go]');
  if (to) go(Object.fromEntries([...new URLSearchParams(to.dataset.specsGo)].filter(([key]) => KEYS.includes(key))), to.dataset.focus ?? 'chosen-title');
  const line = e.target.closest('[data-show-line]');
  if (line) {
    // A second click takes the line away again, and the keyboard stays on the button.
    const off = line.dataset.showLine === shown.get(route().project)?.line;
    go({ part: undefined, mark: undefined, line: off ? undefined : line.dataset.showLine }, off ? line.id : null);
    if (!off) toLine();
  }
  const nothing = e.target.closest('[data-choose-nothing]');
  if (nothing) go({ mark: undefined, line: undefined });
  const risk = e.target.closest('[data-open-attack]')?.dataset.openAttack;
  if (risk) openAttack(risk);
  const count = e.target.closest('[data-goto]');
  if (!count) return;
  const asked = count.dataset.gotoQ && [...$('view').querySelectorAll('[data-q]')].find((e) => e.dataset.q === count.dataset.gotoQ);
  const block = asked || $(count.dataset.goto);
  // A question further down the list stands in a fold. You land on the first button that answers it.
  const fold = block.closest?.('details');
  if (fold) fold.open = true;
  (asked?.querySelector('button, textarea') || block).focus({ preventScroll: true });
  block.scrollIntoView();
});

$('view').addEventListener('click', (e) => {
  const button = e.target.closest('[data-docs-changed]');
  if (!button) return;
  const on = Boolean(button.dataset.docsChanged);
  recentAt = on ? `${route().project}/${route().view}` : '';
  render();
  $(on ? 'docs-recent' : 'docs-all')?.focus();
});

// "Collapse all" and "Expand all" above the groups: the toggle events save each group, as for the lanes of Board.
$('view').addEventListener('click', (e) => {
  const fold = e.target.closest('[data-docs-fold]')?.dataset.docsFold;
  if (fold) for (const g of $('view').querySelectorAll('.docs-group')) g.open = fold === 'expand';
});
