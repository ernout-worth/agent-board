// The calm drawing of Specs: a group has one arrow to each neighbour. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { draw, insideWords } from '../public/drawing.js';
import { parseMap } from '../public/map.js';
import { demoProject } from './demo.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const BUSY = parseMap(read('./busy-map.md'));
const MAPS = [BUSY, parseMap(read('./large-map.md')), parseMap((await demoProject().github()).map.text)];

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (...parts) => parseMap(`# Parts\n\n${parts.join('\n')}`);

const holderOf = (map, part) => map.parts.find((p) => !p.outside && !part.outside && p.slug === part.parent);
const kidsOf = (map, holder) => map.parts.filter((p) => !p.outside && holderOf(map, p) === holder);

/** The groups around everything: they count as the frame of the product. */
function aroundAll(map) {
  const around = new Set();
  let top = kidsOf(map);
  while (top.length === 1 && kidsOf(map, top[0]).length) {
    around.add(top[0].slug);
    top = kidsOf(map, top[0]);
  }
  return around;
}

/** The outer part a part stands in, or itself: what an arrow ends on. A group around everything is not one. */
function unitOf(map, slug) {
  const around = aroundAll(map);
  let at = map.parts.find((p) => p.slug === slug);
  while (holderOf(map, at) && !around.has(holderOf(map, at).slug)) at = holderOf(map, at);
  return at.slug;
}

test('the busy map shows at most 15 arrows inside the product at rest', () => {
  assert.deepEqual([BUSY.parts.length, BUSY.links.length, BUSY.parts.filter((p) => p.parent === 'back-office').length], [28, 50, 12]);
  const d = draw(BUSY);
  const outside = new Set(BUSY.parts.filter((p) => p.outside).map((p) => p.slug));
  const inProduct = d.arrows.filter((a) => !outside.has(a.a) && !outside.has(a.b));
  assert.ok(d.roads.filter((r) => !outside.has(r.a) && !outside.has(r.b)).length > 30);
  assert.ok(inProduct.length <= 15, `${inProduct.length} arrows`);
});

// Invented maps by the hundred, always the same ones: groups, also in groups, and lines between any two.
function inventedMaps(count) {
  let seed = 7;
  const next = (below) => (seed = (seed * 48271) % 2147483647) % below;
  return Array.from({ length: count }, () => {
    const parts = 4 + next(14);
    const outside = next(3);
    return mapOf(...Array.from({ length: parts }, (_, i) => {
      const holder = i > outside && next(3) ? outside + next(i - outside) : null;
      const place = i < outside ? `${next(2) ? 'left' : 'right'}, outside` : holder === null ? 'middle' : `middle, in P${holder}`;
      return part(`P${i}`, `place: ${place}`, ...Array.from({ length: next(4) }, () => `to P${next(parts)}: x`));
    }));
  });
}
const ALL = [...MAPS, ...inventedMaps(300)];

test('every line of the map is in exactly one arrow or counted inside its group, and the numbers add up', () => {
  // The invented maps hold groups in groups, and more than one line between the same two parts of one group.
  for (const map of ALL) {
    const d = draw(map);
    const within = (link) => d.frames.has(unitOf(map, link.from)) && !aroundAll(map).has(unitOf(map, link.from)) && unitOf(map, link.from) === unitOf(map, link.to);
    for (const link of map.links) assert.equal(d.arrows.filter((a) => a.links.includes(link)).length, within(link) ? 0 : 1, `${link.from} -> ${link.to}`);
    for (const arrow of d.arrows) for (const link of arrow.links) assert.deepEqual([unitOf(map, link.from), unitOf(map, link.to)].sort(), [unitOf(map, arrow.a), unitOf(map, arrow.b)].sort());
    const inside = [...d.inside.values()].reduce((sum, n) => sum + n, 0);
    assert.equal(d.arrows.reduce((sum, a) => sum + a.links.length, 0) + inside, map.links.length);
    for (const [slug, n] of d.inside) assert.equal(n, map.links.filter((l) => within(l) && unitOf(map, l.from) === slug).length, slug);
  }
  assert.deepEqual([...draw(BUSY).inside], [['back-office', 14]]);
  assert.deepEqual([insideWords(1), insideWords(14)], ['1 line inside', '14 lines inside']);
});

