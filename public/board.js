// The tab Board: what is chosen, and the clicks. What it shows is in board-view.js.
import { positionOf, widens } from './auto-choice.js';
import { $, foldsOf, keeps, load, loadOverview, priorityUi, render, route, spot, state } from './shared.js';
import { askedMerge, boardViewHtml, openSwitch } from './board-view.js';
import { bringIntoView } from './place.js';

// "Needs you" and the one column are not remembered: they last while you are on the Board of one project. So do the epic
// a total chose (it goes with the column) and the lanes folded while a filter is on (they go when a filter changes).
const chosen = { project: null, needs: false, column: null, epic: null, folds: {}, part: '' };
// The switches: whose panel is open (and whether auto-fix was on then), the position of auto-merge that is asked about, the
// one that is being saved, and why the last click failed. `saidLive` and `read` go with the question that stands.
const switching = { open: null, was: undefined, asking: null, busy: null, error: null, saidLive: false, read: false };
const fresh = { saidLive: false, read: false };
const shut = { open: null, asking: null, error: null, ...fresh };
// A question that stands, or a choice on its way. A panel that only tells something holds nothing you would lose.
keeps(() => Boolean(switching.asking || switching.busy || (switching.open === 'fix' && !switching.was)));
function lapse(r) {
  if (r.view === 'board' && r.project === chosen.project) return;
  Object.assign(chosen, { project: r.view === 'board' ? r.project : null, needs: false, column: null, epic: null, folds: {} });
  Object.assign(switching, { ...shut, busy: null });
}
// Leaving the screen puts both off. This listens before app.js does, so the page is drawn without them.
for (const event of ['hashchange', 'popstate']) globalThis.addEventListener?.(event, () => {
  lapse(route());
  // A question about priority that was left open is gone on another screen (AB-209).
  Object.assign(priorityUi, { asking: null, failed: null });
});

/* The epic picked in the list is remembered per project, in this browser, for Board and Stories: 'all' is "all epics". */
const epicKey = () => `epic:${state.data.id}`;

export function boardHtml(d, r) {
  lapse({ view: 'board', project: d.id });
  // The part is chosen with the filter of docs-tab.js, one per project for every screen.
  const part = localStorage.getItem(`part:${d.id}`) ?? '';
  if (part !== chosen.part) Object.assign(chosen, { part, folds: {} });
  // What the tick box of AB-339 kept goes with it.
  const folds = foldsOf(d);
  if ('board/finished' in folds) {
    delete folds['board/finished'];
    localStorage.setItem(`lanes:${d.id}`, JSON.stringify(folds));
  }
  // A panel that lapsed is closed for good: it doesn't come back by itself, and holds nothing.
  if (switching.open && !openSwitch(d, switching)) switching.open = null;
  // A link on another screen can ask for one column: `data-want-spot="column-<id>"`, as for any place on another tab.
  if (spot.id?.startsWith('column-') && spot.address === location.hash) Object.assign(chosen, { column: spot.id.slice('column-'.length), epic: null, folds: {} });
  return boardViewHtml(d, r, { epic: chosen.epic ?? localStorage.getItem(`epic:${d.id}`), ofTotal: chosen.epic !== null, needs: chosen.needs, column: chosen.column, part, folds, filterFolds: chosen.folds, auto: switching, priorityUi });
}

/* Compact or Cards, remembered per project with what is folded. */
function keepView(view) {
  const folds = foldsOf(state.data);
  folds['board/cards'] = view === 'cards';
  localStorage.setItem(`lanes:${state.data.id}`, JSON.stringify(folds));
}

/** What a click chooses; false when the click is on none of the filters. */
function choose({ boardShow, boardColumn, boardTotal, boardLane, boardAll, boardHidden, boardClear, boardEverything }) {
  // The part itself is let go of by docs-tab.js, which hears the same click.
  if (boardEverything !== undefined) {
    Object.assign(chosen, { needs: false, column: null });
    localStorage.setItem(epicKey(), '');
  } else if (boardShow) chosen.needs = boardShow === 'needs' && !chosen.needs;
  else if (boardColumn) chosen.column = chosen.column === boardColumn ? null : boardColumn;
  else if (boardTotal) {
    // A total that is pressed lets go of its column.
    const epic = state.data.epics.length ? boardLane : null;
    const pressed = chosen.column === boardTotal && (epic === null || (chosen.epic ?? localStorage.getItem(epicKey())) === epic);
    Object.assign(chosen, { column: pressed ? null : boardTotal, epic });
  } else if (boardAll) chosen.column = null;
  else if (boardHidden) {
    Object.assign(chosen, { column: boardHidden, epic: null });
    if (boardClear !== undefined) localStorage.setItem(epicKey(), '');
  } else return false;
  // The epic of a total goes when its column goes.
  if (!chosen.column) chosen.epic = null;
  chosen.folds = {};
  return true;
}

