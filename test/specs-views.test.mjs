// Specs in three views, one at a time. Invented maps only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { specsHtml } from '../public/specs.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (parts, more = '') => `# When someone orders\n1. **Order.** A customer orders.\n2. **Pay.** The money moves.\n\n# When someone returns\n3. **Return.** It comes back.\n\n# Parts\n\n${parts.join('\n')}\n${more}`;
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}${r.query ? `?${new URLSearchParams(r.query)}` : ''}`, say: (t) => t, folds: {}, requests: [] };
const page = (text, lent = {}, over = {}) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], briefs: [], readme: { body: '# X\n\nA small shop.\n\n## The story\nOnce.' }, map: text && { text, base: null }, ...over }, { project: 'x', view: 'specs' }, null, { ...ui, ...lent });
const viewOf = (html) => /<section class="v-view.*<\/section>/s.exec(html.slice(0, html.search(/<section class="m-open/)))[0];
// The blocks of the drawing and the names of its frames, in the order they are read, and one of them with all it says.
const blocks = (html) => [...viewOf(html).matchAll(/<button class="d-(?:box|name) d-([a-z]+)[^"]*"[^>]*><strong>([^<]+)/g)].map((m) => [m[2], m[1]]);
const block = (html, name) => viewOf(html).split('<button class="d-').find((b) => b.includes(`<strong>${name}</strong>`)).split('</button>')[0];
const words = (html) => /<details class="rest d-words".*?<\/details>/s.exec(viewOf(html))[0];

const SHOP = mapOf([
  part('Buyer', 'place: left, outside', 'to Cart: a pick [1]'),
  part('Bank', 'place: right, outside'),
  part('Store', 'place: middle', 'technical: db'),
  part('Cart', 'place: middle, module', 'to Checkout: the picks', 'never: Lose a pick'),
  part('Checkout', 'place: middle, module', 'to Bank: the amount [2]', 'from Bank: paid or not', 'to Store: the order'),
  part('Lonely', 'place: middle, module'),
], '# Decisions\n- 0001 Cart: Is it kept? Yes.\n\n# Open questions\n- Cart: How long?\n  - A day.\n  - A week.\n- Cart: Not written yet [gap]\n');

test('the first view is one drawing: outside at the sides, and a module, a technical part and outside look different', () => {
  const html = page(SHOP);
  assert.deepEqual(Object.fromEntries(blocks(html)), { Buyer: 'outside', Cart: 'module', Checkout: 'module', Store: 'technical', Lonely: 'module', Bank: 'outside' });
  assert.equal(blocks(html)[0][0], 'Buyer');
  assert.equal(blocks(html).at(-1)[0], 'Bank');
  assert.match(viewOf(html), /Outside<span class="d-narrow">, comes in from<\/span>.*Outside<span class="d-narrow">, goes out to<\/span>/s);
  assert.match(viewOf(html), /<strong>The whole product<\/strong> <span class="muted">4 parts and the 2 lines between them</);
  assert.match(viewOf(html), /<h3>What is it made of\?<\/h3><p>3 modules and 1 technical part\. 2 outside\./);
});

test('only the lines inside the product are drawn', () => {
  // Cart and Checkout, and Checkout and Store: two roads. Four arrows would be drawn with the two to outside.
  // Without the lines that only show when you point at a part.
  assert.equal(viewOf(page(SHOP)).match(/class="d-road "/g).length, 2);
  assert.equal(viewOf(page(SHOP)).match(/class="d-tip "/g).length, 2);
});

test('every arrow head is on the page, at the end where something arrives', () => {
  // A and B both ways, C to A: that line arrives at its first end.
  const view = viewOf(page(mapOf([part('A', 'place: middle', 'to B: x'), part('B', 'place: middle', 'to A: y'), part('C', 'place: middle', 'to A: z'), part('D', 'place: middle', 'from C: w')])));
  const ends = [...view.matchAll(/<path class="d-road " data-ends="[^"]*" d="M([^LQ"]+)[^"]*L([^LQ"]+)"\/>((?:<path class="d-tip [^>]*>)*)/g)].map(([, first, last, tips]) =>
    [...tips.matchAll(/d="M([^L]+)L/g)].map((tip) => (tip[1] === first ? 'first' : tip[1] === last ? 'last' : tip[1])).sort().join(' and '));
  assert.deepEqual(ends.sort(), ['first', 'first and last', 'last']);
});

test('a group is counted apart, and is not called a technical part', () => {
  const grouped = mapOf([part('Shop', 'place: middle'), part('Cart', 'place: in Shop, module'), part('Till', 'place: in Shop'), part('Desk', 'place: middle, module'), part('Counter', 'place: in Desk')]);
  const html = page(grouped);
  // Shop is a group; Desk is marked a module, so it stays one though it holds a part.
  assert.match(viewOf(html), /<strong>The whole product<\/strong> <span class="muted">4 parts in 1 group and no lines between them</);
  assert.match(viewOf(html), /<h3>What is it made of\?<\/h3><p>2 modules and 2 technical parts, in 1 group\./);
  assert.match(block(html, 'Shop'), /^name d-grouping"[^>]*>.*class="visually-hidden">, group\. </s);
  assert.match(block(html, 'Desk'), /, module\. /);
  const unmarked = viewOf(page(mapOf([part('Shop', 'place: middle'), part('Cart', 'place: in Shop')])));
  assert.match(unmarked, />1 part in 1 group and no lines between them</);
  assert.match(unmarked, /<p>1 part, in 1 group\./);
});

test('the line above the drawing counts in words that fit', () => {
  const two = (...lines) => viewOf(page(mapOf([part('A', 'place: middle', ...lines), part('B', 'place: middle')])));
  assert.match(two(), />2 parts and no lines between them</);
  assert.match(two('to B: x'), />2 parts and the 1 line between them</);
});

test('a block is a button that chooses its part, and says its name, its kind and every part it talks to', () => {
  const html = page(SHOP);
  assert.match(viewOf(html), /<button class="d-box d-module" type="button" id="part-cart" data-choose-part="cart" style/);
  assert.match(block(html, 'Cart'), /class="visually-hidden">, module\. <.*<span class="d-talks">Talks to: Buyer, Checkout</s);
  assert.match(block(html, 'Store'), /, technical part\. .*Talks to: Checkout</s);
  assert.match(block(html, 'Lonely'), /Talks to no other part/);
  assert.match(viewOf(html), /<svg class="d-svg"[^>]* aria-hidden="true">/);
});

test('a part that holds others is a frame with its name on it, and a button too', () => {
  const holder = mapOf([part('Shop', 'place: middle'), part('Cart', 'place: in Shop, module'), part('Checkout', 'place: in Shop, module')]);
  const html = page(holder);
  assert.match(viewOf(html), /<li class="d-holder"><button class="d-name d-grouping" type="button" id="part-shop" data-choose-part="shop".*?<ul><li><button class="d-box/s);
  assert.match(viewOf(html), /<rect class="d-frame"/);
});

test('a block gives the first sentence of a part when it fits, the panel all of it', () => {
  const long = 'Sends mail, e.g. a receipt, from `shop.example`. Then much more. And more.';
  const text = mapOf([`## Mail\n${long}\n- place: right, outside\n`, `## Shop\n${'Takes ages to say what it is, '.repeat(9)}at last.\n- place: middle\n`]);
  const html = page(text);
  assert.match(block(html, 'Mail'), /<span class="d-about">Sends mail, e\.g\. a receipt, from <code>shop\.example<\/code>\.<\/span>/);
  assert.doesNotMatch(viewOf(html), /Then much more/);
  // Too long for the block: only the narrow list shows it, and nothing is cut.
  assert.match(block(html, 'Shop'), /<span class="d-about d-cut">Takes ages/);
  assert.match(page(text, { at: { part: 'mail' } }), /class="pm".*Then much more\. And more\./s);
});

