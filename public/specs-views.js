// The top of Specs and its three views: what the product is made of (the drawing), what happens when, and what goes
// in and out. One at a time, and none draws all lines at once. Text in, text out: specs.js lends how it writes a part
// and a line of the map.
import { firstParagraph, readBrief, storyOf } from './brief.js';
import { draw } from './drawing.js';
import { drawingHtml, inReading } from './drawing-view.js';
import { modulesOf, slugOf } from './map.js';
import { esc, markdown } from './markdown.js';
import { partMiddleHtml } from './part-middle.js';
import { runsOfProduct } from './view-runs.js';
import { workOfProduct } from './view-work.js';
import { linePanelHtml, linesOf, markedPanelHtml, setOf, stepKey, stepOf } from './specs-panel.js';
import { ioOfProduct } from './view-io.js';

export const VIEWS = [['made', 'What is it made of?'], ['when', 'What happens when?'], ['io', 'What goes in and out?'], ['runs', 'Where does it run?'], ['work', 'Where is the work?']];
/** The views about one part in the middle, in the order of the switch. */
export const PART_VIEWS = ['io', 'when', 'runs'];
/** The view you land in with a part in the middle: a view that is not about one part becomes "What goes in and out?". */
export const viewFor = (view) => (PART_VIEWS.includes(view) ? view : 'io');
/** From this number on the flows are a list to choose from. */
const FLOW_LIST = 10;
/** The kinds of a line between parts, in the order they are listed. A line between two parts outside is rare, and must not get lost. */
const WAYS = ['Goes out', 'Comes in', 'Inside', 'Outside'];
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** The first sentence of what the map says of a part; the rest is on its page or in its panel. A full stop before a small letter ("bijv. een") ends nothing. */
export const firstSentence = (text) => /^.*?[.!?][*_”"')\]]*(?=\s+[\p{Lu}\p{N}*_“"'([`]|\s*$)/su.exec(text)?.[0] ?? text;

/** "What it is" with the story folded, as the project wrote them, and next to it what waits for you. */
export function topHtml(d, waiting, ui) {
  const main = d.briefs?.find((b) => b.slug === d.id) ?? (d.steps ? d.briefs?.[0] : null);
  const brief = main && readBrief(main.body);
  const intro = firstParagraph(d.readme?.body) || brief?.why;
  const story = brief?.story || storyOf(d.readme?.body);
  const md = (text) => `<div class="md">${markdown(text, d.repo, { base: d.readme?.url })}</div>`;
  const waits = waiting == null ? '' : waiting
    ? `<button type="button" class="v-waits" data-goto="still-open">${many(waiting, 'open question')} ${waiting === 1 ? 'waits' : 'wait'} for you</button>`
    : '<p class="muted">Nothing waits for you here.</p>';
  return `<div class="v-top"><section class="v-is"><h2>What it is</h2>${intro ? md(intro) : '<p class="muted">Nothing says yet what this project is. Ask the lead to write a README: every agent reads it first.</p>'}${
    story ? `<details class="rest" data-fold-id="specs/story"${ui.folds?.['specs/story'] ? ' open' : ''}><summary>The story</summary>${md(story)}</details>` : ''}</section>${waits}</div>`;
}

const DRAWN = new WeakMap(); // map -> its drawing, so a refresh doesn't search for it again
/** A flow goes by its name in the address, so another order in the map keeps it right. A name without letters or numbers stands as it is. */
export const flowKey = (map, flow) => {
  const key = (f) => slugOf(f.title) || f.title;
  const n = map.flows.filter((f) => key(f) === key(flow)).indexOf(flow);
  return `${key(flow)}${n > 0 ? `.${n}` : ''}`;
};
/** And a line by its two ends, with a number when the map has more than one between them in that direction. */
export const lineKey = (map, link) => {
  const n = map.links.filter((l) => l.from === link.from && l.to === link.to).indexOf(link);
  return `${link.from}.${link.to}${n ? `.${n}` : ''}`;
};

/**
 * The keys of the address of Specs, all of which a button can go to with `data-specs-go`: the view, the part in the
 * middle, the part that is marked in the whole product, the flow, the step of that flow, the line that is shown, and the
 * place that is chosen in "Where does it run?".
 */
export const KEYS = ['view', 'part', 'mark', 'flow', 'step', 'line', 'place'];

/**
 * What the address asks for, as far as the map has it: what is not there is left out, without a word. Of a part in the
 * middle, a marked part, a shown line and a chosen place there is one at most, in that order. `at`: by KEYS, as the address writes it.
 */
export function choiceIn(map, at = {}) {
  const named = (slug) => map.parts.find((p) => p.slug === slug) ?? null;
  const part = named(at.part);
  const marked = part ? null : named(at.mark);
  const flow = Math.max(0, map.flows.findIndex((f) => flowKey(map, f) === at.flow));
  const view = VIEWS.some(([id]) => id === at.view) ? at.view : 'made';
  const line = part || marked ? null : map.links.find((l) => lineKey(map, l) === at.line) ?? null;
  const place = view === 'runs' && !part && !marked && !line && map.parts.find((p) => p.runs && p.runs === at.place)?.runs;
  return {
    ...(place && { place }),
    view: part ? viewFor(view) : view,
    part,
    marked,
    line,
    flow,
    step: (part && map.flows[flow]?.steps.find((s) => stepKey(map.flows[flow], s) === at.step)) || null,
  };
}

/** What stands after `changes` (by KEYS) to what was there: the rules for where you land. */
export function moved(was, changes) {
  const at = { ...was, ...changes };
  // A chosen place goes with its view of the whole product only.
  if (['place', 'part', 'mark', 'line', 'view'].some((key) => key in changes)) {
    delete at.place;
    if (changes.place) at.place = changes.place;
  }
  if (changes.part) return { ...at, view: viewFor(changes.view ?? was.view), mark: undefined, line: undefined, step: changes.step };
  if (changes.mark) return { ...at, view: 'made', part: undefined, line: undefined, step: undefined };
  if (changes.line) at.mark = undefined;
  // A step is where you look in one view of one part.
  if (!at.part || 'view' in changes) at.step = changes.step;
  return at;
}

/** The drawing that starts from `memory`, the places of last time. */
const drawingOf = (map, name, memory) => {
  const last = DRAWN.get(map);
  if (last?.name === name && last.places.memory === memory) return last.places;
  const places = draw(map, { name, memory });
  DRAWN.set(map, { name, places });
  return places;
};

/**
 * A part's kind, as the key names it. Without modules on the map every part inside is just a part. A frame around other
 * parts is a group, unless the map marks it a module.
 */
function kindOf(part, modules, frames) {
  if (part.outside) return ['outside', 'outside'];
  if (frames.has(part.slug) && !modules.has(part.slug)) return ['grouping', 'group'];
  if (!modules.size) return ['part', 'part of the product'];
  return modules.has(part.slug) ? ['module', 'module'] : ['technical', 'technical part'];
}

/**
 * How the choice shows in the drawing, and what pointing at a part looks like: a marked part and a pointed one are the
 * same. It has a thick border and its neighbours (what it has a line with, for a frame everything in it) stand out; of
 * a shown line its two parts do. The rest is calm. Its own lines, for a frame also those inside it, are strong.
 * Null: nothing is marked.
 */
function marksOf(map, c) {
  if (!c.marked && !c.line) return null;
  const set = c.marked ? setOf(map, c.marked.slug) : new Set();
  const near = new Set(c.marked ? linesOf(map, c.marked.slug).map((l) => l.near).filter((s) => !set.has(s)) : [c.line.from, c.line.to]);
  // A frame around something that stands out is not calm: it is where that stands.
  const around = new Set(map.parts.filter((p) => [...setOf(map, p.slug)].some((s) => s === c.marked?.slug || near.has(s))).map((p) => p.slug));
  const mark = (slug) => (slug === c.marked?.slug ? 'chosen' : near.has(slug) ? 'near' : set.has(slug) || around.has(slug) ? '' : 'calm');
  const road = (r) => {
    if (c.line) return r.links.some((l) => l === c.line || (l.from === c.line.from && l.to === c.line.to && l.text === c.line.text && l.step === c.line.step)) ? 'd-strong' : 'd-calm';
    return set.has(r.a) || set.has(r.b) ? 'd-strong' : 'd-calm';
  };
  return { set, near, mark, road };
}

/** For every part, the choice as if it were the marked one: what the drawing looks like while you point at it. */
const pointingOf = (map) => new Map(map.parts.map((p) => [p.slug, marksOf(map, { marked: p })]));

/** The slugs of the parts that `test` holds for, as one attribute. */
const slugsWhere = (points, test) => [...points].filter(([, marks]) => test(marks)).map(([slug]) => slug).join(' ');

/**
 * How each arrow and line of the drawing looks now, and how it changes with what is pointed at. A view that draws the
 * whole product combines (`whole`): at rest a group has one arrow per neighbour, and pointing or marking shows the
 * lines of the part separately, also those the view leaves out. Any other view keeps its own lines.
 */
export function linesLook(places, { line: draws, whole, only }, marks, points, asked) {
  const roads = new Set(places.roads);
  const arrows = new Set(places.arrows);
  return (road) => {
    const single = roads.has(road);
    // What a view that does not combine draws are the lines of the map, each on its own. The lines of what is marked
    // are drawn also where the view would leave them out; a view that draws only its own adds one when asked with "Show".
    const added = marks?.road(road) === 'd-strong' && !(only && !asked);
    if (!whole && (!single || !(draws(road) || added))) return null;
    const strong = single ? slugsWhere(points, (m) => m.road(road) === 'd-strong') : '';
    const rest = !whole || (arrows.has(road) && Boolean(draws(road)));
    // Behind the arrows, or left out by the view, and no part to show it for.
    if (!rest && !strong) return null;
    // A combined arrow goes when every line it stands for is shown on its own.
    const all = (m) => road.links.every((link) => places.roads.some((r) => r.links.includes(link) && m.road(r) === 'd-strong'));
    const gone = single ? '' : slugsWhere(points, all);
    const cls = !marks ? (rest ? '' : 'd-off')
      : single && marks.road(road) === 'd-strong' ? 'd-strong'
        : !rest || (gone && all(marks)) ? 'd-off' : 'd-calm';
    return { cls, data: points.size ? { strong, gone, else: rest ? 'd-calm' : 'd-off' } : undefined };
  };
}

/** What the line above the drawing says of the part you point at. */
function pointSays(part, marks) {
  const n = marks.near.size;
  return `${part.name} talks to ${n ? many(n, 'part') : 'no other part'} · click to put it in the middle`;
}

/** What the drawing says about one part. It names every part it has a line with. */
function looksOf(map, c, modules, frames, marks, says, points, whole) {
  const bySlug = new Map(map.parts.map((p) => [p.slug, p]));
  return (slug) => {
    const p = bySlug.get(slug);
    const [kind, kindWords] = kindOf(p, modules, frames);
    // The parts pointing counts: for a frame also those that what it holds has a line with.
    const talks = map.parts.filter((o) => points.get(slug).near.has(o.slug)).map((o) => o.name);
    const about = c.plain(firstSentence(p.about));
    const mark = marks?.mark(slug) ?? '';
    const where = (value) => slugsWhere(points, (m) => m.mark(slug) === value);
    return {
      kind, kindWords, name: p.name, id: `part-${slug}`, marked: p === c.marked, mark, note: says?.(slug),
      inside: whole, point: { near: where('near'), calm: where('calm'), says: pointSays(p, points.get(slug)) },
      about, aboutText: about.replace(/<[^>]+>/g, ''), talks: talks.length ? `Talks to: ${talks.join(', ')}` : 'Talks to no other part',
    };
  };
}

/** What it is made of in numbers, how to read the drawing, and where the lines to the outside are. */
function keyHtml(map, modules, inner, groups, arrows) {
  const outside = map.parts.filter((p) => p.outside).length;
  const module = inner.filter((p) => modules.has(p.slug)).length;
  const made = modules.size ? `${many(module, 'module')} and ${many(inner.length - module, 'technical part')}` : many(inner.length, 'part');
  const kinds = [
    modules.size ? ['module', 'A module of the product'] : ['part', 'A part of the product'],
    modules.size && ['technical', 'A technical part'],
    outside && ['outside', 'Outside: a person or another system'],
    ['line', 'Something goes from one to the other. An arrow at both ends: both ways.'],
  ].filter(Boolean);
  return `<aside class="d-panel" aria-label="About this drawing"><div><h3>What is it made of?</h3><p>${made}${groups ? `, in ${many(groups, 'group')}` : ''}.${outside ? ` ${outside} outside.` : ''}</p>${
    modules.size ? '' : '<p class="muted">The map names no modules yet. The architect can mark them.</p>'}</div>
    <div><h4>How to read it</h4><ul class="d-key">${kinds.map(([kind, words]) => `<li${kind === 'line' ? ' class="d-wide-only"' : ''}><i class="d-${kind}"></i>${words}</li>`).join('')}</ul>${
      arrows.some((a) => a.group) ? '<p class="muted d-wide-only">A frame around parts has one arrow to each neighbour.</p>' : ''}${
      arrows.some((a) => a.count) ? '<p class="muted d-wide-only">A number on an arrow says how many lines it stands for.</p>' : ''}${outside ? '' : '<p class="muted d-wide-only">Point at a part to see each of its lines.</p>'}</div>
    ${outside ? '<p class="muted d-wide-only">With nothing chosen, only the lines inside the product are drawn here. Point at a part to see all its lines. All lines to the outside are in <button type="button" class="d-link" data-specs-view="io" data-focus="view-io">What goes in and out?</button></p>' : ''}</aside>`;
}

/** Every line of the map in words, under the part that gives it, with the flow and the name of its step, and a button that shows it in the drawing. */
function wordsHtml(map, c) {
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const inFlow = (id) => {
    const at = id && stepOf(map, id);
    return at ? `${c.inl(at.flow.title)}: ${c.inl(at.step.title)}` : 'in no flow';
  };
  const line = (l) => `<li>to ${c.who(part(l.to), `part-w-${map.links.indexOf(l)}`)}${l.text ? `: ${c.inl(l.text)}` : ''} <span class="muted">· ${inFlow(l.step)}</span> <button type="button" class="d-link" id="line-${map.links.indexOf(l)}" data-show-line="${esc(lineKey(map, l))}" aria-pressed="${l === c.line}">Show<span class="visually-hidden"> the line from ${esc(part(l.from).name)} to ${esc(part(l.to).name)} in the drawing</span></button></li>`;
  const givers = map.parts.filter((p) => map.links.some((l) => l.from === p.slug));
  if (!map.links.length) return '<p class="muted">The map has no lines yet.</p>';
  const summary = map.links.length === 1 ? 'The 1 line in words' : `All ${map.links.length} lines in words`;
  return `<details class="rest d-words" data-fold-id="specs/lines"${c.folds?.['specs/lines'] ? ' open' : ''}><summary>${summary}</summary><div class="d-cols">${
    givers.map((p) => `<section><h4>${esc(p.name)} gives</h4><ul>${map.links.filter((l) => l.from === p.slug).map(line).join('')}</ul></section>`).join('')}</div></details>`;
}

/** The first view: the whole product as one drawing, with the lines inside it. */
function madeView(map, c, { places, modules, marks }) {
  const outside = new Set(map.parts.filter((p) => p.outside).map((p) => p.slug));
  const inside = (road) => !outside.has(road.a) && !outside.has(road.b);
  // With a group the drawing has numbers, and they add up to this: every line counts. Without one, two lines between
  // the same two parts are one.
  const lines = places.roads.filter(inside).reduce((sum, r) => sum + (places.frames.size ? r.links.length : 1), 0);
  // Counted as they are seen: a frame that is no module is a group, not one of the parts.
  const inner = map.parts.filter((p) => !p.outside && (modules.has(p.slug) || !places.frames.has(p.slug)));
  const groups = map.parts.length - outside.size - inner.length;
  const near = marks?.near.size;
  const caption = c.line
    ? `<strong>One line</strong> <span class="muted">and its two parts</span>`
    : c.marked
      ? `<strong>${esc(c.marked.name)}</strong> <span class="muted">${places.frames.has(c.marked.slug) ? 'and what goes in and out of it' : near ? `and the ${many(near, 'part')} it talks to` : 'talks to no other part'}</span>`
      : `<strong>The whole product</strong> <span class="muted">${many(inner.length, 'part')}${groups ? ` in ${many(groups, 'group')}` : ''} and ${lines === 0 ? 'no lines' : lines === 1 ? 'the 1 line' : `the ${lines} lines`} between them</span>`;
  return { caption, whole: true, line: (road) => (inside(road) ? {} : null), idle: keyHtml(map, modules, inner, groups, places.arrows), under: wordsHtml(map, c) };
}

/** Lines between parts as text, each with its kind and both ends: who gives what to whom. Sorted by kind, then as the map has them. */
function streams(map, links, c) {
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  return links.map((l) => {
    const [from, to] = [part(l.from), part(l.to)];
    const way = from.outside ? (to.outside ? 'Outside' : 'Comes in') : to.outside ? 'Goes out' : 'Inside';
    return { way, html: `${way}: ${esc(from.name)} <span aria-hidden="true">→</span><span class="visually-hidden">to</span> ${esc(to.name)}${l.text ? `: ${c.inl(l.text)}` : ''}` };
  }).sort((a, b) => WAYS.indexOf(a.way) - WAYS.indexOf(b.way)).map((x) => x.html);
}

/** The second view: one flow as numbered steps, each with all its parts and lines. Under it the lines that are in no step, whichever flow is chosen. */
function whenView(map, c) {
  const inStep = new Set(map.flows.flatMap((f) => f.steps.map((s) => s.id)));
  // A step number that no flow has is a mistake of the map: its line is listed here too, not lost.
  const loose = streams(map, map.links.filter((l) => !inStep.has(l.step)), c);
  const rest = loose.length ? `<h3>Not part of a step (${loose.length})</h3><ul class="m-plain">${loose.map((x) => `<li class="m-mini">${x}</li>`).join('')}</ul>` : '';
  if (!map.flows.length) return { list: `<p class="muted">The map has no flows yet.</p>${rest}` };
  const at = c.flow;
  const pick = map.flows.length < 2 ? '' : `<div class="v-pick${map.flows.length >= FLOW_LIST ? ' v-long' : ''}"><div class="seg" role="group" aria-label="Flow">${map.flows.map((f, i) => `<button type="button" id="flow-${i}" data-specs-flow="${esc(flowKey(map, f))}" aria-pressed="${i === at}">${esc(f.title)}</button>`).join('')}</div>
    <p class="part-filter"><label for="specs-flow">Flow</label><select id="specs-flow">${map.flows.map((f, i) => `<option value="${esc(flowKey(map, f))}"${i === at ? ' selected' : ''}>${esc(f.title)}</option>`).join('')}</select></p></div>`;
  const step = (s) => {
    const lines = map.links.filter((l) => l.step === s.id);
    const named = map.parts.filter((p) => p.steps.includes(s.id) || lines.some((l) => l.from === p.slug || l.to === p.slug));
    return `<li>${c.badge(s.id)}<div><strong>${c.inl(s.title)}</strong> <span class="muted">${c.inl(s.text)}</span>
      ${named.length ? `<span class="v-tags">${named.map((p) => c.who(p, `part-s-${slugOf(s.id)}-${p.slug}`, 'tag part')).join('')}</span>` : ''}${streams(map, lines, c).map((x) => `<span class="m-mini">${x}</span>`).join('')}</div></li>`;
  };
  return { list: `${pick}<h3>${esc(map.flows[at].title)}</h3><ol class="v-steps">${map.flows[at].steps.map(step).join('')}</ol>${rest}` };
}

/** The third view: the whole product in the middle, who is outside on both sides. */
const ioView = (map, c, { places }) => ({ list: ioOfProduct(map, c, places) });

/**
 * What a view hands over. This is the one place for a view to come (a file of its own, and a line in VIEW_OF):
 * a function `(map, c, { places, modules, marks })` that gives either
 *   { list }                              a view in words, or
 *   { caption, line(road), idle, under, says(slug), whole }   a view of the drawing: the line above it, which lines it
 *                                         draws ({} or null), the panel while nothing is chosen, what stands under it,
 *                                         optionally what a block says instead of its sentence (HTML, like the sentence),
 *                                         and `whole` when it shows the whole product: one arrow per neighbour of a group.
 * The mark and, next to the drawing, the panel of the marked part or the shown line are added here. A part in the
 * middle takes the place of all of this (public/part-middle.js).
 */
const VIEW_OF = { made: madeView, when: whenView, io: ioView, runs: (map, c, drawing) => ({ under: wordsHtml(map, c), ...runsOfProduct(map, c, drawing) }), work: workOfProduct };

function viewHtml(map, c) {
  if (!map.parts.length) return '<p class="muted">The map names no parts yet.</p>';
  const modules = new Set(modulesOf(map).map((m) => m.part.slug));
  const places = drawingOf(map, c.name, c.memory);
  // A choice moves no block: the places come from the map and from what was kept, never from what is chosen.
  c.remember?.(places.memory);
  if (c.chosen) return partMiddleHtml(map, c, c.chosen, kindOf(c.chosen, modules, places.frames)[1], places);
  const marks = marksOf(map, c);
  const view = VIEW_OF[c.view](map, c, { places, modules, marks });
  // "Where is the work?" draws no lines, so a line that was shown waits for another view.
  const asked = view.bare ? null : c.line;
  const shown = view.bare && c.line ? null : view.marks ?? marks;
  // Where the panel is what the view says (the places, the parts with work), a mark does not take its place.
  const panel = view.list ? '' : c.marked && !view.other ? markedPanelHtml(map, c, c.marked, kindOf(c.marked, modules, places.frames)[1], firstSentence(c.marked.about))
    : asked ? linePanelHtml(map, c, asked) : view.idle ?? '';
  let body = view.list;
  if (!body) {
    const points = pointingOf(map);
    body = drawingHtml(places, { name: c.name, part: looksOf(map, c, modules, places.frames, shown, view.says, points, view.whole), line: linesLook(places, view, shown, points, asked) });
  }
  // Narrow, the places or the parts with work come first, and the other parts in a fold, in place of the list of all.
  const narrow = view.other && panel === view.idle;
  if (narrow && view.other.length) body += `<details class="rest pr-other" data-fold-id="specs/other"${c.folds?.['specs/other'] ? ' open' : ''}><summary>Other parts (${view.other.length})</summary><ul class="m-plain">${view.other.join('')}</ul></details>`;
  // What pointing says stands over the status line, which keeps its words: nothing is announced, and nothing moves.
  return `<div class="d-wrap${panel ? ' s-with' : ''}${view.list ? ' s-list' : ''}${narrow ? ' s-places' : ''}"><div class="s-head">${view.caption ? `<p class="d-cap" role="status">${view.caption}</p>` : ''}${view.list ? '' : '<p class="d-point" aria-hidden="true"></p>'}</div><div class="d-main">${body}</div>${panel}${view.under ? `<div class="s-under">${view.under}</div>` : ''}</div>`;
}

/** The list next to the views with every part of the map: choosing there is the same as clicking the block. */
function filterHtml(map, c) {
  if (!map.parts.length) return '';
  const modules = new Set(modulesOf(map).map((m) => m.part.slug));
  const options = [['', 'The whole product'], ...map.parts.map((p) => [`${modules.has(p.slug) ? 'm' : 'p'}:${p.name}`, p.name, p === c.chosen])];
  return `<p class="part-filter s-part"><label for="part-filter">Part</label><select id="part-filter">${options.map(([value, name, on]) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></p>`;
}

/** The switch and the chosen view. `c`: { name, view, flow, chosen (in the middle), marked, step, line, folds, to(p), who(p, id, cls), plain, inl, badge, runsOn(p) } and, for the
 * places of the drawing, `memory` (what was kept) and remember(memory). */
export function viewsHtml(map, c) {
  const views = c.chosen ? PART_VIEWS.map((id) => VIEWS.find((v) => v[0] === id)) : VIEWS;
  return `<div class="v-switch"><div class="seg" role="group" aria-label="View">${views.map(([id, name]) => `<button type="button" id="view-${id}" data-specs-view="${id}" aria-pressed="${id === c.view}">${name}</button>`).join('')}</div>
    <p class="part-filter"><label for="specs-view">View</label><select id="specs-view">${views.map(([id, name]) => `<option value="${id}"${id === c.view ? ' selected' : ''}>${name}</option>`).join('')}</select></p>${filterHtml(map, c)}</div>
    <section class="v-view d-view" aria-label="${VIEWS.find(([id]) => id === c.view)[1]}">${viewHtml(map, { ...c, flowKey: (f) => flowKey(map, f) })}</section>`;
}
