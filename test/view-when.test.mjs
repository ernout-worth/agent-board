// "What happens when?" of the whole product: one flow in the drawing and step by step next to it. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { choiceIn, flowKey, moved } from '../public/specs-views.js';
import { specsHtml } from '../public/specs.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const flowOf = (title, ids) => `# ${title}\n${ids.map((id) => `${id}. **Do ${id}.** Text of ${id}.`).join('\n')}\n`;
const mapOf = (flows, parts) => `${flows.join('\n')}\n# Parts\n\n${parts.join('\n')}`;
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view].join('/')}`, say: (t) => t, folds: {}, requests: [] };
const page = (text, at) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { view: 'when', ...at } });
const viewOf = (html) => /<section class="v-view.*<\/section>/s.exec(html.slice(0, html.search(/<section class="m-open/)))[0];
const drawing = (html) => /<div class="d-scroll">.*<\/ul><\/div><\/div>/s.exec(viewOf(html))[0];
const panel = (html) => /<aside class="d-panel wl-panel".*?<\/aside>/s.exec(viewOf(html))[0];
const roads = (html) => [...drawing(html).matchAll(/<path class="d-road ([^"]*)" data-ends="([^"]*)"/g)].map((m) => [m[2], m[1]]);
// Who gives to whom, as the arrowheads say it: a head stands at the first or the last point of its road.
const heads = (html) => [...drawing(html).matchAll(/<path class="d-road [^"]*" data-ends="([^ "]*) ([^"]*)" d="M([^LQ"]*)[^"]*"\/>((?:<path class="d-tip [^"]*" d="[^"]*"\/>)*)/g)]
  .flatMap(([, a, b, start, tips]) => [...tips.matchAll(/d="M([^L]*)L/g)].map((tip) => (tip[1] === start ? `${b}>${a}` : `${a}>${b}`))).sort();
const block = (html, name) => drawing(html).split('<button class="d-').find((b) => b.includes(`<strong>${name}</strong>`)).split('</button>')[0];

const busyText = readFileSync(new URL('./busy-map.md', import.meta.url), 'utf8');
const largeText = readFileSync(new URL('./large-map.md', import.meta.url), 'utf8');

test('in the drawing every line of the flow is drawn and no other, and every line is in a flow or under the lines in no flow', () => {
  for (const text of [busyText, largeText]) {
    const map = parseMap(text);
    const ends = (links) => [...new Set(links.map((l) => [l.from, l.to].sort().join(' ')))].sort();
    const drawn = (at) => roads(page(text, at)).map(([e]) => e).sort();
    const directed = (links) => [...new Set(links.map((l) => `${l.from}>${l.to}`))].sort();
    for (const flow of map.flows) {
      const own = map.links.filter((l) => flow.steps.some((s) => s.id === l.step));
      assert.deepEqual(drawn({ flow: flowKey(map, flow) }), ends(own), flow.title);
      assert.deepEqual(heads(page(text, { flow: flowKey(map, flow) })), directed(own), flow.title);
    }
    const loose = map.links.filter((l) => !map.flows.some((f) => f.steps.some((s) => s.id === l.step)));
    assert.ok(loose.length > 0);
    assert.deepEqual(drawn({ flow: 'in no flow' }), ends(loose));
    assert.deepEqual(heads(page(text, { flow: 'in no flow' })), directed(loose));
    const listed = panel(page(text, { flow: 'in no flow' })).match(/<li class="m-mini">/g);
    assert.equal(listed.length, loose.length);
    assert.match(panel(page(text, {})), new RegExp(`${loose.length} lines? of the map (is|are) in no flow.*data-specs-go="flow=in\\+no\\+flow"`));
  }
});

test('a line that goes back in another flow gives no arrowhead, until it is the shown line', () => {
  const text = mapOf([flowOf('Order', [1]), flowOf('Back', [2])], [part('Cart', 'place: middle', 'to Store: an order [1]'), part('Store', 'place: middle', 'to Cart: it back [2]')]);
  assert.deepEqual(heads(page(text, {})), ['cart>store']);
  assert.deepEqual(heads(page(text, { line: 'store.cart' })), ['cart>store', 'store>cart']);
});

test('a shown line is drawn in the flow and stands out, also when it is in no flow', () => {
  const text = mapOf([flowOf('Order', [1])], [part('Cart', 'place: middle', 'to Store: kept [1]', 'to Desk: lost'), part('Store', 'place: middle'), part('Desk', 'place: middle')]);
  const html = page(text, { line: 'cart.desk' });
  assert.deepEqual(roads(html).map(([ends, cls]) => [ends.split(' ').sort().join(' '), cls]).sort(), [['cart desk', 'd-strong'], ['cart store', 'd-calm']]);
  assert.match(viewOf(html), /<p class="muted s-kind">Line<\/p>/);
  assert.equal(roads(page(text, {})).length, 1);
});

test('the lines in no flow asked for on a map that has none give the first flow', () => {
  const text = mapOf([flowOf('Order', [1])], [part('Cart', 'place: middle', 'to Store: kept [1]'), part('Store', 'place: middle')]);
  assert.match(panel(page(text, { flow: 'in no flow' })), /Order, step by step/);
});

test('a line with a step that does not exist is in no flow', () => {
  const text = mapOf([flowOf('Order', [1])], [part('Cart', 'place: middle', 'to Store: lost [9]'), part('Store', 'place: middle')]);
  assert.deepEqual(roads(page(text, {})), []);
  assert.equal(roads(page(text, { flow: 'in no flow' })).length, 1);
  assert.match(panel(page(text, {})), /1 line of the map is in no flow/);
});

const note = (html, name) => [...block(html, name).matchAll(/<i><span class="visually-hidden">Step <\/span>(\d+)<\/i> ([^<]*)</g)].map((m) => `${m[1]} ${m[2]}`);

test('a step stands at the part that does it: on a steps line, on two of them, by a line only, and nowhere', () => {
  const text = mapOf([flowOf('Order', [1, 2, 3, 4])], [
    part('Cart', 'place: middle', 'steps: 1, 2'), part('Till', 'place: middle', 'steps: 2'),
    part('Desk', 'place: middle', 'from Cart: a slip [1]', 'from Cart: a note [3]'),
  ]);
  const html = page(text, {});
  assert.deepEqual(note(html, 'Cart'), ['1 Do 1.', '2 Do 2.']);
  assert.deepEqual(note(html, 'Till'), ['2 Do 2.']);
  // Step 1 is on a steps line, so the part that gets its line does not get it too.
  assert.deepEqual(note(html, 'Desk'), ['3 Do 3.']);
  assert.doesNotMatch(drawing(html), /Do 4/);
  assert.match(panel(html), /Do 4\..*The map names no part for this step/s);
});

test('at a part that holds others the step is on the edge of its frame', () => {
  const text = mapOf([flowOf('Order', [1])], [part('Shop', 'place: middle', 'steps: 1'), part('Cart', 'place: in Shop'), part('Till', 'place: in Shop'), part('Desk', 'place: in Shop')]);
  assert.match(drawing(page(text, {})), /<button class="d-name[^>]*><strong>Shop<\/strong>.*?<span class="d-edge"> <span class="d-st">/s);
});

test('a block with more steps than fit says how many and no names, and the panel names all; with as many as fit it names all', () => {
  const ids = Array.from({ length: 10 }, (_, i) => i + 1);
  const at = (n) => page(mapOf([flowOf('Order', ids.slice(0, n))], [part('Cart', 'place: middle', `steps: ${ids.slice(0, n).join(', ')}`)]), {});
  assert.match(block(at(10), 'Cart'), /class="d-about d-note">10 steps, named in the list</);
  assert.doesNotMatch(block(at(10), 'Cart'), /Do \d/);
  for (const id of ids) assert.match(panel(at(10)), new RegExp(`>Do ${id}\\.</button>`));
  assert.deepEqual(note(at(2), 'Cart'), ['1 Do 1.', '2 Do 2.']);
  // Long names that the two measures of a block do not agree on: it says how many, and is never empty.
  const long = page(mapOf(['# Order\n1. **Pick the book from the shelf and scan.** Text.\n'], [part('The library desk downstairs', 'place: middle', 'steps: 1')]), {});
  assert.match(block(long, 'The library desk downstairs'), /class="d-about d-note">(<span aria-hidden="true">)?(1 step|<span class="d-st">)/);
});

test('only the lines of the flow are drawn, the parts that take part stand out and the others are calm', () => {
  const text = mapOf([flowOf('Order', [1]), flowOf('Back', [2])], [
    part('Cart', 'place: middle', 'to Till: a [1]', 'to Desk: b [2]'), part('Till', 'place: middle'), part('Desk', 'place: middle'),
  ]);
  assert.deepEqual(roads(page(text, {})), [['cart till', '']]);
  assert.match(drawing(page(text, {})), /d-near" type="button" id="part-till"/);
  assert.match(drawing(page(text, {})), /d-calm" type="button" id="part-desk"/);
  assert.deepEqual(roads(page(text, { flow: 'back' })), [['cart desk', '']]);
  assert.match(panel(page(text, {})), /<h4>Other flows<\/h4>.*data-specs-flow="back" data-focus="flow-title">Back</);
});

test('with a part marked its steps are said above and filled in the list, and only its lines of the flow are thicker', () => {
  const text = mapOf([flowOf('Order', [1, 2, 3])], [
    part('Cart', 'place: middle', 'steps: 1, 3', 'to Till: a [1]', 'to Desk: gone'), part('Till', 'place: middle', 'steps: 2', 'to Desk: c [2]'), part('Desk', 'place: middle'),
  ]);
  const html = page(text, { mark: 'cart' });
  assert.match(viewOf(html), /<strong>Order<\/strong> <span class="muted">Cart does steps 1 and 3</);
  assert.match(drawing(html), /d-chosen" type="button" id="part-cart"/);
  // Its line that is in no flow is not drawn, and a line between two others is plain.
  assert.deepEqual(roads(html).sort(), [['cart till', 'd-strong'], ['desk till', '']]);
  assert.equal(panel(html).match(/<li class="wl-mine">/g).length, 2);
  assert.match(panel(html), /Step 1 of 3, done by Cart: /);
  assert.doesNotMatch(viewOf(html), /s-panel/);
  assert.match(viewOf(page(text, { mark: 'desk' })), /Desk does no step in this flow/);
});

test('the list has every step with its number, name, text and part, and a step puts that part in the middle at that step', () => {
  const text = mapOf([flowOf('Order', [1, 2])], [part('Cart', 'place: middle', 'steps: 1'), part('Till', 'place: middle', 'steps: 2')]);
  const list = panel(page(text, {}));
  assert.match(list, /<span class="visually-hidden">Step 2 of 2: <\/span><strong><button type="button" class="d-link" id="step-flow-1" data-specs-go="part=till&amp;view=when&amp;flow=order&amp;step=do-2" data-focus="chosen-step">Do 2\.<\/button><\/strong> <span class="muted">Text of 2\.<\/span>/);
});

test('a map without flows says "Not known", why, and that the other views have lines', () => {
  const text = '# Parts\n\n## Cart\nx\n- place: middle\n- to Store: the order\n\n## Store\ny\n- place: middle\n';
  const list = panel(page(text, {}));
  assert.match(list, /Not known.*The map names no flows.*The other views do have lines\..*1 line of the map is in no flow/s);
  assert.doesNotMatch(viewOf(page(text, {})), /d-calm/);
});

test('names and texts of the map are escaped', () => {
  const sharp = mapOf(['# <u>Order</u>\n1. **<i>one</i>** <b>x</b>.\n', flowOf('Re<turn', [2])], [part('A<b', 'place: middle', 'steps: 1', 'to C<d: <s>y</s> [1]', 'to C<d: <em>z</em>'), part('C<d', 'place: middle')]);
  for (const at of [{}, { mark: 'a-b' }, { flow: 'in no flow' }]) {
    assert.doesNotMatch(panel(page(sharp, at)), /A<b|C<d|<u>|<i>one|<b>x|<s>y|<em>z|Re<turn/);
    assert.doesNotMatch(/<div class="s-head">.*?<\/div>/s.exec(page(sharp, at))[0], /<u>|A<b/);
  }
});

test('where a button lands: a marked part keeps the view it asks for, a shown line keeps the view', () => {
  assert.deepEqual(moved({ view: 'when', part: 'cart' }, { view: 'when', mark: 'cart', flow: 'order' }), { view: 'when', mark: 'cart', flow: 'order', part: undefined, line: undefined, step: undefined });
  assert.equal(moved({ view: 'io', part: 'cart' }, { mark: 'cart' }).view, 'made');
  // "Show" keeps you where you are.
  assert.equal(moved({ view: 'when', mark: 'cart' }, { line: 'a.b' }).view, 'when');
  assert.equal(moved({ view: 'when', mark: 'cart' }, { line: 'a.b' }).mark, undefined);
  const map = parseMap(mapOf([flowOf('Order', [1])], [part('Cart', 'place: middle', 'to Store: lost'), part('Store', 'place: middle')]));
  assert.equal(choiceIn(map, { view: 'when', flow: 'in no flow' }).flow, -1);
  assert.equal(choiceIn(map, { view: 'when', flow: 'order' }).flow, 0);
});

test('in the drawing every part has the place it has in "What is it made of?", in every flow and with a part marked', () => {
  const spots = (html) => [...drawing(html).matchAll(/id="(part-[^"]*)"[^>]*? style="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`);
  for (const text of [busyText, largeText]) {
    const map = parseMap(text);
    const made = spots(page(text, { view: 'made' }));
    assert.ok(made.length >= map.parts.length);
    for (const flow of map.flows) assert.deepEqual(spots(page(text, { flow: flowKey(map, flow), mark: map.parts[0].slug })), made, flow.title);
    assert.deepEqual(spots(page(text, { flow: 'in no flow' })), made);
  }
});

