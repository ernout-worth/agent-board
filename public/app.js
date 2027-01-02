// The page: the address, loading the data, choosing the screen, and what all screens share.
// Each screen has its own file. Its drawing and what a click on it does are there; see the README.
import { esc } from './markdown.js';
import { noteNew } from './brief-view.js';
import { boardHtml } from './board.js';
import { designsHtml, fit, keepDesign } from './designs.js';
import { drawDocs, drawReleases, drawSpecs, forgetPart, partChosen } from './docs-tab.js';
import { drawAway, drawFeedback, inputShown } from './feedback-tab.js';
import { homeHtml } from './home.js';
import './drawing-point.js';
import { drawMerged } from './merged.js';
import { barCount, overviewHtml } from './overview.js';
import { pauseButtonHtml, pauseLineHtml, signHtml } from './pause.js';
import { renderPanel } from './panel.js';
import { keepPlace } from './place.js';
import { keepStart, prototypeHtml, storyShown } from './prototype.js';
import { pickChange, pickClick, pickKey, pickOf } from './prototype-act.js';
import { storiesHtml } from './stories.js';
import { drawTests } from './tests-tab.js';
import { plansHtml } from './team-plans.js';
import { teamHtml } from './team-tab.js';
import './setup.js';
import { $, ago, foldsOf, goToSpot, hooks, href, lapseSpot, noteWrites, openFolds, overviewHref, overviewRead, projectTabs, route, spot, state, wantSpot } from './shared.js';
import { tabRows } from './tabs.js';
import { backToPlace, keepPlaceFor, tabStore, versionLine, watchVersion } from './version.js';

// The page goes along with a new version of the board: every request of the page is watched, so this comes before the first.
const loadAgain = () => {
  keepPlaceFor(globalThis);
  location.reload();
};
globalThis.fetch = noteWrites(watchVersion({ fetch: globalThis.fetch.bind(globalThis), reload: loadAgain, store: tabStore(globalThis), show: versionLine($('version'), loadAgain) }));

const POLL_MS = 15_000;
// While a brief is being worked out, Home follows every decision.
const FOLLOW_MS = 3000;

function renderSync() {
  // Not the time or a message of the project you came from.
  const d = route().overview ? state.overview : state.data?.id === route().project ? state.data : null;
  // With what was saved before the board started, the time is of then, and the new reading is named next to it.
  $('sync').textContent = state.failed ? 'Not connected to the board' : d?.readAt ? `GitHub read ${ago(d.readAt)}${d.reading ? ' · Reading GitHub…' : ''}` : '';
  const problems = state.failed ? [state.failed] : route().overview ? [] : [...(d?.problems ?? []), ...(d?.notices ?? [])];
  $('problems').innerHTML = problems.map((p) => `<p class="notice" role="alert">${esc(p)}</p>`).join('');
}

let viewHtml = '';
const drawView = (d, r) => ({ home: homeHtml, specs: drawSpecs, feedback: drawFeedback, releases: drawReleases, tests: drawTests, board: boardHtml, stories: storiesHtml, designs: designsHtml, prototype: (d, r) => prototypeHtml(d, r, { folds: foldsOf(d), part: partChosen(d.id), show: storyShown.get(d.id), pick: pickOf(d.id) }), team: (d) => teamHtml(d, { folds: foldsOf(d) }), plans: (d, r) => plansHtml(d, r, { folds: foldsOf(d) }) })[r.view]?.(d, r) ?? drawDocs(d, r);

/** Scrolls the row, never the page, until the whole link is in view: a redraw while you read further down leaves you there. */
function keepInView(row, link) {
  if (!link) return;
  const [box, tab] = [row.getBoundingClientRect(), link.getBoundingClientRect()];
  if (tab.left < box.left) row.scrollLeft -= box.left - tab.left + 16;
  else if (tab.right > box.right) row.scrollLeft += tab.right - box.right + 16;
}

/** A row of tabs, or the bar with the projects, is written only when it changed, so the keyboard stays where it was. The current one is kept in sight when the row scrolls. */
const rowHtmls = {};
function drawRow(id, html) {
  const row = $(id);
  row.hidden = !html;
  if (rowHtmls[id] === html) return;
  rowHtmls[id] = html;
  const back = keepPlace(row);
  row.innerHTML = html;
  back();
  keepInView(row, row.querySelector('[aria-current]'));
}

// The browser leaves a link that is partly in view where it is. Only for the keyboard: a row that moves under the mouse loses the click.
for (const id of ['tabs', 'subtabs']) {
  $(id).addEventListener('focusin', (e) => e.target.matches(':focus-visible') && keepInView($(id), e.target));
}
// Another window size can cut off the current tab while the row itself is unchanged.
addEventListener('resize', () => {
  for (const id of ['tabs', 'subtabs']) keepInView($(id), $(id).querySelector('[aria-current]'));
});

