// You stay where you are when a screen is drawn again (AB-251): each case of public/place.js, and where the keyboard goes
// after a merge. The browser's part is in e2e/place.e2e.mjs. Everything here is invented.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { look, Node, parse } from './fake-page.mjs';

const root = new Node('div', { id: 'view' });
const merged = { hidden: true };
globalThis.document = { activeElement: null, getElementById: (id) => (id === 'view' ? root : id === 'merged' ? merged : (root.all().find((n) => n.id === id) ?? null)) };
globalThis.innerHeight = 800;
const { bringIntoView, keepPlace, keepScroll } = await import('../public/place.js');
const { choicePlace, focusNextRow, rowPlace } = await import('../public/merged.js');

beforeEach(() => {
  document.activeElement = null;
  Object.assign(look, { above: () => false, tall: () => false, block: undefined });
  look.scrolled.length = 0;
});

const row = (name, extra = '') => `<li><a href="#/demo/home/${name}"><strong>Thing ${name}</strong></a><button type="button" class="act">Merge ${name}</button>${extra}</li>`;
const list = (names, heading = 'Waiting') => `<section class="t you"><h2>${heading} <span class="count">${names.length}</span></h2>${names.length ? `<ul class="rows">${names.map((n) => row(n)).join('')}</ul>` : ''}</section>`;
const draw = (html) => {
  if (root.contains(document.activeElement)) document.activeElement = null;
  parse(html, root);
};
/** Draws `before`, gives `pick` the keyboard, draws `after` with its place kept. Gives the words of what has it then. */
function redraw(before, pick, after) {
  draw(before);
  pick().focus();
  const old = document.activeElement;
  const back = keepPlace(root);
  draw(after);
  back();
  assert.notEqual(document.activeElement, old);
  const el = document.activeElement;
  return el && `${el.tag} ${el.textContent}`;
}
const button = (n) => () => root.querySelectorAll('button')[n];

test('the control is still there: the same one has the keyboard again, without a move of the page', () => {
  assert.equal(redraw(list(['1', '2']), button(1), list(['1', '2'])), 'button Merge 2');
  assert.deepEqual(look.scrolled, []);
});

test('its row moved: the keyboard goes with it, also when the number behind the heading changed', () => {
  assert.equal(redraw(list(['1', '2']), button(1), list(['0', '1', '2'])), 'button Merge 2');
});

test('its row is gone: the row that took its place, on its link and in view', () => {
  look.above = (n) => n.tag === 'li';
  assert.equal(redraw(list(['1', '2', '3']), button(1), list(['1', '3'])), 'a Thing 3');
  assert.deepEqual(look.scrolled, ['Thing 3Merge 3']);
});

test('the whole list is gone: the heading of the list, brought into view', () => {
  look.above = (n) => n.tag === 'h2';
  assert.equal(redraw(list(['1']), button(0), list([], 'Nothing is waiting')), 'h2 Nothing is waiting 0');
  assert.equal(look.scrolled.length, 1);
});

test('the last row is gone: the heading of its own list, not of the first one on the screen', () => {
  const team = (names) => `<section class="t team"><h2>With the team</h2><ul class="rows">${names.map((n) => row(n)).join('')}</ul></section>`;
  assert.equal(redraw(list(['1']) + team(['2', '3']), button(2), list(['1']) + team(['2'])), 'h2 With the team');
});

test('two sections without a heading are told apart by their place, and the heading of the block is over them', () => {
  const groups = (a, b) => `<section><h2>Rolls out</h2></section><section class="history"><h2>Merged</h2><section class="group"><ul class="rows">${a.map((n) => row(n)).join('')}</ul></section><section class="group"><ul class="rows">${b.map((n) => row(n)).join('')}</ul></section></section>`;
  assert.equal(redraw(groups(['1'], ['2', '3']), button(2), groups(['1'], ['2', '3'])), 'button Merge 3');
  assert.equal(redraw(groups(['1'], ['2']), button(1), groups(['1'], [])), 'h2 Merged');
});

