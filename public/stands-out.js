// The top of "The last 14 days" on Team (AB-132): what stands out, in at most three sentences from fixed templates, and per
// subject one word next to the 14 days before. Text in, text out; what is clearly different comes from src/compare.mjs. The
// words always stand there, the colour only helps. Findings get none: many findings can also mean the reviewer looked well.
import { esc } from './markdown.js';
import { plural } from './report-view.js';
import { href } from './shared.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MOST = 3;
/** Under this many finished tickets in a period the board does not compare (src/compare.mjs). */
const ENOUGH = 10;
const small = ({ last, before }) => last < ENOUGH || before < ENOUGH;

/** In the order of the list: its name, the id of its block, its words and its sentences. */
const SUBJECTS = {
  waiting: { name: 'Waiting', at: 'team-waiting', more: 'Clearly longer', fewer: 'Clearly shorter' },
  conflicts: { name: 'Merge conflicts', at: 'team-conflicts', more: 'Clearly more', fewer: 'Clearly fewer', said: { more: 'More tickets had a merge conflict.', fewer: 'Fewer tickets had a merge conflict.' } },
  rounds: { name: 'Repair rounds', at: 'team-rounds', more: 'Clearly more', fewer: 'Clearly fewer', said: { more: 'More tickets had to go back to the coder.', fewer: 'Fewer tickets had to go back to the coder.' } },
  findings: { name: 'Findings in reviews', at: 'team-findings', more: 'Clearly more', fewer: 'Clearly fewer', said: { more: 'More tickets had findings in their reviews.', fewer: 'Fewer tickets had findings in their reviews.' } },
  bugs: { name: 'Bugs found', at: 'team-bugs', more: 'Clearly more', fewer: 'Clearly fewer', said: { more: 'More bugs were found after merging.', fewer: 'Fewer bugs were found after merging.' } },
};
const WHOM = { you: 'for you', reviewer: 'for the reviewer', coder: 'for a coder', ticket: 'on other tickets' };

const LONGER = 'Work waits longer than before';

function waitingSays(said, waiting) {
  const [party, { ms }] = Object.entries(waiting.last.parties).sort((a, b) => b[1].ms - a[1].ms)[0];
  if (said === 'more') return `${LONGER}${ms ? `, most of all ${WHOM[party]}` : ''}.`;
  return `Work waits less than before${ms ? `; what still waits is most of all ${WHOM[party]}` : ''}.`;
}

/** The sentences: what is worse first, then what is better, then the findings. About what was not measured, nothing. */
export function sentences(numbers) {
  const { compare, finished, waiting } = numbers;
  const verdict = Object.fromEntries(compare.map((r) => [r.subject, r.verdict]));
  const clear = (subjects, said) => subjects.filter((s) => verdict[s] === said).map((s) => (s === 'waiting' ? waitingSays(said, waiting) : SUBJECTS[s].said[said]));
  const own = ['waiting', 'conflicts', 'rounds', 'bugs'];
  const said = [...clear(own, 'more'), ...clear(own, 'fewer'), ...clear(['findings'], 'more'), ...clear(['findings'], 'fewer')].slice(0, MOST);
  const some = (v) => compare.some((r) => r.verdict === v);
  // Bugs that are not compared are not "about the same" either.
  const missed = some('unmeasured') || some('tester');
  if (said.length) return said.length < MOST && missed ? [...said, 'The rest is about the same, or not measured yet.'] : said;
  if (some('same')) return [`About the same as the 14 days before${missed ? ', as far as it was measured' : ''}.`];
  if (some('unmeasured')) return ['Not enough was measured to say if it goes better or worse.'];
  return [`Too few tickets to say if it goes better or worse.${whyFew(finished)}`];
}

/** Why that is so: both periods are small, or one of them is, and which. */
function whyFew({ last, before }) {
  if (last < ENOUGH && before < ENOUGH) return ` With ${last} and ${before} finished tickets, one odd ticket changes everything.`;
  const only = (n, days) => ` ${days} ${n ? `only ${plural(n, 'finished ticket')}` : 'no finished ticket'}.`;
  if (last < ENOUGH) return only(last, 'These 14 days have');
  return before < ENOUGH ? only(before, 'The 14 days before have') : '';
}

/** What Home names, in this order. Findings can also mean the reviewer looked well, and tokens are not compared. */
const ON_HOME = ['waiting', 'rounds', 'bugs', 'conflicts'];

/**
 * The one line of Home (AB-133): what is clearly worse, in Team's own sentences. Gives { text, subject, at } for the first
 * one it names, or null. With one it is Team's sentence; more are joined into one, and then waiting does not say on whom.
 */