function drawTabs(r) {
  const tabs = r.overview ? [] : projectTabs(r.project);
  const rows = tabRows(tabs, r.view, (view) => href({ project: r.project, view }));
  drawRow('tabs', rows.first);
  if (rows.label) $('subtabs').ariaLabel = rows.label;
  drawRow('subtabs', rows.second);
}

let barLinks = null;
let barSigns = [];
/**
 * The bar with the projects. When only signs changed they are replaced by themselves: the links stay, so the one with the
 * keyboard is not read out again each time the number at work changes.
 */
function drawBar(html, signs) {
  const links = signs.reduce((rest, sign) => rest.replace(sign, ''), html);
  const at = $('projects').querySelectorAll('.signs');
  if (links === barLinks && at.length === signs.length) {
    signs.forEach((sign, i) => sign !== barSigns[i] && (at[i].outerHTML = sign));
    rowHtmls.projects = html;
  } else drawRow('projects', html);
  barLinks = links;
  barSigns = signs;
}

let pausedHtml = '';
/** The address changed, and the page is drawn for it. */
let navigating = false;
function render() {
  const r = route();
  // Before the returns below: a page that is still being read must not keep the place of an earlier click.
  lapseSpot();
  // "Overview" comes first, above the projects, when there is more than one. Its number is words, so a screen reader hears it too.
  const overview = state.projects.length > 1 ? `<a href="${overviewHref()}"${r.overview ? ' aria-current="page"' : ''}>Overview ${barCount(state.overview)}</a>` : '';
  const open = !r.overview && state.data?.id === r.project ? state.data : null;
  // How each project stands: from its own data when it is open, else from the overview.
  const standsOf = (id) => (id === open?.id ? open : state.overview?.projects.find((p) => p.id === id));
  const signs = state.projects.map((p) => signHtml(standsOf(p.id)));
  const projectLink = (p, i) => `<a href="${esc(href({ project: p.id, view: r.overview ? 'home' : r.view }))}"${p.id === r.project ? ' aria-current="page"' : ''}>${esc(p.name)}${signs[i]}</a>`;
  drawBar(overview + state.projects.map(projectLink).join(''), signs);
  // The button first: it makes the row of tabs narrower, and the row then scrolls to the current tab.
  drawRow('pause-slot', open ? pauseButtonHtml(open) : '');
  drawTabs(r);
  // Only when it changed: a redraw would take the keyboard from a link or the Copy button in it.
  const line = pauseLineHtml(open);
  if (line !== pausedHtml) $('paused').innerHTML = pausedHtml = line;
  renderSync();
  drawMerged(r);
  drawAway();
  if (r.overview) return drawOverview();
  const d = state.data;
  if (!d || d.id !== r.project) return;
  document.title = `${d.name} · Agent board`;
  // What is chosen on a screen stands in the query of the address.
  const base = { project: r.project, view: r.view, query: r.query };
  const html = drawView(d, base);
  if (html !== viewHtml) {
    viewHtml = html;
    const design = keepDesign();
    const start = keepStart($);
    const back = keepPlace($('view'));
    $('view').innerHTML = html;
    for (const x of $('view').querySelectorAll('details')) x.defaultOpen = x.open;
    // The tick of an epic with only some of its stories ticked: no attribute says that.
    for (const x of $('view').querySelectorAll('input[data-some]')) x.indeterminate = true;
    back({ moved: navigating });
    design();
    start();
    fit.disconnect();
    for (const t of $('view').querySelectorAll('.thumb')) fit.observe(t);
  }
  renderPanel(d, r);
  if (r.view === 'feedback') inputShown(r.project);
  const reached = goToSpot($);
  // An epic that is gone by now: Stories opens at its top, not as far down as Home was.
  if (!reached && r.view === 'stories' && spot.id?.startsWith('epic-')) {
    spot.id = null;
    scrollTo(0, 0);
  }
  return reached;
}

/** The page of the overview. It is redrawn only when it changed, like the other pages. */
function drawOverview() {
  document.title = 'Overview · Agent board';
  if (!state.overview) {
    if (viewHtml !== 'loading') $('view').innerHTML = '<p class="empty">Reading the board…</p>';
    viewHtml = 'loading';
    return;
  }
  const html = overviewHtml(state.overview);
  if (html !== viewHtml) {
    viewHtml = html;
    const back = keepPlace($('view'));
    $('view').innerHTML = html;
    back();
    for (const x of $('view').querySelectorAll('details')) x.defaultOpen = x.open;
  }
  $('panel').open && $('panel').close();
}

