// "Where does it run?" of the whole product: in the drawing each part says its place, only the lines from one place to
// another are drawn, and the panel lists the places. Nothing says whether something runs right now. Text in, text out.
import { inReading } from './drawing-view.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { byPlace, notKnownHtml } from './part-runs.js';
import { setOf } from './specs-panel.js';

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const andList = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? ''));

/** The places with their parts, and the parts without one, all in the order of the drawing. */
export function placesOfProduct(map, order) {
  const inner = order.filter((slug) => !map.parts.find((p) => p.slug === slug).outside);
  const groups = byPlace(map, inner);
  return { places: groups.filter(([runs]) => runs), unknown: groups.find(([runs]) => !runs)?.[1] ?? [] };
}

/** The lines inside the product with an end whose place is not known, each pair of parts once. */
export function unplacedLines(map) {
  const of = new Map(map.parts.map((p) => [p.slug, p]));
  const pairs = new Map();
  for (const l of map.links) {
    const [from, to] = [of.get(l.from), of.get(l.to)];
    const key = [l.from, l.to].sort().join(' ');
    if (!from.outside && !to.outside && !(from.runs && to.runs) && !pairs.has(key)) pairs.set(key, [from.name, to.name]);
  }
  return [...pairs.values()];
}

/** Is a road of the drawing from one known place to another? */
export const crosses = (map, road) => {
  const [a, b] = [road.a, road.b].map((slug) => map.parts.find((p) => p.slug === slug).runs);
  return Boolean(a && b && a !== b);
};

export function runsOfProduct(map, c, { places }) {
  if (!map.parts.some((p) => p.runs)) return { list: notKnownHtml(map, 'the parts run', 'a part', 'no places and no lines') };
  const found = placesOfProduct(map, inReading(places));
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const lines = places.roads.filter((road) => crosses(map, road)).length;
  const on = (slug) => Boolean(c.place) && part(slug).runs === c.place;
  const who = (slug, key) => c.who(part(slug), `part-${key}-${slug}`);
  const list = found.places.map(([runs, slugs], i) => `<li><button type="button" class="quiet pr-pick" id="specs-place-${i}" data-specs-go="${esc(String(new URLSearchParams({ place: c.place === runs ? '' : runs })))}" data-focus="specs-place-${i}" aria-pressed="${c.place === runs}">${esc(runs)} <span class="muted">${many(slugs.length, 'part')}</span></button><ul class="pr-on">${slugs.map((s) => `<li>${who(s, 'place')}</li>`).join('')}</ul></li>`).join('');
  const unplaced = unplacedLines(map);
  const rest = found.unknown.length
    ? `<div><h4>Not known</h4><p>The map does not say where ${andList(found.unknown.map((s) => who(s, 'unknown')))} ${found.unknown.length === 1 ? 'runs' : 'run'}.</p>${
      unplaced.length ? `<p class="muted">So these lines are not drawn here: ${unplaced.map(([a, b]) => `${esc(a)} – ${esc(b)}`).join('; ')}. You find them in “What is it made of?”</p>` : ''}</div>`
    : '';
  const idle = `<aside class="d-panel pr-panel" aria-label="Where it runs"><div><h3>Where it runs</h3><p>${many(found.places.length, 'place')}. A line means: this goes from one place to another.</p></div><ul class="pr-list">${list}</ul>${rest}</aside>`;
  // With a place chosen its parts stand out, and the frames around them are not calm.
  const near = new Set(map.parts.filter((p) => on(p.slug)).map((p) => p.slug));
  const marks = !c.place ? null : {
    near,
    mark: (slug) => (near.has(slug) ? 'near' : [...setOf(map, slug)].some((s) => near.has(s)) ? '' : 'calm'),
    road: (road) => (near.has(road.a) || near.has(road.b) ? 'd-strong' : 'd-calm'),
  };
  const other = [...found.unknown, ...map.parts.filter((p) => p.outside).map((p) => p.slug)];
  return {
    caption: `<strong>${!c.place ? 'The whole product' : esc(c.place)}</strong> <span class="muted">${many(found.places.length, 'place')} and ${many(lines, 'line')} between them</span>`,
    line: (road) => (crosses(map, road) ? {} : null),
    only: true,
    marks,
    idle,
    says: (slug) => {
      const { outside, runs } = part(slug);
      if (outside) return undefined;
      if (!runs) return markHtml('later', 'Not known');
      // A small block or frame shows the start of a long name; the panel has it whole.
      return runs.length > 14 ? [esc(runs), `${esc(runs.slice(0, 13).trimEnd())}…`] : esc(runs);
    },
    other: other.map((slug) => `<li>${who(slug, 'other')} <span class="muted">${part(slug).outside ? 'outside' : 'place not known'}</span></li>`),
  };
}
