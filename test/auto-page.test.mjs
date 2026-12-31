// The clicks on the switches above the columns of the Board: asking first, what goes to the server, and what is said after.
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
const choice = { on: false, since: null, built: true, allBuilt: true };
const project = (id) => ({ id, name: id, securityRole: false, cards: [], epics: [], briefs: [], choices: [], chats: [], columns: [{ id: 'review', title: 'Your review', hint: '' }], auto: { fix: { ...off }, merge: { ...choice }, notice: null } });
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
    for (const [, url, body] of saved) {
      const { on, position } = JSON.parse(body);
      if (url.endsWith('fix')) state.data.auto.fix.on = on;
      else Object.assign(state.data.auto.merge, { on: position ? position !== 'off' : on, all: position === 'all', since: '2030-01-01T10:00:00.000Z' });
    }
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
  await click('merge', 'ordinary');
  assert.equal(focused, 'auto-merge-ask');
  assert.deepEqual(page.sent, []);
  await click('mergeYes', 'ordinary');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"position":"ordinary"}']]);
  assert.equal(page.loads(), 1);
  // The Overview says which switch is on, so it is read again too.
  assert.equal(page.overviews(), 1);
  assert.equal(element('said').textContent, 'Done.');
  assert.equal(focused, 'auto-merge-ordinary');
  assert.doesNotMatch(html, /data-merge-yes/);
  assert.match(html, /data-merge="ordinary" aria-pressed="true"/);
  assert.match(html, /data-auto="fix" aria-pressed="false"/);
});

test('a wider position asks first and a narrower one works at once', async () => {
  const page = open();
  state.data.auto.merge = { ...choice, on: true, since: '2030-01-01T10:00:00.000Z' };
  draw();
  await click('merge', 'all');
  assert.match(html, /data-merge-yes="all"/);
  assert.deepEqual(page.sent, []);
  await click('mergeNo', '');
  assert.doesNotMatch(html, /data-merge-yes/);
  assert.equal(focused, 'auto-merge-all');
  assert.deepEqual(page.sent, []);
  await click('merge', 'off');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"position":"off"}']]);
  assert.doesNotMatch(html, /data-merge-yes/);
});

test('the position that holds sends nothing, and closes a question', async () => {
  const page = open();
  await click('merge', 'all');
  await click('merge', 'off');
  assert.doesNotMatch(html, /data-merge-yes/);
  assert.equal(focused, 'auto-merge-off');
  assert.deepEqual(page.sent, []);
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
  await click('merge', 'ordinary');
  assert.match(html, /data-merge-yes="ordinary"/);
  location.hash = '#/other/board';
  state.data = project('other');
  draw();
  assert.doesNotMatch(html, /data-auto-yes|data-merge-yes|role="alert"/);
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
  state.data.auto = { fix: { on: true, since: null, built: true }, merge: { ...choice }, notice: 'The switches were changed outside the board.' };
  draw();
  assert.match(html, /role="alert">The switches were changed outside the board\.<\/p><button type="button" class="quiet" id="auto-ok" data-auto-ok="merge">OK<\/button>/);
  await click('autoOk', 'merge');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"on":false}']]);
  // The keyboard stays on a button that is there.
  assert.equal(focused, 'auto-merge-off');
});

test('without that sentence there is no OK', () => {
  open();
  assert.doesNotMatch(html, /data-auto-ok/);
});

/** The line of the switches, what stands in the panel right under it, and the board that comes after. */
function parts() {
  const at = html.indexOf('<div class="board');
  const [line, panel = ''] = html.slice(html.indexOf('<div class="switches"'), at).split('<div class="switch-says">');
  // The line is closed where the panel begins.
  assert.equal(line.split('</div>').length, line.split('<div').length);
  return { line, panel, board: html.slice(at) };
}

