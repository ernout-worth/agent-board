// The tabs with documents (ADR, Design system, Security): a list with a search field, and one document open. A tab that is one file shows that document at once.
import { esc, markdown } from './markdown.js';
import { askShortHtml, requestHtml, requestsOn } from './request.js';
import { changedHtml, markHtml } from './marks.js';
import { screenHeadHtml } from './screen-head.js';
import { slugOf } from './map.js';
import { withoutShort } from './short-text.js';
import { securityHtml } from './security-view.js';
import { choiceFor, inChoice, mapWithModules, partFilterHtml, partsOf, partTagsHtml } from './parts.js';

/** The documents whose title or text holds every word of `query`. */
export function filterDocs(docs, query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return docs.filter((x) => {
    const hay = `${x.title}\n${x.summary ?? ''}\n${x.text ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** How long the filter and its number look back, as src/changes.mjs does. */
const RECENT_MS = 14 * 86_400_000;

/** "All" and what changed lately (AB-154), here and on Specs. `since` is when the board started to look: while that is less than 14 days ago, it says so. */
export function changedSegHtml(since, all, changed, on, now, label = 'Which documents') {
  const young = now - Date.parse(since) < RECENT_MS;
  const name = young ? `Changed since ${new Date(since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Changed in 14 days';
  const button = (id, value, pressed, text, count) => `<button type="button" id="${id}" data-docs-changed="${value}" aria-pressed="${pressed}">${esc(text)} <span class="count">${count}</span></button>`;
  return `<div class="seg docs-changed" role="group" aria-label="${label}">${button('docs-all', '', !on, 'All', all)}${button('docs-recent', '1', on, name, changed)}</div>`;
}

/** The names of what a filter hides while it waits for you, and the way back (docs/design/filters.md). `names` are HTML, `back` the attributes of the button. */
export function hidesHtml(names, back) {
  if (!names.length) return '';
  const listed = names.slice(0, 3).map((x) => `“${x}”`).join(', ');
  const rest = names.length > 3 ? ` and ${names.length - 3} more` : '';
  return `<p class="hides"><strong>This filter hides ${names.length === 1 ? '1 card that waits' : `${names.length} cards that wait`} for you:</strong> ${listed}${rest}. <button type="button" class="quiet"${back}>Show all</button></p>`;
}

/** `tab`: { id, name, docs }. `ui`: what the page lends: href(route), ic(name), ago(time), requests (what the server says is asked), req (what is being typed), part (the choice of the part filter), recent (only what changed lately). `query`: the search text. `item`: the file that is open. */
export function docsHtml(d, r, tab, item, query, ui) {
  if (!tab) return `<div class="docs"><p class="empty">This project has no documents for this tab.</p></div>`;
  // Security is one file too, and a screen of its own.
  if (tab.id === 'security') return securityHtml(d, r, ui, tab.docs[0]);
  if (tab.single) return openHtml(d, r, tab, tab.docs[0], ui);
  const open = item && tab.docs.find((x) => x.name === item);
  if (open) return openHtml(d, r, tab, open, ui);
  const about = mapWithModules(d.map?.text);
  const found = about ? new Map(tab.docs.map((x) => [x, x.text == null ? null : partsOf(x.text, about.map)])) : null;
  const chosen = about ? choiceFor(ui.part, about.modules) : '';
  const inPart = (x) => !found || inChoice(found.get(x), chosen, about.modules);
  // Without `changes` the board does not know what changed, so it offers no choice and says no number.
  const recent = Boolean(d.changes && ui.recent);
  const shown = filterDocs(tab.docs, query).filter((x) => inPart(x) && (!recent || x.changed));
  const card = (x) => docCardHtml(x, tab, r, ui, found?.get(x));
  const kept = new Set(shown);
  const groups = (tab.groups ?? [{ name: null, docs: tab.docs.map((x) => x.name) }])
    .map((g) => ({ name: g.name, docs: g.docs.map((n) => tab.docs.find((x) => x.name === n)).filter((x) => x && kept.has(x)) }))
    .filter((g) => g.docs.length);
  const named = !!tab.groups?.some((g) => g.name);
  // What is open is remembered with the lanes of Board (ui.folds); a group nobody touched is open. While searching, groups with a match are open and nothing is saved.
  const many = (tab.groups?.length ?? 0) > 1;
  const block = (g) => {
    if (!named) return `<section class="docs-group"><ul class="rules">${g.docs.map(card).join('')}</ul></section>`;
    const id = `docs:${tab.id}:${g.name ?? '~rest'}`;
    const narrowed = Boolean(query.trim() || chosen || recent);
    const open = narrowed ? true : (ui.folds?.[id] ?? true);
    return `<details class="docs-group${g.name || !named ? '' : ' rest'}"${narrowed ? '' : ` data-fold-id="${esc(id)}"`}${open ? ' open' : ''}><summary><h2>${esc(g.name ?? 'Other')}</h2><span class="count">${g.docs.length}</span></summary><ul class="rules">${g.docs.map(card).join('')}</ul></details>`;
  };
  const tools = many ? '<p class="fold"><button type="button" class="quiet" data-docs-fold="collapse">Collapse all</button><button type="button" class="quiet" data-docs-fold="expand">Expand all</button></p>' : '';
  // Which filter is on, and how to see everything again. With a module chosen, one line under the cards says what else holds for it.
  const showPart = (value, text) => `<button type="button" class="quiet" data-part-show="${value}">${text}</button>`;
  const name = chosen.startsWith('m:') ? chosen.slice(2) : { whole: 'Whole product', other: 'Other parts', none: 'No part yet' }[chosen];
  const bar = about ? partFilterHtml([...found.values()], about.modules, chosen) : '';
  const on = chosen ? `<p class="muted part-on">Showing ${esc(name)} only. ${showPart('', 'Show all parts')}</p>` : '';
  const seg = d.changes ? changedSegHtml(d.changes.since, tab.docs.filter(inPart).length, tab.docs.filter((x) => inPart(x) && x.changed).length, recent, ui.now ?? Date.now()) : '';
  const onlyChanged = recent ? '<p class="muted part-on">Showing what changed only. <button type="button" class="quiet" data-docs-changed="">Show all</button></p>' : '';
  // The choice and the part can hide a card that waits for you; the line names it.
  const waiting = tab.docs.filter((x) => requestsOn(ui.requests, x).running?.state === 'pr' && !(inPart(x) && (!recent || x.changed)));
  const hides = hidesHtml(waiting.map((x) => esc(x.short && x.short.state !== 'none' ? x.short.rule : x.title)), `${recent ? ' data-docs-changed=""' : ''}${chosen ? ' data-part-show=""' : ''}`);
  const whole = chosen.startsWith('m:') ? tab.docs.filter((x) => found.get(x)?.whole && !kept.has(x) && (!recent || x.changed)).length : null;
  const also = whole == null ? '' : `<p class="muted part-also">${whole ? `${whole} more ${recent ? 'that changed ' : ''}${whole === 1 ? 'holds' : 'hold'} for the whole product. ${showPart('whole', 'Show')}` : `No others ${recent ? 'that changed ' : ''}hold for the whole product.`}</p>`;
  return `<div class="docs docs-cards">${screenHeadHtml(tab.id, d) || `<h1>${esc(tab.name)}</h1>`}
    ${countHtml(tab.docs)}
    ${seg}${bar}<p class="docs-find"><label for="doc-q">Search in ${esc(tab.name)}</label><input id="doc-q" type="search" value="${esc(query)}" autocomplete="off" aria-controls="doc-list"></p>
    <p class="muted" role="status">${shown.length === tab.docs.length ? `${tab.docs.length} ${tab.docs.length === 1 ? 'document' : 'documents'}` : `${shown.length} of ${tab.docs.length} match`}</p>
    ${onlyChanged}${on}${hides}${tools}<div id="doc-list" class="docs-groups${named ? ' named' : ''}">${groups.map(block).join('')}</div>${shown.length ? '' : '<p class="empty">Nothing matches.</p>'}${also}</div>`;
}

/** One document as a card. `found` is what `partsOf` read in it; without it the card has no tags. */
export function docCardHtml(x, tab, r, ui, found) {
  const { cls, mark } = statusOfCard(x, ui);
  const number = x.name.match(/^(?:adr-?)?(\d+)/i)?.[1];
  const tags = found ? partTagsHtml(found, { href: partHref(r, ui) }) : '';
  const stands = shortMark(x);
  // The link names the mark, so who goes from link to link hears it too.
  const markId = mark ? `mark-${encodeURIComponent(x.path)}` : '';
  const named = mark.replace(/^<span class="[^"]*"/, `$& id="${esc(markId)}"`);
  const top = number || mark || tags || stands ? `<span class="rule-top">${number ? `<span class="ref">${esc(number)}</span>` : ''}${tags}${stands}${named}</span>` : '';
  const short = x.short && x.short.state !== 'none' ? x.short : null;
  const at = esc(ui.href({ project: r.project, view: tab.id, item: x.name }));
  const text = x.text == null ? '<p class="muted">This document is too large, or is not text, to show here.</p>' : short ? (short.meaning ? `<p>${esc(short.meaning)}</p>` : '') : x.summary ? `<p>${esc(x.summary)}</p>` : '';
  const under = short?.state === 'check' ? `<p class="rule-check">${esc(changedSince(short))} <a href="${at}">Compare</a></p>` : x.short?.state === 'none' ? askShortHtml(x, tab.id, ui) : '';
  const changed = x.changed ? changedHtml(x.changed, ui.now) : '';
  return `<li class="rule${cls}">${top}<strong><a href="${at}"${mark ? ` aria-describedby="${esc(markId)}"` : ''}>${esc(short ? short.rule : x.title)}</a></strong>${text}${changed}${under}</li>`;
  }

/** The day a short version was checked, as "9 Sep 2026". */
const day = (iso) => {
  const at = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(at.getTime()) ? iso : at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const changedSince = (short) => (short.edited ? 'The short text changed after it was checked.' : short.checked ? `The details changed after the short text was checked on ${day(short.checked)}.` : 'The short text was never checked against the details.');
const shortMark = (x) => (x.short?.state === 'check' ? markHtml('later', 'Check the short text') : x.short?.state === 'none' ? markHtml('later', 'No short version yet') : '');

/** One line under the head: how the short versions of all documents of this screen stand. */
function countHtml(docs) {
  const of = (state) => docs.filter((x) => x.short?.state === state).length;
  const [step, check, none] = [of('step'), of('check'), of('none')];
  const unread = docs.length - step - check - none;
  const said = [`${step} short ${step === 1 ? 'version is' : 'versions are'} in step with ${step === 1 ? 'its' : 'their'} file`, `${check} to check`, `${none} ${none === 1 ? 'file has' : 'files have'} none yet`, ...(unread ? [`${unread} could not be read`] : [])];
  return `<p class="muted short-count">${said.join(' · ')}</p>`;
}

/** The page of a part on Specs. */
const partHref = (r, ui) => (name) => ui.href({ project: r.project, view: 'specs', item: slugOf(name) });

/** The one mark of a card. A request of yours wins over what the file says. */
function statusOfCard(x, ui) {
  const running = requestsOn(ui.requests, x).running;
  if (running?.state === 'pr') return { cls: ' asks', mark: markHtml('you', 'Waits for you') };
  if (running) return { cls: '', mark: markHtml('making', 'Being changed') };
  if (x.statusKind === 'holds') return { cls: '', mark: markHtml('holds', 'In force') };
  if (x.statusKind === 'withdrawn') return { cls: ' gone', mark: '<span class="tag">Withdrawn</span>' };
  return { cls: '', mark: x.status ? `<span class="tag">${esc(x.status)}</span>` : '' };
}

function openHtml(d, r, tab, x, ui) {
  const back = tab.single ? '' : `<a class="m-back" href="${esc(ui.href({ project: r.project, view: tab.id }))}">${ui.ic('back')}Back to ${esc(tab.name)}</a>`;
  const about = tab.single ? null : mapWithModules(d.map?.text);
  const tags = about && x.text != null ? `${partTagsHtml(partsOf(x.text, about.map), { href: partHref(r, ui), all: true })} ` : '';
  const short = !tab.single && x.short && x.short.state !== 'none' ? x.short : null;
  const md = (text) => `<div class="md page">${markdown(text, d.repo, { levels: true, base: x.url })}</div>`;
  const body = x.text == null ? '<p class="muted">This document is too large, or is not text, to show here.</p>' : short ? shortHtml(x, short, md, ui) : md(x.text);
  const none = !tab.single && x.short?.state === 'none';
  return `<div class="docs">${tab.single ? screenHeadHtml(tab.id, d) : ''}${back}
    <p class="docs-meta">${none ? `${shortMark(x)} ` : ''}${tags}${x.status ? `<span class="tag">${esc(x.status)}</span> ` : ''}<span class="muted">${esc(x.path)}</span> · <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Open on GitHub</a></p>
    ${requestHtml(x, tab.id, ui)}
    ${none ? askShortHtml(x, tab.id, ui) : ''}
    ${body}</div>`;
}

/** The file in two: the text before its first `## ` heading (without the title and the `Key: value` lines) and one part per heading. */
function partsOfFile(text) {
  const parts = [{ name: null, lines: [] }];
  let fence = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : /^##[ \t]+(.+?)[ \t#]*$/.exec(line);
    if (heading) parts.push({ name: heading[1], lines: [] });
    else parts.at(-1).lines.push(line);
  }
  parts[0].lines = parts[0].lines.filter((l) => !/^#[ \t]|^[*_]*(Status|Date)[*_]*[ \t]*:|^[ \t>*_+-]*Part[*_]*[ \t]*:/i.test(l));
  return parts.map((p) => ({ name: p.name, text: p.lines.join('\n').trim() }));
}

/** An opened document with a short version: that first, whether it still matches, and the rest of the file folded per heading. */
function shortHtml(x, short, md, ui) {
  const [intro, ...parts] = partsOfFile(withoutShort(x.text));
  const fold = (name, i) => `doc:${x.path}:${i}`;
  const folds = parts.map((p, i) => `<details class="doc-part" data-fold-id="${esc(fold(p.name, i))}"${ui.folds?.[fold(p.name, i)] ? ' open' : ''}><summary>${esc(p.name)}</summary>${md(p.text)}</details>`).join('');
  const whole = `doc:${x.path}:whole`;
  const same = short.state === 'step' ? markHtml('holds', 'In step') : markHtml('later', 'Check the short text');
  return `<h1>${esc(x.title)}</h1>
    <section class="short-version"><h2>The short version, as on the card</h2><p><strong>${esc(short.rule)}</strong></p>${short.meaning ? `<p>${esc(short.meaning)}</p>` : ''}</section>
    <section class="short-match"><h2>Does it still match the file the agents build on?</h2>${same}
      <p>It is the top of <code>${esc(x.path)}</code>, the file the agents read. Not a copy.</p>
      <p>${short.state === 'step' ? `The short text was checked against the details on ${esc(day(short.checked))}. The details are the same since.` : esc(changedSince(short))}</p></section>
    <section class="doc-rest"><h2>The rest of the file, for the agents</h2>${intro.text ? md(intro.text) : ''}${folds}
      <details class="doc-part" data-fold-id="${esc(whole)}"${ui.folds?.[whole] ? ' open' : ''}><summary>Read the whole file</summary>${md(x.text)}</details></section>`;
}
