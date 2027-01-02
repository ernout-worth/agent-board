// What the user does on the tab Prototype: what is sent, what stays ticked and what is said. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickChange, pickClick, pickKey, pickOf } from '../public/prototype-act.js';
import { somethingToLose } from '../public/shared.js';

const view = (states) => ({ version: 3, epics: [{ name: 'Orders', stories: Object.entries(states).map(([id, state]) => ({ id, title: id, state })) }] });

let n = 0;
/** A page of one project of its own. `answer` is what the server says; `after` is the view once it is read again. */
function page({ answer = { ok: true }, after = null, states = { P1: 'todo', P2: 'todo' } } = {}) {
  const env = { id: `p${++n}`, now: view(states), sent: [], drawn: 0, focused: [] };
  Object.assign(env, {
    project: () => env.id,
    view: () => env.now,
    render: () => env.drawn++,
    load: async () => { if (after) env.now = view(after); },
    focus: (...ids) => env.focused.push(ids.length > 1 ? ids : ids[0]),
    settle: (story, out) => env.focused.push([story, out]),
    fetch: async (url, options) => {
      env.sent.push([url, JSON.parse(options.body), options.method]);
      if (answer instanceof Error) throw answer;
      return { ok: answer.ok, text: async () => answer.text };
    },
  });
  env.pick = pickOf(env.id);
  return env;
}
const click = (env, data, more = {}) => pickClick({ ...more, target: { closest: (s) => (Object.hasOwn(data, s) ? { dataset: data[s] } : null) } }, env);
const press = (env, name, more) => click(env, { [`[data-pt-${name}]`]: {} }, more);
const tick = (env, data, checked) => pickChange({ target: { dataset: data, checked } }, env);

test('ticks and a click on its way keep the page from reloading itself', async () => {
  const env = page();
  for (const id of ['P1', 'P2']) tick(env, { ptTick: id }, false);
  assert.equal(somethingToLose(), false);
  tick(env, { ptTick: 'P1' }, true);
  assert.equal(somethingToLose(), true);
  press(env, 'untick');
  assert.equal(somethingToLose(), false);
  const sent = click(env, { '[data-pt-leave]': { ptLeave: 'P1' } });
  assert.equal(somethingToLose(), true);
  // While it is on its way a second one sends nothing, and the question stays as it is.
  env.pick.asking = true;
  click(env, { '[data-pt-leave]': { ptLeave: 'P2' } });
  pickKey({ key: 'Escape', target: { closest: () => ({}) } }, env);
  assert.deepEqual([env.sent.length, env.pick.asking], [1, true]);
  await sent;
});

test('a tick and the tick of an epic add and take away, and stay with their project', () => {
  const env = page();
  tick(env, { ptTickEpic: 'P1 P2' }, true);
  assert.deepEqual([...env.pick.ticks], ['P1', 'P2']);
  tick(env, { ptTick: 'P1' }, false);
  assert.deepEqual([...env.pick.ticks], ['P2']);
  assert.equal(page().pick.ticks.size, 0);
  tick(env, {}, true);
  assert.deepEqual([env.pick.ticks.size, env.drawn], [1, 2]);
  press(env, 'untick');
  assert.equal(env.pick.ticks.size, 0);
});

test('"Make a plan" asks first; Cancel and Escape send nothing', () => {
  const env = page();
  tick(env, { ptTick: 'P1' }, true);
  press(env, 'plan');
  assert.equal(env.pick.asking, true);
  press(env, 'no');
  assert.equal(env.pick.asking, false);
  press(env, 'plan');
  const inQuestion = { closest: (s) => s === '#pt-ask' };
  pickKey({ key: 'Enter', target: inQuestion }, env);
  pickKey({ key: 'Escape', target: { closest: () => null } }, env);
  assert.equal(env.pick.asking, true);
  pickKey({ key: 'Escape', target: inQuestion }, env);
  assert.deepEqual([env.pick.asking, env.sent, env.focused.at(-1)], [false, [], 'pt-plan']);
});

test('the yes sends the ticked stories that are still to do, with the version, and clears the ticks', async () => {
  const env = page({ states: { P1: 'todo', P2: 'board' } });
  tick(env, { ptTickEpic: 'P1 P2' }, true);
  press(env, 'plan');
  await press(env, 'yes');
  assert.deepEqual(env.sent, [[`/api/projects/${env.id}/prototype-plan`, { stories: ['P1'], version: 3 }, 'POST']]);
  assert.deepEqual([env.pick.asked, env.pick.ticks.size, env.pick.asking, env.pick.busy, env.focused.at(-1)], [1, 0, false, false, 'pt-said']);
});

