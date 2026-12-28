// What every screen shares: where the page is (the address and the data), and the small pieces they all draw with.
import { esc, markdown, safeUrl } from './markdown.js';
import { markHtml } from './marks.js';
import { allOpenOf, conflictBase } from './review.js';

export const $ = (id) => document.getElementById(id);

const VIEWS = [
  ['home', 'Home'],
  ['specs', 'Specs'],
  ['board', 'Board'],
  ['stories', 'Stories'],
  ['designs', 'Designs'],
];
/** The tabs of the project on screen: after Specs come the ones for its documents, if it has any, then Releases when it has a document about releases. */
export const viewsOf = (project) => {
  const docs = state.data && state.data.id === project ? (state.data.docs ?? []) : [];
  const feedback = state.data && state.data.id === project && state.data.feedback ? [['feedback', 'Feedback']] : [];
  const releases = state.data && state.data.id === project && state.data.releases ? [['releases', 'Releases']] : [];
  return [...VIEWS.slice(0, 2), ...docs.map((t) => [t.id, t.name]), ...releases, VIEWS[2], ...feedback, ...VIEWS.slice(3)];
};

export const state = { projects: [], data: null, seen: '', failed: null, overview: null };

/* ---------- address: #/project/view/item, or #/overview ---------- */
/** The overview is a place of its own, above the projects. The board opens there when the address is empty and there is more than one project. */
export const OVERVIEW = 'overview';
export function route() {
  const [rawProject, view, item] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const many = state.projects.length > 1;
  if ((rawProject === OVERVIEW && many) || (!rawProject && many)) return { project: null, view: OVERVIEW, item: null, overview: true };
  const project = state.projects.find((p) => p.id === rawProject)?.id ?? state.projects[0]?.id;
  return {
    project,
    view: viewsOf(project).some(([v]) => v === view) ? view : 'home',
    item: item || null,
  };
}
export const href = (r) => `#/${[r.project, r.view, r.item].filter(Boolean).map(encodeURIComponent).join('/')}`;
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
/** The place belongs to the address of its link: on any other one it is not wanted any more. */
export function lapseSpot() {
  if (spot.id && location.hash !== spot.address) spot.id = null;
}
/** `find` gives the element with an id. Nothing there yet (the project is still being read): it stays wanted. */
export function goToSpot(find) {
  const at = spot.id && find(spot.id);
  if (!at) return;
  spot.id = null;
  at.focus({ preventScroll: true });
  at.scrollIntoView();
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

// app.js fills these in, so a screen can ask for a redraw or a reload without importing app.js.
export const hooks = { render() {}, load: async () => {}, overview: async () => {}, navigate() {} };
export const render = () => hooks.render();
export const load = (options) => hooks.load(options);
/** Reads what waits in every project again, so the number at "Overview" follows an answer at once. */
export const loadOverview = () => hooks.overview();
export const navigate = () => hooks.navigate();
