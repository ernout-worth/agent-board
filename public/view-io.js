// "What goes in and out?", of one part and of the whole product: who gives on the left, what it is about in the middle,
// who gets on the right. Text in, text out. Only CSS draws the lines (public/drawing.css), so every line is text too.
import { inReading, linesIn } from './drawing-view.js';
import { esc } from './markdown.js';
import { linesOf, setOf, stepLink } from './specs-panel.js';

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Lines as `{ link, mine, near, gives }`, sorted into the two sides, one block per part at the other end, in the order of the drawing. */
function sidesOf(lines, order) {
  const side = (gives) => {
    const some = lines.filter((l) => l.gives === gives);
    return order.filter((slug) => some.some((l) => l.near === slug)).map((near) => ({
      near, lines: some.filter((l) => l.near === near), both: lines.some((l) => l.near === near && l.gives !== gives),
    }));
  };
  return { goesIn: side(true), goesOut: side(false) };
}

/** What goes in and out of one part; for a group only what crosses its edge. */
export const sidesOfPart = (map, slug, order) => sidesOf(linesOf(map, slug), order);

/** And of the whole product: who is outside on both sides, and apart the lines between two of them. */
export function sidesOfProduct(map, order) {
  const outside = new Set(map.parts.filter((p) => p.outside).map((p) => p.slug));
  const lines = map.links.flatMap((link) => {
    const [from, to] = [outside.has(link.from), outside.has(link.to)];
    if (from === to) return [];
    return [{ link, mine: from ? link.to : link.from, near: from ? link.from : link.to, gives: from }];
  });
  return { ...sidesOf(lines, order), apart: map.links.filter((l) => outside.has(l.from) && outside.has(l.to)) };
}

/**
 * One side. `of`: the part in the middle, or null for the whole product, where each line names its part inside.
 * A part in the middle names it only where the line is of a part in it.
 */
function sideHtml(map, c, blocks, gives, of, nothing) {
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const [title, key, other] = gives ? ['Goes in', 'in', 'Goes out'] : ['Goes out', 'out', 'Goes in'];
  const line = (l) => {
    const mine = l.mine === of ? '' : `<span class="muted">${gives ? 'to' : 'from'} ${c.who(part(l.mine), `part-${key}-mine-${map.links.indexOf(l.link)}`)}:</span> `;
    return `<li>${mine}<span>${l.link.text ? c.inl(l.link.text) : 'The map does not say what.'}</span>${stepLink(map, c, l.link.step, `step-${key}-${map.links.indexOf(l.link)}`)}</li>`;
  };
  const block = (b) => {
    const near = part(b.near);
    const where = near.outside ? 'outside' : near.parent ? `in ${part(near.parent).name}` : '';
    const who = b.near === of ? '<strong>Itself</strong>' : c.who(near, `part-${key}-${b.near}`);
    return `<li class="io-block${near.outside ? ' io-outside' : ''}"><p class="io-who">${who}${where ? ` <span class="muted">${esc(where)}</span>` : ''}</p><ul>${b.lines.map(line).join('')}</ul>${b.both && b.near !== of ? `<p class="muted io-both">Both ways: it is under “${other}” too</p>` : ''}</li>`;
  };
  const count = blocks.reduce((n, b) => n + b.lines.length, 0);
  return `<section class="io-side io-${key}" aria-labelledby="io-${key}-title"><h3 id="io-${key}-title">${title}</h3>${
    blocks.length ? `<p class="muted">${many(count, 'line')} ${gives ? 'from' : 'to'} ${many(blocks.length, 'part')}</p><ul class="io-blocks">${blocks.map(block).join('')}</ul>` : `<p class="muted io-none">${esc(nothing)}</p>`}</section>`;
}

/** The part in the middle: what it does and never does; a group says its parts and how many lines run between them. */
function middleHtml(map, c, part) {
  const facts = [
    ...part.does.map((t) => `<li><span aria-hidden="true">✓</span><span><span class="visually-hidden">Does: </span>${c.inl(t)}</span></li>`),
    ...part.never.map((t) => `<li><span aria-hidden="true">✕</span><span>Never: ${c.inl(t)}</span></li>`),
  ].join('');
  const holds = map.parts.filter((p) => p.parent === part.slug);
  const set = setOf(map, part.slug);
  const between = map.links.filter((l) => set.has(l.from) && set.has(l.to) && l.from !== part.slug && l.to !== part.slug).length;
  const inside = holds.length
    ? `<div><h3>The parts in it</h3><ul class="io-parts">${holds.map((p) => `<li>${c.who(p, `part-own-${p.slug}`, 'tag part')}</li>`).join('')}</ul><p class="muted">${many(between, 'line')} between them.</p></div>`
    : '';
  return `<div class="io-mid"><p class="io-name">${esc(part.name)}</p>${facts ? `<ul class="s-facts">${facts}</ul>` : '<p class="muted">The map does not say what it does and never does.</p>'}${inside}</div>`;
}

/** The view of one part. */
export function ioOfPart(map, c, part, places) {
  const { goesIn, goesOut } = sidesOfPart(map, part.slug, inReading(places));
  return `<div class="io">${sideHtml(map, c, goesIn, true, part.slug, `The map names nothing that goes into ${part.name}.`)}${middleHtml(map, c, part)}${
    sideHtml(map, c, goesOut, false, part.slug, `The map names nothing that comes out of ${part.name}.`)}</div>`;
}

/** How many lines run between the parts of the product, as the drawing of that view counts them, and the way to it. */
function betweenHtml(map, places) {
  const outside = new Set(map.parts.filter((p) => p.outside).map((p) => p.slug));
  const lines = linesIn(places, (road) => !outside.has(road.a) && !outside.has(road.b));
  if (!lines) return '<p class="muted">No lines run between its own parts.</p>';
  return `<p class="muted">${many(lines, 'line')} between its own parts ${lines === 1 ? 'is' : 'are'} in <button type="button" class="d-link" data-specs-view="made" data-focus="view-made">What is it made of?</button></p>`;
}

/** The view of the whole product. */
export function ioOfProduct(map, c, places) {
  if (!map.parts.some((p) => p.outside)) return '<p class="muted">The map names nobody and nothing outside the product yet.</p>';
  const { goesIn, goesOut, apart } = sidesOfProduct(map, inReading(places));
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const rest = apart.length
    ? `<h3>Between two outside (${apart.length})</h3><ul class="m-plain">${apart.map((l, i) => `<li class="m-mini">${c.who(part(l.from), `part-apart-from-${i}`)} <span aria-hidden="true">→</span><span class="visually-hidden">to</span> ${c.who(part(l.to), `part-apart-to-${i}`)}${l.text ? `: ${c.inl(l.text)}` : ''}${stepLink(map, c, l.step, `step-apart-${i}`)}</li>`).join('')}</ul>`
    : '';
  return `<div class="io">${sideHtml(map, c, goesIn, true, null, 'Nothing comes in from outside.')}<div class="io-mid"><p class="io-name">${esc(c.name)}</p><p class="muted">The whole product.</p>${betweenHtml(map, places)}</div>${
    sideHtml(map, c, goesOut, false, null, 'Nothing goes to the outside.')}</div>${rest}`;
}
