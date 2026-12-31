// What Tests and Releases say about each other (AB-165). Text in, text out. The link is the commit: the board says which
// code was tested, never that a ticket was, and not that anything works in an environment.
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { href } from './shared.js';

export const COMPARES = 'The board compares the commit that was tested with the commit a build was made from. It does not say that one ticket was tested, and not that it works in an environment.';

const STATES = { holds: ['holds', 'All in tested code'], partly: ['partly', 'Partly in tested code'], later: ['later', 'No test report'], unknown: ['later', 'Not known'] };

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const day = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const ticket = (d, t) => `<a href="${esc(href({ project: d.id, view: 'board', item: t.id }))}">${t.key ? `<span class="key">${esc(t.key)}</span> ` : ''}${esc(t.name)}</a>`;
/** How many tickets a list shows before the rest is one line. */
const FIRST = 3;

/** A list of tickets under its own words. With more than a few, the rest folds: `folds` keeps it open. */
function listHtml(d, title, list, id, folds, more = '') {
  const lines = (part) => `<ul class="lines">${part.map((t) => `<li>${ticket(d, t)}</li>`).join('')}</ul>`;
  const shown = list.length > FIRST + 1 ? FIRST : list.length;
  const rest = list.length - shown;
  return `<p><strong>${title}</strong></p>${lines(list.slice(0, shown))}
    ${rest ? `<details class="more rest" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>and ${many(rest, 'more ticket')}</summary>${lines(list.slice(shown))}</details>` : ''}${more ? `<p class="muted">${more}</p>` : ''}`;
}

/** Where the summary of a build takes the keyboard after a link from Tests. */
export const buildSpot = (env, commit) => `build-${env}-${String(commit).slice(0, 7)}`;

/** To a report on Tests, which opens when it is an older one. */
const reportLink = (d, report, text) =>
  `<a href="${esc(href({ project: d.id, view: 'tests' }))}" data-want-spot="report-${report.n}" data-open-fold="tests/${report.n}">${text}</a>`;

/** "Was it tested?", on the card of an environment and in the opened build. `at` names the place, so its folds stay open. */
export function testedHtml(d, tested, { folds = {}, at = '' } = {}) {
  if (!tested) return '';
  const [mark, words] = STATES[tested.state];
  const head = `<p><span class="lbl">Was it tested?</span> ${markHtml(mark, words)}</p>`;
  if (tested.state === 'unknown') return `<div class="tested">${head}<p class="muted">${tested.asking ? 'The board is still comparing the tested code with this build.' : 'The board could not tell whether a tested commit is in this build.'}</p></div>`;
  if (tested.state === 'later') return `<div class="tested">${head}</div>`;
  const { report, after, earlier, loose, more, total, bugs, found, noPoints, unread } = tested;
  const count = total && tested.tested != null ? `${tested.tested} of the ${many(total, 'ticket')} in the tested code · ` : '';
  const lines = [
    after.length ? listHtml(d, 'Merged after that test:', after, `tested/${at}/after`, folds, more ? 'And more: not all of it was read.' : '') : '',
    !earlier ? '' : after.length ? `<p>and ${earlier} more that came with earlier builds</p>` : `<p>${many(earlier, 'ticket')} that came with earlier builds ${earlier === 1 ? 'was' : 'were'} merged after that test.</p>`,
    loose ? `<p>${more ? 'At least ' : ''}${many(loose, 'change')} without a ticket ${loose === 1 ? 'was' : 'were'} merged after that test.</p>` : '',
    more && !after.length ? '<p>More was merged after that test than the board read.</p>' : '',
    bugs.length ? listHtml(d, `${many(bugs.length, 'sure bug')} of that test, ticket still open:`, bugs, `tested/${at}/bugs`, folds) : '',
    // Without a ticket to name, the number stays: it says what the test found, also once that is repaired.
    found ? `<p>${reportLink(d, report, `The test found ${many(found, 'sure bug')}`)}</p>` : '',
    noPoints ? '<p class="muted">The points of that test cannot be read, so the board does not know whether it found a sure bug.</p>' : '',
    unread ? '<p class="muted">A test report could not be read, so there may be a newer test of this build.</p>' : '',
  ].join('');
  return `<div class="tested">${head}<p>${count}${reportLink(d, report, `test of ${esc(day(report.at))}`)}</p>${lines}</div>`;
}

function buildLine(d, b, ui) {
  const env = `<code>${esc(b.env)}</code>`;
  if (b.state === 'none') return `<li>${env} <span>${markHtml('later', b.more ? 'No build seen' : 'No build yet')}</span></li>`;
  const open = b.commit ? ` <a href="${esc(href({ project: d.id, view: 'releases' }))}" data-want-spot="${esc(buildSpot(b.env, b.commit))}" data-open-fold="${esc(`releases/${b.env}/${b.commit.slice(0, 7)}`)}" data-open-env="${esc(b.env)}">Open the build on Releases</a>` : '';
  if (b.state === 'unknown') return `<li>${env} <span>${markHtml('later', 'Not known')} ${b.asking ? 'The board is still comparing.' : 'The board could not compare the tested code with the latest build.'}${open}</span></li>`;
  const merged = `merged ${esc(ui.ago(b.at))}`;
  const were = (n) => (n === 1 ? 'was' : 'were');
  const later = b.after === null
    ? ' More was merged after this test than the board read.'
    : b.after
    ? ` ${many(b.after, 'ticket')} in that build ${were(b.after)} merged after this test${b.earlier ? `, and ${b.earlier} more that came with earlier builds` : ''}.`
    : b.earlier ? ` ${many(b.earlier, 'ticket')} that came with earlier builds ${were(b.earlier)} merged after this test.` : '';
  return `<li>${env} <span>${b.state === 'in' ? markHtml('holds', 'In the latest build') : markHtml('later', 'Not in the latest build')} ${merged}.${later}${open}</span></li>`;
}

/** "In a build?" in the head of the latest report. */
export function inBuildHtml(d, report, ui) {
  if (d.tests.buildsUnread) return `<div class="in-build"><h3>In a build?</h3><p>${markHtml('later', 'Not known')} Releases could not be read, so the board does not know whether this code is in a build.</p></div>`;
  if (!report.builds?.length) return '';
  return `<div class="in-build"><h3>In a build?</h3><ul class="plain">${report.builds.map((b) => buildLine(d, b, ui)).join('')}</ul><p class="muted">${COMPARES}</p></div>`;
}

/** The same in one line, for an older report. */
export function inBuildLine(report) {
  if (!report.builds?.length) return '';
  const envs = (state) => report.builds.filter((b) => b.state === state).map((b) => b.env);
  if (envs('unknown').length) return 'Build not known';
  const found = envs('in');
  return found.length ? `In the latest build of ${found.map((e) => `<code>${esc(e)}</code>`).join(' and ')}` : 'In no latest build';
}
