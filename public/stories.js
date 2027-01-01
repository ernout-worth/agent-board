// The tab Stories: the epics with their tickets.
import { finishedBoxHtml, finishedEpics, needsOf } from './board-view.js';
import { esc } from './markdown.js';
import { partFilterOf, partTagsHtml } from './parts.js';
import { foldsOf, href, link, spot } from './shared.js';

const NONE = '<p class="empty">No issues in this repository yet. Create one on GitHub and it shows up here.</p>';

/** The heading of an epic, a place a link can ask for (`data-want-spot="epic-<number>"`): `none` is what is in no epic. */
const heading = (number, text) => `<h2 id="epic-${number}" tabindex="-1">${esc(text)}</h2>`;

/* The epic a link asked for keeps its heading while you stay on that address, also when the part leaves it no stories. */
let wanted = null;
globalThis.addEventListener?.('hashchange', () => { if (wanted && wanted.address !== location.hash) wanted = null; });
function askedSpot() {
  if (spot.id?.startsWith('epic-') && spot.address === globalThis.location?.hash) wanted = { id: spot.id, address: spot.address };
  return wanted && wanted.address === globalThis.location?.hash ? wanted.id : null;
}

/** `part` is the choice of the filter Part, the same one as on every screen. `now` decides which epics are finished. */
export function storiesHtml(d, r, part = globalThis.localStorage?.getItem(`part:${d.id}`) ?? '', now = Date.now()) {
  const asked = askedSpot();
  const byPart = partFilterOf(d, part);
  const on = byPart?.name ?? '';
  const title = Object.fromEntries(d.columns.map((c) => [c.id, c.title]));
  const row = (card) => `<li><a class="story" href="${esc(href({ ...r, item: card.id }))}">
      <span class="ref">${esc(card.key ?? `#${card.number}`)}</span><span class="name">${esc(card.name)}${byPart && card.parts ? ` ${partTagsHtml(card.parts)}` : ''}</span>
      <span class="tag state-${card.column}">${esc(title[card.column])}</span></a></li>`;
  const outside = (i) => `<li><a class="story" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">
      <span class="ref">${esc(i.key ?? i.ref)}</span><span class="name">${esc(i.name ?? 'Could not be read')} <small>${esc(i.ref)}</small></span>
      <span class="tag ${i.state === 'CLOSED' ? 'state-done' : ''}">${i.state === 'CLOSED' ? 'Done' : i.state === 'OPEN' ? 'Open' : 'Unknown'}</span></a></li>`;
  const used = new Set();
  const cardOf = (i) => i.number != null && d.cards.find((c) => c.number === i.number);
  // With a part chosen, what has no card has no part either. An epic counts what it shows.
  const shows = (card) => !on || (card && byPart.keeps(card));
  // With a part chosen you asked for what is shown, so no epic is hidden.
  const finished = on ? new Set() : finishedEpics(d, now);
  const ticked = Boolean(foldsOf(d)['board/finished']);
  // Is there nothing but finished epics, then they show, without a tick box.
  const listed = new Set(d.epics.flatMap((e) => e.groups.flatMap((g) => g.items).map((i) => i.number)));
  const other = d.epics.some((e) => !finished.has(e.number)) || d.cards.some((c) => c.number != null && !listed.has(c.number));
  const boxed = other ? finished : new Set();
  const epics = d.epics.map((e) => {
    const all = e.groups.flatMap((g) => g.items).filter((i) => shows(cardOf(i)));
    const groups = e.groups.map((g) => {
      const rows = g.items.flatMap((i) => {
        const card = cardOf(i);
        if (card) used.add(card.id);
        return !shows(card) ? [] : [card ? row(card) : outside(i)];
      });
      return on && !rows.length ? '' : `<h3>${esc(g.title)}</h3><ul class="stories">${rows.join('')}</ul>`;
    });
    // A link that asks for the epic still gets there.
    if (boxed.has(e.number) && !ticked && asked !== `epic-${e.number}`) return '';
    const title = e.key ? `${e.key} · ${e.name}` : e.name;
    const onGitHub = link(e.url, e.state === 'CLOSED' ? 'Epic on GitHub (closed)' : 'Epic on GitHub');
    if (on && !all.length) return asked === `epic-${e.number}` ? `<section class="epic"><header>${heading(e.number, title)}<p>No tickets in this part. ${onGitHub}</p></header></section>` : '';
    const done = all.filter((i) => i.state === 'CLOSED').length;
    return `<section class="epic"><header>${heading(e.number, title)}
      <p>${done} of ${all.length} tickets done. ${onGitHub}</p></header>${groups.join('')}</section>`;
  });
  const loose = d.cards.filter((c) => c.number != null && !used.has(c.id) && shows(c));
  if (loose.length || (on && asked === 'epic-none')) epics.push(`<section class="epic"><header>${heading('none', d.epics.length ? 'Not in an epic' : 'All tickets')}${loose.length ? '' : '<p>No tickets in this part.</p>'}</header><ul class="stories">${loose.map(row).join('')}</ul></section>`);
  const rows = epics.join('');
  const tools = byPart || boxed.size ? `<div class="tools"><div class="bar-left">${byPart?.html ?? ''}${finishedBoxHtml(boxed.size, ticked)}</div></div>` : '';
  if (!byPart) return tools + (rows || (boxed.size ? '' : NONE));
  // Only what Stories lists without a part: a brief without a number is not on it.
  const hidden = on ? needsOf(d).filter((c) => c.number != null && !byPart.keeps(c)) : [];
  const line = on ? `<p class="filter-line"><span class="chip">${esc(`Part: ${on}`)}</span><button type="button" class="quiet" id="all-everything" data-part-show="" data-then="part-filter">Show everything</button>${
    hidden.length ? `<span><strong>This filter hides ${hidden.length} ticket${hidden.length === 1 ? ' that waits' : 's that wait'} for you:</strong> ${hidden.map((c) => esc(c.key ?? `#${c.number}`)).join(', ')}.</span>` : ''}</p>` : '';
  return `${tools}${line}${rows || (on ? '<p class="none-line">No tickets in this part.</p>' : NONE)}`;
}
