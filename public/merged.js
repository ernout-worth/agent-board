// After a merge from the board: the one sentence on the page, and where the keyboard goes.
import { $ } from './shared.js';

let said = null;

/** The sentence belongs to the project of the ticket: another page doesn't show it. */
export function sayMerged(project, text) {
  said = { project, text };
  $('said').textContent = text;
}
export function drawMerged(r) {
  const line = said && !r.overview && r.project === said.project ? said.text : '';
  $('merged').textContent = line;
  $('merged').hidden = !line;
}
export function forgetMerged() {
  said = null;
  $('merged').textContent = '';
  $('merged').hidden = true;
}

const linkTo = (url) => `a[href="${url}"]`;
const waitingRows = () => [...$('view').querySelectorAll('.you .rows > li')];

/** After the panel closes the keyboard is on the row that opened it. The browser does that itself, unless the page was drawn again meanwhile. */
export function focusRow(url) {
  if ($('view').contains(document.activeElement)) return;
  $('view').querySelector(linkTo(url))?.focus();
}

/** The place of a ticket in "Waiting for you" on Home, -1 when it is not there. */
export const rowPlace = (url) => waitingRows().findIndex((li) => li.querySelector(linkTo(url)));

/** The row that took the place of the merged one, else the first one; the heading when nothing waits any more. */
export function focusNextRow(place, url) {
  const rows = waitingRows().filter((li) => !li.querySelector(linkTo(url)));
  const row = rows[Math.max(place, 0)] ?? rows[0];
  const to = row?.querySelector('a[href]') ?? row ?? $('view').querySelector('.you h2');
  if (!to) return;
  if (!to.matches('a[href]')) to.tabIndex = -1;
  to.focus();
}
