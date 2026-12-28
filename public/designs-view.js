// What the tab Designs shows: every design in one list, and one open beside it with its screens. Text in, text out.
// Titles, names and addresses come from files and folders on this computer, so all of them are escaped.
import { modulesOf, parseMap } from './map.js';
import { markHtml, partTagHtml } from './marks.js';
import { esc } from './markdown.js';
import { screenHeadHtml } from './screen-head.js';
import { ago, href } from './shared.js';

/** The list only offers to search when it is longer than this. */
const FIND_FROM = 8;
/** Of the finished tickets the latest ones are named; the others are a number. */
const DONE_SHOWN = 3;

/** The groups of the list, in their order. Nothing waits for you until a design can be approved (AB-161). */
const GROUPS = [
  ['waiting', 'Waiting for you'],
  ['team', 'With the team'],
  ['approved', 'Approved'],
  ['none', 'No status yet'],
  ['earlier', 'Earlier'],
];

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();
const address = (d, item) => esc(href({ project: d.id, view: 'designs', item }));

/** The address of a file in the folder of a design, as the server has it. `path` is what follows the project. */
const fileUrl = (d, path) => `/designs/${encodeURIComponent(d.id)}/${path.split('/').map(encodeURIComponent).join('/')}`;
/** Of a sketch. Its `key` has the id of its design in front, unless it is in the folder of config.json. */
export const srcOf = (screen, d) => fileUrl(d, screen.key);
export const proposalUrl = (design, d) => fileUrl(d, `${design.id}/${design.proposal}`);

const briefOf = (d, design) => (d.briefs ?? []).find((b) => same(b.slug, design.brief)) ?? null;

/** The tickets of the epic of a design's brief, as cards of the board. */
function ticketsOf(d, brief) {
  if (!brief?.epic) return [];
  const epic = (d.epics ?? []).find((e) => e.number === brief.epic);
  const listed = new Set((epic?.groups ?? []).flatMap((g) => g.items).map((i) => i.number).filter((n) => n != null));
  return (d.cards ?? []).filter((c) => c.number != null && (c.epic === brief.epic || listed.has(c.number)));
}

/** A design with what is known about it: its brief, its tickets, what replaced it and the group it stands in. */
export function factsOf(d, design) {
  const brief = briefOf(d, design);
  const tickets = ticketsOf(d, brief);
  const replacedBy = d.designs.find((o) => o !== design && same(o.replaces, design.id)) ?? null;
  const done = tickets.filter((c) => c.column === 'done').length;
  const built = tickets.length > 0 && done === tickets.length;
  const group = replacedBy || built ? 'earlier' : tickets.length ? 'approved' : design.designer ? 'team' : 'none';
  return { design, brief, tickets, done, built, replacedBy, group };
}

/** The one status of a design, as a mark. */
function statusHtml(f) {
  if (f.replacedBy) return markHtml('later', 'Replaced');
  if (f.built || f.group === 'approved') return markHtml('holds', 'Approved');
  return f.group === 'team' ? markHtml('turn', 'With the designer') : markHtml('later', 'No status yet');
}

/** [{ id, name, rows }], the groups that hold a design. In a group the latest change comes first. */
export function groupsOf(d) {
  const facts = d.designs.map((x) => factsOf(d, x)).sort((a, b) => (Date.parse(b.design.changedAt) || 0) - (Date.parse(a.design.changedAt) || 0));
  return GROUPS.map(([id, name]) => ({ id, name, rows: facts.filter((f) => f.group === id) })).filter((g) => g.rows.length);
}

/**
 * The design an address shows: the one it names, the one whose sketch it names, else the first of the list.
 * The panel of a brief or a proposal keeps its design behind it: `brief:<design>` and `proposal:<design>`.
 */
export function designFor(d, item) {
  const named = (id) => d.designs.find((x) => x.id === id);
  return (
    named(item) ??
    named(/^(?:brief|proposal):(.+)$/.exec(item ?? '')?.[1]) ??
    d.designs.find((x) => x.screens.some((s) => s.key === item)) ??
    groupsOf(d)[0]?.rows[0].design ??
    null
  );
}

