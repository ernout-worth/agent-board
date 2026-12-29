// "Where does it run?" of one part: the place it runs on with the other parts there, and what comes from and goes to
// another place. Where the map does not say, it says "Not known". Text in, text out.
import { inReading } from './drawing-view.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { linesOf, setOf } from './specs-panel.js';

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What a part can do about a place that is not known. `what` says of what it is not known. */
export function notKnownHtml(map, what, under, draws = 'no other parts here') {
  const example = map.parts.find((p) => p.runs)?.runs ?? 'Web server';
  return `<div class="pr-none"><p>${markHtml('later', 'Not known')}</p><p>The map does not say where ${what}, so the board draws ${draws}.</p><p>The architect can add one line under ${under} in docs/map.md, such as <code>- runs: ${esc(example)}</code>. You don’t have to do anything.</p></div>`;
}

/** The places of these parts, in the order of the drawing, each with its parts; `null`, the parts without one, last. */
export function byPlace(map, slugs) {
  const places = new Map();
  for (const slug of slugs) {
    const runs = map.parts.find((p) => p.slug === slug).runs;
    if (!places.has(runs)) places.set(runs, []);
    places.get(runs).push(slug);
  }
  return [...places].sort((a, b) => (a[0] === null) - (b[0] === null));
}

/**
 * Where the lines of a part go. `here`: the other parts on its place, with the lines to each. `from` and `to`: per other
 * place who gives to the part and who gets from it. `outside`: its lines to what stands outside the product.
 */
export function runsOfPart(map, slug, order) {
  const of = new Map(map.parts.map((p) => [p.slug, p]));
  const place = of.get(slug).runs;
  const lines = linesOf(map, slug);
  const blocks = (some) => order.filter((s) => some.some((l) => l.near === s)).map((near) => ({ near, lines: some.filter((l) => l.near === near) }));
  const inside = lines.filter((l) => !of.get(l.near).outside);
  const away = inside.filter((l) => of.get(l.near).runs !== place);
  const side = (gives) => byPlace(map, blocks(away.filter((l) => l.gives === gives)).map((b) => b.near))
    .map(([runs, slugs]) => ({ place: runs, blocks: blocks(away.filter((l) => l.gives === gives && slugs.includes(l.near))) }));
  const there = order.filter((s) => s !== slug && !of.get(s).outside && of.get(s).runs === place);
  return {
    here: there.map((near) => ({ near, lines: inside.filter((l) => l.near === near) })),
    self: inside.filter((l) => l.near === slug),
    from: side(true),
    to: side(false),
    outside: blocks(lines.filter((l) => of.get(l.near).outside)),
  };
}

/** What a neighbour does in a line, seen from the part in the middle: it gives or it gets. */
const said = (c, l) => `<li><span class="muted">${l.gives ? 'gives' : 'gets'}</span> ${l.link.text ? c.inl(l.link.text) : 'something the map does not name'}</li>`;
const saidList = (c, lines) => (lines.length ? `<ul>${lines.map((l) => said(c, l)).join('')}</ul>` : '');

function sideHtml(map, c, groups, key, title, nothing) {
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const block = (b) => `<li class="pr-part">${c.who(part(b.near), `part-${key}-${b.near}`)}${saidList(c, b.lines)}</li>`;
  return `<section class="pr-side pr-${key}" aria-labelledby="pr-${key}-title"><h3 id="pr-${key}-title">${title}</h3>${
    groups.length ? groups.map((g) => `<div><h4>${g.place ? esc(g.place) : 'Place not known'}</h4><ul>${g.blocks.map(block).join('')}</ul></div>`).join('') : `<p class="muted">${nothing}</p>`}</section>`;
}

