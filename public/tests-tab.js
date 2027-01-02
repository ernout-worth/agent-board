// The screen Tests: the ticks on the points of the latest report and "Send to Input". What it draws is in tests.js.
import { $, ago, foldsOf, keeps, load, render, state } from './shared.js';
import { pickable, testsHtml } from './tests.js';

// Per project: the report the ticks are on, the titles that are ticked, and what the last click did.
const drafts = new Map();
const draftOf = (project, report) => {
  const draft = drafts.get(project) ?? drafts.set(project, { report, picked: new Set(), busy: false, notice: null, error: null }).get(project);
  // A new report has other points: what was ticked on the one before says nothing of it. What the last click said stays:
  // a refusal can be because of that very report.
  if (draft.report !== report) {
    draft.picked.clear();
    draft.report = report;
  }
  return draft;
};
keeps(() => [...drafts.values()].some((x) => x.busy || x.picked.size));

// What went wrong with the last tick, per project, and the rows of which a tick is on its way.
const tickErrors = new Map();
const saving = new Set();

export const drawTests = (d) => testsHtml(d, { ago, folds: foldsOf(d), pick: draftOf(d.id, d.tests.reports[0]?.n), tickError: tickErrors.get(d.id) });

/** A click on the box of a row or on the button under it (AB-261). After the page is drawn again the keyboard is on the same control. */
async function tickOff(control, ticked) {
  const project = state.data.id;
  const { tick: kind, tickName: name } = control.dataset;
  // The box moves by itself on a click: back until the board says it is so.
  if (control.type === 'checkbox') control.checked = !ticked;
  const row = `${project}/${kind}/${name}`;
  if (saving.has(row)) return;
  saving.add(row);
  tickErrors.delete(project);
  try {
    const res = await fetch(`/api/projects/${project}/ticks/${kind}/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticked }) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
  } catch (e) {
    tickErrors.set(project, e instanceof TypeError ? 'The board’s server did not answer, so the tick may not be saved.' : e.message);
  }
  saving.delete(row);
  await load();
  render();
}

/** Send the ticked points of the latest report. The server checks them again on the reports as they are then. */
async function send() {
  const project = state.data.id;
  const [latest] = state.data.tests.reports;
  const draft = draftOf(project, latest.n);
  const titles = (latest.findings ?? []).filter(pickable).map((f) => f.title.trim()).filter((t) => draft.picked.has(t));
  if (draft.busy || !titles.length) return;
  Object.assign(draft, { busy: true, notice: null, error: null });
  render();
  try {
    const res = await fetch(`/api/projects/${project}/tests/${latest.n}/ideas`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ titles }) });
    if (!res.ok) throw new Error(await res.text());
    draft.notice = (await res.json()).message;
    draft.picked.clear();
    $('said').textContent = draft.notice;
  } catch (e) {
    // The ticks stay: nothing has to be chosen twice.
    draft.error = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  await load();
  draft.busy = false;
  render();
  // Not when you went on to something else in the meantime.
  if (state.data?.id !== project || (document.activeElement && document.activeElement !== document.body)) return;
  ($('tests-sent') ?? $('tests-send'))?.focus();
}

$('view').addEventListener('change', (e) => {
  if (e.target.dataset?.tick) return void tickOff(e.target, e.target.checked);
  const title = e.target.dataset?.testPick;
  if (title === undefined) return;
  const draft = draftOf(state.data.id, state.data.tests.reports[0]?.n);
  draft.picked[e.target.checked ? 'add' : 'delete'](title);
  draft.notice = null;
  draft.error = null;
  render();
});
$('view').addEventListener('click', (e) => {
  if (e.target.closest('#tests-send')) return send();
  const button = e.target.closest('button[data-tick]');
  if (button) tickOff(button, button.dataset.tickTo === 'on');
});
// What was said after a click is of the page you were on.
globalThis.addEventListener?.('hashchange', () => {
  for (const draft of drafts.values()) Object.assign(draft, { notice: null, error: null });
  tickErrors.clear();
});
