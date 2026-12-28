// The screen Input: accept, reject, order and make a ticket, the filters, and the panel "Add". What it draws is in input.js.
import { partChosen } from './docs-tab.js';
import { acceptedReports, addHtml, inputHtml, SHOWN } from './input.js';
import { mapWithModules } from './parts.js';
import { $, ago, href, ic, keeps, load, render, route, state } from './shared.js';

// The report that is being rejected, with the reason typed so far.
let fbDraft = { rejecting: null, reason: '', error: null, busy: false };
// What is typed in the panel "Add", per project. Cancel, Escape and "Add to the list" let it go; going to another page only closes the panel.
const drafts = new Map();
let adding = null; // the project whose panel is open
// What the bar shows, per project, as long as the page is, and what was said after something was added.
const shownOf = new Map();
const shownFor = (project) => shownOf.get(project) ?? shownOf.set(project, { kind: '', more: new Set(), unfolded: new Set(), notice: null }).get(project);
const holds = (x) => x.busy || x.text.trim() || x.part || x.kind !== 'idea';
keeps(() => Boolean(fbDraft.busy || fbDraft.reason.trim() || [...drafts.values()].some(holds)));
export const drawFeedback = (d, r) => {
  const { kind, more, unfolded, notice } = shownFor(d.id);
  return inputHtml(d, r, d.feedback, route().item, Object.fromEntries(d.columns.map((c) => [c.id, c.title])), { ic, href, ago, fb: fbDraft, kind, more, unfolded, notice, part: partChosen(d.id) });
};

const modules = () => mapWithModules(state.data?.map?.text)?.modules ?? [];
function drawAdd(focus) {
  $('add').innerHTML = addHtml(drafts.get(adding), modules());
  if (focus) $(focus)?.focus();
}

function openAdd() {
  adding = state.data.id;
  if (!drafts.has(adding)) drafts.set(adding, { kind: 'idea', text: '', part: '', busy: false, error: null });
  shownFor(adding).notice = null;
  drawAdd();
  $('add').showModal();
  $(`add-kind-${drafts.get(adding).kind}`)?.focus();
  render();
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
    const res = await fetch(`/api/projects/${project}/ideas`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: draft.kind, text: draft.text, part: draft.part }) });
    if (!res.ok) throw new Error(await res.text());
    // The answer is also on screen, above the list: "the lead was not told" must not go unseen.
    const { message } = await res.json();
    $('said').textContent = message;
    shownFor(project).notice = message;
    // What was added comes after the reports, so it is not left behind "Show more".
    shownFor(project).more.add('open');
    drafts.delete(project);
  } catch (e) {
    // No answer is not a refusal: the issue may be on GitHub already.
    const unknown = e instanceof TypeError;
    Object.assign(draft, { busy: false, unknown, error: unknown ? 'The board’s server did not answer. Look in the list before you add it again.' : e.message });
    if (adding === project) {
      // A second Escape closes a dialog, whatever the page says, so it is opened again: the failure must be seen.
      if (!$('add').open) $('add').showModal();
      drawAdd('add-text');
    }
    return;
  }
  await load();
  render();
  if (adding === project) closeAdd();
}

/** The group a row is drawn in, and the numbers of its rows. */
const rowsIn = (group) => [...$('view').querySelectorAll(`.${group} .in-row`)].map((li) => Number(li.dataset.n));
function placeOf(n) {
  const group = $('view').querySelector(`.in-row[data-n="${n}"]`)?.closest('.in-group')?.classList[1];
  return group ? { group, rows: rowsIn(group) } : null;
}
/** After a click the keyboard stays on the row, or on the one next to it when the row left its group. */
function backTo(n, was) {
  const now = was ? rowsIn(was.group) : [];
  const at = was?.rows.indexOf(n);
  const next = now.includes(n) ? n : was && [...was.rows.slice(at + 1), ...was.rows.slice(0, at).reverse()].find((x) => now.includes(x));
  ($('view').querySelector(`#input-row-${next ?? n}`) ?? $('view').querySelector('#input-add'))?.focus();
}