/** The line under a title in the list. */
function lineOf(f) {
  const { design, tickets } = f;
  const screens = plural(design.screens.length, 'screen');
  if (f.replacedBy) return `${screens} · replaced by ${f.replacedBy.title}`;
  if (f.built) return `${screens} · built, ${tickets.length === 1 ? 'its ticket is done' : `all ${tickets.length} tickets done`}`;
  if (tickets.length) return `${screens} · ${f.done} of ${plural(tickets.length, 'ticket')} done`;
  return design.changedAt ? `${screens} · changed ${ago(design.changedAt)}` : screens;
}

/** The rows of the list. A search opens "Earlier" and does not remember that. */
export function listHtml(d, r, { query = '', folds = {} } = {}) {
  const open = designFor(d, r.item);
  const find = query.trim().toLowerCase();
  const groups = groupsOf(d).map((g) => ({ ...g, rows: g.rows.filter((f) => f.design.title.toLowerCase().includes(find)) })).filter((g) => g.rows.length);
  if (!groups.length) return '<p class="none-line" role="status">No design has that in its title.</p>';
  const row = (f) => `<li><a id="design-row-${esc(f.design.id)}" href="${address(d, f.design.id)}"${f.design === open ? ' aria-current="page"' : ''}>
      <strong>${esc(f.design.title)}</strong><span class="muted">${esc(lineOf(f))}</span>${f.group === 'approved' || f.group === 'earlier' ? '' : statusHtml(f)}</a></li>`;
  return groups
    .map((g) => {
      const title = `${esc(g.name)} <span class="count">${g.rows.length}</span>`;
      const rows = `<ul class="plain">${g.rows.map(row).join('')}</ul>`;
      if (g.id !== 'earlier') return `<h2>${title}</h2>${rows}`;
      if (find) return `<details open><summary id="design-earlier">${title}</summary>${rows}</details>`;
      const shown = folds['designs/earlier'] ?? g.rows.some((f) => f.design === open);
      return `<details data-fold-id="designs/earlier"${shown ? ' open' : ''}><summary id="design-earlier">${title}</summary>${rows}</details>`;
    })
    .join('');
}

/** On a narrow screen the list is one list to choose from, with a line that keeps the numbers in sight. */
function pickHtml(d, open) {
  const groups = groupsOf(d);
  const options = groups
    .map((g) => `<optgroup label="${esc(g.name)}">${g.rows.map((f) => `<option value="${esc(f.design.id)}"${f.design === open ? ' selected' : ''}>${esc(f.design.title)}</option>`).join('')}</optgroup>`)
    .join('');
  return `<div class="design-pick"><p class="filter"><label>Design <select id="design-pick">${options}</select></label></p><p class="muted">${groups.map((g) => `${g.rows.length} ${esc(g.name.toLowerCase())}`).join(' · ')}</p></div>`;
}

/** The modules of the map that the brief or a ticket names, written as the map writes them. */
function modulesNamed(d, f) {
  if (!d.map?.text) return [];
  const text = [f.brief?.name, f.brief?.body, ...f.tickets.flatMap((c) => [c.name, c.body])].join('\n');
  const word = (name) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u');
  return modulesOf(parseMap(d.map.text)).map((m) => m.part.name).filter((name) => word(name).test(text));
}

/** The tickets per column, in the order of the board. */
function ticketsHtml(d, f) {
  if (!f.tickets.length) return f.brief?.epic ? `<p>The board found no tickets of its epic, #${Number(f.brief.epic)}.</p>` : '<p>None yet.</p>';
  const link = (c) => `<a href="${esc(href({ project: d.id, view: 'board', item: c.id }))}">${c.key ? `<span class="key">${esc(c.key)}</span> ` : ''}${esc(c.name)}</a>`;
  const rows = d.columns.flatMap((column) => {
    const cards = f.tickets.filter((c) => c.column === column.id);
    if (!cards.length) return [];
    const cut = column.id === 'done' && cards.length > DONE_SHOWN + 1 ? DONE_SHOWN : cards.length;
    const older = cut < cards.length ? `<li class="muted">and ${cards.length - cut} older</li>` : '';
    return [`<li class="lbl">${esc(column.title)}</li><li><ul class="plain">${cards.slice(0, cut).map((c) => `<li>${link(c)}</li>`).join('')}${older}</ul></li>`];
  });
  return `<ul class="ticket-states">${rows.join('')}</ul>
      <p><a id="design-board" data-show-epic="${Number(f.brief.epic)}" href="${esc(href({ project: d.id, view: 'board' }))}">Show them on Board</a></p>`;
}