test('a second click, also a double click, asks nothing twice', async () => {
  const env = page();
  tick(env, { ptTick: 'P1' }, true);
  press(env, 'yes', { detail: 2 });
  assert.equal(env.sent.length, 0);
  const first = press(env, 'yes', { detail: 1 });
  press(env, 'yes');
  press(env, 'untick');
  assert.equal(env.pick.ticks.size, 1);
  await first;
  assert.equal(env.sent.length, 1);
});

test('after a refusal the ticks stay, and the reason is kept', async () => {
  const env = page({ answer: { ok: false, text: 'Story P1 is on the board already.' }, after: { P1: 'board', P2: 'todo' } });
  tick(env, { ptTickEpic: 'P1 P2' }, true);
  await press(env, 'yes');
  assert.deepEqual([env.pick.refused, [...env.pick.ticks], env.pick.asked], [{ reason: 'Story P1 is on the board already.', had: 2 }, ['P1', 'P2'], null]);
});

test('a server that gives no answer is said in words', async () => {
  const env = page({ answer: new TypeError('fetch failed') });
  tick(env, { ptTick: 'P1' }, true);
  await press(env, 'yes');
  assert.match(env.pick.refused.reason, /server did not answer/);
});

test('"Leave out" and "Bring back" send the story, and a refusal stays with it', async () => {
  const env = page();
  tick(env, { ptTick: 'P1' }, true);
  await click(env, { '[data-pt-leave]': { ptLeave: 'P1' } });
  assert.deepEqual(env.sent, [[`/api/projects/${env.id}/prototype-left-out`, { story: 'P1', out: true, version: 3 }, 'POST']]);
  assert.equal(env.pick.ticks.size, 0);
  await click(env, { '[data-pt-back]': { ptBack: 'P1' } });
  assert.deepEqual(env.sent[1][1], { story: 'P1', out: false });
  // The keyboard follows the story.
  assert.deepEqual(env.focused, [['P1', true], ['P1', false]]);

  const no = page({ answer: { ok: false, text: 'Story P2 is built already.' } });
  tick(no, { ptTick: 'P2' }, true);
  await click(no, { '[data-pt-leave]': { ptLeave: 'P2' } });
  assert.deepEqual([no.pick.failed, no.pick.busy, [...no.pick.ticks]], [{ id: 'P2', back: false, text: 'Story P2 is built already.' }, false, ['P2']]);
  assert.deepEqual(no.focused, [['pt-leave-P2', 'pt-failed']]);
  // The next thing you do takes the sentence away.
  tick(no, { ptTick: 'P1' }, true);
  assert.equal(no.pick.failed, null);
});

test('nothing ticked that is still to do sends nothing; on another project nothing is drawn or focused', async () => {
  const none = page({ states: { P1: 'board' } });
  tick(none, { ptTick: 'P1' }, true);
  await press(none, 'yes');
  assert.deepEqual([none.sent, none.pick.busy], [[], false]);

  for (const act of [(env) => press(env, 'yes'), (env) => click(env, { '[data-pt-leave]': { ptLeave: 'P1' } })]) {
    const env = page();
    tick(env, { ptTick: 'P1' }, true);
    const id = env.id;
    let on = id;
    env.project = () => on;
    env.load = async () => { on = 'elsewhere'; };
    await act(env);
    // Drawn for the tick and for "busy", not once more after you left.
    assert.deepEqual([env.drawn, env.focused, pickOf(id).busy], [2, [], false]);
  }
});

test('after a refused plan the keyboard goes to the button, or else to the reason', async () => {
  const env = page({ answer: { ok: false, text: 'Story P1 is on the board already.' }, after: { P1: 'board' } });
  tick(env, { ptTick: 'P1' }, true);
  await press(env, 'yes');
  assert.deepEqual(env.focused.at(-1), ['pt-plan', 'pt-refused']);
});

test('"Update the stories" asks once, and the keyboard goes to the block, or to why not', async () => {
  const env = page();
  const first = press(env, 'update');
  press(env, 'update');
  await first;
  assert.deepEqual(env.sent, [[`/api/projects/${env.id}/prototype-update`, {}, 'POST']]);
  // Drawn for "busy" and again once the board is read anew.
  assert.deepEqual([env.drawn, env.pick.busy, env.pick.update, env.focused], [2, false, null, ['pt-updating']]);

  // You left the project while it was on its way: nothing more is drawn, and the keyboard stays where you are.
  const left = page();
  const id = left.id;
  let on = id;
  left.project = () => on;
  left.load = async () => { on = 'elsewhere'; };
  await press(left, 'update');
  assert.deepEqual([left.drawn, left.focused, pickOf(id).busy], [1, [], false]);

  const no = page({ answer: { ok: false, text: 'The stories are being updated already.' } });
  await press(no, 'update');
  assert.deepEqual([no.pick.update, no.focused], ['The stories are being updated already.', [['pt-update', 'pt-update-failed']]]);

  // Refused while the page then says that one runs: that block is shown, and the refusal does not come back later.
  const runs = page({ answer: { ok: false, text: 'The stories are being updated already.' } });
  runs.now.updating = { at: '2026-03-04T10:00:00Z' };
  await press(runs, 'update');
  assert.deepEqual([runs.pick.update, runs.focused], [null, ['pt-updating']]);
});

