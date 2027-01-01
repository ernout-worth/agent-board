// Asking for a change to an ADR, a design rule or a decision in the specs: the buttons, the small form and the click on Send. What it draws is in request.js.
import { $, keeps, load, render, state } from './shared.js';

// What is being typed: { kind, path | decision, text, error, busy }, or null.
let draft = null;
export const requestDraft = () => draft;
keeps(() => Boolean(draft && (draft.busy || draft.text.trim())));

// The button of one document or decision, so that the keyboard goes back to the right card.
const buttonOf = (d, kind) => (d.decision != null ? [...$('view').querySelectorAll(`[data-req="${kind}"]`)].find((b) => b.dataset.decision === d.decision) : [...$('view').querySelectorAll(`[data-req="${kind}"]`)].find((b) => b.dataset.decision == null));

const close = () => {
  const { kind, path, decision } = draft;
  draft = null;
  render();
  buttonOf({ path, decision }, kind)?.focus();
};

/** Send the request. The server looks at the documents again on fresh GitHub data. */
async function send({ tab, path, version, decision, line, risk, measure, baseline, edition, codes, baselines, focus }, text) {
  if (draft.busy) return;
  Object.assign(draft, { text, error: null, busy: true });
  // On Releases the part under the advice can be gone after the click: the keyboard then goes to the card it was on.
  const cards = () => [...$('view').querySelectorAll?.('.env') ?? []];
  const onCard = focus === 'advice' ? cards().indexOf($(focus)?.closest?.('.env')) : -1;
  render();
  const said = decision != null ? `req-said-${decision}` : 'req-said';
  // A decision of the map is named by its number and its line; a document by its path and version; a measure by its attack and its words;
  // items of a baseline by the baseline and their codes; whole baselines by their names and editions.
  // "Put aside" is no request: it has a route of its own and says only which comparison was shown.
  const aside = draft.kind === 'aside';
  const ofBaselines = codes != null || baselines != null || aside;
  const about = baselines != null ? { baselines: JSON.parse(baselines), version } : codes != null ? { baseline, edition: edition || null, codes: codes.split(','), version } : measure != null ? { risk: Number(risk), measure, version } : decision != null ? { decision, line } : { path, version };
  try {
    const res = await fetch(`/api/projects/${state.data.id}/${aside ? 'baselines-aside' : 'requests'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(aside ? { version } : { kind: draft.kind, tab: tab ?? 'security', ...about, text: draft.text }) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    draft = null;
  } catch (e) {
    draft.busy = false;
    draft.error = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  // A refused check is said where it was asked, also when the next reading hides the whole block: so no reading now.
  if (!ofBaselines || !draft) await load();
  render();
  // A short version has no form and a card no line about it: the keyboard goes back to the button, or on to the card it was on.
  const card = () => [...$('view').querySelectorAll('.rule strong a')].find((a) => a.getAttribute('href').endsWith(`/${encodeURIComponent(path.split('/').pop())}`));
  // After Send the keyboard goes to the line that says what you asked.
  // Items of a baseline: the keyboard stays on their row, or on the heading above them.
  const heading = onCard >= 0 && !$(focus) ? cards()[onCard]?.querySelector('h2') : null;
  if (heading) {
    heading.tabIndex = -1;
    heading.focus();
  } else if (measure != null || ofBaselines) $(focus)?.focus();
  else if (draft) ($('req-text') ?? $('view').querySelector?.(`[data-req="short"][data-path="${path}"]`))?.focus();
  else ($(said) ?? (path && card()))?.focus();
}

$('view').addEventListener('click', (e) => {
  const button = e.target.closest('[data-req]');
  if (!button) return;
  const kind = button.dataset.req;
  if (kind === 'cancel') return draft && close();
  const { path, decision, risk, measure, focus } = button.dataset;
  draft = { kind, path, decision, risk, measure, focus, project: state.data.id, text: '', error: null, busy: false };
  // A short version, a ticket for a measure and checking items again are asked for with one click.
  if (kind === 'short' || kind === 'ticket' || kind === 'check' || kind === 'aside') return send(button.dataset, '');
  render();
  $('req-text')?.focus();
});
$('view').addEventListener('submit', (e) => {
  const form = e.target.closest('[data-req-form]');
  if (!form) return;
  e.preventDefault();
  send(form.dataset, form.elements.text.value);
});
$('view').addEventListener('input', (e) => {
  if (e.target.id === 'req-text' && draft) draft.text = e.target.value;
});
$('view').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && e.target.id === 'req-text' && draft) close();
});
