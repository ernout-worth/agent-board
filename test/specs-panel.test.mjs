// A part that is marked on Specs, or a line that is shown: in the drawing, in the panel and in the address. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { href, route, state } from '../public/shared.js';
import { linesOf, setOf } from '../public/specs-panel.js';
import { specsHtml } from '../public/specs.js';
import { choiceIn, flowKey, lineKey, moved } from '../public/specs-views.js';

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
const blocks = (html) => Object.fromEntries([...html.matchAll(/<button class="d-(?:box|name) ([^"]*)" type="button" id="part-([^"]+)" data-choose-part="[^"]+" style="([^"]+)"/g)].map(([, cls, slug, style]) => [slug, { cls, style }]));
const marked = (all, mark) => Object.keys(all).filter((slug) => all[slug].cls.includes(`d-${mark}`)).sort();

test('a marked part keeps its place, is said to be marked, and stays marked in the lists', () => {
  const made = page({ mark: 'checkout' });
  assert.match(blocks(made).checkout.cls, /d-chosen/);
  assert.match(made, /id="part-checkout".*?<span class="visually-hidden">, module, marked\. <\/span>/s);
  assert.doesNotMatch(made, /aria-pressed="(true|false)"[^>]*data-choose-part|data-choose-part="[^"]+" aria-pressed/);
  for (const slug of Object.keys(blocks(made))) assert.equal(blocks(made)[slug].style, blocks(page({}))[slug].style, slug);
  // With a mark the list Part says the whole product, and what stands under the views is about everything.
  assert.match(made, /<option value="">The whole product</);
  assert.doesNotMatch(/<select id="part-filter">.*?<\/select>/s.exec(made)[0], /selected/);
  assert.doesNotMatch(made, /part-on/);
  for (const view of ['when', 'io']) {
    const html = page({ view, mark: 'checkout' });
    assert.equal(panel(html), '', view);
    assert.match(html, /class="d-who[^"]* d-marked"[^>]*data-choose-part="checkout">Checkout<span class="visually-hidden">, marked</, view);
  }
});

test('the neighbours of a chosen part are exactly the parts the map has a line with', () => {
  const near = (slug) => marked(blocks(page({ mark: slug })), 'near');
  assert.deepEqual(near('checkout'), ['bank', 'cart', 'store']);
  assert.deepEqual(near('cart'), ['buyer', 'checkout']);
  assert.deepEqual(marked(blocks(page({ mark: 'checkout' })), 'calm'), ['buyer', 'desk', 'lonely']);
  assert.deepEqual(near('lonely'), []);
  // A frame: what everything in it has a line with, and nothing in it.
  const shop = page({ mark: 'shop' });
  assert.deepEqual(marked(blocks(shop), 'near'), ['bank', 'buyer', 'store']);
  assert.deepEqual(marked(blocks(shop), 'calm'), ['lonely']);
  assert.deepEqual(marked(blocks(shop), 'chosen'), ['shop']);
});

test('its lines are strong, also those to and from outside', () => {
  const html = page({ mark: 'checkout' });
  // Cart, Store and Bank, which is outside, have their lines with Checkout; Desk's line with Store is not Checkout's.
  assert.equal(html.match(/class="d-road d-strong"/g).length, 3);
  assert.equal(html.match(/class="d-road d-calm"/g).length, 1);
  assert.match(html, /<strong>Checkout<\/strong> <span class="muted">and the 3 parts it talks to</);
  assert.match(page({ mark: 'lonely' }), /talks to no other part<\/span>/);
  assert.match(page({ mark: 'desk' }), /and the 2 parts it talks to<\/span>/);
  assert.match(page({ mark: 'shop' }), /<strong>Shop<\/strong> <span class="muted">and what goes in and out of it</);
  // Of a frame the lines of all parts in it, those inside it too.
  assert.equal(page({ mark: 'shop' }).match(/class="d-road d-strong"/g).length, 6);
});

test('the panel of a marked part is short: what it is, how much it talks, and the ways on', () => {
  const html = panel(page({ mark: 'checkout' }));
  assert.match(words(html), /Module in Shop Checkout The Checkout does its thing\. It is marked: 4 lines, 3 parts\./);
  assert.match(html, /data-specs-go="part=checkout">Put Checkout in the middle again</);
  assert.match(html, /data-choose-nothing>Show everything again</);
  assert.match(html, /href="#\/x\/specs\/checkout">Open the page of Checkout<\/a>/);
  assert.doesNotMatch(html, /s-facts|s-talk|s-flow/);
  assert.match(words(panel(page({ mark: 'lonely' }))), /It is marked: 0 lines, 0 parts\./);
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
    return [c.view, c.part?.name ?? null, c.marked?.name ?? null, c.flow, c.step?.title ?? null, c.line?.text ?? null];
  };
  assert.deepEqual(read({ view: 'when', part: 'checkout', flow: 'when-someone-returns-all-of-it', step: 'send-back' }), ['when', 'Checkout', null, 1, 'Send back.', null]);
  assert.deepEqual(read({ view: 'nowhere', part: 'nobody', mark: 'no one', flow: 'never', step: 'x', line: 'a.b' }), ['made', null, null, 0, null, null]);
  assert.deepEqual(read({ line: 'checkout.bank' }), ['made', null, null, 0, null, 'the amount']);
  // An address from before this: the part stands in the middle, in what goes in and out.
  assert.deepEqual(read({ view: 'made', part: 'checkout' }), ['io', 'Checkout', null, 0, null, null]);
  assert.deepEqual(read({ part: 'checkout' }), ['io', 'Checkout', null, 0, null, null]);
  // A part in the middle wins over a mark, and both over a line.
  assert.deepEqual(read({ part: 'cart', mark: 'checkout', line: 'checkout.bank' }), ['io', 'Cart', null, 0, null, null]);
  assert.deepEqual(read({ mark: 'cart', line: 'checkout.bank' }), ['made', null, 'Cart', 0, null, null]);
  // A step is of the flow that is asked for, and only with a part in the middle.
  assert.deepEqual(read({ part: 'cart', view: 'when', step: 'send-back' }), ['when', 'Cart', null, 0, null, null]);
  assert.deepEqual(read({ step: 'fill', mark: 'cart' }), ['made', null, 'Cart', 0, null, null]);
  // A second line between the same two has a number.
  const twice = parseMap(TEXT.replace('- to Store: the order\n', '- to Store: the order\n- to Store: and more\n'));
  const [, second] = twice.links.filter((l) => l.from === 'checkout' && l.to === 'store');
  assert.equal(lineKey(twice, second), 'checkout.store.1');
  assert.equal(choiceIn(twice, { line: 'checkout.store.1' }).line, second);
  // An unknown one is left out without a word.
  assert.doesNotMatch(page({ part: 'nobody', mark: 'nobody' }), /s-panel|d-chosen|class="pm"/);
});