export function worseSays(numbers) {
  const worse = ON_HOME.filter((subject) => numbers?.compare?.some((r) => r.subject === subject && r.verdict === 'more'));
  if (!worse.length) return null;
  const said = worse.map((s) => (s !== 'waiting' ? SUBJECTS[s].said.more : worse.length > 1 ? `${LONGER}.` : waitingSays('more', numbers.waiting)));
  const parts = said.map((text, i) => (i ? text[0].toLowerCase() + text.slice(1) : text).replace(/\.$/, ''));
  const last = parts.pop();
  const text = parts.length ? `${parts.join(', ')}${parts.length > 1 ? ',' : ''} and ${last}.` : `${last}.`;
  return { text, subject: worse[0], at: SUBJECTS[worse[0]].at };
}

const dayText = (day) => `${day.getDate()} ${MONTHS[day.getMonth()]}`;

/** Since when the board keeps what is too new to compare, and from which day it can: both periods after it began. */
function sinceText({ periods, waiting, conflicts }) {
  const late = (time) => Date.parse(time ?? '') > periods.before.from;
  const kept = [
    late(waiting?.began) && { what: 'waiting times', began: Date.parse(waiting.began) },
    ...['before', 'last'].map((name) => conflicts?.[name].why).filter((why) => why?.kind === 'since').slice(0, 1).map((why) => ({ what: 'merge conflicts', began: why.at })),
  ].filter(Boolean);
  if (!kept.length) return '';
  const began = new Date(Math.max(...kept.map((k) => k.began)));
  const from = new Date(began.getFullYear(), began.getMonth(), began.getDate() + 28);
  return `The board keeps ${kept.map((k) => k.what).join(' and ')} since ${dayText(began)}. It can compare them from ${dayText(from)}.`;
}

function verdictHtml({ subject, verdict, only }) {
  const words = SUBJECTS[subject];
  const [sign, text] = {
    more: ['▲', words.more],
    fewer: ['▼', words.fewer],
    same: ['=', 'About the same'],
    few: ['', 'Too few to compare'],
    unmeasured: ['', only === 'before' ? 'Not measured before' : 'Not measured'],
    tester: ['', 'Not compared: the tester finds more when they test more'],
  }[verdict];
  const tone = subject === 'findings' ? '' : verdict === 'more' ? ' is-worse' : verdict === 'fewer' ? ' is-better' : '';
  return `<span class="tm-verdict${tone}">${sign ? `<span aria-hidden="true">${sign}</span> ` : ''}${text}</span>`;
}

/** The part. `has` says which blocks are on the page: only to those a line links. */
export function standsOutHtml(d, numbers, has) {
  if (!numbers.compare) return '';
  const rows = numbers.compare.map((row) => {
    const { name, at } = SUBJECTS[row.subject];
    const line = `<span>${name}</span> ${verdictHtml(row)}`;
    return `<li>${has[row.subject] ? `<a id="team-to-${row.subject}" href="${esc(href({ project: d.id, view: 'team' }))}" data-team-jump="${at}">${line}</a>` : `<span class="tm-line">${line}</span>`}</li>`;
  }).join('');
  const since = sinceText(numbers);
  const note = small(numbers.finished) ? '<p class="muted">The numbers below are right, but they are no trend. From 10 finished tickets in both periods, the board compares them.</p>' : '';
  return `<div class="tm-stands"><div><h3>What stands out</h3><p>${sentences(numbers).join(' ')}</p>${note}${since ? `<p class="muted">${since}</p>` : ''}</div>
    <div><h3>Next to the 14 days before</h3><ul>${rows}</ul></div></div>`;
}

/** What "more" and "less" mean, for "How this is counted". */
export const STANDS_COUNTED = `<p>The board counts in how many finished tickets something happened, so one odd ticket never makes a trend. It says “more” or “less” only with at least 10 finished tickets in both periods, when the two shares differ by at least 10 points out of 100, and when chance alone gives such a difference less than 2 times in 100 (Fisher’s exact test, on both sides). Waiting is compared by the tickets that waited more than a day together; merge conflicts, repair rounds and findings by the tickets with at least one. Bugs belong to no ticket: a day a bug was reported from the app or typed by you is one moment. The tester’s bugs are not compared, because the tester finds more when they test more. The moments are set against the number of finished tickets, from 10 moments together, with the same limit. A subject is not compared when its own row says it was not measured, or when tickets the board can’t tell about could change the outcome.</p>`;
