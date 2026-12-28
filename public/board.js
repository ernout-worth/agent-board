// The tab Board: what is chosen, and the clicks. What it shows is in board-view.js.
import { $, foldsOf, render, route, spot, state } from './shared.js';
import { boardViewHtml } from './board-view.js';

// "Needs you" and the one column are not remembered: they last while you are on the Board of one project. So do the epic
// a total chose (it goes with the column) and the lanes folded while a filter is on (they go when a filter changes).
const chosen = { project: null, needs: false, column: null, epic: null, folds: {} };
function lapse(r) {
  if (r.view === 'board' && r.project === chosen.project) return;
  Object.assign(chosen, { project: r.view === 'board' ? r.project : null, needs: false, column: null, epic: null, folds: {} });
}
// Leaving the screen puts both off. This listens before app.js does, so the page is drawn without them.
for (const event of ['hashchange', 'popstate']) globalThis.addEventListener?.(event, () => lapse(route()));

/* The epic picked in the list is remembered per project, in this browser. */
const epicKey = () => `epic:${state.data.id}`;

export function boardHtml(d, r) {
  lapse({ view: 'board', project: d.id });
  // A link on another screen can ask for one column: `data-want-spot="column-<id>"`, as for any place on another tab.
  if (spot.id?.startsWith('column-') && spot.address === location.hash) Object.assign(chosen, { column: spot.id.slice('column-'.length), epic: null, folds: {} });
  return boardViewHtml(d, r, { epic: chosen.epic ?? localStorage.getItem(`epic:${d.id}`), ofTotal: chosen.epic !== null, needs: chosen.needs, column: chosen.column, folds: foldsOf(d), filterFolds: chosen.folds });
}

/** What a click chooses; false when the click is on none of the filters. */
function choose({ boardShow, boardColumn, boardTotal, boardLane, boardAll, boardHidden, boardClear }) {
  if (boardShow) chosen.needs = boardShow === 'needs' && !chosen.needs;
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
  const button = e.target.closest('[data-board-show], [data-board-column], [data-board-total], [data-board-all], [data-board-hidden]');
  if (!button || !choose(button.dataset)) return;
  const { id, dataset } = button;
  render();
  // The keyboard stays on what was pressed. Gone with what it did (the cross): the heading of that column.
  ($(id) ?? $(`column-${dataset.boardAll ?? dataset.boardHidden}`))?.focus();
});
$('view').addEventListener('change', (e) => {
  if (e.target.id !== 'epic') return;
  localStorage.setItem(epicKey(), e.target.value);
  Object.assign(chosen, { epic: null, folds: {} });
  render();
  $('epic')?.focus();
});
