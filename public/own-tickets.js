// What the board says about a minor finding that has its own ticket (D95). Text in, text out: the pages and `status` use it.
import { esc } from './markdown.js';

/** The ticket of this finding of the reviewer's report, or null. `card.ownTickets` is set by the board, by title. */
export const ownTicketOf = (card, f) => (card.ownTickets && Object.hasOwn(card.ownTickets, f?.title) ? card.ownTickets[f.title] : null);

/** [[ticket, how many findings have it]], in the order of the tickets. */
const perTicket = (card) => {
  const counts = new Map();
  for (const n of Object.values(card.ownTickets ?? {})) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a - b);
};
const words = (n) => (n === 1 ? '1 minor finding has its own ticket' : `${n} minor findings have their own ticket`);

/** "1 minor finding has its own ticket, #12." or ''. */
export const ownTicketText = (card) => perTicket(card).map(([ticket, n]) => `${words(n)}, #${ticket}.`).join(' ');

/** A link to the ticket on the board; without `url(number)` for it the number is plain text. */
const numberHtml = (n, url) => {
  const to = url?.(n);
  return to ? `<a href="${esc(to)}">#${esc(n)}</a>` : `#${esc(n)}`;
};

/** The same as the line, with each number a link. */
export const ownTicketLineHtml = (card, url) => perTicket(card).map(([ticket, n]) => `${words(n)}, ${numberHtml(ticket, url)}.`).join(' ');

/** "Own ticket #12" at the finding itself, or ''. */
export const ownTicketNoteHtml = (card, f, url) => {
  const n = ownTicketOf(card, f);
  return n == null ? '' : `<p class="own-ticket">Own ticket ${numberHtml(n, url)}</p>`;
};
