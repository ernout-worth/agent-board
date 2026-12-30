// Puts the drawing of public/drawing.js on the page. It knows no view: the caller says, per part and per line, how it
// looks and what it says. Narrow, the same elements are a list without lines (public/drawing.css).
import { insideWords, lineMeets, textLines } from './drawing.js';
import { esc } from './markdown.js';

const CORNER = 6;
const TIP = { long: 7, half: 3.5 };
const px = (n) => `${Math.round(n * 10) / 10}px`;
const spot = ({ x, y, w, h }) => ` style="--x:${px(x)};--y:${px(y)};--w:${px(w)}${h == null ? '' : `;--h:${px(h)}`}"`;

/** A point `length` from `from` on the way to `to`. */
const towards = (from, to, length) => {
  const far = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  return from.map((v, i) => Math.round((v + ((to[i] - v) * length) / far) * 10) / 10);
};

/** Straight pieces with round corners. */
function pathOf(points) {
  let d = `M${points[0]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [before, corner, after] = [points[i - 1], points[i], points[i + 1]];
    const near = (other) => towards(corner, other, Math.min(CORNER, Math.hypot(other[0] - corner[0], other[1] - corner[1]) / 2));
    d += `L${near(before)}Q${corner} ${near(after)}`;
  }
  return `${d}L${points.at(-1)}`;
}

/** The arrow head where the line arrives at `end`, coming from `from`. */
function tipOf(end, from) {
  const base = towards(end, from, TIP.long);
  const [dx, dy] = [end[0] - base[0], end[1] - base[1]];
  const wing = (sign) => [base[0] - (sign * dy * TIP.half) / TIP.long, base[1] + (sign * dx * TIP.half) / TIP.long].map((n) => Math.round(n * 10) / 10);
  return `M${end}L${wing(1)}L${wing(-1)}Z`;
}

/** How an element changes with what is pointed at (public/drawing-point.js), as attributes. */
const pointed = (data = {}) => Object.entries(data).filter(([, value]) => value).map(([name, value]) => ` data-${name}="${esc(value)}"`).join('');

function lineSvg(road, look) {
  const { points } = road;
  // A road goes from `a` to `b`: its first point is at `a`.
  const { atA = road.atA, atB = road.atB } = look;
  const tips = [atA && tipOf(points[0], points[1]), atB && tipOf(points.at(-1), points.at(-2))].filter(Boolean);
  const paths = `<path class="d-road ${look.cls ?? ''}" data-ends="${esc(`${road.a} ${road.b}`)}" d="${pathOf(points)}"/>${tips.map((d) => `<path class="d-tip ${look.cls ?? ''}" d="${d}"/>`).join('')}`;
  return look.data ? `<g${pointed(look.data)}>${paths}</g>` : paths;
}

/** The arrows at rest first, then each line that is only part of one of them. */
const allLines = (places) => [...places.arrows, ...places.roads.filter((road) => !places.arrows.includes(road))];

const rectSvg = (cls, { x, y, w, h }) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/>`;

function svgHtml(places, lines) {
  // The strong lines are drawn last, so no calm one runs over them.
  const drawn = allLines(places).map((road) => [road, lines(road)]).filter(([, look]) => look).sort((a, b) => Number(a[1].cls === 'd-strong') - Number(b[1].cls === 'd-strong'));
  return `<svg class="d-svg" width="${places.width}" height="${places.height}" aria-hidden="true">${rectSvg('d-product', places.product)}${
    [...places.frames.values()].map((r) => rectSvg('d-frame', r)).join('')}${drawn.map(([road, look]) => lineSvg(road, look)).join('')}</svg>`;
}

/** Whether the first sentence still fits under the name in a block. */
const fits = (part, { w, h }) => 18 * textLines(part.name, (w - 18) / 8) + 16.4 * textLines(part.aboutText, (w - 18) / 6.6) + 14 <= h;

/** A note is HTML; only its words take room. */
const textOf = (html) => html.replace(/<[^>]+>/g, ' ');

/** Whether a note fits behind the name of a frame, on the lines that the drawing keeps for its head. It is never cut in two. */
function fitsHead(name, note, frame) {
  const perLine = (frame.w - 16) / 7.5;
  const long = textOf(note).trim().length + 2;
  const lines = textLines(name, perLine);
  return (lines === 1 && name.length + long < perLine) || (long < perLine && lines + 1 <= Math.floor((frame.head - 6) / 16));
}

/** What every part says, in the drawing and in the narrow list: its first sentence and what it talks to. A `note` takes the place of the sentence. */
const saysHtml = (part, shown) => `<span class="visually-hidden">, ${esc(part.kindWords)}${part.marked ? ', marked' : ''}. </span>${part.note ? `<span class="d-about d-note">${part.note}</span>` : `<span class="d-about${shown ? '' : ' d-cut'}">${part.about}</span>`}<span class="d-talks">${esc(part.talks)}</span>`;

const buttonAttrs = (part, slug) => `type="button" id="${esc(part.id)}" data-choose-part="${esc(slug)}"`;

/**
 * How many lines a view draws at rest, as the drawing says it: what the numbers on its arrows add up to. Without a group
 * the drawing has no numbers, and two lines between the same two parts are one. `draws(road)`: whether the view draws it.
 */
export const linesIn = (places, draws) => places.roads.filter(draws).reduce((sum, road) => sum + (places.frames.size ? road.links.length : 1), 0);

/** The numbers of the arrows that stand for more than one line, with their words for a screen reader. Without a place only the words. */
function countsHtml(places, line, nameOf) {
  const items = allLines(places).filter((arrow) => arrow.count !== undefined).flatMap((arrow) => {
    const look = line(arrow);
    const count = (look?.links ?? arrow.links).length;
    // One line has no number, also where the view leaves the others of this arrow out.
    if (!look || count < 2) return [];
    const words = `<span class="visually-hidden">${count} lines between ${esc(nameOf(arrow.a))} and ${esc(nameOf(arrow.b))}</span>`;
    const place = arrow.count && ` style="--x:${px(arrow.count[0])};--y:${px(arrow.count[1])}"`;
    return `<li class="${look.cls ?? ''}${place ? '' : ' d-aloud'}"${pointed(look.data)}${place ?? ''}>${place ? `<span aria-hidden="true">${count}</span>` : ''}${words}</li>`;
  });
  return items.length ? `<ul class="d-counts">${items.join('')}</ul>` : '';
}

/** A part: a block, or a frame with its name on the top edge and what it holds in it. */
function partHtml(places, slug, part, clear) {
  const me = part(slug);
  const cls = me.mark ? ` d-${me.mark}` : '';
  const box = places.boxes.get(slug);
  // A note can come with shorter forms, the longest first. The first that fits is seen; the whole one is always read.
  const notes = [me.note || []].flat();
  const seen = (fitting) => {
    const note = notes.find(fitting) ?? '';
    const rest = notes.length && note !== notes[0] ? `<span class="visually-hidden">${notes[0]}</span>` : '';
    return [note && rest ? `<span aria-hidden="true">${note}</span>` : note, rest];
  };
  const point = pointed(me.point);
  if (box) {
    const [note, rest] = seen((n) => fits({ name: me.name, aboutText: textOf(n) }, box));
    return `<li><button class="d-box d-${me.kind}${cls}" ${buttonAttrs(me, slug)}${spot(box)}${point}><strong>${esc(me.name)}</strong>${
      saysHtml({ ...me, note, about: notes.length ? '' : me.about }, fits(me, box))}${rest}</button></li>`;
  }
  const frame = places.frames.get(slug);
  const inside = me.inside && places.inside.has(slug) ? `<span class="d-inside">, ${insideWords(places.inside.get(slug))}</span>` : '';
  // A note of a frame stands behind the name, on its line or on one more where the frame has room for that. Else its
  // shortest form stands on the lower edge, on the right, where it covers no name and no block: only when no line is there.
  const last = notes.length > 1 && !notes.some((n) => fitsHead(me.name, n, frame)) ? notes.at(-1) : '';
  const wide = textOf(last).length * 6 + 10;
  const short = wide < frame.w - 16 && clear({ x: frame.x + frame.w - 8 - wide, y: frame.y + frame.h - 8, w: wide, h: 16 }) ? last : '';
  const [edge, rest] = seen((n) => (short ? n === short : fitsHead(me.name, n, frame)));
  const low = short ? ` d-low" style="--x:${px(frame.w - 16)};--y:${px(frame.h - 3)}` : '';
  return `<li class="d-holder"><button class="d-name d-${me.kind}${cls}" ${buttonAttrs(me, slug)}${spot({ x: frame.x + 8, y: frame.y + 3, w: frame.w - 16 })}${point}><strong>${esc(me.name)}</strong>${inside}${saysHtml({ ...me, note: '', about: notes.length ? '' : me.about }, false)}${edge ? `<span class="d-edge${low}"> ${edge}</span>` : ''}${rest}</button><ul>${
    places.holds.get(slug).map((s) => partHtml(places, s, part, clear)).join('')}</ul></li>`;
}

/** The slugs of everything in the drawing, in the order it is read: outside left, the product row by row, outside right. */
export function inReading(places) {
  const within = (slugs) => slugs.flatMap((slug) => [slug, ...within(places.holds.get(slug) ?? [])]);
  return [...places.outside.left, ...within(places.holds.get(null)), ...places.outside.right];
}

/**
 * `places`: what draw() gave. `looks`: { name, part(slug) -> { kind, kindWords, name, id, marked, mark ('chosen',
 * 'near', 'calm' or ''), note (HTML, instead of the sentence), about (HTML), aboutText, talks, inside (whether a
 * group says how many lines it holds), point (data attributes) }, line(road) -> { cls, data, atA, atB, links } or null
 * when this road is not drawn; it is asked for every arrow of places.arrows and every other road. Without atA and atB
 * every line of the road gives heads, and without links its number counts them all }.
 */
export function drawingHtml(places, { name, part, line }) {
  // Also of a line that only shows when you point, and of its number.
  const drawn = allLines(places).filter(line);
  const clear = (box) => !drawn.some((road) => lineMeets(road, box) || (road.count && Math.abs(road.count[0] - box.x - box.w / 2) < box.w / 2 + 14 && Math.abs(road.count[1] - box.y - box.h / 2) < box.h / 2 + 8));
  const parts = (slugs) => slugs.map((slug) => partHtml(places, slug, part, clear)).join('');
  const head = (column, words, more) => `<span class="d-head"${spot({ x: column.x, y: 4, w: column.w })}>${words}<span class="d-narrow">${more}</span></span>`;
  const side = (at, more) => (places.sides[at] ? `<li class="d-group">${head(places.sides[at], 'Outside', more)}<ul>${parts(places.outside[at])}</ul></li>` : '');
  const { x, y, w } = places.product;
  return `<div class="d-scroll"><div class="d-draw" role="group" aria-label="Drawing of ${esc(name)}" style="--w:${places.width}px;--h:${places.height}px">${svgHtml(places, line)}<ul class="d-parts">${
    side('left', ', comes in from')}<li class="d-group"><span class="d-head d-product-name"${spot({ x: x + 10, y: y + 3, w: w - 20 })}>${esc(name)}</span><ul>${parts(places.holds.get(null))}</ul></li>${
    side('right', ', goes out to')}</ul>${countsHtml(places, line, (slug) => part(slug).name)}</div></div>`;
}
