// The screen Input: accept, reject, make a ticket and give stars, the filters, and the panel "Add". What it draws is in input.js.
import { partChosen } from './docs-tab.js';
import { addHtml, inputHtml, SHOWN } from './input.js';
import { esc } from './markdown.js';
import { mapWithModules } from './parts.js';
import { $, ago, href, ic, keeps, load, render, route, state } from './shared.js';

// Per project: the report that is being rejected with the reason typed so far, and what a click could not do.
const fbDrafts = new Map();
const noDraft = () => ({ rejecting: null, reason: '', error: null, notice: null, busy: false });
const fbOf = (project) => fbDrafts.get(project) ?? fbDrafts.set(project, noDraft()).get(project);
// What is typed in the panel "Add", per project. Cancel, Escape and "Add to the list" let it go; going to another page only closes the panel.
const drafts = new Map();
let adding = null; // the project whose panel is open
let shownAt = null; // the address at which the panel was opened by itself
// What the bar shows, per project, as long as the page is, and what was said after something was added.
const shownOf = new Map();
const shownFor = (project) => shownOf.get(project) ?? shownOf.set(project, { kind: '', more: new Set(), unfolded: new Set(), notice: null }).get(project);
const holds = (x) => x.busy || x.text.trim() || x.part || x.stars || x.kind !== 'idea';
keeps(() => [...fbDrafts.values()].some((x) => x.busy || x.reason.trim()) || [...drafts.values()].some(holds));
export const drawFeedback = (d, r) => {
  const { kind, more, unfolded, notice } = shownFor(d.id);
  return inputHtml(d, r, d.feedback, route().item, Object.fromEntries(d.columns.map((c) => [c.id, c.title])), { ic, href, ago, fb: fbOf(d.id), kind, more, unfolded, notice, part: partChosen(d.id) });
};

const modules = () => mapWithModules(state.data?.map?.text)?.modules ?? [];
function drawAdd(focus) {
  $('add').innerHTML = addHtml(drafts.get(adding), modules());
  if (focus) $(focus)?.focus();
}

function openAdd() {
  adding = state.data.id;
  if (!drafts.has(adding)) drafts.set(adding, { kind: 'idea', text: '', part: '', stars: 0, busy: false, error: null });
  shownFor(adding).notice = null;
  const draft = drafts.get(adding);
  // You see the failure here, so the line about it goes.
  const failed = draft.away;
  draft.away = false;
  drawAway();
  drawAdd();
  $('add').showModal();
  $(failed ? 'add-text' : `add-kind-${draft.kind}`)?.focus();
  render();
}

let awayHtml = '';
/**
 * What could not be added while you were on another page: a line above the page you are on, until Input has shown it.
 * Written only when it changed, so a screen reader hears it once. Of a project that left the board nothing is said.
 */
export function drawAway() {
  const lines = [...drafts].filter(([, x]) => x.away).map(([project, x]) => {
    const name = state.projects.find((p) => p.id === project)?.name;
    if (!name) return '';
    const what = x.text.trim().replace(/\s+/g, ' ');
    const short = `“${what.length > 60 ? `${what.slice(0, 60)}…` : what}”`;
    return `<p class="notice" role="alert">${esc(x.unknown ? `It is not known whether ${short} was added to ${name}.` : `${short} was not added to ${name}.`)} ${esc(x.error)} <a href="${esc(href({ project, view: 'feedback' }))}">Open it on Input</a></p>`;
  });
  const html = lines.join('');
  if (html !== awayHtml) $('add-failed').innerHTML = awayHtml = html;
}

/** Input of `project` is on screen: it opens the text again that could not be added while you were away. */
export function inputShown(project) {
  if (!drafts.get(project)?.away || ['add', 'panel', 'setup'].some((id) => $(id).open)) return;
  openAdd();
  shownAt = location.hash;
}

/** Closes the panel. `keep`: what is typed stays for the next time. The keyboard goes back to "Add". */
function closeAdd({ keep = false } = {}) {
  if (!keep) drafts.delete(adding);
  adding = null;
  if ($('add').open) $('add').close();
  $('input-add')?.focus();
}

/** Send what is in the panel. The server checks everything again on fresh GitHub data. */
async function send() {
  const project = adding;
  const draft = drafts.get(project);
  if (!draft || draft.busy) return;
  Object.assign(draft, { busy: true, error: null, unknown: false });
  drawAdd();
  try {
    const res = await fetch(`/api/projects/${project}/ideas`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: draft.kind, text: draft.text, part: draft.part, stars: draft.stars }) });
    if (!res.ok) throw new Error(await res.text());
    // The answer is also on screen, above the list: "the lead was not told" must not go unseen.
    const { message } = await res.json();
    $('said').textContent = message;
    shownFor(project).notice = message;
    // What was added is not left behind "Show more".
    for (const group of ['unrated', 'rated']) shownFor(project).more.add(group);
    drafts.delete(project);
  } catch (e) {
    // No answer is not a refusal: the issue may be on GitHub already.
    const unknown = e instanceof TypeError;
    Object.assign(draft, { busy: false, unknown, error: unknown ? 'The board’s server did not answer. Look in the list before you add it again.' : e.message });
    if (adding === project) {
      // A second Escape closes a dialog, whatever the page says, so it is opened again: the failure must be seen.
      if (!$('add').open) $('add').showModal();
      drawAdd('add-text');
    } else {
      // You left the page while it was on its way.
      draft.away = true;
      drawAway();
      if (route().view === 'feedback' && state.data?.id === route().project) inputShown(route().project);
    }
    return;
  }
  await load();
  render();
  if (adding === project) closeAdd();
}

