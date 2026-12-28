// The top of Specs and its three views: what the product is made of (the drawing), what happens when, and what goes
// in and out. One at a time, and none draws all lines at once. Text in, text out: specs.js lends how it writes a part
// and a line of the map.
import { firstParagraph, readBrief, storyOf } from './brief.js';
import { draw } from './drawing.js';
import { drawingHtml } from './drawing-view.js';
import { modulesOf } from './map.js';
import { esc, markdown } from './markdown.js';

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

/** What the drawing says about one part. It names every part it has a line with. */
function looksOf(map, c, modules, frames) {
  const bySlug = new Map(map.parts.map((p) => [p.slug, p]));
  return (slug) => {
    const p = bySlug.get(slug);
    const [kind, kindWords] = kindOf(p, modules, frames);
    const talks = map.parts.filter((o) => o !== p && map.links.some((l) => (l.from === slug && l.to === o.slug) || (l.to === slug && l.from === o.slug))).map((o) => o.name);
    const about = c.plain(firstSentence(p.about));
    return {
      kind, kindWords, name: p.name, id: `part-${slug}`, href: c.to(p), current: p === c.chosen,
      about, aboutText: about.replace(/<[^>]+>/g, ''), talks: talks.length ? `Talks to: ${talks.join(', ')}` : 'Talks to no other part',
    };
  };
}

