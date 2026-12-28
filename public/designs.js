// The tab Designs: what is typed and clicked there, and the panels it opens. What it shows is in designs-view.js.
import { briefHtml } from './brief-view.js';
import { designFor, designsViewHtml, listHtml, proposalUrl, srcOf } from './designs-view.js';
import { fileViewHtml } from './file-panel.js';
import { markHtml } from './marks.js';
import { esc } from './markdown.js';
import { $, foldsOf, href, keeps, render, route, state } from './shared.js';

/** The sketch an address on this tab names, in whichever design it is, or undefined. */
export const screenOf = (d, key) => d.designs.flatMap((x) => x.screens).find((x) => x.key === key);

/* What is typed under "Find a design", kept outside the page so a redraw keeps it. */
const found = { project: null, query: '' };
keeps(() => Boolean(found.query.trim()));
const options = (d) => ({ query: found.project === d.id ? found.query : '', folds: foldsOf(d) });
/** The page hands a screen its address without the item, so the design that is asked for is read from the address. */
export const designsHtml = (d, r) => designsViewHtml(d, { ...r, item: r.item ?? (globalThis.location ? route().item : null) }, options(d));

export const fit = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    const frame = target.querySelector('iframe');
    if (!frame) continue;
    if (target.matches('.screen')) frame.style.zoom = Math.min(1, contentRect.width / Number(frame.dataset.w));
    else frame.style.transform = `scale(${contentRect.width / Number(frame.dataset.w)})`;
  }
});

/** After another design is opened: its row is in sight in the list, and the design itself does not start above the window. */
function intoView(list, open) {
  const row = list?.querySelector('[aria-current]');
  if (row) {
    const [box, at] = [list.getBoundingClientRect(), row.getBoundingClientRect()];
    if (at.top < box.top || at.bottom > Math.min(box.bottom, innerHeight)) list.scrollTop += at.top - box.top - Math.min(box.height, innerHeight) / 3;
  }
  if (open.getBoundingClientRect().top < 0) open.scrollIntoView();
}

/**
 * Called before the page is drawn again; what it gives back is called after. The list stays scrolled where it was. The keyboard stays on
 * the control of this tab it was on; when that one is gone with the design it belonged to, it goes to the title of the design that is open now.
 */
export function keepFocus() {
  const view = $('view');
  const scrolled = view.querySelector('.design-list')?.scrollTop ?? 0;
  const was = view.querySelector('.design-open')?.dataset.open;
  const { id, selectionStart, selectionEnd } = document.activeElement ?? {};
  return () => {
    const open = view.querySelector('.design-open');
    const list = view.querySelector('.design-list');
    if (list) list.scrollTop = scrolled;
    if (open && open.dataset.open !== was) intoView(list, open);
    if (!id?.startsWith('design-')) return;
    const to = $(id) ?? $('design-title');
    to?.focus({ preventScroll: true });
    if (selectionStart != null) to?.setSelectionRange?.(selectionStart, selectionEnd);
  };
}

/** A sketch large, with the one before and the next. */
export function designHtml(x, d) {
  const src = esc(srcOf(x, d));
  const design = d.designs.find((z) => z.screens.includes(x));
  const at = design.screens.indexOf(x);
  const step = (id, label, to) => `<button type="button" class="quiet" id="${id}"${to ? ` data-screen="${esc(to.key)}"` : ' aria-disabled="true"'}>${label}</button>`;
  return `<header class="panel-head"><p><span class="ref">${esc(design.title)} · screen ${at + 1} of ${design.screens.length}</span></p><button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(x.title)}</h2><p><a href="${src}" target="_blank" rel="noopener">Open full size</a></p></header>
    <div class="screen"><iframe title="${esc(x.title)}" src="${src}" data-w="${Number(x.w)}" style="width:${Number(x.w)}px;height:${Number(x.h)}px"></iframe></div>
    ${design.screens.length > 1 ? `<p class="screen-steps">${step('screen-prev', '← Previous screen', design.screens[at - 1])}${step('screen-next', 'Next screen →', design.screens[at + 1])}</p>` : ''}`;
}

/** What an address of this tab opens in the panel: a sketch, the proposal of a design or its brief. Nothing for a design itself. */
export function designPanelHtml(d, item) {
  if (d.designs.some((x) => x.id === item)) return '';
  const screen = screenOf(d, item);
  if (screen) return designHtml(screen, d);
  const [, what, id] = /^(brief|proposal):(.+)$/.exec(item) ?? [];
  const design = d.designs.find((x) => x.id === id);
  if (!design) return '';
  if (what === 'proposal') {
    return design.proposal ? fileViewHtml(design.proposal, `${d.id}/designs/${design.id}/${design.proposal}/${design.proposalChangedAt}`, proposalUrl(design, d), (res) => res.text()) : '';
  }
  const brief = d.briefs.find((b) => b.slug === design.brief?.toLowerCase());
  if (!brief) return '';
  return `<header class="panel-head"><p class="muted">Brief</p><button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(brief.name)}</h2><p>${markHtml(brief.status === 'approved' ? 'holds' : 'later', brief.status === 'approved' ? 'Approved' : 'Draft')}</p></header>
    ${briefHtml(brief, d, 'panel-')}`;
}

/** Where the panel goes back to: the design it was opened on. */
export const closesTo = (d, item) => designFor(d, item)?.id ?? null;

/** To the sketch before or after the one in the panel, without a step in the history of the browser. */
function show(key, button) {
  const r = route();
  history.replaceState(null, '', href({ project: r.project, view: r.view, item: key }));
  render();
  $(button)?.focus();
}

/** True when the click in the panel was on the way to another sketch. */
export function screenClick(e) {
  const button = e.target.closest('.screen-steps button');
  if (!button) return false;
  if (button.dataset.screen) show(button.dataset.screen, button.id);
  return true;
}

/** The arrow keys go to the sketch before and after. */
export function screenKey(e) {
  const button = { ArrowLeft: 'screen-prev', ArrowRight: 'screen-next' }[e.key];
  if (!button || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || route().view !== 'designs') return;
  const to = $('panel').querySelector(`#${button}`)?.dataset.screen;
  if (!to) return;
  e.preventDefault();
  show(to, button);
}

$('view').addEventListener('input', (e) => {
  if (e.target.id !== 'design-find') return;
  const d = state.data;
  Object.assign(found, { project: d.id, query: e.target.value });
  $('design-rows').innerHTML = listHtml(d, route(), options(d));
});
$('view').addEventListener('change', (e) => {
  if (e.target.id !== 'design-pick') return;
  const r = route();
  location.hash = href({ project: r.project, view: r.view, item: e.target.value });
});
// The Board remembers the chosen epic per project; "Show them on Board" chooses it.
$('view').addEventListener('click', (e) => {
  const epic = e.target.closest('[data-show-epic]')?.dataset.showEpic;
  if (epic) localStorage.setItem(`epic:${state.data.id}`, epic);
});
