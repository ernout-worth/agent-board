// The clicks on the questions about a baseline (AB-348): what is being typed, the click on a button and where the keyboard
// goes after it. What is drawn is in baseline-questions.js and baseline-questions-tab.js.
import { $, foldsOf, keeps, load, render, state } from './shared.js';

// By project and question: { words, keep } as typed, and why a click was refused. Kept while the page is read again.
const drafts = new Map();
const errors = new Map();
const editing = new Set();
let busy = false;
keeps(() => busy || [...drafts.values()].some((d) => d.words.trim()));

/** The part of the three maps that is of this project, by the key of the question, as `baselineQuestionsHtml` takes them. */
export function answerUi(project) {
  const of = (map) => ({ get: (key) => map.get(`${project}|${key}`), has: (key) => map.has(`${project}|${key}`) });
  return { drafts: of(drafts), errors: of(errors), editing: of(editing), busy };
}

const box = (el) => el.closest('[data-bq-q]');
const keyOf = (el) => `${state.data.id}|${box(el).dataset.bqQ}`;
const typed = (el) => {
  const words = box(el).querySelector('textarea');
  return words && { words: words.value, keep: box(el).querySelector('input[type="radio"]:checked')?.value ?? 'file' };
};
const rows = () => [...$('view').querySelectorAll('.bq-row')];

/** Open or close a row, and remember it as a click on it would. */
function fold(id, open) {
  const folds = foldsOf(state.data);
  folds[id] = open;
  localStorage.setItem(`lanes:${state.data.id}`, JSON.stringify(folds));
}

/** On to the next question that waits, open; without one, the line under the questions. */
function onward(order) {
  const next = order.map((id) => rows().find((row) => row.dataset.foldId === id)).find((row) => row && 'bqWaits' in row.dataset);
  if (next) {
    fold(next.dataset.foldId, true);
    next.open = true;
    next.querySelector('summary').focus();
    return;
  }
  ($('baseline-answered') ?? $('baseline-questions'))?.focus();
}

async function send(button) {
  if (busy) return;
  const action = button.dataset.bq;
  const key = keyOf(button);
  const [baseline, edition, code, question] = JSON.parse(box(button).dataset.bqQ);
  const draft = action === 'back' ? undefined : typed(button);
  const version = button.closest('[data-bq-version]').dataset.bqVersion;
  const row = button.closest('.bq-row')?.dataset.foldId;
  const ids = rows().map((x) => x.dataset.foldId);
  const here = ids.indexOf(row);
  const project = state.data.id;
  if (draft) drafts.set(key, draft);
  errors.delete(key);
  busy = true;
  render();
  let sent = false;
  try {
    const res = await fetch(`/api/projects/${project}/baseline-answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, version, baseline, edition, code, question, ...draft }) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    sent = true;
    if (action === 'save') drafts.delete(key);
    editing.delete(key);
  } catch (e) {
    // The server says in its own words why nothing was saved.
    errors.set(key, e instanceof TypeError ? `The board’s server did not answer.${draft ? ' What you typed is still here.' : ''} Try again.` : e.message);
  }
  await load();
  busy = false;
  // You have gone to another project in the meantime: there is nothing here to move to.
  if (state.data?.id !== project) return render();
  if (sent && row && action !== 'back') fold(row, false);
  render();
  if (!sent) return $(button.id)?.focus();
  // A question put back is the one you go to.
  if (action === 'back') return onward(rows().filter((x) => !ids.includes(x.dataset.foldId)).map((x) => x.dataset.foldId));
  onward([...ids.slice(here + 1), ...ids.slice(0, here)]);
}

$('view').addEventListener('click', (e) => {
  const button = e.target.closest('[data-bq]');
  if (!button) return;
  if (button.dataset.bq !== 'change') return send(button);
  editing.add(keyOf(button));
  const id = button.id.replace(/-change$/, '-words');
  // Open also in the page that is drawn now: the note that you opened the row can still be on its way.
  fold(button.closest('.bq-row').dataset.foldId, true);
  render();
  $(id)?.focus();
});
$('view').addEventListener('input', (e) => {
  if (!e.target.closest('.bq-in')) return;
  drafts.set(keyOf(e.target), typed(e.target));
  // The mark of the chosen one, without drawing the page again.
  for (const option of box(e.target).querySelectorAll('.bq-keep-opt')) option.classList.toggle('on', option.querySelector('input').checked);
});
