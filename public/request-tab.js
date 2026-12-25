// Asking for a change to an ADR or a design rule: the buttons, the small form and the click on Send. What it draws is in request.js.
import { $, load, render, state } from './shared.js';

// What is being typed: { kind, path, text, error, busy }, or null.
let draft = null;
export const requestDraft = () => draft;

const close = (kind) => {
  draft = null;
  render();
  $('view').querySelector(`[data-req="${kind}"]`)?.focus();
};

/** Send the request. The server looks at the documents again on fresh GitHub data. */
async function send(form) {
  if (draft.busy) return;
  Object.assign(draft, { text: form.elements.text.value, error: null, busy: true });
  render();
  const { tab, path, version } = form.dataset;
  try {
    const res = await fetch(`/api/projects/${state.data.id}/requests`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: draft.kind, tab, path, version, text: draft.text }) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    draft = null;
  } catch (e) {
    draft.busy = false;
    draft.error = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  await load();
  render();
  // After Send the keyboard goes to the line that says what you asked.
  if (draft) $('req-text')?.focus();
  else $('req-said')?.focus();
}

$('view').addEventListener('click', (e) => {
  const button = e.target.closest('[data-req]');
  if (!button) return;
  const kind = button.dataset.req;
  if (kind === 'cancel') return close(draft?.kind);
  draft = { kind, path: button.dataset.path, text: '', error: null, busy: false };
  render();
  $('req-text')?.focus();
});
$('view').addEventListener('submit', (e) => {
  const form = e.target.closest('[data-req-form]');
  if (!form) return;
  e.preventDefault();
  send(form);
});
$('view').addEventListener('input', (e) => {
  if (e.target.id === 'req-text' && draft) draft.text = e.target.value;
});
$('view').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && e.target.id === 'req-text' && draft) close(draft.kind);
});
