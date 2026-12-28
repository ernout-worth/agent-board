// The tab Stories: the epics with their tickets.
import { esc } from './markdown.js';
import { href, link } from './shared.js';

/** The heading of an epic, a place a link can ask for (`data-want-spot="epic-<number>"`): `none` is what is in no epic. */
const heading = (number, text) => `<h2 id="epic-${number}" tabindex="-1">${esc(text)}</h2>`;

export function storiesHtml(d, r) {
  const title = Object.fromEntries(d.columns.map((c) => [c.id, c.title]));
  const row = (card) => `<li><a class="story" href="${esc(href({ ...r, item: card.id }))}">
      <span class="ref">${esc(card.key ?? `#${card.number}`)}</span><span class="name">${esc(card.name)}</span>
      <span class="tag state-${card.column}">${esc(title[card.column])}</span></a></li>`;
  const outside = (i) => `<li><a class="story" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">
      <span class="ref">${esc(i.key ?? i.ref)}</span><span class="name">${esc(i.name ?? 'Could not be read')} <small>${esc(i.ref)}</small></span>
      <span class="tag ${i.state === 'CLOSED' ? 'state-done' : ''}">${i.state === 'CLOSED' ? 'Done' : i.state === 'OPEN' ? 'Open' : 'Unknown'}</span></a></li>`;
  const used = new Set();
  const epics = d.epics.map((e) => {
    const all = e.groups.flatMap((g) => g.items);
    const groups = e.groups.map((g) => {
      const rows = g.items.map((i) => {
        const card = i.number != null && d.cards.find((c) => c.number === i.number);
        if (card) used.add(card.id);
        return card ? row(card) : outside(i);
      });
      return `<h3>${esc(g.title)}</h3><ul class="stories">${rows.join('')}</ul>`;
    });
    const done = all.filter((i) => i.state === 'CLOSED').length;
    return `<section class="epic"><header>${heading(e.number, e.key ? `${e.key} · ${e.name}` : e.name)}
      <p>${done} of ${all.length} stories done. ${link(e.url, e.state === 'CLOSED' ? 'Epic on GitHub (closed)' : 'Epic on GitHub')}</p></header>${groups.join('')}</section>`;
  });
  const loose = d.cards.filter((c) => c.number != null && !used.has(c.id));
  if (loose.length) epics.push(`<section class="epic"><header>${heading('none', d.epics.length ? 'Not in an epic' : 'All stories')}</header><ul class="stories">${loose.map(row).join('')}</ul></section>`);
  return epics.join('') || '<p class="empty">No issues in this repository yet. Create one on GitHub and it shows up here.</p>';
}