test('a heading that is a link names its section also when its words change', () => {
  const project = (name, words) => `<section class="t"><h2><a href="#/${name}">${name}</a> <span>${words}</span></h2><ul class="rows">${row('1')}</ul></section>`;
  draw(project('one', '1 waiting') + project('two', '2 waiting'));
  root.querySelectorAll('button')[1].focus();
  const back = keepPlace(root);
  // The other project went up, and the number of this one changed.
  draw(project('two', '3 waiting') + project('one', '1 waiting'));
  back();
  assert.equal(document.activeElement, root.querySelectorAll('button')[0]);
});

test('a row of the same name in two lists under one heading stays in its own list', () => {
  const two = `<section><h2>Twice</h2><ul class="rows">${row('1')}</ul><ul class="rows">${row('1')}</ul></section>`;
  draw(two);
  root.querySelectorAll('button')[1].focus();
  const back = keepPlace(root);
  draw(two);
  back();
  assert.equal(document.activeElement, root.querySelectorAll('button')[1]);
});

test('an element with its own Tab stop keeps it', () => {
  const box = '<section><h2>Map</h2><div id="map" tabindex="0">map</div></section>';
  draw(box);
  root.querySelector('div').focus = function () { document.activeElement = this; };
  document.activeElement = root.querySelector('div');
  const back = keepPlace(root);
  draw(box);
  const drawn = root.querySelector('div');
  drawn.focus = function () { document.activeElement = this; };
  back();
  assert.equal(document.activeElement, drawn);
  assert.equal(drawn.tabIndex, undefined, 'not set to -1');
});

/** A question with the same two answers as any other. */
const question = (to, q, extra = '') => `<div class="qa" data-to="${to}" data-q="${q}" data-scope=""><p>${q}</p><button type="button" data-answer-choice="30 days" ${extra}>30 days</button><textarea id="own-same"></textarea></div>`;
const brief = (to, ...questions) => `<section class="t"><h2>Questions</h2>${questions.map((q) => question(to, q)).join('')}</section>`;
const onQuestion = () => document.activeElement?.closest('.qa').dataset;

test('two briefs with the same answers: the keyboard stays with its own question', () => {
  for (const control of ['button', 'textarea']) {
    draw(brief('returns', 'How long?') + brief('payments', 'How long?'));
    root.querySelectorAll(control)[1].focus();
    const back = keepPlace(root);
    draw(brief('returns', 'How long?') + brief('payments', 'How long?'));
    back();
    assert.equal(onQuestion().to, 'payments', control);
  }
});

test('a question that is gone never leaves the keyboard on the same answer of another', () => {
  draw(brief('returns', 'Gift cards?', 'Partial returns?'));
  root.querySelector('button').focus();
  const back = keepPlace(root);
  draw(brief('returns', 'Partial returns?'));
  back();
  assert.equal(document.activeElement, null);
});

test('a question that moved keeps its answer, and a locked one is left alone', () => {
  draw(brief('returns', 'One?', 'Two?'));
  root.querySelectorAll('button')[1].focus();
  let back = keepPlace(root);
  draw(brief('returns', 'Two?', 'One?'));
  back();
  assert.equal(onQuestion().q, 'Two?');
  back = keepPlace(root);
  draw(`<section class="t"><h2>Questions</h2>${question('returns', 'Two?', 'disabled')}</section>`);
  back();
  assert.equal(document.activeElement, null);
});

test('an answer is found by its question, also when another brief stands where its own was', () => {
  draw(brief('one', 'How long?') + brief('two', 'How long?') + brief('three', 'How long?'));
  root.querySelectorAll('button')[1].focus();
  const back = keepPlace(root);
  // The first brief is approved and leaves.
  draw(brief('two', 'How long?') + brief('three', 'How long?'));
  back();
  assert.equal(onQuestion().to, 'two');
});

