// Where every part of the map stands in the one drawing of Specs, and how its lines run. The parsed map goes in,
// places and lines come out: no page, no measuring, nothing by chance, so the same map always gives the same drawing.
//
// Parts stand on a grid. What is outside has a column left or right; the rest stands between them, and a part that
// holds others is a rectangle of cells around them. A line runs over the channels between the cells, so never through
// a block. Lines that share a channel get a lane each, and a channel is as wide as its lanes need.
//
// A map changes a little at a time, so draw() takes where the parts stood last time and gives where they stand now.

/** The search for a better order stops after this many tries, not after a time: a large map gives the same drawing. */
const TRIES = 6000;
/** The blocks: as wide as the room allows, between these two. Narrower than the lowest, the drawing gets wider. */
const WIDTH = { min: 100, max: 176 };
/** The room a block takes beside its name: its border and padding (public/drawing.css). */
const INSET = 14;
/** A block is this high, unless its name needs more. */
const HIGH = 92;
/** The room between two columns or rows, the room of a frame around what it holds, and between two lines side by side. */
const GAP = { x: 30, y: 28, frame: 9, lane: 6, air: 14 };
/** The price of a bend and of using a stretch another line uses already, next to 1 for a step on the grid. */
const COST = { turn: 4, used: 2 };
const SIDES = ['left', 'right', 'top', 'bottom'];
/** A part that was there moves only when that makes the price this much lower, and never more than this many of them. */
const CLEAR = { gain: 2, moved: 4 };
/** The remembered places of another version are not used. The limits keep a broken text from making a huge grid. */
const MEMORY = { version: 1, wide: 4, most: 500 };

/** How many lines a text takes with `perLine` letters on a line, broken between words where it can. */
export function textLines(text, perLine) {
  const room = Math.max(1, Math.floor(perLine));
  let lines = 1;
  let used = 0;
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (used && used + 1 + word.length <= room) used += 1 + word.length;
    else {
      if (used) lines += 1;
      lines += Math.ceil(word.length / room) - 1;
      used = word.length % room || room;
    }
  }
  return lines;
}

/* ---- which part is in which ---- */

/** The frame tree of the product: what is not outside, each part under the part that holds it. */
function treeOf(map) {
  const inner = map.parts.filter((p) => !p.outside);
  const bySlug = new Map(inner.map((p) => [p.slug, p]));
  // A part in a part in itself has no frame to stand in: it stands in the product.
  const circles = (part) => {
    const seen = new Set();
    for (let p = part; p; p = bySlug.get(p.parent)) {
      if (seen.has(p)) return true;
      seen.add(p);
    }
    return false;
  };
  const root = { slug: null, name: '', kids: [] };
  const nodes = new Map(inner.map((p) => [p.slug, { slug: p.slug, name: p.name, kids: [] }]));
  for (const p of inner) (nodes.get(circles(p) ? null : p.parent) ?? root).kids.push(nodes.get(p.slug));
  return root;
}

const containersOf = (node) => (node.kids.length || !node.slug ? [node, ...node.kids.flatMap(containersOf)] : []);
const leavesOf = (node) => (node.kids.length ? node.kids.flatMap(leavesOf) : node.slug ? [node] : []);

/* ---- places on the grid ---- */

/** Puts the items of a frame in its columns, each at the first free place, in their order. */
function pack(node) {
  const taken = new Set();
  const free = (item, col, row) => {
    for (let c = col; c < col + item.w; c++) for (let r = row; r < row + item.h; r++) if (taken.has(`${c},${r}`)) return false;
    return true;
  };
  node.h = 1;
  for (const item of node.order) {
    let at = null;
    for (let row = 0; !at; row++) for (let col = 0; !at && col + item.w <= node.w; col++) if (free(item, col, row)) at = { col, row };
    for (let c = at.col; c < at.col + item.w; c++) for (let r = at.row; r < at.row + item.h; r++) taken.add(`${c},${r}`);
    item.at = at;
    node.h = Math.max(node.h, at.row + item.h);
  }
}

/** Gives every frame its width and first order. Empty places are items too, so a block can move into one. */
function size(node, columns) {
  if (!node.kids.length) return Object.assign(node, { w: 1, h: 1 });
  for (const kid of node.kids) size(kid, columns);
  const area = node.kids.reduce((sum, k) => sum + k.w * k.h, 0);
  const widest = Math.max(...node.kids.map((k) => k.w));
  node.w = Math.max(widest, node.slug ? Math.min(4, Math.ceil(Math.sqrt(area))) : columns);
  node.order = [...node.kids];
  pack(node);
  const empty = node.w * node.h - area;
  node.order.push(...Array.from({ length: empty }, () => ({ gap: true, w: 1, h: 1 })));
  pack(node);
}

/** The cells of every part, from the top of the product down. */
function cellsIn(node, col, row, cells = new Map()) {
  for (const kid of node.kids) {
    const at = { c: col + kid.at.col, r: row + kid.at.row };
    cells.set(kid.slug, { ...at, w: kid.w, h: kid.h, frame: kid.kids.length > 0 });
    cellsIn(kid, at.c, at.r, cells);
  }
  return cells;
}

const middle = (cell) => ({ x: cell.c + (cell.w - 1) / 2, y: cell.r + (cell.h - 1) / 2 });

