// A part that is chosen on Specs: in the drawing, in the panel and in the address. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { href, route, state } from '../public/shared.js';
import { setOf } from '../public/specs-panel.js';
import { specsHtml } from '../public/specs.js';
import { choiceIn, flowKey, lineKey } from '../public/specs-views.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const TEXT = `# When someone orders
1. **Fill.** A pick goes in.
2. **Pay.** The money moves.
3. **Mail.** A note goes out.

# When someone returns: all of it?
4. **Send back.** It comes back.

# Parts

${[
  part('Buyer', 'place: left, outside', 'to Cart: a pick [1]', 'to Desk: a parcel [4]'),
  part('Bank', 'place: right, outside', 'to Checkout: paid or not [2]'),
  part('Shop', 'place: middle'),
  part('Cart', 'place: in Shop, module', 'does: Keeps the pick', 'never: Lose it', 'to Checkout: the picks [2]'),
  part('Checkout', 'place: in Shop, module', 'to Bank: the amount [2]', 'to Store: the order'),
  part('Desk', 'place: in Shop, module'),
  part('Store', 'place: middle', 'to Desk: what was bought'),
  part('Lonely', 'place: middle, module'),
].join('\n')}`;
const MAP = parseMap(TEXT);
const ui = { ic: () => '', href, say: (t) => t, folds: {}, requests: [] };
const d = { id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text: TEXT, base: null } };
const page = (at, item = null) => specsHtml(d, { project: 'x', view: 'specs' }, item, { ...ui, at });
const panel = (html) => /<aside class="d-panel s-panel".*?<\/aside>/s.exec(html)?.[0] ?? '';
const words = (html) => html.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
// The classes and the place of each block and frame in the drawing, by the part.
const blocks = (html) => Object.fromEntries([...html.matchAll(/<button class="d-(?:box|name) ([^"]*)" type="button" id="part-([^"]+)" data-choose-part="[^"]+" aria-pressed="(\w+)" style="([^"]+)"/g)].map(([, cls, slug, pressed, style]) => [slug, { cls, pressed, style }]));
const mini = (html) => Object.fromEntries([...html.matchAll(/<rect class="([^"]*)" data-part="([^"]+)" x="([^"]+)" y="([^"]+)"/g)].map(([, cls, slug, x, y]) => [slug, { cls, x, y }]));
const marked = (all, mark) => Object.keys(all).filter((slug) => all[slug].cls.includes(`d-${mark}`)).sort();

test('a chosen part keeps its place and stays chosen in every view', () => {
  const made = page({ part: 'checkout' });
  assert.equal(blocks(made).checkout.pressed, 'true');
  assert.match(blocks(made).checkout.cls, /d-chosen/);
  for (const slug of Object.keys(blocks(made))) assert.equal(blocks(made)[slug].style, blocks(page({}))[slug].style, slug);
  for (const view of ['when', 'io']) {
    const html = page({ view, part: 'checkout' });
    assert.deepEqual(mini(html).checkout, mini(made).checkout, view);
    assert.match(mini(html).checkout.cls, /d-chosen/, view);
    assert.match(panel(html), /<h3 id="chosen-title" tabindex="-1">Checkout<\/h3>/, view);
    assert.match(html, /<option value="m:Checkout" selected>/, view);
  }
  // The same place as the block itself has.
  assert.match(blocks(made).checkout.style, new RegExp(`--x:${mini(made).checkout.x}px;--y:${mini(made).checkout.y}px`));
  // Narrow there is no drawing: every part is in the fold that chooses another one.
  const fold = /<details class="rest s-more".*?<\/details>/s.exec(made)[0];
  assert.deepEqual([...fold.matchAll(/data-choose-part="([^"]+)"/g)].map((x) => x[1]).sort(), MAP.parts.map((p) => p.slug).sort());
  // In a list, the name of the chosen part says so too.
  assert.match(page({ view: 'io', part: 'bank' }), /data-choose-part="bank" aria-pressed="true">Bank</);
});

test('the neighbours of a chosen part are exactly the parts the map has a line with', () => {
  const near = (slug) => marked(blocks(page({ part: slug })), 'near');
  assert.deepEqual(near('checkout'), ['bank', 'cart', 'store']);
  assert.deepEqual(near('cart'), ['buyer', 'checkout']);
  assert.deepEqual(marked(blocks(page({ part: 'checkout' })), 'calm'), ['buyer', 'desk', 'lonely']);
  assert.deepEqual(near('lonely'), []);
  // A frame: what everything in it has a line with, and nothing in it.
  const shop = page({ part: 'shop' });
  assert.deepEqual(marked(blocks(shop), 'near'), ['bank', 'buyer', 'store']);
  assert.deepEqual(marked(blocks(shop), 'calm'), ['lonely']);
  assert.deepEqual(marked(blocks(shop), 'chosen'), ['shop']);
});

test('its lines are strong, also those to and from outside, and a neighbour says what it gives or gets', () => {
  const html = page({ part: 'checkout' });
  // Cart, Store and Bank, which is outside, have their lines with Checkout; Desk's line with Store is not Checkout's.
  assert.equal(html.match(/class="d-road d-strong"/g).length, 3);
  assert.equal(html.match(/class="d-road d-calm"/g).length, 1);
  assert.match(html, /id="part-cart".*?gives the picks/s);
  assert.match(html, /id="part-store".*?gets the order/s);
  assert.match(html, /<strong>Checkout<\/strong> <span class="muted">and the 3 parts it talks to</);
  assert.match(page({ part: 'lonely' }), /talks to no other part<\/span>/);
  // A frame's name keeps its note for a screen reader only, and the line above speaks of what goes in and out.
  assert.match(page({ part: 'desk' }), /and the 2 parts it talks to<\/span>/);
  assert.match(page({ part: 'shop' }), /<strong>Shop<\/strong> <span class="muted">and what goes in and out of it</);
  // What goes into or out of a frame is strong, what runs inside it is not.
  assert.equal(page({ part: 'shop' }).match(/class="d-road d-strong"/g).length, 5);
});

test('the panel names every line of the part, both directions, and every flow it takes part in', () => {
  const checkout = words(panel(page({ part: 'checkout' })));
  assert.match(checkout, /Module in Shop Checkout/);
  assert.match(checkout, /Cart gives the picks/);
  assert.match(checkout, /Store gets the order/);
  assert.match(checkout, /Bank gives paid or not; gets the amount/);
  assert.match(checkout, /When someone orders Step 2 of 3: Pay\./);
  assert.doesNotMatch(checkout, /When someone returns/);
  assert.match(panel(page({ part: 'checkout' })), /href="#\/x\/specs\/checkout">Open the page of Checkout<\/a>/);
  assert.match(words(panel(page({ part: 'cart' }))), /Does: Keeps the pick|Keeps the pick.*Never: Lose it/);
  // A part in two flows.
  const buyer = words(panel(page({ part: 'buyer' })));
  assert.match(buyer, /Step 1 of 3: Fill.*When someone returns: all of it\? Step 1 of 1: Send back\./);
  // Every line of the map that names a part, or goes in or out of a frame, is in its panel.
  for (const p of MAP.parts) {
    const said = words(panel(page({ part: p.slug })));
    for (const l of MAP.links.filter((x) => x.from === p.slug || x.to === p.slug)) assert.ok(said.includes(l.text), `${p.name}: ${l.text}`);
  }
  const shop = words(panel(page({ part: 'shop' })));
  for (const text of ['a pick', 'a parcel', 'paid or not', 'the amount', 'the order', 'what was bought']) assert.ok(shop.includes(text), text);
  assert.doesNotMatch(shop, /the picks/);
  // Nothing in the map: it says so.
  const lonely = words(panel(page({ part: 'lonely' })));
  assert.match(lonely, /The map names no line for this part\./);
  assert.match(lonely, /It takes part in no flow\./);
});

test('one line can be shown: it and its two parts stand out, and the panel says what goes over it and when', () => {
  const html = page({ line: 'checkout.bank' });
  assert.deepEqual(marked(blocks(html), 'near'), ['bank', 'checkout']);
  // A line to the outside is drawn when it is the one that is shown.
  assert.equal(html.match(/class="d-road d-strong"/g).length, 1);
  assert.match(words(panel(html)), /Line Checkout → Bank the amount When someone orders Step 2 of 3: Pay\./);
  assert.match(html, /data-show-line="checkout.bank" aria-pressed="true"/);
  assert.match(words(panel(page({ line: 'store.desk' }))), /what was bought It is in no flow\./);
});

test('the address is read, also with what the map does not have', () => {
  const read = (at) => {
    const c = choiceIn(MAP, at);
    return [c.view, c.part?.name ?? null, c.flow, c.line?.text ?? null];
  };
  assert.deepEqual(read({ view: 'when', part: 'checkout', flow: 'when-someone-returns-all-of-it' }), ['when', 'Checkout', 1, null]);
  assert.deepEqual(read({ view: 'nowhere', part: 'nobody', flow: 'never', line: 'a.b' }), ['made', null, 0, null]);
  assert.deepEqual(read({ line: 'checkout.bank' }), ['made', null, 0, 'the amount']);
  // A part and a line are never both.
  assert.deepEqual(read({ part: 'cart', line: 'checkout.bank' }), ['made', 'Cart', 0, null]);
  // A second line between the same two has a number.
  const twice = parseMap(TEXT.replace('- to Store: the order\n', '- to Store: the order\n- to Store: and more\n'));
  const [, second] = twice.links.filter((l) => l.from === 'checkout' && l.to === 'store');
  assert.equal(lineKey(twice, second), 'checkout.store.1');
  assert.equal(choiceIn(twice, { line: 'checkout.store.1' }).line, second);
  // An unknown one is left out without a word.
  assert.doesNotMatch(page({ part: 'nobody' }), /s-panel|d-chosen/);
});

test('the address is written and read back, also with a name that has odd characters', () => {
  state.projects = [{ id: 'x' }];
  const odd = { title: '?!& #%' };
  assert.equal(flowKey(MAP, odd), '?!& #%');
  for (const flow of [flowKey(MAP, MAP.flows[1]), flowKey(MAP, odd)]) {
    globalThis.location = { hash: href({ project: 'x', view: 'specs', query: { view: 'when', part: 'checkout', flow } }) };
    assert.deepEqual(route().query, { view: 'when', part: 'checkout', flow });
    assert.deepEqual([route().view, route().item], ['specs', null]);
  }
  assert.equal(href({ project: 'x', view: 'specs', query: { view: 'made', part: undefined } }), '#/x/specs?view=made');
  // A link to the page of a part keeps working.
  globalThis.location = { hash: '#/x/specs/checkout' };
  assert.deepEqual([route().view, route().item, route().query], ['specs', 'checkout', undefined]);
  assert.match(page(route().query, route().item), /<h1 id="detail-title" tabindex="-1">Checkout<\/h1>/);
});

test('a note on a neighbour shows the text of the line as the map has it', () => {
  const text = `# Parts\n\n${part('Cart', 'place: middle', 'to Desk: name & "address"')}\n${part('Desk', 'place: middle')}`;
  const html = specsHtml({ ...d, map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { part: 'cart' } });
  assert.match(html, /gets name &amp; &quot;address&quot;/);
  assert.doesNotMatch(html, /&amp;amp;|&amp;quot;/);
});