test('where you land: from the whole drawing in what goes in and out, else in the same view', () => {
  assert.deepEqual(['made', 'when', 'io', undefined, 'nowhere'].map((view) => moved({ view }, { part: 'cart' }).view), ['io', 'when', 'io', 'io', 'io']);
  // On to another part: the view stays, and the step you looked at does not.
  const on = moved({ view: 'when', part: 'cart', step: 'pay', flow: 'f' }, { part: 'desk' });
  assert.deepEqual([on.view, on.part, on.step, on.flow], ['when', 'desk', undefined, 'f']);
  // A button can name the view and the step.
  assert.deepEqual(moved({ view: 'io', part: 'cart' }, { view: 'when', part: 'desk', step: 'pay' }), { view: 'when', part: 'desk', step: 'pay', mark: undefined, line: undefined });
  // Back to the whole product: what it is made of, with the part marked and nothing else.
  assert.deepEqual(moved({ view: 'when', part: 'cart', step: 'pay' }, { mark: 'cart' }), { view: 'made', part: undefined, step: undefined, line: undefined, mark: 'cart' });
  assert.equal(moved({ view: 'when', part: 'cart', step: 'pay' }, { view: 'io' }).step, undefined);
  assert.equal(moved({ view: 'made', mark: 'cart' }, { line: 'a.b' }).mark, undefined);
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
  assert.equal(href({ project: 'x', view: 'specs', query: { view: 'made', mark: 'cart' } }), '#/x/specs?view=made&mark=cart');
  // A link to the page of a part keeps working.
  globalThis.location = { hash: '#/x/specs/checkout' };
  assert.deepEqual([route().view, route().item, route().query], ['specs', 'checkout', undefined]);
  assert.match(page(route().query, route().item), /<h1 id="detail-title" tabindex="-1">Checkout<\/h1>/);
});