/** The parts outside of one side, each as close as it can to the middle of what it has a line with. */
function placeSide(cells, parts, column, roads, rows) {
  const wanted = parts.map((part, i) => {
    const near = roads.flatMap((road) => (road.a === part.slug ? [cells.get(road.b)] : road.b === part.slug ? [cells.get(road.a)] : [])).filter(Boolean);
    return { part, i, row: near.length ? near.reduce((sum, c) => sum + middle(c).y, 0) / near.length : i };
  });
  wanted.sort((a, b) => a.row - b.row || a.i - b.i);
  let last = -1;
  wanted.forEach((w, i) => {
    last = Math.max(last + 1, Math.min(Math.round(w.row), rows - (wanted.length - i)));
    cells.set(w.part.slug, { c: column, r: last, w: 1, h: 1, frame: false });
  });
}

/** The whole grid for the places the frames have now. `outside` puts the columns beside the product in it. */
function standing(root, sides, rows, outside) {
  const first = sides.left.length ? 1 : 0;
  const cells = cellsIn(root, first, 0);
  const columns = first + root.w + (sides.right.length ? 1 : 0);
  outside(cells, sides.left, 0);
  outside(cells, sides.right, columns - 1);
  return { cells, columns, rows, first, width: root.w };
}

/** The whole grid for the order the frames have now. */
function gridOf(root, sides, roads) {
  for (const node of containersOf(root).reverse()) if (node.order) pack(node);
  const rows = Math.max(root.h ?? 1, sides.left.length, sides.right.length);
  return standing(root, sides, rows, (cells, parts, column) => placeSide(cells, parts, column, roads, rows));
}

/** Lower is better: lines that are short and straight, in a drawing that is not higher than it needs to be. */
function priceOf({ cells, rows }, roads) {
  let price = rows * 1.5;
  for (const road of roads) {
    const [a, b] = [middle(cells.get(road.a)), middle(cells.get(road.b))];
    const [dx, dy] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)];
    price += dx + dy + (dx && dy ? 0.6 : 0) + ((dx > 1 && !dy) || (dy > 1 && !dx) ? 0.9 : 0);
  }
  return price;
}

/** Swaps two places in a frame, keeps it when the drawing gets better, until nothing helps or the tries are up. */
function arrange(root, sides, roads) {
  const frames = containersOf(root).filter((n) => n.order);
  let best = priceOf(gridOf(root, sides, roads), roads);
  let tries = 0;
  let better = true;
  while (better && tries < TRIES) {
    better = false;
    for (const { order } of frames) {
      for (let i = 0; i < order.length; i++) {
        for (let j = i + 1; j < order.length && tries < TRIES; j++) {
          if (order[i].gap && order[j].gap) continue;
          tries++;
          [order[i], order[j]] = [order[j], order[i]];
          const price = priceOf(gridOf(root, sides, roads), roads);
          if (price < best - 0.01) [best, better] = [price, true];
          else [order[i], order[j]] = [order[j], order[i]];
        }
      }
    }
  }
  return gridOf(root, sides, roads);
}

/* ---- the places of last time ---- */

/** The lines as one number: which parts have a line with each other, not what goes over it. */
const signOf = (roads) => [...roads.map((r) => `${r.a}|${r.b}`).sort().join(' ')].reduce((sum, c) => (Math.imul(sum, 31) + c.codePointAt(0)) | 0, 0);

/** What to remember of a drawing: the width and height of every frame, where each part stands in it, the parts outside. */
function remember(root, grid, sides, roads) {
  return JSON.stringify({
    v: MEMORY.version,
    lines: signOf(roads),
    frames: containersOf(root).map((n) => [n.slug ?? '', n.w, n.h ?? 1, n.kids.map((k) => [k.slug, k.at.col, k.at.row])]),
    out: [sides.left, sides.right].flatMap((side, at) => side.map((p) => [p.slug, grid.cells.get(p.slug).r, at])),
  });
}

/**
 * The places of last time, or null when they can't be used: none, another version, a broken text, or a map of which
 * more than a third of the parts is new or gone.
 */
function recall(memory, map) {
  const count = (n, least, most = MEMORY.most) => {
    if (!Number.isInteger(n) || n < least || n > most) throw new RangeError('not a place');
    return n;
  };
  let old;
  try {
    const { v, lines, frames, out } = JSON.parse(memory);
    if (v !== MEMORY.version) return null;
    old = {
      lines,
      frames: new Map(frames.map(([slug, w, h, at]) => [slug, { w: count(w, 1, MEMORY.wide), h: count(h, 1), at: new Map(at.map(([kid, col, row]) => [kid, { col: count(col, 0), row: count(row, 0) }])) }])),
      out: new Map(out.map(([slug, row, side]) => [slug, { row: count(row, 0), side }])),
    };
  } catch {
    return null; // no text, not ours, or damaged: draw as the first time
  }
  old.parts = new Set([...old.out.keys(), ...[...old.frames.values()].flatMap((f) => [...f.at.keys()])]);
  const now = new Set(map.parts.map((p) => p.slug));
  const changed = [...now].filter((s) => !old.parts.has(s)).length + [...old.parts].filter((s) => !now.has(s)).length;
  return changed * 3 > Math.max(now.size, old.parts.size) ? null : Object.assign(old, { now });
}

/**
 * Puts what a frame holds where it stood. A part that is gone leaves its place empty, and a frame never gets smaller.
 * A new part takes the first empty place that fits it, else a new row at the end. A frame that grew pushes what stood
 * below it down, in the same order. `most` is the width there is, `block` says that this frame was a block until now.
 * A frame with a new name that holds mostly what a gone one held is filled and placed as that one was: the frame is a
 * new part, but the blocks in it are not.
 */