test('two flows whose names give the same key can each be read', () => {
  const text = `# Return\n1. **One.** a\n\n# Return?\n2. **Two.** b\n\n# Parts\n\n${part('Cart', 'place: middle')}`;
  const at = (flow) => specsHtml({ ...d, map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { view: 'when', flow } });
  assert.match(at('return'), /<h3>Return<\/h3>/);
  assert.match(at('return.1'), /<h3>Return\?<\/h3>/);
  assert.match(at('return'), /data-specs-flow="return.1"/);
});

test('a neighbour that is a group is counted in the line above the drawing', () => {
  const text = `# Parts\n\n${[part('Cart', 'place: middle, module', 'to Office: a slip'), part('Office', 'place: middle'), part('Desk', 'place: in Office, module')].join('\n')}`;
  const html = specsHtml({ ...d, map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { part: 'cart' } });
  assert.match(html, /and the 1 part it talks to</);
});

// An invented map as busy as a large product: 28 parts, 50 lines and a group of twelve.
const BUSY = readFileSync(new URL('./busy-map.md', import.meta.url), 'utf8');
const busy = (at) => specsHtml({ ...d, map: { text: BUSY, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at });
const strong = (html) => [...html.matchAll(/class="d-road d-strong" data-ends="([^" ]+) ([^" ]+)"/g)].map(([, a, b]) => [a, b]);

test('on a busy map what the panel names as talked to, what is marked and what is drawn are the same parts', () => {
  const map = parseMap(BUSY);
  assert.deepEqual([map.parts.length, map.links.length, map.parts.filter((p) => p.parent === 'back-office').length], [28, 50, 12]);
  for (const chosen of map.parts) {
    const html = busy({ part: chosen.slug });
    const own = setOf(map, chosen.slug);
    // The other end of every strong line: what is not the chosen part, nor in it.
    const drawn = new Set(strong(html).flatMap(([a, b]) => (own.has(a) === own.has(b) ? [a, b].filter((s) => s !== chosen.slug) : [own.has(a) ? b : a])));
    const named = new Set([...panel(html).matchAll(/id="part-panel-([^"]+)"/g)].map(([, slug]) => slug));
    assert.deepEqual([...drawn].sort(), [...named].sort(), chosen.name);
    assert.deepEqual(marked(blocks(html), 'near'), [...named].filter((slug) => !own.has(slug)).sort(), chosen.name);
  }
  // With nothing chosen only the lines inside the product are drawn, and none stands out.
  const outside = new Set(map.parts.filter((p) => p.outside).map((p) => p.slug));
  const all = [...busy({}).matchAll(/data-ends="([^" ]+) ([^" ]+)"/g)];
  assert.ok(all.length > 20 && all.every(([, a, b]) => !outside.has(a) && !outside.has(b)));
  assert.equal(strong(busy({})).length, 0);
});

test('the panel says which parts are in a group, and in which group a part is', () => {
  const shop = panel(page({ part: 'shop' }));
  assert.match(words(shop), /In this group Cart Checkout Desk /);
  assert.match(shop, /id="part-in-cart" data-choose-part="cart"/);
  assert.match(words(panel(page({ part: 'cart' }))), /Module in Shop Cart/);
  // In no group, and holding nothing: neither is said.
  assert.doesNotMatch(words(panel(page({ part: 'store' }))), /In this group| in Shop/);
});

test('the line about questions and decisions stands under the drawing, so choosing moves no block', () => {
  const html = page({ part: 'checkout' });
  assert.ok(html.indexOf('part-on') > html.indexOf('class="d-draw"'));
  assert.ok(html.indexOf('part-on') < html.indexOf('id="still-open"'));
});

test('the panel and the page of a part say where it runs, and "Not known" when only other parts have a place', () => {
  const some = TEXT.replace('- place: in Shop, module\n- does: Keeps the pick', '- place: in Shop, module\n- runs: Web server\n- does: Keeps the pick');
  assert.notEqual(some, TEXT);
  const at = (text, chosen) => panel(specsHtml({ ...d, map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { part: chosen } }));
  assert.match(at(some, 'cart'), /<p>Runs on: Web server<\/p>/);
  assert.match(at(some, 'checkout'), /<p>Runs on: <span class="tag later">Not known<\/span><\/p>/);
  assert.doesNotMatch(at(some, 'buyer'), /Runs on/);
  assert.doesNotMatch(at(TEXT, 'cart'), /Runs on/);
  const own = specsHtml({ ...d, map: { text: some, base: null } }, { project: 'x', view: 'specs' }, 'cart', { ...ui, at: {} });
  assert.match(own, /<p>Runs on: Web server<\/p>/);
});
