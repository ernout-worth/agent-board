// Where every part of the map stands in the one drawing of Specs, and how its lines run. The parsed map goes in,
// places and lines come out: no page, no measuring, nothing by chance, so the same map always gives the same drawing.
//
// Parts stand on a grid. What is outside has a column left or right; the rest stands between them, and a part that
// holds others is a rectangle of cells around them. A line runs over the channels between the cells, so never through
// a block. Lines that share a channel get a lane each, and a channel is as wide as its lanes need.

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

/** The whole grid for the order the frames have now. */
function gridOf(root, sides, roads) {
  for (const node of containersOf(root).reverse()) if (node.order) pack(node);
  const first = sides.left.length ? 1 : 0;
  const rows = Math.max(root.h ?? 1, sides.left.length, sides.right.length);
  const cells = cellsIn(root, first, 0);
  const columns = first + root.w + (sides.right.length ? 1 : 0);
  placeSide(cells, sides.left, 0, roads, rows);
  placeSide(cells, sides.right, columns - 1, roads, rows);
  return { cells, columns, rows, first, width: root.w };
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

/** Every road gets its points on the grid, the short ones first. */
function routeAll(grid, roads) {
  grid.blocked = new Set([...grid.cells.values()].filter((c) => !c.frame).map((c) => `${2 * c.c + 1},${2 * c.r + 1}`));
  const used = new Map();
  const use = (key) => used.set(key, (used.get(key) ?? 0) + 1);
  const far = (road) => {
    const [a, b] = [middle(grid.cells.get(road.a)), middle(grid.cells.get(road.b))];
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  };
  for (const road of [...roads].sort((x, y) => far(x) - far(y))) {
    const [from, to] = [grid.cells.get(road.a), grid.cells.get(road.b)];
    const { points, start, stop } = road.a === road.b ? loop(from) : route(grid, used, from, to);
    for (let i = 1; i < points.length; i++) use([`${points[i - 1].i},${points[i - 1].j}`, `${points[i].i},${points[i].j}`].sort().join('~'));
    for (const port of [start, stop]) use(`${port.i},${port.j},${port.side}`);
    road.path = straighten([edgeOf(start, road.a), ...points, edgeOf(stop, road.b)]);
  }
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
function measure(root, names, grid, lanes, width) {
  const heads = new Map(containersOf(root).map((n) => [n.slug, 22]));
  const sides = framesOf(root, grid, heads);
  const columnsAt = (bw) => axis(grid.columns, Array(grid.columns).fill(bw), lanes, 'i', GAP.x, sides, ['left', 'right']);
  const spare = width - columnsAt(0).size;
  const min = narrowest([...grid.cells].filter(([, cell]) => !cell.frame).map(([slug]) => names.get(slug)));
  const bw = Math.min(WIDTH.max, Math.max(min, Math.floor(spare / grid.columns)));
  const x = columnsAt(bw);

  const acrossOf = ({ cell, margin }) => ({ x: x.starts[cell.c] - margin.left, w: x.starts[cell.c + cell.w - 1] + bw - x.starts[cell.c] + margin.left + margin.right });
  for (const frame of sides) heads.set(frame.node.slug, headOf(names.get(frame.node.slug), acrossOf(frame).w));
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

/**
 * The drawing of a parsed map. `boxes` are the blocks and `frames` the parts that hold others, by the slug of the
 * part; `holds` says what each frame holds (null is the product) and `outside` what stands left and right, both in
 * the order they are read. `product` is the frame of the product, `sides` the columns outside, and `roads` the lines,
 * one per pair of parts.
 */
export function draw(map, { width = 880, name = '' } = {}) {
  const sides = { left: map.parts.filter((p) => p.outside && p.place === 'left'), right: map.parts.filter((p) => p.outside && p.place !== 'left') };
  const roads = roadsOf(map);
  const root = treeOf(map);
  const inner = leavesOf(root).length;
  size(root, inner <= 2 ? 1 : inner <= 6 ? 2 : inner <= 12 ? 3 : 4);
  root.w ??= 1;
  const grid = arrange(root, sides, roads);
  routeAll(grid, roads);
  const lanes = laneAll(roads);
  const names = new Map([[null, name], ...map.parts.map((p) => [p.slug, p.name])]);
  const { bw, x, y, heights, rects } = measure(root, names, grid, lanes, width);

  const boxes = new Map();
  for (const [slug, c] of grid.cells) if (!c.frame) boxes.set(slug, { x: x.starts[c.c], y: y.starts[c.r], w: bw, h: heights[c.r] });
  const product = rects.get(null);
  rects.delete(null);
  for (const road of roads) {
    road.points = pointsOf(road, lanes, rects, boxes, x, y, { bw, heights });
    delete road.path;
    delete road.pieces;
  }
  // Row by row, then from left to right.
  const inReading = (slugs) => [...slugs].sort((a, b) => grid.cells.get(a).r - grid.cells.get(b).r || grid.cells.get(a).c - grid.cells.get(b).c);
  const holds = new Map(containersOf(root).map((n) => [n.slug, inReading(n.kids.map((k) => k.slug))]));
  const column = (at) => ({ x: x.starts[at], w: bw });
  return {
    width: Math.ceil(x.size),
    height: Math.ceil(y.size),
    product,
    sides: { left: sides.left.length ? column(0) : null, right: sides.right.length ? column(grid.columns - 1) : null },
    boxes,
    frames: rects,
    holds,
    outside: { left: inReading(sides.left.map((p) => p.slug)), right: inReading(sides.right.map((p) => p.slug)) },
    roads,
  };
}