// Every kind of line: with a step in either flow, without one, with a step no flow has, and between two parts outside.
const ALL = mapOf([
  part('Buyer', 'place: left, outside', 'to Cart: in-step [1]', 'to Cart: in-loose', 'to Bank: far-step [3]', 'to Bank: far-loose'),
  part('Bank', 'place: right, outside', 'to Cart: in-other [3]'),
  part('Cart', 'place: middle', 'to Store: inside-step [2]', 'to Store: inside-loose', 'to Bank: out-step [2]', 'to Bank: out-loose', 'to Store: lost [9]'),
  part('Store', 'place: middle', 'to Store: itself'),
]);
test('every line of the map is in the words once, under the part that gives, with its flow and step or "in no flow"', () => {
  const html = words(page(ALL));
  assert.match(html, /<summary>All 11 lines in words<\/summary>/);
  const items = [...html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1].replace(/ <button type="button" class="d-link".*?<\/button>/, '').replace(/<[^>]+>/g, ''));
  assert.equal(items.length, 11);
  for (const text of ['in-step', 'in-loose', 'far-step', 'far-loose', 'in-other', 'inside-step', 'inside-loose', 'out-step', 'out-loose', 'lost', 'itself']) {
    assert.equal(items.filter((i) => i.includes(`: ${text} ·`)).length, 1, text);
  }
  assert.ok(items.includes('to Cart: in-step · When someone orders: Order.'));
  assert.ok(items.includes('to Cart: in-loose · in no flow'));
  // A step that no flow has.
  assert.ok(items.includes('to Store: lost · in no flow'));
  assert.match(html, /<h4>Buyer gives<\/h4>.*<h4>Bank gives<\/h4>.*<h4>Cart gives<\/h4>/s);
  assert.match(words(page(mapOf([part('A', 'place: middle', 'to B: one'), part('B', 'place: middle')]))), /The 1 line in words/);
});

