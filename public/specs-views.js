// The top of Specs and its three views: what the product is made of, what happens when, and what goes in and out.
// One at a time, and none draws all lines at once. Text in, text out: specs.js lends how it writes a part, a step and a line of the map.
import { firstParagraph, readBrief, storyOf } from './brief.js';
import { modulesOf } from './map.js';
import { esc, markdown } from './markdown.js';
import { markHtml } from './marks.js';
import { heldBy } from './part-page.js';

export const VIEWS = [['made', 'What is it made of?'], ['when', 'What happens when?'], ['io', 'What goes in and out?']];
/** More boxes than this are not calm: groups or rows take their place. */
const BOXES = 9;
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
    ? `<section class="v-waits tone"><h2>${many(waiting, 'open question')} ${waiting === 1 ? 'waits' : 'wait'} for you</h2><p><button type="button" class="quiet" data-goto="still-open">Answer below</button></p></section>`
    : '<section class="v-calm"><p>Nothing waits for you here.</p></section>';
  return `<div class="v-top"><section class="v-is"><h2>What it is</h2>${intro ? md(intro) : '<p class="muted">Nothing says yet what this project is. Ask the lead to write a README: every agent reads it first.</p>'}${
    story ? `<details class="rest" data-fold-id="specs/story"${ui.folds?.['specs/story'] ? ' open' : ''}><summary>The story</summary>${md(story)}</details>` : ''}</section>${waits}</div>`;
}

/** The first view: three columns without lines. */
function madeHtml(map, c) {
  const product = map.parts.filter((p) => !p.outside);
  const modules = new Set(modulesOf(map).map((m) => m.part));
  const inside = (p) => product.filter((x) => x.parent === p.slug);
  // Parts with nothing inside them, and modules: what a group counts. A part that only holds other parts has a box too.
  const leaves = product.filter((p) => modules.has(p) || !inside(p).length);
  const top = product.filter((p) => !p.parent);
  const groups = top.filter((p) => inside(p).length);
  const group = product.length > BOXES ? groups.find((p) => p.slug === c.group) : null;
  const grouped = !group && product.length > BOXES && groups.length > 1 && top.length <= BOXES;
  const shown = group ? inside(group) : grouped ? top : product;
  const isModule = shown.filter((p) => modules.has(p));
  const noGroups = product.length > BOXES && !groups.length;
  const rows = !noGroups && (isModule.length > BOXES || (!group && !grouped && product.length > BOXES));

  const talks = (p) => {
    const names = [...modules].filter((o) => o !== p && map.links.some((l) => (l.from === p.slug && l.to === o.slug) || (l.to === p.slug && l.from === o.slug))).map((o) => o.name);
    return names.length ? `Talks to: ${esc(names.join(', '))}` : 'Talks to no other module';
  };
  const asks = (parts) => {
    const open = map.questions.filter((q) => parts.some((p) => q.parts.includes(p.slug)));
    const yours = open.filter(c.yours).length;
    return yours ? markHtml('you', `${many(yours, 'question')} for you`) : open.length ? `<span class="m-mini">${many(open.length, 'open question')}</span>` : '';
  };
  const box = (p) => {
    const children = grouped ? inside(p) : [];
    if (children.length) {
      return `<li class="v-box v-group"><strong>${esc(p.name)}</strong><span class="m-mini">${many(children.length, 'part')}: ${esc(children.map((x) => x.name).join(', '))}</span>${asks([p, ...children])}<button type="button" class="quiet" id="group-${esc(p.slug)}" data-specs-group="${esc(p.slug)}">Open this group<span class="visually-hidden">: ${esc(p.name)}</span></button></li>`;
    }
    const module = modules.has(p);
    const held = module && !rows ? c.held(p) : null;
    const counts = held ? [held.decided ? many(held.decided, 'decision') : '', held.tickets.length ? many(held.tickets.length, 'ticket') : ''].filter(Boolean).join(' · ') : '';
    const of = p.parent && p.parent !== group?.slug ? map.parts.find((x) => x.slug === p.parent) : null;
    return `<li class="v-box${module ? ' v-module' : ''}${p === c.chosen ? ' m-sel' : ''}">${c.link(p)}<span class="m-mini">${c.plain(firstSentence(p.about))}</span>${asks([p])}${
      counts ? `<span class="m-mini">${counts}</span>` : ''}${module ? `<span class="m-mini">${talks(p)}</span>` : ''}${of && !modules.has(of) ? `<span class="m-mini">Part of ${esc(of.name)}</span>` : ''}</li>`;
  };
  const list = (parts, cls = '') => `<ul class="v-boxes${rows ? ' v-rows' : ''}${cls}">${parts.map(box).join('')}</ul>`;
  const technical = shown.filter((p) => !modules.has(p));
  const middle = !modules.size || grouped
    ? list(shown, noGroups ? ' v-three' : '')
    : `${isModule.length ? list(isModule, noGroups ? ' v-three' : '') : ''}${technical.length ? `<h4>Technical parts</h4>${list(technical, noGroups ? ' v-three' : '')}` : ''}`;
  const sum = grouped ? `${many(leaves.length, 'part')} in ${many(groups.length, 'group')}` : modules.size ? `${many(isModule.length, 'module')} · ${many(technical.length, 'technical part')}` : many(shown.length, 'part');
  const outside = (parts, title) => `<section class="v-side"><h3>${title}</h3>${parts.length ? `<ul class="v-boxes">${parts.map((p) => `<li class="v-box v-out${p === c.chosen ? ' m-sel' : ''}">${c.link(p)}<span class="m-mini">${c.plain(firstSentence(p.about))}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing on this side.</p>'}</section>`;
  const out = map.parts.filter((p) => p.outside);
  return `${modules.size ? '' : '<p class="muted">The map names no modules yet. The architect can mark them.</p>'}${noGroups ? '<p class="muted">The map has no groups.</p>' : ''}
    <div class="v-cols">${outside(out.filter((p) => p.place === 'left'), 'Comes in from outside')}
    <section class="v-product">${group ? `<p><button type="button" class="quiet" id="specs-all" data-specs-group="">← All of ${esc(c.name)}</button></p><h3 id="specs-group" tabindex="-1">${c.link(group)} <span class="muted">${sum}</span></h3>` : `<h3>${esc(c.name)} <span class="muted">${sum}</span></h3>`}${middle}</section>
    ${outside(out.filter((p) => p.place !== 'left'), 'Goes out to outside')}</div>`;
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

/** The switch and the chosen view. `c`: { name, view, flow, group, chosen, link(p), to(p), plain, inl, badge, held(p), yours(question) }. */
export function viewsHtml(map, c) {
  const view = VIEWS.some(([id]) => id === c.view) ? c.view : 'made';
  return `<div class="v-switch"><div class="seg" role="group" aria-label="View">${VIEWS.map(([id, name]) => `<button type="button" id="view-${id}" data-specs-view="${id}" aria-pressed="${id === view}">${name}</button>`).join('')}</div>
    <p class="part-filter"><label for="specs-view">View</label><select id="specs-view">${VIEWS.map(([id, name]) => `<option value="${id}"${id === view ? ' selected' : ''}>${name}</option>`).join('')}</select></p></div>
    <section class="v-view" aria-label="${VIEWS.find(([id]) => id === view)[1]}">${{ made: madeHtml, when: whenHtml, io: ioHtml }[view](map, c)}</section>`;
}
