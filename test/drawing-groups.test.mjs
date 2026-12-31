// The calm drawing of Specs: a group has one arrow to each neighbour. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { drawingHtml } from '../public/drawing-view.js';
import { draw, insideWords, lineMeets } from '../public/drawing.js';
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

test('a number stands on its arrow, or next to it, and on no block, name, other number or arrow head', () => {
  const meets = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const heads = (d, arrow) => [arrow, ...d.arrows].flatMap((a) => [a.atA && [a.points[0], a.points[1]], a.atB && [a.points.at(-1), a.points.at(-2)]].filter(Boolean)).map(([[x, y], [fx, fy]]) => {
    const [bx, by] = [x + 7 * Math.sign(fx - x), y + 7 * Math.sign(fy - y)];
    return { x: Math.min(x, bx) - (x === bx ? 3 : 0), y: Math.min(y, by) - (y === by ? 3 : 0), w: Math.abs(x - bx) || 6, h: Math.abs(y - by) || 6 };
  });
  const numbers = { on: 0, beside: 0, aloud: 0 };
  for (const [i, map] of ALL.entries()) {
    const d = draw(map, { name: 'x' });
    const names = [...d.boxes.values(), ...[...d.frames.values(), d.product].map((r) => ({ x: r.x + 8, y: r.y + 3, w: r.w - 16, h: r.head - 3 }))];
    const taken = [];
    for (const arrow of d.arrows) {
      assert.equal(arrow.count !== undefined, d.frames.size > 0 && arrow.links.length > 1, `map ${i}: ${arrow.a}-${arrow.b}`);
      if (arrow.count === undefined) continue;
      if (!arrow.count) {
        numbers.aloud++;
        continue;
      }
      const [x, y] = arrow.count;
      const wide = 8 + 8 * String(arrow.links.length).length;
      const box = { x: x - wide / 2, y: y - 7, w: wide, h: 14 };
      const near = (by) => arrow.points.slice(1).some(([x2, y2], k) => {
        const [x1, y1] = arrow.points[k];
        return x >= Math.min(x1, x2) - by && x <= Math.max(x1, x2) + by && y >= Math.min(y1, y2) - by && y <= Math.max(y1, y2) + by;
      });
      const on = near(0.2);
      numbers[on ? 'on' : 'beside']++;
      assert.ok(on || near(wide / 2 + 6), `map ${i}: ${arrow.a}-${arrow.b} is not at its arrow`);
      // Next to its own arrow it is on no other: else it would be the number of that one.
      if (!on) for (const other of d.arrows) assert.ok(!other.points.slice(1).some(([x2, y2], k) => meets(box, { x: Math.min(other.points[k][0], x2), y: Math.min(other.points[k][1], y2), w: Math.abs(x2 - other.points[k][0]), h: Math.abs(y2 - other.points[k][1]) })), `map ${i}: ${arrow.a}-${arrow.b} stands at ${other.a}-${other.b}`);
      for (const other of [...names, ...taken, ...heads(d, arrow)]) assert.ok(!meets(box, other), `map ${i}: the number of ${arrow.a}-${arrow.b} at ${x},${y}`);
      taken.push(box);
    }
  }
  // Most have a place in sight; only a line with no room at all is left to the words.
  assert.ok(numbers.on > 100 && numbers.beside > 100 && numbers.aloud > 0 && numbers.aloud < numbers.on / 20, JSON.stringify(numbers));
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

const meetsPoint = (box, x, y) => x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h;

/** The drawing on the page, with `note` as what every part says. */
const onPage = (map, places, note, line = () => ({ cls: '' })) => drawingHtml(places, {
  name: 'x', line,
  part: (slug) => ({ kind: 'part', kindWords: 'part', id: slug, name: map.parts.find((p) => p.slug === slug).name, about: '', aboutText: '', talks: '', note }),
});

test('a number without a place is only read aloud', () => {
  const map = mapOf(part('Shop', 'place: middle'), part('Till', 'place: in Shop', 'to Desk: a', 'from Desk: b'), part('Desk', 'place: middle'));
  const places = draw(map);
  const [arrow] = places.arrows;
  assert.match(onPage(map, places), /<ul class="d-counts"><li class="" style="--x:[^"]*"><span aria-hidden="true">2<\/span><span class="visually-hidden">2 lines between Desk and Shop</);
  arrow.count = null;
  assert.match(onPage(map, places), /<ul class="d-counts"><li class=" d-aloud"><span class="visually-hidden">2 lines between Desk and Shop<\/span><\/li>/);
});

test('a drawing without a group says no numbers, also not aloud: two lines between the same two parts are one', () => {
  const map = mapOf(part('Desk', 'place: middle', 'to Stock: a', 'from Stock: b'), part('Stock', 'place: middle'));
  const places = draw(map);
  assert.deepEqual(places.roads.map((road) => road.links.length), [2]);
  assert.doesNotMatch(onPage(map, places), /d-counts|2 lines between/);
});

test('what a narrow frame says stands behind its name, on one more line where there is room for it, and else on the lower edge', () => {
  const map = mapOf(part('Orders desk', 'place: middle'), part('Till', 'place: in Orders desk'));
  const edge = (over, note) => {
    const places = draw(map);
    places.frames.set('orders-desk', { ...places.frames.get('orders-desk'), ...over });
    return /<span class="(d-edge[^"]*)"[^>]*> (?:<span aria-hidden="true">)?([^<]*)/.exec(onPage(map, places, note).split('</button>')[0])?.slice(1, 3) ?? null;
  };
  const notes = ['Two things wait', 'For you'];
  assert.deepEqual(edge({ w: 300, head: 22 }, notes), ['d-edge', 'Two things wait']);
  assert.deepEqual(edge({ w: 160, head: 38 }, notes), ['d-edge', 'Two things wait']);
  // Room for one more line, but the first form is longer than that line: the shorter one stands there.
  assert.deepEqual(edge({ w: 160, head: 38 }, ['Two things wait for you here', 'For you']), ['d-edge', 'For you']);
  assert.deepEqual(edge({ w: 160, head: 22 }, notes), ['d-edge d-low', 'For you']);
  // Wider than the frame: only read aloud.
  assert.equal(edge({ w: 110, head: 22 }, ['Two things wait here', 'Two things wait']), null);
});

