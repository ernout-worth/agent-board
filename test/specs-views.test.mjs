// Specs in three views, one at a time. Invented maps only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { specsHtml } from '../public/specs.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (parts, more = '') => `# When someone orders\n1. **Order.** A customer orders.\n2. **Pay.** The money moves.\n\n# When someone returns\n3. **Return.** It comes back.\n\n# Parts\n\n${parts.join('\n')}\n${more}`;
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}`, say: (t) => t, folds: {}, requests: [] };
const page = (text, lent = {}, over = {}) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], briefs: [], readme: { body: '# X\n\nA small shop.\n\n## The story\nOnce.' }, map: text && { text, base: null }, ...over }, { project: 'x', view: 'specs' }, null, { ...ui, ...lent });
const viewOf = (html) => /<section class="v-view.*<\/section>/s.exec(html.slice(0, html.search(/<section class="m-open/)))[0];
// The blocks of the drawing and the names of its frames, in the order they are read, and one of them with all it says.
const blocks = (html) => [...viewOf(html).matchAll(/<a class="d-(?:box|name) d-(\w+)"[^>]*><strong>([^<]+)/g)].map((m) => [m[2], m[1]]);
const block = (html, name) => viewOf(html).split('<a class="d-').find((b) => b.includes(`<strong>${name}</strong>`)).split('</a>')[0];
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
  assert.equal(viewOf(page(SHOP)).match(/class="d-road /g).length, 2);
  assert.equal(viewOf(page(SHOP)).match(/class="d-tip /g).length, 2);
});

test('every arrow head is on the page, at the end where something arrives', () => {
  // A and B both ways, C to A: that line arrives at its first end.
  const view = viewOf(page(mapOf([part('A', 'place: middle', 'to B: x'), part('B', 'place: middle', 'to A: y'), part('C', 'place: middle', 'to A: z'), part('D', 'place: middle', 'from C: w')])));
  const ends = [...view.matchAll(/<path class="d-road " d="M([^LQ"]+)[^"]*L([^LQ"]+)"\/>((?:<path class="d-tip [^>]*>)*)/g)].map(([, first, last, tips]) =>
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

test('a block is a link to its part, and says its name, its kind and every part it talks to', () => {
  const html = page(SHOP);
  assert.match(viewOf(html), /href="#\/x\/specs\/cart" id="part-cart"/);
  assert.match(block(html, 'Cart'), /class="visually-hidden">, module\. <.*<span class="d-talks">Talks to: Buyer, Checkout</s);
  assert.match(block(html, 'Store'), /, technical part\. .*Talks to: Checkout</s);
  assert.match(block(html, 'Lonely'), /Talks to no other part/);
  assert.match(viewOf(html), /<svg class="d-svg"[^>]* aria-hidden="true">/);
});

test('the part that is open is marked in the drawing', () => {
  const html = specsHtml({ id: 'x', name: 'X', epics: [], cards: [], docs: [], map: { text: SHOP, base: null } }, { project: 'x', view: 'specs' }, 'store', ui);
  assert.match(viewOf(html), /id="part-store" aria-current="true"/);
  assert.equal(viewOf(html).match(/aria-current="true"/g).length, 1);
});

test('a part that holds others is a frame with its name on it, and a link too', () => {
  const holder = mapOf([part('Shop', 'place: middle'), part('Cart', 'place: in Shop, module'), part('Checkout', 'place: in Shop, module')]);
  const html = page(holder);
  assert.match(viewOf(html), /<li class="d-holder"><a class="d-name d-grouping" href="#\/x\/specs\/shop" id="part-shop".*?<ul><li><a class="d-box/s);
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
  assert.match(specsHtml({ id: 'x', name: 'X', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, 'mail', ui), /<aside class="m-detail".*Then much more\. And more\./s);
});

test('every line of the map is in the words once, under the part that gives, with its flow and step or "in no flow"', () => {
  const html = words(page(ALL));
  assert.match(html, /<summary>All 11 lines in words<\/summary>/);
  const items = [...html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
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
  assert.doesNotMatch(html, /id="part-filter"|technical part|Outside|What goes in and out\?<\/button>\./);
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

test('the second view draws one flow, with the parts of each step and its lines', () => {
  const when = viewOf(page(SHOP, { view: 'when' }));
  assert.match(when, /<h3>When someone orders<\/h3>/);
  assert.doesNotMatch(when, /Return\./);
  const [order, pay] = when.split('<li>').slice(1);
  assert.match(order, /tag part">Buyer<.*tag part">Cart<.*Comes in: Buyer .*Cart: a pick/s);
  assert.match(pay, /tag part">Checkout<.*Goes out: Checkout .*Bank: the amount/s);
  assert.match(viewOf(page(SHOP, { view: 'when', flow: 1 })), /<h3>When someone returns<\/h3>.*Return\./s);
});

// The lines of a piece of the second view as they are seen: the arrow, without what only a screen reader hears.
const seen = (html) => html.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '');
const linesIn = (html) => [...html.matchAll(/<(?:span|li) class="m-mini">((?:Goes out|Comes in|Inside|Outside):.*?)<\/(?:span|li)>(?=<span class="m-mini">|<li class="m-mini">|<\/div>|<\/li>|<\/ul>)/g)].map((m) => seen(m[1]));
const whenOf = (text, flow = 0) => viewOf(page(text, { view: 'when', flow }));

test('a step with four parts names all four as links, and no number', () => {
  const four = mapOf([
    part('Shop page', 'place: middle', 'steps: 1'), part('Server', 'place: middle', 'steps: 1'),
    part('Storage', 'place: middle', 'steps: 1'), part('Mail room', 'place: middle', 'steps: 1'),
  ]);
  const order = whenOf(four).split('<li>')[1];
  assert.deepEqual([...order.matchAll(/<a class="part-link" href="#\/x\/specs\/([^"]+)"><span class="tag part">([^<]+)</g)].map((m) => [m[1], m[2]]),
    [['shop-page', 'Shop page'], ['server', 'Server'], ['storage', 'Storage'], ['mail-room', 'Mail room']]);
  assert.doesNotMatch(order, /\+\d/);
});

test('a step shows each line on its own: out, in, inside, each with both ends and its text', () => {
  const kinds = mapOf([
    part('Customer', 'place: left, outside', 'to Server: an order [1]'),
    part('Payment provider', 'place: right, outside'),
    part('Server', 'place: middle', 'to Storage: the order [1]', 'to Payment provider: the amount [1]', 'to Storage: a copy [1]'),
    part('Storage', 'place: middle'),
  ]);
  const order = whenOf(kinds).split('<li>')[1];
  assert.deepEqual(linesIn(order), [
    'Goes out: Server → Payment provider: the amount',
    'Comes in: Customer → Server: an order',
    'Inside: Server → Storage: the order',
    'Inside: Server → Storage: a copy',
  ]);
  // A screen reader hears "to" where the eye sees the arrow.
  assert.match(order, /Server <span aria-hidden="true">→<\/span><span class="visually-hidden">to<\/span> Storage/);
});

// Every kind of line: with a step in either flow, without one, with a step no flow has, and between two parts outside.
const ALL = mapOf([
  part('Buyer', 'place: left, outside', 'to Cart: in-step [1]', 'to Cart: in-loose', 'to Bank: far-step [3]', 'to Bank: far-loose'),
  part('Bank', 'place: right, outside', 'to Cart: in-other [3]'),
  part('Cart', 'place: middle', 'to Store: inside-step [2]', 'to Store: inside-loose', 'to Bank: out-step [2]', 'to Bank: out-loose', 'to Store: lost [9]'),
  part('Store', 'place: middle', 'to Store: itself'),
]);
const loose = (html) => /<h3>Not part of a step \((\d+)\)<\/h3><ul class="m-plain">(.*?)<\/ul>/s.exec(html);

test('every line of the map is in its step in one of the flows, or under "Not part of a step"', () => {
  const written = ['in-step', 'in-loose', 'far-step', 'far-loose', 'in-other', 'inside-step', 'inside-loose', 'out-step', 'out-loose', 'lost', 'itself'];
  const flows = [whenOf(ALL, 0), whenOf(ALL, 1)];
  const inSteps = flows.flatMap((html) => linesIn(/<ol class="v-steps">.*<\/ol>/s.exec(html)[0]));
  const [, count, list] = loose(flows[0]);
  assert.deepEqual([...inSteps, ...linesIn(`${list}</ul>`)].map((l) => l.split(': ').at(-1)).sort(), [...written].sort());
  assert.equal(Number(count), 6);
  // The same under every flow, and in the order out, in, inside.
  assert.equal(loose(flows[1])[0], loose(flows[0])[0]);
  assert.deepEqual(linesIn(`${list}</ul>`).map((l) => l.split(':')[0]), ['Goes out', 'Comes in', 'Inside', 'Inside', 'Inside', 'Outside']);
});

test('without a line that is in no step, "Not part of a step" is not there', () => {
  const all = mapOf([part('Cart', 'place: middle', 'to Store: the order [1]'), part('Store', 'place: middle')]);
  assert.doesNotMatch(whenOf(all), /Not part of a step/);
});

test('a map without flows still lists its lines', () => {
  const text = '# Parts\n\n## Cart\nx\n- place: middle\n- to Store: the order\n\n## Store\ny\n- place: middle\n';
  assert.match(whenOf(text), /The map has no flows yet\..*Not part of a step \(1\)/s);
});

test('names and texts of the map are escaped in the second view', () => {
  const sharp = mapOf([part('A<b', 'place: middle', 'to Sto<re: <i>one</i> [1]', 'to Sto<re: <u>two</u>'), part('Sto<re', 'place: middle')]);
  const when = whenOf(sharp);
  assert.match(when, /tag part">A&lt;b</);
  assert.equal(when.match(/Inside: A&lt;b /g).length, 2);
  assert.equal(when.match(/<\/span> Sto&lt;re: /g).length, 2);
  assert.doesNotMatch(when, /A<b|Sto<re|<i>one|<u>two/);
  assert.match(when, /&lt;i&gt;one.*&lt;u&gt;two/s);
});

test('the third view has one row per part outside, with what goes out, comes in and never', () => {
  const io = viewOf(page(SHOP, { view: 'io' }));
  const rows = io.split('<li class="v-row">').slice(1);
  assert.equal(rows.length, 2);
  assert.match(rows[1], />Bank<.*Goes out<\/h4><ul><li>the amount <span class="muted">· from Checkout.*Comes in<\/h4><ul><li>paid or not <span class="muted">· to Checkout/s);
  assert.doesNotMatch(rows[1], /Never/);
  assert.match(rows[0], />Buyer<.*Goes out<\/h4><p class="muted">nothing.*Never<\/h4><ul><li>Lose a pick/s);
});

test('six modules in one block that send to the same part give six lines, each with its module', () => {
  const six = mapOf([part('Mail', 'place: right, outside'), part('Shop', 'place: middle'), ...Array.from({ length: 6 }, (_, i) => part(`M${i + 1}`, 'place: in Shop, module', 'to Mail: a note'))]);
  const io = viewOf(page(six, { view: 'io' }));
  assert.deepEqual([...io.matchAll(/· from (\w+)/g)].map((m) => m[1]), ['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
});

test('a line between two modules in one block is in "Also connected": folded, numbered, per part', () => {
  const inside = mapOf([part('Shop', 'place: middle'), part('Cart', 'place: in Shop, module', 'to Checkout: the picks'), part('Checkout', 'place: in Shop, module')]);
  assert.match(page(inside), /<details class="rest m-also" data-fold-id="specs\/also"><summary>Also connected \(1\)<\/summary><h4>Cart<\/h4><ul><li>→ Checkout: the picks/);
});

test('a project without a map shows "What it is" and the line that the lead can draw one', () => {
  const html = page(null);
  assert.match(html, /<h2>What it is<\/h2>.*A small shop\..*The story.*Once\..*<h2>No map yet/s);
  assert.doesNotMatch(html, /v-view|v-waits/);
});

test('under the views the questions keep their buttons, narrowed by Part, and nothing of the drawing is gone', () => {
  const answer = () => ({ to: 'x', scope: 'specs-', given: () => null, text: () => '', error: () => '', busy: false, ago: () => 'now' });
  const html = page(SHOP, { answer });
  assert.match(html, /1 open question waits for you/);
  assert.match(html, /Not written yet/);
  assert.match(html, /<section class="m-open.*How long\?.*data-answer-choice.*<\/section>/s);
  assert.match(html, /<details class="rest m-whole" data-fold-id="specs\/whole"><summary id="whole-map">The whole map, as the agents read it<\/summary>.*class="m-map/s);
  assert.match(html, /For the agents: where each part is in the code<\/summary>.*<strong>Store<\/strong> db/s);
  const narrowed = page(SHOP, { answer, part: 'm:Checkout' });
  assert.doesNotMatch(narrowed, /data-answer-choice|Is it kept\?|Not written yet/);
  assert.match(narrowed, /Nothing is open about Checkout\./);
  // What the number at the top counts is not hidden without a word.
  assert.match(narrowed, /<p class="muted">2 open questions are about other parts\. <button type="button" class="quiet" data-part-show="" data-then="still-open">Show all parts</);
  assert.doesNotMatch(html, /about other parts/);
});

// The page's side: what a click and a choice do, with a made-up browser.
test('the view is kept per project; the flow and the part chosen on a page reach the screen', async () => {
  const listeners = {};
  const kept = new Map();
  const focused = [];
  const element = (id) => ({ addEventListener() {}, focus: () => focused.push(id), scrollIntoView() {} });
  const view = { addEventListener: (type, f) => (listeners[type] ??= []).push(f), querySelectorAll: () => [] };
  globalThis.document = { getElementById: (id) => (id === 'view' ? view : element(id)), addEventListener() {}, activeElement: null };
  globalThis.addEventListener = () => {};
  globalThis.location = { hash: '#/x/specs' };
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const { drawSpecs } = await import('../public/docs-tab.js');
  const { state } = await import('../public/shared.js');
  state.projects = [{ id: 'x' }, { id: 'y' }];
  const parts = [part('North', 'place: middle'), part('South', 'place: middle'), ...Array.from({ length: 10 }, (_, i) => part(`M${i + 1}`, `place: in ${i % 2 ? 'South' : 'North'}, module`))];
  const d = (id) => ({ id, name: id, repo: 'a/b', epics: [], cards: [], docs: [], briefs: [], requests: [], map: { text: mapOf(parts), base: null } });
  state.data = d('x');
  const draw = (id = 'x') => drawSpecs(d(id), { project: id, view: 'specs' });
  const click = (selector, dataset, id = '') => listeners.click.forEach((f) => f({ target: { closest: (s) => (s === selector ? { dataset, id } : null) } }));
  const change = (id, value) => listeners.change.forEach((f) => f({ target: { id, value } }));

  click('[data-specs-view]', { specsView: 'when' }, 'view-when');
  assert.equal(kept.get('specs-view:x'), 'when');
  assert.match(draw(), /aria-label="What happens when\?"/);
  assert.match(draw('y'), /aria-label="What is it made of\?"/);
  click('[data-specs-flow]', { specsFlow: '1' }, 'flow-1');
  assert.match(draw(), /<h3>When someone returns<\/h3>/);
  change('specs-flow', '0');
  assert.match(draw(), /<h3>When someone orders<\/h3>/);
  change('specs-view', 'io');
  assert.match(draw(), /aria-label="What goes in and out\?"/);
  // The button under the drawing opens that view and hands the keyboard to the switch.
  change('specs-view', 'made');
  click('[data-specs-view]', { specsView: 'io', focus: 'view-io' });
  assert.equal(focused.at(-1), 'view-io');
  assert.match(draw(), /aria-label="What goes in and out\?"/);
  click('[data-part-choose]', { partChoose: 'm:M1' });
  assert.match(draw(), /<option value="m:M1" selected>/);
  click('[data-want-spot="whole-map"]', {});
  assert.match(draw(), /data-fold-id="specs\/whole" open>/);
  click('[data-goto]', { goto: 'page-work' });
  assert.equal(focused.at(-1), 'page-work');
});