function settle(node, old, most, block) {
  if (!node.kids.length) return Object.assign(node, { w: 1, h: 1 });
  let was = old.frames.get(node.slug ?? '');
  if (!was) {
    const gone = [...old.frames].find(([slug, f]) => slug && !old.now.has(slug) && node.kids.filter((k) => f.at.has(k.slug)).length * 2 > node.kids.length);
    if (gone) [node.was, was] = gone;
  }
  const room = was ? Math.min(was.w, most) : most;
  for (const kid of node.kids) settle(kid, old, room, was?.at.has(kid.slug) && !old.frames.has(kid.slug));
  if (was) node.w = room;
  else {
    const widest = Math.max(...node.kids.map((k) => k.w));
    const area = node.kids.reduce((sum, k) => sum + k.w * k.h, 0);
    node.w = block ? widest : Math.min(most, Math.max(widest, Math.min(4, Math.ceil(Math.sqrt(area)))));
  }

  const placeOf = (kid) => was?.at.get(kid.slug) ?? was?.at.get(kid.was);
  const known = node.kids.filter(placeOf).map((kid) => ({ kid, ...placeOf(kid) }));
  known.sort((a, b) => a.row - b.row || a.col - b.col);
  // The rows a frame got go in under the line where it ended.
  const grown = new Map();
  for (const { kid, row } of known) {
    const before = old.frames.get(kid.was ?? kid.slug)?.h ?? 1;
    if (kid.h > before) grown.set(row + before, Math.max(grown.get(row + before) ?? 0, kid.h - before));
  }
  const pushed = (row) => row + [...grown].reduce((sum, [line, by]) => sum + (line <= row ? by : 0), 0);

  const taken = new Set();
  const free = (kid, col, row) => {
    if (col + kid.w > node.w) return false;
    for (let c = col; c < col + kid.w; c++) for (let r = row; r < row + kid.h; r++) if (taken.has(`${c},${r}`)) return false;
    return true;
  };
  node.h = was ? pushed(was.h) : 0;
  const put = (kid, col, row) => {
    for (let c = col; c < col + kid.w; c++) for (let r = row; r < row + kid.h; r++) taken.add(`${c},${r}`);
    kid.at = { col, row };
    node.h = Math.max(node.h, row + kid.h);
  };
  for (const { kid, col, row } of known) if (free(kid, col, pushed(row))) put(kid, col, pushed(row));
  for (const kid of node.kids.filter((k) => !k.at)) {
    let at = null;
    for (let row = 0; !at && row + kid.h <= node.h; row++) for (let col = 0; !at && col < node.w; col++) if (free(kid, col, row)) at = [col, row];
    put(kid, ...(at ?? [0, node.h]));
  }
  return node;
}

/** The rows of the parts outside: where they stood, and a new one on the free row closest to what it talks to. */
function settleOutside(root, sides, roads, old) {
  const rows = new Map();
  let high = root.h ?? 1;
  const cells = cellsIn(root, 0, 0);
  for (const [at, side] of [sides.left, sides.right].entries()) {
    const taken = new Set();
    const put = (part, row) => {
      taken.add(row);
      rows.set(part.slug, row);
      high = Math.max(high, row + 1);
    };
    // Those that stayed on this side first: one that changed sides takes a free row.
    for (const part of side) {
      const was = old.out.get(part.slug);
      if (was?.side === at && !taken.has(was.row)) put(part, was.row);
    }
    for (const part of side.filter((p) => !rows.has(p.slug))) {
      const near = roads.flatMap((road) => (road.a === part.slug ? [cells.get(road.b)] : road.b === part.slug ? [cells.get(road.a)] : [])).filter(Boolean);
      const wanted = near.length ? Math.round(near.reduce((sum, c) => sum + middle(c).y, 0) / near.length) : 0;
      const open = [...Array(high).keys()].filter((row) => !taken.has(row));
      put(part, open.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0] ?? high);
    }
  }
  return { rows, high };
}

/**
 * Swaps a block with another block or an empty place of its frame where that makes the drawing clearly better: the best
 * swap first, and no more than a few blocks in all.
 */
function mend(root, grid, roads) {
  const frames = containersOf(root).filter((n) => n.kids.length);
  let moved = 0;
  let best = priceOf(grid(), roads);
  for (;;) {
    let found = null;
    for (const { kids, w, h } of frames) {
      const blocks = kids.filter((k) => !k.kids.length);
      const used = new Set();
      for (const { at, w: wide, h: high } of kids) for (let c = 0; c < wide; c++) for (let r = 0; r < high; r++) used.add(`${at.col + c},${at.row + r}`);
      const empty = [...Array(w * h).keys()].map((i) => ({ col: i % w, row: Math.floor(i / w) })).filter((at) => !used.has(`${at.col},${at.row}`));
      for (const [i, a] of blocks.entries()) {
        for (const b of [...blocks.slice(i + 1), ...empty.map((at) => ({ at }))]) {
          const count = b.slug ? 2 : 1;
          if (moved + count > CLEAR.moved) continue;
          const [from, to] = [a.at, b.at];
          [a.at, b.at] = [to, from];
          const price = priceOf(grid(), roads);
          [a.at, b.at] = [from, to];
          if (price < best - CLEAR.gain && (!found || price < found.price)) found = { a, b, price, count };
        }
      }
    }
    if (!found) return;
    const { a, b } = found;
    [a.at, b.at] = [b.at, a.at];
    moved += found.count;
    best = found.price;
  }
}