test('in a group within a group the outer one counts', () => {
  const map = mapOf(part('Shop', 'place: middle'), part('Web', 'place: middle, in Shop'), part('Page', 'place: in Web', 'to Till: x', 'to Desk: y'), part('Till', 'place: in Shop'), part('Desk', 'place: middle'));
  const d = draw(map);
  assert.deepEqual(d.arrows.map((a) => [a.a, a.b]), [['desk', 'shop']]);
  assert.deepEqual([...d.inside], [['shop', 1]]);
});

test('an arrow has a head where at least one of its lines arrives', () => {
  const group = [part('Shop', 'place: middle'), part('Cart', 'place: in Shop'), part('Till', 'place: in Shop')];
  const heads = (...lines) => {
    const [arrow, ...more] = draw(mapOf(...group, part('Desk', 'place: middle', ...lines))).arrows;
    assert.equal(more.length, 0);
    return { [arrow.a]: arrow.atA, [arrow.b]: arrow.atB };
  };
  assert.deepEqual(heads('to Cart: x', 'to Till: y'), { desk: false, shop: true });
  assert.deepEqual(heads('from Cart: x', 'from Till: y'), { desk: true, shop: false });
  assert.deepEqual(heads('to Cart: x', 'from Till: y'), { desk: true, shop: true });
});

test('a map without groups is drawn at rest as it was', () => {
  const map = mapOf(part('Buyer', 'place: left, outside', 'to Shop: a', 'to Till: b'), part('Shop', 'place: middle', 'to Till: c', 'from Till: d', 'to Stock: e'), part('Till', 'place: middle', 'to Bank: f'), part('Stock', 'place: middle', 'to Stock: g'), part('Bank', 'place: right, outside'));
  const d = draw(map, { name: 'x' });
  assert.deepEqual(d.arrows, d.roads);
  assert.ok(d.arrows.every((a, i) => a === d.roads[i] && !a.count));
  assert.equal(d.inside.size, 0);
  // As draw() gave it before there were arrows.
  assert.deepEqual([d.width, d.height], [840, 275]);
  assert.deepEqual(d.roads.map((r) => `${r.a} ${r.b} ${r.points.join(' ')}`), [
    'buyer shop 176,84 229,84',
    'buyer till 88,38 88,30 523,30 523,38',
    'shop till 405,84 435,84',
    'shop stock 317,130 317,158',
    'bank till 664,84 611,84',
    'stock stock 405,204 420,204 420,258 317,258 317,250',
  ]);
});

test('no arrow runs through the group it ends on', () => {
  for (const [i, map] of ALL.entries()) {
    const d = draw(map);
    for (const arrow of d.arrows.filter((a) => a.group)) {
      for (const r of [d.frames.get(arrow.a), d.frames.get(arrow.b)].filter(Boolean)) {
        for (const [k, [x2, y2]] of arrow.points.slice(1).entries()) {
          const [x1, y1] = arrow.points[k];
          // The channels around what a frame holds lie outside its own margin.
          const through = Math.max(x1, x2) > r.x + 1 && Math.min(x1, x2) < r.x + r.w - 1 && Math.max(y1, y2) > r.y + 1 && Math.min(y1, y2) < r.y + r.h - 1;
          assert.ok(!through, `map ${i}: ${arrow.a}-${arrow.b}`);
        }
      }
    }
  }
});

