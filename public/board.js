// The tab Board: the lanes, the columns and the cards.
import { $, ago, checksTag, conflictTag, foldsOf, href, modelName, openFindings, refOf, render, state } from './shared.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { keysText, openMarksHtml, verdictHtml } from './decision.js';

/* ---------- board ---------- */
function cardHtml(card, r) {
  const agent = card.sessions[0];
  const findings = openFindings(card).length;
  const bits = [];
  if (card.brief) bits.push(card.brief.status === 'approved' ? markHtml('holds', 'Approved') : markHtml('you', 'Draft, waiting for you'));
  if (card.column === 'prereview' && card.reviewers[0] && !card.reviewers[0].isArchived) bits.push('<span class="tag">Reviewer started</span>');
  if (card.waitsOn.length) bits.push(markHtml('later', `Waits on ${card.waitsOn.map((d) => d.key ?? d.ref).join(', ')}`));
  if (card.fix && card.column === 'building') bits.push(markHtml('making', card.fix.status === 'sent' ? 'Fix sent to the agent' : 'Fix asked for'));
  if (card.leftOpen || card.wontClose || card.closedOpenPr) bits.push(openMarksHtml(card));
  if (card.dropped) bits.push('<span class="tag">Not planned</span>');
  const quiet = agent && card.column === 'building' ? Date.now() - agent.lastActivityAt : 0;
  if (quiet > 86_400_000) bits.push(markHtml('later', `Agent last active ${ago(agent.lastActivityAt)}`));
  if (card.pr && card.column !== 'done') bits.push(checksTag(card.pr.checksState), conflictTag(card.pr));
  if (card.reportCurrent && card.column === 'review') bits.push(markHtml('you', findings ? `${findings} finding${findings > 1 ? 's' : ''}` : 'No findings'), verdictHtml(card.report));
  return `<li style="view-transition-name:card-${esc(card.id)}">
    <a class="card${card.waitsOn.length ? ' is-waiting' : ''}" href="${esc(href({ ...r, item: card.id }))}">
      <span class="ref">${esc(refOf(card))}</span>
      <span class="name">${esc(card.name)}</span>
      ${card.together?.length ? `<span class="muted together">Together with ${esc(keysText(card.together))}</span>` : ''}
      ${bits.length ? `<span class="tags">${bits.join('')}</span>` : ''}
      <span class="foot"><span>${agent ? esc(modelName(agent.model)) : card.column === 'ready' || card.column === 'brief' ? '' : 'No own session'}</span><span>${esc(ago(card.movedAt))}</span></span>
    </a></li>`;
}

/* The chosen epic is remembered per project, in this browser. */
const chosenEpic = (d) => {
  const n = Number(localStorage.getItem(`epic:${d.id}`));
  return d.epics.find((e) => e.number === n) ?? null;
};
const storiesOf = (e) => new Set(e.groups.flatMap((g) => g.items).map((i) => i.number).filter((n) => n != null));

function filterHtml(d) {
  // An epic that only holds other epics has no cards to show.
  const useful = d.epics.filter((e) => e.state !== 'CLOSED' && d.cards.some((c) => c.number != null && (storiesOf(e).has(c.number) || c.epic === e.number)));
  if (useful.length < 2) return '';
  const now = chosenEpic(d)?.number;
  return `<p class="filter"><label>Show <select id="epic"><option value="">all tickets</option>${useful
    .map((e) => `<option value="${e.number}"${e.number === now ? ' selected' : ''}>${esc(e.name)}</option>`)
    .join('')}</select></label></p>`;
}

/** One lane per epic. Lanes with work under way come first, finished ones last. */
function lanesOf(d) {
  const rank = (cards) => (cards.some((c) => !['ready', 'done'].includes(c.column)) ? 0 : cards.some((c) => c.column === 'ready') ? 1 : 2);
  return [...d.epics, null]
    .map((epic, i) => {
      const cards = d.cards.filter((c) => c.epic === (epic?.number ?? null));
      return { id: String(epic?.number ?? 'none'), epic, cards, rank: rank(cards), order: i };
    })
    .filter((l) => l.cards.length)
    .sort((a, b) => a.rank - b.rank || a.order - b.order);
}

