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

test('pressing a switch sends nothing and puts the keyboard on the panel, whatever it shows', async () => {
  const page = open();
  for (const [which, on] of [['fix', false], ['fix', true], ['merge', false], ['merge', true]]) {
    state.data.auto[which] = { ...(which === 'fix' ? off : choice), on, since: on ? '2030-01-01T10:00:00.000Z' : null };
    draw();
    focused = null;
    await click('switch', which);
    assert.match(html, /<div class="sw-panel[^"]*" id="switch-panel" tabindex="-1" role="group"/);
    assert.match(html, new RegExp(`id="auto-${which}" data-switch="${which}" aria-expanded="true" aria-controls="switch-panel"`));
    assert.equal(html.match(/aria-expanded="true"/g).length, 1);
    assert.equal(focused, 'switch-panel');
    await click('switch', which); // pressed again: closed
    assert.doesNotMatch(html, /sw-panel/);
    assert.equal(focused, `auto-${which}`);
  }
  assert.deepEqual(page.sent, []);
});

test('one panel at a time, and "Close" closes it', async () => {
  const page = open();
  await click('switch', 'fix');
  await click('switch', 'merge');
  assert.equal(html.match(/id="switch-panel"/g).length, 1);
  assert.doesNotMatch(html, /data-auto-yes/);
  assert.match(html, /id="auto-fix" data-switch="fix" aria-expanded="false" aria-label/);
  await click('switchClose', '');
  assert.doesNotMatch(html, /sw-panel/);
  assert.equal(focused, 'auto-merge');
  assert.deepEqual(page.sent, []);
});

test('turning on asks first: nothing is sent until OK, and Cancel closes and sends nothing', async () => {
  const page = open();
  await click('switch', 'fix');
  assert.match(html, /data-auto-yes="fix"/);
  await click('autoNo', 'fix');
  assert.doesNotMatch(html, /sw-panel/);
  assert.equal(focused, 'auto-fix');
  assert.deepEqual(page.sent, []);
  await click('switch', 'fix');
  await click('autoYes', 'fix');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-fix', '{"on":true}']]);
  assert.doesNotMatch(html, /sw-panel/);
  assert.equal(focused, 'auto-fix');
});

test('a choice of auto-merge is sent after its question, reads the project again and says so', async () => {
  const page = open();
  await click('switch', 'merge');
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
  // The panel stays, with what was chosen in it.
  assert.match(html, /id="switch-panel"[^]*data-merge="ordinary" aria-pressed="true"/);
  assert.match(html, /aria-label="Auto-merge: ordinary tickets">/);
});

test('a wider position asks first and a narrower one works at once', async () => {
  const page = open();
  state.data.auto.merge = { ...choice, on: true, since: '2030-01-01T10:00:00.000Z' };
  draw();
  await click('switch', 'merge');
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
  await click('switch', 'merge');
  await click('merge', 'all');
  await click('merge', 'off');
  assert.doesNotMatch(html, /data-merge-yes/);
  assert.equal(focused, 'auto-merge-off');
  assert.deepEqual(page.sent, []);
});

test('turning auto-fix off takes the switch and then "Turn off"', async () => {
  const page = open();
  state.data.auto.fix = { on: true, since: '2030-01-01T10:00:00.000Z', built: true };
  draw();
  await click('switch', 'fix');
  assert.deepEqual(page.sent, []);
  await click('autoOff', 'fix');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-fix', '{"on":false}']]);
  assert.doesNotMatch(html, /sw-panel/);
  assert.equal(focused, 'auto-fix');
});

test('the panel of auto-fix lapses when it is turned on or off elsewhere: "Turn off" and "OK" never change places', async () => {
  open();
  for (const on of [true, false]) {
    state.data.auto.fix = { on, since: null, built: true };
    draw();
    await click('switch', 'fix');
    assert.match(html, /sw-panel/);
    state.data.auto.fix = { on: !on, since: null, built: true };
    draw();
    assert.doesNotMatch(html, /sw-panel|data-auto-yes|data-auto-off|aria-expanded="true"/);
    assert.equal(press('Escape'), false);
    // Back to what it was, the panel does not come back by itself.
    state.data.auto.fix = { on, since: null, built: true };
    draw();
    assert.doesNotMatch(html, /sw-panel/);
    state.data.auto.fix = { on: !on, since: null, built: true };
    draw();
    // The next press opens what is so now.
    await click('switch', 'fix');
    assert.match(html, on ? /data-auto-yes="fix"/ : /data-auto-off="fix"/);
    await click('switch', 'fix');
  }
});

