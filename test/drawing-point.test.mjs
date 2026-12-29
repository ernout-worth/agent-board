// Pointing on the drawing of Specs: only the lines of that part show on their own, and only classes change. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { draw } from '../public/drawing.js';
import { pointAt } from '../public/drawing-point.js';
import { parseMap } from '../public/map.js';
import { linesOf, setOf } from '../public/specs-panel.js';
import { specsHtml } from '../public/specs.js';
import { linesLook } from '../public/specs-views.js';

const BUSY = readFileSync(new URL('./busy-map.md', import.meta.url), 'utf8');
const MAP = parseMap(BUSY);
const ui = { ic: () => '', href: (r) => `#/${r.project}`, say: (t) => t, folds: {}, requests: [] };
const page = (at) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text: BUSY, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at });

/** Just enough of the drawing as elements: the blocks, the lines, the numbers and the line above, as the page writes them. */
function fake(html) {
  const element = (name, attrs, children = []) => {
    const at = new Map([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const list = () => (at.get('class') ?? '').split(' ').filter(Boolean);
    return {
      localName: name, children,
      dataset: Object.fromEntries([...at].filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase()), v])),
      getAttribute: (k) => at.get(k) ?? null,
      setAttribute: (k, v) => at.set(k, v),
      classList: {
        remove: (...gone) => at.set('class', list().filter((c) => !gone.includes(c)).join(' ')),
        add: (c) => at.set('class', [...list(), c].join(' ')),
        contains: (c) => list().includes(c),
      },
    };
  };
  const drawing = /<div class="d-draw".*?<\/div><\/div>/s.exec(html)[0];
  const buttons = [...drawing.matchAll(/<button ([^>]*)>/g)].map((m) => element('button', m[1]));
  const lines = [
    ...[...drawing.matchAll(/<g ([^>]*)>(.*?)<\/g>/gs)].map((m) => element('g', m[1], [...m[2].matchAll(/<path ([^>]*)\/>/g)].map((p) => element('path', p[1])))),
    ...[...drawing.matchAll(/<li ([^>]*data-else[^>]*)>/g)].map((m) => element('li', m[1])),
  ];
  const says = { textContent: '' };
  const draw = { querySelectorAll: (s) => (s === '[data-choose-part]' ? buttons : lines), closest: () => ({ querySelector: () => says }) };
  for (const b of buttons) b.closest = () => draw;
  const classes = () => ({
    parts: Object.fromEntries(buttons.map((b) => [b.dataset.choosePart, (b.getAttribute('class').match(/d-(chosen|near|calm)/) ?? [''])[0]])),
    lines: lines.filter((l) => l.localName === 'g').map((g) => [g.children[0].getAttribute('data-ends'), (g.children[0].getAttribute('class').match(/d-(strong|calm|off)/) ?? [''])[0]]),
    numbers: lines.filter((l) => l.localName === 'li').map((li) => (li.getAttribute('class').match(/d-(strong|calm|off)/) ?? [''])[0]),
  });
  return { button: (slug) => buttons.find((b) => b.dataset.choosePart === slug), classes, says };
}

const sorted = (classes) => ({ ...classes, lines: [...classes.lines].sort() });
const strong = (classes) => classes.lines.filter(([, cls]) => cls === 'd-strong').map(([ends]) => ends).sort();
/** The pairs of parts with a line that is of this part, or of a part in it. */
const ownPairs = (slug) => {
  const set = setOf(MAP, slug);
  return [...new Set(MAP.links.filter((l) => set.has(l.from) || set.has(l.to)).map((l) => [l.from, l.to].sort().join(' ')))].sort();
};

test('for every part and group, pointing and marking show exactly its own lines, each on its own', () => {
  const rest = fake(page({}));
  for (const p of MAP.parts) {
    const pointed = fake(page({}));
    const back = pointAt(pointed.button(p.slug));
    const marked = fake(page({ mark: p.slug })).classes();
    assert.deepEqual(strong(pointed.classes()), ownPairs(p.slug), p.name);
    // Both look the same: what is pointed at is the marked part. A marked page only draws its strong lines last.
    assert.deepEqual(sorted(pointed.classes()), sorted(marked), p.name);
    back();
    assert.deepEqual(pointed.classes(), rest.classes(), p.name);
    assert.equal(pointed.says.textContent, '');
  }
});

test('pointing at a part of a marked drawing goes away again, and leaves the mark', () => {
  const html = page({ mark: 'bank' });
  const pointed = fake(html);
  const back = pointAt(pointed.button('intake'));
  assert.deepEqual(strong(pointed.classes()), ownPairs('intake'));
  assert.equal(pointed.classes().parts.bank, 'd-calm');
  back();
  assert.deepEqual(pointed.classes(), fake(html).classes());
});

test('the lines that are not the part’s stay combined and faint, and an arrow of only its own lines goes', () => {
  const pointed = fake(page({}));
  pointAt(pointed.button('intake'));
  const look = new Map(pointed.classes().lines.filter(([, cls]) => cls !== 'd-strong').map(([ends, cls]) => [ends, cls]));
  assert.equal(look.get('back-office listings'), 'd-calm');
  assert.equal(look.get('back-office web-site'), 'd-calm');
  // Every line between the accounts and the back office is Intake's, or Payouts': one of the two stays behind.
  assert.equal(look.get('accounts back-office'), 'd-calm');
  const group = fake(page({}));
  pointAt(group.button('back-office'));
  assert.ok(group.classes().lines.some(([ends, cls]) => ends === 'back-office web-site' && cls === 'd-off'));
});