test('two sections with one heading and the same control: the one at the same place', () => {
  const two = '<section class="t"><h2>Files</h2><button type="button" class="quiet">Add a file</button></section>'.repeat(2);
  draw(two);
  root.querySelectorAll('button')[1].focus();
  const back = keepPlace(root);
  draw(two);
  back();
  assert.equal(document.activeElement, root.querySelectorAll('button')[1]);
});

test('a row that is itself in focus is known by its question, also when its words change', () => {
  const choices = (ago, ...qs) => `<ul class="rows">${qs.map((q) => `<li class="choice">${question('c', q)}<p>asked ${ago}</p></li>`).join('')}</ul>`;
  draw(choices('1 h ago', 'One?'));
  const li = () => root.querySelectorAll('li');
  li()[0].tabIndex = -1;
  li()[0].focus();
  const back = keepPlace(root);
  draw(choices('2 h ago', 'Zero?', 'One?'));
  back();
  assert.equal(document.activeElement, li()[1]);
});

test('a row is named by its own link and not by the link to its part', () => {
  const doc = (n) => `<li class="rule"><a class="part-link" href="#/part/checkout">Checkout</a><strong><a href="#/adr/${n}">ADR ${n}</a></strong></li>`;
  const list = (...ns) => `<ul class="rules">${ns.map(doc).join('')}</ul>`;
  assert.equal(redraw(list(2, 5), () => root.querySelectorAll('a')[3], list(2, 5)), 'a ADR 5');
  assert.equal(redraw(list(2, 5), () => root.querySelectorAll('a')[1], list(5)), 'a ADR 5', 'the row that took its place, on its own link');
});

test('a control without a row is found by its name in its section, and two of one look by their place', () => {
  const two = '<section><h2>Views</h2><button type="button" class="v">Map</button><button type="button" class="v">List</button></section>';
  assert.equal(redraw(two, button(1), two), 'button List');
});

test('a control with an id needs nothing else, and an id outside the screen is left alone', () => {
  assert.equal(redraw('<p><button type="button" id="all">All</button></p>', button(0), '<div><button type="button" id="all">All of them</button></div>'), 'button All of them');
});

test('a field keeps its cursor and its selection', () => {
  const field = '<p><textarea id="own"></textarea></p>';
  draw(field);
  const el = () => root.querySelector('textarea');
  Object.assign(el(), { selectionStart: 3, selectionEnd: 7 });
  el().focus();
  const back = keepPlace(root);
  draw(field);
  Object.assign(el(), { selectionStart: 0, selectionEnd: 0, setSelectionRange(a, b) { Object.assign(this, { selectionStart: a, selectionEnd: b }); } });
  back();
  assert.deepEqual([document.activeElement, el().selectionStart, el().selectionEnd], [el(), 3, 7]);
});

test('a locked button is left alone, and a locked button of a row that is no answer gives the keyboard to the row', () => {
  const locked = (screen, cls) => `<div class="${screen}"><ul class="rows"><li><a href="#/a"><strong>Thing</strong></a><div class="${cls}"><button type="button" class="act" disabled>Send</button></div></li></ul></div>`;
  const open = (screen, cls) => locked(screen, cls).replace(' disabled', '');
  assert.equal(redraw(open('home', 'qa'), button(0), locked('home', 'qa')), null, 'an answer on its way');
  assert.equal(redraw(open('input', 'more'), button(0), locked('input', 'more')), null, 'the screen that sends gives it back');
  assert.equal(redraw(open('home', 'more'), button(0), locked('home', 'more')), 'a Thing');
});

test('after a change of address only a control with the same id gets the keyboard', () => {
  draw(list(['1', '2']));
  button(1)().focus();
  const back = keepPlace(root);
  draw(list(['1']));
  back({ moved: true });
  assert.equal(document.activeElement, null);
});