test('a click that fails is said at the switches, without a panel open', async () => {
  open(() => ({ ok: false, text: async () => 'Auto-fix stays off: it could not be saved.' }));
  await click('switch', 'fix');
  await click('autoYes', 'fix');
  assert.match(html, /<div class="sw-panel" id="switch-panel"><p class="notice" role="alert">Auto-fix stays off: it could not be saved\.<\/p><\/div>/);
  assert.equal(element('said').textContent, '');
  assert.match(html, /aria-label="Auto-fix: off">/);
});

test('a server that does not answer is said in plain words', async () => {
  open(() => {
    throw new TypeError('fetch failed');
  });
  await click('switch', 'fix');
  await click('autoYes', 'fix');
  assert.match(html, /The board’s server did not answer/);
});

test('the panel and a failed click belong to one project', async () => {
  open(() => ({ ok: false, text: async () => 'No.' }));
  await click('switch', 'fix');
  await click('autoYes', 'fix');
  await click('switch', 'merge');
  await click('merge', 'ordinary');
  assert.match(html, /data-merge-yes="ordinary"/);
  location.hash = '#/other/board';
  state.data = project('other');
  draw();
  assert.doesNotMatch(html, /sw-panel|role="alert"/);
});

test('a click that fails after the user went to another project is not said there', async () => {
  let fail;
  open(() => new Promise((resolve) => (fail = () => resolve({ ok: false, text: async () => 'No.' }))));
  await click('switch', 'fix');
  await click('autoYes', 'fix');
  location.hash = '#/other/board';
  state.data = project('other');
  draw();
  fail();
  await new Promise((resolve) => setImmediate(resolve));
  assert.doesNotMatch(html, /role="alert"/);
});

test('the sentence about a change from outside shows without a press, with an OK that says "off" again to a switch that is off', async () => {
  const page = open();
  state.data.auto = { fix: { on: true, since: null, built: true }, merge: { ...choice }, notice: 'The switches were changed outside the board.' };
  draw();
  assert.match(html, /role="alert">The switches were changed outside the board\.<\/p><button type="button" class="quiet" id="auto-ok" data-auto-ok="merge">OK<\/button>/);
  await click('autoOk', 'merge');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"on":false}']]);
  // The keyboard stays on a button that is there.
  assert.equal(focused, 'auto-merge');
});

test('without that sentence there is no OK and no panel', () => {
  open();
  assert.doesNotMatch(html, /data-auto-ok|sw-panel/);
});

