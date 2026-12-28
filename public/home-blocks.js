// The blocks of Home of a project with tickets, in their fixed order: what waits for you, how far each epic is,
// who of the team has the turn, and what is good to start next. Text in, text out, so a test can read it.
import { firstParagraph } from './brief.js';
import { briefState, leadsBrief, oneRowEach, rowNameHtml, securityWaitOf } from './decision.js';
import { markHtml } from './marks.js';
import { esc } from './markdown.js';
import { questionsHtml } from './questions.js';
import { ago, href, inlineMd, refOf } from './shared.js';
import { cardRowHtml, toBoardHtml } from './waiting.js';

/** Who of the team can have the turn, in the order their rows stand in. */
export const TEAM = [
  ['designer', 'With the designer'],
  ['architect', 'With the architect'],
  ['coder', 'With a coder'],
  ['reviewer', 'With the reviewer'],
  ['security', 'With the security specialist'],
  ['lead', 'With the lead'],
];
const PER_ROLE = 3;

/* One row of blocks per epic: what is finished, what is being made, what comes later. */
export function epicsHtml(d, r, folds = {}) {
  const stateOf = (i) => {
    const card = i.number != null && d.cards.find((c) => c.number === i.number);
    if (card ? card.column === 'done' : i.state === 'CLOSED') return 'done';
    return card && ['building', 'prereview', 'review'].includes(card.column) ? 'busy' : 'todo';
  };
  const epics = d.epics
    .map((e) => {
      const all = [...new Map(e.groups.flatMap((g) => g.items).map((i) => [i.ref ?? i.number, i])).values()];
      // An epic that mostly lists other epics is a map, not a part.
      const own = all.filter((i) => !d.epics.some((x) => x.number === i.number));
      const items = own.length * 2 > all.length ? own : [];
      return { e, items, states: items.map(stateOf) };
    })
    .filter((x) => x.items.length);
  const count = (states, s) => states.filter((x) => x === s).length;
  const order = { done: 0, busy: 1, todo: 2 };
  const row = ({ e, states }) => {
    const [done, busy] = [count(states, 'done'), count(states, 'busy')];
    const blocks = [...states].sort((a, b) => order[a] - order[b]).map((s) => `<i class="b-${s}"></i>`).join('');
    const text = done === states.length ? 'Finished' : `${done} of ${states.length} done${busy ? `, ${busy} being made` : ''}`;
    return `<li><a href="${esc(href({ project: r.project, view: 'stories' }))}"><strong>${esc(e.name)}</strong><span class="purpose">${esc(firstParagraph(e.body).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, ''))}</span><span class="blocks" aria-hidden="true">${blocks}</span><span class="muted">${text}</span></a></li>`;
  };
  const isDone = (x) => count(x.states, 'done') === x.states.length;
  const open = epics.filter((x) => !isDone(x)).sort((a, b) => count(b.states, 'busy') - count(a.states, 'busy'));
  const finished = epics.filter(isDone);
  const loose = d.cards.filter((c) => c.column !== 'brief');
  if (!epics.length) {
    if (!loose.length) return '';
    open.push({ e: { name: 'All tickets', body: '' }, states: loose.map((c) => (c.column === 'done' ? 'done' : c.column === 'ready' ? 'todo' : 'busy')) });
  }
  const fold = 'home/finished';
  return `<section class="t seven"><h2>How far each epic is</h2>
    <p class="legend muted"><span><i class="b-done"></i> Done</span><span><i class="b-busy"></i> Being made</span><span><i class="b-todo"></i> Later</span></p>
    ${open.length ? `<ul class="parts">${open.map(row).join('')}</ul>` : '<p>Every epic is finished.</p>'}
    ${finished.length ? `<details class="rest" data-fold-id="${fold}"${folds[fold] ? ' open' : ''}><summary>${finished.length} finished ${finished.length === 1 ? 'epic' : 'epics'}</summary><ul class="parts">${finished.map(row).join('')}</ul></details>` : ''}</section>`;
}

const sentence = (text) => `${text.replace(/^./, (x) => x.toUpperCase()).replace(/\.$/, '')}.`;
const whenHtml = (time) => (time ? `<span class="muted turn-when">${esc(ago(time))}</span>` : '');
const rowHtml = (mark, what, when) => `${mark}<div class="turn-what">${what}</div>${whenHtml(when)}`;

/** A brief or a ticket as a link that opens over Home. */
const nameHtml = (d, c) => {
  const name = c.column === 'brief' ? `<span class="key">Brief</span> ${esc(c.name)}` : c.key ? rowNameHtml(c) : `<span class="key">${esc(refOf(c))}</span> ${esc(c.name)}`;
  return `<a href="${esc(href({ project: d.id, view: 'home', item: c.id }))}">${name}</a>`;
};

/** What a brief without a known turn says: only what the brief itself tells. */
const BRIEF_STATES = { approved: 'Approved. Its tickets are not written yet', working: 'Your answers are not worked in yet', empty: 'Nothing is worked out yet', questions: 'It has open questions', ready: 'A draft' };