test('a choice that takes the place of the row gets the keyboard on its row and not on a button', () => {
  const choice = '<ul class="rows"><li class="choice"><a href="#/c"><strong>Which one?</strong></a><button type="button">Green</button></li></ul>';
  assert.match(redraw(list(['1']), button(0), `<section class="t you"><h2>Waiting</h2>${choice}</section>`), /^li /);
});

test('the lists and the page stay scrolled, also when only the scrolling is asked for', () => {
  const html = '<div class="design-list"><button type="button" id="a">A</button></div>';
  for (const keep of [keepPlace, keepScroll]) {
    draw(html);
    const box = () => root.querySelector('.design-list');
    box().scrollTop = 40;
    root.querySelector('button').focus();
    const back = keep(root);
    draw(html);
    back();
    assert.equal(box().scrollTop, 40);
    assert.equal(Boolean(document.activeElement), keep === keepPlace);
  }
});

test('a scrolled list with an id of any shape is found again', () => {
  const html = '<div id="log.1 a"><p>one</p></div>';
  draw(html);
  root.querySelector('div').scrollTop = 12;
  const back = keepScroll(root);
  draw(html);
  back();
  assert.equal(root.querySelector('div').scrollTop, 12);
});

test('what is taller than the window, or starts above it, is shown from its first line', () => {
  const el = new Node('p');
  look.above = () => true;
  look.tall = () => true;
  bringIntoView(el);
  assert.equal(look.block, 'start');
  look.tall = () => false;
  bringIntoView(el);
  assert.equal(look.block, 'nearest');
  look.above = () => false;
  look.scrolled.length = 0;
  bringIntoView(el);
  assert.deepEqual(look.scrolled, [], 'in view already: the page stays');
});

/* ---------- the next row after a merge (merged.js) ---------- */

/** A row of "Waiting for you" as merged.js asks of it. `waitsOn` links to the tickets it waits on. */
function waiting(url, { choice = false, folded = false, waitsOn = [] } = {}) {
  const li = new Node('li', choice ? { class: 'choice' } : {});
  parse(`${choice ? '' : `<a href="${url}">Thing</a>`}<p class="waits-on">${waitsOn.map((w) => `<a href="${w}">waits</a>`).join('')}</p><button type="button">Answer</button>`, li);
  const own = () => li.children.find((c) => c.tag === 'a');
  li.querySelector = (s) => {
    if (s.startsWith(':scope > a[href="')) return own()?.attrs.href === s.slice(17, -2) ? own() : null;
    return s === 'a[href]' ? (li.all().find((n) => n.tag === 'a') ?? null) : null;
  };
  li.closest = (s) => (s === 'details:not([open])' && folded ? {} : null);
  return li;
}
const under = (rows) => {
  root.querySelectorAll = () => rows;
  root.querySelector = () => null;
};
const asked = () => {
  delete root.querySelectorAll;
  delete root.querySelector;
};

test('the next row after a merge is not the row that only waits on the merged ticket', (t) => {
  t.after(asked);
  const [above, merging, next] = [waiting('#/1', { waitsOn: ['#/2'] }), waiting('#/2'), waiting('#/3')];
  under([above, merging, next]);
  assert.equal(rowPlace('#/2'), 1, 'its own row, not the one that waits on it');
  under([above, next]);
  focusNextRow(rowPlace('#/3'), '#/2');
  assert.equal(document.activeElement, next.children[0]);
});

test('a choice that is next gets the keyboard on its row and not on a button', (t) => {
  t.after(asked);
  const choice = waiting('', { choice: true, waitsOn: ['#/9'] });
  under([choice]);
  focusNextRow(0);
  assert.equal(document.activeElement, choice);
  assert.equal(choicePlace('nothing'), -1);
});

test('the folded list of what is better merged later never gets the keyboard', (t) => {
  t.after(asked);
  const [hidden, shown] = [waiting('#/1', { folded: true }), waiting('#/2')];
  under([hidden, shown]);
  focusNextRow(0);
  assert.equal(document.activeElement, shown.children[0]);
});
