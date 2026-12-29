// Where the parts and lines of the one drawing of Specs come to stand. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { draw, textLines } from '../public/drawing.js';
import { parseMap } from '../public/map.js';
import { demoProject } from './demo.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const MAPS = {
  large: read('./large-map.md'),
  demo: (await demoProject().github()).map.text,
  template: read('../team/templates/map.md'),
};

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (...parts) => parseMap(`# Parts\n\n${parts.join('\n')}`);

const rectOf = (d, slug) => d.boxes.get(slug) ?? d.frames.get(slug);
const onEdge = ([x, y], r) => x >= r.x - 0.2 && x <= r.x + r.w + 0.2 && y >= r.y - 0.2 && y <= r.y + r.h + 0.2
  && (Math.abs(x - r.x) < 0.2 || Math.abs(x - r.x - r.w) < 0.2 || Math.abs(y - r.y) < 0.2 || Math.abs(y - r.y - r.h) < 0.2);

/** Every part once, no two blocks on each other, and every line of the map on a road between its own two parts. */
function holds(map, d) {
  for (const p of map.parts) assert.equal(Number(d.boxes.has(p.slug)) + Number(d.frames.has(p.slug)), 1, p.name);
  const boxes = [...d.boxes];
  for (const [i, [a, x]] of boxes.entries()) {
    for (const [b, y] of boxes.slice(i + 1)) assert.ok(x.x + x.w <= y.x || y.x + y.w <= x.x || x.y + x.h <= y.y || y.y + y.h <= x.y, `${a} and ${b} overlap`);
  }
  for (const link of map.links) {
    const road = d.roads.filter((r) => r.links.includes(link));
    assert.equal(road.length, 1, `${link.from} -> ${link.to}`);
    assert.deepEqual([road[0].a, road[0].b], [link.from, link.to].sort());
    assert.ok(road[0][road[0].a === link.to ? 'atA' : 'atB'], 'an arrow where it arrives');
    const [start, end] = [road[0].points[0], road[0].points.at(-1)];
    assert.ok(onEdge(start, rectOf(d, road[0].a)), `${road[0].a}: ${start} is not on its edge`);
    assert.ok(onEdge(end, rectOf(d, road[0].b)), `${road[0].b}: ${end} is not on its edge`);
    assert.ok(road[0].points.every(([px, py]) => Number.isFinite(px) && Number.isFinite(py)));
  }
}

/** Every line that can stand in the drawing: the arrows of a group, and each line on its own. */
const lines = (d) => [...new Set([...d.arrows, ...d.roads])];

/** Straight pieces only, and none through a block that is not one of the two ends. */
function clear(d) {
  for (const road of lines(d)) {
    for (let i = 1; i < road.points.length; i++) {
      const [[x1, y1], [x2, y2]] = [road.points[i - 1], road.points[i]];
      assert.ok(x1 === x2 || y1 === y2, `${road.a}-${road.b} has a slanted piece`);
      for (const [slug, r] of d.boxes) {
        if (slug === road.a || slug === road.b) continue;
        const through = Math.max(x1, x2) > r.x + 0.2 && Math.min(x1, x2) < r.x + r.w - 0.2 && Math.max(y1, y2) > r.y + 0.2 && Math.min(y1, y2) < r.y + r.h - 0.2;
        assert.ok(!through, `${road.a}-${road.b} runs through ${slug}`);
      }
    }
  }
}

test('in the large map, the demo and the template every part has a place and every line runs between its parts', () => {
  assert.equal(parseMap(MAPS.large).parts.length, 25);
  assert.equal(parseMap(MAPS.large).links.length, 42);
  for (const [name, text] of Object.entries(MAPS)) {
    const map = parseMap(text);
    assert.ok(map.links.length, name);
    holds(map, draw(map, { name }));
  }
});

test('no line runs through a block that is not one of its two ends', () => {
  for (const [name, text] of Object.entries(MAPS)) clear(draw(parseMap(text), { name }));
});

