// The page of one module on Specs. An invented map, invented documents and invented tickets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { specsHtml } from '../public/specs.js';

const MAP = `# When someone orders
1. **Order.** A customer orders.

# Parts

## Buyer
Buys.
- place: left, outside

## Shop
The shop.
- place: middle

## Cart
Holds what was picked.
- place: in Shop, module
- does: Keeps the picks
- never: Take money
- text: [Alone](docs/alone.md)
- to Checkout: the picks [1]
- from Buyer: a pick

## Checkout
Takes the order.
- place: in Shop, module
- to Cart: an empty cart

## Store
Keeps the data.
- place: in Shop

# Decisions
- [0001](adr/0001-a.md) Cart: Linked? Yes.
- 0002 Cart: In the map only? Yes.

# Open questions
- Cart: How long is a pick kept?
  - Recommendation: A day.
  - A week.
`;
const doc = (name, part, title = name) => ({ name, path: `docs/adr/${name}`, url: 'u', version: 'v', title, summary: '', status: '', text: `# ${title}\n\nPart: ${part}\n\nText.`, short: { state: 'none' } });
const card = (number, part, column, epic = null) => ({ id: `t${number}`, number, key: `S-${number}`, name: `Ticket ${number}`, column, epic, parts: { parts: [part], whole: false, unknown: [] }, waitsOn: [], sessions: [] });
const project = (over = {}) => ({
  id: 'x', name: 'X', repo: 'a/b', map: { text: MAP, base: null }, briefs: [], requests: [], chats: [], choices: [],
  epics: [{ number: 9, name: 'Ordering' }],
  docs: [
    { id: 'adr', name: 'ADR', docs: [doc('0001-a.md', 'Cart', 'Linked rule'), doc('0003-b.md', 'Cart, Checkout', 'Both rule'), doc('0004-c.md', 'Whole product', 'Whole rule')] },
    { id: 'design', name: 'Design system', docs: [doc('buttons.md', 'Cart', 'Buttons rule'), doc('colour.md', 'Whole product', 'Colour rule')] },
  ],
  cards: [card(1, 'Cart', 'done', 9), card(2, 'Cart', 'building', 9), card(3, 'Cart', 'ready'), card(4, 'Checkout', 'ready')],
  ...over,
});
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}`, say: (t) => t, folds: {}, requests: [], ago: () => 'now', answer: () => ({ to: 'x', scope: 'specs-', given: () => null, text: () => '', error: () => '', busy: false, ago: () => 'now' }) };
const page = (slug, over, lent) => specsHtml(project(over), { project: 'x', view: 'specs' }, slug, { ...ui, ...lent });
const block = (html, id) => new RegExp(`<section class="p-block" id="${id}".*?</section>`, 's').exec(html)?.[0] ?? '';

test('the page of a module has its block of the map, the counts and the four blocks', () => {
  const html = page('cart');
  assert.match(html, /<h1 id="detail-title" tabindex="-1">Cart<\/h1>/);
  assert.match(html, /The map of X/);
  for (const re of [/What it does by itself/, /Keeps the picks/, /What it will never do/, /Take money/, /What it talks to/, /The exact text/, />Buyer<\/a><span>\(outside\) /]) assert.match(html, re);
  assert.match(html, /data-goto="page-open">1 open question</);
  assert.match(html, /data-goto="page-decisions">3 decisions, and 1 for the whole product</);
  assert.match(html, /data-goto="page-design">1 design rule, and 1 for the whole product</);
  assert.match(html, /data-goto="page-work">1 of 3 tickets done, 1 being made</);
  const decisions = block(html, 'page-decisions');
  assert.match(decisions, /Linked rule/);
  assert.match(decisions, /In the map only\?/);
  assert.doesNotMatch(decisions, /Linked\?/); // the card of that file says it already
  assert.match(decisions, /data-part-choose="m:Cart">All on ADR →/);
  assert.match(block(html, 'page-design'), /Buttons rule.*All on Design system →/s);
  assert.match(block(html, 'page-work'), /<strong>Ordering<\/strong><span class="muted">1 of 2 here done, 1 being made<\/span>.*1 ticket without an epic.*These tickets on Board →/s);
});

test('what holds for the whole product is counted apart; what has two parts is on both pages', () => {
  const cart = page('cart');
  assert.doesNotMatch(cart, /Whole rule|Colour rule/);
  assert.match(cart, /1 that holds for the whole product/);
  assert.match(cart, /Both rule/);
  assert.match(page('checkout'), /Both rule/);
});

test('a line between two modules in one block is on the page of both, with what goes each way', () => {
  const talks = (slug) => /<h3>What it talks to<\/h3><ul class="m-talk">(.*?)<\/ul>/.exec(page(slug))[1];
  assert.match(talks('cart'), />Checkout<\/a><span>goes there: the picks; comes back: an empty cart</);
  assert.match(talks('checkout'), />Cart<\/a><span>goes there: an empty cart; comes back: the picks</);
});

test('a block without content is left out, and a part that is no module keeps its panel', () => {
  const empty = page('checkout', { docs: [], cards: [] });
  assert.doesNotMatch(empty, /p-block|p-counts/);
  assert.match(empty, /No decision, rule or ticket names this part yet\./);
  const store = page('store');
  assert.match(store, /<aside class="m-detail"/);
  assert.doesNotMatch(store, /m-part-page/);
});

test('at most three cards in a block, then one line for the rest; a document that could not be read is said', () => {
  const docs = [{ id: 'adr', name: 'ADR', docs: [1, 2, 3, 4, 5].map((n) => doc(`${n}.md`, 'Cart', `Rule ${n}`)).concat({ ...doc('6.md', 'Cart'), text: null }) }];
  const html = page('cart', { docs });
  assert.equal(block(html, 'page-decisions').match(/<li class="rule/g).length, 3);
  assert.match(html, /2 more for Cart/);
  assert.match(html, /1 document could not be read/);
});

test('an open question on the page has the buttons of Specs, and its answer goes the same way', () => {
  const buttons = (html) => /<li>(?:(?!<\/li>).)*?How long is a pick kept\?.*?<\/li>/s.exec(html)?.[0];
  const onPage = buttons(block(page('cart'), 'page-open'));
  assert.match(onPage, /data-to="x"/);
  assert.match(onPage, /<button/);
  assert.equal(onPage, buttons(page(null)));
});

test('a ticket that waits for you is named in the block Work', () => {
  const waiting = { ...card(5, 'Cart', 'review', 9), pr: { number: 5, url: 'u', checks: null } };
  assert.match(block(page('cart', { cards: [waiting] }), 'page-work'), /<h3>Waiting for you here<\/h3>.*S-5/s);
  assert.doesNotMatch(block(page('cart'), 'page-work'), /Waiting for you here/);
});

test('a draft map is called a draft, and the page shows the draft notice and the mistakes', () => {
  const html = page('cart', { map: { text: `${MAP}\n## Loose\nx\n- place: in Nowhere\n`, base: null, draft: true } });
  assert.match(html, /this part in a draft of docs\/map\.md\./);
  assert.doesNotMatch(html, /the file the agents read/);
  assert.match(html, /<strong>This map is a draft\.<\/strong>/);
  assert.match(html, /The map’s text has \d mistakes?/);
  assert.match(page('cart'), /the file the agents read/);
});

test('where a part opens, it says where it runs, "Not known" when only other parts have a place, and nothing when none has', () => {
  const some = MAP.replace('Holds what was picked.\n- place: in Shop, module', 'Holds what was picked.\n- place: in Shop, module\n- runs: Web <b>server</b>');
  const at = (slug, text) => page(slug, { map: { text, base: null } });
  // Cart and Checkout are modules with a page; Store is none and has its panel.
  assert.match(at('cart', some), /<p>Runs on: Web &lt;b&gt;server&lt;\/b&gt;<\/p>/);
  for (const slug of ['checkout', 'store']) assert.match(at(slug, some), /<p>Runs on: <span class="tag later">Not known<\/span><\/p>/);
  for (const slug of ['cart', 'checkout', 'store']) assert.doesNotMatch(at(slug, MAP), /Runs on/);
  // A part outside is not one of ours, so it is not missed there.
  assert.doesNotMatch(at('buyer', some), /Runs on/);
});