/** A group: a frame per place with its parts on it. */
function groupHtml(map, c, part, slugs) {
  const groups = byPlace(map, slugs);
  const known = groups.filter(([runs]) => runs);
  const unknown = groups.find(([runs]) => !runs)?.[1].length ?? 0;
  if (!known.length) return notKnownHtml(map, `the parts of ${esc(part.name)} run`, esc(part.name));
  // "Not in one place" is said only when the map names two: of a part without a place nothing is guessed.
  const placed = slugs.length - unknown;
  const some = unknown ? `${placed} of its ${many(slugs.length, 'part')}` : `its ${many(slugs.length, 'part')}`;
  const rest = unknown ? `; of ${unknown} the map does not say it` : '';
  const head = known.length > 1
    ? `${esc(part.name)} does not run in one place: ${some} are on ${many(known.length, 'place')}${rest}.`
    : unknown ? `${some} ${placed === 1 ? 'runs' : 'run'} on ${esc(known[0][0])}${rest}.`
      : `${slugs.length === 1 ? 'Its one part runs' : `All its ${slugs.length} parts run`} on ${esc(known[0][0])}.`;
  const frame = ([runs, some]) => `<li class="pr-place"><h3>${runs ? esc(runs) : 'Not known'}</h3><p class="muted">${many(some.length, 'part')} of ${esc(part.name)}</p><ul class="pr-parts">${
    some.map((s) => `<li class="pr-part">${c.who(map.parts.find((p) => p.slug === s), `part-group-${s}`)}</li>`).join('')}</ul></li>`;
  return `<p>${head}</p><ul class="pr-places">${groups.map(frame).join('')}</ul>`;
}

/** The view of one part. */
export function runsOfOne(map, c, part, places) {
  const name = esc(part.name);
  const toIo = '<button type="button" class="d-link" data-specs-go="view=io" data-focus="view-io">What goes in and out?</button>';
  if (part.outside) return `<div class="pr-none"><p>Stands outside ${esc(c.name)}, so it does not run on a place of ours.</p><p>The map gives a place only to parts of the product. What it gives and gets is in ${toIo}</p></div>`;
  if (!map.parts.some((p) => p.runs)) return notKnownHtml(map, `${name} runs`, name);
  const order = inReading(places);
  const set = setOf(map, part.slug);
  if (set.size > 1) return groupHtml(map, c, part, order.filter((s) => s !== part.slug && set.has(s)));
  if (!part.runs) return notKnownHtml(map, `${name} runs`, name);
  const r = runsOfPart(map, part.slug, order);
  const find = (slug) => map.parts.find((p) => p.slug === slug);
  const talks = r.here.some((b) => b.lines.length);
  const others = r.here.map((b) => `<li class="pr-part${b.lines.length ? ' pr-near' : ''}">${c.who(find(b.near), `part-here-${b.near}`)}${saidList(c, b.lines)}</li>`).join('');
  const count = r.here.length ? `${name} and ${many(r.here.length, 'other part')} run here` : `only ${name} runs here`;
  const middle = `<section class="pr-place pr-mid" aria-labelledby="pr-mid-title"><h3 id="pr-mid-title">${esc(part.runs)}</h3><p class="muted">${count}</p>
    <ul class="pr-parts"><li class="pr-part pr-me"><strong>${name}</strong>${r.self.length ? `<ul>${r.self.map((l) => `<li><span class="muted">to itself</span> ${c.inl(l.link.text)}</li>`).join('')}</ul>` : ''}</li>${others}</ul>
    <p class="muted">${talks ? 'What it talks to here has a blue edge.' : 'It talks to no other part here.'}</p></section>`;
  const outside = r.outside.length
    ? `<p>It also talks to ${r.outside.map((b) => c.who(find(b.near), `part-out-${b.near}`)).join(', ')}, outside. The map gives a place only to parts of the product, so that is in ${toIo}</p>`
    : '';
  return `<div class="pr">${sideHtml(map, c, r.from, 'from', 'From another place', 'Nothing comes from another place.')}${middle}${sideHtml(map, c, r.to, 'to', 'To another place', 'Nothing goes to another place.')}</div>${outside}`;
}
