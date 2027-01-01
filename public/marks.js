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
  elsewhere: { cls: 'elsewhere', sign: '↗' }, // Someone else has it in place, and the board did not see it itself. Never green.
  apart: { cls: 'apart', sign: '–' }, // Does not apply: no part of the count of what is right or missing.
};

export function markHtml(kind, text) {
  if (!Object.hasOwn(MARKS, kind)) throw new Error(`No mark of the kind "${kind}"`);
  const { cls, sign } = MARKS[kind];
  return `<span class="tag ${cls}">${sign ? `<span aria-hidden="true">${sign}</span> ` : ''}${esc(text)}</span>`;
}

// The calendar day of a time on this computer, so "1 day ago" means yesterday.
const dayOf = (time) => {
  const at = new Date(time);
  return Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
};
/** "New 6 days ago" or "Changed today" (AB-154): `changed` is { kind: 'new' | 'changed', at }. */
export function changedHtml(changed, now = Date.now()) {
  const days = Math.max(0, Math.round((dayOf(now) - dayOf(changed.at)) / 86_400_000));
  const when = days === 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`;
  return `<p class="rule-changed">${markHtml('later', `${changed.kind === 'new' ? 'New' : 'Changed'} ${when}`)}</p>`;
}

/** The part of the product is not a status: a neutral tag with an outline, without a status colour. */
export const partTagHtml = (name) => `<span class="tag part">${esc(name)}</span>`;

export const starName = (n) => (n === 1 ? '1 star' : `${n} stars`);
/** One star of three, filled or not. The name of the group or of the button says it in words. */
export const starGlyph = (filled) => `<span aria-hidden="true">${filled ? '★' : '☆'}</span>`;
/** The stars something has, only to look at. */
export const starsHtml = (stars) => `<span class="stars" role="img" aria-label="${stars} of 3 stars">${[1, 2, 3].map((k) => starGlyph(k <= stars)).join('')}</span>`;