test('nothing is counted as "+1", in the drawing, the panel or the words', () => {
  const six = mapOf([part('Mail', 'place: right, outside'), part('Shop', 'place: middle'), ...Array.from({ length: 12 }, (_, i) => part(`M${i + 1}`, 'place: in Shop, module', 'to Mail: a note', `to M${(i + 1) % 12 + 1}: x`))]);
  assert.doesNotMatch(viewOf(page(six)), /\+\d/);
});

test('names and texts of the map are escaped in the drawing, the panel and the words', () => {
  const sharp = mapOf([part('A<b', 'place: middle', 'to Sto<re: <i>one</i>'), part('Sto<re', 'place: middle')], '');
  const view = viewOf(page(sharp.replace('The A<b does', 'The <u>A</u> does')));
  assert.doesNotMatch(view, /A<b|Sto<re|<i>one|<u>A/);
  assert.match(block(page(sharp), 'A&lt;b'), /Talks to: Sto&lt;re</);
});

test('a map without modules says so and draws plain parts; without outside no side, and one part is drawn', () => {
  const html = page(mapOf([part('Server', 'place: middle'), part('Web', 'place: middle')]));
  assert.match(viewOf(html), /The map names no modules yet\. The architect can mark them\./);
  assert.doesNotMatch(html, /technical part|Outside|What goes in and out\?<\/button>\./);
  assert.deepEqual(blocks(html).map((b) => b[1]), ['part', 'part']);
  assert.deepEqual(blocks(page(mapOf([part('Only', 'place: middle')]))), [['Only', 'part']]);
  assert.match(page(SHOP), /<select id="part-filter">/);
});

test('a line that names no part is said to be not drawn, and the rest is drawn', () => {
  const html = page(mapOf([part('Cart', 'place: middle', 'to Nowhere: x', 'to Store: y [9]'), part('Store', 'place: middle')]));
  assert.match(html, /There is no part called &quot;Nowhere&quot;\. This line is not drawn\./);
  assert.match(html, /There is no step 9\.<\/li>/);
  assert.equal(blocks(html).length, 2);
});

test('the third view has the whole product in the middle, and who is outside on both sides', () => {
  const io = viewOf(page(SHOP, { at: { view: 'io' } }));
  assert.match(io, /class="io-side io-in".*Buyer.*class="io-mid"><p class="io-name">X<.*class="io-side io-out".*Bank/s);
  assert.match(io, /io-out.*the amount/s);
  assert.doesNotMatch(io, /v-row/);
});

test('six modules in one block that send to the same part give six lines, each with its module', () => {
  const six = mapOf([part('Mail', 'place: right, outside'), part('Shop', 'place: middle'), ...Array.from({ length: 6 }, (_, i) => part(`M${i + 1}`, 'place: in Shop, module', 'to Mail: a note'))]);
  const io = viewOf(page(six, { at: { view: 'io' } }));
  assert.deepEqual([...io.matchAll(/data-choose-part="m(\d)">M\d<\/button>:/g)].map((m) => m[1]), ['1', '2', '3', '4', '5', '6']);
});

test('a project without a map shows "What it is" and the line that the lead can draw one', () => {
  const html = page(null);
  assert.match(html, /<h2>What it is<\/h2>.*A small shop\..*The story.*Once\..*<h2>No map yet/s);
  assert.doesNotMatch(html, /v-view|v-waits/);
});