test('what is outside stands at its side, the rest inside the product, and a side with nobody takes no room', () => {
  const map = mapOf(part('Buyer', 'place: left, outside'), part('Bank', 'place: right, outside'), part('Shop', 'place: middle'), part('Till', 'place: middle'));
  const d = draw(map);
  // With air between a block outside and the frame of the product.
  assert.ok(d.boxes.get('buyer').x + d.boxes.get('buyer').w + 10 <= d.product.x);
  assert.ok(d.boxes.get('bank').x >= d.product.x + d.product.w + 10);
  for (const slug of ['shop', 'till']) {
    const b = d.boxes.get(slug);
    assert.ok(b.x > d.product.x && b.x + b.w < d.product.x + d.product.w && b.y > d.product.y && b.y + b.h < d.product.y + d.product.h, slug);
  }
  const alone = draw(mapOf(part('Shop', 'place: middle'), part('Till', 'place: middle')));
  assert.equal(alone.sides.left, null);
  assert.equal(alone.sides.right, null);
  assert.ok(alone.product.x <= 0.1);
});

// 46 parts and 82 lines, invented: channels get full, so a line would gladly take a detour outside the product.
const n = (i) => `P${i}`;
const CROWDED = mapOf(...Array.from({ length: 46 }, (_, i) => part(n(i), i < 4 ? 'place: left, outside' : i < 8 ? 'place: right, outside' : i % 9 === 8 ? 'place: middle' : `place: middle, in P${i - ((i - 8) % 9)}`, ...[1, 2].filter((k) => i * 2 + k <= 82).map((k) => `to ${n((i * 7 + k * 11) % 46)}: x`))));

test('a line between parts of the product stays inside its frame', () => {
  for (const map of [parseMap(MAPS.large), CROWDED]) {
    const d = draw(map);
    const outside = new Set(map.parts.filter((p) => p.outside).map((p) => p.slug));
    const { x, y, w, h } = d.product;
    for (const road of d.roads.filter((r) => !outside.has(r.a) && !outside.has(r.b))) {
      for (const [px, py] of road.points) assert.ok(px >= x && px <= x + w && py >= y && py <= y + h, `${road.a}-${road.b} at ${px},${py}`);
    }
  }
});

const HARD = {
  'a part in a part in a part': mapOf(part('Shop', 'place: middle', 'to Deep: x'), part('Web', 'place: middle, in Shop'), part('Page', 'place: middle, in Web'), part('Deep', 'place: in Page')),
  'a part that no line names': mapOf(part('Shop', 'place: middle', 'to Till: x'), part('Till', 'place: middle'), part('Lonely', 'place: middle')),
  'a line to a part that holds others': mapOf(part('Mail', 'place: right, outside', 'to Shop: x'), part('Shop', 'place: middle'), part('Web', 'place: in Shop'), part('Till', 'place: middle', 'to Shop: y')),
  'a line between a part and one inside it': mapOf(part('Shop', 'place: middle', 'to Web: x'), part('Web', 'place: in Shop', 'to Shop: y'), part('Till', 'place: in Shop')),
  'a line from a part to itself': mapOf(part('Shop', 'place: middle', 'to Shop: x'), part('Till', 'place: middle')),
  'a line between two parts outside': mapOf(part('Buyer', 'place: left, outside', 'to Bank: x'), part('Bank', 'place: right, outside'), part('Shop', 'place: middle')),
  'two parts in each other': mapOf(part('Shop', 'place: middle, in Web', 'to Web: x'), part('Web', 'place: middle, in Shop')),
};