/** The grid that starts from where the parts stood. */
function keptGrid(root, sides, roads, old) {
  settle(root, old, old.frames.get('')?.w ?? 1, false);
  root.w ??= 1;
  root.h ??= 1;
  const { rows, high } = settleOutside(root, sides, roads, old);
  const grid = () => standing(root, sides, high, (cells, parts, column) => {
    for (const part of parts) cells.set(part.slug, { c: column, r: rows.get(part.slug), w: 1, h: 1, frame: false });
  });
  // A new part moves nothing that was there. And on the lines of last time, the places of last time are final.
  const newParts = [...leavesOf(root), ...containersOf(root), ...sides.left, ...sides.right].some((p) => p.slug && !old.parts.has(p.slug));
  if (!newParts && old.lines !== signOf(roads)) mend(root, grid, roads);
  return grid();
}

/* ---- the lines ---- */

/** One road per pair of parts, with an arrow at each end where something arrives. */
function roadsOf(map) {
  const known = new Set(map.parts.map((p) => p.slug));
  const roads = new Map();
  for (const link of map.links.filter((l) => known.has(l.from) && known.has(l.to))) {
    const [a, b] = [link.from, link.to].sort();
    const road = roads.get(`${a}|${b}`) ?? roads.set(`${a}|${b}`, { a, b, links: [], atA: false, atB: false }).get(`${a}|${b}`);
    road.links.push(link);
    road.atA ||= link.to === a;
    road.atB ||= link.to === b;
  }
  return [...roads.values()];
}

// The lines run over points on a finer grid: an odd number is the middle of a column or row, an even one the channel
// before it. So (3, 5) is the middle of cell (1, 2).

/** The places where a line can leave a part: each side of each cell it covers, one point out. */
function portsOf({ c, r, w, h }) {
  const ports = [];
  for (let row = r; row < r + h; row++) {
    const j = 2 * row + 1;
    ports.push({ side: 'left', i: 2 * c, j, dir: 'H' }, { side: 'right', i: 2 * (c + w), j, dir: 'H' });
  }
  for (let col = c; col < c + w; col++) {
    const i = 2 * col + 1;
    ports.push({ side: 'top', i, j: 2 * r, dir: 'V' }, { side: 'bottom', i, j: 2 * (r + h), dir: 'V' });
  }
  return ports;
}

/** The point on the edge of a part that goes with a port: half a step back from it. */
const edgeOf = ({ side, i, j }, slug) => ({ slug, side, i: i + ({ left: 0.5, right: -0.5 }[side] ?? 0), j: j + ({ top: 0.5, bottom: -0.5 }[side] ?? 0) });

/** The cheapest way from one part to another, over points that no block stands on. */
function route(grid, used, from, to) {
  // Between two parts of the product a line stays between its columns, so inside its frame.
  const inProduct = (cell) => cell.c >= grid.first && cell.c < grid.first + grid.width;
  const [minI, maxI] = inProduct(from) && inProduct(to) ? [2 * grid.first, 2 * (grid.first + grid.width)] : [0, 2 * grid.columns];
  const maxJ = 2 * grid.rows;
  const open = (i, j) => i >= minI && j >= 0 && i <= maxI && j <= maxJ && !grid.blocked.has(`${i},${j}`);
  const best = new Map();
  const queue = new Set();
  const visit = (i, j, dir, price, before, port) => {
    const key = `${i},${j},${dir}`;
    if (best.has(key) && best.get(key).price <= price) return;
    const state = { key, i, j, dir, price, before, port };
    best.set(key, state);
    queue.add(state);
  };
  for (const port of portsOf(from)) visit(port.i, port.j, port.dir, 1 + (used.get(`${port.i},${port.j},${port.side}`) ?? 0) * COST.used, null, port);
  const targets = portsOf(to);
  let end = null;
  while (queue.size) {
    let state = null;
    for (const s of queue) if (!state || s.price < state.price) state = s;
    queue.delete(state);
    if (end && state.price >= end.price) break;
    if (best.get(state.key) !== state) continue;
    for (const port of targets.filter((p) => p.i === state.i && p.j === state.j)) {
      const price = state.price + (port.dir === state.dir ? 0 : COST.turn) + (used.get(`${port.i},${port.j},${port.side}`) ?? 0) * COST.used;
      if (!end || price < end.price) end = { price, state, port };
    }
    for (const [i, j, dir] of [[state.i - 1, state.j, 'H'], [state.i + 1, state.j, 'H'], [state.i, state.j - 1, 'V'], [state.i, state.j + 1, 'V']]) {
      if (!open(i, j)) continue;
      const stretch = [`${state.i},${state.j}`, `${i},${j}`].sort().join('~');
      visit(i, j, dir, state.price + 1 + (dir === state.dir ? 0 : COST.turn) + (used.get(stretch) ?? 0) * COST.used, state, null);
    }
  }
  const points = [];
  let state = end.state;
  for (; state.before; state = state.before) points.unshift({ i: state.i, j: state.j });
  points.unshift({ i: state.i, j: state.j });
  return { points, start: state.port, stop: end.port };
}

/** A line from a part to itself goes out on the right and comes back in at the bottom. */
function loop({ c, r, w, h }) {
  const [right, bottom] = [2 * (c + w), 2 * (r + h)];
  const start = { side: 'right', i: right, j: bottom - 1, dir: 'H' };
  const stop = { side: 'bottom', i: right - 1, j: bottom, dir: 'V' };
  return { points: [{ i: right, j: bottom - 1 }, { i: right, j: bottom }, { i: right - 1, j: bottom }], start, stop };
}

