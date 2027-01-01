// The block "Compared with the baselines" on Security: docs/security-baselines.md as the board read it, every baseline on a
// row of its own (public/baseline-row.js) and then the gaps. The board only shows what the specialist compared: no score, and
// never a word that all is fine. Text in, text out.
import { baselineHtml, baselineId, day, editionOf, foldOf, isUnclear, listed, many, markOf, out, outcomesHtml, plain, riskLink, ticketLink } from './baseline-row.js';
import { trendFoldHtml, trendSideHtml } from './baselines-trend.js';
import { parseBaselines } from './baselines.js';
import { againOf, localDay } from './baselines-again.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { measureState } from './security.js';

/**
 * What the block and the row of counts are drawn from. Null where there is neither: without the security specialist, or
 * for a public repository. `risks` are the attacks of docs/security.md, or null when that file could not be read.
 * `used` are the baselines that count, `items` theirs, and `gaps` every missing thing once, those for the organisation last.
 */
export function baselinesOf(d, risks, now = Date.now()) {
  if (!(d.securityRole && d.privateRepo)) return null;
  const doc = d.baselines ?? null;
  const numbers = risks && risks.map((r) => r.number).filter((n) => n !== null);
  const model = doc?.text == null ? null : parseBaselines(doc.text, { risks: numbers });
  const used = model?.lists.filter((l) => !l.closed && l.state !== 'not used') ?? [];
  const items = used.flatMap((l) => l.items);
  // An item that is a gap with no line under "Gaps" is a gap all the same: it is never left out of them.
  const loose = items.filter((x) => x.outcome === 'gap' && !x.named).map((x) => ({ text: null, asks: [{ said: x.code, items: [x] }], risks: x.risks, tickets: x.tickets, organisation: false }));
  const gaps = [...(model?.gaps.filter((g) => g.counts) ?? []), ...loose].sort((x, y) => x.organisation - y.organisation);
  const lines = new Set(model?.problems.map((p) => p.line));
  // Who compared stands once above them when it is the same for all.
  const writers = new Set(model?.lists.filter((l) => l.state === 'compared').map((l) => l.by));
  // Only those of the text that is shown: the places in the file would not be the same in another one.
  const trends = doc?.trends && doc.trends.version === doc.version ? doc.trends.lists : [];
  return { doc, model, trends, used, items, gaps, by: writers.size === 1 ? [...writers][0] : null, unreadLines: lines.size, risks: risks ?? [], unnumbered: !risks, today: localDay(now) };
}

/** What is not compared yet, in a sentence for each newer edition and one for the rest. */
function waitingText(b) {
  const waiting = b.used.filter((l) => l.state === 'not yet');
  const olderOf = (l) => b.used.find((x) => x.state === 'compared' && x.newer === b.model.lists.indexOf(l));
  const newer = waiting.filter(olderOf).map((l) => `${esc([l.name, editionOf(l)].filter(Boolean).join(', '))} ${isUnclear(l) ? 'could not be read' : 'is not compared yet'}, so ${esc([olderOf(l).name, editionOf(olderOf(l))].filter(Boolean).join(', '))} still counts.`);
  const others = waiting.filter((l) => !olderOf(l));
  const rest = others.filter((l) => !isUnclear(l)).map((l) => esc(l.name));
  const unclear = others.filter(isUnclear).map((l) => esc(l.name));
  return [...newer, rest.length ? `${listed(rest)} ${rest.length === 1 ? 'is' : 'are'} not compared yet.` : '', unclear.length ? `${listed(unclear)} could not be read.` : ''].filter(Boolean).join(' ');
}

