// The rows of "Waiting for you", for Home and for the overview. Text in, text out: the project is the one the rows belong to.
import { advisedWhyText, advisedMarkHtml, laterText, rowNameHtml, waitingBriefHtml, waitingChatHtml, waitingChoiceHtml, waitingReviewHtml } from './decision.js';
import { esc } from './markdown.js';
import { ago, href, inlineMd, openFindings } from './shared.js';

/** One ticket as a row: its key and name as a link to the ticket, with a note after it. The ticket opens on top of Home of its project. */
export const cardRowHtml = (project, c, note) => `<li><a href="${esc(href({ project, view: 'home', item: c.id }))}">${rowNameHtml(c)}</a>${note ? `<span class="muted">${esc(note)}</span>` : ''}</li>`;

/** "and 2 more on the board", or nothing. */
export const toBoardHtml = (project, n) => (n > 0 ? `<p class="muted">and ${n} more on the <a href="${esc(href({ project, view: 'board' }))}">board</a></p>` : '');

/** What the row of a ticket or a brief that waits says after its name. */
export const waitNote = (c) => {
  if (c.noReview) return 'nobody reviewed this';
  if (c.column === 'brief') return c.brief?.status === 'approved' ? 'approved brief, no tickets yet' : 'brief, needs your approval';
  const n = openFindings(c).length;
  return `review is in, ${n ? `${n} finding${n > 1 ? 's' : ''}` : 'no findings'}`;
};

/** A ticket or a brief that waits for the user, as the row Home has. `d` is the project (its briefs), `buttons: false` leaves out what decides. */
export function waitRowHtml(d, c, { buttons = true } = {}) {
  const brief = d.briefs.find((b) => `brief-${b.slug}` === c.id);
  const url = href({ project: d.id, view: 'home', item: c.id });
  const targetUrl = (dep) => { const t = dep.number != null && d.cards.find((x) => x.number === dep.number); return t ? href({ project: d.id, view: 'home', item: t.id }) : null; };
  if (c.noLead) return cardRowHtml(d.id, c, c.noLead);
  if (c.column === 'review' && c.report && c.pr && !c.noReview) return waitingReviewHtml(c, url, { buttons, targetUrl, ownUrl: (n) => href({ project: d.id, view: 'home', item: String(n) }) });
  if (c.column === 'brief' && brief) return waitingBriefHtml(c, brief, url, { buttons });
  return cardRowHtml(d.id, c, waitNote(c));
}

/** A choice as a row, the same under "Waiting for you" and under "With the lead". */
export const choiceRowHtml = (d, choice, { buttons = true, answer = null } = {}) =>
  waitingChoiceHtml(choice, ago(choice.at), { inline: (t) => inlineMd(t, d), to: buttons ? null : href({ project: d.id, view: 'home' }), answer: buttons && answer ? answer(choice) : null });

/** The open questions of the specs as one row: the number, and the way to "Still open" on the Specs tab, where they are answered. */
export const specsRowHtml = (project, n) => `<li><a href="${esc(href({ project, view: 'specs' }))}" data-want-spot="still-open">Specs: ${n} open question${n === 1 ? '' : 's'}</a></li>`;

/** The questions about the baselines as one row, and the way to them on Security (AB-347). */
export function baselineQuestionsRowHtml(project, n, unsent = 0) {
  const waiting = n ? `${n} question${n === 1 ? '' : 's'} about the baselines` : '';
  const own = n ? `${unsent} answered, not sent yet` : `${unsent} answer${unsent === 1 ? '' : 's'} not sent yet, say “I’m done” on Security, or ${unsent === 1 ? 'it stays' : 'they stay'} on this computer only`;
  const answered = unsent ? own : '';
  return `<li><a href="${esc(href({ project, view: 'security' }))}" data-want-spot="baseline-questions">Security: ${[waiting, answered].filter(Boolean).join(', ')}</a></li>`;
}