test('a number stands on its arrow, on no block, name or other number', () => {
  const meets = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  let numbers = 0;
  for (const [i, map] of ALL.entries()) {
    const d = draw(map, { name: 'x' });
    const names = [...d.boxes.values(), ...[...d.frames.values(), d.product].map((r) => ({ x: r.x + 8, y: r.y + 3, w: r.w - 16, h: r.head - 3 }))];
    const taken = [];
    for (const arrow of d.arrows) {
      assert.equal(Boolean(arrow.count), d.frames.size > 0 && arrow.links.length > 1, `map ${i}: ${arrow.a}-${arrow.b}`);
      if (!arrow.count) continue;
      numbers++;
      const [x, y] = arrow.count;
      const wide = 8 + 8 * String(arrow.links.length).length;
      const box = { x: x - wide / 2, y: y - 7, w: wide, h: 14 };
      assert.ok(arrow.points.slice(1).some(([x2, y2], k) => {
        const [x1, y1] = arrow.points[k];
        return x >= Math.min(x1, x2) - 0.2 && x <= Math.max(x1, x2) + 0.2 && y >= Math.min(y1, y2) - 0.2 && y <= Math.max(y1, y2) + 0.2;
      }), `map ${i}: ${arrow.a}-${arrow.b} is not on its arrow`);
      // A line from the frame around everything to a part in it runs through that frame's head, and is shorter than it:
      // there its number has no other place.
      const inHead = [arrow.a, arrow.b].some((slug) => aroundAll(map).has(slug));
      for (const other of [...(inHead ? [] : names), ...taken]) assert.ok(!meets(box, other), `map ${i}: the number of ${arrow.a}-${arrow.b} at ${x},${y}`);
      taken.push(box);
    }
  }
  assert.ok(numbers > 100);
});

test('the name of a group has room for how many lines are inside', () => {
  const head = (...lines) => draw(mapOf(part('Back office', 'place: middle'), part('Till', 'place: in Back office', ...lines), part('Desk', 'place: middle'))).frames.get('back-office').head;
  assert.ok(head('to Back office: x') > head('to Desk: x'));
});

test('a group around everything is the frame of the product: what it holds are the neighbours', () => {
  const inShop = (name, ...lines) => part(name, 'place: in Shop', ...lines);
  const shop = [part('Buyer', 'place: left, outside', 'to Shop: a'), part('Shop', 'place: middle'), inShop('Cart', 'to Till: b'), inShop('Till', 'to Cart: c', 'to Shop: d')];
  const d = draw(mapOf(...shop));
  assert.deepEqual([...d.inside], []);
  assert.equal(d.arrows.length, d.roads.length);
  // A group in it has one arrow to each neighbour, also when the group around all is in a group around all.
  const nested = mapOf(part('All', 'place: middle'), part('Shop', 'place: middle, in All'), part('Desk', 'place: middle, in Shop'), part('Office', 'place: middle, in Shop'),
    part('Post', 'place: in Office', 'to Desk: a'), part('Mail', 'place: in Office', 'to Desk: b', 'to Post: c', 'to Shop: d'));
  const n = draw(nested);
  assert.deepEqual([...n.inside], [['office', 1]]);
  assert.deepEqual(n.arrows.filter((a) => a.group).map((a) => [a.a, a.b, a.links.length]), [['desk', 'office', 2]]);
  assert.ok(n.arrows.some((a) => a.a === 'mail' && a.b === 'shop'));
  // The demo has one module that holds every part: its lines show at rest.
  const demo = draw(MAPS[2]);
  assert.equal(demo.inside.size, 0);
  assert.equal(demo.arrows.length, demo.roads.length);
});

test('in a drawing with a group every line of more than one has its number, also one shown only when pointed at', () => {
  const two = [part('Desk', 'place: middle', 'to Stock: a', 'from Stock: b'), part('Stock', 'place: middle')];
  const group = [part('Office', 'place: middle'), part('Post', 'place: in Office', 'to Mail: c', 'from Mail: d'), part('Mail', 'place: in Office')];
  assert.ok(draw(mapOf(...two)).roads.every((r) => !r.count));
  const d = draw(mapOf(...two, ...group));
  assert.ok(d.arrows.find((a) => a.a === 'desk').count, 'between two loose parts');
  assert.ok(d.roads.find((r) => r.a === 'mail').count, 'inside a group');
});
