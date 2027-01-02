// What the user does on the tab Prototype: tick stories, ask a plan for them, leave one out and bring it back. The ticks
// stay while the page is read again, per project, in the page only. The server looks at everything again before it saves.
import { keeps, load, render, route, state } from './shared.js';

const blank = () => ({ ticks: new Set(), asking: false, busy: false, asked: null, refused: null, failed: null, update: null, changes: true, confirm: null });
const chosen = new Map(); // project -> what was chosen there

export function pickOf(project) {
  if (!chosen.has(project)) chosen.set(project, blank());
  return chosen.get(project);
}
// A reload would lose the ticks, and what is on its way.
keeps(() => [...chosen.values()].some((p) => p.ticks.size || p.busy));

const NO_ANSWER = 'The board’s server did not answer. Reload the page to see whether it was saved.';
const page = { project: () => route().project, view: () => state.data?.prototypeView, render, load, fetch: (...x) => fetch(...x), focus, settle };

/** The keyboard to the first of these that is on the page. */
function focus(...ids) {
  ids.map((id) => document.getElementById(id)).find(Boolean)?.focus();
}

/** The button that was clicked is gone: the keyboard goes to where the story is now. */
function settle(story, out) {
  const at = out ? document.getElementById(`pt-back-${story}`)?.closest('details') : document.querySelector(`[data-fold-id="prototype/${story}"]`);
  // With a filter on there is no group "Left out": the filter that is on takes it then.
  (at?.querySelector('summary') ?? document.querySelector('[data-story-show][aria-pressed="true"]'))?.focus();
}