/** A choice you answered and the lead has not handled yet, with what you chose. */
function choiceHtml(d, choice, answer) {
  const item = { item: choice.item, q: choice.q, options: choice.options };
  const chat = choice.href ? `<span class="actions"><a class="button quiet" href="${esc(choice.href)}">Open in Claude</a></span>` : '';
  const what = `<span class="key">Choice</span>${questionsHtml([item], { inline: (t) => inlineMd(t, d), large: false, answer: answer?.(choice) ?? null })}${chat}`;
  return `<li class="choice">${rowHtml(markHtml('turn', 'With the lead'), what, choice.answer.at)}</li>`;
}

/**
 * "With the team": one row for each thing someone of the team has the turn on, from `card.turn`, and the choices you answered.
 * When the sessions could not be read nobody can tell who: the block says so and lists what GitHub shows, without a role.
 * Empty, and then not there, without anything in it.
 */
export function teamHtml(d, { answered = [], answer = null } = {}) {
  const unread = d.sessionsUnread === true;
  const cards = oneRowEach(d.cards.filter((c) => {
    if (c.column === 'brief') return leadsBrief(d, c) && (unread ? c.turn?.unknown : TEAM.some(([who]) => who === c.turn?.who));
    if (unread) return ['building', 'prereview'].includes(c.column);
    return TEAM.some(([who]) => who === c.turn?.who);
  }));
  const at = (c) => Date.parse(c.turn?.since ?? '') || 0;
  cards.sort((a, b) => at(b) - at(a));
  const choices = answered.map((c) => choiceHtml(d, c, answer));
  const total = cards.length + choices.length;
  if (!total && !unread) return '';

  let hidden = 0;
  let rows;
  if (unread) {
    const line = (c) => (c.column === 'brief' ? BRIEF_STATES[briefState(leadsBrief(d, c)).kind] : c.column === 'building' ? 'In Building' : 'In Pre-review: the pull request is open');
    rows = [...choices, ...cards.map((c) => `<li>${rowHtml(markHtml('later', 'Not known'), `${nameHtml(d, c)}<span class="muted">${sentence(line(c))}</span>`, c.turn?.since)}</li>`)];
  } else {
    rows = TEAM.flatMap(([who, mark]) => {
      const own = cards.filter((c) => c.turn.who === who);
      // A choice is nowhere else to read what you chose, so it is never cut off.
      const first = who === 'lead' ? choices : [];
      const shown = own.slice(0, Math.max(0, PER_ROLE - first.length));
      hidden += own.length - shown.length;
      // What a security review still misses says more than the turn does (D59b).
      const line = (c) => securityWaitOf(c) ?? c.turn.line;
      return [...first, ...shown.map((c) => `<li>${rowHtml(markHtml('turn', mark), `${nameHtml(d, c)}<span class="muted">${esc(sentence(line(c)))}</span>`, c.turn.since)}</li>`)];
    });
  }
  const blind = unread ? '<p class="notice"><strong>The board can’t see who is working.</strong> It could not read the sessions of Claude desktop on this computer. The rows below come from GitHub.</p>' : '';
  return `<section class="t eight team"><h2>With the team <span class="count">${total}</span></h2>${blind}
    ${rows.length ? `<ul class="rows turns">${rows.join('')}</ul>` : ''}${toBoardHtml(d.id, hidden)}
    <p class="muted">Nothing here needs you. What does, stands under “Waiting for you”.</p></section>`;
}

/** The tickets nobody has started and that wait on nothing, the one that holds up the most first. */
export function freeHtml(d, max = PER_ROLE) {
  const holds = (c) => c.holdsUp ?? 0;
  const free = d.cards.filter((c) => c.column === 'ready' && !c.waitsOn.length).sort((a, b) => holds(b) - holds(a));
  if (!free.length) return '';
  const note = (c) => (holds(c) ? `${holds(c)} other ticket${holds(c) > 1 ? 's wait' : ' waits'} for it` : '');
  // Without the sessions the board cannot say that nobody is on one.
  const turn = d.sessionsUnread ? 'Not known whether someone is on these.' : 'Nobody has the turn on these yet.';
  return `<section class="t four"><h2>Good to start next</h2><ul class="rows">${free.slice(0, max).map((c) => cardRowHtml(d.id, c, note(c))).join('')}</ul>${toBoardHtml(d.id, free.length - max)}<p class="muted">${turn}</p></section>`;
}

/**
 * Home of a project with tickets, below its head. `waiting` is the box "Waiting for you" as home.js draws it, `answered` and `answer`
 * are the choices you answered and how one is drawn, `folds` what you left open.
 */
export function blocksHtml(d, r, { waiting, answered = [], answer = null, folds = {} }) {
  const epics = epicsHtml(d, r, folds);
  const team = teamHtml(d, { answered, answer });
  const free = freeHtml(d);
  // A block that stands alone on its line takes the whole line.
  const wide = (html, only) => (only ? html.replace(/^<section class="t (seven|eight|four)/, '<section class="t whole') : html);
  return `<div class="fits"><div class="tiles">
    ${waiting}
    ${epics}
    ${wide(team, !free)}
    ${wide(free, !team)}
  </div></div>`;
}

/** The last line of Home: where what the project is, and its story, are now. */
export const aboutLineHtml = (d) => `<p class="muted">What ${esc(d.name)} is, and its story, are under <a href="${esc(href({ project: d.id, view: 'specs' }))}">Context → Specs</a>.</p>`;
