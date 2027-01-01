// The foot of Home: what a project has set up (AB-213). Nothing here waits for the user, so no mark says "you".
// Text in, text out.
import { markHtml } from './marks.js';
import { esc } from './markdown.js';
import { href, refTo, sayHtml } from './shared.js';

/** The points that are a role of the team: what is there is "On", and it goes on only where there is a repository. */
const ROLES = ['security', 'tester'];

/** Where a point stands -> its mark. "Not needed" and "can't be here" have none: they stand together under the rows. */
const MARKS = {
  there: ['holds', 'Set up'],
  agreed: ['later', 'Agreed, not there yet'],
  later: ['later', 'Later'],
  'not-yet': ['later', 'Comes later'],
  'not-set-up': ['later', 'Not set up'],
  unknown: ['later', 'Not known now'],
};
const OFF = ['not-needed', 'impossible'];

/** When a point that comes later is asked about, by its moment. */
const WHEN = { start: 'Once the first brief is approved', repository: 'Once there is a repository', finished: 'Before the first rollout' };

/** What happens next, or "" when there is nothing to say. */
function nextOf(point, d) {
  if (point.state === 'agreed') return ROLES.includes(point.id) && !d.repo ? 'It goes on once the repository is there.' : 'The lead arranges it.';
  if (point.state === 'not-yet') return WHEN[point.moment];
  return ['there', 'unknown'].includes(point.state) ? point.note ?? '' : '';
}

/** What the buttons of a row do, by what they say. */
const DOES = { on: 'Turn on', off: 'Turn off', later: 'Later', no: 'Not needed', open: 'Put back' };

/** The buttons of one row, by where the point stands. A role that can't be on here, and a document that says `None.`, have none. */
export function doesOf(point) {
  const role = ROLES.includes(point.id);
  if (point.state === 'impossible' || point.none) return [];
  if (point.state === 'there') return role ? ['off'] : [];
  // Whether it is there is not known. A role is off all the same.
  if (point.state === 'unknown' && !role) return [];
  const back = point.answer && ['not-needed', 'later', 'agreed'].includes(point.state) ? ['open'] : [];
  const others = point.state === 'not-needed' ? [] : ['later', 'no'].filter((x) => !(x === 'later' && point.state === 'later'));
  return [...(role ? ['on'] : []), ...others, ...back];
}

function buttonsHtml(point) {
  // A role that is not needed has "Turn on" beside it: taking "Not needed" away leaves it off, and the button says so.
  const says = (x) => (x === 'open' && point.state === 'not-needed' && ROLES.includes(point.id) ? 'Put back, still off' : DOES[x]);
  const buttons = doesOf(point).map((x) => `<button type="button" class="quiet" data-setup-do="${x}" data-point="${esc(point.id)}">${says(x)}<span class="visually-hidden">: ${esc(point.name)}</span></button>`);
  return buttons.length ? `<p class="setup-do">${buttons.join(' ')}</p>` : '';
}

/** One row. It has an id and takes the keyboard, so you stay on it also when a click moves it to the other list. */
function itemHtml(point, d, said, body, onWay) {
  const failed = said[point.id];
  return `<li id="setup-${esc(point.id)}" tabindex="-1">${body}${onWay.has(point.id) ? '<p class="muted">Your click is on its way…</p>' : ''}${failed ? `<p class="notice" role="alert">${esc(failed)}</p>` : ''}${buttonsHtml(point)}</li>`;
}

function rowHtml(point, d, said, onWay) {
  const [kind, words] = MARKS[point.state];
  const next = nextOf(point, d);
  // Turning him on starts nobody: the line for the lead stands where his first picture is missing.
  const start = point.id === 'security' && point.state === 'there' && point.note ? sayHtml(`/team ${refTo(d)} security first picture`) : '';
  return itemHtml(point, d, said, `<p><strong>${esc(point.name)}</strong> ${markHtml(kind, point.state === 'there' && ROLES.includes(point.id) ? 'On' : words)}</p><p class="muted">${esc(point.gives)}</p>${next ? `<p>${esc(next)}</p>` : ''}${start}`, onWay);
}

const offRowHtml = (point, d, said, onWay) =>
  itemHtml(point, d, said, `<strong>${esc(point.name)}</strong>${point.note ? ` <span class="muted">${esc(point.note)}</span>` : ''}${point.none ? ' <span class="muted">To change this, ask the lead.</span>' : ''}`, onWay);

/** The closed line: how many are there, what is not set up, and how many the board does not know. */
function summaryHtml({ points, count }) {
  const missing = points.filter((p) => p.state === 'not-set-up').map((p) => p.name);
  return `Set up: ${count.there} of ${count.of}${count.unknown ? `, ${count.unknown} not known now` : ''}${missing.length ? ` <span class="muted">Not set up: ${esc(missing.join(', '))}</span>` : ''}`;
}

/** The fold at the foot of Home. `folds` is what the user opened and closed; both folds start closed. */
export function setupHtml(d, folds = {}, said = {}, onWay = new Set()) {
  if (!d.setup) return '';
  const { points } = d.setup;
  const off = points.filter((p) => OFF.includes(p.state));
  const open = (id) => (folds[id] ? ' open' : '');
  const offHtml = off.length ? `<details class="setup-off" data-fold-id="home/setup-off"${open('home/setup-off')}><summary>Not needed: ${off.length}</summary><ul>${off.map((p) => offRowHtml(p, d, said, onWay)).join('')}</ul></details>` : '';
  return `<details class="doc setup" data-fold-id="home/setup"${open('home/setup')}><summary>${summaryHtml(d.setup)}</summary>
<ul class="rows">${points.filter((p) => !OFF.includes(p.state)).map((p) => rowHtml(p, d, said, onWay)).join('')}</ul>${offHtml}
<p>Fixing and merging by itself: the board has a switch for each, above “Your review” on <a href="${esc(href({ project: d.id, view: 'board' }))}">Board</a>.</p>
<p>To arrange something, paste this in a new session in Claude desktop, in the agent-board folder. The lead goes through it with you.</p>${sayHtml(`/team ${refTo(d)} set up`)}</details>`;
}