/** "Belongs to": the brief, its tickets and what the design replaces. A design with none of those says so. */
function belongsHtml(d, f) {
  const { design, brief } = f;
  if (!design.brief && !design.replaces) return '<p class="none-line">Nothing is linked to this design: no brief and no tickets.</p>';
  const old = design.replaces && d.designs.find((x) => x !== design && same(x.id, design.replaces));
  const replaces = old ? `<a id="design-replaces" href="${address(d, old.id)}">${esc(old.title)}</a>` : design.replaces ? `${esc(design.replaces)} <span class="muted">· there is no design with this name</span>` : 'No earlier design.';
  const briefPart = brief
    ? `<h4>Brief</h4><p><a href="${address(d, `brief:${design.id}`)}"><strong>${esc(brief.name)}</strong></a> ${markHtml(brief.status === 'approved' ? 'holds' : 'later', brief.status === 'approved' ? 'Approved' : 'Draft')}</p>
      <h4>Tickets${f.tickets.length ? ` <span class="count">${f.tickets.length}</span> <span class="muted">${f.done} done</span>` : ''}</h4>${ticketsHtml(d, f)}`
    : '';
  return `<div class="design-about"><h3>Belongs to</h3>${briefPart}<h4>Replaces</h4><p>${replaces}</p></div>`;
}

function openHtml(d, design) {
  const f = factsOf(d, design);
  const drawnFor = f.brief
    ? `Drawn for the brief <a id="design-brief" href="${address(d, `brief:${design.id}`)}">${esc(f.brief.name)}</a>`
    : design.brief
      ? `Drawn for the brief ${esc(design.brief)}, which the board does not have`
      : 'Not drawn for a brief';
  const shot = (s, i) => `<li><a id="design-shot-${i + 1}" href="${address(d, s.key)}"><span class="thumb" style="aspect-ratio:${Number(s.w)}/${Math.min(Number(s.h), Number(s.w) * 0.72)}">
        <iframe loading="lazy" tabindex="-1" aria-hidden="true" title="" src="${esc(srcOf(s, d))}" data-w="${Number(s.w)}" style="width:${Number(s.w)}px;height:${Number(s.h)}px"></iframe></span>
        <span class="name">${i + 1} · ${esc(s.title)}</span></a></li>`;
  return `<section class="design-open" data-open="${esc(design.id)}" aria-labelledby="design-title">
    <header class="design-head"><p class="muted">${drawnFor}</p>
      <h2 id="design-title" tabindex="-1">${esc(design.title)}</h2>
      <p class="design-state">${statusHtml(f)}${modulesNamed(d, f).map(partTagHtml).join('')}<span class="muted">${plural(design.screens.length, 'screen')}${design.changedAt ? ` · changed ${esc(ago(design.changedAt))}` : ''}</span></p>
    </header>
    ${design.proposal ? `<p><a id="design-proposal" href="${address(d, `proposal:${design.id}`)}">Read the proposal</a></p>` : ''}
    ${belongsHtml(d, f)}
    <h3>The screens <span class="count">${design.screens.length}</span></h3>
    <ul class="designs shots">${design.screens.map(shot).join('')}</ul>
  </section>`;
}

/** The whole tab. `query` is what is typed under "Find a design"; `folds` says whether "Earlier" was opened. */
export function designsViewHtml(d, r, { query = '', folds = {} } = {}) {
  const open = designFor(d, r.item);
  if (!open) return screenHeadHtml('designs', d);
  const find = d.designs.length > FIND_FROM;
  return `<div class="designs-page">${screenHeadHtml('designs', d)}<div class="designs-wrap">
    <nav class="design-list" aria-label="Designs">
      ${find ? `<input type="search" id="design-find" placeholder="Find a design" aria-label="Find a design" value="${esc(query)}">` : ''}
      <div id="design-rows">${listHtml(d, r, { query: find ? query : '', folds })}</div>
    </nav>
    ${pickHtml(d, open)}
    ${openHtml(d, open)}
  </div></div>`;
}
