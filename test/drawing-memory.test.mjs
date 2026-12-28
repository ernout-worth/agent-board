// The places the drawing of Specs remembers: a small change of the map leaves the other blocks where they stood.
// Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { draw } from '../public/drawing.js';
import { parseMap } from '../public/map.js';
import { specsHtml } from '../public/specs.js';

const LARGE = parseMap(readFileSync(new URL('./large-map.md', import.meta.url), 'utf8'));
const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (...parts) => parseMap(`# Parts\n\n${parts.join('\n')}`);
const holders = new Set(LARGE.parts.map((p) => p.parent).filter(Boolean));
const blocks = LARGE.parts.filter((p) => !holders.has(p.slug));

const without = (map, gone) => ({ ...map, parts: map.parts.filter((p) => p.slug !== gone), links: map.links.filter((l) => l.from !== gone && l.to !== gone) });
const added = (map, parent, slug = 'extra') => ({
  ...map,
  parts: [...map.parts, { ...map.parts.find((p) => !p.outside), name: slug, slug, parent, outside: false, place: null }],
  links: [...map.links, { from: slug, to: blocks[0].slug, text: 'x', step: null }],
});

/** The column and row of every part, counted from the product (or from the top, outside), as the memory says them. */
function cells(drawing) {
  const memory = JSON.parse(drawing.memory);
  const frames = new Map(memory.frames.map(([slug, , , at]) => [slug, at]));
  const all = new Map(memory.out.map(([slug, row]) => [slug, { out: true, row }]));
  const walk = (frame, col, row) => {
    for (const [slug, c, r] of frames.get(frame) ?? []) {
      all.set(slug, { out: false, col: col + c, row: row + r });
      walk(slug, col + c, row + r);
    }
  };
  walk('', 0, 0);
  return all;
}

/** The blocks of both drawings that don't stand where they stood. */
function moved(before, after) {
  const [a, b] = [cells(before), cells(after)];
  return [...before.boxes.keys()].filter((slug) => after.boxes.has(slug) && JSON.stringify(a.get(slug)) !== JSON.stringify(b.get(slug)));
}

const first = draw(LARGE);

test('the same map with its remembered places moves nothing, also ten times in a row', () => {
  let drawing = first;
  for (let i = 0; i < 10; i++) {
    drawing = draw(LARGE, { memory: drawing.memory });
    assert.deepEqual(drawing, first, `time ${i + 1}`);
  }
});

test('a line less moves less than half a block on average, and never more than four', () => {
  const counts = LARGE.links.map((_, i) => moved(first, draw({ ...LARGE, links: LARGE.links.filter((_, j) => j !== i) }, { memory: first.memory })).length);
  assert.equal(counts.length, 42);
  assert.ok(counts.reduce((a, b) => a + b) / counts.length < 0.5, String(counts));
  assert.ok(Math.max(...counts) <= 4, String(counts));
});

test('a part less moves at most five of the others', () => {
  for (const gone of LARGE.parts) {
    const after = draw(without(LARGE, gone.slug), { memory: first.memory });
    assert.ok(moved(first, after).length <= 5, `${gone.slug}: ${moved(first, after)}`);
  }
});

// Six parts in a row of three: what talks to each other stands together.
const six = (...pairs) => mapOf(...'ABCDEF'.split('').map((n) => part(n, 'place: middle', ...pairs.filter(([a]) => a === n).map(([, b]) => `to ${b}: x`))));

test('a block moves where that makes the drawing clearly better, and then no more', () => {
  const before = draw(six('AB', 'AB'));
  const next = six('AF', 'BE', 'CD', 'AE');
  const after = draw(next, { memory: before.memory });
  const count = moved(before, after).length;
  assert.ok(count > 0 && count <= 4, String(count));
  assert.deepEqual(draw(next, { memory: after.memory }), after);
  // A and D could stand next to each other: a little shorter, which is not worth a move.
  assert.deepEqual(moved(before, draw(six('AD'), { memory: before.memory })), []);
});

test('on the lines of last time the places are final, also where another order would be better', () => {
  const map = six('AF', 'BE', 'CD', 'AE');
  const old = JSON.parse(draw(map).memory);
  const places = old.frames[0][3];
  const mirrored = places.map(([slug], i) => [slug, places.at(-1 - i)[1], places.at(-1 - i)[2]]);
  const memory = JSON.stringify({ ...old, frames: [['', old.frames[0][1], old.frames[0][2], mirrored]] });
  // Swapped by hand: two that stood together now stand apart.
  [mirrored[0][0], mirrored[2][0]] = [mirrored[2][0], mirrored[0][0]];
  const apart = JSON.stringify({ ...old, frames: [['', old.frames[0][1], old.frames[0][2], mirrored]] });
  for (const kept of [memory, apart]) assert.deepEqual(cells(draw(map, { memory: kept })), cells({ memory: kept }));
});

