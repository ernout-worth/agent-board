// The tab Board: what is chosen, and the clicks. What it shows is in board-view.js.
import { $, foldsOf, render, route, spot, state } from './shared.js';
import { boardViewHtml } from './board-view.js';

// "Needs you" and the one column are not remembered: they last while you are on the Board of one project.
const chosen = { project: null, needs: false, column: null };
function lapse(r) {
  if (r.view === 'board' && r.project === chosen.project) return;
  Object.assign(chosen, { project: r.view === 'board' ? r.project : null, needs: false, column: null });
}
// Leaving the screen puts both off. This listens before app.js does, so the page is drawn without them.
for (const event of ['hashchange', 'popstate']) globalThis.addEventListener?.(event, () => lapse(route()));

/* The chosen epic is remembered per project, in this browser. */
const epicKey = () => `epic:${state.data.id}`;

export function boardHtml(d, r) {
  lapse({ view: 'board', project: d.id });
  // A link on another screen can ask for one column: `data-want-spot="column-<id>"`, as for any place on another tab.
  if (spot.id?.startsWith('column-') && spot.address === location.hash) chosen.column = spot.id.slice('column-'.length);
  return boardViewHtml(d, r, { epic: localStorage.getItem(`epic:${d.id}`), needs: chosen.needs, column: chosen.column, folds: foldsOf(d) });
}

/** What a click chooses; false when the click is on none of the filters. */
function choose({ boardShow, boardColumn, boardTotal, boardLane, boardAll, boardHidden, boardClear }) {
  if (boardShow) chosen.needs = boardShow === 'needs' && !chosen.needs;
  else if (boardColumn) chosen.column = chosen.column === boardColumn ? null : boardColumn;
  else if (boardTotal) {
    // A total that is pressed lets go of the column; the epic stays, as the list has it.
    const epic = state.data.epics.length ? boardLane : '';
    const pressed = chosen.column === boardTotal && (localStorage.getItem(epicKey()) ?? '') === epic;
    chosen.column = pressed ? null : boardTotal;
    if (!pressed) localStorage.setItem(epicKey(), epic);
  } else if (boardAll) chosen.column = null;
  else if (boardHidden) {
    chosen.column = boardHidden;
    if (boardClear !== undefined) localStorage.setItem(epicKey(), '');
  } else return false;
  return true;
}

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
  render();
  $('epic')?.focus();
});
