// What stands next to the drawing (or the list) about the part or the line that is chosen on Specs. Text in, text out.
import { esc } from './markdown.js';

const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? ''));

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

/** "Step 2 of 5: Address and day", for one step of the map, with its flow. Null: the line or the part is in no flow. */
export function stepOf(map, id) {
  for (const [i, flow] of map.flows.entries()) {
    const at = flow.steps.findIndex((s) => s.id === id);
    if (at >= 0) return { flow, i, step: flow.steps[at], words: `Step ${at + 1} of ${flow.steps.length}` };
  }
  return null;
}

const acts = (c, page) => `<div class="s-acts">${page}<button type="button" class="quiet" id="chosen-clear" data-choose-nothing>Show everything again</button></div>`;

/** `c`: what the views get. `kind`: the words for the kind of the part. */
export function partPanelHtml(map, c, part, kind) {
  const bySlug = new Map(map.parts.map((p) => [p.slug, p]));
  const lines = linesOf(map, part.slug);
  const facts = [
    ...part.does.map((t) => `<li><span aria-hidden="true">✓</span><span><span class="visually-hidden">Does: </span>${c.inl(t)}</span></li>`),
    ...part.never.map((t) => `<li><span aria-hidden="true">✕</span><span>Never: ${c.inl(t)}</span></li>`),
  ].join('');
  // One row per part at the other end: first what it gives, then what it gets.
  const rows = (some) => [...new Set(some.map((l) => l.near))].map((slug) => {
    const words = [['gives', true], ['gets', false]].flatMap(([word, gives]) => {
      const texts = some.filter((l) => l.near === slug && l.gives === gives).map((l) => `${l.link.text ? c.inl(l.link.text) : 'something'}${l.mine === part.slug ? '' : ` <span class="muted">(${gives ? 'to' : 'from'} ${esc(bySlug.get(l.mine).name)})</span>`}`);
      return texts.length ? [`<em>${word}</em> ${list(texts)}`] : [];
    });
    const who = slug === part.slug ? '<span class="d-who">Itself</span>' : c.who(bySlug.get(slug), `part-panel-${slug}`);
    return `<li>${who}<span>${words.join('; ')}</span></li>`;
  }).join('');
  const talk = (title, some, more = '') => (some.length ? `<div><h3>${title}</h3><ul class="s-talk">${rows(some)}</ul>${more}</div>` : '');
  const outside = (l) => bySlug.get(l.near).outside;
  const talked = lines.length
    ? talk('It talks to, inside the product', lines.filter((l) => !outside(l))) + talk('And with the outside', lines.filter(outside),
      '<p><button type="button" class="d-link" id="view-io-panel" data-specs-view="io" data-focus="view-io">Show in “What goes in and out?”</button></p>')
    : '<p class="muted">The map names no line for this part.</p>';

  const holds = map.parts.filter((p) => p.parent === part.slug);
  const inside = holds.length ? `<div><h3>In this group</h3><ul class="s-talk">${holds.map((p) => `<li>${c.who(p, `part-in-${p.slug}`)}</li>`).join('')}</ul></div>` : '';
  const around = bySlug.get(part.parent);

  const set = setOf(map, part.slug);
  const ids = new Set([...map.parts.filter((p) => set.has(p.slug)).flatMap((p) => p.steps), ...lines.map((l) => l.link.step)]);
  const flows = map.flows.map((flow, i) => {
    const steps = flow.steps.flatMap((s, at) => (ids.has(s.id) ? [`Step ${at + 1} of ${flow.steps.length}: ${c.plain(s.title)}`] : []));
    return steps.length ? `<li><button type="button" class="s-flow" id="flow-pick-${i}" data-specs-view="when" data-specs-flow="${esc(c.flowKey(flow))}">${esc(flow.title)}<small>${steps.join('<br>')}</small></button></li>` : '';
  }).join('');

  return `<aside class="d-panel s-panel" aria-labelledby="chosen-title">
    <div><p class="muted s-kind">${esc(kind[0].toUpperCase() + kind.slice(1))}${around ? ` in ${esc(around.name)}` : ''}</p><h3 id="chosen-title" tabindex="-1">${esc(part.name)}</h3>${part.about ? `<p>${c.inl(part.about)}</p>` : ''}${c.runsOn(part)}</div>
    ${facts ? `<ul class="s-facts">${facts}</ul>` : ''}${inside}${talked}
    <div><h3>It takes part in</h3>${flows ? `<ul class="s-flows">${flows}</ul>` : '<p class="muted">It takes part in no flow.</p>'}</div>
    ${acts(c, `<a class="button quiet" id="chosen-page" href="${c.to(part)}">Open the page of ${esc(part.name)}</a>`)}</aside>`;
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
    ${acts(c, '')}</aside>`;
}

/**
 * The drawing again, small and without words: where the chosen parts are. Only narrow, where there is no drawing.
 * `mark(slug)`: the class of that part.
 */
export function miniHtml(places, name, mark, words) {
  const rect = (cls, { x, y, w, h }, slug) => `<rect class="${cls}"${slug ? ` data-part="${esc(slug)}"` : ''} x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/>`;
  return `<div class="s-mini"><svg viewBox="0 0 ${places.width} ${places.height}" role="img" aria-label="${esc(`The drawing of ${name}, small. ${words}`)}">${rect('d-product', places.product)}${
    [...places.frames].map(([slug, r]) => rect(`d-frame ${mark(slug)}`, r, slug)).join('')}${[...places.boxes].map(([slug, r]) => rect(`s-block ${mark(slug)}`, r, slug)).join('')}</svg><p class="muted">${esc(words)}</p></div>`;
}
