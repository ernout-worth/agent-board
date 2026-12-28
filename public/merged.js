// After a merge from the board: the one sentence on the page, and where the keyboard goes.
import { $ } from './shared.js';

let said = null;

/**
 * Shows the sentence, or takes it away. While it is shown the page scrolls in `body`, above the sentence's strip, and otherwise in the
 * window (style.css). The page stays where it was scrolled to.
 */
function show(line) {
  const scrollers = [document.documentElement, document.body].filter(Boolean);
  const top = Math.max(0, ...scrollers.map((s) => s.scrollTop));
  const changes = $('merged').hidden === Boolean(line);
  $('merged').textContent = line;
  $('merged').hidden = !line;
  if (changes) for (const s of scrollers) s.scrollTop = top;
}

/** The sentence belongs to the project of the ticket: another page doesn't show it. */
export function sayMerged(project, text) {
  said = { project, text };
  $('said').textContent = text;
}
export function drawMerged(r) {
  show(said && !r.overview && r.project === said.project ? said.text : '');
}
export function forgetMerged() {
  said = null;
  show('');
}

const linkTo = (url) => `a[href="${url}"]`;
/** A row's own link to its ticket. A row can also link to the tickets it waits on: those never say whose row it is. */
const ownLink = (url) => `:scope > ${linkTo(url)}`;
const waitingRows = () => [...$('view').querySelectorAll('.you .rows > li')];

/** After the panel closes the keyboard is on the row that opened it. The browser does that itself, unless the page was drawn again meanwhile. */
export function focusRow(url) {
  if ($('view').contains(document.activeElement)) return;
  const row = waitingRows().find((li) => li.querySelector(ownLink(url)));
  (row?.querySelector(ownLink(url)) ?? $('view').querySelector(`${linkTo(url)}:not(.waits-on a)`))?.focus();
}

/** The place of a ticket in "Waiting for you" on Home, -1 when it is not there. */
export const rowPlace = (url) => waitingRows().findIndex((li) => li.querySelector(ownLink(url)));

/** The row that took the place of the merged one, else the first one; the heading when nothing waits any more. */
export function focusNextRow(place, url) {
  const rows = waitingRows().filter((li) => !li.querySelector(ownLink(url)));
  const row = rows[Math.max(place, 0)] ?? rows[0];
  const to = row?.querySelector('a[href]') ?? row ?? $('view').querySelector('.you h2');
  if (!to) return;
  if (!to.matches('a[href]')) to.tabIndex = -1;
  to.focus();
}
