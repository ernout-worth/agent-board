// The page of one part on Specs: its part of the map, and everything that names it. Text in, text out: specs.js hands over what it drew from the map.
import { waitingOf } from './decision.js';
import { docCardHtml } from './docs.js';
import { esc } from './markdown.js';
import { partsOf } from './parts.js';
import { partRisks } from './security-view.js';
import { cardRowHtml, waitNote } from './waiting.js';

const SHOWN = 3;
export const MAKING = ['building', 'prereview', 'review'];
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What names the module `part`: the ADR cards, design rules, map decisions, open items and tickets. What holds for the whole product is only counted. */
export function heldBy(d, map, part) {
  const docs = (id) => {
    const tab = d.docs?.find((t) => t.id === id);
    const all = (tab?.docs ?? []).map((x) => ({ x, found: x.text == null ? null : partsOf(x.text, map) }));
    return { tab, mine: all.filter((c) => c.found?.parts.includes(part.name)), whole: all.filter((c) => c.found?.whole).length, unread: all.filter((c) => !c.found).length };
  };
  const of = (items) => items.filter((x) => x.parts.includes(part.slug));
  const adr = docs('adr');
  // A decision of the map that links to one of the cards is that card, so it is not counted twice.
  const decisions = of(map.decisions).filter((x) => !adr.mine.some((c) => x.url?.endsWith(c.x.name)));
  const tickets = (d.cards ?? []).filter((c) => c.column !== 'brief' && c.parts?.parts.includes(part.name));
  return { adr, design: docs('design'), decisions, decided: adr.mine.length + decisions.length, questions: of(map.questions), proposed: of(map.proposed), tickets };
}

