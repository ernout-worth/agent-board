// The clicks on the questions about a baseline (AB-348): what is being typed, the click on a button and where the keyboard
// goes after it. What is drawn is in baseline-questions.js and baseline-questions-tab.js.
import { $, foldsOf, keeps, load, render, state } from './shared.js';
import { PUBLIC_NOW } from './request.js';

// By project and question: { words, keep } as typed, and why a click was refused. Kept while the page is read again.
const drafts = new Map();
const errors = new Map();
const editing = new Set();
const again = new Set();
// By project: "This is what goes out" is open, and why the last click there was refused (AB-349).
const preview = new Set();
const refused = new Map();
// Projects whose repository turned public, as a refused "Send" said: until the page is loaded again.
const publicNow = new Set();
let busy = false;
keeps(() => busy || [...drafts.values()].some((d) => d.words.trim()));

/** The part of the three maps that is of this project, by the key of the question, as `baselineQuestionsHtml` takes them. */
export function answerUi(project) {
  const of = (map) => ({ get: (key) => map.get(`${project}|${key}`), has: (key) => map.has(`${project}|${key}`) });
  return { drafts: of(drafts), errors: of(errors), editing: of(editing), again: of(again), preview: preview.has(project), error: refused.get(project), publicNow: publicNow.has(project), busy };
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

/** Did you go on in the field of another question than `asked` while the board was busy? Then the keyboard stays there (AB-359). */
const typingElsewhere = (asked) => {
  const at = document.activeElement;
  return Boolean(at?.matches('textarea, input') && box(at) && box(at).dataset.bqQ !== asked);
};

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
  const asked = box(button).dataset.bqQ;
  const [baseline, edition, code, question] = JSON.parse(asked);
  const draft = action === 'back' ? undefined : typed(button);
  const version = button.closest('[data-bq-version]').dataset.bqVersion;
  const row = button.closest('.bq-row')?.dataset.foldId;
  const ids = rows().map((x) => x.dataset.foldId);
  const here = ids.indexOf(row);
  const project = state.data.id;
  if (draft) drafts.set(key, draft);
  errors.delete(key);
  // What was refused or shown before "I'm done" is over once you work on a question again.
  refused.delete(project);
  preview.delete(project);
  busy = true;
  render();
  let sent = false;
  try {
    const res = await fetch(`/api/projects/${project}/baseline-answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, version, baseline, edition, code, question, ...draft }) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    sent = true;
    if (action === 'save') drafts.delete(key);
    again.delete(key);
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
  if (typingElsewhere(asked)) return;
  if (!sent) return $(button.id)?.focus();
  // A question put back is the one you go to.
  if (action === 'back') return onward(rows().filter((x) => !ids.includes(x.dataset.foldId)).map((x) => x.dataset.foldId));
  onward([...ids.slice(here + 1), ...ids.slice(0, here)]);
}

const UNREACHED = 'The board’s server did not answer. Try again.';

/** A click that sends something to the board and draws the part again from what it says then. Gives whether it went well. */
async function post(path, body) {
  // One click at a time: a second one would be refused, and say so over the first.
  if (busy) return false;
  const project = state.data.id;
  refused.delete(project);
  busy = true;
  render();
  let sent = false;
  try {
    const res = await fetch(`/api/projects/${project}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    sent = true;
  } catch (e) {
    refused.set(project, e instanceof TypeError ? UNREACHED : e.message);
  }
  await load();
  busy = false;
  render();
  return sent;
}

/** "I'm done", "Not yet", "Send", and on one answer: change it, or move it to or from the file. */
const CLICKS = {
  done() {
    preview.add(state.data.id);
    refused.delete(state.data.id);
    render();
    $('baseline-send')?.focus();
  },
  'not-yet'() {
    preview.delete(state.data.id);
    refused.delete(state.data.id);
    render();
    $('bq-done')?.focus();
  },
  async send() {
    const project = state.data.id;
    const sent = await post('baseline-send', { version: state.data.baselines.version, lines: state.data.baselineSend });
    if (!sent && refused.get(project)?.includes(PUBLIC_NOW)) publicNow.add(project);
    if (sent || publicNow.has(project)) preview.delete(project);
    render();
    (sent ? $('baseline-questions') : ($('baseline-send') ?? $('baseline-questions')))?.focus();
  },
  edit(button) {
    const key = keyOf(button);
    const id = button.closest('[data-bq-q]').dataset.bqQ;
    preview.delete(state.data.id);
    editing.add(key);
    render();
    openQuestion(id);
  },
  keep: (button) => move(button, 'here'),
  file: (button) => move(button, 'file'),
  async put(button) {
    const id = button.id;
    await post('baseline-answer', { action: 'put', ...named(button) });
    // After it went well the button is gone, and the answer stands with the ones to send.
    ($(id) ?? $('baseline-answered') ?? $('baseline-questions'))?.focus();
  },
  again(button) {
    const id = box(button).dataset.bqQ;
    again.add(keyOf(button));
    render();
    openQuestion(id);
  },
};

/** Opens the row of a question, by its key, and goes to its field. */
function openQuestion(id) {
  const row = rows().find((x) => x.querySelector('[data-bq-q]')?.dataset.bqQ === id);
  if (!row) return;
  fold(row.dataset.foldId, true);
  row.open = true;
  row.querySelector('textarea')?.focus();
}

/** The question a button is at, as the server wants it named. */
function named(button) {
  const [baseline, edition, code, question] = JSON.parse(box(button).dataset.bqQ);
  return { version: button.closest('[data-bq-version]').dataset.bqVersion, baseline, edition, code, question };
}

/** "Keep on this computer" and "Put in the file" under "This is what goes out": the same words, saved with the other place. */
async function move(button, keep) {
  const id = button.id;
  await post('baseline-answer', { action: 'move', ...named(button), keep });
  ($(id) ?? $('baseline-send') ?? $('baseline-answered') ?? $('baseline-questions'))?.focus();
}

$('view').addEventListener('click', (e) => {
  const button = e.target.closest('[data-bq]');
  if (!button) return;
  if (CLICKS[button.dataset.bq]) return CLICKS[button.dataset.bq](button);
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
