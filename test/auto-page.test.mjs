// The clicks on the switches in the head of "Your review": asking first, what goes to the server, and what is said after.
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Just enough of a page: the elements by their id, what listens on them, and which one got the keyboard.
const elements = new Map();
let focused = null;
const element = (id) => {
  if (!elements.has(id)) {
    const at = { id, textContent: '', listeners: {}, addEventListener: (type, fn) => (at.listeners[type] ??= []).push(fn), focus: () => (focused = id), querySelectorAll: () => [] };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, activeElement: null };
globalThis.location = { hash: '#/shop/board' };
globalThis.localStorage = { getItem: () => null, setItem() {} };

const { boardHtml } = await import('../public/board.js');
const { hooks, route, state } = await import('../public/shared.js');

const off = { on: false, since: null, built: true };
const project = (id) => ({ id, name: id, cards: [], epics: [], briefs: [], choices: [], chats: [], columns: [{ id: 'review', title: 'Your review', hint: '' }], auto: { fix: { ...off }, merge: { ...off }, notice: null } });
state.projects = [{ id: 'shop' }, { id: 'other' }];

let html = '';
const draw = () => (html = boardHtml(state.data, route()));
hooks.render = draw;

/** A fresh page of the project, and what the server was sent. `answer` is what it says to a POST. */
function open(answer = () => ({ ok: true, json: async () => ({ message: 'Done.' }) })) {
  location.hash = '#/other/home';
  boardHtml(project('other'), { project: 'other', view: 'home' });
  location.hash = '#/shop/board';
  state.data = project('shop');
  draw();
  const sent = [];
  const saved = [];
  let loads = 0;
  let overviews = 0;
  hooks.overview = async () => overviews++;
  hooks.load = async () => {
    loads++;
    for (const [, url, body] of saved) state.data.auto[url.endsWith('fix') ? 'fix' : 'merge'].on = JSON.parse(body).on;
    draw();
  };
  globalThis.fetch = async (url, options) => {
    sent.push([options.method, url, options.body]);
    const res = answer();
    if (res.ok) saved.push([options.method, url, options.body]);
    return res;
  };
  focused = null;
  element('said').textContent = '';
  return { sent, loads: () => loads, overviews: () => overviews };
}

/** A click on the button with this `data-` name and value. */
async function click(name, which, detail = 1) {
  const button = { dataset: { [name]: which } };
  const target = { closest: (selector) => (selector.includes(`[data-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}]`) ? button : null) };
  for (const listener of element('view').listeners.click) listener({ target, detail });
  await new Promise((resolve) => setImmediate(resolve));
}

test('turning on asks first: nothing is sent until OK, and Cancel sends nothing', async () => {
  const page = open();
  await click('auto', 'fix');
  assert.match(html, /data-auto-yes="fix"/);
  assert.equal(focused, 'auto-ask');
  await click('autoNo', 'fix');
  assert.doesNotMatch(html, /data-auto-yes/);
  assert.equal(focused, 'auto-fix');
  assert.deepEqual(page.sent, []);
});

test('OK turns it on, reads the project again and says so', async () => {
  const page = open();
  await click('auto', 'merge');
  await click('autoYes', 'merge');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"on":true}']]);
  assert.equal(page.loads(), 1);
  // The Overview says which switch is on, so it is read again too.
  assert.equal(page.overviews(), 1);
  assert.equal(element('said').textContent, 'Done.');
  assert.equal(focused, 'auto-merge');
  assert.doesNotMatch(html, /data-auto-yes/);
  assert.match(html, /data-auto="merge" aria-pressed="true"/);
  assert.match(html, /data-auto="fix" aria-pressed="false"/);
});

test('turning off asks nothing', async () => {
  const page = open();
  state.data.auto.fix = { on: true, since: '2030-01-01T10:00:00.000Z', built: true };
  draw();
  await click('auto', 'fix');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-fix', '{"on":false}']]);
  assert.doesNotMatch(html, /data-auto-yes/);
});

test('a click that fails is said at the switches', async () => {
  open(() => ({ ok: false, text: async () => 'Auto-fix stays off: it could not be saved.' }));
  await click('auto', 'fix');
  await click('autoYes', 'fix');
  assert.match(html, /<p class="notice" role="alert">Auto-fix stays off: it could not be saved\.<\/p>/);
  assert.equal(element('said').textContent, '');
  assert.match(html, /data-auto="fix" aria-pressed="false">/);
});

test('a server that does not answer is said in plain words', async () => {
  open(() => {
    throw new TypeError('fetch failed');
  });
  await click('auto', 'fix');
  await click('autoYes', 'fix');
  assert.match(html, /The board’s server did not answer/);
});

test('the question and a failed click belong to one project', async () => {
  open(() => ({ ok: false, text: async () => 'No.' }));
  await click('auto', 'fix');
  await click('autoYes', 'fix');
  await click('auto', 'merge');
  assert.match(html, /data-auto-yes="merge"/);
  location.hash = '#/other/board';
  state.data = project('other');
  draw();
  assert.doesNotMatch(html, /data-auto-yes|role="alert"/);
});

