// "What happens when?" of the whole product: one flow at a time in the drawing, each step named at the part that does
// it, and the flow step by step next to it. Also the lines that are in no flow. Text in, text out.
import { setOf, stepKey, doersOf, looseLines } from './specs-panel.js';
import { textLines } from './drawing.js';
import { markHtml } from './marks.js';
import { esc } from './markdown.js';

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const listed = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : `${items[0]}`);

/** Whether the steps, each on a line of its own, fit under the name in a block (the measures of public/drawing.css). */
const fits = (name, steps, { w, h }) => 18 * textLines(name, (w - 18) / 8) + steps.reduce((sum, s) => sum + 16.4 * textLines(`00 ${s}`, (w - 18) / 6.6), 0) + 14 <= h;

/** What a block or the edge of a frame says: every step with its number and name, or only how many there are. */
function noteOf(map, c, places, part, steps) {
  const all = steps.map(({ at, step }) => `<span class="d-st"><i><span class="visually-hidden">Step </span>${at + 1}</i> ${c.plain(step.title)}</span>`).join(' ');
  const box = places.boxes.get(part.slug);
  const count = [`${many(steps.length, 'step')}, named in the list`, many(steps.length, 'step')];
  // The drawing takes the first form that fits (public/drawing-view.js): on the one line of the edge of a frame, or in a
  // block, where it measures again, so the count stays behind the names.
  return !box || fits(part.name, steps.map((s) => s.step.title), box) ? [all, ...count] : count;
}

/** The lines of this flow, or with `loose` those of no flow, and the parts at their ends and at a step. */
function shownOf(map, flow, loose) {
  const ids = new Set(flow?.steps.map((s) => s.id));
  const links = loose ? looseLines(map) : map.links.filter((l) => ids.has(l.step));
  const parts = new Set([...links.flatMap((l) => [l.from, l.to]), ...(loose ? [] : (flow?.steps ?? []).flatMap((s) => doersOf(map, s.id).map((p) => p.slug)))]);
  return { links: new Set(links), parts, loose: looseLines(map) };
}

/** The part that is marked and everything in it, the parts that take part, and the frames around them stand out. */
function marksOf(map, c, shown, everyone) {
  const set = c.marked ? setOf(map, c.marked.slug) : new Set();
  const near = new Set(shown.parts);
  const around = new Set(map.parts.filter((p) => [...setOf(map, p.slug)].some((s) => near.has(s) || s === c.marked?.slug)).map((p) => p.slug));
  return {
    set,
    near,
    mark: (slug) => (slug === c.marked?.slug ? 'chosen' : near.has(slug) ? 'near' : everyone || around.has(slug) || set.has(slug) ? '' : 'calm'),
    // Of a marked part the lines are thicker; a line within a part that holds others goes neither in nor out of it.
    road: (r) => (c.marked && (set.has(r.a) !== set.has(r.b) || [r.a, r.b].includes(c.marked.slug)) ? 'd-strong' : ''),
  };
}

/** The flow step by step: number, name, text and part. A step puts its part in the middle, at that step. */
function stepsHtml(map, c, flow) {
  const set = c.marked ? setOf(map, c.marked.slug) : new Set();
  const step = (s, at) => {
    const doers = doersOf(map, s.id);
    const to = (p, words, id) => `<button type="button" class="${id.startsWith('step') ? 'd-link' : 'd-who'}" id="${esc(id)}" data-specs-go="${esc(String(new URLSearchParams({ part: p.slug, view: 'when', flow: c.flowKey(flow), step: stepKey(flow, s) })))}" data-focus="chosen-step">${words}</button>`;
    const mine = doers.some((p) => set.has(p.slug));
    return `<li${mine ? ' class="wl-mine"' : ''}><span class="m-no" aria-hidden="true">${at + 1}</span><div><span class="visually-hidden">Step ${at + 1} of ${flow.steps.length}${mine ? `, done by ${esc(c.marked.name)}` : ''}: </span><strong>${
      doers.length ? to(doers[0], c.plain(s.title), `step-flow-${at}`) : c.plain(s.title)}</strong>${s.text ? ` <span class="muted">${c.inl(s.text)}</span>` : ''}<span class="wl-by">${
      doers.length ? doers.map((p) => to(p, esc(p.name), `part-flow-${at}-${p.slug}`)).join(' and ') : '<span class="muted">The map names no part for this step.</span>'}</span></div></li>`;
  };
  return `<ol class="v-steps">${flow.steps.map(step).join('')}</ol>`;
}