test('the panel stands after the column heads and holds everything a switch asks and says', async () => {
  open(() => ({ ok: false, text: async () => 'It could not be saved.' }));
  state.data.auto.notice = 'Auto-fix was turned off from outside.';
  await click('switch', 'fix');
  await click('autoYes', 'fix');
  await click('switch', 'merge');
  await click('merge', 'ordinary');
  const [before, panel] = html.split('<div class="sw-panel');
  assert.match(before, /<div class="heads">/);
  assert.doesNotMatch(before, /class="confirm|role="alert"|data-merge/);
  assert.match(panel, /data-merge="ordinary" aria-pressed="false" aria-expanded="true" aria-controls="auto-merge-ask">[^]*id="auto-merge-ask"[^]*data-merge-yes="ordinary"[^]*Auto-fix was turned off from outside\./);
});

test('a second press on the question of auto-merge sends nothing and stays on it', async () => {
  const page = open();
  await click('switch', 'merge');
  await click('merge', 'ordinary');
  focused = null;
  await click('merge', 'ordinary');
  assert.equal(focused, 'auto-merge-ask');
  assert.deepEqual(page.sent, []);
});

/** A key in the Board; true when it was used up. */
function press(key) {
  let used = false;
  for (const listener of element('view').listeners.keydown) listener({ key, preventDefault: () => (used = true) });
  return used;
}

test('Escape closes the panel, gives the keyboard back to the switch and is used up; a question of auto-merge goes first', async () => {
  const page = open();
  assert.equal(press('Escape'), false);
  await click('switch', 'fix');
  assert.equal(press('Tab'), false);
  assert.equal(press('Escape'), true);
  assert.doesNotMatch(html, /sw-panel/);
  assert.equal(focused, 'auto-fix');
  await click('switch', 'merge');
  await click('merge', 'all');
  assert.equal(press('Escape'), true);
  assert.doesNotMatch(html, /data-merge-yes/);
  assert.match(html, /sw-panel/);
  assert.equal(focused, 'auto-merge-all');
  assert.equal(press('Escape'), true);
  assert.doesNotMatch(html, /sw-panel/);
  assert.equal(focused, 'auto-merge');
  assert.equal(press('Escape'), false);
  assert.deepEqual(page.sent, []);
});

test('Escape is left alone while the switch is being saved', async () => {
  let answer;
  open(() => new Promise((resolve) => (answer = () => resolve({ ok: true, json: async () => ({ message: 'Done.' }) }))));
  await click('switch', 'fix');
  await click('autoYes', 'fix');
  assert.equal(press('Escape'), false);
  assert.match(html, /data-auto-yes="fix" disabled>Turning on…/);
  answer();
  await new Promise((resolve) => setImmediate(resolve));
});

test('the second click of a double click answers nothing, and Enter on "OK" still does', async () => {
  const page = open();
  await click('switch', 'merge', 2);
  assert.doesNotMatch(html, /sw-panel/);
  await click('switch', 'merge');
  // Nor does it land on a position that the panel brought under the pointer.
  state.data.auto.merge = { ...choice, on: true, since: '2030-01-01T10:00:00.000Z' };
  draw();
  await click('merge', 'off', 2);
  state.data.auto.merge = { ...choice };
  draw();
  await click('merge', 'all');
  for (const clicks of [2, 3]) await click('mergeYes', 'all', clicks);
  await click('switch', 'fix');
  await click('autoYes', 'fix', 2);
  await click('autoOff', 'fix', 2);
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

/* ---------- a project that is or may be live (AB-259) ---------- */

const { backText, unreadText } = await import('../public/auto-choice.js');

const LATER = Date.parse('2030-01-05T15:00:00');
const SAID = '2030-01-05T09:05:00';
const UNSURE = { is: 'unsure', why: null, unread: false };
const STILL = { is: 'not-live', why: null, unread: false };
const DOCUMENT = { is: 'live', why: 'document', unread: false };
const askWidest = (more) => mergeQuestionHtml({ from: 'ordinary', to: 'all', name: 'Shop <b>', now: LATER, ...more });
const plain = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

test('not sure: first the one question, with “Not yet”, “Yes” and “Cancel”', () => {
  const html = askWidest({ live: UNSURE });
  assert.match(plain(html), /Is Shop &lt;b&gt; in production\? The board can’t tell from its documents\. Not yet Yes Cancel/);
  assert.match(html, /id="auto-merge-ask" tabindex="-1"/);
  assert.match(html, /data-not-yet[^]*data-said-live[^]*data-merge-no/);
  assert.doesNotMatch(html, /data-merge-yes/);
  // Only for the widest position.
  assert.doesNotMatch(mergeQuestionHtml({ from: 'off', to: 'ordinary', name: 'Shop', live: UNSURE }), /in production\?/);
  assert.doesNotMatch(askWidest({ live: { ...STILL, unread: true } }), /data-merge-yes|data-not-yet/);
  assert.match(plain(askWidest({ live: { ...UNSURE, unread: true } })), /can’t tell just now whether Shop &lt;b&gt; is in production\./);
});

test('not live: the question of before, with since when, and a button that leads to the one for live', () => {
  const html = askWidest({ live: STILL, notLive: SAID });
  assert.match(plain(html), /Let the board merge almost all tickets in Shop &lt;b&gt;\?[^]*You say it isn’t in production, since 09:05\. It is in production now/);
  assert.match(plain(html), /goes back to “Ordinary tickets” by itself when Shop &lt;b&gt; goes to production\./);
  assert.match(html, /data-said-live[^]*data-merge-yes="all">Turn on<\/button>/);
  assert.doesNotMatch(html, /type="checkbox"/);
});

test('live: “Turn on anyway” only after the tick, and the filled button keeps or starts with ordinary tickets', () => {
  for (const more of [{ live: DOCUMENT }, { live: STILL, notLive: SAID, saidLive: true }, { live: UNSURE, saidLive: true }]) {
    const before = askWidest(more);
    assert.match(plain(before), /Shop &lt;b&gt; is in production\. Still let the board merge almost all tickets\? Real customers use it now\./);
    assert.match(before, /<input type="checkbox" id="auto-merge-read" data-read> <span>I have read this\. Mistakes in these tickets can reach customers before I see them\.<\/span>/);
    assert.match(before, /<button type="button" id="auto-merge-no" data-merge-no>Keep “Ordinary tickets”<\/button><button type="button" class="quiet" id="auto-merge-yes-all" data-merge-yes="all" data-accept disabled>Turn on anyway<\/button><span class="muted">First tick that you read it<\/span>/);
    const after = askWidest({ ...more, read: true });
    assert.match(after, /data-read checked>/);
    assert.match(after, /data-merge-yes="all" data-accept>Turn on anyway<\/button><\/p>/);
  }
  const skip = askWidest({ from: 'off', live: DOCUMENT });
  assert.match(plain(skip), /is in production, and auto-merge is off now\. Turn it on for almost all tickets at once\?/);
  assert.match(skip, /<button type="button" id="auto-merge-yes-ordinary" data-merge-yes="ordinary">Start with ordinary tickets<\/button>[^]*Turn on anyway<\/button><button type="button" class="quiet" id="auto-merge-no" data-merge-no>Cancel/);
});

test('the notice says since when and why', () => {
  const back = (why, at = '2030-01-05T14:20:00') => backText('Lemon Shop', { at, why }, LATER);
  assert.equal(back('document'), 'Auto-merge is back on “Ordinary tickets” since today at 14:20: Lemon Shop is in production. Sensitive and large tickets wait for you again.');
  assert.match(back('build'), /14:20: a build for production was merged\./);
  assert.match(back('unsure', '2030-01-03T08:00:00'), /since 3 Jan at 08:00: the board can’t tell whether Lemon Shop is in production\./);
});

test('under the three buttons it says when the project is live', () => {
  const line = (live) => plain(autoChoiceHtml({ on: false, built: true, allBuilt: true }, { name: 'Lemon Shop', live }));
  assert.match(line(DOCUMENT), /Every ticket waits for you\. Lemon Shop is in production\./);
  for (const live of [STILL, UNSURE, null, undefined]) assert.doesNotMatch(line(live), /in production/);
});

test('the notice shows without a press until OK, which is sent to the server', async () => {
  const page = open();
  state.data.auto.back = { at: '2030-01-05T14:20:00', why: 'build' };
  draw();
  assert.match(html, /role="alert">Auto-merge is back on “Ordinary tickets”[^<]*<\/p><button type="button" class="quiet" id="auto-back-ok" data-back-ok>OK<\/button>/);
  await click('backOk', '');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"seen":true}']]);
  assert.equal(focused, 'auto-merge');
});

test('“Not yet” is sent and the question stays; “Yes” is not sent', async () => {
  const page = open();
  state.data.live = UNSURE;
  draw();
  await click('switch', 'merge');
  await click('merge', 'all');
  await click('saidLive', '');
  assert.match(html, /Turn on anyway/);
  assert.equal(focused, 'auto-merge-ask');
  assert.deepEqual(page.sent, []);
  // Cancel, and the next time the same first question comes.
  await click('mergeNo', '');
  await click('merge', 'all');
  assert.match(html, /data-not-yet/);
  await click('notYet', '');
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"notYet":true}']]);
  assert.match(html, /id="auto-merge-ask"/);
});

test('the tick lets “Turn on anyway” send that it was read, and it is gone for the next question', async () => {
  const page = open();
  state.data.live = DOCUMENT;
  draw();
  await click('switch', 'merge');
  await click('merge', 'all');
  const tick = (checked) => {
    for (const listener of element('view').listeners.change) listener({ target: { dataset: { read: '' }, checked } });
  };
  tick(true);
  assert.match(html, /data-accept>Turn on anyway/);
  assert.equal(focused, 'auto-merge-read');
  await click('mergeNo', '');
  await click('merge', 'all');
  assert.match(html, /data-accept disabled>/);
  tick(true);
  for (const listener of element('view').listeners.click) listener({ target: { closest: () => ({ dataset: { mergeYes: 'all', accept: '' } }) }, detail: 1 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"position":"all","accepted":true}']]);
});

test('after “Yes” the click says that the user said it is in production', async () => {
  const page = open();
  state.data.live = UNSURE;
  draw();
  await click('switch', 'merge');
  await click('merge', 'all');
  await click('saidLive', '');
  for (const listener of element('view').listeners.change) listener({ target: { dataset: { read: '' }, checked: true } });
  for (const listener of element('view').listeners.click) listener({ target: { closest: () => ({ dataset: { mergeYes: 'all', accept: '' } }) }, detail: 1 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(page.sent, [['POST', '/api/projects/shop/auto-merge', '{"position":"all","accepted":true,"saidLive":true}']]);
});

test('the question says which environment the board can’t see going live, and only then (AB-259)', () => {
  const said = /The board can’t see when &lt;i&gt; or prod goes live: auto-merge only goes back by itself once docs\/releases\.md says “live: yes” there\./;
  const blind = ['<i>', 'prod'];
  for (const is of ['unsure', 'not-live']) {
    assert.match(askWidest({ live: { is, unread: false, blind } }), said, is);
    assert.doesNotMatch(askWidest({ live: { is, unread: false } }), /can’t see when/, is);
  }
  assert.doesNotMatch(askWidest({ live: { is: 'live', unread: false } }), /can’t see when/);
  assert.doesNotMatch(mergeQuestionHtml({ from: 'off', to: 'ordinary', name: 'Shop', live: { is: 'unsure', unread: false, blind } }), /can’t see when/);
});

test('the question names the line under “Environments” that isn’t read (AB-259)', () => {
  const html = askWidest({ live: { is: 'unsure', unread: false, line: '1. <b>' } });
  assert.match(plain(html), /the line “1\. &lt;b&gt;” under “Environments” isn’t read as an environment[^]*Write an environment as/);
  assert.doesNotMatch(askWidest({ live: { is: 'unsure', unread: false } }), /isn’t read as/);
  assert.match(unreadText('x'.repeat(90)), /“x{80}…”/);
});
