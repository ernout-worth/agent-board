// The tabs with documents (ADR, Design system, Security): a list with a search field, and one document open. A tab that is one file shows that document at once.
import { esc, markdown } from './markdown.js';
import { requestHtml, requestsOn } from './request.js';
import { markHtml } from './marks.js';
import { screenHeadHtml } from './screen-head.js';

/** The documents whose title or text holds every word of `query`. */
export function filterDocs(docs, query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return docs.filter((x) => {
    const hay = `${x.title}\n${x.summary ?? ''}\n${x.text ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** `tab`: { id, name, docs }. `ui`: what the page lends: href(route), ic(name), ago(time), requests (what the server says is asked), req (what is being typed). `query`: the search text. `item`: the file that is open. */
export function docsHtml(d, r, tab, item, query, ui) {
  if (!tab) return `<div class="docs"><p class="empty">This project has no documents for this tab.</p></div>`;
  if (tab.single) return openHtml(d, r, tab, tab.docs[0], ui);
  const open = item && tab.docs.find((x) => x.name === item);
  if (open) return openHtml(d, r, tab, open, ui);
  const shown = filterDocs(tab.docs, query);
  const card = (x) => {
    const { cls, mark } = statusOfCard(x, ui);
    const number = x.name.match(/^(?:adr-?)?(\d+)/i)?.[1];
    const top = number || mark ? `<span class="rule-top">${number ? `<span class="ref">${esc(number)}</span>` : ''}${mark}</span>` : '';
    const text = x.text == null ? '<p class="muted">This document is too large, or is not text, to show here.</p>' : x.summary ? `<p>${esc(x.summary)}</p>` : '';
    return `<li class="rule${cls}">${top}<strong><a href="${esc(ui.href({ project: r.project, view: tab.id, item: x.name }))}">${esc(x.title)}</a></strong>${text}</li>`;
  };
  const found = new Set(shown);
  const groups = (tab.groups ?? [{ name: null, docs: tab.docs.map((x) => x.name) }])
    .map((g) => ({ name: g.name, docs: g.docs.map((n) => tab.docs.find((x) => x.name === n)).filter((x) => x && found.has(x)) }))
    .filter((g) => g.docs.length);
  const named = !!tab.groups?.some((g) => g.name);
  // What is open is remembered with the lanes of Board (ui.folds); a group nobody touched is open. While searching, groups with a match are open and nothing is saved.
  const many = (tab.groups?.length ?? 0) > 1;
  const block = (g) => {
    if (!named) return `<section class="docs-group"><ul class="rules">${g.docs.map(card).join('')}</ul></section>`;
    const id = `docs:${tab.id}:${g.name ?? '~rest'}`;
    const open = query.trim() ? true : (ui.folds?.[id] ?? true);
    return `<details class="docs-group${g.name || !named ? '' : ' rest'}"${query.trim() ? '' : ` data-fold-id="${esc(id)}"`}${open ? ' open' : ''}><summary><h2>${esc(g.name ?? 'Other')}</h2><span class="count">${g.docs.length}</span></summary><ul class="rules">${g.docs.map(card).join('')}</ul></details>`;
  };
  const tools = many ? '<p class="fold"><button type="button" class="quiet" data-docs-fold="collapse">Collapse all</button><button type="button" class="quiet" data-docs-fold="expand">Expand all</button></p>' : '';
  return `<div class="docs docs-cards">${screenHeadHtml(tab.id, d) || `<h1>${esc(tab.name)}</h1>`}
    <p class="docs-find"><label for="doc-q">Search in ${esc(tab.name)}</label><input id="doc-q" type="search" value="${esc(query)}" autocomplete="off" aria-controls="doc-list"></p>
    <p class="muted" role="status">${shown.length === tab.docs.length ? `${tab.docs.length} ${tab.docs.length === 1 ? 'document' : 'documents'}` : `${shown.length} of ${tab.docs.length} match`}</p>
    ${tools}<div id="doc-list" class="docs-groups${named ? ' named' : ''}">${groups.map(block).join('')}</div>${shown.length ? '' : '<p class="empty">Nothing matches.</p>'}</div>`;
}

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
  const body = x.text == null ? '<p class="muted">This document is too large, or is not text, to show here.</p>' : `<div class="md page">${markdown(x.text, d.repo, { levels: true, base: x.url })}</div>`;
  return `<div class="docs">${tab.single ? screenHeadHtml(tab.id, d) : ''}${back}
    <p class="docs-meta">${x.status ? `<span class="tag">${esc(x.status)}</span> ` : ''}<span class="muted">${esc(x.path)}</span> · <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Open on GitHub</a></p>
    ${requestHtml(x, tab.id, ui)}
    ${body}</div>`;
}