// What waits in every project. It is read as often as the page of a project is, not on every click.
async function loadOverview({ refresh = false } = {}) {
  if (state.projects.length < 2) return;
  try {
    const res = await fetch(`/api/overview${refresh ? '?refresh' : ''}`);
    if (!res.ok) throw new Error(await res.text());
    const text = await res.text();
    overviewRead(state, route().overview);
    if (text !== state.overviewSeen) {
      state.overviewSeen = text;
      state.overview = JSON.parse(text);
    }
    render();
  } catch (e) {
    // A failed read of the overview is only worth a word when it is what is on the screen.
    if (route().overview) {
      state.failed = e instanceof TypeError ? 'The board’s server is not running. Start it again with start-board.cmd; this page picks it up by itself.' : e.message;
      renderSync();
    }
  }
}

async function load({ refresh = false } = {}) {
  const { project, overview } = route();
  if (overview) return loadOverview({ refresh });
  if (!project) {
    $('view').innerHTML = '<p class="empty">No projects yet. Use + to add one.</p>';
    return;
  }
  try {
    const res = await fetch(`/api/projects/${project}${refresh ? '?refresh' : ''}`);
    if (!res.ok) throw new Error(await res.text());
    const text = await res.text();
    if (route().project !== project) return;
    const changed = text !== state.seen;
    const sameProject = state.data?.id === project;
    state.failed = null;
    state.seen = text;
    state.data = JSON.parse(text);
    if (!state.writing.has(project)) state.pages.set(project, { text, data: state.data });
    noteNew(state.data);
    // The overview is read less often: what was just read of a project counts there too, so its sign is not behind when you leave it.
    const part = state.overview?.projects.find((p) => p.id === project);
    if (part) {
      const { auto, pause, atWork } = state.data;
      Object.assign(part, { auto, pause, atWork });
      state.overviewSeen = null;
    }
    if (state.data.projects) {
      const more = state.data.projects.length !== state.projects.length;
      state.projects = state.data.projects;
      // Of a project that is gone nothing is kept: its id can be given to another one.
      for (const id of state.pages.keys()) if (!state.projects.some((p) => p.id === id)) state.pages.delete(id);
      if (more) loadOverview();
    }
    // Cards glide to their new column when only the data changed.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || $('panel').open || document.hidden;
    // A second click before the first glide has begun skips it: that is no error.
    if (changed && sameProject && document.startViewTransition && !still) document.startViewTransition(render).ready.catch((e) => { if (e.name !== 'AbortError') throw e; });
    else render();
  } catch (e) {
    // Of a project you left in the meantime nothing is said.
    if (route().project !== project) return;
    state.failed = e instanceof TypeError ? 'The board’s server is not running. Start it again with start-board.cmd; this page picks it up by itself.' : e.message;
    renderSync();
  }
}


