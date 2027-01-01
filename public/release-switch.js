// The block "By itself" on the card of an environment on Releases (AB-313): the switch "Release by itself" with its time,
// the question before it goes on, and why there is no switch. The server decides who can have it (src/release-switches.mjs).
import { esc } from './markdown.js';
import { partId as idOf, releaseNowHtml } from './release-block.js';
import { count } from './releases-view.js';
import { $, keeps, load, render, route, sinceText, state } from './shared.js';

const blank = () => ({ asking: null, editing: null, typed: null, busy: null, error: null, said: null });
let chosen = { project: null, ...blank() };
/** What the clicks chose on this project. Nothing of it follows to another one. */
export const switchState = (project) => (chosen.project === project ? chosen : { project, ...blank() });
// A question that is open or a time that is half typed is lost by a reload.
keeps(() => Boolean(chosen.asking || chosen.editing || chosen.busy));

const hhmm = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
/** What a typed time means for today, or that it is not a time. */
export function timeHint(typed, now = Date.now()) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(typed)) return 'The time of this computer. Write it as 07:00.';
  return typed > hhmm(new Date(now)) ? `The time of this computer. The first time is today at ${typed}.` : `The time of this computer. ${typed} has passed today, so the first time is tomorrow.`;
}

/** The sentence about a switch the board turned off, from `why` of one environment or `says` of the project. */
const TURNED_OFF = {
  outside: 'Release by itself was turned off: its file was changed outside the board. Turn it on again if you want it.',
  record: 'Release by itself is off: the board can’t tell that you set it. Turn it on again if you want it.',
  unread: 'The board could not read the file of this switch, so release by itself is off.',
  production: 'Release by itself was turned off: docs/releases.md now counts this environment as production.',
  unknown: 'Release by itself was turned off: docs/releases.md no longer says that this environment is for testing.',
  around: 'Release by itself was turned off: its path now touches that of production.',
  unclear: 'Release by itself was turned off: the board can no longer read a path in docs/releases.md, so it can’t tell whether this environment touches production.',
  unfollowable: 'Release by itself was turned off: docs/releases.md no longer says how the board can follow a release here.',
  nopath: 'Release by itself was turned off: docs/releases.md does not say in which folder production is.',
  gone: 'Release by itself was turned off: docs/releases.md did not name this environment for a while.',
};
export const goneText = (name) => `Release by itself of “${name}” was turned off: docs/releases.md no longer names it.`;

const NO_SWITCH = {
  never: () => '<p><strong>Never.</strong> An environment for customers has no switch: a release here is always your own step.</p>',
  unknown: () => '<p><strong>Kind not known.</strong> <code>docs/releases.md</code> does not say what kind of environment this is, so it counts as production: no switch. Is it only for testing? Ask the lead to write that down there.</p>',
  around: (env, auto) => `<p><strong>No switch.</strong> The path of this environment is the same as, inside or around that of <code>${esc(auto.with)}</code>, which counts as production.</p>`,
  unclear: (env, auto) => `<p><strong>No switch.</strong> The board can’t read the path of <code>${esc(auto.with)}</code> in <code>docs/releases.md</code>, so it can’t tell whether this environment shares a folder with production. Ask the lead to write one <code>path:</code> line with one folder.</p>`,
  nopath: (env, auto) => `<p><strong>No switch.</strong> <code>docs/releases.md</code> names no <code>path</code> for <code>${esc(auto.with)}</code>, which counts as production, so the board can’t tell whether this environment shares its folder. Ask the lead to add that line.</p>`,
  unfollowable: () => '<p><strong>No switch.</strong> The board could never follow a release here: <code>docs/releases.md</code> names no <code>path</code> and no <code>reports</code> for it. Ask the lead to add one of those lines.</p>',
};

const button = (env, part, text, data, cls = '', off = '') => `<button type="button"${cls ? ` class="${cls}"` : ''} id="${esc(idOf(env, part))}" data-rs="${data}" data-env="${esc(env)}"${off}>${text}</button>`;
const timeInput = (env, value, off) => `<input type="text" id="${esc(idOf(env, 'time'))}" class="rs-time" data-rs-time data-env="${esc(env)}" value="${esc(value)}" inputmode="numeric" maxlength="5" size="5" aria-describedby="${esc(idOf(env, 'hint'))}"${off}>`;