test('with a group in the drawing one flow keeps each of its lines on its own, plain, and a number counts the lines of this flow only', () => {
  const text = mapOf([flowOf('Order', [1]), flowOf('Back', [2])], [
    part('Shop', 'place: middle'), part('Cart', 'place: in Shop', 'to Bank: an order [1]'), part('Till', 'place: in Shop', 'to Bank: a sum [1]'),
    part('Bank', 'place: middle', 'to Post: a slip [1]', 'to Cart: it back [2]'),
    part('Post', 'place: middle', 'to Bank: a stamp [2]'), part('Desk', 'place: middle', 'to Store: a note [1]', 'to Store: a form [1]'), part('Store', 'place: middle'),
  ]);
  const numbers = (at) => [...drawing(page(text, at)).matchAll(/<li class="([^"]*)"[^>]*><span aria-hidden="true">(\d+)<\/span>/g)].map((m) => [m[1], Number(m[2])]);
  const html = page(text, {});
  assert.deepEqual(roads(html).map(([ends, cls]) => [ends, cls]).sort(), [['Bank Cart', ''], ['Bank Post', ''], ['Bank Till', ''], ['Desk Store', '']].map(([e, c]) => [e.toLowerCase(), c]));
  assert.deepEqual(heads(html), ['bank>post', 'cart>bank', 'desk>store', 'till>bank']);
  // Cart and Bank, and Bank and Post, have two lines on the map and one in this flow: no number.
  assert.deepEqual(numbers({}), [['', 2]]);
  assert.deepEqual(numbers({ flow: 'back' }), []);
});

test('under the drawing every line of the map stands in words', () => {
  assert.match(viewOf(page(busyText, {})), /<div class="s-under"><details class="rest d-words"/);
});
