// One part in the middle of Specs: its head, the switch, the steps in words, and that nothing of the old panel is
// lost. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { doerOf, linesOf, stepKey, stepsOf } from '../public/specs-panel.js';
import { specsHtml } from '../public/specs.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing. And then more.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const TEXT = `# When someone orders
1. **Fill.** A pick goes in.
2. **Pay.** The money moves.
3. **Wait.** Nothing moves.

# Parts

${[
  part('Shop', 'place: middle'),
  part('Cart', 'place: in Shop, module', 'runs: Web server', 'does: Keeps the pick', 'never: Lose it', 'to Till: the picks [1]'),
  part('Till', 'place: in Shop, module', 'steps: 2', 'to Bank: the amount [2]'),
  part('Bank', 'place: right, outside'),
].join('\n')}`;
const MAP = parseMap(TEXT);
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}${r.query ? `?${new URLSearchParams(r.query)}` : ''}`, say: (t) => t, folds: {}, requests: [] };
const d = (text) => ({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text, base: null } });
const page = (at, item = null, text = TEXT) => specsHtml(d(text), { project: 'x', view: 'specs' }, item, { ...ui, at });
const words = (html) => html.replace(/<span class="visually-hidden">(Step [^<]*)<\/span><span class="m-no" aria-hidden="true">\d+<\/span><span class="pw-title">/g, '$1').replace(/<span class="visually-hidden">(Step [^<]*)<\/span><span class="m-no" aria-hidden="true">\d+<\/span><div><button[^>]*>/g, '$1').replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const middle = (html) => /<section class="v-view.*?<\/section>(?=<\/div>\s*<p class="muted part-on)/s.exec(html)?.[0] ?? /<div class="pm">.*/s.exec(html)[0];

test('in the middle stand the way back, the kind, the name, what it is, its page and the drawing as a button', () => {
  const html = page({ part: 'cart' });
  assert.match(html, /data-specs-go="view=made&amp;mark=cart" data-focus="part-cart">← The whole product<\/button>.*data-choose-part="shop">Shop<\/button>.*<span aria-current="page">Cart<\/span><\/nav>/s);
  assert.match(html, /Module in Shop<\/p><h2 id="chosen-title" tabindex="-1">Cart<\/h2><p>The Cart does its thing\. And then more\.<\/p><p>Runs on: Web server<\/p>/);
  assert.match(html, /href="#\/x\/specs\/cart">Open the page of Cart<\/a>/);
  assert.match(html, /<button type="button" class="pm-mini" id="chosen-mini" data-specs-go="view=made&amp;mark=cart".*?<svg[^>]*role="img".*?<span>Show in the whole drawing<\/span><\/button>/s);
  // A button holds no paragraph or block of its own.
  assert.doesNotMatch(/<button type="button" class="pm-mini".*?<\/button>/s.exec(html)[0], /<(div|p)\b/);
  // The switch has only the views about one part, and the list Part names it.
  assert.deepEqual([...html.matchAll(/id="view-(\w+)" data-specs-view/g)].map((m) => m[1]), ['io', 'when', 'runs']);
  assert.match(html, /<option value="m:Cart" selected>/);
  assert.match(html, /<p class="visually-hidden" role="status" id="middle-says"><\/p>/);
  assert.doesNotMatch(html, /d-wrap|d-draw/);
  // A group and something outside stand in the middle too.
  assert.match(page({ part: 'shop' }), /Group<\/p><h2 id="chosen-title" tabindex="-1">Shop/);
  assert.match(page({ part: 'bank' }), /Outside<\/p><h2 id="chosen-title" tabindex="-1">Bank/);
});

test('a step is done by the part with it on its steps line, else by the one that gets its first line, else by none', () => {
  assert.equal(doerOf(MAP, '2').slug, 'till'); // on `steps:`
  assert.equal(doerOf(MAP, '1').slug, 'till'); // gets the line
  assert.equal(doerOf(MAP, '3'), null);
  // The `steps:` line wins over who gets the line.
  assert.equal(doerOf(parseMap(TEXT.replace('- does: Keeps the pick', '- does: Keeps the pick\n- steps: 1')), '1').slug, 'cart');
});