// "toggle" doesn't bubble, so it is caught on the way down.
$('view').addEventListener(
  'toggle',
  (e) => {
    const id = e.target.dataset?.foldId;
    // The overview shows more than one project, so a line there says which one it is of.
    const of = e.target.dataset?.foldProject;
    const project = of ? { id: of } : state.data;
    const folds = id && foldsOf(project);
    // Browsers also report a lane that is drawn open; only a real change is worth saving.
    if (!id || (folds[id] ?? e.target.defaultOpen) === e.target.open) return;
    folds[id] = e.target.open;
    localStorage.setItem(`lanes:${project.id}`, JSON.stringify(folds));
    // The page already shows this, so the next refresh has nothing to redraw.
    const r = route();
    viewHtml = r.overview ? overviewHtml(state.overview) : drawView(state.data, { project: r.project, view: r.view, query: r.query });
  },
  true,
);
$('view').addEventListener('click', wantSpot);
// The row of a changed prototype: its stories are open and shown when you arrive.
$('view').addEventListener('click', (e) => {
  const project = openFolds(e);
  if (!project) return;
  storyShown.delete(project);
  forgetPart(project);
});
// Team: a line of "Next to the 14 days before" goes to its block, and opens it, without leaving the screen (AB-132).
$('view').addEventListener('click', (e) => {
  const jump = e.target.closest('[data-team-jump]');
  if (!jump || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  const at = $(jump.dataset.teamJump);
  const fold = at.closest('details.tm-row');
  if (fold) fold.open = true;
  if (at.tagName !== 'SUMMARY') at.tabIndex = -1;
  at.focus({ preventScroll: true });
  at.scrollIntoView();
});
// The tab Prototype: which stories are shown, and on a narrow screen the way to how you open it.
$('view').addEventListener('click', (e) => {
  const show = e.target.closest('[data-story-show]');
  if (show) {
    storyShown.set(route().project, show.dataset.storyShow);
    render();
    $(`story-show-${show.dataset.storyShow}`)?.focus();
  }
  if (e.target.closest('[data-pt-jump]')) {
    $('pt-start')?.focus();
    $('pt-start')?.scrollIntoView();
  }
  pickClick(e);
});
$('view').addEventListener('change', (e) => pickChange(e));
$('view').addEventListener('keydown', (e) => pickKey(e));
// A copied line (the commands under /team) is on Home, on Specs and under the tabs after Play.
for (const id of ['view', 'paused']) {
  $(id).addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (!copy) return;
    await navigator.clipboard.writeText(copy.dataset.copy);
    copy.textContent = 'Copied';
    setTimeout(() => (copy.textContent = 'Copy'), 1500);
  });
}
$('refresh').addEventListener('click', async (e) => {
  e.target.disabled = true;
  $('sync').textContent = 'Reading GitHub…';
  await load({ refresh: true });
  e.target.disabled = false;
});
let openPart = route().view === 'specs' ? route().item : null;
/** Back on Specs: the block of that part, its name when it is in the middle, or else the button of the view (the list, when narrow). */
const backTo = (slug) => {
  const box = $(`part-${slug}`);
  if (box && (box.checkVisibility?.() ?? true)) return box;
  if ($('chosen-title')) return $('chosen-title');
  const button = $('view').querySelector('[data-specs-view][aria-pressed="true"]');
  return button?.offsetParent ? button : $('specs-view');
};
/** What the address shows: a project, or the overview. */
const onScreen = () => (route().overview ? 'overview' : route().project);
let shownOnScreen = null;
const navigate = () => {
  // A failed read says something of what you are leaving. Back there, the next read says it again.
  const moved = onScreen() !== shownOnScreen;
  if (moved) state.failed = null;
  shownOnScreen = onScreen();
  // A project this page showed before is there at once; `load` then brings what is new.
  const to = route();
  const kept = !to.overview && state.data?.id !== to.project && state.pages.get(to.project);
  // Where the keyboard was in the page, and which part stood in the middle: both are gone once it is drawn again.
  const held = $('view').contains?.(document.activeElement);
  const came = $('chosen-back')?.dataset?.focus?.slice('part-'.length);
  if (kept) {
    state.data = kept.data;
    state.seen = kept.text;
    viewHtml = '';
    $('view').innerHTML = '';
  }
  navigating = true;
  const landed = render();
  navigating = false;
  // The page is drawn again, so the keyboard goes to what was opened, or back to where it was, unless a link asked for another place.
  const part = route().view === 'specs' ? route().item : null;
  if (!landed && part !== openPart) (part ? $('detail-title') : backTo(openPart))?.focus();
  // Back and Forward between the whole product and a part in the middle: the name of that part, or the block you came from.
  // Only for who had the keyboard in the page, and a control that is still there keeps it.
  else if (!landed && held && !part && route().view === 'specs' && [document.body, $('chosen-title')].includes(document.activeElement)) {
    if ($('chosen-back')) $('chosen-title').focus();
    else if (came) backTo(came)?.focus();
  }
  openPart = part;
  if (route().overview) {
    if (moved || !state.overview) load();
  } else if (kept) {
    load();
  } else if (state.data?.id !== route().project) {
    viewHtml = '';
    $('view').innerHTML = '<p class="empty">Reading the board…</p>';
    load();
  } else if (moved) {
    load();
  }
};
addEventListener('hashchange', navigate);
addEventListener('popstate', navigate);

hooks.render = render;
// Draws the screen again although nothing changed: the test of every screen asks for it (e2e/place.e2e.mjs).
hooks.redraw = () => {
  viewHtml = '';
  render();
};
hooks.load = load;
hooks.overview = loadOverview;
hooks.navigate = navigate;

state.projects = await fetch('/api/projects').then((r) => r.json());
// The demo has invented projects, so there is nothing to add.
$('manage').hidden = state.projects[0]?.id === 'demo';
shownOnScreen = onScreen();
render();
await load();
backToPlace(globalThis);
// The number at "Overview" is there on every page, so the overview is read once the page of the project is.
if (!route().overview) loadOverview();
let loadedAt = Date.now();
setInterval(() => {
  // A brief opens on Home, or on top of Team (AB-356).
  const following = !route().overview && (route().view === 'home' || (route().view === 'team' && route().item?.startsWith('brief-'))) && state.data?.briefs.some((b) => b.status !== 'approved');
  // Also while the board reads anew what it showed from before its start.
  const soon = following || (route().overview ? state.overview : state.data)?.reading;
  if (document.hidden || Date.now() - loadedAt < (soon ? FOLLOW_MS : POLL_MS) - 100) return;
  loadedAt = Date.now();
  load();
  if (!route().overview) loadOverview();
}, FOLLOW_MS);
document.addEventListener('visibilitychange', () => {
  // The rings stand still in a page in the background.
  document.documentElement?.classList.toggle('away', document.hidden);
  if (document.hidden) return;
  load();
  if (!route().overview) loadOverview();
});
