// What stands next to the drawing about the part that is marked or the line that is shown on Specs, and what the
// views read of the map about one part. Text in, text out.
import { slugOf } from './map.js';
import { esc } from './markdown.js';

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The part and everything that stands in it. A part outside holds nothing of the product. */
export function setOf(map, slug) {
  const set = new Set([slug]);
  const parent = new Map(map.parts.map((p) => [p.slug, p.parent]));
  for (const p of map.parts) {
    const seen = new Set();
    for (let at = p.parent; at && !seen.has(at); at = parent.get(at)) {
      seen.add(at);
      if (at === slug) set.add(p.slug);
    }
  }
  return set;
}

/**
 * The lines of a part: those that name it, and for a part that holds others those that go in or out of it. A line
 * between two parts inside it goes neither in nor out. `near` is the other end, `gives` whether that end is the giver.
 */
export function linesOf(map, slug) {
  const set = setOf(map, slug);
  return map.links.flatMap((link) => {
    const [from, to] = [set.has(link.from), set.has(link.to)];
    if (link.from !== slug && link.to !== slug && from === to) return [];
    if (!from && !to) return [];
    const mine = link.from === slug || (from && link.to !== slug) ? 'from' : 'to';
    return [{ link, mine: link[mine], near: link[mine === 'from' ? 'to' : 'from'], gives: mine === 'to' }];
  });
}

/** The lines that are in no flow. A step number that no flow has is a mistake of the map: its line is one of them. */
export function looseLines(map) {
  const inFlows = new Set(map.flows.flatMap((f) => f.steps.map((s) => s.id)));
  return map.links.filter((l) => !inFlows.has(l.step));
}

/** "Step 2 of 5: Address and day", for one step of the map, with its flow. Null: the line or the part is in no flow. */
export function stepOf(map, id) {
  for (const [i, flow] of map.flows.entries()) {
    const at = flow.steps.findIndex((s) => s.id === id);
    if (at >= 0) return { flow, i, step: flow.steps[at], words: `Step ${at + 1} of ${flow.steps.length}` };
  }
  return null;
}

/** The steps of one flow that are of a part: it, or a part in it, has the step on `steps:` or is on a line of it. */
export function stepsOf(map, slug, flow) {
  const set = setOf(map, slug);
  const ids = new Set([...map.parts.filter((p) => set.has(p.slug)).flatMap((p) => p.steps), ...linesOf(map, slug).map((l) => l.link.step)]);
  return flow.steps.flatMap((step, at) => (ids.has(step.id) ? [{ step, at }] : []));
}

/** The parts that do a step: those with it on `steps:`, else the one that gets its first line. Empty: the map names none. */
export function doersOf(map, id) {
  const listed = map.parts.filter((p) => p.steps.includes(id));
  if (listed.length) return listed;
  const to = map.links.find((l) => l.step === id)?.to;
  return map.parts.filter((p) => p.slug === to);
}

/** The first of them, where a link needs one part. Null: the map names none. */
export const doerOf = (map, id) => doersOf(map, id)[0] ?? null;

/** A step goes by its name in the address, as a flow does. */
export const stepKey = (flow, step) => {
  const key = (s) => slugOf(s.title) || s.title;
  const n = flow.steps.filter((s) => key(s) === key(step)).indexOf(step);
  return `${key(step)}${n > 0 ? `.${n}` : ''}`;
};

/** Where a step is in words leads to, as the address writes it. Null: no flow has the step, or no part does it. */
export function stepTarget(map, id, flowKey) {
  const at = id && stepOf(map, id);
  const doer = at && doerOf(map, id);
  return doer ? { view: 'when', part: doer.slug, flow: flowKey(at.flow), step: stepKey(at.flow, at.step) } : null;
}

/** The step of a line by its flow and name: a button to the part that does it. `id`: unique on the page. */
export function stepLink(map, c, stepId, id) {
  const at = stepId && stepOf(map, stepId);
  if (!at) return '';
  const words = `${esc(at.flow.title)}, ${at.words.toLowerCase()}: ${c.plain(at.step.title)}`;
  const to = stepTarget(map, stepId, c.flowKey);
  return to ? `<button type="button" class="d-link io-at" id="${esc(id)}" data-specs-go="${esc(String(new URLSearchParams(to)))}" data-focus="chosen-step">${words}</button>` : `<span class="muted io-at">${words}</span>`;
}

const acts = (buttons) => `<div class="s-acts">${buttons}<button type="button" class="quiet" id="chosen-clear" data-choose-nothing>Show everything again</button></div>`;

/** The short panel of the part that is marked. `kind`: the words for its kind, `about`: its first sentence. */
export function markedPanelHtml(map, c, part, kind, about) {
  const around = map.parts.find((p) => p.slug === part.parent);
  const lines = linesOf(map, part.slug);
  const others = new Set(lines.map((l) => l.near).filter((s) => s !== part.slug)).size;
  return `<aside class="d-panel s-panel" aria-labelledby="chosen-title">
    <div><p class="muted s-kind">${esc(kind[0].toUpperCase() + kind.slice(1))}${around ? ` in ${esc(around.name)}` : ''}</p><h3 id="chosen-title" tabindex="-1">${esc(part.name)}</h3>${about ? `<p>${c.inl(about)}</p>` : ''}</div>
    <p class="muted">It is marked: ${many(lines.length, 'line')}, ${many(others, 'part')}.</p>
    ${acts(`<button type="button" id="chosen-again" data-specs-go="part=${esc(part.slug)}">Put ${esc(part.name)} in the middle again</button><a class="button quiet" id="chosen-page" href="${c.to(part)}">Open the page of ${esc(part.name)}</a>`)}</aside>`;
}

/** One line: what goes over it, in which flow and at which step. */
export function linePanelHtml(map, c, link) {
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const at = link.step && stepOf(map, link.step);
  return `<aside class="d-panel s-panel" aria-labelledby="chosen-title">
    <div><p class="muted s-kind">Line</p><h3 id="chosen-title" tabindex="-1">${esc(part(link.from).name)} <span aria-hidden="true">→</span><span class="visually-hidden">to</span> ${esc(part(link.to).name)}</h3>
      <p>${link.text ? c.inl(link.text) : 'The map does not say what goes over it.'}</p></div>
    <p>${at ? `${esc(at.flow.title)}<br><span class="muted">${at.words}: ${c.inl(at.step.title)}</span>` : 'It is in no flow.'}</p>
    <ul class="s-talk"><li>${c.who(part(link.from), `part-panel-${link.from}`)}<span><em>gives</em></span></li><li>${c.who(part(link.to), `part-panel-${link.to}`)}<span><em>gets</em></span></li></ul>
    ${acts('')}</aside>`;
}

/**
 * The drawing again, small and without words: where the chosen parts are. It stands in a button, so it is spans only;
 * `words` is what a screen reader hears of it. `mark(slug)`: the class of that part.
 */
export function miniHtml(places, name, mark, words) {
  const rect = (cls, { x, y, w, h }, slug) => `<rect class="${cls}"${slug ? ` data-part="${esc(slug)}"` : ''} x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/>`;
  return `<span class="s-mini"><svg viewBox="0 0 ${places.width} ${places.height}" role="img" aria-label="${esc(`The drawing of ${name}, small. ${words}`)}">${rect('d-product', places.product)}${
    [...places.frames].map(([slug, r]) => rect(`d-frame ${mark(slug)}`, r, slug)).join('')}${[...places.boxes].map(([slug, r]) => rect(`s-block ${mark(slug)}`, r, slug)).join('')}</svg></span>`;
}
