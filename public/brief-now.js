// What happens with a brief now and who has the turn: one list of rules, the first that fits, for the line "Now" at the
// top of an opened brief and for the few words in its folded row on Home. Text in, text out, so a test can read it.
import { briefState, briefWaitsForUser, epicTickets, flagWordsHtml, unreadOf, unsaidAfterHtml, waitsLater } from './decision.js';
import { esc } from './markdown.js';
import { ago, href, refOf } from './shared.js';

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const lower = (text) => `${text[0].toLowerCase()}${text.slice(1)}`;

/** The tickets of the epic with this number. An epic the board does not list is read from the cards that name it. */
function ticketsOf(d, number) {
  const epic = (d.epics ?? []).find((e) => e.number === number);
  const listed = epic ? epicTickets(d, epic) : [];
  if (listed.length) return listed;
  const state = (c) => (c.column === 'done' ? 'done' : ['building', 'prereview', 'review'].includes(c.column) ? 'busy' : 'todo');
  return (d.cards ?? []).filter((c) => c.epic === number && !c.dropped).map((card) => ({ card, state: state(card) }));
}

/**
 * `mark` is 'you' (it is your turn), 'team' or 'none'; `text` the line and `short` the same in a few words. `questions` is how many
 * wait for you, `review` the tickets of its epic that wait for your review, `since` when the turn of the team began.
 * Another thing that waits for you, such as a design or a plan, gets its own rule here.
 */
export function nowOf(brief, d) {
  const card = (d.cards ?? []).find((c) => c.id === `brief-${brief.slug}`);
  const turn = card?.turn;
  const tickets = brief.epic ? ticketsOf(d, brief.epic) : [];
  const done = tickets.filter((t) => t.state === 'done').length;
  const review = tickets.map((t) => t.card).filter((c) => c?.column === 'review' && !waitsLater(c));
  const state = briefState(brief);
  const questions = state.kind === 'questions' ? state.n : 0;
  const say = (mark, text, short, more = {}) => ({ mark, text, short, questions: 0, review: [], ...more });

  const asked = questions ? `${many(questions, 'question')} about the brief` : '';
  const waiting = `${many(review.length, 'ticket')} of its plan ${review.length === 1 ? 'waits' : 'wait'} for your review`;
  const progress = tickets.length ? `${done} of ${tickets.length} tickets done` : '';
  if (questions || review.length) {
    const text = [asked, review.length ? waiting : ''].filter(Boolean).join(', and ');
    const short = [questions ? many(questions, 'question') : '', review.length ? `${many(review.length, 'ticket')} to review` : ''].filter(Boolean).join(' and ');
    return say('you', `Your turn: ${text}.`, `Your turn: ${short}`, { questions, review, progress: review.length ? progress : '' });
  }
  if (state.kind === 'ready' && briefWaitsForUser(brief, turn)) return say('you', 'Your turn: the brief is ready for your approval.', 'Your turn: approve it');
  if (['designer', 'architect', 'lead'].includes(turn?.who)) {
    const text = `With the ${turn.who}: ${lower(turn.line)}`;
    return say('team', `${text}.`, text, { since: turn.since });
  }
  // Who has the turn, or what waits, is not known: never "nothing".
  if (turn?.unknown) return say('none', 'Not known who is on it: the sessions of Claude desktop could not be read.', 'Not known who is on it');
  if (unreadOf(d) != null) return say('none', 'The board could not read everything, so it can’t tell whether something waits for you.', 'Can’t tell if something waits for you');
  if (tickets.length && done === tickets.length) return say('none', `Finished: all ${many(tickets.length, 'ticket')} of its plan ${tickets.length === 1 ? 'is' : 'are'} done.`, 'Finished');
  if (tickets.length) {
    const busy = tickets.filter((t) => t.state === 'busy').length;
    return say('none', `Nothing waits for you. ${done} of ${tickets.length} tickets of its plan are done, ${busy} being made.`, `Nothing waits for you · ${progress}`);
  }
  return say('none', 'Nothing waits for you.', 'Nothing waits for you');
}

/** The line "Now" at the top of an opened brief. `scope` is that of the brief's ids, so the link goes to its own questions. */
export function nowHtml(brief, d, scope = '') {
  const now = nowOf(brief, d);
  const to = now.questions ? ` <button type="button" class="linklike" data-brief-goto="${esc(`${scope}open-${brief.slug}`)}">To the questions</button>` : '';
  const keys = now.review.map((c) => `<a href="${esc(href({ project: d.id, view: 'home', item: c.id }))}">${esc(refOf(c))}${flagWordsHtml(c)}</a>${unsaidAfterHtml(c)}`).join(' · ');
  const more = [now.progress, now.since ? ago(now.since) : ''].filter(Boolean).join(' · ');
  const cls = { you: 'is-you', team: 'is-team', none: 'is-none' }[now.mark];
  return `<p class="brief-now ${cls}"><span class="lbl">Now</span><span><strong>${esc(now.text)}</strong>${keys ? ` ${keys}` : ''}${to}${more ? ` <span class="muted">· ${esc(more)}</span>` : ''}</span></p>`;
}

/** The same in a few words, for the folded row of the brief or of its plan on Home. */
export function nowRowHtml(brief, d) {
  const now = nowOf(brief, d);
  const cls = { you: 'tag waits', team: 'tag turn', none: 'muted' }[now.mark];
  return `<span class="${cls} brief-row-now">${esc(now.short)}</span>`;
}