/** Without the points in the middle of a straight piece. */
const straighten = (points) => points.filter((p, i) => {
  const [a, b] = [points[i - 1], points[i + 1]];
  return !a || !b || !((a.i === p.i && p.i === b.i) || (a.j === p.j && p.j === b.j));
});

/* ---- one arrow per neighbour of a group ---- */

/**
 * The outer group or block a part stands in, or itself, by slug: in a group within a group the outer one counts. A
 * group around everything counts as the frame of the product (`around`): what it holds are the neighbours.
 */
function unitsOf(root, sides) {
  const units = new Map([...sides.left, ...sides.right].map((p) => [p.slug, p.slug]));
  const under = (node, unit) => {
    units.set(node.slug, unit);
    for (const kid of node.kids) under(kid, unit);
  };
  const around = new Set();
  let top = root;
  while (top.kids.length === 1 && top.kids[0].kids.length) {
    top = top.kids[0];
    around.add(top.slug);
    units.set(top.slug, top.slug);
  }
  for (const kid of top.kids) under(kid, kid.slug);
  return { units, around, groups: new Set(top.kids.filter((k) => k.kids.length).map((k) => k.slug)) };
}

/**
 * What the drawing shows at rest: one arrow between two units (a group, or a block that is in none), with a head at
 * each end where one of its lines arrives. Between two blocks that is the road itself. `inside` counts per group the
 * lines between what it holds: they make no arrow.
 */
function arrowsOf(roads, { units, groups, around }) {
  const arrows = [];
  const combined = new Map();
  const inside = new Map();
  for (const road of roads) {
    const [ua, ub] = [units.get(road.a), units.get(road.b)];
    if (ua === ub && groups.has(ua)) {
      inside.set(ua, (inside.get(ua) ?? 0) + road.links.length);
    } else if ((!groups.has(ua) && !groups.has(ub)) || around.has(road.a) || around.has(road.b)) {
      // Also a line with the group around everything: an arrow cannot run from a group to the frame it stands in.
      arrows.push(road);
    } else {
      const [a, b] = [ua, ub].sort();
      let arrow = combined.get(`${a}|${b}`);
      if (!arrow) {
        arrow = { a, b, links: [], atA: false, atB: false, group: true };
        combined.set(`${a}|${b}`, arrow);
        arrows.push(arrow);
      }
      arrow.links.push(...road.links);
      for (const link of road.links) {
        arrow.atA ||= units.get(link.to) === a;
        arrow.atB ||= units.get(link.to) === b;
      }
    }
  }
  return { arrows, inside };
}

/** What a group says about the lines that are not drawn at rest. */
export const insideWords = (n) => `${n} line${n === 1 ? '' : 's'} inside`;

/** The points inside a frame: an arrow that ends on its edge never runs through it. */
function within({ c, r, w, h }) {
  const points = [];
  for (let i = 2 * c + 1; i < 2 * (c + w); i++) for (let j = 2 * r + 1; j < 2 * (r + h); j++) points.push(`${i},${j}`);
  return points;
}

/** Every road gets its points on the grid, the short ones first. `used` is what other roads took already. */
function routeAll(grid, roads, used = new Map()) {
  const blocks = [...grid.cells.values()].filter((c) => !c.frame).map((c) => `${2 * c.c + 1},${2 * c.r + 1}`);
  const use = (key) => used.set(key, (used.get(key) ?? 0) + 1);
  const far = (road) => {
    const [a, b] = [middle(grid.cells.get(road.a)), middle(grid.cells.get(road.b))];
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  };
  for (const road of [...roads].sort((x, y) => far(x) - far(y))) {
    const [from, to] = [grid.cells.get(road.a), grid.cells.get(road.b)];
    grid.blocked = new Set([...blocks, ...(road.group ? [from, to].flatMap((cell) => (cell.frame ? within(cell) : [])) : [])]);
    const { points, start, stop } = road.a === road.b ? loop(from) : route(grid, used, from, to);
    for (let i = 1; i < points.length; i++) use([`${points[i - 1].i},${points[i - 1].j}`, `${points[i].i},${points[i].j}`].sort().join('~'));
    for (const port of [start, stop]) use(`${port.i},${port.j},${port.side}`);
    road.path = straighten([edgeOf(start, road.a), ...points, edgeOf(stop, road.b)]);
  }
  return used;
}

/** Lines that would lie on each other get a lane each. Returns how many lanes each channel and middle line needs. */
function laneAll(roads) {
  const lines = new Map();
  for (const road of roads) {
    road.pieces = road.path.slice(1).map((b, i) => {
      const a = road.path[i];
      // From a frame to a part against its edge both ends are one point of the grid: then the side says which way it runs.
      const upright = a.i === b.i && (a.j !== b.j || ['top', 'bottom'].includes(a.side ?? b.side));
      const [from, to] = upright ? [a.j, b.j] : [a.i, b.i];
      const piece = { key: upright ? `i${a.i}` : `j${a.j}`, lo: Math.min(from, to), hi: Math.max(from, to), lane: 0 };
      (lines.get(piece.key) ?? lines.set(piece.key, []).get(piece.key)).push(piece);
      return piece;
    });
  }
  const count = new Map();
  for (const [key, pieces] of lines) {
    const ends = [];
    for (const piece of pieces.sort((a, b) => a.lo - b.lo || a.hi - b.hi)) {
      const free = ends.findIndex((hi) => hi < piece.lo);
      piece.lane = free < 0 ? ends.length : free;
      ends[piece.lane] = piece.hi;
    }
    count.set(key, ends.length);
  }
  return count;
}

