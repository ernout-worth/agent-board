// The tab Feedback: accept, reject, order and make a ticket of a report. What it draws is in feedback.js.
import { feedbackHtml } from './feedback.js';
import { $, href, ic, keeps, load, render, route, state } from './shared.js';

// The report that is being rejected, with the reason typed so far.
let fbDraft = { rejecting: null, reason: '', error: null, busy: false };
// The idea that is being typed.
let ideaDraft = { text: '', error: null, notice: null, busy: false };
keeps(() => Boolean(fbDraft.busy || ideaDraft.busy || fbDraft.reason.trim() || ideaDraft.text.trim()));
export const drawFeedback = (d, r) => feedbackHtml(d, r, d.feedback, route().item, Object.fromEntries(d.columns.map((c) => [c.id, c.title])), { ic, href, fb: fbDraft, idea: ideaDraft });

/** Add the idea in the field. The server checks everything again on fresh GitHub data. */
async function addIdea() {
  if (ideaDraft.busy) return;
  ideaDraft = { ...ideaDraft, error: null, notice: null, busy: true };
  render();
  try {
    const res = await fetch(`/api/projects/${state.data.id}/ideas`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: ideaDraft.text }) });
    if (!res.ok) throw new Error(await res.text());
    // The answer is also on screen, next to the field: "the lead was not told" must not go unseen.
    const { message } = await res.json();
    $('said').textContent = message;
    ideaDraft = { text: '', error: null, notice: message, busy: false };
  } catch (e) {
    ideaDraft = { ...ideaDraft, busy: false, error: e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message };
  }
  await load();
  render();
}

/** Accept, reject, make a ticket of, or reorder a report. The server checks everything again on fresh GitHub data. */
async function feedbackAct(path, body, focus) {
  if (fbDraft.busy) return;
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
    fbDraft.busy = false;
    const msg = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
    if (fbDraft.rejecting != null) fbDraft.error = msg;
    else fbDraft.notice = msg;
  }
  await load();
  render();
  if (focus) $('view').querySelector(focus)?.focus();
}
const acceptedNumbers = () => [...$('view').querySelectorAll('[data-fb-list] > .fb-item')].map((li) => Number(li.dataset.n));
const moved = (list, n, to) => {
  const out = list.filter((x) => x !== n);
  out.splice(to, 0, n);
  return out;
};

$('view').addEventListener('click', (e) => {
  const idea = e.target.closest('[data-idea-ticket]');
  if (idea) return feedbackAct(`ideas/${Number(idea.dataset.n)}/ticket`, {});
  const fb = e.target.closest('[data-fb]');
  if (fb) {
    const n = Number(fb.dataset.n);
    const act = fb.dataset.fb;
    if (act === 'accept' || act === 'ticket') return feedbackAct(`feedback/${n}/${act}`, {});
    if (act === 'reject' || act === 'cancel') {
      fbDraft = { rejecting: act === 'reject' ? n : null, reason: '', error: null, notice: null, busy: false };
      render();
      return $('view').querySelector('#fb-reason')?.focus();
    }
    if (act === 'up' || act === 'down') {
      const list = acceptedNumbers();
      const at = list.indexOf(n);
      const to = act === 'up' ? at - 1 : at + 1;
      const other = act === 'up' ? 'down' : 'up';
      return feedbackAct('feedback/order', { order: moved(list, n, to) }, `[data-fb="${to === 0 || to === list.length - 1 ? other : act}"][data-n="${n}"]`);
    }
  }
});
$('view').addEventListener('submit', (e) => {
  if (e.target.closest('[data-idea-form]')) {
    e.preventDefault();
    ideaDraft.text = e.target.closest('form').elements.text.value;
    return addIdea();
  }
  const form = e.target.closest('[data-fb-form]');
  if (!form) return;
  e.preventDefault();
  fbDraft.reason = form.elements.reason.value;
  feedbackAct(`feedback/${form.dataset.fbForm}/reject`, { reason: fbDraft.reason });
});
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
  const list = acceptedNumbers();
  const [n, to] = [dragging, list.indexOf(Number(li.dataset.n))];
  dragging = null;
  if (n !== Number(li.dataset.n)) feedbackAct('feedback/order', { order: moved(list, n, to) }, `.fb-item[data-n="${n}"] .card`);
});
$('view').addEventListener('input', (e) => {
  if (e.target.id === 'fb-reason') fbDraft.reason = e.target.value;
  if (e.target.id === 'idea-text') ideaDraft.text = e.target.value;
});