function questionHtml(env, auto, ui, now, off) {
  const typed = ui.typed ?? auto.at;
  const waits = auto.waits ? `<p>${count(auto.waits, 'ticket')} ${auto.waits === 1 ? 'waits' : 'wait'} now. ${auto.waits === 1 ? 'It goes' : 'They go'} at the first moment, not at once.</p>` : '';
  return `<div class="confirm" id="${esc(idOf(env, 'ask'))}" data-rs-ask data-env="${esc(env)}" tabindex="-1" role="group" aria-labelledby="${esc(idOf(env, 'asks'))}">
    <p id="${esc(idOf(env, 'asks'))}"><strong>Let <code>${esc(env)}</code> release by itself?</strong></p>
    <p><strong>When:</strong> once a day, at a moment the lead finds good, and when you click “Release now”. Only when there is something new, the tests pass and the project is not on pause.</p>
    <p><strong>Who does it:</strong> the lead, in the project’s own way and with its own checks. Where releasing is done with a pull request, the lead may merge that one without your click. The board only says when.</p>
    <p><strong>What you may notice:</strong> it can change while you are testing, and a new version can change or remove test data. The lead says so here first when that is known.</p>
    <p><strong>What it costs:</strong> some tokens for each release.</p>
    <p><label>Every day at ${timeInput(env, typed, off)}</label> <span class="muted" id="${esc(idOf(env, 'hint'))}">${esc(timeHint(typed, now))}</span></p>
    ${waits}
    <p>This is a brake against mistakes, not a lock: only your click here moves the switch, but the board can’t stop a release that someone starts outside it.</p>
    <p class="actions">${button(env, 'yes', ui.busy === env ? 'Turning on…' : 'Turn on', 'yes', '', off)}${button(env, 'no', 'Cancel', 'no', 'quiet', off)}</p></div>`;
}

/** The block of one environment, or nothing. `ui` is what `switchState` gives. */
export function releaseSwitchHtml(env, ui, now = Date.now()) {
  const auto = env.auto;
  if (!auto) return '';
  const { name } = env;
  const off = ui.busy ? ' disabled' : '';
  const told = [...new Set([auto.why, auto.on ? null : auto.says].map((key) => TURNED_OFF[key]).filter(Boolean))];
  const failed = auto.failed ? [`The board could not save this switch (${auto.failed}).`] : [];
  const said = ui.error?.env === name ? [ui.error.text] : [];
  const notices = [...told, ...failed, ...said].map((t) => `<p class="notice" role="alert">${esc(t)}</p>`).join('')
    + (told.length ? `<p>${button(name, 'ok', 'OK', 'ok', 'quiet', off)}</p>` : '');
  const block = (html) => `<div class="env-cell by-itself"><h3>By itself</h3>${html}</div>`;
  if (auto.show !== 'switch') {
    const why = NO_SWITCH[auto.show]?.(env, auto) ?? '';
    return why || notices ? block(`${why}${notices}`) : '';
  }
  const asking = ui.asking === name && !auto.on;
  const unbuilt = !auto.built;
  const label = `Release by itself: ${auto.on ? `on since ${esc(sinceText(auto.since, now))}` : 'off'}`;
  const attrs = `${unbuilt ? ` disabled aria-describedby="${esc(idOf(name, 'later'))}"` : off} aria-pressed="${auto.on}"${asking ? ' aria-expanded="true"' : ''}`;
  const head = `<p>${button(name, 'switch', label, 'switch', 'quiet', attrs)}${unbuilt ? ` <span class="muted later-word" id="${esc(idOf(name, 'later'))}">Coming later</span>` : ''}</p>`;
  if (asking) return block(`${head}${questionHtml(name, auto, ui, now, off)}${notices}`);
  if (!auto.on) {
    const after = ui.said?.env === name ? `<p class="muted">Nothing new is asked from now on.${ui.said.going ? ' The release that is going on goes on.' : ''}</p>` : '<p class="muted">Turn it on to release every day at a time you choose, and to get the button “Release now”.</p>';
    return block(`${head}${after}${notices}`);
  }
  const editing = ui.editing === name;
  const typed = ui.typed ?? auto.at;
  const time = editing
    ? `<p><label>Every day at ${timeInput(name, typed, off)}</label> ${button(name, 'save', 'Save', 'save', '', off)} ${button(name, 'keep', 'Cancel', 'keep', 'quiet', off)}</p><p class="muted" id="${esc(idOf(name, 'hint'))}">${esc(timeHint(typed, now))}</p>`
    : `<p>Every day at <strong>${esc(auto.at)}</strong> ${button(name, 'change', 'Change the time', 'change', 'link-like', off)}</p>`;
  // Why nothing is asked, or what comes next, and the button "Release now" (AB-314).
  const next = env.byNow && !editing ? releaseNowHtml(name, env.byNow, { now, busy: Boolean(ui.busy) }) : '';
  return block(`${head}${time}${next}<p class="muted">A brake against mistakes, not a lock.</p>${notices}`);
}