test('what stands on the lower edge of a frame covers no line and no number that the view draws', () => {
  const map = mapOf(part('Orders and stock', 'place: middle'), part('Till', 'place: in Orders and stock'), part('Desk', 'place: middle', 'to Till: x'));
  const places = draw(map);
  const low = (line) => /class="d-edge d-low"/.test(onPage(map, places, ['Two things wait for you', 'Two things wait'], line));
  assert.equal(low(() => null), true);
  assert.equal(low(() => ({ cls: '' })), false);
  // A line that ends to the left of it, with its number to the right.
  const frame = places.frames.get('orders-and-stock');
  for (const road of [...places.roads, ...places.arrows]) road.points = [[frame.x + 10, frame.y + frame.h + 28], [frame.x + 10, frame.y + frame.h]];
  assert.equal(low(() => ({ cls: '' })), true);
  places.arrows[0].count = [frame.x + frame.w - 40, frame.y + frame.h + 14];
  assert.equal(low(() => ({ cls: '' })), false);
});

test('a line on its own keeps its number clear of the heads of every other line, and next to it of every line', () => {
  let some = 0;
  for (const [i, map] of ALL.entries()) {
    const d = draw(map, { name: 'x' });
    for (const road of d.roads.filter((r) => r.count)) {
      const [x, y] = road.count;
      const wide = 8 + 8 * String(road.links.length).length;
      const box = { x: x - wide / 2, y: y - 7, w: wide, h: 14 };
      const ends = d.roads.flatMap((r) => [r.atA && [r.points[0], r.points[1]], r.atB && [r.points.at(-1), r.points.at(-2)]].filter(Boolean));
      // The middle of a head: 3 from its point.
      for (const [[ex, ey], [fx, fy]] of ends) assert.ok(!meetsPoint(box, ex + 3 * Math.sign(fx - ex), ey + 3 * Math.sign(fy - ey)), `map ${i}: ${road.a}-${road.b}`);
      if (lineMeets(road, box)) continue;
      some++;
      assert.deepEqual(d.roads.filter((r) => lineMeets(r, box)).map((r) => `${r.a}-${r.b}`), [], `map ${i}: ${road.a}-${road.b}`);
    }
  }
  assert.ok(some > 50, String(some));
});
