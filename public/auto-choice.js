// Auto-merge as one choice of three (AB-258): the buttons in the head of "Your review", the line under them and the question
// before a wider position. Only text in, text out; where it stands and what a click does is the board's (board-view.js, board.js).
import { esc } from './markdown.js';
import { sinceText } from './shared.js';

export const NAMES = { off: 'Off', ordinary: 'Ordinary tickets', all: 'Almost all tickets' };

/** Whether going from one position to another lets more go by itself. */
export const widens = (from, to) => Object.keys(NAMES).indexOf(to) > Object.keys(NAMES).indexOf(from);

/** Where `auto.merge` of a project stands: 'off', 'ordinary' or 'all'. Only an `all` that is exactly true is the widest. */
export const positionOf = (merge) => (merge?.on ? (merge.all === true ? 'all' : 'ordinary') : 'off');

const lineOf = (position, merge, now) => (position === 'off' ? 'Every ticket waits for you.' : `Since ${sinceText(merge.since, now)}. Sensitive and large tickets ${position === 'all' ? 'go too' : 'wait for you'}.`);

/** `merge`: `auto.merge` as the server gives it. `asking`: the position a question is open about. `busy`: a click is on its way. */
export function autoChoiceHtml(merge, { now = Date.now(), asking = null, busy = false } = {}) {
  const at = positionOf(merge);
  const later = [];
  const button = (position) => {
    const built = position === 'off' || (merge.built && (position !== 'all' || merge.allBuilt === true));
    const id = `auto-merge-${position}`;
    if (!built) later.push(`<span class="muted later-word" id="${id}-later">${position === 'all' ? `${NAMES.all}: coming later` : 'Coming later'}</span>`);
    const open = asking === position ? ' aria-expanded="true" aria-controls="auto-merge-ask"' : '';
    return `<button type="button" id="${id}" data-merge="${position}" aria-pressed="${position === at}"${open}${!built ? ` disabled aria-describedby="${id}-later"` : busy ? ' disabled' : ''}>${NAMES[position]}</button>`;
  };
  const buttons = Object.keys(NAMES).map(button).join('');
  return `<div class="three"><span>Auto-merge</span><div class="seg" role="group" aria-label="Auto-merge">${buttons}</div><span class="muted auto-line">${esc(lineOf(at, merge, now))}</span>${later.join('')}</div>`;
}

const listed = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0]);
const linked = (tickets) => listed(tickets.map((t) => (t.href ? `<a href="${esc(t.href)}">${esc(t.key)}</a>` : esc(t.key))));

/** What is ready now. The board merges them one by one, so it says that, and not that they all go at the next look. */
function readyText(ready) {
  if (!ready.length) return 'None is ready now.';
  if (ready.length === 1) return `1 is ready now and goes at the next look: ${linked(ready)}.`;
  return `${ready.length} are ready now, and the board merges them one by one: ${linked(ready)}.`;
}

const ORDINARY = '<li><strong>Ordinary:</strong> everything that is not sensitive and not large.</li>';
const WIDE = '<li><strong>Sensitive:</strong> signing in, rights, customer data and links with other systems.</li><li><strong>Large:</strong> tickets that touch very many files.</li>';

/** The title and the first words of the three questions, by "from-to". */
const QUESTIONS = {
  'off-ordinary': { title: (name) => `Let the board merge ordinary tickets in ${name}?`, text: () => 'The board then merges a reviewed ticket by itself when nothing important or open is in its reports. Don’t turn it on for a project where merging also rolls out.', go: ORDINARY },
  'ordinary-all': { title: (name) => `Let the board merge almost all tickets in ${name}?`, text: (name) => `You don’t see sensitive and large tickets any more before they are merged. Do this only as long as nobody uses ${name} yet.`, go: WIDE },
  'off-all': { title: () => 'Auto-merge is off now. Turn it on for almost all tickets at once?', text: (name) => `You can also start with ordinary tickets: then sensitive and large tickets still wait for you. Choose almost all tickets only as long as nobody uses ${name} yet.`, go: ORDINARY + WIDE },
};

/**
 * The question before a wider position; '' when `to` is not wider than `from`. `ready`: the tickets that go when the answer is
 * yes, as [{ key, href }]; from off to all, `ordinary` are those that go with only ordinary tickets. `specialist`: the project
 * has a security specialist.
 */
export function mergeQuestionHtml({ from, to, name, ready = [], ordinary = [], specialist = false, busy = false }) {
  const question = QUESTIONS[`${from}-${to}`];
  if (!question) return '';
  const off = busy ? ' disabled' : '';
  const skips = from === 'off' && to === 'all';
  const also = skips && ready.length ? (ordinary.length ? ` With only ordinary tickets that is ${linked(ordinary)}.` : ' With only ordinary tickets none is.') : '';
  const security = specialist === true ? 'Where a security review is needed, it found nothing important.' : '<strong>This project has no security specialist, so nobody looks at security apart.</strong>';
  const waits = `${to === 'ordinary' ? '<li>Sensitive and large tickets.</li>' : ''}<li>A change to the rules for merging, or to .github/, where the checks are.</li><li>A change that rolls out to an environment.</li><li>A ticket that doesn’t say clearly if it is sensitive.</li>`;
  const note = `${skips ? 'Don’t turn auto-merge on for a project where merging also rolls out. ' : ''}What is merged stays merged.`;
  const yes = (position, words, quiet = '') => `<button type="button"${quiet} id="auto-merge-yes-${position}" data-merge-yes="${position}"${off}>${words}</button>`;
  const buttons = skips ? `${yes('ordinary', 'Start with ordinary tickets')}${yes('all', 'Turn on for almost all', ' class="quiet"')}` : yes(to, 'Turn on');
  const column = (title, items) => `<div><h4>${title}</h4><ul>${items}</ul></div>`;
  // The keyboard goes to the question and not to a button: Enter twice must turn nothing on.
  return `<div class="confirm ask-strip" id="auto-merge-ask" tabindex="-1" role="group" aria-labelledby="auto-merge-ask-title"><p class="ask-title" id="auto-merge-ask-title">${esc(question.title(name))}</p><p>${esc(question.text(name))}</p>
    <div class="ask-cols">${column('What you let go', `${question.go}<li>${readyText(ready)}${also}</li>`)}${column('What stays as it is', `<li>The checks pass.</li><li>The reviewer says “Would merge”. ${security}</li><li>No question and no important finding is open.</li>`)}${column('What still waits for you', waits)}</div>
    <p class="muted">${note}</p><p class="actions">${buttons}<button type="button" class="quiet" id="auto-merge-no" data-merge-no${off}>Cancel</button></p></div>`;
}