test('the text of a line is escaped once', () => {
  const text = `# Parts\n\n${part('Cart', 'place: middle', 'to Desk: name & "address"')}\n${part('Desk', 'place: middle')}`;
  const html = specsHtml({ ...d, map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { part: 'cart' } });
  assert.match(html, /name &amp; &quot;address&quot;/);
  assert.doesNotMatch(html, /&amp;amp;|&amp;quot;/);
});

test('two flows whose names give the same key can each be read', () => {
  const text = `# Return\n1. **One.** a\n\n# Return?\n2. **Two.** b\n\n# Parts\n\n${part('Cart', 'place: middle')}`;
  const at = (flow) => specsHtml({ ...d, map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { view: 'when', flow } });
  assert.match(at('return'), /<h3 id="flow-title" tabindex="-1">Return, step by step<\/h3>/);
  assert.match(at('return.1'), /<h3 id="flow-title" tabindex="-1">Return\?, step by step<\/h3>/);
  assert.match(at('return'), /data-specs-flow="return.1"/);
});

test('a neighbour that is a group is counted in the line above the drawing', () => {
  const text = `# Parts\n\n${[part('Cart', 'place: middle, module', 'to Office: a slip'), part('Office', 'place: middle'), part('Desk', 'place: in Office, module')].join('\n')}`;
  const html = specsHtml({ ...d, map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { mark: 'cart' } });
  assert.match(html, /and the 1 part it talks to</);
});

// An invented map as busy as a large product: 28 parts, 50 lines and a group of twelve.
const BUSY = readFileSync(new URL('./busy-map.md', import.meta.url), 'utf8');
const busy = (at) => specsHtml({ ...d, map: { text: BUSY, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at });
const strong = (html) => [...html.matchAll(/class="d-road d-strong" data-ends="([^" ]+) ([^" ]+)"/g)].map(([, a, b]) => [a, b]);

test('on a busy map what is marked and what is drawn are the same parts as the lines of the part', () => {
  const map = parseMap(BUSY);
  assert.deepEqual([map.parts.length, map.links.length, map.parts.filter((p) => p.parent === 'back-office').length], [28, 50, 12]);
  for (const chosen of map.parts) {
    const html = busy({ mark: chosen.slug });
    const own = setOf(map, chosen.slug);
    // The other end of every strong line: what is not the marked part, nor in it.
    // A line between two parts in it is strong too, and has no other end.
    const drawn = new Set(strong(html).flatMap(([a, b]) => (own.has(a) === own.has(b) ? [] : [own.has(a) ? b : a])));
    const near = new Set(linesOf(map, chosen.slug).map((l) => l.near).filter((s) => s !== chosen.slug));
    assert.deepEqual([...drawn].sort(), [...near].sort(), chosen.name);
    assert.deepEqual(marked(blocks(html), 'near'), [...near].filter((slug) => !own.has(slug)).sort(), chosen.name);
  }
  // With nothing marked only the lines inside the product are drawn, and none stands out.
  const outside = new Set(map.parts.filter((p) => p.outside).map((p) => p.slug));
  const all = [...busy({}).matchAll(/class="d-road " data-ends="([^" ]+) ([^" ]+)"/g)];
  assert.ok(all.length === 10 && all.every(([, a, b]) => !outside.has(a) && !outside.has(b)));
  assert.equal(strong(busy({})).length, 0);
});

test('the line about questions and decisions stands under the drawing, so choosing moves no block', () => {
  const html = page({ part: 'checkout' });
  assert.ok(html.indexOf('part-on') > html.indexOf('class="pm"'));
  assert.ok(html.indexOf('part-on') < html.indexOf('id="still-open"'));
});

test('the head of a part and the page of a part say where it runs, and "Not known" when only other parts have a place', () => {
  const some = TEXT.replace('- place: in Shop, module\n- does: Keeps the pick', '- place: in Shop, module\n- runs: Web server\n- does: Keeps the pick');
  assert.notEqual(some, TEXT);
  const at = (text, chosen) => specsHtml({ ...d, map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { part: chosen } });
  assert.match(at(some, 'cart'), /<p>Runs on: Web server<\/p>/);
  assert.match(at(some, 'checkout'), /<p>Runs on: <span class="tag later">Not known<\/span><\/p>/);
  assert.doesNotMatch(at(some, 'buyer'), /Runs on/);
  assert.doesNotMatch(at(TEXT, 'cart'), /Runs on/);
  const own = specsHtml({ ...d, map: { text: some, base: null } }, { project: 'x', view: 'specs' }, 'cart', { ...ui, at: {} });
  assert.match(own, /<p>Runs on: Web server<\/p>/);
});
