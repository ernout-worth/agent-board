// What every screen shares: where the page is (the address and the data), and the small pieces they all draw with.
import { esc, markdown, safeUrl } from './markdown.js';
import { markHtml } from './marks.js';
import { allOpenOf, conflictBase } from './review.js';
import { tabsOf } from './tabs.js';

export const $ = (id) => document.getElementById(id);

/** The tabs of the project (the table is in tabs.js). While another project's data is still in the page: only what every project has. */
export const projectTabs = (project) => tabsOf(state.data?.id === project ? state.data : null);
/** The screens of the project, in the order of the tabs that hold them. */
export const viewsOf = (project) => projectTabs(project).flatMap((t) => t.screens.map((s) => [s.id, s.name]));

// `pages`: per project what this page showed last of it, to show at once when you go back.
// `writing`: per project how many clicks that write are still on their way.
export const state = { projects: [], data: null, seen: '', failed: null, overview: null, pages: new Map(), writing: new Map() };

/**
 * `fetch` that notes a click that writes something of a project. What the page kept of that project is from before the
 * click: it is not shown again, and nothing of it is kept until the answer is there.
 */
export function noteWrites(fetch) {
  return async (url, options) => {
    const id = options?.method === 'POST' && /^\/api\/projects\/([\w-]+)\//.exec(url)?.[1];
    if (!id) return fetch(url, options);
    state.writing.set(id, (state.writing.get(id) ?? 0) + 1);
    state.pages.delete(id);
    try {
      return await fetch(url, options);
    } finally {
      const left = state.writing.get(id) - 1;
      if (left) state.writing.set(id, left);
      else state.writing.delete(id);
      // Left before the answer came: opening it reads it again.
      if (route().project !== id && state.data?.id === id) state.data = null;
    }
  };
}