/** The group a row is drawn in, and the numbers of its rows. */
const rowsIn = (group) => [...$('view').querySelectorAll(`.${group} .in-row`)].map((li) => li.dataset.n);
function placeOf(n) {
  const group = $('view').querySelector(`.in-row[data-n="${n}"]`)?.closest('.in-group')?.classList[1];
  return group ? { group, rows: rowsIn(group) } : null;
}
/** After a click the keyboard stays on the row, or on the one next to it when the row left its group. */
function backTo(n, was) {
  const now = was ? rowsIn(was.group) : [];
  const key = String(n);
  const at = was?.rows.indexOf(key);
  const next = now.includes(key) ? key : was && [...was.rows.slice(at + 1), ...was.rows.slice(0, at).reverse()].find((x) => now.includes(x));
  // Without "Add", as where nothing goes to GitHub, the line about the empty list or the first filter takes the keyboard.
  const view = $('view');
  (view.querySelector(`#input-row-${next ?? n}`) ?? view.querySelector(`#input-asked-${n}`) ?? view.querySelector('#input-add') ?? view.querySelector('#input-none') ?? view.querySelector('#input-kind-all'))?.focus();
}

/** Accept, reject, make a ticket of, or give stars to report `n`. The server checks everything again on fresh GitHub data. */
async function feedbackAct(n, path, body, focus) {
  const project = state.data.id;
  let fb = fbOf(project);
  if (fb.busy) return;
  const was = placeOf(n);
  const control = document.activeElement?.id;
  let refused = false;
  // Stars leave a rejection you are typing on another row as it is.
  const stars = 'stars' in body;
  fb.busy = true;
  fb.error = null;
  fb.notice = null;
  delete fb.retry;
  render();
  try {
    const res = await fetch(`/api/projects/${project}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    if (stars) fb.busy = false;
    else fbDrafts.set(project, noDraft());
    // A dropped point leaves no trace on this screen, so it is said what became of it.
    if (path.endsWith('/drop')) shownFor(project).notice = `Dropped “${body.title}”. Tests says so.`;
  } catch (e) {
    refused = true;
    // Reject or Cancel pressed while this was on its way made a new draft: the failure goes in that one.
    fb = fbOf(project);
    fb.busy = false;
    const msg = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
    if (stars) Object.assign(fb, { notice: e instanceof TypeError ? msg : `The stars were not saved: ${msg}`, at: n, retry: body.stars });
    else if (fb.rejecting === n) fb.error = msg;
    else Object.assign(fb, { notice: msg, at: n });
  }
  await load();
  render();
  // You are on another project by now: the keyboard is not moved there.
  if (state.data?.id !== project) return;
  if (focus) {
    // The row moved to another group, maybe behind "Show more": show it, so the keyboard stays on it.
    if (stars && !$('view').querySelector(focus)) {
      for (const group of ['unrated', 'rated']) shownFor(project).more.add(group);
      render();
    }
    // Not when you went on to something else while it was saved, such as the reason on another row.
    const now = document.activeElement;
    if (!now || now === document.body || `#${now.id}` === focus) {
      $('view').querySelector(focus)?.focus();
      if (refused) showRefusal();
    }
    return;
  }
  // Not when you have gone on to something else in the meantime.
  if (document.activeElement && document.activeElement !== document.body) return;
  // Refused: back to the button you pressed, next to what went wrong.
  const pressed = refused && control ? $(control) : null;
  if (pressed) pressed.focus();
  else backTo(n, was);
  if (refused) showRefusal();
}
/** On a small screen the message under the buttons can fall just outside. */
const showRefusal = () => $('view').querySelector('.in-row > .notice')?.scrollIntoView({ block: 'nearest' });
$('view').addEventListener('click', (e) => {
  if (e.target.closest('[data-in-add]')) return openAdd();
  const kind = e.target.closest('[data-in-kind]');
  if (kind) {
    shownFor(state.data.id).kind = kind.dataset.inKind;
    render();
    return $(kind.id)?.focus();
  }
  const more = e.target.closest('[data-in-more]')?.dataset.inMore;
  if (more) {
    shownFor(state.data.id).more.add(more);
    render();
    // On to the first of the rows that came.
    return $('view').querySelectorAll(`.in-${more} .in-name`)[SHOWN]?.focus();
  }
  if (e.target.closest('[data-in-all]')) {
    shownFor(state.data.id).kind = '';
    // The list "Part" is the one of ADR and Design system, so it is set there.
    const list = $('part-filter');
    if (list) {
      list.value = '';
      list.dispatchEvent(new Event('change', { bubbles: true }));
    } else render();
    return $('input-kind-all')?.focus();
  }
  // A click on the number it has takes the stars away.
  const star = e.target.closest('[data-star]');
  if (star) {
    const n = Number(star.dataset.n);
    const k = Number(star.dataset.star);
    const has = state.data.feedback.items.find((x) => x.number === n)?.stars;
    return feedbackAct(n, `feedback/${n}/stars`, { stars: has === k ? 0 : k }, `#input-star-${k}-${n}`);
  }
  const again = e.target.closest('[data-star-again]');
  if (again) {
    const n = Number(again.dataset.n);
    const stars = Number(again.dataset.starAgain);
    return feedbackAct(n, `feedback/${n}/stars`, { stars }, `#input-star-${stars || 1}-${n}`);
  }
  const idea = e.target.closest('[data-idea-ticket]');
  if (idea) return feedbackAct(Number(idea.dataset.n), `ideas/${Number(idea.dataset.n)}/ticket`, {});
  const fb = e.target.closest('[data-fb]');
  if (fb) {
    const n = Number(fb.dataset.n);
    const act = fb.dataset.fb;
    if (act === 'point-ticket') {
      const x = state.data.feedback.items.find((i) => i.id === fb.dataset.n);
      return x && feedbackAct(x.id, `tests/${x.point.report}/ticket`, { title: x.point.title });
    }
    if (act === 'drop' || act === 'keep') {
      const id = fb.dataset.n;
      fbDrafts.set(state.data.id, { ...noDraft(), rejecting: act === 'drop' ? id : null });
      render();
      return $('view').querySelector(act === 'drop' ? '#fb-reason' : `#input-drop-${id}`)?.focus();
    }
    if (act === 'accept' || act === 'ticket') return feedbackAct(n, `feedback/${n}/${act}`, {});
    if (act === 'reject' || act === 'cancel') {
      fbDrafts.set(state.data.id, { ...noDraft(), rejecting: act === 'reject' ? n : null });
      render();
      return $('view').querySelector(act === 'reject' ? '#fb-reason' : `#input-reject-${n}`)?.focus();
    }
  }
});
$('view').addEventListener('submit', (e) => {
  const drop = e.target.closest('[data-drop-form]');
  if (drop) {
    e.preventDefault();
    const fb = fbOf(state.data.id);
    fb.reason = drop.elements.reason.value;
    const id = drop.dataset.dropForm;
    const { point } = state.data.feedback.items.find((x) => x.id === id) ?? {};
    // Gone while you typed: say why the click did nothing.
    if (!point) {
      Object.assign(fb, { rejecting: null, notice: 'This point is not on Input any more, so nothing was dropped.', at: id });
      return render();
    }
    return feedbackAct(id, `tests/${point.report}/drop`, { title: point.title, reason: fb.reason });
  }
  const form = e.target.closest('[data-fb-form]');
  if (!form) return;
  e.preventDefault();
  const fb = fbOf(state.data.id);
  fb.reason = form.elements.reason.value;
  feedbackAct(Number(form.dataset.fbForm), `feedback/${form.dataset.fbForm}/reject`, { reason: fb.reason });
});
// Which folded groups are open. "toggle" does not bubble, so it is caught on its way down.
$('view').addEventListener('toggle', (e) => {
  const id = e.target.dataset?.inFold;
  if (id) shownFor(state.data.id).unfolded[e.target.open ? 'add' : 'delete'](id);
}, true);
$('view').addEventListener('input', (e) => {
  if (e.target.id === 'fb-reason') fbOf(state.data.id).reason = e.target.value;
});

