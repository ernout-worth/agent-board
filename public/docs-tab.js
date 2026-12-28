// The tabs with documents: Specs, ADR, Design system and Security. What each draws is in specs.js and docs.js.
import { docsHtml } from './docs.js';
import { releasesHtml } from './releases.js';
import { specsHtml } from './specs.js';
import { requestDraft } from './request-tab.js';
import { answerParams } from './brief-view.js';
import { answerSaysHtml } from './request.js';
import { $, ago, foldsOf, href, ic, keeps, render, route, sayHtml, state } from './shared.js';

/** What the page lends to the Specs tab. */
export const drawSpecs = (d, r) => specsHtml(d, r, route().item, { ic, href, say: sayHtml, folds: foldsOf(d), ago, part: partChosen(r.project), view: kept(`specs-view:${r.project}`), ...placesOf(r.project), ...specsAt.get(r.project), requests: d.requests, privateRepo: d.privateRepo === true, req: requestDraft(), answer: (given) => answerParams(d.id, 'specs-', given, { kind: 'answer', tab: 'specs', saysHtml: (x) => answerSaysHtml(x, (item) => href({ project: d.id, view: 'board', item })) }) });
/** What the page lends to the tab Releases. */
export const drawReleases = (d) => releasesHtml(d, d.releases, { ago });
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
// The flow that is read and the group that is open, per project, as long as the page is.
const specsAt = new Map();
const lookAt = (more, focus) => {
  const { project } = route();
  specsAt.set(project, { ...specsAt.get(project), ...more });
  render();
  $(focus)?.focus();
};
function chooseView(value, focus) {
  keep(`specs-view:${route().project}`, value);
  render();
  $(focus)?.focus();
}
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
export const drawDocs = (d, r) => {
  // Each tab starts with an empty search.
  if (docQueryFor !== `${r.project}/${r.view}`) [docQuery, docQueryFor] = ['', `${r.project}/${r.view}`];
  return docsHtml(d, r, d.docs.find((t) => t.id === r.view), route().item, docQuery, { ic, href, ago, folds: foldsOf(d), requests: d.requests, privateRepo: d.privateRepo === true, req: requestDraft(), part: partChosen(r.project), show: securityShown.get(r.project) });
};

$('view').addEventListener('input', (e) => {
  if (e.target.id !== 'doc-q') return;
  docQuery = e.target.value;
  const caret = e.target.selectionStart;
  render();
  $('doc-q')?.focus();
  $('doc-q')?.setSelectionRange(caret, caret);
});

$('view').addEventListener('change', (e) => {
  if (e.target.id === 'part-filter') choosePart(e.target.value);
  if (e.target.id === 'specs-view') chooseView(e.target.value, 'specs-view');
  if (e.target.id === 'specs-flow') lookAt({ flow: Number(e.target.value) }, 'specs-flow');
});
$('view').addEventListener('click', (e) => {
  // Before the part filter: one button can set both, and choosing the part draws the page.
  const show = e.target.closest('[data-security-show]');
  if (show) securityShown.set(route().project, show.dataset.securityShow);
  const button = e.target.closest('[data-part-show]');
  if (button) choosePart(button.dataset.partShow, button.dataset.then);
  else if (show && !show.hasAttribute('data-part-choose')) {
    render();
    $(show.id)?.focus();
  }
  // On the page of a module: a link to ADR or Design system opens it with this part chosen, a count goes to its block.
  const link = e.target.closest('[data-part-choose]');
  if (link) keepPart(link.dataset.partChoose);
  const view = e.target.closest('[data-specs-view]');
  // A button under the drawing that opens another view hands the keyboard to the switch (`data-focus`).
  if (view) chooseView(view.dataset.specsView, view.dataset.focus ?? view.id);
  const flow = e.target.closest('[data-specs-flow]');
  if (flow) lookAt({ flow: Number(flow.dataset.specsFlow) }, flow.id);
  // "Open the whole map" on the page of a module: the fold is open when Specs is drawn.
  if (e.target.closest('[data-want-spot="whole-map"]')) localStorage.setItem(`lanes:${state.data.id}`, JSON.stringify({ ...foldsOf(state.data), 'specs/whole': true }));
  const risk = e.target.closest('[data-open-attack]')?.dataset.openAttack;
  if (risk) openAttack(risk);
  const count = e.target.closest('[data-goto]');
  if (!count) return;
  const block = $(count.dataset.goto);
  block.focus({ preventScroll: true });
  block.scrollIntoView();
});

// "Collapse all" and "Expand all" above the groups: the toggle events save each group, as for the lanes of Board.
$('view').addEventListener('click', (e) => {
  const fold = e.target.closest('[data-docs-fold]')?.dataset.docsFold;
  if (fold) for (const g of $('view').querySelectorAll('.docs-group')) g.open = fold === 'expand';
});
