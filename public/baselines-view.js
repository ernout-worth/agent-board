// The block "Compared with the baselines" on Security: docs/security-baselines.md as the board read it, the gaps first.
// The board only shows what the specialist compared: no score, and never a word that all is fine. Text in, text out.
import { parseBaselines } from './baselines.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { measureState } from './security.js';

const many = (n, word, words = `${word}s`) => `${n} ${n === 1 ? word : words}`;
const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The names and links come from a file: only an https address is ever a link. */
const https = (url) => typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url);
const out = (url, html) => (https(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${html}</a>` : html);
/** A link in the words of the file reads as its text. */
const plain = (text) => String(text ?? '').replace(/\[([^\]]+)\]\([^()]*\)/g, '$1').replace(/[*`]/g, '');

/** The outcomes in the order of the legend: the mark, its words, how a list counts them and what they mean. */
const OUTCOMES = [
  ['covered', 'holds', 'Covered', (n) => `${n} covered`, 'nothing found missing'],
  ['partly', 'partly', 'Partly covered', (n) => `${n} partly`, 'a measure is missing or not built'],
  ['gap', 'open', 'Gap', (n) => many(n, 'gap'), 'nothing in place'],
  ['does not apply', 'later', 'Does not apply', (n) => `${n} ${n === 1 ? 'does' : 'do'} not apply`, 'with the reason'],
  ['not looked at', 'later', 'Not looked at', (n) => `${n} not looked at`, 'says nothing about how safe it is'],
];
const markOf = (outcome) => {
  const found = OUTCOMES.find(([id]) => id === outcome);
  return found ? markHtml(found[1], found[2]) : markHtml('later', 'Not known');
};

/**
 * What the block and the row of counts are drawn from. Null where there is neither: without the security specialist, or
 * for a public repository. `risks` are the attacks of docs/security.md, or null when that file could not be read.
 */
export function baselinesOf(d, risks) {
  if (!(d.securityRole && d.privateRepo)) return null;
  const doc = d.baselines ?? null;
  const numbers = risks && risks.map((r) => r.number).filter((n) => n !== null);
  const model = doc?.text == null ? null : parseBaselines(doc.text, { risks: numbers });
  const items = model?.lists.flatMap((l) => l.items.map((x) => ({ ...x, list: l }))) ?? [];
  const named = new Set(model?.gaps.flatMap((g) => g.items));
  // An item that is a gap with no line under "Gaps" is a gap all the same: it is never left out of them.
  const loose = items.filter((x) => x.outcome === 'gap' && !named.has(x.code)).map((x) => ({ text: null, items: [x.code], risks: x.risks, tickets: [] }));
  const gaps = model ? [...model.gaps, ...loose] : [];
  const lines = new Set(model?.problems.map((p) => p.line));
  return { doc, model, items, gaps, unreadLines: lines.size, risks: risks ?? [], unnumbered: !risks };
}

/** The box in the row of counts. It never says "0 gaps" about what was not read or not looked at, and what was not looked at stands as large as the gaps. */
export function baselinesFact(b) {
  if (!b) return '';
  const fact = (cls, head, text) => `<li${cls ? ` class="${cls}"` : ''}><b>${head}</b><span>${text} <button type="button" class="link-like" data-goto="security-baselines">Below the attacks</button></span></li>`;
  if (b.doc && !b.model) return fact('unknown', 'Baselines not read', 'The comparison could not be read.');
  const compared = b.model?.state === 'compared';
  if (!compared && !b.gaps.length) return fact('unknown', 'Not compared', 'Not compared with the baselines.');
  const unlooked = b.items.filter((x) => x.outcome === 'not looked at').length;
  const unknown = b.items.filter((x) => !x.outcome).length;
  const said = [
    compared ? `against the baselines, compared on ${esc(day(b.model.compared))}.` : 'against the baselines; the file does not say that it was compared.',
    unknown ? `${many(unknown, 'item')} without a readable outcome.` : '',
    b.unreadLines ? `${many(b.unreadLines, 'line')} of the comparison could not be read.` : '',
  ];
  // Without a gap among what was read or looked at, a number would sound like there is none.
  const partRead = b.unreadLines || unknown;
  const none = partRead ? 'No gap read' : unlooked ? 'No gap found' : '0 gaps';
  const found = b.gaps.length ? many(b.gaps.length, 'gap') : none;
  const head = unlooked ? `${found}, ${unlooked} not looked at` : found;
  return fact(partRead || (unlooked && !b.gaps.length) ? 'unknown' : '', head, said.filter(Boolean).join(' '));
}