test('under the views the questions keep their buttons, narrowed to the chosen part, and the decisions stand in a fold', () => {
  const answer = () => ({ to: 'x', scope: 'specs-', given: () => null, text: () => '', error: () => '', busy: false, ago: () => 'now' });
  const html = page(SHOP, { answer });
  assert.match(html, /1 open question waits for you/);
  assert.match(html, /Not written yet/);
  assert.match(html, /<section class="m-open.*How long\?.*data-answer-choice.*<\/section>/s);
  assert.match(html, /<details class="rest m-why" data-fold-id="specs\/why"><summary><h2>Why it is built this way <span class="count">1<\/span><\/h2><\/summary>.*Is it kept\?/s);
  assert.match(html, /For the agents: where each part is in the code<\/summary>.*<strong>Store<\/strong> db/s);
  assert.doesNotMatch(html, /The whole map|class="m-map/);
  const narrowed = page(SHOP, { answer, at: { part: 'checkout' } });
  assert.doesNotMatch(narrowed, /data-answer-choice|Is it kept\?|Not written yet/);
  assert.match(narrowed, /Nothing is open about Checkout\./);
  assert.match(narrowed, /Questions and decisions about Checkout only\. <button type="button" class="quiet" data-part-show="">Show all parts</);
  // What the number at the top counts is not hidden without a word.
  assert.match(narrowed, /<p class="muted">2 open questions are about other parts\. <button type="button" class="quiet" data-part-show="" data-then="still-open">Show all parts</);
  assert.doesNotMatch(html, /about other parts/);
});

// The page's side: what a click and a choice do, with a made-up browser.
test('what is chosen stands in the address, and an address that says nothing takes what you had last', async () => {
  const listeners = {};
  const keys = [];
  const kept = new Map();
  const focused = [];
  const element = (id) => ({ addEventListener() {}, focus: () => focused.push(id), scrollIntoView() {} });
  const view = { addEventListener: (type, f) => (listeners[type] ??= []).push(f), querySelectorAll: () => [] };
  const entries = [];
  globalThis.document = { getElementById: (id) => (id === 'view' ? view : element(id)), addEventListener() {}, querySelector: () => null, activeElement: null };
  globalThis.addEventListener = (type, f) => type === 'keydown' && keys.push(f);
  globalThis.location = { hash: '#/x/specs' };
  globalThis.history = {
    pushState: (a, b, address) => { entries.push(address); location.hash = address; },
    replaceState: (a, b, address) => { location.hash = address; },
  };
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const { drawSpecs } = await import('../public/docs-tab.js');
  const { hooks, state } = await import('../public/shared.js');
  state.projects = [{ id: 'x' }];
  const parts = [part('North', 'place: middle'), part('South', 'place: middle'), ...Array.from({ length: 10 }, (_, i) => part(`M${i + 1}`, `place: in ${i % 2 ? 'South' : 'North'}, module`))];
  const d = (id) => ({ id, name: id, repo: 'a/b', epics: [], cards: [], docs: [], briefs: [], requests: [], map: { text: mapOf(parts), base: null } });
  state.data = d('x');
  let html = '';
  const draw = () => drawSpecs(d('x'), { project: 'x', view: 'specs' });
  hooks.render = () => (html = draw());
  const click = (selector, dataset, id = '') => listeners.click.forEach((f) => f({ target: { closest: (s) => (s === selector ? { dataset, id } : null) } }));
  const change = (id, value) => listeners.change.forEach((f) => f({ target: { id, value } }));
  const escape = (inField) => keys.forEach((f) => f({ key: 'Escape', target: { closest: () => (inField ? {} : null) } }));

  const replaced = [];
  history.replaceState = (a, b, address) => { replaced.push(address); location.hash = address; };
  draw();
  // Nothing to say: the address is left as it is.
  assert.equal(location.hash, '#/x/specs');
  click('[data-choose-part]', { choosePart: 'm1' }, 'part-m1');
  assert.equal(location.hash, '#/x/specs?view=io&part=m1');
  // The entry that was left says that nothing was chosen there, so Back shows that and not the part.
  assert.deepEqual(replaced, ['#/x/specs?view=made']);
  assert.equal(kept.get('part:x'), 'm:M1');
  assert.match(html, /<h2 id="chosen-title" tabindex="-1">M1<\/h2>/);
  assert.equal(focused.at(-1), 'chosen-title');
  click('[data-specs-view]', { specsView: 'when' }, 'view-when');
  assert.equal(location.hash, '#/x/specs?view=when&part=m1');
  assert.equal(kept.get('specs-view:x'), 'when');
  click('[data-specs-flow]', { specsFlow: 'when-someone-returns', focus: 'flow-title' }, 'flow-1');
  assert.equal(focused.at(-1), 'flow-title');
  assert.equal(location.hash, '#/x/specs?view=when&part=m1&flow=when-someone-returns');
  assert.match(html, /It takes part in no flow/);
  // Every choice was one entry to go back to.
  assert.equal(entries.length, 3);

  // A link from another tab: nothing in the address, so what you had.
  location.hash = '#/x/specs';
  assert.match(draw(), /It takes part in no flow/);
  assert.equal(location.hash, '#/x/specs?view=when&part=m1&flow=when-someone-returns');

  // Back to an address without a part shows none, and the filter of the other screens follows.
  location.hash = '#/x/specs?view=made';
  assert.doesNotMatch(draw(), /class="pm"|d-chosen/);
  assert.equal(kept.get('part:x'), '');
  // "Whole product" is the other screens' own choice, and is left alone.
  kept.set('part:x', 'whole');
  draw();
  assert.equal(kept.get('part:x'), 'whole');

  change('part-filter', 'p:North');
  assert.equal(location.hash, '#/x/specs?view=io&part=north');
  assert.equal(kept.get('part:x'), 'p:North');
  // Escape in a field does nothing; elsewhere it goes back to the whole product with the part marked, and again clears.
  escape(true);
  assert.match(location.hash, /part=north/);
  escape(false);
  assert.equal(location.hash, '#/x/specs?view=made&mark=north');
  assert.equal(kept.get('part:x'), '');
  assert.equal(focused.at(-1), 'part-north');
  escape(false);
  assert.equal(location.hash, '#/x/specs?view=made');
  // The same part again stays in the middle; a button that says where it goes takes only the keys of the address.
  click('[data-choose-part]', { choosePart: 'm2' }, 'part-m2');
  click('[data-choose-part]', { choosePart: 'm2' }, 'part-m2');
  assert.equal(location.hash, '#/x/specs?view=io&part=m2');
  click('[data-specs-go]', { specsGo: 'view=made&mark=m2&nonsense=1', focus: 'part-m2' });
  assert.equal(location.hash, '#/x/specs?view=made&mark=m2');
  assert.equal(focused.at(-1), 'part-m2');
  click('[data-specs-go]', { specsGo: 'part=m2' });
  assert.equal(location.hash, '#/x/specs?view=io&part=m2');
  assert.equal(focused.at(-1), 'chosen-title');
  // Not while a panel of the board is open.
  document.querySelector = () => ({});
  escape(false);
  assert.match(location.hash, /part=m2/);
  document.querySelector = () => null;
  click('[data-specs-go]', { specsGo: 'mark=m2' });
  click('[data-choose-nothing]', {});
  assert.equal(location.hash, '#/x/specs?view=made');

  // A link with a view the board does not have does not make it forget the one you had.
  kept.set('specs-view:x', 'when');
  location.hash = '#/x/specs?view=nowhere';
  draw();
  assert.equal(kept.get('specs-view:x'), 'when');

  // The button under the drawing opens that view and hands the keyboard to the switch.
  click('[data-specs-view]', { specsView: 'io', focus: 'view-io' });
  assert.equal(focused.at(-1), 'view-io');
  click('[data-part-choose]', { partChoose: 'm:M1' });
  location.hash = '#/x/specs';
  assert.match(draw(), /<option value="m:M1" selected>/);
  click('[data-goto]', { goto: 'page-work' });
  assert.equal(focused.at(-1), 'page-work');
});

// Cart and Checkout have a line in the first flow, Cart and Store only in the second, and Cart and Mail in none.
const FLOWS = mapOf([
  part('Cart', 'place: middle', 'runs: Phone', 'to Checkout: the picks [1]', 'to Store: it back [3]', 'to Mail: a note'),
  part('Checkout', 'place: middle', 'runs: Server'),
  part('Store', 'place: middle', 'runs: Phone'),
  part('Mail', 'place: middle', 'runs: Phone'),
]);
/** What pointing at Cart does in a view: who stands out, the line above the drawing and what the block of Cart names. */
const pointedCart = (view, at = {}) => {
  const html = page(FLOWS, { at: { view, ...at } });
  const near = ['Cart', 'Checkout', 'Store', 'Mail'].filter((name) => /data-near="([^"]*)"/.exec(block(html, name))?.[1].split(' ').includes('cart'));
  return { near, says: /data-says="([^"]*)"/.exec(block(html, 'Cart'))[1].split(' · ')[0], talks: /Talks to: [^<]*/.exec(block(html, 'Cart'))[0] };
};