// A built story whose prototype changed (AB-119).
const changedPage = (more = {}) => {
  const env = page(more);
  env.now.epics[0].stories = [{ id: 'P1', state: 'built', change: { lines: [] } }, { id: 'P2', state: 'todo' }];
  return env;
};
const about = (env, name, data, more) => click(env, { [`[data-pt-${name}]`]: data }, more);

test('"Change the product too" asks first; Cancel and Escape send nothing', () => {
  const env = changedPage();
  about(env, 'change', { ptChange: 'P1' });
  assert.equal(env.pick.confirm, 'P1');
  about(env, 'change-no', {});
  about(env, 'change', { ptChange: 'P1' });
  pickKey({ key: 'Escape', target: { closest: (s) => (s === '.pt-choose' ? {} : null) } }, env);
  assert.deepEqual([env.pick.confirm, env.sent], [null, []]);
  assert.deepEqual(env.focused, ['pt-change-yes-P1', 'pt-change-P1', 'pt-change-yes-P1', 'pt-change-P1']);
});

test('the yes asks a plan for that story only, once; "Keep" sends the story and the version', async () => {
  const env = changedPage();
  about(env, 'change-yes', { ptChangeYes: 'P1' }, { detail: 2 });
  assert.deepEqual(env.sent, [], 'a double click answers nothing');
  await about(env, 'change-yes', { ptChangeYes: 'P1' });
  await about(env, 'keep', { ptKeep: 'P1' });
  assert.deepEqual(env.sent.map(([url, body]) => [url.split('/').at(-1), body]), [
    ['prototype-plan', { stories: ['P1'], version: 3 }],
    ['prototype-keep', { story: 'P1', version: 3 }],
  ]);
  assert.deepEqual(env.focused, [['P1', false], ['P1', false]]);
});

test('a refused choice is said with the story', async () => {
  for (const [name, data, kind] of [['keep', { ptKeep: 'P1' }, 'keep'], ['change-yes', { ptChangeYes: 'P1' }, 'change']]) {
    const env = changedPage({ answer: { ok: false, text: 'Invented reason.' } });
    await about(env, name, data);
    assert.deepEqual(env.pick.failed, { id: 'P1', [kind]: true, text: 'Invented reason.' });
    assert.deepEqual(env.focused, [[`pt-${kind}-P1`, 'pt-failed']]);
  }
});

test('a ticked changed story goes in the plan with the new ones', async () => {
  const env = changedPage();
  assert.equal(env.pick.changes, true);
  tick(env, { ptTickEpic: 'P1 P2' }, true);
  await press(env, 'yes');
  assert.deepEqual(env.sent[0][1].stories, ['P1', 'P2']);
});

test('while a choice is on its way the page is drawn as busy, and no second one is sent; then the tick is gone', async () => {
  for (const [name, data] of [['keep', { ptKeep: 'P1' }], ['change-yes', { ptChangeYes: 'P1' }]]) {
    const env = changedPage({ after: { P1: 'planned', P2: 'todo' } });
    const busy = [];
    env.render = () => busy.push(env.pick.busy);
    tick(env, { ptTick: 'P1' }, true);
    env.pick.failed = { id: 'P1', text: 'Invented.' };
    busy.length = 0;
    const first = about(env, name, data);
    assert.deepEqual([busy, env.pick.failed], [[true], null], name);
    await about(env, 'keep', { ptKeep: 'P1' });
    await first;
    assert.equal(env.sent.length, 1, name);
    assert.deepEqual([busy, env.pick.ticks.size, env.view().epics[0].stories[0].state], [[true, false], 0, 'planned'], name);
  }
});

test('an answer that comes after you left the project draws nothing and moves no keyboard', async () => {
  const env = changedPage();
  const own = env.id;
  const first = about(env, 'keep', { ptKeep: 'P1' });
  env.id = 'elsewhere';
  await first;
  env.id = own;
  assert.deepEqual([env.drawn, env.focused, env.pick.busy], [1, [], false]);
});

test('the question before a plan is drawn when it opens and when it closes', () => {
  const env = changedPage();
  about(env, 'change', { ptChange: 'P1' });
  about(env, 'change-no', {});
  assert.equal(env.drawn, 2);
});

test('a double click on "Cancel" does not keep the product: "Keep" comes where it was', async () => {
  const env = changedPage();
  await about(env, 'keep', { ptKeep: 'P1' }, { detail: 2 });
  assert.deepEqual(env.sent, []);
});