/** `drawn`: { notices, about, facts, question(q), proposal(x), decision(x) }, as the Specs tab draws them. */
export function partPageHtml(d, r, map, part, ui, drawn) {
  const held = heldBy(d, map, part);
  const { adr, design, decisions, tickets } = held;
  const at = (view, item) => esc(ui.href({ project: r.project, view, item }));
  // The filter of ADR and Design system knows modules only; any other part is under "Other parts".
  const choice = part.module && !part.outside ? `m:${part.name}` : 'other';
  const choose = (view, text) => `<a href="${at(view)}" data-part-choose="${esc(choice)}">${text}</a>`;
  const block = (id, title, n, html) => `<section class="p-block" id="${id}" tabindex="-1" aria-labelledby="${id}-title"><h2 id="${id}-title">${title} <span class="count">${n}</span></h2>${html}</section>`;
  const counts = [];
  const blocks = [];
  const add = (id, count, ...rest) => {
    counts.push(`<li><button type="button" class="quiet" data-goto="${id}">${count}</button></li>`);
    blocks.push(block(id, ...rest));
  };

  // What is over the first three folds away on the page itself: nothing of the part is only somewhere else.
  const more = (id, n, words, html) => `<details class="rest" data-fold-id="${id}"${ui.folds?.[id] ? ' open' : ''}><summary>${n} more ${words}</summary>${html}</details>`;
  const open = [...held.proposed.map(drawn.proposal), ...held.questions.map(drawn.question)];
  if (open.length) add('page-open', many(open.length, 'open question'), 'Open questions', open.length, `<ul class="m-asks m-open tone">${open.slice(0, SHOWN).join('')}</ul>${open.length > SHOWN ? more('page/open', open.length - SHOWN, 'open', `<ul class="m-asks m-open tone">${open.slice(SHOWN).join('')}</ul>`) : ''}`);

  const cards = (side, view) => (side.mine.length ? `<ul class="rules">${side.mine.slice(0, SHOWN).map((c) => docCardHtml(c.x, side.tab, r, ui, c.found)).join('')}</ul>` : '');
  const whole = (n) => (n ? `, and ${n} for the whole product` : '');
  const rest = (side, view, name) => {
    const more = Math.max(0, side.mine.length - SHOWN);
    const line = [more ? `${more} more for ${esc(part.name)}` : '', side.whole ? `${side.whole} that ${side.whole === 1 ? 'holds' : 'hold'} for the whole product` : ''].filter(Boolean).join(', and ');
    return `<p class="muted">${line ? `${line}. ` : ''}${side.mine.length ? choose(view, `All on ${name} →`) : ''}</p>`;
  };
  const { decided } = held;
  if (decided) {
    const left = Math.max(0, SHOWN - adr.mine.length);
    const inMap = decisions.slice(0, left);
    // A decision of the map that is a card further down than the three shown is listed here with the rest.
    const folded = [...decisions.slice(left), ...map.decisions.filter((x) => x.parts.includes(part.slug) && adr.mine.slice(SHOWN).some((c) => x.url?.endsWith(c.x.name)))];
    add('page-decisions', `${many(decided, 'decision')}${whole(adr.whole)}`, 'Decisions', decided,
      `${cards(adr, 'adr')}${inMap.length ? `<ul class="m-cards">${inMap.map(drawn.decision).join('')}</ul>` : ''}${folded.length ? more('page/why', folded.length, 'in the map', `<ul class="m-cards">${folded.map(drawn.decision).join('')}</ul>`) : ''}${rest(adr, 'adr', 'ADR')}`);
  }
  if (design.mine.length) add('page-design', `${many(design.mine.length, 'design rule')}${whole(design.whole)}`, 'Design rules', design.mine.length, `${cards(design, 'design')}${rest(design, 'design', 'Design system')}`);

  if (tickets.length) {
    const done = (some) => some.filter((c) => c.column === 'done').length;
    const making = (some) => some.filter((c) => MAKING.includes(c.column)).length;
    const state = (some) => `${done(some)} of ${some.length} here done${making(some) ? `, ${making(some)} being made` : ''}`;
    const epics = d.epics.map((e) => ({ e, mine: tickets.filter((c) => c.epic === e.number) })).filter((x) => x.mine.length);
    const loose = tickets.filter((c) => !d.epics.some((e) => e.number === c.epic)).length;
    const waiting = waitingOf(d).map((x) => x.card).filter((c) => tickets.includes(c));
    const more = (n, word) => (n > SHOWN ? `<p class="muted">and ${n - SHOWN} more ${word}</p>` : '');
    add('page-work', `${done(tickets)} of ${many(tickets.length, 'ticket')} done${making(tickets) ? `, ${making(tickets)} being made` : ''}`, 'Work', tickets.length,
      `${epics.length ? `<ul class="m-cards">${epics.slice(0, SHOWN).map((x) => `<li><strong>${esc(x.e.name)}</strong><span class="muted">${state(x.mine)}</span></li>`).join('')}</ul>${more(epics.length, 'epics')}` : ''}${
        waiting.length ? `<h3>Waiting for you here</h3><ul class="rows">${waiting.slice(0, SHOWN).map((c) => cardRowHtml(r.project, c, waitNote(c))).join('')}</ul>${more(waiting.length, 'waiting')}` : ''}${
        loose ? `<p class="muted">${many(loose, 'ticket')} without an epic</p>` : ''}<p>${part.module && !part.outside ? choose('board', 'These tickets on Board →') : `<a href="${at('board')}">These tickets on Board →</a>`}</p>`);
  }

  const risks = partRisks(d, r, part, ui);
  if (risks.n) add('page-risks', many(risks.n, 'risk'), 'Risks', risks.n, risks.html);

  const unread = adr.unread + design.unread;
  return `<div class="m-page m-part-page"><a class="m-back" href="${at('specs')}">${ui.ic('back')}The map of ${esc(d.name)}</a>
    <header><p class="muted">Part</p><h1 id="detail-title" tabindex="-1">${esc(part.name)}</h1>
      <p>Everything that holds for this part of ${esc(d.name)}, on one page. The same cards as on ADR and Design system, and nothing that is not there too.</p>
      <p class="muted">${d.map.draft ? 'The block below is this part in a draft of docs/map.md.' : `The block below is this part in docs/map.md${d.map.folder ? ' and docs/map/, the files' : ', the file'} the agents read.`} <a href="${esc(ui.href({ project: r.project, view: 'specs', query: { view: 'made', mark: part.slug } }))}" data-want-spot="chosen-title">Show it in the drawing</a></p></header>
    ${drawn.notices}
    <section class="p-map">${drawn.about}${drawn.facts}</section>
    ${unread ? `<p class="notice">${many(unread, 'document')} could not be read, so more may hold for this part.</p>` : ''}
    ${counts.length ? `<ul class="p-counts">${counts.join('')}</ul>${blocks.join('')}` : `<p class="muted">No ${unread ? 'document that could be read, ' : 'decision, rule '}or ticket names this part yet.</p>`}</div>`;
}