const envOf = (name) => state.data?.releases?.environments.find((e) => e.name === name);

/** Draws again and gives the keyboard to one part of the block of `env`. */
function draw(env, part) {
  render();
  if (part) $(idOf(env, part))?.focus();
}
const choose = (next, env, part) => {
  chosen = { project: route().project, ...blank(), ...next };
  draw(env, part);
};

/** Sends one click to the server and reads the page again. `focus` is the part that gets the keyboard back. */
async function send(env, body, focus = 'switch', to = 'switch') {
  const { project } = route();
  // "OK" of a notice sends "off" too, to a switch that is off already: that is no turning off.
  const turnsOff = body.on === false && Boolean(envOf(env)?.auto.on);
  chosen = { ...switchState(project), busy: env, error: null, said: null };
  draw();
  let failed = null;
  let message = '';
  try {
    const res = await fetch(`/api/projects/${project}/release-${to}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ environment: env, ...body }) });
    if (!res.ok) throw new Error(await res.text());
    message = (await res.json()).message;
  } catch (e) {
    failed = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether the switch moved.' : e.message;
  }
  await load();
  // Meanwhile the user may be on another project: what was said here does not follow.
  if (route().project !== project) return;
  // A click that failed keeps the question or the time, so it can be tried again.
  const kept = failed ? { asking: chosen.asking, editing: chosen.editing, typed: chosen.typed } : {};
  const said = !failed && turnsOff ? { env, going: envOf(env)?.report?.release?.state === 'going' } : null;
  chosen = { project, ...blank(), ...kept, said, error: failed ? { env, text: failed } : null };
  draw(env, focus);
  // A button that is held now takes no focus: then the switch gets it.
  if (document.activeElement !== $(idOf(env, focus))) $(idOf(env, 'switch'))?.focus();
  if (message && $('said')) $('said').textContent = message;
}

const timeOf = (env) => chosen.typed ?? envOf(env)?.auto.at;

export function releaseSwitchClick(e) {
  const at = e.target.closest('[data-rs]');
  if (!at || switchState(route().project).busy) return;
  const { rs, env } = at.dataset;
  // "OK" of a notice about an environment that is gone: there is no card to read it from.
  if (rs === 'ok') return send(env, { on: false });
  const auto = envOf(env)?.auto;
  if (!auto) return;
  // The focus on the question can move the page, so that "Turn on" comes under the pointer: a double click answers nothing.
  if (rs === 'yes' && e.detail > 1) return;
  if (rs === 'release') return send(env, {}, 'release', 'now');
  if (rs === 'switch') return auto.on ? send(env, { on: false }) : choose({ asking: env }, env, 'ask');
  if (rs === 'no') return choose({}, env, 'switch');
  if (rs === 'yes') return send(env, { on: true, at: timeOf(env) });
  if (rs === 'change') return choose({ editing: env }, env, 'time');
  if (rs === 'keep') return choose({}, env, 'change');
  if (rs === 'save') return send(env, { at: timeOf(env) }, 'change');
}

/** Keeps what is typed, so a page that reads again shows it, and says what it means. */
export function releaseSwitchInput(e) {
  if (!e.target.matches?.('[data-rs-time]')) return;
  chosen = { ...switchState(route().project), typed: e.target.value };
  const hint = $(idOf(e.target.dataset.env, 'hint'));
  if (hint) hint.textContent = timeHint(e.target.value);
}

/** Escape is "Cancel" while a question or the time is open, and Enter in the time of a switch that is on saves it. */
export function releaseSwitchKey(e) {
  const ui = switchState(route().project);
  // The listener is on the whole view: a question left open here takes no key of another screen.
  if (ui.busy || route().view !== 'releases') return;
  if (e.key === 'Enter' && ui.editing && e.target.matches?.('[data-rs-time]')) {
    e.preventDefault();
    return send(ui.editing, { at: timeOf(ui.editing) }, 'change');
  }
  const env = ui.asking ?? ui.editing;
  if (e.key !== 'Escape' || !env) return;
  // It is used up, so it closes nothing else.
  e.preventDefault();
  choose({}, env, ui.asking ? 'switch' : 'change');
}