/** A click that sets a switch: `body` is { on }, or { position } for auto-merge, with `accepted` for a live project, or what
    AB-259 adds: { notYet } and { seen }. Wider came past its question. `focus` gets the keyboard back; the panel stays open
    only with `stays`, and the question only with `asks`. */
async function turn(which, body, focus, stays = false, asks = null) {
  const { project } = chosen;
  Object.assign(switching, { busy: which, error: null });
  render();
  let said = '';
  let failed = null;
  try {
    const res = await fetch(`/api/projects/${project}/auto-${which}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    said = (await res.json()).message;
  } catch (e) {
    failed = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  await load();
  loadOverview(); // its mark per project is read again too
  // Meanwhile the user may be on another project or tab: what was said here does not follow.
  if (chosen.project !== project) return;
  Object.assign(switching, { asking: asks, busy: null, error: failed, ...fresh }, !stays && { open: null });
  render();
  $('said').textContent = said;
  $(focus)?.focus();
}

/** Opens or closes a question of auto-merge. `focus` gets the keyboard. */
function ask(asking, focus) {
  Object.assign(switching, { asking, error: null, ...fresh });
  render();
  $(focus)?.focus();
}

/** Opens the panel of one switch and brings it in sight: the column heads stay at the top and would lie over it. */
function show(which) {
  Object.assign(switching, shut, { open: which, was: state.data.auto.fix.on });
  render();
  const panel = $('switch-panel');
  panel?.focus({ preventScroll: true });
  const heads = $('view').querySelector?.('.heads');
  if (!panel?.scrollIntoView) return;
  const top = heads && getComputedStyle(heads).position === 'sticky' ? heads.offsetHeight : 0;
  panel.style.scrollMarginTop = `${top}px`;
  // One that doesn't fit is shown from its start: "nearest" would show its buttons and not the question.
  panel.scrollIntoView({ block: panel.offsetHeight > innerHeight - top ? 'start' : 'nearest' });
}

/** Closes the panel; the keyboard goes back to its switch. */
function close() {
  const { open } = switching;
  Object.assign(switching, shut);
  render();
  $(`auto-${open}`)?.focus();
}

const choosePosition = (position) => turn('merge', { position }, `auto-merge-${position}`, true);

$('view').addEventListener('click', (e) => {
  const button = e.target.closest('[data-switch], [data-switch-close], [data-auto-yes], [data-auto-no], [data-auto-off], [data-auto-ok], [data-merge], [data-merge-yes], [data-merge-no], [data-not-yet], [data-said-live], [data-back-ok]');
  if (!button || switching.busy) return;
  const { switch: which, switchClose, autoYes, autoNo, autoOff, autoOk, merge, mergeYes, mergeNo, accept, notYet, saidLive, backOk } = button.dataset;
  // The focus on the panel can move the page, so that a button comes under the pointer: a double click answers nothing.
  if ((which || autoYes || autoOff || merge || mergeYes || notYet !== undefined || saidLive !== undefined) && e.detail > 1) return;
  if (which) return openSwitch(state.data, switching) === which ? close() : show(which);
  if (switchClose !== undefined || autoNo) return close();
  if (autoYes) return turn(autoYes, { on: true }, `auto-${autoYes}`);
  if (autoOff) return turn(autoOff, { on: false }, `auto-${autoOff}`);
  if (autoOk) return turn(autoOk, { on: false }, `auto-${autoOk}`, true);
  // "Not yet" is kept, and the question for a project that isn't live follows.
  if (notYet !== undefined) return turn('merge', { notYet: true }, 'auto-merge-ask', true, switching.asking);
  // "Yes" is not kept: the question for live follows.
  if (saidLive !== undefined) {
    Object.assign(switching, { saidLive: true, error: null });
    render();
    return $('auto-merge-ask')?.focus();
  }
  if (backOk !== undefined) return turn('merge', { seen: true }, 'auto-merge', true);
  if (mergeYes) return accept !== undefined ? turn('merge', { position: mergeYes, accepted: true, ...(switching.saidLive && { saidLive: true }) }, `auto-merge-${mergeYes}`, true) : choosePosition(mergeYes);
  if (mergeNo !== undefined) return ask(null, `auto-merge-${switching.asking}`);
  if (merge) {
    const at = positionOf(state.data.auto.merge);
    // Narrower works at once, wider asks first. The position that holds closes a question.
    if (merge === at) return ask(null, `auto-merge-${merge}`);
    return widens(at, merge) ? ask(merge, 'auto-merge-ask') : choosePosition(merge);
  }
});

// The tick under the question for a live project: only then "Turn on anyway" works.
$('view').addEventListener('change', (e) => {
  if (e.target.dataset?.read === undefined) return;
  switching.read = e.target.checked;
  render();
  $('auto-merge-read')?.focus();
});

// Escape in the Board is "Cancel" while a question of auto-merge is open, and else closes the panel. It is used up, so it
// clears no filter too.
$('view').addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || switching.busy || !state.data?.auto || !openSwitch(state.data, switching)) return;
  e.preventDefault();
  const to = switching.open === 'merge' && askedMerge(state.data, switching.asking);
  if (to) ask(null, `auto-merge-${to}`);
  else close();
});

// A lane folded while a filter is on stays folded at the next redraw. "toggle" doesn't bubble, so it is caught on the way down.
$('view').addEventListener(
  'toggle',
  (e) => {
    const id = e.target.dataset?.filterFold;
    if (id) chosen.folds[id] = e.target.open;
  },
  true,
);

$('view').addEventListener('click', (e) => {
  const fold = e.target.closest('[data-fold]')?.dataset.fold;
  if (fold) for (const lane of $('view').querySelectorAll('.lane > details')) lane.open = fold === 'expand';
  const button = e.target.closest('[data-board-view], [data-board-show], [data-board-column], [data-board-total], [data-board-all], [data-board-hidden], [data-board-everything]');
  if (!button) return;
  if (button.dataset.boardView) keepView(button.dataset.boardView);
  else if (!choose(button.dataset)) return;
  const { id, dataset } = button;
  render();
  // The keyboard stays on what was pressed. Gone with what it did (the cross): the heading of that column.
  ($(id) ?? $(`column-${dataset.boardAll ?? dataset.boardHidden}`))?.focus();
});
/* Priority (AB-209), on Home and on Board. */
const PRIORITY = '[data-priority-give], [data-priority-yes], [data-priority-no], [data-priority-remove], [data-priority-seen]';

/** Draws again and gives the keyboard to what has the id. Is that gone, as the line "finished" is after "OK", then to the
    next thing of priority on the screen. */
function drawAt(id) {
  render();
  const to = $(id) ?? $('view').querySelector('[data-priority-give], [data-priority-remove]') ?? $('home-at-work');
  if (!to) return;
  to.focus();
  // Its lane may have moved to the top of Board: the keyboard has it already, so the focus alone does not move the page.
  bringIntoView(to);
  // The names of the columns stick to the top of Board: under them it is not in sight either.
  const heads = $('view').querySelector('.heads');
  if (heads && to.getBoundingClientRect().top < heads.getBoundingClientRect().bottom) to.scrollIntoView({ block: 'center' });
}

/** Gives the epic priority, or with null takes away the choice (and what was said about its end). */
async function sendPriority(epic, from) {
  const project = state.data.id;
  Object.assign(priorityUi, { busy: true, asking: null, failed: null });
  try {
    const res = await fetch(`/api/projects/${project}/priority`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ epic }) });
    if (!res.ok) priorityUi.failed = { at: `${project}/${from}`, why: await res.text() };
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    priorityUi.failed = { at: `${project}/${from}`, why: 'The board’s server did not answer. Reload the page to see whether it went through.' };
  }
  try {
    await load();
  } finally {
    priorityUi.busy = false;
  }
  // Meanwhile the user may be elsewhere.
  if (state.data?.id === project) drawAt(`priority-${from}`);
}

$('view').addEventListener('click', (e) => {
  const button = e.target.closest(PRIORITY);
  if (!button || priorityUi.busy) return;
  const { priorityGive: give, priorityYes: yes, priorityNo: no, priorityRemove: remove, prioritySeen: seen } = button.dataset;
  if (give) {
    // Another epic has it: asked first, with the keyboard on the answer that changes nothing.
    if (!state.data.priority) return sendPriority(Number(give), Number(give));
    Object.assign(priorityUi, { asking: `${state.data.id}/${give}`, failed: null });
    return drawAt('priority-no');
  }
  if (no) {
    priorityUi.asking = null;
    return drawAt(`priority-${no}`);
  }
  if (yes) return sendPriority(Number(yes), Number(yes));
  if (remove) return sendPriority(null, Number(remove));
  if (seen) return sendPriority(null, Number(seen));
});

$('view').addEventListener('change', (e) => {
  if (e.target.id !== 'epic') return;
  localStorage.setItem(epicKey(), e.target.value);
  Object.assign(chosen, { epic: null, folds: {} });
  render();
  $('epic')?.focus();
});