const DONE_SHOWN = 3;
function cellHtml(c, cards, r, folds, laneId) {
  const list = (some) => `<ul class="cards">${some.map((x) => cardHtml(x, r)).join('')}</ul>`;
  let body = '';
  if (cards.length) {
    // Finished tickets would make a lane very tall, so only the latest ones show at first.
    const cut = c.id === 'done' && cards.length > DONE_SHOWN + 1 ? DONE_SHOWN : cards.length;
    const id = `${laneId}/more`;
    body = list(cards.slice(0, cut));
    if (cut < cards.length) body += `<details class="more" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>${cards.length - cut} more</summary>${list(cards.slice(cut))}</details>`;
  }
  return `<section class="cell${cards.length ? '' : ' is-empty'}" aria-label="${esc(c.title)}" data-title="${esc(c.title)}">${body}</section>`;
}

export function boardHtml(d, r) {
  const filter = filterHtml(d);
  const chosen = filter ? chosenEpic(d) : null;
  const only = chosen && storiesOf(chosen);
  const lanes = only ? [{ id: String(chosen.number), epic: chosen, cards: d.cards.filter((c) => only.has(c.number) || c.epic === chosen.number), rank: 0 }] : lanesOf(d);
  const shown = lanes.flatMap((l) => l.cards);
  const count = (cards, c) => cards.filter((x) => x.column === c.id).length;
  const widths = d.columns.map((c) => `minmax(0,${count(shown, c) ? 1 : 0.6}fr)`).join(' ');
  const folds = foldsOf(d);
  const someWork = lanes.some((l) => l.rank < 2);
  const heads = d.columns
    .map((c) => `<div class="col-head head-${c.id}"><h2>${esc(c.title)} <span class="count">${count(shown, c)}</span></h2><p class="hint">${esc(c.hint)}</p></div>`)
    .join('');
  const rows = lanes.map((l) => {
    const title = l.epic ? `${l.epic.key ? `${l.epic.key} · ` : ''}${l.epic.name}` : 'Not in an epic';
    const open = only ? true : (folds[l.id] ?? (l.rank < 2 || !someWork));
    const totals = d.columns.filter((c) => count(l.cards, c)).map((c) => {
      const text = `${count(l.cards, c)} ${c.title.toLowerCase()}`;
      return c.id === 'review' ? markHtml('you', text) : `<span>${esc(text)}</span>`;
    });
    return `<details class="lane"${only ? '' : ` data-fold-id="${esc(l.id)}"`}${open ? ' open' : ''}>
      <summary><h3>${esc(title)}</h3><span class="totals">${totals.join('')}</span></summary>
      <div class="row">${d.columns.map((c) => cellHtml(c, l.cards.filter((x) => x.column === c.id), r, folds, l.id)).join('')}</div></details>`;
  });
  const tools = lanes.length > 1 ? '<p class="fold"><button type="button" class="quiet" data-fold="collapse">Collapse all</button><button type="button" class="quiet" data-fold="expand">Expand all</button></p>' : '';
  return `<div class="tools">${filter}${tools}</div><div class="board" style="--cols:${widths}"><div class="heads">${heads}</div>${rows.join('')}</div>`;
}

$('view').addEventListener('click', (e) => {
  const fold = e.target.closest('[data-fold]')?.dataset.fold;
  if (fold) for (const lane of $('view').querySelectorAll('.lane')) lane.open = fold === 'expand';
});
$('view').addEventListener('change', (e) => {
  if (e.target.id !== 'epic') return;
  localStorage.setItem(`epic:${state.data.id}`, e.target.value);
  render();
  $('epic')?.focus();
});