test('a step in words is a link to that part at that step, and plain text without one', () => {
  const html = page({ part: 'cart' });
  assert.match(html, /<button type="button" class="d-link io-at" id="step-out-0" data-specs-go="view=when&amp;part=till&amp;flow=when-someone-orders&amp;step=fill" data-focus="chosen-step">When someone orders, step 1 of 3: Fill\.<\/button>/);
  const own = page({}, 'till');
  assert.match(own, /<a href="#\/x\/specs\?view=when&amp;part=till&amp;flow=when-someone-orders&amp;step=pay" data-want-spot="chosen-step">Pay\.<\/a>/);
  const none = TEXT.replace('- steps: 2', '- steps: 2, 3');
  assert.match(page({}, 'till', none), /data-want-spot="chosen-step">Wait\./);
  // Without that line no part does the last step, so no page links to it.
  assert.doesNotMatch(page({}, 'till'), /data-want-spot="chosen-step">Wait\./);
});

test('two steps with one name are told apart in the address', () => {
  const twice = parseMap(TEXT.replace('3. **Wait.** Nothing moves.', '3. **Pay.** Again.'));
  assert.deepEqual(twice.flows[0].steps.map((s) => stepKey(twice.flows[0], s)), ['fill', 'pay', 'pay.1']);
});

test('every fact of the old panel is in the middle or on the page of the part', () => {
  for (const file of ['./busy-map.md', './large-map.md']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    const map = parseMap(text);
    for (const p of map.parts) {
      const said = words([page({ part: p.slug }, null, text), page({ view: 'when', part: p.slug }, null, text), page({}, p.slug, text)].join(' '));
      const facts = [p.name, ...p.does, ...p.never, ...map.parts.filter((x) => x.parent === p.slug).map((x) => x.name),
        ...(p.parent ? [map.parts.find((x) => x.slug === p.parent).name] : []),
        ...linesOf(map, p.slug).flatMap((l) => [l.link.text, map.parts.find((x) => x.slug === l.near).name]),
        ...map.flows.flatMap((f) => stepsOf(map, p.slug, f).flatMap(({ step, at }) => [f.title, `Step ${at + 1} of ${f.steps.length}: ${step.title}`]))];
      for (const fact of facts) assert.ok(said.toLowerCase().includes(fact.replace(/[`*]/g, '').toLowerCase()), `${file} ${p.name}: ${fact}`);
    }
  }
});

test('names and texts in the head and the flows are escaped', () => {
  const text = `# When <b>\n1. **<i>one</i>** a\n\n# Parts\n\n${part('A<b', 'place: middle', 'does: <u>x</u>', 'to Sto<re: y [1]')}\n${part('Sto<re', 'place: middle')}`;
  for (const view of ['io', 'when']) {
    const html = page({ view, part: 'a-b' }, null, text);
    assert.doesNotMatch(middle(html), /A<b|Sto<re|<i>one|<u>x|When <b>/, view);
  }
});

test('the small drawing gives the parts it talks to an edge of their own, and no part of itself', () => {
  const marks = (at, text) => Object.fromEntries([.../<span class="s-mini">.*?<\/svg>/s.exec(page(at, null, text))[0].matchAll(/<rect class="(?:s-block|d-frame) ([^"]*)" data-part="([^"]*)"/g)].map((m) => [m[2], m[1]]));
  assert.deepEqual(marks({ part: 'cart' }), { shop: 'd-calm', cart: 'd-chosen', till: 'd-near', bank: 'd-calm' });
  // Of a group: what its parts talk to outside it.
  assert.deepEqual(marks({ part: 'shop' }), { shop: 'd-chosen', cart: '', till: '', bank: 'd-near' });
  // Also when it has a line with one of them itself.
  assert.equal(marks({ part: 'shop' }, TEXT.replace('- place: middle', '- place: middle\n- to Cart: a note')).cart, '');
  assert.match(readFileSync(new URL('../public/drawing.css', import.meta.url), 'utf8'), /\.s-mini \.d-near \{ stroke: var\(--link\); stroke-width: 8; \}/);
});