/* ---------- address: #/project/view/item, or #/overview ---------- */
/** The overview is a place of its own, above the projects. The board opens there when the address is empty and there is more than one project. */
export const OVERVIEW = 'overview';
export function route() {
  // What is chosen on a screen stands after a "?": a part of the address never holds a bare one.
  const [path, asked] = location.hash.replace(/^#\/?/, '').split('?');
  const [rawProject, view, item] = path.split('/').map(decodeURIComponent);
  const many = state.projects.length > 1;
  if ((rawProject === OVERVIEW && many) || (!rawProject && many)) return { project: null, view: OVERVIEW, item: null, overview: true };
  const project = state.projects.find((p) => p.id === rawProject)?.id ?? state.projects[0]?.id;
  const has = (id) => viewsOf(project).some(([v]) => v === id);
  return {
    project,
    // An address of Releases of a project that has no such screen opens Tests (AB-357).
    view: has(view) ? view : view === 'releases' && has('tests') ? 'tests' : 'home',
    item: item || null,
    ...(asked && { query: Object.fromEntries(new URLSearchParams(asked)) }),
  };
}
export const href = (r) => {
  const asked = String(new URLSearchParams(Object.entries(r.query ?? {}).filter(([, v]) => v)));
  return `#/${[r.project, r.view, r.item].filter(Boolean).map(encodeURIComponent).join('/')}${asked && `?${asked}`}`;
};
/** A good read of the overview ends a failure only when the overview is what is on screen: on a project's page the message of that project stays. */
export const overviewRead = (st, onOverview) => {
  if (onOverview) st.failed = null;
};
export const overviewHref = () => `#/${OVERVIEW}`;

/** A place on another tab that a link asks for, with `data-want-spot`: it gets the keyboard once that tab is drawn. */
export const spot = { id: null, address: null };
/** A click that opens the link in a new tab or window asks for nothing here. */
export function wantSpot(event) {
  const link = event.target.closest('[data-want-spot]');
  if (link && !(event.metaKey || event.ctrlKey || event.shiftKey)) Object.assign(spot, { id: link.dataset.wantSpot, address: link.hash });
}
/** A link with `data-open-folds` (a JSON list) has those folds of its project open when you arrive. */
export function openFolds(event) {
  const link = event.target.closest('a[data-open-folds]');
  if (!link) return null;
  const project = link.dataset.openProject;
  const folds = foldsOf({ id: project });
  for (const id of JSON.parse(link.dataset.openFolds)) folds[id] = true;
  try {
    localStorage.setItem(`lanes:${project}`, JSON.stringify(folds));
  } catch {
    // Without storage the stories start closed.
  }
  return project;
}
/** The place belongs to the address of its link: on any other one it is not wanted any more. */
export function lapseSpot() {
  if (spot.id && location.hash !== spot.address) spot.id = null;
}
/** `find` gives the element with an id. Nothing there yet (the project is still being read): it stays wanted.
 *  Says whether the place was reached, so that nothing moves the keyboard again. */
export function goToSpot(find) {
  const at = spot.id && find(spot.id);
  if (!at) return;
  spot.id = null;
  at.focus({ preventScroll: true });
  at.scrollIntoView();
  return true;
}

/* ---------- small pieces ---------- */
export const link = (url, text, cls = '') =>
  safeUrl(url) ? `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text);

export function ago(time) {
  const t = typeof time === 'number' ? time : Date.parse(time);
  if (!t) return 'unknown';
  const min = Math.round((Date.now() - t) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 60 * 24) return `${Math.round(min / 60)} h ago`;
  const days = Math.round(min / 1440);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}
/** "14:05" today, "28 Dec 14:05" before that: from when a switch is on. */
export function sinceText(time, now = Date.now()) {
  const at = new Date(time);
  const two = (n) => String(n).padStart(2, '0');
  const clock = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const day = at.toDateString() === new Date(now).toDateString() ? '' : `${at.getDate()} ${MONTHS[at.getMonth()]}${at.getFullYear() === new Date(now).getFullYear() ? '' : ` ${at.getFullYear()}`} `;
  return `${day}${clock}`;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const SWITCH_NAMES = { fix: 'Auto-fix', merge: 'Auto-merge' };
/** "Auto-fix: off" or "Auto-fix: on since 14:05": the same words on the page and in `status`. */
// Auto-merge has two positions that are on (AB-258).
export const switchText = (which, { on, since, all }, now) => `${SWITCH_NAMES[which]}: ${on ? `${which === 'merge' ? `${all === true ? 'almost all' : 'ordinary'} tickets, ` : ''}on since ${sinceText(since, now)}` : 'off'}`;
export const modelName = (m) => {
  const x = /claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(m ?? '');
  return x ? `${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}${x[3] ? `.${x[3]}` : ''}` : 'Unknown model';
};
const CHECKS = { pass: ['holds', 'Checks pass'], fail: ['open', 'Checks fail'], running: ['making', 'Checks running'], none: ['later', 'No checks'] };
export const checksTag = (s) => markHtml(...CHECKS[s]);
export const conflictTag = (pr) => (conflictBase(pr) ? markHtml('open', `Conflicts with ${conflictBase(pr)}`) : '');
export const openFindings = (card) => allOpenOf(card);

export const refOf = (card) => card.key ?? (card.number ? `#${card.number}` : card.pr ? `PR #${card.pr.number}` : 'Brief');

/* What you open and close is remembered per project, in this browser: { "lane id": true | false }. */
/** The question and the refusal of a button "Give priority" (AB-209), as long as the page is. */
export const priorityUi = { asking: null, busy: false, failed: null };

export const foldsOf = (d) => {
  try {
    return JSON.parse(localStorage.getItem(`lanes:${d.id}`)) ?? {};
  } catch {
    return {};
  }
};

const ICONS = {
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  cross: '<path d="m7 7 10 10M17 7 7 17"/>',
  ring: '<circle cx="12" cy="12" r="7.5"/>',
  flag: '<path d="M6 21V4M6 5h11l-2.5 3.5L17 12H6"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/>',
  ask: '<path d="M9 9a3 3 0 1 1 4.6 2.5c-1 .7-1.6 1.2-1.6 2.5"/><path d="M12 17.6v.1"/>',
  back: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
  arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
};
export const ic = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
export const inlineMd = (text, d) => markdown(text, d.repo).replace(/^<p>|<\/p>$/g, '');

export const sayHtml = (text) => `<div class="say"><pre><code>${esc(text)}</code></pre><button type="button" class="quiet" data-copy="${esc(text)}" aria-label="Copy the line: ${esc(text)}">Copy</button></div>`;

/** What you type after /team. */
export const refTo = (d) => d.code ?? d.id;

/** Older Windows programs don't save text as UTF-8. */
export async function textOfFile(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// What a reload would lose: each module that keeps something typed, ticked, asked or on its way says so here itself.
const keepers = [];
export const keeps = (has) => keepers.push(has);
export const somethingToLose = () => keepers.some((has) => has());

// app.js fills these in, so a screen can ask for a redraw or a reload without importing app.js.
export const hooks = { render() {}, load: async () => {}, overview: async () => {}, navigate() {} };
export const render = () => hooks.render();
export const load = (options) => hooks.load(options);
/** Reads what waits in every project again, so the number at "Overview" follows an answer at once. */
export const loadOverview = () => hooks.overview();
export const navigate = () => hooks.navigate();
