// The top of Specs and its three views: what the product is made of (the drawing), what happens when, and what goes
// in and out. One at a time, and none draws all lines at once. Text in, text out: specs.js lends how it writes a part
// and a line of the map.
import { firstParagraph, readBrief, storyOf } from './brief.js';
import { draw } from './drawing.js';
import { drawingHtml, inReading } from './drawing-view.js';
import { modulesOf, slugOf } from './map.js';
import { esc, markdown } from './markdown.js';
import { linePanelHtml, linesOf, miniHtml, partPanelHtml, setOf, stepOf } from './specs-panel.js';

export const VIEWS = [['made', 'What is it made of?'], ['when', 'What happens when?'], ['io', 'What goes in and out?']];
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
 * What the address asks for, as far as the map has it: what is not there is left out, without a word. A part and a
 * line are never both chosen. `at`: { view, part, flow, line }, all as the address writes them.
 */
export function choiceIn(map, at = {}) {
  const part = map.parts.find((p) => p.slug === at.part) ?? null;
  return {
    view: VIEWS.some(([id]) => id === at.view) ? at.view : 'made',
    part,
    line: part ? null : map.links.find((l) => lineKey(map, l) === at.line) ?? null,
    flow: Math.max(0, map.flows.findIndex((f) => flowKey(map, f) === at.flow)),
  };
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
 * How the choice shows in the drawing, the same in every view. A chosen part has a thick border and its neighbours
 * (what it has a line with, for a frame everything in it) stand out; of a chosen line its two parts do. The rest is
 * calm. Null: nothing is chosen.
 */
function marksOf(map, c) {
  if (!c.chosen && !c.line) return null;
  const set = c.chosen ? setOf(map, c.chosen.slug) : new Set();
  const near = new Set(c.chosen ? linesOf(map, c.chosen.slug).map((l) => l.near).filter((s) => !set.has(s)) : [c.line.from, c.line.to]);
  // A frame around something that stands out is not calm: it is where that stands.
  const around = new Set(map.parts.filter((p) => [...setOf(map, p.slug)].some((s) => s === c.chosen?.slug || near.has(s))).map((p) => p.slug));
  const mark = (slug) => (slug === c.chosen?.slug ? 'chosen' : near.has(slug) ? 'near' : set.has(slug) || around.has(slug) ? '' : 'calm');
  const road = (r) => {
    if (c.line) return r.links.some((l) => l === c.line || (l.from === c.line.from && l.to === c.line.to && l.text === c.line.text && l.step === c.line.step)) ? 'd-strong' : 'd-calm';
    return set.has(r.a) !== set.has(r.b) || [r.a, r.b].includes(c.chosen.slug) ? 'd-strong' : 'd-calm';
  };
  return { set, near, mark, road };
}

/** What a neighbour of the chosen part gives or gets, in a few words. */
function noteOf(map, c, slug) {
  const lines = linesOf(map, c.chosen.slug).filter((l) => l.near === slug && l.link.text);
  return [['gives', true], ['gets', false]].flatMap(([word, gives]) => {
    const texts = lines.filter((l) => l.gives === gives).map((l) => c.plain(l.link.text).replace(/<[^>]+>/g, ''));
    return texts.length ? [`${word} ${texts.join(', ')}`] : [];
  }).join('; ');
}

/** What the drawing says about one part. It names every part it has a line with. */
function looksOf(map, c, modules, frames, marks, says) {
  const bySlug = new Map(map.parts.map((p) => [p.slug, p]));
  return (slug) => {
    const p = bySlug.get(slug);
    const [kind, kindWords] = kindOf(p, modules, frames);
    const talks = map.parts.filter((o) => o !== p && map.links.some((l) => (l.from === slug && l.to === o.slug) || (l.to === slug && l.from === o.slug))).map((o) => o.name);
    const about = c.plain(firstSentence(p.about));
    const mark = marks?.mark(slug) ?? '';
    return {
      kind, kindWords, name: p.name, id: `part-${slug}`, pressed: p === c.chosen, mark, note: (mark === 'near' && c.chosen ? noteOf(map, c, slug) : '') || says?.(slug),
      about, aboutText: about.replace(/<[^>]+>/g, ''), talks: talks.length ? `Talks to: ${talks.join(', ')}` : 'Talks to no other part',
    };
  };
}

/** What it is made of in numbers, how to read the drawing, and where the lines to the outside are. */
function keyHtml(map, modules, inner, groups) {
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
    <div><h4>How to read it</h4><ul class="d-key">${kinds.map(([kind, words]) => `<li${kind === 'line' ? ' class="d-wide-only"' : ''}><i class="d-${kind}"></i>${words}</li>`).join('')}</ul></div>
    ${outside ? '<p class="muted d-wide-only">With nothing chosen, only the lines inside the product are drawn here. Choose a part to see all its lines. All lines to the outside are in <button type="button" class="d-link" data-specs-view="io" data-focus="view-io">What goes in and out?</button></p>' : ''}</aside>`;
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
  const lines = places.roads.filter(inside).length;
  // Counted as they are seen: a frame that is no module is a group, not one of the parts.
  const inner = map.parts.filter((p) => !p.outside && (modules.has(p.slug) || !places.frames.has(p.slug)));
  const groups = map.parts.length - outside.size - inner.length;
  const near = marks?.near.size;
  const caption = c.line
    ? `<strong>One line</strong> <span class="muted">and its two parts</span>`
    : c.chosen
      ? `<strong>${esc(c.chosen.name)}</strong> <span class="muted">${places.frames.has(c.chosen.slug) ? 'and what goes in and out of it' : near ? `and the ${many(near, 'part')} it talks to` : 'talks to no other part'}</span>`
      : `<strong>The whole product</strong> <span class="muted">${many(inner.length, 'part')}${groups ? ` in ${many(groups, 'group')}` : ''} and ${lines === 0 ? 'no lines' : lines === 1 ? 'the 1 line' : `the ${lines} lines`} between them</span>`;
  return { caption, line: (road) => (inside(road) ? {} : null), idle: keyHtml(map, modules, inner, groups), under: wordsHtml(map, c) };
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

/** The third view: one row per part outside. Each line names the part the map names on it, never the block around it. */
function ioView(map, c) {
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const rows = map.parts.filter((p) => p.outside).map((o) => {
    const side = (end, other, word) => map.links.filter((l) => l[end] === o.slug && !part(l[other]).outside).map((l) => `<li>${c.inl(l.text)} <span class="muted">· ${word} ${esc(part(l[other]).name)}</span></li>`);
    const out = side('to', 'from', 'from');
    const comes = side('from', 'to', 'to');
    const talked = map.parts.filter((p) => !p.outside && map.links.some((l) => (l.from === o.slug && l.to === p.slug) || (l.to === o.slug && l.from === p.slug)));
    const never = talked.flatMap((p) => p.never.map((t) => `<li>${c.inl(t)} <span class="muted">· ${esc(p.name)}</span></li>`));
    const cell = (title, items) => `<div><h4>${title}</h4>${items.length ? `<ul>${items.join('')}</ul>` : '<p class="muted">nothing</p>'}</div>`;
    return `<li class="v-row"><h3>${c.who(o, `part-${o.slug}`)} <span class="muted">outside</span></h3>${cell('Goes out', out)}${cell('Comes in', comes)}${never.length ? cell('Never', never) : ''}</li>`;
  });
  return { list: rows.length ? `<p class="muted">Everything the product gives to, or gets from, the outside.</p><ul class="v-io">${rows.join('')}</ul>` : '<p class="muted">The map names nobody and nothing outside the product yet.</p>' };
}

/**
 * What a view hands over. This is the one place for a view to come (a file of its own, and a line in VIEW_OF):
 * a function `(map, c, { places, modules, marks })` that gives either
 *   { list }                              a view in words, or
 *   { caption, line(road), idle, under, says(slug) }   a view of the drawing: the line above it, which lines it draws
 *                                         ({} or null), the panel while nothing is chosen, what stands under it, and
 *                                         optionally what a block says instead of its sentence (HTML, like the sentence).
 * The choice (marks, the panel of a part or a line, the small drawing) is added here, the same for every view.
 */
const VIEW_OF = { made: madeView, when: whenView, io: ioView };

/** The parts to choose from when narrow, where the drawing gives way to the panel. */
function moreHtml(map, c, places) {
  const item = (slug) => {
    const p = map.parts.find((x) => x.slug === slug);
    return `<li>${c.who(p, `part-more-${slug}`)}</li>`;
  };
  return `<details class="rest s-more" data-fold-id="specs/choose"${c.folds?.['specs/choose'] ? ' open' : ''}><summary>Choose another part</summary><ul>${inReading(places).map(item).join('')}</ul></details>`;
}

function viewHtml(map, c) {
  if (!map.parts.length) return '<p class="muted">The map names no parts yet.</p>';
  const modules = new Set(modulesOf(map).map((m) => m.part.slug));
  const places = drawingOf(map, c.name, c.memory);
  // A choice moves no block: the places come from the map and from what was kept, never from what is chosen.
  c.remember?.(places.memory);
  const marks = marksOf(map, c);
  const view = VIEW_OF[c.view](map, c, { places, modules, marks });
  const panel = c.chosen ? partPanelHtml(map, c, c.chosen, kindOf(c.chosen, modules, places.frames)[1]) : c.line ? linePanelHtml(map, c, c.line) : view.idle ?? '';
  const words = c.chosen ? `${c.chosen.name} is marked.` : marks ? `The line from ${map.parts.find((p) => p.slug === c.line.from).name} to ${map.parts.find((p) => p.slug === c.line.to).name} is marked.` : '';
  const mini = marks ? miniHtml(places, c.name, (slug) => (marks.mark(slug) ? `d-${marks.mark(slug)}` : ''), words) : '';
  let body = view.list;
  if (!body) {
    const line = (road) => {
      const chosen = marks && marks.road(road);
      // The lines of what is chosen are drawn also where the view would leave them out: those to and from outside.
      if (!view.line(road) && chosen !== 'd-strong') return null;
      return chosen ? { cls: chosen } : {};
    };
    body = drawingHtml(places, { name: c.name, part: looksOf(map, c, modules, places.frames, marks, view.says), line });
  }
  const more = `${marks ? moreHtml(map, c, places) : ''}${view.under ?? ''}`;
  return `<div class="d-wrap${panel ? ' s-with' : ''}${marks ? ' s-chosen' : ''}${view.list ? ' s-list' : ''}"><div class="s-head">${view.caption ? `<p class="d-cap" role="status">${view.caption}</p>` : ''}${mini}</div><div class="d-main">${body}</div>${panel}${more ? `<div class="s-under">${more}</div>` : ''}</div>`;
}

/** The list next to the views with every part of the map: choosing there is the same as clicking the block. */
function filterHtml(map, c) {
  if (!map.parts.length) return '';
  const modules = new Set(modulesOf(map).map((m) => m.part.slug));
  const options = [['', 'All parts'], ...map.parts.map((p) => [`${modules.has(p.slug) ? 'm' : 'p'}:${p.name}`, p.name, p === c.chosen])];
  return `<p class="part-filter s-part"><label for="part-filter">Part</label><select id="part-filter">${options.map(([value, name, on]) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></p>`;
}

/** The switch and the chosen view. `c`: { name, view, flow, chosen, line, folds, to(p), who(p, id, cls), plain, inl, badge, runsOn(p) } and, for the
 * places of the drawing, `memory` (what was kept) and remember(memory). */
export function viewsHtml(map, c) {
  return `<div class="v-switch"><div class="seg" role="group" aria-label="View">${VIEWS.map(([id, name]) => `<button type="button" id="view-${id}" data-specs-view="${id}" aria-pressed="${id === c.view}">${name}</button>`).join('')}</div>
    <p class="part-filter"><label for="specs-view">View</label><select id="specs-view">${VIEWS.map(([id, name]) => `<option value="${id}"${id === c.view ? ' selected' : ''}>${name}</option>`).join('')}</select></p>${filterHtml(map, c)}</div>
    <section class="v-view d-view" aria-label="${VIEWS.find(([id]) => id === c.view)[1]}">${viewHtml(map, { ...c, flowKey: (f) => flowKey(map, f) })}</section>`;
}