/** The lines that are in no flow: how many, and a button that draws them. While they are drawn, each in words too. */
function looseHtml(map, c, links) {
  if (!links.length) return '';
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const count = `<p class="muted">${many(links.length, 'line')} of the map ${links.length === 1 ? 'is' : 'are'} in no flow.</p>`;
  const button = (words, flow) => `<button type="button" class="d-link" id="flow-loose" data-specs-go="${esc(String(new URLSearchParams({ flow })))}" data-focus="flow-title">${words}</button>`;
  if (c.flow >= 0) return `<div>${count}${button(links.length === 1 ? 'Show it in the drawing' : 'Show them in the drawing', c.LOOSE)}</div>`;
  const line = (l) => `<li class="m-mini">${c.who(part(l.from), `part-loose-from-${map.links.indexOf(l)}`)} <span aria-hidden="true">→</span><span class="visually-hidden">to</span> ${c.who(part(l.to), `part-loose-to-${map.links.indexOf(l)}`)}${l.text ? `: ${c.inl(l.text)}` : ''}</li>`;
  return `<div>${count}<ul class="m-plain">${links.map(line).join('')}</ul>${map.flows.length ? button('Back to the first flow', c.flowKey(map.flows[0])) : ''}</div>`;
}

/** The panel: the flow step by step, under it the other flows and the lines in no flow. */
function panelHtml(map, c, flow, loose) {
  const inLoose = c.flow < 0;
  let head;
  if (!map.flows.length) head = `<h3 id="flow-title" tabindex="-1">What happens when?</h3><p>${markHtml('later', 'Not known')}</p><p class="muted">The map names no flows, so nothing says what happens when. The other views do have lines.</p>`;
  else if (inLoose) head = '<h3 id="flow-title" tabindex="-1">Lines in no flow</h3>';
  else head = `<h3 id="flow-title" tabindex="-1">${esc(flow.title)}, step by step</h3><p class="muted">${many(flow.steps.length, 'step')}. Click a step to put its part in the middle, at that step.</p>${stepsHtml(map, c, flow)}`;
  const others = map.flows.map((f, i) => [f, i]).filter(([f]) => f !== flow);
  const pick = others.length ? `<div><h4>${inLoose ? 'The flows' : 'Other flows'}</h4><ul class="m-plain">${others.map(([f, i]) => `<li><button type="button" class="d-link" id="flow-${i}" data-specs-flow="${esc(c.flowKey(f))}" data-focus="flow-title">${esc(f.title)}</button></li>`).join('')}</ul></div>` : '';
  return `<aside class="d-panel wl-panel" aria-label="What happens when"><div>${head}</div>${pick}${looseHtml(map, c, loose)}</aside>`;
}

/** The view of the whole product (see VIEW_OF in public/specs-views.js for what it hands over). */
export function whenOfProduct(map, c, { places }) {
  const inLoose = c.flow < 0;
  const flow = map.flows[c.flow];
  const shown = shownOf(map, flow, inLoose);
  const marks = marksOf(map, c, shown, !map.flows.length && !inLoose);
  const at = new Map(); // part -> its steps of this flow
  if (flow && !inLoose) {
    flow.steps.forEach((step, i) => {
      for (const p of doersOf(map, step.id)) at.set(p.slug, [...(at.get(p.slug) ?? []), { at: i, step }]);
    });
  }
  let caption = '<strong>What happens when?</strong>';
  if (inLoose) caption = '<strong>Lines in no flow</strong>';
  else if (flow) {
    let words = many(flow.steps.length, 'step');
    if (c.marked) {
      const mine = flow.steps.flatMap((s, i) => (doersOf(map, s.id).some((p) => marks.set.has(p.slug)) ? [i + 1] : []));
      words = `${esc(c.marked.name)} does ${mine.length ? `step${mine.length > 1 ? 's' : ''} ${listed(mine)}` : 'no step in this flow'}`;
    }
    caption = `<strong>${esc(flow.title)}</strong> <span class="muted">${words}</span>`;
  }
  return {
    caption,
    // Two parts share one road: only the lines that are shown here give it an arrowhead.
    line: (road) => {
      const own = road.links.filter((l) => shown.links.has(l) || l === c.line);
      return own.length ? { atA: own.some((l) => l.to === road.a), atB: own.some((l) => l.to === road.b), links: own } : null;
    },
    // A shown line marks the drawing instead: it and its two parts stand out, also when it is in another flow.
    marks: c.line ? undefined : marks,
    // Only its own lines, also of a marked part.
    only: true,
    says: (slug) => (at.has(slug) ? noteOf(map, c, places, map.parts.find((p) => p.slug === slug), at.get(slug)) : undefined),
    // The panel is what the view says: a mark does not take its place, and narrow it stands there instead of the drawing.
    other: [],
    idle: panelHtml(map, c, flow, shown.loose),
  };
}
