// The marks of the board: one kind of status, one class and one sign, on every screen (docs/design/).
// Only text in, text out: no page needed, so a test can read the markup.
import { esc } from './markdown.js';

/** kind -> the class in style.css and the sign before the words. A screen reader skips the sign: the words say it. */
const MARKS = {
  you: { cls: 'waits' }, // Your yes, your answer or your choice is needed.
  holds: { cls: 'holds', sign: '✓' }, // In force, built, merged, covered.
  making: { cls: 'making' }, // An agent or a ticket is on it.
  open: { cls: 'open', sign: '✕' }, // Important and nothing is on it yet, a check fails, or a conflict.
  partly: { cls: 'partly', sign: '◐' }, // Some of it holds.
  later: { cls: 'later' }, // Not started, waits on something else, or not known.
  turn: { cls: 'turn' }, // Someone of the team has the turn.
};

export function markHtml(kind, text) {
  if (!Object.hasOwn(MARKS, kind)) throw new Error(`No mark of the kind "${kind}"`);
  const { cls, sign } = MARKS[kind];
  return `<span class="tag ${cls}">${sign ? `<span aria-hidden="true">${sign}</span> ` : ''}${esc(text)}</span>`;
}

/** The part of the product is not a status: a neutral tag with an outline, without a status colour. */
export const partTagHtml = (name) => `<span class="tag part">${esc(name)}</span>`;

export const starName = (n) => (n === 1 ? '1 star' : `${n} stars`);
/** One star of three, filled or not. The name of the group or of the button says it in words. */
export const starGlyph = (filled) => `<span aria-hidden="true">${filled ? '★' : '☆'}</span>`;
/** The stars something has, only to look at. */
export const starsHtml = (stars) => `<span class="stars" role="img" aria-label="${stars} of 3 stars">${[1, 2, 3].map((k) => starGlyph(k <= stars)).join('')}</span>`;