/** Sends one click and gives the answer, or throws the sentence of the server. */
async function post(env, project, what, body) {
  let res;
  try {
    res = await env.fetch(`/api/projects/${project}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof TypeError) throw new Error(NO_ANSWER);
    throw e;
  }
  if (!res.ok) throw new Error(await res.text());
}

const todo = (view, ticks) => (view?.epics ?? []).flatMap((e) => e.stories).filter((s) => (s.state === 'todo' || s.change) && ticks.has(s.id)).map((s) => s.id);

async function ask(env) {
  const project = env.project();
  const pick = pickOf(project);
  const view = env.view();
  const stories = todo(view, pick.ticks);
  if (!stories.length) return;
  Object.assign(pick, { busy: true, refused: null, failed: null });
  env.render();
  let reason = null;
  try {
    await post(env, project, 'prototype-plan', { stories, version: view.version });
  } catch (e) {
    reason = e.message;
  }
  // The new state, before anything is said about it.
  await env.load();
  pick.busy = false;
  pick.asking = false;
  if (reason) pick.refused = { reason, had: stories.length };
  else Object.assign(pick, { asked: stories.length, ticks: new Set() });
  if (env.project() !== project) return;
  env.render();
  // With no story left ticked there is no button: the reason takes the keyboard.
  if (reason) env.focus('pt-plan', 'pt-refused');
  else env.focus('pt-said');
}

/** "Leave out" (`out`) or "Bring back" for one story. */
async function decide(env, story, out) {
  const project = env.project();
  const pick = pickOf(project);
  if (pick.busy) return;
  Object.assign(pick, { busy: true, failed: null, asked: null, refused: null });
  env.render();
  try {
    await post(env, project, 'prototype-left-out', { story, out, ...(out && { version: env.view()?.version }) });
    pick.ticks.delete(story);
  } catch (e) {
    pick.failed = { id: story, back: !out, text: e.message };
  }
  await env.load();
  pick.busy = false;
  if (env.project() !== project) return;
  env.render();
  if (pick.failed) env.focus(`pt-${out ? 'leave' : 'back'}-${story}`, 'pt-failed');
  else env.settle(story, out);
}

/** "Yes, make the plan" (`keep` false) or "Keep the product as it is" for a built story whose prototype changed. */
async function choose(env, story, keep) {
  const project = env.project();
  const pick = pickOf(project);
  Object.assign(pick, { busy: true, failed: null, asked: null, refused: null });
  env.render();
  try {
    const version = env.view()?.version;
    await post(env, project, keep ? 'prototype-keep' : 'prototype-plan', keep ? { story, version } : { stories: [story], version });
    pick.ticks.delete(story);
  } catch (e) {
    pick.failed = { id: story, [keep ? 'keep' : 'change']: true, text: e.message };
  }
  await env.load();
  Object.assign(pick, { busy: false, confirm: null });
  if (env.project() !== project) return;
  env.render();
  if (pick.failed) env.focus(`pt-${keep ? 'keep' : 'change'}-${story}`, 'pt-failed');
  else env.settle(story, false);
}

/** The question before a plan for a change opens for `story`, or closes (null) with the keyboard back on its button. */
function confirm(env, story) {
  const pick = pickOf(env.project());
  const was = pick.confirm;
  Object.assign(pick, { confirm: story, failed: null });
  env.render();
  env.focus(story ? `pt-change-yes-${story}` : `pt-change-${was}`);
}

/** "Update the stories", or the same under another name: asks for it and shows what the board says then. */
async function askForStories(env) {
  const project = env.project();
  const pick = pickOf(project);
  if (pick.busy) return;
  Object.assign(pick, { busy: true, update: null, failed: null, refused: null });
  env.render();
  try {
    await post(env, project, 'prototype-update', {});
  } catch (e) {
    pick.update = e.message;
  }
  await env.load();
  pick.busy = false;
  if (env.project() !== project) return;
  // Refused because an update runs already: the page shows that block instead, and the refusal is not kept.
  if (env.view()?.updating) pick.update = null;
  env.render();
  if (pick.update) env.focus('pt-update', 'pt-update-failed');
  else env.focus('pt-updating');
}

export function pickClick(e, env = page) {
  const pick = pickOf(env.project());
  if (e.target.closest('[data-pt-update]')) return askForStories(env);
  const leave = e.target.closest('[data-pt-leave]');
  if (leave) return decide(env, leave.dataset.ptLeave, true);
  const back = e.target.closest('[data-pt-back]');
  if (back) return decide(env, back.dataset.ptBack, false);
  if (pick.busy) return;
  const change = e.target.closest('[data-pt-change]');
  if (change) return confirm(env, change.dataset.ptChange);
  const keep = e.target.closest('[data-pt-keep]');
  // Also not a double click: "Keep" comes where "Cancel" was, and it saves without a question.
  if (keep && !(e.detail > 1)) return choose(env, keep.dataset.ptKeep, true);
  if (e.target.closest('[data-pt-change-no]')) return confirm(env, null);
  const yes = e.target.closest('[data-pt-change-yes]');
  // As for "Make a plan": a double click may not answer the question that comes up under the pointer.
  if (yes && !(e.detail > 1)) return choose(env, yes.dataset.ptChangeYes, false);
  if (e.target.closest('[data-pt-untick]')) {
    Object.assign(pick, { ticks: new Set(), asking: false, refused: null, failed: null });
    return env.render();
  }
  if (e.target.closest('[data-pt-plan]')) {
    Object.assign(pick, { asking: true, refused: null, failed: null });
    env.render();
    return env.focus('pt-ask');
  }
  if (e.target.closest('[data-pt-no]')) {
    pick.asking = false;
    env.render();
    return env.focus('pt-plan');
  }
  // A double click on "Make a plan" may not answer the question that comes up under the pointer.
  if (e.target.closest('[data-pt-yes]') && !(e.detail > 1)) return ask(env);
}

export function pickChange(e, env = page) {
  const { ptTick, ptTickEpic } = e.target.dataset ?? {};
  const ids = ptTick ? [ptTick] : ptTickEpic?.split(' ');
  if (!ids) return;
  const pick = pickOf(env.project());
  for (const id of ids) {
    if (e.target.checked) pick.ticks.add(id);
    else pick.ticks.delete(id);
  }
  Object.assign(pick, { asked: null, refused: null, failed: null });
  env.render();
}

/** Escape in the open question is "Cancel". */
export function pickKey(e, env = page) {
  if (e.key !== 'Escape') return;
  const pick = pickOf(env.project());
  if (e.target.closest('.pt-choose')) return pick.confirm && !pick.busy ? confirm(env, null) : undefined;
  if (!e.target.closest('#pt-ask')) return;
  if (!pick.asking || pick.busy) return;
  pick.asking = false;
  env.render();
  env.focus('pt-plan');
}
