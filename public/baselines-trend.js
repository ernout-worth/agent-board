// What changed per baseline since it was compared before (AB-308): the lines beside its row on Security, and the fold
// inside it. It draws one entry of `trendsOf` (src/baseline-history.mjs). No total and no score. Text in, text out.
import { day, foldOf, many, markOf, out, plain } from './baseline-row.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';

/** What a kind of change is called in a count, in the order of the page. */
const COUNTED = {
  forward: (n) => `${n} went forward`,
  back: (n) => `${n} went back`,
  known: (n) => `${n} newly known`,
  moved: (n) => `${n} moved to arranged elsewhere`,
  other: (n) => many(n, 'other change'),
  unknown: (n) => `${n} not known, so not compared`,
};
/** What is neither better nor worse, with its heading in the fold. */
const APART = { known: ['Newly known', 'not looked at before'], moved: ['Moved to arranged elsewhere', ''], other: ['Other changes', ''] };

const quietCounts = (counts) => [...Object.keys(APART), 'unknown'].filter((k) => counts[k]).map((k) => COUNTED[k](counts[k]));
const countsText = (counts) => [...['forward', 'back'].filter((k) => counts[k]).map((k) => COUNTED[k](counts[k])), ...quietCounts(counts)].join(', ') || 'Nothing changed';

const side = (...parts) => `<span class="tr">${parts.join('')}</span>`;
const quiet = (text) => `<span class="quiet-moves">${text}</span>`;
const sinceDay = (date) => `<span class="since-day">Since ${esc(day(date))}</span>`;
// The arrows have no colour: green and red already say how an item stands.
const move = (arrow, text) => `<span class="mv"><span aria-hidden="true">${arrow}</span><span>${text}</span></span>`;

/**
 * Beside the row of a baseline; nothing for one that was never compared. `closed`: replaced or no longer used, so it gets no
 * next comparison. It stands in a `summary`: no link and no button.
 */
export function trendSideHtml(trend, closed = false) {
  if (!trend) return '';
  if (trend.state === 'reading') return side(quiet('The trend is being read.'));
  if (trend.state === 'unknown') return side(markHtml('later', 'Trend not known'), quiet(esc(trend.why)));
  if (trend.state === 'once') return side(markHtml('later', closed ? 'No trend' : 'No trend yet'), quiet(closed ? 'Compared once.' : 'Compared once. The next comparison gives a trend.'));
  if (trend.state === 'same') return side(sinceDay(trend.since), '<span>Nothing changed</span>');
  const { counts } = trend;
  const apart = quietCounts(counts);
  return side(sinceDay(trend.since), move('↑', `<b>${counts.forward}</b> went forward`), move('↓', `<b>${counts.back}</b> went back`), apart.length ? quiet(apart.join('<br>')) : '');
}

/** What an item was or became. */
const stand = (outcome, item) => {
  if (outcome !== null) return markOf(outcome);
  if (item.kind === 'unknown') return markOf(null);
  // Not there on one side: it is new, or gone, and the board knows which.
  return `<span class="muted">${item.from === null ? 'New item' : 'Removed'}</span>`;
};

function changeHtml(item) {
  const gone = item.kind === 'unknown' ? 'Not among the items that could be read' : 'No longer in the baseline';
  const name = item.name === null ? `<span class="muted">${gone}</span>` : esc(item.name);
  const said = [
    ...(item.gaps ?? []).map((text) => esc(plain(text))),
    item.where ? esc(plain(item.where)) : '',
  ].filter(Boolean).map((text) => `<span class="on">${text}</span>`).join('');
  return `<li><span class="what">${out(item.url, `<span class="code">${esc(item.code)}</span> ${name}`)}${said}</span><span class="ft">${stand(item.from, item)}<span aria-hidden="true">→</span><span class="visually-hidden">became</span>${stand(item.to, item)}</span></li>`;
}

const listHtml = (items) => (items.length ? `<ul class="r">${items.map(changeHtml).join('')}</ul>` : '');

function section(title, n, items, note = '') {
  if (!n) return '';
  return `<section><h4>${title} <span class="count">${n}</span>${note ? ` <span class="muted">${note}</span>` : ''}</h4>${listHtml(items)}</section>`;
}

function changesHtml({ counts, items }) {
  const of = (kind) => items.filter((x) => x.kind === kind);
  const ways = section('<span aria-hidden="true">↓</span> Went back', counts.back, of('back')) + section('<span aria-hidden="true">↑</span> Went forward', counts.forward, of('forward'));
  const apart = Object.entries(APART).map(([kind, [title, note]]) => section(title, counts[kind], of(kind), note)).join('');
  // A line that was not read has no item to show, so there can be fewer rows than the count says.
  const unread = section('Not known, so not compared', counts.unknown, of('unknown'), counts.unknown > of('unknown').length ? 'also lines that could not be read' : '');
  return [
    ways ? `<div class="moves">${ways}</div>` : '',
    apart ? `<div class="aside"><p class="muted">Not better or worse: these say more about what we know than about how safe it is.</p><div class="moves">${apart}</div></div>` : '',
    unread ? `<div class="aside">${unread}</div>` : '',
  ].join('');
}

/** The comparisons before, newest first. One that can't be counted ends them, and says why. */
function beforeHtml(before) {
  const said = (x) => {
    if (x.first) return 'The first comparison';
    if (x.reading) return 'Being read';
    return x.why ? `Not known. ${x.why}` : countsText(x.counts);
  };
  return `<div class="aside"><h4>Comparisons before</h4><ul class="before">${before.map((x) => `<li><span>${esc(day(x.date))}</span><span class="muted">${esc(said(x))}</span></li>`).join('')}</ul></div>`;
}

/** The fold inside a baseline: only when there is a comparison before. */
export function trendFoldHtml(trend, id, ui) {
  if (trend?.state !== 'changed' && trend?.state !== 'same') return '';
  const since = esc(day(trend.since));
  const counts = trend.counts;
  const apart = counts ? counts.known + counts.moved + counts.other : 0;
  const head = counts
    ? [`${counts.forward} forward`, `${counts.back} back`, apart ? `${apart} not better or worse` : '', counts.unknown ? `${counts.unknown} not known` : ''].filter(Boolean).join(', ')
    : 'nothing changed';
  return `<details class="sub changed"${foldOf(`${id}:changed`, ui)}><summary><strong>What changed since ${since}</strong> <span class="muted">${head}</span></summary><div class="changed-in">${counts ? changesHtml(trend) : ''}${beforeHtml(trend.before)}</div></details>`;
}