/* ---- from the grid to the page ---- */

/** The product is a frame too: around all its cells. */
const cellOf = (node, grid) => (node.slug ? grid.cells.get(node.slug) : { c: grid.first, r: 0, w: grid.width, h: grid.rows });
const edgesOf = ({ c, r, w, h }) => ({ left: c, right: c + w, top: r, bottom: r + h });

/** The room a frame takes of its own on one side; at the top its name stands there. */
const ownMargin = (node, side, heads) => (side === 'top' ? heads.get(node.slug) : GAP.frame);

/** The room a frame takes outside its cells on one side: its own, plus that of the frames it shares that edge with. */
function marginOf(node, side, grid, heads) {
  const own = ownMargin(node, side, heads);
  const mine = edgesOf(cellOf(node, grid))[side];
  const inside = node.kids.filter((kid) => kid.kids.length && edgesOf(cellOf(kid, grid))[side] === mine);
  return own + Math.max(0, ...inside.map((kid) => marginOf(kid, side, grid, heads)));
}

/**
 * What the frames take of channel `k`: `before` its lines and `after` them. The lines stay inside the product, so
 * its own margin lies on the far side of them, and the frames in it on the near side. Where a column outside stands
 * next to the product, there is air between it and the product's frame.
 */
function takenOf(frames, k, count, startSide, endSide) {
  const taken = { before: 0, after: 0 };
  const take = (side, room) => (taken[side] = Math.max(taken[side], room));
  const [product, ...others] = frames;
  for (const f of others) {
    if (f.edge[endSide] === k) take('before', f.margin[endSide]);
    if (f.edge[startSide] === k) take('after', f.margin[startSide]);
  }
  const air = k > 0 && k < count ? GAP.air : 0;
  if (product.edge[startSide] === k) {
    taken.before += product.own[startSide] + air;
    take('after', product.margin[startSide] - product.own[startSide]);
  }
  if (product.edge[endSide] === k) {
    take('before', product.margin[endSide] - product.own[endSide]);
    taken.after += product.own[endSide] + air;
  }
  return taken;
}

/** Where each column or row starts, and the middle of each channel. */
function axis(count, sizes, lanes, key, gap, frames, [startSide, endSide]) {
  const starts = [];
  const channels = [];
  const border = []; // where the product's frame starts and ends: around its lines, not against what it holds
  const [product] = frames;
  let at = 0;
  for (let k = 0; k <= count; k++) {
    const { before, after } = takenOf(frames, k, count, startSide, endSide);
    const used = lanes.get(`${key}${2 * k}`) ?? 0;
    const room = used ? used * GAP.lane + 10 : 0;
    const wide = k === 0 || k === count ? room : Math.max(gap, room);
    channels.push(at + before + wide / 2);
    if (product.edge[startSide] === k) border[0] = at + before - product.own[startSide];
    if (product.edge[endSide] === k) border[1] = at + before + wide + product.own[endSide];
    at += before + wide + after;
    if (k < count) {
      starts.push(at);
      at += sizes[k];
    }
  }
  return { starts, channels, border, size: at, at: (i) => (i % 2 ? starts[(i - 1) / 2] + sizes[(i - 1) / 2] / 2 : channels[i / 2]) };
}

/** The lines of a frame's name: it stands on the top edge, at most as wide as the frame. */
const headOf = (name, width) => 16 * textLines(name, (width - 16) / 8.5) + 6;

/** Height of a block that holds its name, whatever else a view puts in it. */
const nameHeight = (name, width) => 18 * textLines(name, (width - 18) / 8) + 16;