test('no part and no line is lost, in any of the hard cases', () => {
  for (const [name, map] of Object.entries(HARD)) {
    const d = draw(map);
    holds(map, d);
    clear(d);
    assert.equal(d.roads.flatMap((r) => r.links).length, map.links.length, name);
  }
  // To itself: out on one side and back in on another, not a point on top of itself.
  const [loop] = draw(HARD['a line from a part to itself']).roads;
  assert.ok(loop.points.length >= 4 && new Set(loop.points.map(String)).size === loop.points.length, String(loop.points));
  const d = draw(HARD['a part in a part in a part']);
  assert.deepEqual([...d.frames.keys()].sort(), ['page', 'shop', 'web']);
  const inside = (a, b) => a.x > b.x && a.y > b.y && a.x + a.w < b.x + b.w && a.y + a.h < b.y + b.h;
  assert.ok(inside(d.boxes.get('deep'), d.frames.get('page')));
  assert.ok(inside(d.frames.get('page'), d.frames.get('web')));
  assert.ok(inside(d.frames.get('web'), d.frames.get('shop')));
  assert.ok(inside(d.frames.get('shop'), d.product));
});

// Invented maps by the hundred, always the same ones: parts in groups, lines between any two, also from a group to a
// part in it, which is where two lines once lay on each other.
function inventedMaps(count) {
  let seed = 1;
  const next = (below) => (seed = (seed * 48271) % 2147483647) % below;
  return Array.from({ length: count }, () => {
    const parts = 3 + next(14);
    const outside = next(3);
    return mapOf(...Array.from({ length: parts }, (_, i) => {
      const holder = i > outside && next(2) ? outside + next(i - outside) : null;
      const place = i < outside ? `${next(2) ? 'left' : 'right'}, outside` : holder === null ? 'middle' : `in P${holder}`;
      const to = Array.from({ length: next(4) }, () => `to ${n(holder !== null && !next(3) ? holder : next(parts))}: x`);
      return part(n(i), `place: ${place}`, ...to);
    }));
  });
}

/** The pairs of lines of which a stretch lies on each other, so that one of them can't be seen there. */
function stacked(d) {
  const pieces = lines(d).flatMap((road) => road.points.slice(1).map((to, i) => ({ road, from: road.points[i], to })));
  const found = [];
  for (const [i, a] of pieces.entries()) {
    for (const b of pieces.slice(i + 1).filter((p) => p.road !== a.road)) {
      // Upright pieces share their x and lie along y; level ones the other way around.
      for (const [same, along] of [[0, 1], [1, 0]]) {
        if (a.from[same] !== a.to[same] || b.from[same] !== b.to[same] || Math.abs(a.from[same] - b.from[same]) >= 1) continue;
        const ends = (p) => [p.from[along], p.to[along]].sort((x, y) => x - y);
        const shared = Math.min(ends(a)[1], ends(b)[1]) - Math.max(ends(a)[0], ends(b)[0]);
        if (shared > 1) found.push(`${a.road.a}-${a.road.b} under ${b.road.a}-${b.road.b} over ${shared}`);
      }
    }
  }
  return found;
}

test('no two lines lie on top of each other over a stretch', () => {
  const maps = [...Object.values(MAPS).map((text) => parseMap(text)), ...Object.values(HARD), CROWDED, ...inventedMaps(600)];
  for (const [i, map] of maps.entries()) assert.deepEqual(stacked(draw(map)), [], `map ${i}`);
});

// The same guards for a drawing that starts from the places of another map: a line less, a part less, one more.
const changed = (map) => {
  const [first] = map.parts.filter((p) => !p.outside);
  const last = map.parts.at(-1);
  const extra = { ...last, name: 'Extra', slug: 'extra', parent: first?.slug ?? null, outside: false, place: null };
  return [
    { ...map, links: map.links.slice(1) },
    { ...map, parts: map.parts.filter((p) => p !== last), links: map.links.filter((l) => l.from !== last.slug && l.to !== last.slug) },
    { ...map, parts: [...map.parts, extra], links: [...map.links, { from: 'extra', to: last.slug, text: 'x', step: null }] },
  ];
};