/** Every pair of the others stands to each other as it did: left or right, above or below. */
function sameOrder(before, after) {
  const [a, b] = [cells(before), cells(after)];
  const slugs = [...a.keys()].filter((slug) => b.has(slug));
  for (const x of slugs) {
    for (const y of slugs.filter((s) => s !== x && a.get(s).out === a.get(x).out)) {
      if (!a.get(x).out) assert.equal(Math.sign(b.get(x).col - b.get(y).col), Math.sign(a.get(x).col - a.get(y).col), `${x} and ${y} in columns`);
      const [was, is] = [Math.sign(a.get(x).row - a.get(y).row), Math.sign(b.get(x).row - b.get(y).row)];
      // Above each other they keep their order. Side by side in frames of their own, one can come level with the other
      // when a frame beside it grew, but the two never change places.
      if (a.get(x).out || a.get(x).col === a.get(y).col) assert.equal(is, was, `${x} and ${y} in one column`);
      else assert.ok(is === was || was === 0 || is === 0, `${x} and ${y} in rows`);
    }
  }
}

test('a new part leaves the order of all others as it was, in columns and in rows', () => {
  for (const frame of [null, ...holders, ...blocks.filter((p) => !p.outside).map((p) => p.slug)]) {
    let map = LARGE;
    let drawing = first;
    // Until the empty places are used up and rows are added.
    for (let i = 0; i < 6; i++) {
      map = added(map, frame, `extra-${i}`);
      const next = draw(map, { memory: drawing.memory });
      sameOrder(drawing, next);
      drawing = next;
    }
  }
});

test('a new part takes an empty place in its frame, else a new row at its end with what stands below moving down', () => {
  const map = mapOf(part('Shop', 'place: middle'), part('Web', 'place: in Shop'), part('App', 'place: in Shop'), part('Till', 'place: in Shop'), part('Desk', 'place: middle'), part('Bank', 'place: middle'));
  const memory = JSON.stringify({ v: 1, lines: 0, frames: [['', 2, 4, [['shop', 0, 0], ['desk', 1, 2], ['bank', 0, 3]]], ['shop', 2, 2, [['web', 0, 0], ['app', 1, 0], ['till', 0, 1]]]], out: [] });
  const at = (extra) => {
    const next = { ...map, parts: [...map.parts, ...extra.map((slug) => ({ ...map.parts[1], name: slug, slug }))] };
    return cells(draw(next, { memory }));
  };
  assert.deepEqual(at(['one']).get('one'), { out: false, col: 1, row: 1 });
  assert.equal(at(['one']).get('desk').row, 2);
  const two = at(['one', 'two']);
  assert.deepEqual(two.get('two'), { out: false, col: 0, row: 2 });
  assert.deepEqual([two.get('desk'), two.get('bank')], [{ out: false, col: 1, row: 3 }, { out: false, col: 0, row: 4 }]);
});

test('a part that is gone leaves its place empty', () => {
  // No frame gets smaller, so nothing below it moves up, also when its last row is empty.
  const sizes = (d) => JSON.parse(d.memory).frames.map(([slug, w, h]) => [slug, w, h]);
  for (const gone of blocks.filter((p) => !p.outside)) {
    const after = draw(without(LARGE, gone.slug), { memory: first.memory });
    assert.deepEqual(sizes(after), sizes(first), gone.slug);
  }
  const all = without(without(LARGE, 'search'), 'reading-lists');
  assert.deepEqual(sizes(draw(all, { memory: first.memory })), sizes(first));
});

test('a group with another name keeps the blocks in it where they stood', () => {
  const grouped = (name) => mapOf(
    part(name, 'place: middle'),
    ...'ABCD'.split('').map((n) => part(n, `place: in ${name}`, `to ${{ A: 'D', B: 'T', C: 'A', D: 'A' }[n]}: x`)),
    ...'TUV'.split('').map((n) => part(n, 'place: middle')),
  );
  const before = draw(grouped('Group'));
  const after = draw(grouped('Team'), { memory: before.memory });
  assert.deepEqual(moved(before, after), []);
  assert.deepEqual(cells(after).get('team'), cells(before).get('group'));
});

test('a part that changes sides leaves the rows of those that stayed', () => {
  const sides = (a) => mapOf(part('A', `place: ${a}, outside`), part('B', 'place: right, outside'), part('C', 'place: left, outside'), part('Shop', 'place: middle'), part('Till', 'place: middle'), part('Desk', 'place: middle'));
  const old = JSON.parse(draw(sides('left')).memory);
  const rows = { a: 1, b: 1, c: 0 };
  const memory = JSON.stringify({ ...old, out: old.out.map(([slug, , side]) => [slug, rows[slug], side]) });
  const after = cells(draw(sides('right'), { memory }));
  assert.equal(after.get('b').row, 1);
  assert.notEqual(after.get('a').row, 1);
});

