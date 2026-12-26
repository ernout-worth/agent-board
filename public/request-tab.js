// Asking for a change to an ADR, a design rule or a decision in the specs: the buttons, the small form and the click on Send. What it draws is in request.js.
import { $, load, render, state } from './shared.js';

// What is being typed: { kind, path | decision, text, error, busy }, or null.
let draft = null;
export const requestDraft = () => draft;

// The button of one document or decision, so that the keyboard goes back to the right card.
const buttonOf = (d, kind) => (d.decision != null ? [...$('view').querySelectorAll(`[data-req="${kind}"]`)].find((b) => b.dataset.decision === d.decision) : [...$('view').querySelectorAll(`[data-req="${kind}"]`)].find((b) => b.dataset.decision == null));

const close = () => {
  const { kind, path, decision } = draft;
  draft = null;
  render();
  buttonOf({ path, decision }, kind)?.focus();
};

/** Send the request. The server looks at the documents again on fresh GitHub data. */
async function send(form) {
  if (draft.busy) return;
  Object.assign(draft, { text: form.elements.text.value, error: null, busy: true });
  render();
  const { tab, path, version, decision, line } = form.dataset;
  const said = decision != null ? `req-said-${decision}` : 'req-said';
  // A decision of the map is named by its number and its line; a document by its path and version.
  const about = decision != null ? { decision, line } : { path, version };
  try {
    const res = await fetch(`/api/projects/${state.data.id}/requests`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: draft.kind, tab, ...about, text: draft.text }) });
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
  else $(said)?.focus();
}

$('view').addEventListener('click', (e) => {
  const button = e.target.closest('[data-req]');
  if (!button) return;
  const kind = button.dataset.req;
  if (kind === 'cancel') return draft && close();
  draft = { kind, path: button.dataset.path, decision: button.dataset.decision, text: '', error: null, busy: false };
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
  if (e.key === 'Escape' && e.target.id === 'req-text' && draft) close();
});
