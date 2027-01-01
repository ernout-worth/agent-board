// The panel on top of the page: which screen's panel is open, and what a click in it does.
import { answerClick, briefPanelHtml, fileItem, pickFile } from './brief-view.js';
import { closesTo, designPanelHtml, fit, screenClick, screenKey } from './designs.js';
import { fileClick, fileHtml, zoomTo } from './file-panel.js';
import { foldKey, startsOpen } from './folds.js';
import { focusRow, forgetMerged, saysMerged } from './merged.js';
import { focusedId, keepPlace, placeOf, putBack } from './place.js';
import { applyDraft, letGo, ticketClick, ticketHtml, want } from './ticket.js';
import { $, href, render, route, state } from './shared.js';

let panelHtml = '';
let panelItem = null;
/** What the panel was opened on: closing it goes back to that row. `openedBy` is the id of the link, for a screen where two rows open the same. */
let openedOn = null;
let openedBy = '';
/** The screen under the panel, as it was when the panel opened. */
let under = null;
export function renderPanel(d, r) {
  const panel = $('panel');
  if (panelItem && panelItem !== r.item) letGo();
  const card = r.item && !['designs', 'specs'].includes(r.view) && d.cards.find((c) => c.id === r.item);
  const design = r.item && r.view === 'designs' && designPanelHtml(d, r.item);
  const owner = r.item && r.view === 'home' && d.briefs.find((b) => b.files.some((f) => fileItem(b, f) === r.item));
  const file = owner && owner.files.find((f) => fileItem(owner, f) === r.item);
  // A brief whose tickets exist has no card: its link in the epic opens it here.
  const brief = !card && r.item && !['designs', 'specs'].includes(r.view) && d.briefs.find((b) => `brief-${b.slug}` === r.item);
  const html = file ? fileHtml(owner, file, d) : card ? ticketHtml(card, d, r) : brief ? briefPanelHtml(brief, d) : design || '';
  if (!html) {
    panelItem = null;
    panelHtml = '';
    if (panel.open) {
      panel.close();
      focusRow(href({ project: r.project, view: r.view, item: openedOn, query: r.query }), openedBy);
    }
    return;
  }
  if (html !== panelHtml) {
    // The same ticket keeps its scroll position and opened findings when its data changes.
    const same = panelItem === r.item;
    const was = new Map(same ? [...panel.querySelectorAll('details')].map((x) => [foldKey(x), x.open]) : []);
    const back = same ? keepPlace(panel) : null;
    panel.innerHTML = html;
    applyDraft(panel);
    panel.classList.toggle('wide', Boolean(design || file));
    for (const x of panel.querySelectorAll('details')) x.open = startsOpen(was, foldKey(x), x.hasAttribute('open'));
    if (!same) panel.scrollTop = 0;
    const screen = panel.querySelector('.screen');
    if (screen) fit.observe(screen);
    panelHtml = html;
    panelItem = r.item;
    back?.();
  } else {
    // The same words can come with other ticks behind them, so those are put on the page again.
    applyDraft(panel);
  }
  // The sentence about a merge lasts until the next ticket is opened.
  if (card && (!panel.open || openedOn !== r.item)) forgetMerged();
  if (!panel.open) {
    under = { project: r.project, view: r.view, query: r.query, place: placeOf($('view')) };
    // With nothing on the keyboard, as after a reload, "Per plan" takes the row of the ticket, not the first link to it.
    openedBy = focusedId($('view')) || (r.view === 'plans' ? `plan-row-${r.item}` : '');
    panel.showModal();
    openedOn = r.item;
  }
  if (want.item === r.item) {
    $(want.id)?.focus();
    want.item = null;
  }
  if (file && !panel.querySelector('.drawing')?.style.getPropertyValue('--zoom')) zoomTo('fit');
}

// After a merge the browser's Back button brings you back to the row you opened, or to the one that took its place.
globalThis.addEventListener?.('popstate', () => {
  const was = under;
  const r = route();
  if (!was?.place.keyboard || !saysMerged() || r.item || r.project !== was.project || r.view !== was.view) return;
  under = null;
  // After app.js has drawn the page for this address.
  setTimeout(() => putBack($('view'), was.place));
});

const closePanel = () => {
  const r = route();
  // On Designs the design stays the one that was open.
  const item = r.view === 'designs' && state.data?.id === r.project ? closesTo(state.data, r.item) : null;
  // The screen under the panel stays as it was chosen (AB-336), also after a link in the panel to an address without it.
  const query = r.query ?? (under?.project === r.project && under.view === r.view ? under.query : undefined);
  if (r.item) history.pushState(null, '', href({ project: r.project, view: r.view, item, query }));
  render();
};

$('panel').addEventListener('keydown', screenKey);
$('panel').addEventListener('cancel', (e) => {
  e.preventDefault();
  closePanel();
});
$('panel').addEventListener('click', async (e) => {
  if (e.target === $('panel') || e.target.closest('[data-close]')) return closePanel();
  if (screenClick(e)) return;
  if (answerClick(e)) return;
  // A word in the text that points at a fold opens it, and the keyboard goes to its line.
  const fold = e.target.closest('[data-open-fold]')?.dataset.openFold;
  if (fold) {
    $('panel').querySelector(`details[data-key="${fold}"]`).open = true;
    return $(`${fold}-summary`).focus();
  }
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    await navigator.clipboard.writeText(copy.dataset.copy);
    copy.textContent = 'Copied';
    setTimeout(() => (copy.textContent = copy.dataset.label ?? 'Copy'), 1500);
    return;
  }
  if (fileClick(e)) return;
  const add = e.target.closest('[data-add-file]');
  if (add) return pickFile(add.dataset.addFile);
  return ticketClick(e);
});