$('add').addEventListener('click', (e) => {
  const star = e.target.closest('[data-add-star]');
  const draft = drafts.get(adding);
  if (!star || !draft || draft.busy) return;
  const k = Number(star.dataset.addStar);
  draft.stars = draft.stars === k ? 0 : k;
  drawAdd(`add-star-${k}`);
});

const typed = (e) => {
  const draft = drafts.get(adding);
  if (!draft) return;
  if (e.target.id === 'add-text') draft.text = e.target.value;
  if (e.target.id === 'add-part') draft.part = e.target.value;
  if (e.target.name === 'kind') draft.kind = e.target.value;
};
$('add').addEventListener('input', typed);
$('add').addEventListener('change', typed);
$('add').addEventListener('submit', (e) => {
  e.preventDefault();
  return send();
});
$('add').addEventListener('click', (e) => e.target.closest('[data-add-close]') && !drafts.get(adding)?.busy && closeAdd());
// Escape, as Cancel. While it is on its way the panel stays.
$('add').addEventListener('cancel', (e) => {
  e.preventDefault();
  if (!drafts.get(adding)?.busy) closeAdd();
});
// Back and forward in the browser: the panel belongs to the page it was opened on.
// A click on a link draws the page before this is said, so the panel that this drawing opened stays.
globalThis.addEventListener?.('hashchange', () => adding && location.hash !== shownAt && closeAdd({ keep: true }));