test('a click that fails after the user went to another project is not said there', async () => {
  let fail;
  open(() => new Promise((resolve) => (fail = () => resolve({ ok: false, text: async () => 'No.' }))));
  await click('auto', 'fix');
  await click('autoYes', 'fix');
  location.hash = '#/other/board';
  state.data = project('other');
  draw();
  fail();
  await new Promise((resolve) => setImmediate(resolve));
  assert.doesNotMatch(html, /role="alert"/);
});

test('the sentence about a change from outside has an OK that says "off" again to a switch that is off', async () => {
  const page = open();
  state.data.auto = { fix: { on: true, since: null, built: true }, merge: { ...off }, notice: 'The switches were changed outside the board.' };
  draw();
  assert.match(html, /role="alert">The switches were changed outside the board\.<\/p><button type="button" class="quiet" id="auto-ok" data-auto-ok="merge">OK<\/button>/);
  await click('autoOk', 'merge');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"on":false}']]);
});

test('without that sentence there is no OK', () => {
  open();
  assert.doesNotMatch(html, /data-auto-ok/);
});

/** What the heads hold, and what stands in the panel under them. The heads are closed where the panel begins. */
function parts() {
  const [before, panel = ''] = html.split('<div class="switch-says">');
  const heads = before.split('<div class="heads">')[1];
  if (panel) assert.equal(heads.split('</div>').length, heads.split('<div').length + 1);
  return { heads, panel };
}

test('the question stands under the column heads, for both switches, and one at a time', async () => {
  open();
  assert.equal(parts().panel, '');
  for (const [which, other] of [['fix', 'merge'], ['merge', 'fix']]) {
    await click('auto', which);
    const { heads, panel } = parts();
    assert.doesNotMatch(heads, /class="confirm"|data-auto-yes/);
    assert.match(panel, new RegExp(`class="confirm" id="auto-ask" tabindex="-1"[^]*data-auto-yes="${which}"`));
    assert.doesNotMatch(panel, new RegExp(`data-auto-yes="${other}"`));
    // The button stays in the head, says that its question is open, and is not on.
    assert.match(heads, new RegExp(`data-auto="${which}" aria-pressed="false" aria-expanded="true" aria-controls="auto-ask">`));
    assert.match(heads, new RegExp(`data-auto="${other}" aria-pressed="false">`));
  }
});

test('the sentence about a change from outside and the one about a failed click stand in the same place', async () => {
  open(() => ({ ok: false, text: async () => 'It could not be saved.' }));
  state.data.auto.notice = 'Auto-fix was turned off from outside.';
  await click('auto', 'fix');
  await click('autoYes', 'fix');
  const { heads, panel } = parts();
  assert.match(panel, /Auto-fix was turned off from outside\.[^]*id="auto-ok"[^]*It could not be saved\./);
  assert.doesNotMatch(heads, /role="alert"|auto-ok/);
});

test('after opening the keyboard is on the question, and a second click sends nothing', async () => {
  const page = open();
  for (const which of ['fix', 'merge']) {
    await click('auto', which);
    assert.equal(focused, 'auto-ask');
    focused = null;
    await click('auto', which);
    assert.equal(focused, 'auto-ask');
  }
  assert.deepEqual(page.sent, []);
});

/** A key in the Board; true when it was used up. */
function press(key) {
  let used = false;
  for (const listener of element('view').listeners.keydown) listener({ key, preventDefault: () => (used = true) });
  return used;
}

test('Escape closes the question, gives the keyboard back to the switch and is used up', async () => {
  const page = open();
  assert.equal(press('Escape'), false);
  await click('auto', 'merge');
  assert.equal(press('Tab'), false);
  assert.match(html, /data-auto-yes="merge"/);
  assert.equal(press('Escape'), true);
  assert.doesNotMatch(html, /data-auto-yes/);
  assert.equal(focused, 'auto-merge');
  assert.deepEqual(page.sent, []);
});

test('Escape is left alone while the switch is being saved, and when it was turned on from outside', async () => {
  let answer;
  open(() => new Promise((resolve) => (answer = () => resolve({ ok: true, json: async () => ({ message: 'Done.' }) }))));
  await click('auto', 'fix');
  await click('autoYes', 'fix');
  assert.equal(press('Escape'), false);
  assert.match(html, /data-auto-yes="fix" disabled>Turning on…/);
  answer();
  await new Promise((resolve) => setImmediate(resolve));
  await click('auto', 'merge');
  state.data.auto.merge = { on: true, since: '2030-01-01T10:00:00.000Z', built: true };
  draw();
  assert.equal(press('Escape'), false);
});

test('the second click of a double click that lands on "OK" turns nothing on, and Enter on "OK" still does', async () => {
  const page = open();
  await click('auto', 'merge');
  for (const clicks of [2, 3]) await click('autoYes', 'merge', clicks);
  assert.deepEqual(page.sent, []);
  assert.match(html, /data-auto-yes="merge"/);
  // A key press counts as no click at all.
  await click('autoYes', 'merge', 0);
  assert.equal(page.sent.length, 1);
});