/** The box in the row of counts. It never says "0 gaps" about what was not read or not looked at, and what was not looked at stands as large as the gaps. */
export function baselinesFact(b) {
  if (!b) return '';
  const fact = (cls, head, text) => `<li${cls ? ` class="${cls}"` : ''}><b>${head}</b><span>${text} <button type="button" class="link-like" data-goto="security-baselines">Below the attacks</button></span></li>`;
  if (b.doc && !b.model) return fact('unknown', 'Baselines not read', 'The comparison could not be read.');
  if (b.model?.state === 'none' && !b.unreadLines && !b.gaps.length) return '';
  const past = b.used.reduce((n, l) => n + againOf(l, b.today).past.length, 0);
  const due = past ? `${past} to check again.` : '';
  const count = (outcome) => b.items.filter((x) => x.outcome === outcome).length;
  const unlooked = count('not looked at');
  const unknown = count(null);
  const unread = [
    unknown ? `${many(unknown, 'item')} without a readable outcome.` : '',
    b.unreadLines ? `${many(b.unreadLines, 'line')} of the comparison could not be read.` : '',
  ];
  if (b.model?.state !== 'compared' && !b.gaps.length) return fact('unknown', 'Not compared', ['Not compared with a baseline.', b.model ? waitingText(b) : '', ...unread, due].filter(Boolean).join(' '));
  const compared = b.used.filter((l) => l.state === 'compared');
  const dates = [...new Set(compared.map((l) => l.compared).filter(Boolean))].sort();
  const undated = compared.filter((l) => !l.compared).length;
  const against = compared.length ? `against ${many(compared.length, 'baseline')}` : 'against the baselines';
  const organisation = b.gaps.filter((g) => g.organisation).length;
  const said = [
    dates.length ? `${against}, ${dates.length > 1 ? 'the oldest ' : ''}compared on ${esc(day(dates[0]))}.` : b.used.some(isUnclear) ? `${against}.` : `${against}; the file does not say when it was compared.`,
    dates.length && undated ? `${undated} without a date.` : '',
    organisation ? `${many(organisation, 'gap')} ${organisation === 1 ? 'is' : 'are'} for the organisation.` : '',
    !b.gaps.length && count('partly') ? `${count('partly')} partly.` : '',
    count('arranged elsewhere') ? `${count('arranged elsewhere')} arranged elsewhere.` : '',
    waitingText(b), ...unread, due,
  ];
  // Without a gap among what was read or looked at, a number would sound like there is none.
  const partRead = b.unreadLines || unknown;
  const none = partRead ? 'No gap read' : unlooked ? 'No gap found' : '0 gaps';
  const found = b.gaps.length ? many(b.gaps.length, 'gap') : none;
  const head = unlooked ? `${found}, ${unlooked} not looked at` : found;
  return fact(partRead || (unlooked && !b.gaps.length) ? 'unknown' : '', head, said.filter(Boolean).join(' '));
}

/** An item as a gap names it: with its baseline when there is more than one, and the edition when two have the same name. */
function itemName(b, x) {
  const list = b.model.lists[x.list];
  const twice = b.used.filter((l) => l.name.toLowerCase() === list.name.toLowerCase()).length > 1;
  return [b.used.length > 1 ? list.name : '', twice ? list.edition : '', x.code, x.name].filter(Boolean).join(' ');
}

const TICKET = { merged: 'Merged, not seen yet.', building: 'Being built.', closed: 'Closed, not seen.', unknown: 'Not on the board.' };

/** In a few words what stands against an attack a gap hangs on. Nothing for a risk in the old form, which has its own text. */
function builtAgainst(d, risk) {
  if (risk.against !== null) return '';
  const all = risk.measures.map((m) => ({ state: measureState(m, d.cards).state, loose: m.state === null }));
  if (!all.length) return 'No measure named.';
  const built = all.filter((m) => m.state === 'built').length;
  const loose = all.filter((m) => m.state === 'waiting' && m.loose).length;
  const unread = risk.unread ? ' Some lines of this attack could not be read.' : '';
  if (loose === all.length) return `${many(all.length, 'measure')}, none started, no ticket yet.${unread}`;
  return `${built} of ${many(all.length, 'measure')} built${loose ? `, ${loose} without a ticket` : ''}.${unread}`;
}

function gapHtml(d, b, gap) {
  // What only a replaced or dropped baseline asks is left out.
  const asks = gap.asks.map((a) => ({ ...a, items: a.items.filter((x) => !b.model.lists[x.list].closed), gone: a.items.length > 0 })).filter((a) => a.items.length || !a.gone);
  // The softer mark only when every item it names is in the file and is partly covered.
  const mark = asks.length && asks.every((a) => a.items.length && a.items.every((x) => x.outcome === 'partly')) ? markOf('partly') : markOf('gap');
  const from = asks.map((a) => (a.items.length ? a.items.map((x) => out(x.url, esc(itemName(b, x)))).join(' · ') : `${esc(a.said)} (${a.unclear ? 'an item of more than one baseline' : 'not an item in this file'})`)).join(' · ');
  const risks = gap.risks.map((n) => {
    const risk = b.risks.find((r) => r.number === n);
    if (!risk) return `<span>Risk ${n} <span class="muted">${b.unnumbered ? '' : 'is not in docs/security.md'}</span></span>`;
    const built = builtAgainst(d, risk);
    return `<span>${riskLink(b, n)} ${esc(plain(risk.title))}${built ? ` <span class="muted">${built}</span>` : ''}</span>`;
  });
  const tickets = gap.tickets.map((n) => {
    const card = d.cards.find((c) => c.number === n);
    const { state } = measureState({ state: 'ticket', ticket: n }, d.cards);
    const stands = TICKET[state] ?? (card?.dropped ? 'Dropped, so nothing is being built.' : 'Not started.');
    return `<span>${ticketLink(d, n)}${card?.name ? ` ${esc(card.name)}` : ''} <span class="muted">${stands}</span></span>`;
  });
  const none = risks.length ? '' : `<span>${markHtml('later', 'No risk yet')}${tickets.length ? '' : ` ${markHtml('later', 'No ticket yet')}`}</span>`;
  const goes = gap.organisation ? '<span>For the organisation, not for the software</span>' : `${none}${risks.join('')}${tickets.join('')}`;
  const what = gap.text === null ? 'No line under “Gaps” says what is missing.' : plain(gap.text);
  return `<li>${mark}<span class="what"><strong>${esc(what)}</strong>${from ? `<span class="from">Asked by ${from}</span>` : ''}</span><span class="goes">${goes}</span></li>`;
}