test('in a view that keeps its own lines, pointing goes by the lines it draws, and the block still names every part', () => {
  const talks = 'Talks to: Checkout, Store, Mail';
  assert.deepEqual(pointedCart('when'), { near: ['Checkout'], says: 'Cart talks to 1 part in this view', talks });
  // Mail has a line with Cart on the map, and none in the flow.
  assert.match(block(page(FLOWS, { at: { view: 'when' } }), 'Mail'), /data-says="Mail talks to no other part in this view · /);
  // Only Checkout runs somewhere else.
  assert.deepEqual(pointedCart('runs'), { near: ['Checkout'], says: 'Cart talks to 1 part in this view', talks });
});

test('pointing at a part of a flow lets the parts step back that have no line with it there', () => {
  // Store has a line with Cart on the map, and none in this flow.
  const calm = (view) => ['Checkout', 'Store', 'Mail'].filter((name) => /data-calm="([^"]*)"/.exec(block(page(FLOWS, { at: { view } }), name))?.[1].split(' ').includes('cart'));
  assert.deepEqual(calm('when'), ['Store', 'Mail']);
  assert.deepEqual(calm('made'), []);
});

test('where the work is draws no lines, so there pointing goes by every line of the map', () => {
  assert.deepEqual(pointedCart('work'), { near: ['Checkout', 'Store', 'Mail'], says: 'Cart talks to 3 parts', talks: 'Talks to: Checkout, Store, Mail' });
});