test('the question stands under the line of the switches, for both switches, and one at a time', async () => {
  open();
  assert.equal(parts().panel, '');
  await click('auto', 'fix');
  let { line, panel, board } = parts();
  assert.doesNotMatch(line + board, /class="confirm|data-auto-yes/);
  assert.match(panel, /class="confirm" id="auto-ask" tabindex="-1"[^]*data-auto-yes="fix"/);
  assert.doesNotMatch(panel, /data-merge-yes/);
  // The button stays on its line, says that its question is open, and is not on.
  assert.match(line, /data-auto="fix" aria-pressed="false" aria-expanded="true" aria-controls="auto-ask">/);
  await click('merge', 'ordinary');
  ({ line, panel, board } = parts());
  assert.doesNotMatch(line + board, /class="confirm|data-merge-yes/);
  assert.match(panel, /class="confirm ask-strip" id="auto-merge-ask"[^]*data-merge-yes="ordinary"/);
  assert.doesNotMatch(panel, /data-auto-yes/);
  assert.match(line, /data-merge="ordinary" aria-pressed="false" aria-expanded="true" aria-controls="auto-merge-ask">/);
});

test('the sentence about a change from outside and the one about a failed click stand in the same place', async () => {
  open(() => ({ ok: false, text: async () => 'It could not be saved.' }));
  state.data.auto.notice = 'Auto-fix was turned off from outside.';
  await click('auto', 'fix');
  await click('autoYes', 'fix');
  const { line, panel, board } = parts();
  assert.match(panel, /Auto-fix was turned off from outside\.[^]*id="auto-ok"[^]*It could not be saved\./);
  assert.doesNotMatch(line + board, /role="alert"|auto-ok/);
});

test('after opening the keyboard is on the question, and a second click sends nothing', async () => {
  const page = open();
  for (const [name, which, question] of [['auto', 'fix', 'auto-ask'], ['merge', 'ordinary', 'auto-merge-ask']]) {
    await click(name, which);
    assert.equal(focused, question);
    focused = null;
    await click(name, which);
    assert.equal(focused, question);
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
  await click('merge', 'all');
  assert.equal(press('Tab'), false);
  assert.match(html, /data-merge-yes="all"/);
  assert.equal(press('Escape'), true);
  assert.doesNotMatch(html, /data-merge-yes/);
  assert.equal(focused, 'auto-merge-all');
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
  await click('merge', 'ordinary');
  state.data.auto.merge = { ...choice, on: true, since: '2030-01-01T10:00:00.000Z' };
  draw();
  assert.equal(press('Escape'), false);
});

test('the second click of a double click that lands on "OK" turns nothing on, and Enter on "OK" still does', async () => {
  const page = open();
  await click('merge', 'all');
  for (const clicks of [2, 3]) await click('mergeYes', 'all', clicks);
  await click('auto', 'fix');
  await click('autoYes', 'fix', 2);
  assert.deepEqual(page.sent, []);
  assert.match(html, /data-auto-yes="fix"/);
  // A key press counts as no click at all.
  await click('autoYes', 'fix', 0);
  assert.equal(page.sent.length, 1);
});

/* ---------- the three positions of auto-merge (AB-258): the markup ---------- */
const { autoChoiceHtml, mergeQuestionHtml, positionOf } = await import('../public/auto-choice.js');
const { sinceText } = await import('../public/shared.js');
const words = (html) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
const NOW = Date.parse('2030-01-01T14:00:00Z');
const AT = '2030-01-01T09:12:00Z';
const pressed = (html) => [...html.matchAll(/data-merge="(\w+)" aria-pressed="true"/g)].map((m) => m[1]);

test('the head shows three buttons, the one that holds filled, and one line that says what it means', () => {
  const cases = [
    [{ on: false, built: true, allBuilt: true }, 'off', 'Every ticket waits for you.'],
    [{ on: true, since: AT, built: true, allBuilt: true }, 'ordinary', `Since ${sinceText(AT, NOW)}. Sensitive and large tickets wait for you.`],
    [{ on: true, since: AT, built: true, allBuilt: true, all: true }, 'all', `Since ${sinceText(AT, NOW)}. Sensitive and large tickets go too.`],
    [{ on: false, built: true, allBuilt: true, all: true }, 'off', 'Every ticket waits for you.'],
    [{ on: true, since: AT, built: true, all: 'true' }, 'ordinary', `Since ${sinceText(AT, NOW)}. Sensitive and large tickets wait for you.`],
  ];
  for (const [merge, at, line] of cases) {
    const html = autoChoiceHtml(merge, { now: NOW });
    assert.equal(positionOf(merge), at);
    assert.deepEqual(pressed(html), [at]);
    assert.ok(words(html).includes(line), line);
    assert.match(words(html), /^Auto-mergeOffOrdinary ticketsAlmost all tickets/);
    assert.match(html, /class="seg" role="group" aria-label="Auto-merge"/);
  }
});

test('the widest position says that it is coming where it is not built, and a click on its way holds the buttons', () => {
  const real = autoChoiceHtml({ on: false, built: true });
  assert.match(real, /data-merge="all" aria-pressed="false" disabled aria-describedby="auto-merge-all-later"/);
  assert.match(real, /id="auto-merge-all-later">Almost all tickets: coming later/);
  assert.doesNotMatch(real, /data-merge="ordinary" aria-pressed="false" disabled/);
  assert.doesNotMatch(autoChoiceHtml({ on: false, built: true, allBuilt: true }), /disabled|coming later/);
  assert.match(autoChoiceHtml({ on: false, built: false }), /data-merge="ordinary" aria-pressed="false" disabled/);
  assert.equal(autoChoiceHtml({ on: false, built: true, allBuilt: true }, { busy: true }).match(/ disabled/g).length, 3);
  assert.match(autoChoiceHtml({ on: false, built: true, allBuilt: true }, { asking: 'all' }), /data-merge="all" aria-pressed="false" aria-expanded="true" aria-controls="auto-merge-ask"/);
});

const ready = (...keys) => keys.map((key) => ({ key, href: `#/shop/board/${key}` }));
const ask = (from, to, over = {}) => mergeQuestionHtml({ from, to, name: 'Shop', specialist: true, ...over });

test('each wider step asks its own question, with three columns and the keys that are ready', () => {
  const small = ask('off', 'ordinary', { ready: ready('A-1') });
  const wider = ask('ordinary', 'all', { ready: ready('A-2', 'A-3') });
  const both = ask('off', 'all', { ready: ready('A-1', 'A-2', 'A-3'), ordinary: ready('A-1') });
  for (const html of [small, wider, both]) {
    assert.match(words(html), /What you let go.*What stays as it is.*What still waits for you/);
    assert.match(words(html), /A change that rolls out to an environment\./);
    assert.match(words(html), /Where a security review is needed, it found nothing important\./);
    assert.match(html, /id="auto-merge-ask" tabindex="-1" role="group" aria-labelledby="auto-merge-ask-title"/);
    assert.match(html, /data-merge-no>Cancel/);
    // Nothing of production yet (AB-259).
    assert.doesNotMatch(words(html), /goes to production/);
  }
  assert.match(words(small), /merge ordinary tickets in Shop\?.*Sensitive and large tickets\./);
  assert.match(words(small), /1 is ready now and goes at the next look: A-1\./);
  assert.match(words(wider), /merge almost all tickets in Shop\?.*2 are ready now, and the board merges them one by one: A-2 and A-3\./);
  assert.doesNotMatch(words(wider), /Sensitive and large tickets\.A change/);
  assert.match(words(both), /Auto-merge is off now\..*3 are ready now, and the board merges them one by one: A-1, A-2 and A-3\. With only ordinary tickets that is A-1\./);
  assert.match(words(ask('off', 'all', { ready: ready('A-2') })), /With only ordinary tickets none is\./);
  assert.match(words(ask('ordinary', 'all')), /None is ready now\./);
  assert.match(both, /<a href="#\/shop\/board\/A-2">A-2<\/a>/);
});

test('from off to almost all the filled button is the smaller step, and without a specialist the question says so', () => {
  const buttons = (html) => [...html.matchAll(/<button type="button"( class="quiet")?[^>]*data-merge-yes="(\w+)"[^>]*>([^<]*)</g)].map((m) => [m[2], !m[1], m[3]]);
  assert.deepEqual(buttons(ask('off', 'ordinary')), [['ordinary', true, 'Turn on']]);
  assert.deepEqual(buttons(ask('ordinary', 'all')), [['all', true, 'Turn on']]);
  assert.deepEqual(buttons(ask('off', 'all')), [['ordinary', true, 'Start with ordinary tickets'], ['all', false, 'Turn on for almost all']]);
  for (const specialist of [false, undefined]) assert.match(words(ask('off', 'all', { specialist })), /This project has no security specialist, so nobody looks at security apart\./);
  // A narrower position asks nothing.
  for (const [from, to] of [['all', 'ordinary'], ['ordinary', 'off'], ['all', 'off'], ['off', 'off']]) assert.equal(ask(from, to), '');
  assert.equal(ask('off', 'all', { busy: true }).match(/ disabled/g).length, 3);
  assert.doesNotMatch(mergeQuestionHtml({ from: 'off', to: 'ordinary', name: '<b>', ready: ready('<i>') }), /<b>|<i>/);
});
