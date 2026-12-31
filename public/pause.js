// Pause and play (src/pause.mjs): the button next to the tabs and on Overview, the line under the tabs, and the click. On
// pause nothing new starts, and only these buttons pause and play. Here too: the sign after the name of each project, which
// says how it stands and never what a click does (AB-221).
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { $, hooks, refTo, route, sayHtml, sinceText, state, SWITCH_NAMES } from './shared.js';

export const pauseMarkHtml = (pause, now) => (pause?.paused ? markHtml('later', `On pause${pause.since ? ` since ${sinceText(pause.since, now)}` : ''}`) : '');

/** The button with its word. `p` is { id, name, pause }. The name is for a screen reader: there is one button per project. */
export const pauseButtonHtml = (p, id = 'pause') =>
  (p?.pause ? `<button type="button" class="quiet pause" id="${esc(id)}" data-pause="${esc(p.id)}" data-paused="${!p.pause.paused}">${p.pause.paused ? 'Play' : 'Pause'}<span class="visually-hidden"> ${esc(p.name)}</span></button>` : '');

/** What is on, by name: ["Auto-fix", "auto-merge"]. Empty when nothing is. */
const namesOn = (auto) => Object.entries(SWITCH_NAMES).filter(([which]) => auto?.[which].on).map(([, name], i) => (i ? name.toLowerCase() : name));

/** "Auto-fix waits" with the names of what is on, or "". */
export function waitWords(auto) {
  const on = namesOn(auto);
  return on.length ? `${on.join(' and ')} ${on.length > 1 ? 'wait' : 'waits'}` : '';
}

const ICONS = {
  pause: '<path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/>',
  fix: '<path transform="rotate(45 12 12) translate(-1.2 -1.2) scale(1.1)" d="M10 1V6.5h4V1A5.8 5.8 0 0 1 14.5 11.8V20.6a2.5 2.5 0 0 1-5 0V11.8A5.8 5.8 0 0 1 10 1z"/>',
  merge: '<path d="M6 3.5l14 8.5-14 8.5z"/>',
  play: '<path d="M6.5 4l12.5 8-12.5 8z"/>',
  mergeAll: '<path d="M2.5 5l9.5 7-9.5 7zM12 5l9.5 7-9.5 7z"/>',
};
// Each state has a shape of its own, so colour is never the only signal. Green is what is in force.
const icon = (name, kind = '') => `<svg${kind} viewBox="0 0 24 24" ${name === 'play' ? 'fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"' : 'fill="currentColor"'} aria-hidden="true">${ICONS[name]}</svg>`;
export const switchIcon = (which) => `<span class="signs">${icon(which)}</span>`;
/** The sign in a switch on Board (AB-334): an outline is off, filled and green is on, two triangles are the widest. */
export const switchSignHtml = (which, { on = false, all = false } = {}) =>
  (on ? icon(all ? 'mergeAll' : which, ' class="go"') : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">${ICONS[which]}</svg>`);

/** How a project stands, as { icons, words }. Null when the pause or the switches are not known. */
function standing({ pause, auto } = {}) {
  if (!pause || !auto || auto.unread) return null;
  if (pause.paused) {
    const waiting = waitWords(auto);
    return { icons: icon('pause'), words: waiting ? `On pause, ${waiting[0].toLowerCase()}${waiting.slice(1)}.` : 'On pause.' };
  }
  const on = Object.keys(SWITCH_NAMES).filter((which) => auto[which].on);
  if (!on.length) return { icons: icon('play'), words: 'Playing, auto-fix and auto-merge are off.' };
  return { icons: on.map((which) => icon(which, ' class="go"')).join(''), words: `${namesOn(auto).join(' and ')} ${on.length > 1 ? 'are' : 'is'} on.` };
}

/**
 * The sign after the name of a project: how it stands, and a ring while someone is at work there. `p` is the project's
 * data or its part of the overview; without one, or with nothing known, the room stays, so no name moves later.
 */
export function signHtml(p) {
  const stands = standing(p);
  const work = p?.atWork > 0;
  const words = [stands?.words, work && `${p.atWork} at work.`].filter(Boolean).join(' ');
  if (!words) return '<span class="signs"></span>';
  return `<span class="signs${work ? ' work' : ''}" title="${esc(words)}">${stands?.icons ?? ''}<span class="visually-hidden"> ${esc(words)}</span></span>`;
}

/** "Auto-fix waits too." with the names of what is on. */
const waits = (auto) => (waitWords(auto) ? ` ${waitWords(auto)} too.` : '');

const many = (n) => (n === 1 ? '1 is finishing its step' : `${n} are finishing their step`);
const STILL = 'Stands still: nobody is at work.';

/** Who is still at work, in words. `name` draws one session; `status` uses the titles as they are. */
export function standsText(stands, name = (s) => s.title) {
  if (stands.kind === 'still') return STILL;
  if (stands.kind === 'work') return `${many(stands.at.length)}: ${stands.at.map(name).join(', ')}.`;
  return `Can’t tell whether it stands still: ${stands.why}.`;
}

function standsHtml(stands) {
  if (!stands) return '';
  if (stands.kind === 'still') return ` ${markHtml('holds', STILL)}`;
  if (stands.kind === 'unknown') return ` ${esc(standsText(stands))}`;
  return ` ${standsText(stands, (s) => `<a href="${esc(s.link)}">${esc(s.title)}</a>`)}`;
}

/** The same without the titles, for Overview. */
export function standsShortHtml(stands) {
  if (!stands) return '';
  if (stands.kind === 'still') return ` ${markHtml('holds', 'Stands still')}`;
  return ` <span class="muted">${stands.kind === 'work' ? `${stands.at.length} finishing` : 'Can’t tell'}</span>`;
}

// After Play, while the lead may still take it (`playStage` in src/pause.mjs). Nothing is asked of you then.
const ON_ITS_WAY = { soon: 'Play is on. The lead hears it within a minute or two.', busy: 'Play is on. The lead is busy and hears it after this step.' };

/** The line under the tabs: what a pause means and who is still at work, or after Play where that stands until the lead has it. */
export function pauseLineHtml(d, now) {
  const { pause } = d ?? {};
  const unread = (pause?.unread ?? []).map((line) => ` ${esc(line)}`).join('');
  // No amber: a pause asks nothing of the user.
  if (pause?.paused) return `<p class="pause-line">${pauseMarkHtml(pause, now)} Nothing new starts. What an agent is doing now it finishes. What you choose is kept until Play, and you can still merge.${waits(d.auto)}${pause.notice ? ` ${esc(pause.notice)}` : ''}${standsHtml(pause.stands)}${unread}</p>`;
  if (pause?.playWaits && ON_ITS_WAY[pause.playStage]) return `<p class="pause-line">${ON_ITS_WAY[pause.playStage]}${unread}</p>`;
  if (pause?.playWaits) return `<div class="pause-line"><p>The lead has not picked up Play yet. Is no chat with the lead open? Paste this in a new session in Claude desktop, in the agent-board folder.${unread}</p>${sayHtml(`/team ${refTo(d)}`)}</div>`;
  return unread ? `<p class="pause-line">${unread.trim()}</p>` : '';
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
