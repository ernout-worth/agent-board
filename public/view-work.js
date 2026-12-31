// "Where is the work?": what waits for you and what is being made, per part, counted as Home counts it, and the line
// that says it above a part in the middle. What could not be read is "Not known", never "no work". Text in, text out.
import { unreadOf, waitingOf } from './decision.js';
import { inReading } from './drawing-view.js';
import { modulesOf } from './map.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { MAKING } from './part-page.js';
import { requestsOnQuestion } from './request.js';

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const waits = (n, word) => `${many(n, word)} ${n === 1 ? 'waits' : 'wait'} for you`;

/** `d` is the project as the page has it. `of(slug)`: the work of one part; `loose`: the open tickets that name no part. */
export function workOf(d, map) {
  // Without modules on the map no ticket says which part it is about.
  const modules = modulesOf(map).length > 0;
  const cards = (d.cards ?? []).filter((c) => c.column !== 'brief');
  // The rows of Home. A row of tickets that are built together is one row, for every part one of them names.
  const rows = [...new Set(waitingOf({ ...d, cards: d.cards ?? [] }).flatMap((x) => (x.card && x.card.column !== 'brief' ? [x.card] : [])))];
  const together = (c) => [c, ...cards.filter((x) => (c.together ?? []).some((t) => t.id === x.id))];
  const forYou = new Set(rows.flatMap((c) => together(c).map((x) => x.id)));
  // The questions Home counts: those you can answer on this tab (specQuestionsOf).
  const asked = !d.map || d.map.draft ? [] : map.questions.filter((q) => q.options.length && !requestsOnQuestion(d.requests, q).running);
  const found = new Map();
  const of = (slug) => {
    if (!found.has(slug)) {
      const name = map.parts.find((p) => p.slug === slug).name;
      const names = (c) => Boolean(c.parts?.parts.includes(name));
      const tickets = cards.filter(names);
      found.set(slug, {
        questions: asked.filter((q) => q.parts.includes(slug)),
        // Any question of the map for this part, also one Home does not count: then the words don't say there is none.
        open: map.questions.some((q) => q.parts.includes(slug)),
        waiting: rows.filter((c) => together(c).some(names)),
        making: tickets.filter((c) => MAKING.includes(c.column) && !forYou.has(c.id)),
        tickets: tickets.length,
        done: tickets.filter((c) => c.column === 'done').length,
      });
    }
    return found.get(slug);
  };
  const loose = modules ? cards.filter((c) => c.column !== 'done' && !c.parts?.parts.length && !c.parts?.whole).length : 0;
  return { modules, unread: unreadOf(d) != null, of, loose };
}

const busy = (w) => Boolean(w.questions.length || w.waiting.length || w.making.length);

/** What a block says. */
function saysHtml(work, w) {
  const marks = [
    w.questions.length && markHtml('you', `${many(w.questions.length, 'question')} for you`),
    w.waiting.length && markHtml('you', `${many(w.waiting.length, 'ticket')} for you`),
    w.making.length && markHtml('making', `${w.making.length} being made`),
  ].filter(Boolean);
  // A small block or frame shows the short words, a narrow frame with a longer name the last: what waits for you goes before what is being made.
  if (marks.length) return [marks.join(' '), ...(w.questions.length || w.waiting.length ? ['Waits for you', 'For you'].map((t) => markHtml('you', t)) : ['Being made', 'Making'].map((t) => markHtml('making', t)))];
  if (work.unread) return markHtml('later', 'Not known');
  if (!work.modules) return 'Tickets not known';
  if (w.tickets) return w.done === w.tickets ? `All ${many(w.tickets, 'ticket')} done` : `${w.done} of ${many(w.tickets, 'ticket')} done`;
  return w.open ? 'Nothing waits for you' : 'No ticket or question';
}

const UNREAD = 'The board could not read everything just now, so there may be more work than it shows.';
const NO_MODULES = 'The map names no modules, so the board does not know which ticket is about which part.';
/** A button that goes to a question in "Still open", to the buttons that answer it. */
const toQuestion = (id, q, html) => `<button type="button" class="d-link" id="${esc(id)}" data-goto="still-open" data-goto-q="${esc(q.item)}">${html}</button>`;

export function workOfProduct(map, c, { places }) {
  const { work } = c;
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const order = inReading(places);
  const forYou = (slug) => work.of(slug).questions.length + work.of(slug).waiting.length;
  const some = order.filter((slug) => busy(work.of(slug))).sort((a, b) => Boolean(forYou(b)) - Boolean(forYou(a)));
  const ticket = (card, words) => `<li><a href="${c.ticket(card)}">${card.key ? `<span class="key">${esc(card.key)}</span> ` : ''}${esc(card.name)}</a> <span class="muted">${words}</span></li>`;
  const item = (slug) => {
    const w = work.of(slug);
    return `<li>${c.who(part(slug), `part-work-${slug}`)}<ul>${w.questions.map((q) => `<li>${toQuestion(`specs-ask-${slug}-${map.questions.indexOf(q)}`, q, c.plain(q.text))} <span class="muted">waits for you</span></li>`).join('')}${
      w.waiting.map((card) => ticket(card, 'waits for you')).join('')}${w.making.map((card) => ticket(card, 'being made')).join('')}</ul></li>`;
  };
  const nothing = work.unread || !work.modules ? '' : '<p>No ticket or question is waiting for you or being made at a part.</p>';
  const idle = `<aside class="d-panel pr-panel" aria-label="Where the work is"><div><h3>Where is the work?</h3></div>${
    work.unread ? `<p class="notice">${UNREAD}</p>` : ''}${work.modules ? '' : `<p>${NO_MODULES}</p>`}${some.length ? `<ul class="pr-list">${some.map(item).join('')}</ul>` : nothing}${
    work.loose ? `<p class="muted">${many(work.loose, 'open ticket')} ${work.loose === 1 ? 'names' : 'name'} no part. <a href="${c.board}">See Board</a></p>` : ''}</aside>`;
  return {
    caption: '<strong>The whole product</strong> <span class="muted">where the work is</span>',
    line: () => null,
    only: true,
    bare: true,
    idle,
    says: (slug) => saysHtml(work, work.of(slug)),
    other: order.filter((slug) => !some.includes(slug)).map((slug) => `<li>${c.who(part(slug), `part-other-${slug}`)} <span class="muted">${[saysHtml(work, work.of(slug))].flat()[0]}</span></li>`),
  };
}

/** The line above a part in the middle. */
export function aboveHtml(map, c, part) {
  const { work } = c;
  const w = work.of(part.slug);
  const toWork = (words) => `<a href="${c.to(part)}" data-want-spot="page-work">${words}</a>`;
  const [first] = w.questions;
  const said = [
    first && toQuestion('specs-ask-above', first, `${markHtml('you', waits(w.questions.length, 'question'))} ${c.plain(first.text)}`),
    w.waiting.length && toWork(markHtml('you', waits(w.waiting.length, 'ticket'))),
    w.making.length && toWork(markHtml('making', `${many(w.making.length, 'ticket')} being made`)),
  ].filter(Boolean);
  if (!said.length && !work.unread && work.modules) said.push(`<span class="muted">${w.open ? 'Nothing waits for you here, and no ticket is going on' : 'No question and no ticket going on'}</span>`);
  const not = work.unread ? `${markHtml('later', 'Not known')} ${UNREAD}` : work.modules ? '' : `${markHtml('later', 'Not known')} ${NO_MODULES}`;
  return `<div class="pr-above">${said.length ? `<p>${said.join(' ')}</p>` : ''}${not ? `<p class="muted">${not}</p>` : ''}</div>`;
}