test('with the places of last time no line is lost, hidden under another or drawn through a block', () => {
  const maps = [...Object.values(MAPS).map((text) => parseMap(text)), ...Object.values(HARD), CROWDED, ...inventedMaps(150)];
  for (const [i, map] of maps.entries()) {
    const { memory } = draw(map);
    // Each change once from the map as it was, and then one after the other from the places that gave.
    let chain = memory;
    for (const [j, next] of changed(map).entries()) {
      for (const from of [memory, chain]) {
        const d = draw(next, { memory: from });
        holds(next, d);
        clear(d);
        assert.deepEqual(stacked(d), [], `map ${i}, change ${j}`);
      }
      chain = draw(next, { memory: chain }).memory;
    }
  }
});

test('one road per pair of parts, with an arrow at each end where something arrives', () => {
  const map = mapOf(part('Shop', 'place: middle', 'to Till: a', 'to Till: b', 'from Till: c'), part('Till', 'place: middle'));
  const [road, ...others] = draw(map).roads;
  assert.equal(others.length, 0);
  assert.deepEqual([road.links.length, road.atA, road.atB], [3, true, true]);
  const one = draw(mapOf(part('Shop', 'place: middle', 'to Till: a'), part('Till', 'place: middle'))).roads[0];
  assert.deepEqual([one.atA, one.atB], [false, true]);
});

test('parts that talk to each other stand close together', () => {
  const map = mapOf(...'ABCDEF'.split('').map((n) => part(n, 'place: middle', ...(n === 'A' ? ['to F: x'] : n === 'B' ? ['to E: x'] : n === 'C' ? ['to D: x'] : []))));
  const d = draw(map);
  for (const road of d.roads) assert.equal(road.points.length, 2, `${road.a}-${road.b} is a straight line between neighbours`);
});

test('the same map gives the same drawing', () => {
  for (const text of Object.values(MAPS)) assert.deepEqual(draw(parseMap(text)), draw(parseMap(text)));
});

test('46 parts with 82 lines give a drawing, wider than the room when the blocks would get too narrow', () => {
  assert.equal(CROWDED.links.length, 82);
  const d = draw(CROWDED);
  holds(CROWDED, d);
  clear(d);
  assert.ok([...d.boxes.values()].every((b) => b.w >= 100));
  assert.ok(draw(CROWDED, { width: 300 }).width > 300);
});

test('a long word in a name makes the blocks wide enough for it, as far as a block gets', () => {
  const widest = (name) => Math.max(...[...draw(mapOf(part(name, 'place: middle'), ...'ABCDEFG'.split('').map((p) => part(p, 'place: middle'))), { width: 300 }).boxes.values()].map((b) => b.w));
  assert.equal(widest('Till'), 100);
  // As wide as these come out in a browser, plus the border and padding of a block.
  assert.ok(widest('Reservations desk') >= 89 + 14);
  assert.ok(widest('Management') >= 89 + 14);
  assert.ok(widest('Recommendations') >= 127 + 14);
  // A hyphen is a place to break, so only the longest half counts.
  assert.equal(widest('Customer-facing'), 100);
  assert.equal(widest('a'.repeat(40)), 176);
});

test('the large map still fits the room it is drawn in', () => {
  assert.equal(draw(parseMap(MAPS.large), { name: 'large' }).width <= 880, true);
});

test('a name that needs more lines makes its row higher', () => {
  const long = 'A part with a name so long that it needs five lines or more in a block of the drawing '.repeat(2).trim();
  const d = draw(mapOf(part(long, 'place: middle'), part('B', 'place: middle')));
  assert.ok([...d.boxes.values()].some((b) => b.h > 92));
});

test('the lines of a text are counted between words, and a word that is too long is cut', () => {
  assert.equal(textLines('aaa bbb ccc', 11), 1);
  assert.equal(textLines('aaa bbb ccc', 7), 2);
  assert.equal(textLines('a'.repeat(25), 10), 3);
  assert.equal(textLines('', 10), 1);
});