/**
 * The built stories whose prototype changed, as one row (AB-119). The link opens the tab Prototype with those stories open:
 * `data-open-folds` names what has to be open there, and the keyboard goes to the first story.
 */
export function prototypeRowHtml(project, list) {
  const folds = list.flatMap((s) => [s.gone ? 'prototype/gone' : `prototype/epic:${s.epic}`, `prototype/${s.id}`]);
  const gone = list.filter((s) => s.gone).length;
  let ask = 'whether the product changes too';
  if (gone) ask = gone === list.length ? `whether ${gone === 1 ? 'it goes' : 'they go'} out of the product too` : 'what the product does with them';
  return `<li><a href="${esc(href({ project, view: 'prototype' }))}" data-want-spot="pt-story-${esc(list[0].id)}" data-open-project="${esc(project)}" data-open-folds="${esc(JSON.stringify([...new Set(folds)]))}"><span class="tag waits">Prototype</span> Prototype: ${list.length} built ${list.length === 1 ? 'story' : 'stories'} changed</a><span class="muted">${list.map((s) => esc(s.title)).join(', ')}. Choose ${ask}.</span></li>`;
}

/**
 * The one quiet line under "Waiting for you": how many pull requests are better merged later, and a click shows them. `others` is how many things wait.
 * `rows` is one `<li>` per pull request; `fold` remembers on this project whether the line was open,
 * and `project` names that project on a page that shows more than one. Empty without any.
 */
export function laterHtml(rows, others, { fold = '', project = '', open = false } = {}) {
  if (!rows.length) return '';
  return `<details class="later"${fold ? ` data-fold-id="${fold}"` : ''}${project ? ` data-fold-project="${esc(project)}"` : ''}${open ? ' open' : ''}><summary>${laterText(rows.length, others)}</summary><ul class="rows">${rows.join('')}</ul></details>`;
}

/** Such a pull request as a short row on Board. `url` opens the ticket. */
export const laterRowHtml = (c, url) => `<li><a href="${esc(url)}">${rowNameHtml(c)}</a><span>${advisedMarkHtml(c)}</span><span class="muted">${esc(advisedWhyText(c))}</span></li>`;

/**
 * The list of what waits (`waitingOf(d)`), `max` rows of it. A choice of the lead and the rows of questions (the specs, the baselines) are never cut off: `max` counts the other rows.
 * What is cut off opens in the same place with "Show n more" (`opened`); `data-waiting-more` is the place of the first row it opens.
 * `buttons: false` leaves out the buttons that decide.
 * `answer(choice)` gives what a choice needs to be answered on the page; without it, or without buttons, a choice has none.
 */
export function waitListHtml(d, items, { max = items.length, buttons = true, answer = null, opened = false } = {}) {
  // The rows that stand for all the questions of a screen: last, and never cut off.
  const questions = items.filter((x) => x.specs || x.baselineQuestions !== undefined || x.prototype);
  const others = items.filter((x) => !x.choice && !questions.includes(x));
  const choices = items.filter((x) => x.choice);
  const rest = others.slice(max);
  const more = rest.length ? `<p><button type="button" class="quiet" id="waiting-more" data-waiting-more="${choices.length + max}" aria-expanded="${opened}">${opened ? 'Show fewer' : `Show ${rest.length} more`}</button></p>` : '';
  const shown = [...choices, ...(opened ? others : others.slice(0, max)), ...questions];
  const row = (x) => {
    if (x.prototype) return prototypeRowHtml(d.id, x.prototype);
    if (x.specs) return specsRowHtml(d.id, x.specs);
    if (x.baselineQuestions !== undefined) return baselineQuestionsRowHtml(d.id, x.baselineQuestions, x.baselineUnsent);
    if (x.choice) return choiceRowHtml(d, x.choice, { buttons, answer });
    return x.chat ? waitingChatHtml(x.chat, ago(x.chat.lastActivityAt)) : waitRowHtml(d, x.card, { buttons });
  };
  return `<ul class="rows">${shown.map(row).join('')}</ul>${more}`;
}