/** Accept, reject, make a ticket of, or reorder report `n`. The server checks everything again on fresh GitHub data. */
async function feedbackAct(n, path, body, focus) {
  if (fbDraft.busy) return;
  const was = placeOf(n);
  const control = document.activeElement?.id;
  let refused = false;
  fbDraft.busy = true;
  fbDraft.error = null;
  fbDraft.notice = null;
  render();
  try {
    const res = await fetch(`/api/projects/${state.data.id}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    fbDraft = { rejecting: null, reason: '', error: null, notice: null, busy: false };
  } catch (e) {
    refused = true;
    fbDraft.busy = false;
    const msg = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
    if (fbDraft.rejecting != null) fbDraft.error = msg;
    else Object.assign(fbDraft, { notice: msg, at: n });
  }
  await load();
  render();
  if (focus) return $('view').querySelector(focus)?.focus();
  // Not when you have gone on to something else in the meantime.
  if (document.activeElement && document.activeElement !== document.body) return;
  // Refused: back to the button you pressed, next to what went wrong.
  const pressed = refused && control ? $(control) : null;
  if (pressed) pressed.focus();
  else backTo(n, was);
  // On a small screen the message under the buttons can fall just outside.
  if (refused) $('view').querySelector('.in-row > .notice')?.scrollIntoView({ block: 'nearest' });
}
// All accepted reports, also those a filter or "Show more" leaves out: the saved order holds every one.
const allAccepted = () => acceptedReports(state.data?.feedback?.items ?? []);
const seenAccepted = () => [...$('view').querySelectorAll('[data-fb-list] > .fb-item')].map((li) => Number(li.dataset.n));
const moved = (list, n, to) => {
  const out = list.filter((x) => x !== n);
  out.splice(to, 0, n);
  return out;
};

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
  const idea = e.target.closest('[data-idea-ticket]');
  if (idea) return feedbackAct(Number(idea.dataset.n), `ideas/${Number(idea.dataset.n)}/ticket`, {});
  const fb = e.target.closest('[data-fb]');
  if (fb) {
    const n = Number(fb.dataset.n);
    const act = fb.dataset.fb;
    if (act === 'accept' || act === 'ticket') return feedbackAct(n, `feedback/${n}/${act}`, {});
    if (act === 'reject' || act === 'cancel') {
      fbDraft = { rejecting: act === 'reject' ? n : null, reason: '', error: null, notice: null, busy: false };
      render();
      return $('view').querySelector(act === 'reject' ? '#fb-reason' : `#input-reject-${n}`)?.focus();
    }
    if (act === 'up' || act === 'down') {
      // Past the next report you see, so a click always shows.
      const seen = seenAccepted();
      const at = seen.indexOf(n);
      const to = act === 'up' ? at - 1 : at + 1;
      const other = act === 'up' ? 'down' : 'up';
      const list = allAccepted();
      return feedbackAct(n, 'feedback/order', { order: moved(list, n, list.indexOf(seen[to])) }, `[data-fb="${to === 0 || to === seen.length - 1 ? other : act}"][data-n="${n}"]`);
    }
  }
});
$('view').addEventListener('submit', (e) => {
  const form = e.target.closest('[data-fb-form]');
  if (!form) return;
  e.preventDefault();
  fbDraft.reason = form.elements.reason.value;
  feedbackAct(Number(form.dataset.fbForm), `feedback/${form.dataset.fbForm}/reject`, { reason: fbDraft.reason });
});
// Which folded groups are open. "toggle" does not bubble, so it is caught on its way down.
$('view').addEventListener('toggle', (e) => {
  const id = e.target.dataset?.inFold;
  if (id) shownFor(state.data.id).unfolded[e.target.open ? 'add' : 'delete'](id);
}, true);
// Dragging inside Accepted. The buttons do the same for the keyboard.
let dragging = null;
$('view').addEventListener('dragstart', (e) => {
  const li = e.target.closest?.('[data-fb-list] > .fb-item');
  if (!li) return;
  dragging = Number(li.dataset.n);
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(dragging));
  li.classList.add('dragging');
});
$('view').addEventListener('dragover', (e) => {
  const li = dragging != null && e.target.closest?.('[data-fb-list] > .fb-item');
  if (!li) return;
  e.preventDefault();
  for (const x of $('view').querySelectorAll('.over')) x.classList.remove('over');
  li.classList.add('over');
});
$('view').addEventListener('dragend', () => {
  dragging = null;
  for (const x of $('view').querySelectorAll('.over, .dragging')) x.classList.remove('over', 'dragging');
});
$('view').addEventListener('drop', (e) => {
  const li = dragging != null && e.target.closest?.('[data-fb-list] > .fb-item');
  if (!li) return;
  e.preventDefault();
  const list = allAccepted();
  const [n, to] = [dragging, list.indexOf(Number(li.dataset.n))];
  dragging = null;
  if (n !== Number(li.dataset.n)) feedbackAct(n, 'feedback/order', { order: moved(list, n, to) }, `.fb-item[data-n="${n}"] .in-name`);
});
$('view').addEventListener('input', (e) => {
  if (e.target.id === 'fb-reason') fbDraft.reason = e.target.value;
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
globalThis.addEventListener?.('hashchange', () => adding && closeAdd({ keep: true }));
