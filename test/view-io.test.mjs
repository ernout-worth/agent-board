// "What goes in and out?" of one part and of the whole product. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { draw } from '../public/drawing.js';
import { inReading } from '../public/drawing-view.js';
import { modulesOf } from '../public/map.js';
import { linesOf, stepOf } from '../public/specs-panel.js';
import { specsHtml } from '../public/specs.js';
import { sidesOfPart, sidesOfProduct } from '../public/view-io.js';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const MAPS = { busy: read('./busy-map.md'), large: read('./large-map.md') };
const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (...parts) => `# When someone orders\n1. **Fill.** A pick goes in.\n2. **Pay.** The money moves.\n\n# Parts\n\n${parts.join('\n')}`;
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}${r.query ? `?${new URLSearchParams(r.query)}` : ''}`, say: (t) => t, folds: {}, requests: [] };
const page = (text, at) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { view: 'io', ...at } });
const side = (html, key) => new RegExp(`<section class="io-side io-${key}".*?</section>`, 's').exec(html)[0];
const blocks = (html) => html.split('<li class="io-block').slice(1);
const words = (html) => html.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const order = (map) => inReading(draw(map, { name: 'X' }));

test('for every part and group, both sides together hold exactly its lines, each on the right side with its text and step', () => {
  for (const [name, text] of Object.entries(MAPS)) {
    const map = parseMap(text);
    for (const p of map.parts) {
      const lines = linesOf(map, p.slug);
      const sides = sidesOfPart(map, p.slug, order(map));
      const of = (blocksOf) => blocksOf.flatMap((b) => b.lines.map((l) => map.links.indexOf(l.link))).sort();
      const want = (gives) => lines.filter((l) => l.gives === gives).map((l) => map.links.indexOf(l.link)).sort();
      assert.deepEqual([of(sides.goesIn), of(sides.goesOut)], [want(true), want(false)], `${name} ${p.name}`);
      // Both sides follow the order of the drawing.
      for (const some of [sides.goesIn, sides.goesOut]) assert.deepEqual(some.map((b) => b.near), order(map).filter((s) => some.some((b) => b.near === s)), `${name} ${p.name}`);
      const html = page(text, { part: p.slug });
      for (const [key, gives] of [['in', true], ['out', false]]) {
        const said = side(html, key);
        const mine = lines.filter((l) => l.gives === gives);
        assert.equal(blocks(said).length, new Set(mine.map((l) => l.near)).size, `${name} ${p.name} ${key}`);
        for (const l of mine) {
          assert.ok(words(said).includes(l.link.text), `${name} ${p.name} ${key}: ${l.link.text}`);
          const at = l.link.step && stepOf(map, l.link.step);
          if (at) assert.ok(words(said).includes(`${at.flow.title}, ${at.words.toLowerCase()}: ${at.step.title}`), `${name} ${p.name} ${key}: the step of ${l.link.text}`);
        }
      }
    }
  }
});

test('a part that gives and gets is on both sides and says so', () => {
  const text = mapOf(part('Till', 'place: middle', 'to Bank: the amount [2]', 'to Cart: a receipt'), part('Bank', 'place: right, outside', 'to Till: paid or not'), part('Cart', 'place: middle'));
  const html = page(text, { part: 'till' });
  const bank = (key) => blocks(side(html, key)).find((b) => b.includes('>Bank<'));
  assert.match(bank('in'), /paid or not.*Both ways: it is under “Goes out” too/s);
  assert.match(bank('out'), /the amount.*Both ways: it is under “Goes in” too/s);
  assert.doesNotMatch(blocks(side(html, 'out')).find((b) => b.includes('>Cart<')), /Both ways/);
});

test('for the whole product, both sides and the lines between two outside parts are all the lines of outside', () => {
  for (const [name, text] of Object.entries(MAPS)) {
    const map = parseMap(text);
    const outside = new Set(map.parts.filter((p) => p.outside).map((p) => p.slug));
    const { goesIn, goesOut, apart } = sidesOfProduct(map, order(map));
    const all = [...goesIn, ...goesOut].flatMap((b) => b.lines.map((l) => l.link)).concat(apart);
    const want = map.links.filter((l) => outside.has(l.from) || outside.has(l.to));
    assert.deepEqual(all.map((l) => map.links.indexOf(l)).sort(), want.map((l) => map.links.indexOf(l)).sort(), name);
    const html = page(text, {});
    for (const l of want) assert.ok(words(html).includes(l.text), `${name}: ${l.text}`);
  }
  const two = mapOf(part('Buyer', 'place: left, outside', 'to Bank: a question'), part('Bank', 'place: right, outside'), part('Till', 'place: middle', 'to Bank: the amount'));
  assert.match(page(two, {}), /<h3>Between two outside \(1\)<\/h3>.*>Buyer<.*>Bank<.*a question/s);
  assert.doesNotMatch(side(page(two, {}), 'in') + side(page(two, {}), 'out'), /a question/);
});

test('a group names the part in it on each line, and counts the lines between its parts', () => {
  const text = mapOf(part('Shop', 'place: middle'), part('Cart', 'place: in Shop', 'to Till: the picks', 'to Desk: a slip', 'to Bank: the amount'),
    part('Till', 'place: in Shop', 'to Desk: a note'), part('Desk', 'place: in Shop'), part('Bank', 'place: right, outside', 'to Till: paid or not'));
  const html = page(text, { part: 'shop' });
  assert.match(words(side(html, 'out')), /from Cart : the amount/);
  assert.match(words(side(html, 'in')), /to Till : paid or not/);
  assert.doesNotMatch(side(html, 'in') + side(html, 'out'), /the picks|a slip|a note/);
  assert.match(words(html), /The parts in it Cart Till Desk 3 lines between them\./);
  // Its heading stands next to "Goes in" and "Goes out", not under one of them.
  assert.match(html, /<h3>The parts in it<\/h3>/);
  // A part that is no group names no part on its own lines.
  assert.doesNotMatch(words(side(page(text, { part: 'till' }), 'in')), /to Till/);
});

test('nothing in, nothing out, nobody outside and nothing said about it each have their own words', () => {
  const text = mapOf(part('Lonely', 'place: middle'), part('Till', 'place: middle', 'does: Counts', 'never: Guess'));
  const html = page(text, { part: 'lonely' });
  assert.match(side(html, 'in'), /The map names nothing that goes into Lonely\./);
  assert.match(side(html, 'out'), /The map names nothing that comes out of Lonely\./);
  assert.match(html, /The map does not say what it does and never does\./);
  assert.match(words(page(text, { part: 'till' })), /Counts .*Never: Guess/);
  assert.doesNotMatch(page(text, { part: 'till' }), /does not say what it does/);
  assert.match(page(text, {}), /The map names nobody and nothing outside the product yet\./);
});

test('names and texts of the map are escaped', () => {
  const text = mapOf(part('A<b', 'place: middle', 'does: <u>x</u>', 'to Sto<re: <i>one</i> [1]', 'to Bank: two'), part('Sto<re', 'place: middle'), part('Bank', 'place: right, outside'));
  for (const at of [{ part: 'a-b' }, {}]) {
    const html = page(text, at);
    assert.doesNotMatch(html.slice(html.indexOf('v-view')), /A<b|Sto<re|<i>one|<u>x/, JSON.stringify(at));
  }
  assert.equal(modulesOf(parseMap(text)).length, 0);
});

test('the whole product in the middle says how many lines run between its own parts, and in which view they are', () => {
  const middle = (text) => /<div class="io-mid">.*?<\/div>/s.exec(page(text, {}))[0];
  const bank = part('Bank', 'place: right, outside', 'to Till: paid or not');
  const two = middle(mapOf(part('Shop', 'place: middle'), part('Till', 'place: in Shop', 'to Cart: a', 'from Cart: b', 'to Bank: the amount'), part('Cart', 'place: middle'), bank));
  assert.match(words(two), /The whole product\. 2 lines between its own parts are in What is it made of\?/);
  assert.match(two, /<button type="button" class="d-link" data-specs-view="made" data-focus="view-made">What is it made of\?<\/button>/);
  assert.match(words(middle(mapOf(part('Till', 'place: middle', 'to Cart: a'), part('Cart', 'place: middle'), bank))), /1 line between its own parts is in/);
  assert.match(words(middle(mapOf(part('Till', 'place: middle'), bank))), /No lines run between its own parts\./);
  // The same number as above the drawing of that view.
  for (const text of Object.values(MAPS)) {
    const [, there] = /and the (\d+) lines between them/.exec(page(text, { view: 'made' }));
    assert.ok(words(middle(text)).includes(`${there} lines between its own parts are in`), there);
  }
});