/** What it is made of in numbers, how to read the drawing, and where the lines to the outside are. */
function panelHtml(map, modules, inner, groups) {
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
    ${outside ? '<p class="muted d-wide-only">Only the lines inside the product are drawn here. Lines to the outside are in <button type="button" class="d-link" data-specs-view="io" data-focus="view-io">What goes in and out?</button></p>' : ''}</aside>`;
}

/** Every line of the map in words, under the part that gives it, with the flow and the name of its step. */
function wordsHtml(map, c) {
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const stepOf = (id) => {
    for (const flow of map.flows) for (const step of flow.steps) if (step.id === id) return `${c.inl(flow.title)}: ${c.inl(step.title)}`;
    return 'in no flow';
  };
  const line = (l) => `<li>to <a href="${c.to(part(l.to))}">${esc(part(l.to).name)}</a>${l.text ? `: ${c.inl(l.text)}` : ''} <span class="muted">· ${stepOf(l.step)}</span></li>`;
  const givers = map.parts.filter((p) => map.links.some((l) => l.from === p.slug));
  if (!map.links.length) return '<p class="muted">The map has no lines yet.</p>';
  const summary = map.links.length === 1 ? 'The 1 line in words' : `All ${map.links.length} lines in words`;
  return `<details class="rest d-words" data-fold-id="specs/lines"${c.folds?.['specs/lines'] ? ' open' : ''}><summary>${summary}</summary><div class="d-cols">${
    givers.map((p) => `<section><h4>${esc(p.name)} gives</h4><ul>${map.links.filter((l) => l.from === p.slug).map(line).join('')}</ul></section>`).join('')}</div></details>`;
}

/** The first view: the whole product as one drawing, with the lines inside it. */
function madeHtml(map, c) {
  if (!map.parts.length) return '<p class="muted">The map names no parts yet.</p>';
  const modules = new Set(modulesOf(map).map((m) => m.part.slug));
  const places = drawingOf(map, c.name, c.memory);
  c.remember?.(places.memory);
  const outside = new Set(map.parts.filter((p) => p.outside).map((p) => p.slug));
  const inside = (road) => !outside.has(road.a) && !outside.has(road.b);
  const lines = places.roads.filter(inside).length;
  // Counted as they are seen: a frame that is no module is a group, not one of the parts.
  const inner = map.parts.filter((p) => !p.outside && (modules.has(p.slug) || !places.frames.has(p.slug)));
  const groups = map.parts.length - outside.size - inner.length;
  const drawing = drawingHtml(places, { name: c.name, part: looksOf(map, c, modules, places.frames), line: (road) => (inside(road) ? {} : null) });
  return `<div class="d-wrap"><div class="d-main"><p class="d-cap"><strong>The whole product</strong> <span class="muted">${
    many(inner.length, 'part')}${groups ? ` in ${many(groups, 'group')}` : ''} and ${lines === 0 ? 'no lines' : lines === 1 ? 'the 1 line' : `the ${lines} lines`} between them</span></p>${drawing}${wordsHtml(map, c)}</div>${panelHtml(map, modules, inner, groups)}</div>`;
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
function whenHtml(map, c) {
  const inStep = new Set(map.flows.flatMap((f) => f.steps.map((s) => s.id)));
  // A step number that no flow has is a mistake of the map: its line is listed here too, not lost.
  const loose = streams(map, map.links.filter((l) => !inStep.has(l.step)), c);
  const rest = loose.length ? `<h3>Not part of a step (${loose.length})</h3><ul class="m-plain">${loose.map((x) => `<li class="m-mini">${x}</li>`).join('')}</ul>` : '';
  if (!map.flows.length) return `<p class="muted">The map has no flows yet.</p>${rest}`;
  const at = map.flows[c.flow] ? c.flow : 0;
  const pick = map.flows.length < 2 ? '' : `<div class="v-pick${map.flows.length >= FLOW_LIST ? ' v-long' : ''}"><div class="seg" role="group" aria-label="Flow">${map.flows.map((f, i) => `<button type="button" id="flow-${i}" data-specs-flow="${i}" aria-pressed="${i === at}">${esc(f.title)}</button>`).join('')}</div>
    <p class="part-filter"><label for="specs-flow">Flow</label><select id="specs-flow">${map.flows.map((f, i) => `<option value="${i}"${i === at ? ' selected' : ''}>${esc(f.title)}</option>`).join('')}</select></p></div>`;
  const step = (s) => {
    const lines = map.links.filter((l) => l.step === s.id);
    const named = map.parts.filter((p) => p.steps.includes(s.id) || lines.some((l) => l.from === p.slug || l.to === p.slug));
    return `<li>${c.badge(s.id)}<div><strong>${c.inl(s.title)}</strong> <span class="muted">${c.inl(s.text)}</span>
      ${named.length ? `<span class="v-tags">${named.map((p) => `<a class="part-link" href="${c.to(p)}"><span class="tag part">${esc(p.name)}</span></a>`).join('')}</span>` : ''}${streams(map, lines, c).map((x) => `<span class="m-mini">${x}</span>`).join('')}</div></li>`;
  };
  return `${pick}<h3>${esc(map.flows[at].title)}</h3><ol class="v-steps">${map.flows[at].steps.map(step).join('')}</ol>${rest}`;
}

/** The third view: one row per part outside. Each line names the part the map names on it, never the block around it. */
function ioHtml(map, c) {
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const rows = map.parts.filter((p) => p.outside).map((o) => {
    const side = (end, other, word) => map.links.filter((l) => l[end] === o.slug && !part(l[other]).outside).map((l) => `<li>${c.inl(l.text)} <span class="muted">· ${word} ${esc(part(l[other]).name)}</span></li>`);
    const out = side('to', 'from', 'from');
    const comes = side('from', 'to', 'to');
    const talked = map.parts.filter((p) => !p.outside && map.links.some((l) => (l.from === o.slug && l.to === p.slug) || (l.to === o.slug && l.from === p.slug)));
    const never = talked.flatMap((p) => p.never.map((t) => `<li>${c.inl(t)} <span class="muted">· ${esc(p.name)}</span></li>`));
    const cell = (title, items) => `<div><h4>${title}</h4>${items.length ? `<ul>${items.join('')}</ul>` : '<p class="muted">nothing</p>'}</div>`;
    return `<li class="v-row"><h3>${c.link(o)} <span class="muted">outside</span></h3>${cell('Goes out', out)}${cell('Comes in', comes)}${never.length ? cell('Never', never) : ''}</li>`;
  });
  return rows.length ? `<p class="muted">Everything the product gives to, or gets from, the outside.</p><ul class="v-io">${rows.join('')}</ul>` : '<p class="muted">The map names nobody and nothing outside the product yet.</p>';
}

/** The switch and the chosen view. `c`: { name, view, flow, chosen, folds, link(p), to(p), plain, inl, badge } and, for the
 * places of the drawing, `memory` (what was kept) and remember(memory). */
export function viewsHtml(map, c) {
  const view = VIEWS.some(([id]) => id === c.view) ? c.view : 'made';
  return `<div class="v-switch"><div class="seg" role="group" aria-label="View">${VIEWS.map(([id, name]) => `<button type="button" id="view-${id}" data-specs-view="${id}" aria-pressed="${id === view}">${name}</button>`).join('')}</div>
    <p class="part-filter"><label for="specs-view">View</label><select id="specs-view">${VIEWS.map(([id, name]) => `<option value="${id}"${id === view ? ' selected' : ''}>${name}</option>`).join('')}</select></p></div>
    <section class="v-view${view === 'made' ? ' d-view' : ''}" aria-label="${VIEWS.find(([id]) => id === view)[1]}">${{ made: madeHtml, when: whenHtml, io: ioHtml }[view](map, c)}</section>`;
}
