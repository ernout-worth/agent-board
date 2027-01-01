// The strip under the stories of a prototype: what is ticked, the question before a plan is asked, and what is said
// after it, in the place of the strip. Text in, text out. A story here is { id, title, epic }.
import { esc } from './markdown.js';

/** With more stories than this the architect may propose to do it in parts. */
export const ONE_PLAN_UP_TO = 10;

const stories = (n) => (n === 1 ? '1 story' : `${n} stories`);
const epicsOf = (ticked) => [...new Set(ticked.map((s) => s.epic))];
const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** The strip, or '' with nothing ticked. */
export function stripHtml(ticked) {
  if (!ticked.length) return '';
  const n = stories(ticked.length);
  return `<section class="pt-go" aria-label="What you ticked"><p><strong>${n} ticked</strong> <span class="muted">in ${esc(listed(epicsOf(ticked)))}</span></p><button type="button" id="pt-plan" data-pt-plan>Make a plan for ${n}</button><button type="button" class="quiet" id="pt-untick" data-pt-untick>Untick all</button></section>`;
}

/** The question. `paused`: the project is on pause. `busy`: the yes is on its way. */
export function askHtml(ticked, { paused = false, busy = false } = {}) {
  const epics = epicsOf(ticked);
  const title = `Make a plan for ${ticked.length === 1 ? 'this story' : `these ${ticked.length} stories`}?`;
  const groups = epics.map((e) => `<div><h3>${esc(e)}</h3><ul>${ticked.filter((s) => s.epic === e).map((s) => `<li><span class="ref">${esc(s.id)}</span> ${esc(s.title)}</li>`).join('')}</ul></div>`).join('');
  const why = [
    epics.length > 1 ? `They come from ${epics.length} epics` : '',
    ticked.length > ONE_PLAN_UP_TO ? `${epics.length > 1 ? 'there' : 'There'} are more than ${ONE_PLAN_UP_TO}` : '',
  ].filter(Boolean).join(' and ');
  const parts = why ? `<p class="muted">${why}, so the architect may propose to do it in parts.</p>` : '';
  const later = paused ? '<p class="muted">The project is on pause, so the architect starts after Play.</p>' : '';
  const off = busy ? ' disabled' : '';
  return `<section class="confirm pt-ask" id="pt-ask" tabindex="-1" role="group" aria-labelledby="pt-ask-title"><h2 id="pt-ask-title">${title}</h2><div class="pt-two">${groups}</div><p>The architect writes a plan with tickets. <strong>You read that plan and say yes to it first.</strong> Until then nothing is built, and there is no ticket.</p>${parts}${later}<p class="actions"><button type="button" id="pt-ask-yes" data-pt-yes${off}>${busy ? 'Asking…' : 'Yes, make the plan'}</button><button type="button" class="quiet" id="pt-ask-no" data-pt-no${off}>Cancel</button></p></section>`;
}

/** After the yes. `board` is the address of the tab Board. */
export const askedHtml = (n, board) => `<div class="pt-said" id="pt-said" tabindex="-1" role="status"><p><strong>Asked. The architect writes a plan for ${stories(n)}.</strong></p><p>When it is ready, the lead asks for your yes in the chat. Until then it stands on <a href="${esc(board)}">Board, under Brief</a>.</p><p class="muted">Changed your mind? Tell the lead which stories to take out.</p></div>`;

/**
 * When no plan was asked: the reason as the board gave it, and what is still ticked. `dropped`: a story left the ticks
 * because of that reason, so the others are named as the others.
 */
export function notAskedHtml(reason, { ticked = 0, dropped = false } = {}) {
  let still = '';
  if (ticked) still = `<p>${dropped ? 'The other' : 'Your'} ${stories(ticked)} ${ticked === 1 ? 'is' : 'are'} still ticked.</p>`;
  return `<div class="not-read" id="pt-refused" tabindex="-1" role="alert"><p><strong>No plan was asked.</strong> ${esc(reason)}</p>${still}</div>`;
}
