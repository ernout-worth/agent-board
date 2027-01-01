// Auto-merge as one choice of three (AB-258): the three buttons, the sentence that goes with them and the question before a
// wider position, with what AB-259 asks about a project that is or may be live. Only text in, text out; where it stands and what a click does is the board's (board-view.js, board.js).
import { esc } from './markdown.js';
import { sinceText } from './shared.js';

export const NAMES = { off: 'Off', ordinary: 'Ordinary tickets', all: 'Almost all tickets' };

/** Whether going from one position to another lets more go by itself. */
export const widens = (from, to) => Object.keys(NAMES).indexOf(to) > Object.keys(NAMES).indexOf(from);

/** Where `auto.merge` of a project stands: 'off', 'ordinary' or 'all'. Only an `all` that is exactly true is the widest. */
export const positionOf = (merge) => (merge?.on ? (merge.all === true ? 'all' : 'ordinary') : 'off');

const lineOf = (position, merge, now) => (position === 'off' ? 'Every ticket waits for you.' : `Since ${sinceText(merge.since, now)}. Sensitive and large tickets ${position === 'all' ? 'go too' : 'wait for you'}.`);

/** "today at 14:20", or "3 Jan at 14:20" for another day. */
const whenText = (time, now) => sinceText(time, now).replace(/^(.*?) ?(\d\d:\d\d)$/, (_, day, clock) => `${day || 'today'} at ${clock}`);

const WHY = { document: (name) => `${name} is in production`, build: () => 'a build for production was merged', unsure: (name) => `the board can’t tell whether ${name} is in production`, line: () => 'the board can’t read a “live” line in docs/releases.md', item: () => 'the board can’t read an environment in docs/releases.md' };

/** Which line under “Environments” isn't read, and how an environment is written down. */
export const unreadText = (line) => `docs/releases.md: the line “${line.length > 80 ? `${line.slice(0, 80)}…` : line}” under “Environments” isn’t read as an environment, so the board isn’t sure whether the project is in production. Write an environment as “- \`name\`: what it is”, with under it an indented “- path: \`folder\`”.`;

/** What the board says after it put auto-merge back by itself: `back` is `auto.back`, { at, why }. */
export const backText = (name, back, now = Date.now()) => `Auto-merge is back on “${NAMES.ordinary}” since ${whenText(back.at, now)}: ${WHY[back.why](name)}. Sensitive and large tickets wait for you again.`;

/**
 * `merge`: `auto.merge` as the server gives it. `asking`: the position a question is open about. `busy`: a click is on its way.
 * `name` and `live` (what `liveOf` gave, src/live.mjs) say under the buttons that the project is in production.
 */
