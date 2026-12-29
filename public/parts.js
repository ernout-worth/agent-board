// Which part of the product a decision, a rule or a ticket is about: the line `Part:` at its top, read against the parts of the map.
// The board never guesses: nothing is taken from a title, a folder, an epic or a file name.
// Text in, text out: the server and the page both use it.
import { modulesOf, parseMap } from './map.js';
import { esc } from './markdown.js';
import { partTagHtml } from './marks.js';

export const WHOLE = 'Whole product';
/** A card shows this many tags, and then how many more. */
const SHOWN = 2;

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
// The look behind keeps a very long run of them quick: a report from an app can hold anything.
const bare = (s) => s.replace(/^[\s*_]+|(?<![\s*_])[\s*_]+$/g, '');

/** The lines above the first `## ` heading, without code and comments: that is where a document and a ticket say such things. */
function topOf(text) {
  const lines = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  const top = [];
  let fence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    else if (!fence && /^##\s/.test(line)) break;
    else if (!fence) top.push(line);
  }
  return top;
}

/** What the `Part:` line names: `parts` as the map writes them, `whole` for the whole product, `unknown` for names that are not on the map. */
export function partsOf(text, map) {
  const found = { parts: [], whole: false, unknown: [] };
  const value = topOf(text).map((l) => /^[ \t>*_+-]*Part[*_]*[ \t]*:(.*)$/i.exec(l)).find(Boolean)?.[1];
  for (const name of bare(value ?? '').split(',').map((n) => bare(bare(n).replace(/\.$/, ''))).filter(Boolean)) {
    const part = map.parts.find((p) => same(p.name, name));
    if (same(name, WHOLE)) found.whole = true;
    else if (!part) found.unknown.push(name);
    else if (!found.parts.includes(part.name)) found.parts.push(part.name);
  }
  return found;
}

let last = null; // the map that was read last, so a redraw doesn't read the same text again
/** The map with its modules, or null: a project without a map, or without modules on it, shows nothing about parts. */
export function mapWithModules(text) {
  if (!text) return null;
  if (last?.text !== text) {
    const map = parseMap(text);
    const modules = modulesOf(map).map((m) => m.part.name);
    last = { text, read: modules.length ? { map, modules } : null };
  }
  return last.read;
}

/** The choice of the filter as it holds for this map: '' (all), 'm:<module>', 'whole', 'other' or 'none'. */
export const choiceFor = (chosen, modules) => (['whole', 'other', 'none'].includes(chosen) || modules.some((m) => `m:${m}` === chosen) ? chosen : '');

const isNone = (p) => !p.parts.length && !p.whole;
const isOther = (p, modules) => p.parts.some((n) => !modules.includes(n));

/** Does what `partsOf` found fall under the choice? A document that could not be read (null) is only under "All parts". */
export function inChoice(p, chosen, modules) {
  if (!chosen) return true;
  if (!p) return false;
  if (chosen === 'whole') return p.whole;
  if (chosen === 'other') return isOther(p, modules);
  if (chosen === 'none') return isNone(p);
  return p.parts.includes(chosen.slice(2));
}

/** The list to choose from. `found` is what `partsOf` gave for everything on the screen; the choice itself stays in the list, also when nothing falls under it. */
export function partFilterHtml(found, modules, chosen) {
  const read = found.filter(Boolean);
  const options = [
    ['', 'All parts'],
    ...modules.map((m) => [`m:${m}`, m]),
    ['whole', WHOLE],
    ...(chosen === 'other' || read.some((p) => isOther(p, modules)) ? [['other', 'Other parts']] : []),
    ...(chosen === 'none' || read.some(isNone) ? [['none', 'No part yet']] : []),
  ];
  return `<p class="part-filter"><label for="part-filter">Part</label><select id="part-filter">${options.map(([value, name]) => `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></p>`;
}

/** The tags of one card, row or ticket. `href(name)`: the page of that part, or null. `all`: every tag, as when it is opened. */
export function partTagsHtml(p, { href = null, all = false } = {}) {
  if (!p) return '';
  const unknown = p.unknown.length ? `<span class="part-unknown">Not on the map: ${esc(p.unknown.join(', '))}</span>` : '';
  if (isNone(p)) return `<span class="part-tags">${partTagHtml('No part yet')}${unknown}</span>`;
  const tag = (name) => (href && name !== WHOLE ? `<a class="part-link" href="${esc(href(name))}">${partTagHtml(name)}</a>` : partTagHtml(name));
  const names = [...(p.whole ? [WHOLE] : []), ...p.parts];
  const shown = all ? names : names.slice(0, SHOWN);
  const more = names.length - shown.length;
  return `<span class="part-tags">${shown.map(tag).join('')}${more ? `<span class="muted">+${more}</span>` : ''}${unknown}</span>`;
}

/**
 * The filter Part as Board and Stories use it (AB-153), or null for a project without modules.
 * A brief has no module, so it is only under "All parts". `name` says what is chosen, empty when nothing is.
 */
export function partFilterOf(d, chosen) {
  const about = mapWithModules(d.map?.text);
  if (!about) return null;
  const on = choiceFor(chosen, about.modules);
  return {
    name: on.startsWith('m:') ? on.slice(2) : ({ whole: WHOLE, other: 'Other parts', none: 'No part yet' }[on] ?? ''),
    keeps: (card) => !on || (card.column !== 'brief' && inChoice(card.parts ?? null, on, about.modules)),
    html: partFilterHtml(d.cards.filter((c) => c.column !== 'brief').map((c) => c.parts ?? null), about.modules, on),
  };
}