/** About how wide a word of a name comes out: an m takes more than twice the room of an l. */
const wordWidth = (word) => Math.ceil([...word].reduce((sum, c) => sum + (/[mwMW]/.test(c) ? 13 : /[fijlrtI.,'-]/.test(c) ? 5 : /[A-Z]/.test(c) ? 10 : 8.2), 0));

/** The lowest width of the blocks: the longest word of their names stays whole. */
function narrowest(names) {
  const words = names.flatMap((name) => name.split(/\s+|(?<=-)/));
  return Math.max(WIDTH.min, ...words.map((word) => wordWidth(word) + INSET));
}

/** The room frames take, and what stands on each edge of the grid. */
function framesOf(root, grid, heads) {
  return containersOf(root).map((node) => {
    const cell = cellOf(node, grid);
    const margin = Object.fromEntries(SIDES.map((side) => [side, marginOf(node, side, grid, heads)]));
    const own = Object.fromEntries(SIDES.map((side) => [side, ownMargin(node, side, heads)]));
    return { node, cell, edge: edgesOf(cell), margin, own };
  });
}

/** Columns first, for the names of the frames need their width; then the rows. */
function measure(root, names, grid, lanes, width, inside) {
  const heads = new Map(containersOf(root).map((n) => [n.slug, 22]));
  const sides = framesOf(root, grid, heads);
  const columnsAt = (bw) => axis(grid.columns, Array(grid.columns).fill(bw), lanes, 'i', GAP.x, sides, ['left', 'right']);
  const spare = width - columnsAt(0).size;
  const min = narrowest([...grid.cells].filter(([, cell]) => !cell.frame).map(([slug]) => names.get(slug)));
  const bw = Math.min(WIDTH.max, Math.max(min, Math.floor(spare / grid.columns)));
  const x = columnsAt(bw);

  const acrossOf = ({ cell, margin }) => ({ x: x.starts[cell.c] - margin.left, w: x.starts[cell.c + cell.w - 1] + bw - x.starts[cell.c] + margin.left + margin.right });
  for (const frame of sides) {
    const note = inside.has(frame.node.slug) ? `, ${insideWords(inside.get(frame.node.slug))}` : '';
    heads.set(frame.node.slug, headOf(`${names.get(frame.node.slug)}${note}`, acrossOf(frame).w));
  }
  const frames = framesOf(root, grid, heads);

  const heights = Array(grid.rows).fill(HIGH);
  for (const [slug, cell] of grid.cells) if (!cell.frame) heights[cell.r] = Math.max(heights[cell.r], nameHeight(names.get(slug), bw));
  const y = axis(grid.rows, heights, lanes, 'j', GAP.y, frames, ['top', 'bottom']);

  const rects = new Map(frames.map((f) => {
    const top = y.starts[f.cell.r] - f.margin.top;
    const bottom = y.starts[f.cell.r + f.cell.h - 1] + heights[f.cell.r + f.cell.h - 1] + f.margin.bottom;
    return [f.node.slug, { ...acrossOf(f), y: top, h: bottom - top, head: heads.get(f.node.slug) }];
  }));
  const [[left, right], [top, bottom]] = [x.border, y.border];
  rects.set(null, { x: left, y: top, w: right - left, h: bottom - top, head: heads.get(null) });
  return { bw, x, y, heights, rects };
}

/** The points of a road on the page: each piece in its lane, and an end on the edge of its part. */
function pointsOf(road, lanes, rects, boxes, x, y, sizes) {
  const offset = (piece) => {
    const n = lanes.get(piece.key);
    const i = Number(piece.key.slice(1));
    // In the middle of a cell the lines share the side of a block.
    const room = i % 2 ? (piece.key[0] === 'i' ? sizes.bw : sizes.heights[(i - 1) / 2]) - 16 : Infinity;
    return (piece.lane - (n - 1) / 2) * Math.min(GAP.lane, room / Math.max(1, n - 1));
  };
  return road.path.map((point, k) => {
    const pieces = [road.pieces[k - 1], road.pieces[k]].filter(Boolean);
    const upright = pieces.find((p) => p.key[0] === 'i');
    const level = pieces.find((p) => p.key[0] === 'j');
    const rect = point.side ? boxes.get(point.slug) ?? rects.get(point.slug) : null;
    const onEdge = rect && { left: [rect.x, null], right: [rect.x + rect.w, null], top: [null, rect.y], bottom: [null, rect.y + rect.h] }[point.side];
    return [
      onEdge?.[0] ?? x.at(upright ? Number(upright.key.slice(1)) : point.i) + (upright ? offset(upright) : 0),
      onEdge?.[1] ?? y.at(level ? Number(level.key.slice(1)) : point.j) + (level ? offset(level) : 0),
    ].map((n) => Math.round(n * 10) / 10);
  });
}

/** The room of a number on an arrow. */
const countBox = ([x, y], n) => ({ x: x - (5 + 4 * String(n).length), y: y - 8, w: 10 + 8 * String(n).length, h: 16 });
const meets = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Whether a line of the drawing runs through a box. */
export const lineMeets = ({ points }, box) => points.slice(1).some(([x2, y2], i) => {
  const [x1, y1] = points[i];
  return meets(box, { x: Math.min(x1, x2) - 0.5, y: Math.min(y1, y2) - 0.5, w: Math.abs(x2 - x1) + 1, h: Math.abs(y2 - y1) + 1 });
});

/** The room of the head at each end where a line arrives (the measures of public/drawing-view.js). */
const headBoxes = ({ points, atA, atB }) => [atA && [points[0], points[1]], atB && [points.at(-1), points.at(-2)]].filter(Boolean).map(([[x, y], from]) => {
  const [dx, dy] = [Math.sign(from[0] - x), Math.sign(from[1] - y)];
  return { x: x + Math.min(0, dx * 7) - (dx ? 0 : 3.5), y: y + Math.min(0, dy * 7) - (dy ? 0 : 3.5), w: 7, h: 7 };
});

/** The points every 3px along a line, those closest to its middle first, each with whether the line runs level there. */
function along(points) {
  const spots = [];
  let far = 0;
  for (let i = 1; i < points.length; i++) {
    const [[x1, y1], [x2, y2]] = [points[i - 1], points[i]];
    const long = Math.abs(x2 - x1) + Math.abs(y2 - y1);
    for (let t = 0; t < long; t += 3) spots.push({ at: [x1 + ((x2 - x1) * t) / long, y1 + ((y2 - y1) * t) / long], level: y1 === y2, far: far + t });
    far += long;
  }
  // Not at its ends, where it touches a part.
  const off = (spot) => (spot.far < 12 || spot.far > far - 12 ? far : 0) + Math.abs(spot.far - far / 2);
  return spots.sort((a, b) => off(a) - off(b));
}

/** The two places next to a point of a line, clear of it and of its heads. */
const beside = ({ at: [x, y], level }, n) => [-1, 1].map((side) => {
  const { w, h } = countBox([x, y], n);
  return level ? [x, y + side * (h / 2 + 4)] : [x + side * (w / 2 + 4), y];
});

/**
 * In a drawing with a group, gives every line of more than one the place of its number: on the line, on no block, name,
 * arrow head or other number, and where there is room also on no other arrow. A line too short for that has it next to
 * it, clear of every other, and else `count` is null: then it is only read aloud. So a line without `count` is one.
 * Those of `arrows`, seen at rest, choose first; then those of `behind`, seen when pointed at or marked.
 */
function placeCounts(arrows, behind, { boxes, frames, product, sides }) {
  if (!frames.size) return;
  const names = [...boxes.values()];
  for (const r of [...frames.values(), product]) names.push({ x: r.x + 8, y: r.y + 3, w: r.w - 16, h: r.head - 3 });
  for (const column of [sides.left, sides.right]) if (column) names.push({ x: column.x, y: 4, w: column.w, h: 16 });
  // The shortest first: a short arrow has few places, a long one can move up.
  const long = (arrow) => arrow.points.slice(1).reduce((sum, [x, y], i) => sum + Math.abs(x - arrow.points[i][0]) + Math.abs(y - arrow.points[i][1]), 0);
  const many = (lines) => lines.filter((a) => a.links.length > 1).sort((a, b) => long(a) - long(b));
  // A view with its own lines draws every road on its own, so a road keeps clear of all of them.
  const drawn = [...arrows, ...behind];
  for (const arrow of [...many(arrows), ...many(behind)]) {
    const n = arrow.links.length;
    const next = arrow.group ? arrows : drawn;
    const taken = [...names, ...next.flatMap(headBoxes)];
    const free = (at) => !taken.some((r) => meets(countBox(at, n), r));
    const alone = (at) => free(at) && !next.some((other) => other !== arrow && lineMeets(other, countBox(at, n)));
    const spots = along(arrow.points);
    const on = spots.map((spot) => spot.at);
    const at = on.find(alone) ?? on.find(free) ?? spots.flatMap((spot) => beside(spot, n)).find((spot) => alone(spot) && !lineMeets(arrow, countBox(spot, n)));
    arrow.count = at?.map((v) => Math.round(v * 10) / 10) ?? null;
    if (at) names.push(countBox(at, n));
  }
}

/**
 * The drawing of a parsed map. `boxes` are the blocks and `frames` the parts that hold others, by the slug of the
 * part; `holds` says what each frame holds (null is the product) and `outside` what stands left and right, both in
 * the order they are read. `product` is the frame of the product, `sides` the columns outside, and `roads` the lines,
 * one per pair of parts. `arrows` is what stands there at rest (see arrowsOf), with `count` the place of its number
 * where it stands for more than one line (null: no room, see placeCounts), and `inside` how many lines each group
 * holds. All have their places at once, so showing the one or the other moves nothing. `memory` is what draw() said of
 * the places last time; the one it gives back is what to keep.
 */
export function draw(map, { width = 880, name = '', memory = '' } = {}) {
  const sides = { left: map.parts.filter((p) => p.outside && p.place === 'left'), right: map.parts.filter((p) => p.outside && p.place !== 'left') };
  const roads = roadsOf(map);
  const root = treeOf(map);
  const old = recall(memory, map);
  let grid;
  if (old) grid = keptGrid(root, sides, roads, old);
  else {
    const inner = leavesOf(root).length;
    size(root, inner <= 2 ? 1 : inner <= 6 ? 2 : inner <= 12 ? 3 : 4);
    root.w ??= 1;
    grid = arrange(root, sides, roads);
  }
  const { arrows, inside } = arrowsOf(roads, unitsOf(root, sides));
  // What is seen at rest finds its way first. The lines behind it share the grid, so each has a lane of its own.
  const drawn = [...arrows, ...roads.filter((road) => !arrows.includes(road))];
  routeAll(grid, drawn.slice(arrows.length), routeAll(grid, arrows));
  const lanes = laneAll(drawn);
  const names = new Map([[null, name], ...map.parts.map((p) => [p.slug, p.name])]);
  const { bw, x, y, heights, rects } = measure(root, names, grid, lanes, width, inside);

  const boxes = new Map();
  for (const [slug, c] of grid.cells) if (!c.frame) boxes.set(slug, { x: x.starts[c.c], y: y.starts[c.r], w: bw, h: heights[c.r] });
  const product = rects.get(null);
  rects.delete(null);
  for (const road of drawn) {
    road.points = pointsOf(road, lanes, rects, boxes, x, y, { bw, heights });
    delete road.path;
    delete road.pieces;
  }
  const sideColumn = (at) => ({ x: x.starts[at], w: bw });
  const columns = { left: sides.left.length ? sideColumn(0) : null, right: sides.right.length ? sideColumn(grid.columns - 1) : null };
  placeCounts(arrows, drawn.slice(arrows.length), { boxes, frames: rects, product, sides: columns });
  // Row by row, then from left to right.
  const inReading = (slugs) => [...slugs].sort((a, b) => grid.cells.get(a).r - grid.cells.get(b).r || grid.cells.get(a).c - grid.cells.get(b).c);
  const holds = new Map(containersOf(root).map((n) => [n.slug, inReading(n.kids.map((k) => k.slug))]));
  return {
    width: Math.ceil(x.size),
    height: Math.ceil(y.size),
    product,
    sides: columns,
    boxes,
    frames: rects,
    holds,
    outside: { left: inReading(sides.left.map((p) => p.slug)), right: inReading(sides.right.map((p) => p.slug)) },
    roads,
    arrows,
    inside,
    memory: remember(root, grid, sides, roads),
  };
}
