// Specs in three views, one at a time. Invented maps only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { specsHtml } from '../public/specs.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (parts, more = '') => `# When someone orders\n1. **Order.** A customer orders.\n2. **Pay.** The money moves.\n\n# When someone returns\n3. **Return.** It comes back.\n\n# Parts\n\n${parts.join('\n')}\n${more}`;
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}`, say: (t) => t, folds: {}, requests: [] };
const page = (text, lent = {}, over = {}) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], briefs: [], readme: { body: '# X\n\nA small shop.\n\n## The story\nOnce.' }, map: text && { text, base: null }, ...over }, { project: 'x', view: 'specs' }, null, { ...ui, ...lent });
const viewOf = (html) => /<section class="v-view".*<\/section>/s.exec(html.slice(0, html.search(/<section class="m-open/)))[0];
const boxes = (html) => [...viewOf(html).matchAll(/<li class="v-box[^"]*">(?:<a class="v-name"[^>]*>|<strong>)([^<]+)/g)].map((m) => m[1]);
const box = (html, name) => viewOf(html).split('<li class="v-box').find((b) => b.includes(`>${name}</a>`)).split('</li>')[0];
const column = (html, title) => new RegExp(`<h3>${title}</h3>(.*?)</section>`, 's').exec(viewOf(html))[1];

const SHOP = mapOf([
  part('Buyer', 'place: left, outside', 'to Cart: a pick [1]'),
  part('Bank', 'place: right, outside'),
  part('Store', 'place: middle', 'technical: db'),
  part('Cart', 'place: middle, module', 'to Checkout: the picks', 'never: Lose a pick'),
  part('Checkout', 'place: middle, module', 'to Bank: the amount [2]', 'from Bank: paid or not', 'to Store: the order'),
  part('Lonely', 'place: middle, module'),
], '# Decisions\n- 0001 Cart: Is it kept? Yes.\n\n# Open questions\n- Cart: How long?\n  - A day.\n  - A week.\n- Cart: Not written yet [gap]\n');

test('the first view puts the modules before the technical parts and the outside parts on their side', () => {
  const html = page(SHOP);
  assert.deepEqual(boxes(html), ['Buyer', 'Cart', 'Checkout', 'Lonely', 'Store', 'Bank']);
  assert.match(viewOf(html), /3 modules · 1 technical part.*Lonely.*<h4>Technical parts<\/h4>.*Store/s);
  assert.match(column(html, 'Comes in from outside'), />Buyer</);
  assert.match(column(html, 'Goes out to outside'), />Bank</);
  assert.match(box(html, 'Cart'), /1 question for you.*1 decision/s);
});

test('a module names every module it has a line with, and nothing else', () => {
  const html = page(SHOP);
  assert.match(box(html, 'Cart'), /Talks to: Checkout</);
  assert.match(box(html, 'Checkout'), /Talks to: Cart</); // in either direction, without Bank or Store
  assert.match(box(html, 'Lonely'), /Talks to no other module/);
  assert.doesNotMatch(box(html, 'Store'), /Talks to/);
  const hub = mapOf([part('Hub', 'place: middle, module', ...['A', 'B', 'C', 'D', 'E'].map((n) => `to ${n}: x`)), ...['A', 'B', 'C', 'D', 'E'].map((n) => part(n, 'place: middle, module'))]);
  assert.match(box(page(hub), 'Hub'), /Talks to: A, B, C, D, E</);
});

const modules = (n, parent = () => '') => Array.from({ length: n }, (_, i) => part(`M${i + 1}`, `place: ${parent(i) || 'middle'}, module`));

test('a big product: groups, rows, or a list that says the map has no groups', () => {
  const four = ['North', 'South', 'East', 'West'];
  const grouped = mapOf([...four.map((g) => part(g, 'place: middle')), ...modules(16, (i) => `in ${four[i % 4]}`)]);
  assert.deepEqual(boxes(page(grouped)), four);
  assert.match(viewOf(page(grouped)), /4 parts: M1, M5, M9, M13.*data-specs-group="north">Open this group/s);
  const open = page(grouped, { group: 'north' });
  assert.deepEqual(boxes(open), ['M1', 'M5', 'M9', 'M13']);
  assert.match(viewOf(open), /data-specs-group="">← All of X</);

  const rows = page(mapOf([part('Shop', 'place: middle'), ...modules(12, () => 'in Shop')]));
  assert.match(viewOf(rows), /<ul class="v-boxes v-rows">/);
  assert.equal(boxes(rows).length, 13); // twelve modules, and the part that holds them
  // A group that is opened with ten modules or more is a list too.
  const twoBig = mapOf([part('North', 'place: middle'), part('South', 'place: middle'), ...modules(20, (i) => `in ${i % 2 ? 'South' : 'North'}`)]);
  assert.match(viewOf(page(twoBig, { group: 'north' })), /<ul class="v-boxes v-rows">/);
  assert.doesNotMatch(viewOf(rows), /the map has no groups|M1[^<]*decision/i);

  const flat = page(mapOf(modules(12)));
  assert.match(viewOf(flat), /The map has no groups\./);
  assert.match(viewOf(flat), /<ul class="v-boxes v-three">/);
});

test('a part that only holds other parts has a box too, with its open question', () => {
  const holder = mapOf([part('Shop', 'place: middle'), part('Cart', 'place: in Shop, module'), part('Checkout', 'place: in Shop, module')], '# Open questions\n- Shop: Where does it run?\n  - Here.\n  - There.\n');
  const html = page(holder);
  assert.deepEqual(boxes(html), ['Cart', 'Checkout', 'Shop']);
  assert.match(viewOf(html), /<h4>Technical parts<\/h4>.*Shop/s);
  assert.match(box(html, 'Shop'), /1 question for you/);
  assert.deepEqual(boxes(page(mapOf([part('Shop', 'place: middle'), part('Web', 'place: in Shop')]))), ['Shop', 'Web']);
});

test('the views give the first sentence of a part, the panel all of it', () => {
  const long = 'Sends mail, e.g. a receipt, from `shop.example`. Then much more. And more.';
  const text = mapOf([`## Mail\n${long}\n- place: right, outside\n`, `## Shop\n${long}\n- place: middle\n`]);
  const view = viewOf(page(text));
  assert.equal(view.match(/Sends mail, e\.g\. a receipt, from <code>shop\.example<\/code>\.<\/span>/g).length, 2);
  assert.doesNotMatch(view, /Then much more/);
  assert.match(specsHtml({ id: 'x', name: 'X', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, 'shop', ui), /<aside class="m-detail".*Then much more\. And more\./s);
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

test('a map without modules says so in one line and has no filter', () => {
  const html = page(mapOf([part('Server', 'place: middle'), part('Web', 'place: middle')]));
  assert.match(viewOf(html), /The map names no modules yet\. The architect can mark them\./);
  assert.doesNotMatch(html, /id="part-filter"|Talks to|Technical parts/);
  assert.match(page(SHOP), /<select id="part-filter">/);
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
test('the view is kept per project; the flow, the group and the part chosen on a page reach the screen', async () => {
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

  click('[data-specs-group]', { specsGroup: 'north' });
  assert.match(draw(), /id="specs-group"/);
  assert.equal(focused.at(-1), 'specs-group');
  click('[data-specs-group]', { specsGroup: '' });
  assert.equal(focused.at(-1), 'group-north');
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
  click('[data-part-choose]', { partChoose: 'm:M1' });
  assert.match(draw(), /<option value="m:M1" selected>/);
  click('[data-want-spot="whole-map"]', {});
  assert.match(draw(), /data-fold-id="specs\/whole" open>/);
  click('[data-goto]', { goto: 'page-work' });
  assert.equal(focused.at(-1), 'page-work');
});
