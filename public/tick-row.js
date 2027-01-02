// A row you can tick off (AB-261): the box with its words, and next to it the row that opens. The two are apart, so a
// click on the box never opens the row and each is its own stop for the keyboard. Only text in, text out.
import { esc } from './markdown.js';

/** The ids after a redraw are the same, so the keyboard stays where it was. */
export const tickId = (kind, name) => `tick-${kind}-${name}`;

/**
 * One row of a list. `words` say whether it is ticked (`note` is the date), `label` is the name of the box for a screen
 * reader. `head` and `body` are markup of the caller; `button` is the words of the button under the opened row, which
 * does what the box does.
 */
export function tickRowHtml({ kind, name, ticked, words, note = '', label, head, body, button, open = false }) {
  const id = tickId(kind, name);
  const data = `data-tick="${esc(kind)}" data-tick-name="${esc(name)}"`;
  return `<li class="tick-row${ticked ? ' ticked' : ''}"><label class="tick"><input type="checkbox" id="${esc(id)}" ${data} aria-label="${esc(label)}"${ticked ? ' checked' : ''}><span><b>${esc(words)}</b>${note ? ` <span class="muted">${esc(note)}</span>` : ''}</span></label><details data-fold-id="${esc(`tick/${kind}/${name}`)}"${open ? ' open' : ''}><summary id="${esc(id)}-row">${head}</summary><div class="tick-more">${body}<p class="actions"><button type="button" id="${esc(id)}-button" ${data} data-tick-to="${ticked ? 'off' : 'on'}">${esc(button)}</button></p></div></details></li>`;
}