test('a part that is outside keeps its row, and a new one takes a free row', () => {
  const outside = LARGE.parts.filter((p) => p.outside);
  const map = { ...LARGE, parts: [...LARGE.parts, { ...outside[0], name: 'Extra', slug: 'extra' }], links: [...LARGE.links, { from: 'extra', to: blocks.at(-1).slug, text: 'x', step: null }] };
  const after = draw(map, { memory: first.memory });
  assert.deepEqual(moved(first, after), []);
  // Also a row the board would not choose itself.
  const old = JSON.parse(first.memory);
  const far = JSON.stringify({ ...old, out: old.out.map(([slug, row, side]) => [slug, slug === outside[0].slug ? 9 : row, side]) });
  assert.equal(cells(draw(LARGE, { memory: far })).get(outside[0].slug).row, 9);
  const rows = map.parts.filter((p) => p.outside && p.place === outside[0].place).map((p) => cells(after).get(p.slug).row);
  assert.equal(new Set(rows).size, rows.length);
});

test('more than a third of the parts new or gone starts afresh', () => {
  // Three parts that stand in another order than the board would give them.
  const map = mapOf(...'ABCDEF'.split('').map((n) => part(n, 'place: middle')));
  const memory = JSON.stringify({ v: 1, lines: 0, frames: [['', 3, 2, [...'fedcba'].map((slug, i) => [slug, i % 3, Math.floor(i / 3)])]], out: [] });
  const gone = (...slugs) => slugs.reduce(without, map);
  const starts = (next) => assert.deepEqual(draw(next, { memory }), draw(next));
  const keeps = (next) => assert.equal(cells(draw(next, { memory })).get('a').col, 2);
  keeps(gone('b', 'c'));
  starts(gone('b', 'c', 'd'));
  const more = (...slugs) => ({ ...map, parts: [...map.parts, ...slugs.map((slug) => ({ ...map.parts[0], name: slug, slug }))] });
  keeps(more('g', 'h', 'i'));
  starts(more('g', 'h', 'i', 'j'));
});

test('a broken text, another version and places that make no sense are ignored', () => {
  // Places the board would not choose itself, so that it shows whether they are used.
  const good = JSON.parse(first.memory);
  const [root, ...frames] = good.frames;
  const low = { ...good, out: good.out.map(([slug, row, side], i) => [slug, i ? row : 9, side]) };
  assert.notDeepEqual(draw(LARGE, { memory: JSON.stringify(low) }), first);
  const bad = ['', '{', 'null', '[]', { ...low, v: 2 }, { ...low, frames: {} }, { ...low, frames: [['', 5, root[2], root[3]], ...frames] }, { ...low, frames: [['', root[1], 1e9, root[3]], ...frames] }, { ...low, out: [...low.out.slice(1), [low.out[0][0], -1]] }];
  for (const memory of bad.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))) assert.deepEqual(draw(LARGE, { memory }), first, memory.slice(0, 80));
  // Two parts on one place: the second is put somewhere else.
  const twice = JSON.stringify({ ...good, frames: good.frames.map(([slug, w, h, at]) => [slug, w, h, at.map(([kid]) => [kid, 0, 0])]) });
  const spots = [...draw(LARGE, { memory: twice }).boxes.values()].map((box) => `${box.x},${box.y}`);
  assert.equal(new Set(spots).size, spots.length);
});

test('the places are kept after a map is drawn, and a map that could not be read keeps what was remembered', () => {
  const kept = [];
  const text = readFileSync(new URL('./large-map.md', import.meta.url), 'utf8');
  const d = { id: 'p', name: 'Library', map: { text }, briefs: [], requests: [], epics: [] };
  const ui = { ic: () => '', href: () => '#', say: () => '', folds: {}, memory: '', remember: (memory) => kept.push(memory) };
  specsHtml(d, { project: 'p' }, null, ui);
  assert.equal(kept.length, 1);
  assert.deepEqual(JSON.parse(kept[0]).out.length, LARGE.parts.filter((p) => p.outside).length);
  for (const nothing of [{ ...d, map: null, mapUnread: 'docs/map.md' }, { ...d, map: null }, { ...d, map: { text: '# Parts\n' } }]) specsHtml(nothing, { project: 'p' }, null, ui);
  assert.equal(kept.length, 1);
  // A draft that stands in for the map of a repository that was not read yet keeps nothing; without a repository it is the map.
  const draft = { ...d, repo: 'o/r', readAt: null, map: { text, draft: true } };
  specsHtml(draft, { project: 'p' }, null, ui);
  assert.equal(kept.length, 1);
  specsHtml({ ...draft, repo: null }, { project: 'p' }, null, ui);
  assert.equal(kept.length, 2);
});
