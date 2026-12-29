// Pause and play (src/pause.mjs): the icon in the tab of the open project, the button on Overview, the line under the
// tabs, and the click. On pause nothing new starts, and only these buttons pause and play.
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { $, hooks, route, sinceText, state, SWITCH_NAMES } from './shared.js';

export const pauseMarkHtml = (pause, now) => (pause?.paused ? markHtml('later', `On pause${pause.since ? ` since ${sinceText(pause.since, now)}` : ''}`) : '');

/** The button with its word, on Overview. `p` is { id, name, pause }. The name is for a screen reader: there is one button per project. */
export const pauseButtonHtml = (p, id = 'pause') =>
  (p?.pause ? `<button type="button" class="quiet pause" id="${esc(id)}" data-pause="${esc(p.id)}" data-paused="${!p.pause.paused}">${p.pause.paused ? 'Play' : 'Pause'}<span class="visually-hidden"> ${esc(p.name)}</span></button>` : '');

// The signs of a music player, in the colour of the tab: what they show is what a click does.
const SIGNS = { Pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', Play: 'M8 5l11 7-11 7z' };

/** The tab of the open project: its link and, next to it in the same box, the icon. A pause that is not known leaves the link alone. */
export function pauseTabHtml(link, p) {
  if (!p?.pause) return link;
  const does = p.pause.paused ? 'Play' : 'Pause';
  return `<span class="tab">${link}<button type="button" class="quiet pause" id="pause" data-pause="${esc(p.id)}" data-paused="${!p.pause.paused}" aria-label="${does} ${esc(p.name)}" title="${does}"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="${SIGNS[does]}"/></svg></button></span>`;
}

/** "Auto-fix waits too." with the names of what is on. */
function waits(auto) {
  const on = Object.entries(SWITCH_NAMES).filter(([which]) => auto?.[which].on).map(([, name], i) => (i ? name.toLowerCase() : name));
  return on.length ? ` ${on.join(' and ')} ${on.length > 1 ? 'wait' : 'waits'} too.` : '';
}

/** The line under the tabs of a project on pause; nothing while it plays. No amber: a pause asks nothing of the user. */
export function pauseLineHtml(d, now) {
  const { pause } = d ?? {};
  if (!pause?.paused) return '';
  return `<p class="pause-line">${pauseMarkHtml(pause, now)} Nothing new starts. What an agent is doing now it finishes. What you choose is kept until Play, and you can still merge.${waits(d.auto)}${pause.notice ? ` ${esc(pause.notice)}` : ''}</p>`;
}

// The projects a click is on its way for. Not `disabled`: a button that is disabled loses the keyboard.
const busy = new Set();
async function click(button) {
  const { pause: id, paused } = button.dataset;
  if (busy.has(id)) return;
  busy.add(id);
  try {
    const res = await fetch(`/api/projects/${id}/pause`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paused: paused === 'true' }) });
    $('said').textContent = res.ok ? (await res.json()).message : await res.text();
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    $('said').textContent = 'The board’s server did not answer. Reload the page to see whether it went through.';
  } finally {
    busy.delete(id);
  }
  // Clicked on Overview: what the page still holds of that project is from before, so opening it reads it again.
  if (state.data?.id === id && route().project !== id) state.data = null;
  await hooks.load();
  await hooks.overview();
}

globalThis.document?.addEventListener?.('click', (e) => {
  const button = e.target.closest?.('button[data-pause]');
  if (button) click(button);
});
