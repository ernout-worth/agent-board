// The one sentence on the page after a merge from the board, and where the keyboard goes when a row of "Waiting for you" leaves.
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
// A row under a closed line (what is better merged later) is not on the screen, so the keyboard never goes there.
const waitingRows = () => [...$('view').querySelectorAll('.you .rows > li')].filter((li) => !li.closest?.('details:not([open])'));

// A row that left "Waiting for you" while its window was on top of Home, with the place it had.
let gone = null;
export const rowLeft = (url, place) => (gone = { url, place });

/**
 * After the panel closes the keyboard is on the row that opened it. The browser does that itself, unless the page was drawn again meanwhile.
 * A row that left while the panel was open counts as one that leaves now.
 */
export function focusRow(url) {
  const left = gone?.url === url ? gone : null;
  gone = null;
  if ($('view').contains(document.activeElement)) return;
  const row = waitingRows().find((li) => li.querySelector(ownLink(url)));
  if (!row && left) return focusNextRow(left.place, url);
  (row?.querySelector(ownLink(url)) ?? $('view').querySelector(`${linkTo(url)}:not(.waits-on a)`))?.focus();
}

/** The place of a ticket in "Waiting for you" on Home, -1 when it is not there. */
export const rowPlace = (url) => waitingRows().findIndex((li) => li.querySelector(ownLink(url)));

/** The same for the row of a choice, which has no link of its own: `to` is where its answer goes. */
export const choicePlace = (to) => waitingRows().findIndex((li) => li.querySelector(`.qa[data-to="${to}"]`));

/**
 * The row that took the place of the one that left (`url` is its ticket, when it had one), else the first one; the heading when nothing
 * waits any more. A choice gets the keyboard on its row and not on a control in it, so a second Enter answers nothing.
 */
export function focusNextRow(place, url) {
  const rows = waitingRows().filter((li) => !url || !li.querySelector(ownLink(url)));
  const row = rows[Math.max(place, 0)] ?? rows[0];
  const link = row && !row.matches?.('.choice') ? row.querySelector('a[href]') : null;
  const to = link ?? row ?? $('view').querySelector('.you h2');
  if (!to) return;
  if (!to.matches('a[href]')) to.tabIndex = -1;
  to.focus({ preventScroll: true });
  bringIntoView(row ?? to);
}

/** How much of the start of a row has to be on the screen for it to count as in view. */
const START = 150;
/** The page moves only when the start of the row is not in view, and then no further than needed. */
export function bringIntoView(el) {
  const { top, height } = el.getBoundingClientRect();
  const end = $('merged').hidden ? innerHeight : $('merged').getBoundingClientRect().top;
  if (top < 0 || top + Math.min(height, START) > end) el.scrollIntoView({ block: 'nearest' });
}