export function autoChoiceHtml(merge, { now = Date.now(), asking = null, busy = false, name = '', live = null } = {}) {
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
  return `<div class="three"><span>Auto-merge</span><div class="seg" role="group" aria-label="Auto-merge">${buttons}</div><span class="muted auto-line">${esc(lineOf(at, merge, now))}${live?.is === 'live' ? ` ${esc(name)} is in production.` : ''}</span>${later.join('')}</div>`;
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
const ROLLS_OUT = 'Don’t turn auto-merge on for a project where merging also rolls out. ';
const TICK = 'I have read this. Mistakes in these tickets can reach customers before I see them.';
const REAL = '<strong>Real customers use it now.</strong> A mistake in signing in, in a payment or in customer data goes along with the next release. Only agents have looked at it, and undoing a merge doesn’t take back what a customer already noticed.';

/** The same strip as the questions, for what comes before one. */
const strip = (title, text, actions) => `<div class="confirm ask-strip" id="auto-merge-ask" tabindex="-1" role="group" aria-labelledby="auto-merge-ask-title"><p class="ask-title" id="auto-merge-ask-title">${esc(title)}</p>${text}<p class="actions">${actions}</p></div>`;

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
 *
 * For the widest position: `live` is what `liveOf` gave (src/live.mjs) and `notLive` since when the user says it isn't live.
 * `saidLive`: the user said on this page that it is in production. `read`: they ticked that they read what that means. Without
 * `live` the question is the one for a project that isn't live, and the server decides.
 */
export function mergeQuestionHtml({ from, to, name, ready = [], ordinary = [], specialist = false, busy = false, live = null, notLive = null, saidLive = false, read = false, now = Date.now() }) {
  const question = QUESTIONS[`${from}-${to}`];
  if (!question) return '';
  const off = busy ? ' disabled' : '';
  const skips = from === 'off' && to === 'all';
  const widest = to === 'all' && live !== null;
  const inProduction = widest && (saidLive || live.is === 'live');
  const cancel = `<button type="button" class="quiet" id="auto-merge-no" data-merge-no${off}>Cancel</button>`;
  if (widest && !inProduction && live.unread) return strip(`The board can’t tell just now whether ${name} is in production.`, '<p>It could not read what it needs for that. Try again later.</p>', cancel);
  // An environment for production without a path: the board can't see a build there, so the user hears it with the question.
  const blind = widest && !inProduction && live.blind ? `<p>The board can’t see when ${esc(live.blind.join(' or '))} goes live: auto-merge only goes back by itself once docs/releases.md says “live: yes” there.</p>` : '';
  const odd = widest && !inProduction && live.line ? `<p>${esc(unreadText(live.line))}</p>` : '';
  // Not sure: first that one question.
  if (widest && !inProduction && live.is !== 'not-live') {
    return strip(`Is ${name} in production?`, `<p>The board can’t tell from its documents.</p>${odd}${blind}`, `<button type="button" id="auto-merge-not-yet" data-not-yet${off}>Not yet</button><button type="button" class="quiet" id="auto-merge-live" data-said-live${off}>Yes</button>${cancel}`);
  }
  const also = skips && ready.length ? (ordinary.length ? ` With only ordinary tickets that is ${linked(ordinary)}.` : ' With only ordinary tickets none is.') : '';
  const security = specialist === true ? 'Where a security review is needed, it found nothing important.' : '<strong>This project has no security specialist, so nobody looks at security apart.</strong>';
  const waits = `${to === 'ordinary' ? '<li>Sensitive and large tickets.</li>' : ''}<li>A change to the rules for merging, or to .github/, where the checks are.</li><li>A change that rolls out to an environment.</li>${to === 'all' ? '<li>A change to docs/releases.md.</li>' : ''}<li>A ticket that doesn’t say clearly if it is sensitive.</li>`;
  const backs = widest && !inProduction ? `The board goes back to “${NAMES.ordinary}” by itself when ${name} goes to production. ` : '';
  const note = `${skips ? ROLLS_OUT : ''}${inProduction ? 'It stays on until you change it. ' : esc(backs)}What is merged stays merged.`;
  const yes = (position, words, quiet = '') => `<button type="button"${quiet} id="auto-merge-yes-${position}" data-merge-yes="${position}"${off}>${words}</button>`;
  const buttons = skips ? `${yes('ordinary', 'Start with ordinary tickets')}${yes('all', 'Turn on for almost all', ' class="quiet"')}` : yes(to, 'Turn on');
  const column = (title, items) => `<div><h4>${title}</h4><ul>${items}</ul></div>`;
  const title = !inProduction ? question.title(name) : skips ? `${name} is in production, and auto-merge is off now. Turn it on for almost all tickets at once?` : `${name} is in production. Still let the board merge almost all tickets?`;
  const columns = `<div class="ask-cols">${column('What you let go', `${question.go}<li>${readyText(ready)}${also}</li>`)}${column('What stays as it is', `<li>The checks pass.</li><li>The reviewer says “Would merge”. ${security}</li><li>No question and no important finding is open.</li>`)}${column('What still waits for you', waits)}</div>`;
  // The keyboard goes to the question and not to a button: Enter twice must turn nothing on.
  const ask = (text, extra, actions) => `<div class="confirm ask-strip" id="auto-merge-ask" tabindex="-1" role="group" aria-labelledby="auto-merge-ask-title"><p class="ask-title" id="auto-merge-ask-title">${esc(title)}</p><p>${text}</p>
    ${columns}
    <p class="muted">${note}</p>${extra}<p class="actions">${actions}</p></div>`;
  if (inProduction) {
    // The filled button is the smaller step: keep ordinary tickets, or start with them.
    const keep = skips ? yes('ordinary', 'Start with ordinary tickets') : `<button type="button" id="auto-merge-no" data-merge-no${off}>Keep “${NAMES.ordinary}”</button>`;
    const anyway = `<button type="button" class="quiet" id="auto-merge-yes-all" data-merge-yes="all" data-accept${busy || !read ? ' disabled' : ''}>Turn on anyway</button>`;
    const first = read ? '' : '<span class="muted">First tick that you read it</span>';
    const tick = `<label class="read"><input type="checkbox" id="auto-merge-read" data-read${read ? ' checked' : ''}${off}> <span>${TICK}</span></label>`;
    return ask(REAL, tick, `${keep}${anyway}${skips ? cancel : ''}${first}`);
  }
  const said = widest && notLive ? `<p>You say it isn’t in production, since ${esc(sinceText(notLive, now))}. <button type="button" class="quiet" id="auto-merge-live" data-said-live${off}>It is in production now</button></p>` : '';
  return ask(esc(question.text(name)), `${blind}${said}`, `${buttons}${cancel}`);
}
