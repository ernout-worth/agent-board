// The row "Bugs found" of "The last 14 days" on Team (AB-131). Text in, text out: the numbers and the bugs come from
// src/bugs.mjs, the keys of the tickets from the cards. It never says which change a bug came from, and what the board
// does not know it says in words, never as none (docs/design/not-known.md). A title is text of an app or a tester.
import { esc } from './markdown.js';
import { href } from './shared.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (time) => `${new Date(time).getDate()} ${MONTHS[new Date(time).getMonth()]}`;

const whenText = ({ from, at }) => (from === 'tester' ? `found ${day(at)}, by the tester` : `reported ${day(at)}${from === 'you' ? ', by you' : ''}`);

/** To its ticket, else to its place on Input, else to the test report that names it. */
function bugLink(d, bug, i) {
  const card = bug.card && d.cards.find((c) => c.id === bug.card);
  const key = card?.key ?? (card?.number != null ? `#${card.number}` : null);
  const name = `${key ? `<span class="key">${esc(key)}</span> ` : ''}${esc(bug.title ?? 'A bug without a title')}`;
  const id = esc(`team-bugs-${bug.from}-${bug.number ?? `${bug.report}-${i}`}`);
  const to = (r) => esc(href({ project: d.id, ...r }));
  if (card) return `<a id="${id}" href="${to({ view: 'team', item: card.id })}">${name}</a>`;
  if (bug.number != null && bug.from !== 'tester') return `<a id="${id}" href="${to({ view: 'feedback', item: String(bug.number) })}">${name}</a>`;
  if (bug.report != null) return `<a id="${id}" href="${to({ view: 'tests' })}" data-want-spot="report-${Number(bug.report)}" data-open-fold="tests/${Number(bug.report)}">${name}</a>`;
  return name;
}

/** Whether anyone could have told the board about a bug of this period. */
export const looked = (bugs, period) => period.testReports > 0 || bugs.app === 'yes' || bugs.you;

function nowText(bugs) {
  const { list, atLeast } = bugs.last;
  if (list.length) return `${atLeast ? 'At least ' : ''}${list.length} found after merging.${bugs.unreadReports ? ' A test report can’t be read, so there may be more.' : ''}`;
  if (bugs.unreadReports) return 'None seen, but a test report can’t be read, so there may be some.';
  if (atLeast) return 'None seen, but the board can’t tell yet.';
  if (looked(bugs, bugs.last)) return 'None reported.';
  // Of a public repository the board doesn't know whether anyone reports from the app.
  return `Nobody looked: no test report is of these days${bugs.app === 'public' ? '.' : ', and nobody reports bugs from the app.'}`;
}

function beforeText(bugs) {
  const { list, atLeast } = bugs.before;
  if (list.length) return `Before: ${atLeast ? 'at least ' : ''}${list.length}.`;
  if (atLeast) return 'Before: none seen, but there may be some.';
  return looked(bugs, bugs.before) ? 'Before: none reported.' : 'Before: nobody looked.';
}

function says(bugs) {
  const open = bugs.app === 'public' ? ' Reports from the app are not counted: the board reads them only for a private repository.' : '';
  if (bugs.state === 'unknown') return 'Not known. GitHub has not been read yet.';
  if (bugs.state === 'not-measured') {
    return bugs.app === 'public' ? `Not measured: this project has no tester.${open}`
      : 'Not measured: this project has no tester and no bug reports, so nobody tells the board about a bug.';
  }
  const app = bugs.app === 'unknown' ? ' Reports from the app are not known yet.' : '';
  const dropped = bugs.unreadDropped ? ' A saved click on a test report can’t be read, so the number can be too high or too low.' : '';
  return `${nowText(bugs)} ${beforeText(bugs)}${app}${open}${dropped}`;
}

/** `d` is the project; `bugs` what `bugsFound` gave. Without a bug to open it is a plain row. */
export function bugsRowHtml(d, bugs, { folds = {} } = {}) {
  const head = `<span class="tm-what">Bugs found</span> <span class="tm-says">${says(bugs)}</span>`;
  const list = bugs.state === 'counted' ? bugs.last.list : [];
  if (!list.length) return `<p class="tm-row" id="team-bugs">${head}</p>`;
  const rows = list.map((bug, i) => `<li>${bugLink(d, bug, i)} <span class="muted">${whenText(bug)}</span></li>`).join('');
  return `<details class="tm-row" data-fold-id="team/bugs"${folds['team/bugs'] ? ' open' : ''}><summary id="team-bugs">${head}</summary><ul class="tm-bugs">${rows}</ul></details>`;
}

/** What the words of this row mean, for "How this is counted". */
export const BUGS_COUNTED = `<p>A bug is one you or your users reported on Input, or one the tester found: the tester was sure, or you picked it. One you dropped or rejected does not count. It counts on the day it was found, and the board does not say which change it came from. The same finding is recognised by its title, so the same bug in other words counts twice. Only findings of the tester are matched this way: a bug that was also reported on Input counts for each. A bug nobody reported is not here.</p>`;