test('the line above the drawing says who the part talks to, and the status line keeps its words', () => {
  const html = page({});
  const pointed = fake(html);
  pointAt(pointed.button('intake'));
  const near = new Set(linesOf(MAP, 'intake').map((l) => l.near));
  assert.equal(pointed.says.textContent, `Intake talks to ${near.size} parts · click to put it in the middle`);
  pointAt(pointed.button('home-page'));
  assert.equal(pointed.says.textContent, 'Home page talks to 2 parts · click to put it in the middle');
  assert.match(html, /<p class="d-cap" role="status"><strong>The whole product<\/strong>/);
  assert.match(html, /<p class="d-point" aria-hidden="true"><\/p>/);
});

test('a group says how many lines are inside, and an arrow of more than one line its number, also in words', () => {
  const html = page({});
  assert.match(html, /<strong>Back office<\/strong><span class="d-inside">, 14 lines inside<\/span>/);
  assert.match(html, /<span aria-hidden="true">6<\/span><span class="visually-hidden">6 lines between Back office and Web site<\/span>/);
  assert.doesNotMatch(html, /<strong>Web site<\/strong><span class="d-inside">/);
  // The words under the drawing keep every line on its own.
  assert.equal(html.match(/data-show-line="/g).length, MAP.links.length);
});

test('the key explains the arrows of a frame, also when the map calls it a module', () => {
  const key = (text) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: {} });
  const shop = (...lines) => `# Parts\n\n## Shop\nSells.\n- place: middle, module\n\n## Till\nTills.\n${lines.map((l) => `- ${l}\n`).join('')}\n## Desk\nHelps.\n- place: middle\n- to Till: a\n- from Till: b\n`;
  assert.match(key(shop('place: in Shop')), /A frame around parts has one arrow to each neighbour.*A number on an arrow says how many lines/s);
  assert.doesNotMatch(key(shop('place: middle')), /A frame around parts|A number on an arrow/);
  // A frame around everything has no arrows of its own, and the numbers are still explained.
  const all = '# Parts\n\n## Shop\nSells.\n- place: middle, module\n\n## Till\nTills.\n- place: in Shop\n- to Cart: a\n- from Cart: b\n\n## Cart\nHolds.\n- place: in Shop\n';
  assert.doesNotMatch(key(all), /A frame around parts/);
  assert.match(key(all), /A number on an arrow/);
});

test('a view that does not show the whole product keeps its own lines, and pointing colours only those', () => {
  const places = draw(MAP, { name: 'x' });
  const mine = (road) => road.a === 'intake' || road.b === 'intake';
  const points = new Map([['calendar', { road: (r) => (r.a === 'calendar' || r.b === 'calendar' ? 'd-strong' : 'd-calm') }]]);
  const look = linesLook(places, { line: (road) => (mine(road) ? {} : null) }, null, points);
  const drawn = [...new Set([...places.arrows, ...places.roads])].filter((road) => look(road));
  assert.deepEqual(drawn, places.roads.filter(mine));
  assert.deepEqual(look(places.roads.find((r) => r.a === 'calendar' && r.b === 'intake')).data, { strong: 'calendar', gone: '', else: 'd-calm' });
});

const pageOf = (text) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: {} });

test('for every part and group, what a block says it talks to is as many as the line above says', () => {
  const blocks = [...page({}).matchAll(/<button [^>]*data-says="([^"]*)"[^>]*>(.*?)<\/button>/gs)];
  assert.equal(blocks.length, MAP.parts.length);
  for (const [, says, inside] of blocks) {
    const named = /<span class="d-talks">Talks to(?:: ([^<]*)| no other part)</.exec(inside)[1]?.split(', ').length ?? 0;
    assert.equal(named, Number(/ talks to (\d+) part/.exec(says)?.[1] ?? 0), says);
  }
});

test('the number of lines above the drawing is what the numbers in the drawing add up to', () => {
  const added = (html) => {
    const numbers = [...html.matchAll(/<li class=""[^>]*><span aria-hidden="true">(\d+)</g)].map((m) => Number(m[1]));
    const inside = [...html.matchAll(/<span class="d-inside">, (\d+) line/g)].map((m) => Number(m[1]));
    // An arrow at rest that carries no number is one.
    const bare = (html.match(/class="d-road "/g) ?? []).length - numbers.length;
    return [...numbers, ...inside].reduce((sum, n) => sum + n, bare);
  };
  const said = (html) => Number(/ and the (\d+) lines between them/.exec(html)[1]);
  assert.equal(said(page({})), 34);
  assert.equal(added(page({})), 34);
  // Two lines between two parts that are in no group are one arrow with its number, and count as two.
  const loose = pageOf('# Parts\n\n## Shop\nSells.\n- place: middle\n\n## Cart\nHolds.\n- place: in Shop\n- to Desk: a\n\n## Desk\nHelps.\n- place: middle\n- to Stock: b\n- from Stock: c\n\n## Stock\nKeeps.\n- place: middle\n');
  assert.equal(said(loose), 3);
  assert.equal(added(loose), 3);
});

test('a number of a line that only shows when pointed at or marked comes and goes with it', () => {
  const text = '# Parts\n\n## Office\nWorks.\n- place: middle\n\n## Post\nSends.\n- place: in Office\n- to Mail: a\n- from Mail: b\n\n## Mail\nSorts.\n- place: in Office\n\n## Desk\nHelps.\n- place: middle\n';
  const numbers = (html) => [...html.matchAll(/<li class="([^"]*)"[^>]*><span aria-hidden="true">2<\/span><span class="visually-hidden">2 lines between (?:Mail and Post|Post and Mail)</g)].map((m) => m[1]);
  assert.deepEqual(numbers(pageOf(text)), ['d-off']);
  const marked = specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { mark: 'post' } });
  assert.deepEqual(numbers(marked), ['d-strong']);
});