function gapsHtml(d, b) {
  if (!b.gaps.length) {
    const said = b.model.state === 'compared' && !b.unreadLines ? 'The file names no gap. That is not the same as safe: see what is partly covered and what was not looked at.' : 'No gap could be read. That does not mean there is none.';
    return `<h3>Where the gaps are</h3><p class="none-line">${said}</p>`;
  }
  const organisation = b.gaps.filter((g) => g.organisation).length;
  const said = [organisation ? `${organisation} for the organisation.` : '', b.used.length > 1 ? 'One line can answer more than one baseline.' : ''].filter(Boolean).join(' ');
  return `<h3>Where the gaps are <span class="count">${b.gaps.length}</span>${said ? ` <span class="muted">· ${said}</span>` : ''}</h3><ul class="gaps">${b.gaps.map((g) => gapHtml(d, b, g)).join('')}</ul>`;
}

/** The block under the attacks: the baselines, the gaps, and then what does not count any more. */
export function baselinesHtml(d, b, ui) {
  if (!b) return '';
  const { doc, model } = b;
  const block = (head, body) => `<section class="baselines" id="security-baselines" tabindex="-1"><header><h2>Compared with the baselines</h2>${head ? `<span class="muted">${head}</span>` : ''}</header>${body}</section>`;
  const file = doc ? out(doc.url, 'Open the comparison') : '';
  if (!doc) {
    return block('', `<div class="empty-state"><strong>Not compared yet.</strong>
      <p>Nobody has laid ${esc(d.name)} next to a baseline. That does not mean all is fine: the list above is only what was found so far.</p>
      <p class="muted">The security specialist makes the comparison as a job of its own. Ask the lead to start it.</p></div>`);
  }
  if (!model) return block('', `<p class="not-read" role="status">The comparison could not be read: docs/security-baselines.md is too large, or is not text, to show here. ${file}</p>`);
  const problems = b.unreadLines ? `<div class="not-read" role="status"><p><strong>${many(b.unreadLines, 'line')} of the comparison could not be read.</strong> What could be read is shown below, and the counts are of that only. ${out(doc.url, 'Open the file')}</p>
    <details${foldOf('security:baseline-problems', ui)}><summary>Which lines</summary><ul>${model.problems.map((p) => `<li>Line ${p.line}: ${esc(p.text)}</li>`).join('')}</ul></details></div>` : '';
  const trendOf = (i) => ({ side: trendSideHtml(b.trends[i], Boolean(model.lists[i].closed)), fold: trendFoldHtml(b.trends[i], baselineId(i), ui) });
  const rows = (of) => model.lists.map((l, i) => (of(l) ? baselineHtml(d, b, l, i, ui, trendOf(i)) : '')).join('');
  const past = (why, title) => {
    const n = model.lists.filter((l) => l.closed === why).length;
    return n ? `<details class="past"${foldOf(`security:baseline-${why}`, ui)}><summary><h3>${title} <span class="count">${n}</span></h3></summary><div class="b-list">${rows((l) => l.closed === why)}</div></details>` : '';
  };
  const now = rows((l) => !l.closed);
  const list = now ? `<div class="b-list">${now}</div>` : '';
  const before = past('replaced', 'Replaced editions') + past('dropped', 'No longer used');
  const head = [b.by ? `By ${esc(plain(b.by))}` : '', file].filter(Boolean).join(' · ');
  if (model.state === 'none') {
    return block(head, `${problems}<div class="empty-state"><strong>This project uses no baseline.</strong><p>That does not mean all is fine. Tell the lead when that changes.</p></div>${list}${b.gaps.length ? gapsHtml(d, b) : ''}${before}`);
  }
  // A baseline without items says so itself.
  const none = model.state !== 'compared' && b.items.length ? `<p class="not-read"><strong>${b.used.some(isUnclear) ? 'Not known if it was compared.</strong> No outcome in it could be read.' : 'Not compared yet.</strong> The file has no date, or no item in it was looked at.'} That does not mean all is fine.</p>` : '';
  return block(head, `<p class="source-line">Where ${esc(d.name)} stands next to the lists of what a product like this should have in order. One square is one item of the list. The security specialist compares and the board only shows it: no seal and no score.</p>
    ${problems}${none}${outcomesHtml(ui)}${list}${b.items.length || b.gaps.length ? gapsHtml(d, b) : ''}${before}`);
}