test('in the view of the whole product, pointing goes by every line of the map', () => {
  assert.deepEqual(pointedCart('made'), { near: ['Checkout', 'Store', 'Mail'], says: 'Cart talks to 3 parts', talks: 'Talks to: Checkout, Store, Mail' });
});

test('a line shown with "Show" counts for pointing, also where the view would leave it out', () => {
  // Cart and Store run in the same place, so "Where does it run?" draws their line only when it is asked for.
  const [, key] = /data-show-line="([^"]*)"[^>]*>Show<span class="visually-hidden"> the line from Cart to Store/.exec(page(FLOWS, { at: { view: 'runs' } }));
  assert.deepEqual(pointedCart('runs', { line: key.replaceAll('&amp;', '&') }).near, ['Checkout', 'Store']);
});

test('a map without technical parts does not count them', () => {
  const html = page(SHOP.replace('- place: middle\n- technical: db', '- place: middle, module'));
  assert.match(viewOf(html), /<h3>What is it made of\?<\/h3><p>4 modules\. 2 outside\./);
});

test('a part that stands for others says on how many places they are, and not that it is not known', () => {
  const runs = (inside) => mapOf([part('Shop', 'place: middle, module'), ...inside.map((place, i) => part(`Inside ${i + 1}`, 'place: in Shop, module', ...(place ? [`runs: ${place}`] : [])))]);
  const said = (inside, view = 'made') => viewOf(page(runs(inside), { at: { view, part: 'shop' } }));
  assert.doesNotMatch(said(['A server', 'A phone']), /Not known/);
  assert.match(said(['A server', 'A phone'], 'when'), /<p>Its parts are on 2 places\.<\/p>/);
  assert.match(said(['A server', 'A server'], 'when'), /<p>Its parts are on 1 place\.<\/p>/);
  assert.match(said(['A server'], 'when'), /<p>Its one part is on 1 place\.<\/p>/);
  assert.match(said(['A server', null], 'when'), /<p>1 of its 2 parts is on 1 place\.<\/p>/);
  // "Where does it run?" says it under the head already: it is not said twice.
  assert.doesNotMatch(said(['A server', 'A phone'], 'runs'), /Its parts are on/);
  assert.match(said(['A server', 'A phone'], 'runs'), /its 2 parts are on 2 places/);
});

test('a view that draws nothing has the lines in words without "Show"', () => {
  assert.match(words(page(SHOP, { at: { view: 'made' } })), /data-show-line=/);
  assert.match(words(page(SHOP, { at: { view: 'when' } })), /data-show-line=/);
  const none = words(page(SHOP, { at: { view: 'runs' } }));
  assert.match(none, /to <button[^>]*>Checkout<\/button>: the picks/);
  assert.doesNotMatch(none, /data-show-line|>Show</);
  assert.match(words(page(SHOP.replace('never: Lose a pick', 'runs: A phone'), { at: { view: 'runs' } })), /data-show-line=/);
});