/** A link to an attack of the list above; a number that is not there stays text. */
function riskLink(b, n, text = `Risk ${n}`) {
  return b.risks.some((r) => r.number === n) ? `<button type="button" class="link-like" data-open-attack="risk-${n}">${esc(text)}</button>` : esc(text);
}

function ticketLink(d, number) {
  const card = d.cards.find((c) => c.number === number);
  return out(card?.url, esc(card?.key ?? `#${number}`));
}

/** What an item hangs on, with its risks and tickets as links. */
function hangsOn(d, b, note) {
  return plain(note).split(/(\brisks?\s+#?\d+(?:\s*(?:[,&]|\band\b)\s*\d+)*|#\d+)/i).map((part, i) => {
    if (i % 2 === 0) return esc(part);
    if (part.startsWith('#')) return ticketLink(d, Number(part.slice(1)));
    return part.split(/(#?\d+)/).map((x, j, all) => (j % 2 === 0 ? esc(x) : riskLink(b, Number(x.replace('#', '')), j === 1 ? `${all[0]}${x}` : x))).slice(1).join('');
  }).join('');
}

/** An item as a gap names it: its code and name. ASVS numbers chapters, so those say which list. */
const itemName = (x) => `${/\bASVS\b/i.test(x.list.name) ? 'ASVS ' : ''}${x.code} ${x.name}`;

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
  const asked = gap.items.map((code) => b.items.filter((x) => x.code === code));
  const known = asked.flat();
  // The softer mark only when every item it names is in the file and is partly covered.
  const mark = asked.every((found) => found.length && found.every((x) => x.outcome === 'partly')) && known.length ? markOf('partly') : markOf('gap');
  const from = gap.items.map((code, i) => (asked[i].length ? asked[i].map((x) => out(x.url, esc(itemName(x)))).join(' · ') : `${esc(code)} (not an item in this file)`)).join(' · ');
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
  const what = gap.text === null ? 'No line under “Gaps” says what is missing.' : plain(gap.text);
  return `<li>${mark}<span class="what"><strong>${esc(what)}</strong>${from ? `<span class="from">Asked by ${from}</span>` : ''}</span><span class="goes">${none}${risks.join('')}${tickets.join('')}</span></li>`;
}

function listHtml(d, b, list, i, ui) {
  const edition = list.edition ? `${list.label} ${list.edition}` : '';
  const name = out(list.url, esc(list.name));
  if (!list.items.length && list.reason !== null) {
    return `<p class="bl not-used"><strong>${name}</strong> ${markHtml('later', 'Not used')}<span class="muted">${esc(plain(list.reason) || 'The file does not say why.')}</span></p>`;
  }
  const count = (of) => list.items.filter(of).length;
  const unknown = count((x) => !x.outcome);
  const tally = [...OUTCOMES.map(([id, , , counted]) => { const n = count((x) => x.outcome === id); return n ? counted(n) : ''; }), unknown ? `${unknown} not known` : ''].filter(Boolean).join(' · ');
  const id = `security:baseline-${i}`;
  // The list's own link stands inside: a link in the line that opens the list could not be told from opening it.
  const items = list.items.map((x) => `<li>${markOf(x.outcome)}<span>${out(x.url, esc(`${x.code} ${x.name}`))}</span><span class="to">${hangsOn(d, b, x.note)}</span></li>`).join('');
  const more = `${list.reason === null ? '' : `<p class="muted">The file also says this list is not compared: ${esc(plain(list.reason))}</p>`}${https(list.url) ? `<p class="muted">${out(list.url, 'Open the list')}</p>` : ''}`;
  return `<details class="bl" data-fold-id="${id}"${ui.folds?.[id] ? ' open' : ''}><summary><strong>${esc(list.name)}</strong> <span class="muted">${esc(edition)}</span><span class="tally">${tally || 'No item of this list is in the file'}</span></summary>${items ? `<ul class="items">${items}</ul>` : ''}${more}</details>`;
}

/** The day of a time where the board runs, as "2026-03-10": the file has a day and no time, and it is written there. */
const localDay = (time) => {
  const at = new Date(time);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
};
const mergedDays = (card) => [card.pr, ...(card.otherPrs ?? [])].filter((p) => p?.state === 'MERGED' && p.mergedAt).map((p) => localDay(p.mergedAt));

/** The tickets marked sensitive with a pull request merged after the day of the comparison. */
export function changedSince(cards, compared) {
  if (!compared) return [];
  return cards.filter((c) => c.sensitive && mergedDays(c).some((d) => d > compared));
}

/** Those merged on the day itself and not after it: the board cannot know which came first. */
export function changedThatDay(cards, compared) {
  if (!compared) return [];
  return cards.filter((c) => c.sensitive && mergedDays(c).includes(compared) && !mergedDays(c).some((d) => d > compared));
}

function sinceHtml(d, compared) {
  const line = (cards, mark, said) => {
    if (!cards.length) return '';
    const keys = cards.map((c) => out(c.url, esc(c.key ?? `#${c.number}`)));
    const listed = keys.length > 1 ? `${keys.slice(0, -1).join(', ')} and ${keys.at(-1)}` : keys[0];
    const one = cards.length === 1;
    return `<p class="since">${markHtml('later', `${many(cards.length, 'change')} ${mark}`)}<span>${listed} ${one ? 'is' : 'are'} marked sensitive and ${one ? 'was' : 'were'} merged ${said(one)}</span></p>`;
  };
  const after = line(changedSince(d.cards, compared), 'since', (one) => `after ${esc(day(compared))}. The comparison does not cover ${one ? 'it' : 'them'}.`);
  const same = line(changedThatDay(d.cards, compared), 'that day', (one) => `on ${esc(day(compared))}, the day of the comparison itself. ${one ? 'It' : 'They'} may or may not be in the comparison.`);
  return after + same;
}

/** The block under the attacks. */
export function baselinesHtml(d, b, ui) {
  if (!b) return '';
  const { doc, model, gaps } = b;
  const block = (head, body) => `<section class="baselines" id="security-baselines" tabindex="-1"><header><h2>Compared with the baselines</h2>${head ? `<span class="muted">${head}</span>` : ''}</header>${body}</section>`;
  const file = doc ? out(doc.url, 'Open the comparison') : '';
  if (!doc) {
    return block('', `<div class="empty-state"><strong>Not compared yet.</strong>
      <p>Nobody has laid ${esc(d.name)} next to the baselines. That does not mean all is fine: the list above is only what was found so far.</p>
      <p class="muted">The security specialist makes the comparison as a job of its own. Ask the lead to start it.</p></div>`);
  }
  if (!model) return block('', `<p class="not-read" role="status">The comparison could not be read: docs/security-baselines.md is too large, or is not text, to show here. ${file}</p>`);
  const when = model.compared ? `Compared on ${esc(day(model.compared))}` : 'The file does not say when it was compared';
  const head = `${when}${model.by ? ` by ${esc(plain(model.by))}` : model.compared ? '; the file does not say by whom' : ''} · ${file}`;
  const problems = b.unreadLines ? `<div class="not-read" role="status"><p><strong>${many(b.unreadLines, 'line')} of the comparison could not be read.</strong> What could be read is shown below, and the counts are of that only. ${out(doc.url, 'Open the file')}</p>
    <details data-fold-id="security:baseline-problems"${ui.folds?.['security:baseline-problems'] ? ' open' : ''}><summary>Which lines</summary><ul>${model.problems.map((p) => `<li>Line ${p.line}: ${esc(p.text)}</li>`).join('')}</ul></details></div>` : '';
  const none = model.state === 'compared' ? '' : '<p class="not-read"><strong>Not compared yet.</strong> The file has no date, or no item in it was looked at. That does not mean all is fine.</p>';
  const key = `<ul class="results-key">${OUTCOMES.map(([id, , , , means]) => `<li>${markOf(id)}${means}</li>`).join('')}</ul>`;
  const where = gaps.length
    ? `<h3>Where the gaps are <span class="count">${gaps.length}</span></h3><ul class="gaps">${gaps.map((g) => gapHtml(d, b, g)).join('')}</ul>`
    : `<h3>Where the gaps are</h3><p class="none-line">${model.state === 'compared' && !b.unreadLines ? 'The file names no gap. That is not the same as safe: see what is partly covered and what was not looked at.' : 'No gap could be read. That does not mean there is none.'}</p>`;
  const lists = model.lists.map((l, i) => listHtml(d, b, l, i, ui)).join('');
  return block(head, `<p class="source-line">Where ${esc(d.name)} stands next to the lists of what usually goes wrong in a product like this. It is a check on the list above: a gap can point at a kind of attack nobody thought of. The security specialist compares and the board only shows it: no seal and no score.</p>
    ${problems}${none}${sinceHtml(d, model.compared)}${key}${where}${lists ? `<h3>Per list</h3><div class="bls">${lists}</div>` : ''}`);
}
