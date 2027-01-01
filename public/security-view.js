// The screen Security: the attacks of the threat model in docs/security.md, the heaviest first, with what is done
// against each. Text in, text out, so a test can read the markup. It never says that something is safe when nobody
// looked: without a threat model, or in a project without the specialist, no attack gets a mark.
import { questionsFact, QUESTIONS_ID } from './baseline-questions.js';
import { baselinesFact, baselinesHtml, baselinesOf } from './baselines-view.js';
import { markdown, esc, safeUrl } from './markdown.js';
import { markHtml } from './marks.js';
import { choiceFor, inChoice, mapWithModules, partFilterHtml, partTagsHtml, WHOLE } from './parts.js';
import { requestsOnMeasure } from './request.js';
import { screenHeadHtml } from './screen-head.js';
import { measureState, parseSecurity } from './security.js';

const LEVELS = { low: 1, medium: 2, high: 3 };
const WORD = { low: 'Low', medium: 'Medium', high: 'High' };
/** Within the same height, what is open stands first. */
const RANK = { open: 0, partly: 1, covered: 2 };
const MARK = { covered: ['holds', 'Covered'], partly: ['partly', 'Partly'], open: ['open', 'Open'] };
const STATE = { built: ['holds', 'Built'], merged: ['partly', 'Merged, not seen'], building: ['making', 'Being built'], waiting: ['later', 'Not started'], closed: ['later', 'Closed, not seen'], unknown: ['later', 'Not known'], asked: ['turn', 'Asked'] };
/** The groups, in the order of the screen. An attack without a readable estimate is never put under Low. */
const BANDS = [['high', 'High'], ['unestimated', 'Not estimated'], ['medium', 'Medium'], ['low', 'Low']];

const many = (n, word, words = `${word}s`) => `${n} ${n === 1 ? word : words}`;

/** The mark of an attack. Covered only when it has measures, all are built, and no line of it went unread. */
export function attackMark(risk) {
  const built = risk.measures.filter((m) => m.state === 'built').length;
  if (!built) return 'open';
  return built === risk.measures.length && !risk.unread ? 'covered' : 'partly';
}

/** Chance times impact: 1 to 9, or null when one of the two is not there. */
export const heightOf = (risk) => (risk.chance && risk.impact ? LEVELS[risk.chance.level] * LEVELS[risk.impact.level] : null);
const bandOf = (height) => (height === null ? 'unestimated' : height >= 6 ? 'high' : height >= 3 ? 'medium' : 'low');

/** The attacks, the highest first; within the same number open, then partly, then covered, then as the file has them. */
export const inOrder = (risks) =>
  [...risks].sort((a, b) => (heightOf(b) ?? 0) - (heightOf(a) ?? 0) || RANK[attackMark(a)] - RANK[attackMark(b)]);

/** High and not fully covered: what the screen puts in front. */
export const isHot = (risk) => bandOf(heightOf(risk)) === 'high' && attackMark(risk) !== 'covered';

/** Without a readable estimate an attack may be the highest of all, unless everything against it is built. */
export const isUnrated = (risk) => heightOf(risk) === null && (risk.against !== null || attackMark(risk) !== 'covered');

/** Which parts a risk names, in the form the filter and the tags take: known parts of the map, the whole product, the rest. */
export function riskParts(risk, map) {
  const found = { parts: [], whole: false, unknown: [] };
  for (const name of risk.parts) {
    const part = map.parts.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (name.toLowerCase() === WHOLE.toLowerCase()) found.whole = true;
    else if (!part) found.unknown.push(name);
    else if (!found.parts.includes(part.name)) found.parts.push(part.name);
  }
  return found;
}

/**
 * How the file can be read for this project. 'written': the specialist does not work here (off, or the repository is not
 * private), so the risks are shown as written. 'none': there is no threat model yet. 'model': there is one.
 * 'unread': the file is too large, or not text.
 */
export function securityOf(d, doc = d.docs?.find((t) => t.id === 'security')?.docs[0]) {
  if (!doc) return null;
  if (doc.text == null) return { doc, mode: 'unread', model: null };
  const about = mapWithModules(d.map?.text);
  const model = parseSecurity(doc.text, about ? { parts: about.map.parts.map((p) => p.name) } : {});
  // A risk in the form of before has its own text after "Against it:"; any other one is part of a threat model.
  const made = Boolean(model.updated) || model.risks.some((r) => r.against === null);
  const mode = !(d.securityRole && d.privateRepo) ? 'written' : made ? 'model' : 'none';
  return { doc, mode, model, about };
}

const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const out = (url, text) => (safeUrl(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text);
const inline = (text, d, base) => markdown(text, d.repo, { base }).replace(/^<p>|<\/p>\s*$/g, '');
const ticketLink = (card, number) => out(card?.url, esc(card?.key ?? `#${number}`));

/** What the board knows of each measure of a risk: its state, and whether the user asked for a ticket. */
function measuresOf(d, risk) {
  return risk.measures.map((m) => {
    const { state, card } = measureState(m, d.cards);
    const asked = state === 'waiting' && m.state === null ? requestsOnMeasure(d.requests, risk.number, m.text) : null;
    return { ...m, at: asked?.running ? 'asked' : state, card, asked };
  });
}

/** The line under the mark: how many measures are built, and what the others wait for. */
function summaryLine(mark, risk, measures) {
  const said = [];
  if (!measures.length) said.push('Nothing against it yet. No measure named.');
  else {
    const n = (state) => measures.filter((m) => m.at === state);
    const loose = measures.filter((m) => m.at === 'waiting' && m.state === null);
    if (mark === 'open' && loose.length === measures.length) said.push(`Nothing against it yet. ${many(measures.length, 'measure')} named, no ticket.`);
    else {
      said.push(`${n('built').length} of ${measures.length} built`);
      if (n('merged').length) said.push(`${n('merged').length} merged, not seen yet`);
      for (const m of n('building')) said.push(`${m.card.key ?? `#${m.ticket}`} being built`);
      for (const m of measures.filter((x) => x.at === 'waiting' && x.state === 'ticket')) said.push(`${m.card.key ?? `#${m.ticket}`} ${m.card.dropped ? 'dropped' : 'not started'}`);
      if (n('closed').length) said.push(`${n('closed').length} closed, not seen`);
      for (const m of n('unknown').filter((x) => !x.odd)) said.push(`#${m.ticket} not known`);
      const odd = measures.filter((x) => x.odd).length;
      if (odd) said.push(`${odd} with a state the board could not read`);
      if (n('asked').length) said.push(`${n('asked').length} asked`);
      if (loose.length) said.push(`${loose.length} not started, no ticket yet`);
    }
  }
  if (risk.unread) said.push(`${many(risk.unread, 'line')} of this attack could not be read`);
  return said.join(' · ');
}

function proofHtml(d, doc, m, updated) {
  const link = m.ticket ? ticketLink(m.card, m.ticket) : '';
  const proof = m.proof ? inline(m.proof, d, doc.url) : '';
  // Before it is built a proof is what will show it, or the decision it rests on. One that only names the ticket says nothing more.
  const ahead = proof && !/^(ticket\s*)?#\d+\.?$|^\[ticket #\d+\](\([^)]*\))?\.?$/i.test(m.proof) ? ` To be proven by: ${proof}` : '';
  if (m.at === 'built') return `${proof ? `Proof: ${proof} · ` : 'No proof named · '}seen on ${esc(day(m.seen))}`;
  if (m.at === 'merged') {
    const at = [m.card.pr, ...(m.card.otherPrs ?? [])].find((p) => p?.state === 'MERGED')?.mergedAt?.slice(0, 10);
    const merged = at ? `was merged on ${day(at)}${updated && at > updated ? ', after the last update' : ''}` : 'was merged';
    return `${link} ${esc(merged)}. The specialist has not seen it in the code yet.${ahead}`;
  }
  if (m.at === 'closed') return `${link} is closed, and the board sees no merged pull request for it. The specialist has not seen it in the code.${ahead}`;
  if (m.at === 'building') return `${link}, ${{ building: 'with a coder', prereview: 'with the reviewer', review: 'waiting for your review' }[m.card.column]}.${ahead}`;
  if (m.at === 'unknown') return `${m.odd ? 'The board could not read its state.' : `${link} is not a ticket the board has, so it does not know where this stands.`}${ahead}`;
  if (m.at === 'asked') {
    const r = m.asked.running;
    const held = r.issue ? `${out(r.issue.url, `Issue #${esc(r.issue.number)}`)} holds your request. ` : '';
    return `${held}${r.state === 'pr' ? `${out(r.pr?.url, `PR #${esc(r.pr?.number)}`)} waits for you.` : 'The lead writes the ticket and shows it to you before it is placed.'}${ahead}`;
  }
  return `${m.ticket ? `${link} ${m.card?.dropped ? 'was dropped, so nothing is being built' : 'is ready, not started'}.` : 'No ticket yet.'}${ahead}`;
}

function measureHtml(d, doc, risk, m, i, ui) {
  const id = `measure-${risk.number}-${i}`;
  const mine = ui.req?.kind === 'ticket' && ui.req.risk === String(risk.number) && ui.req.measure === m.text ? ui.req : null;
  const button = m.at === 'waiting' && m.state === null && risk.number !== null
    ? ` <button type="button" class="quiet small" data-req="ticket" data-tab="security" data-risk="${risk.number}" data-measure="${esc(m.text)}" data-version="${esc(doc.version)}" data-focus="${id}" aria-label="Make ticket: ${esc(m.text)}"${ui.req?.busy ? ' disabled' : ''}>Make ticket</button>`
    : '';
  const closed = m.asked?.closed ? ' <span>The pull request for your last request was closed without merging.</span>' : '';
  const error = mine?.error ? `<span class="notice" role="alert">${esc(mine.error)}</span>` : '';
  return `<li id="${id}" tabindex="-1">${markHtml(...STATE[m.at])}<span>${inline(m.text, d, doc.url)} <span class="proof">${proofHtml(d, doc, m, ui.updated)}${button}${closed}</span>${error}</span></li>`;
}

const pips = (n) => `<span class="pips${n ? '' : ' none'}" aria-hidden="true">${[1, 2, 3].map((i) => (i <= n ? '<i class="on"></i>' : '<i></i>')).join('')}</span>`;
const levelHtml = (name, estimate) => `<span class="lvl"><span class="lbl">${name}</span>${pips(estimate ? LEVELS[estimate.level] : 0)}<b${estimate ? '' : ' class="muted"'}>${estimate ? WORD[estimate.level] : 'Not estimated'}</b></span>`;
const whoHtml = (r) => [r.who && `<b>Who</b> ${esc(r.who)}`, r.wants && `<b>Wants</b> ${esc(r.wants)}`].filter(Boolean).join(' · ');

/** One attack as a card that opens. `mode` 'model' gives it a mark; otherwise it shows the file and nothing of its own. */
function attackHtml(d, doc, r, mode, ui, found) {
  const id = `security:${r.number ?? `line-${r.line}`}`;
  const anchor = `risk-${r.number ?? `line-${r.line}`}`;
  const tags = found && (found.parts.length || found.whole || found.unknown.length) ? `<span class="tags">${partTagsHtml(found)}</span>` : '';
  const estimated = r.chance || r.impact;
  const measures = mode === 'model' && r.against === null ? measuresOf(d, r) : [];
  const mark = mode === 'model' && r.against === null ? attackMark(r) : null;
  const level = mode === 'written' && !estimated ? '' : `<span class="a-level">${levelHtml('Chance', r.chance)}${levelHtml('Impact', r.impact)}</span>`;
  const state = mark
    ? `<span class="a-state">${markHtml(...MARK[mark])}<span>${esc(summaryLine(mark, r, measures))}</span></span>`
    : `<span class="a-state"><span class="muted">${r.against !== null ? 'The text is the file’s own. The board does not know what is built against it.' : 'As the file has it. The board gives no mark here.'}</span></span>`;
  const why = [['Chance', r.chance], ['Impact', r.impact]].filter(([, e]) => e).map(([name, e]) => `<b>${name} ${e.level}:</b> ${inline(e.reason, d, doc.url)}`).join(' ');
  const more = [];
  if (found && found.parts.length + (found.whole ? 1 : 0) > 2) more.push(`<div><h4>Parts</h4><p>${partTagsHtml(found, { all: true })}</p></div>`);
  if (why) more.push(`<div><h4>Why this estimate</h4><p>${why}</p><p class="muted">Estimated by the security specialist${r.estimated ? ` on ${esc(day(r.estimated))}` : ''}. Not a measurement.</p></div>`);
  if (mark) {
    const list = measures.map((m, i) => measureHtml(d, doc, r, m, i, ui)).join('');
    more.push(`<div><h4>What is done against it</h4>${list ? `<ul class="measures">${list}</ul>` : '<p>No measure is named.</p>'}${measures.some((m) => m.at === 'waiting' && m.state === null) ? '<p class="muted">A ticket comes only after your yes, as with other points. Your request itself becomes an issue in the private repository at once.</p>' : ''}</div>`);
  } else if (r.against !== null) more.push(`<div><h4>What the file says is done</h4><p>${r.against ? inline(r.against, d, doc.url) : 'The file does not say.'}</p></div>`);
  else if (r.measures.length) {
    const said = (m) => (m.state === 'built' ? `built, seen ${day(m.seen)}` : m.state === 'ticket' ? `ticket #${m.ticket}` : m.odd ? 'state not read' : 'no state');
    more.push(`<div><h4>What the file says is done</h4><ul>${r.measures.map((m) => `<li>${inline(m.text, d, doc.url)} <span class="muted">(${esc(said(m))}${m.proof ? '; proof: ' : ''}${m.proof ? inline(m.proof, d, doc.url) : ''})</span></li>`).join('')}</ul></div>`);
  }
  const who = r.against !== null ? '' : whoHtml(r);
  const open = ui.folds?.[id] ? ' open' : '';
  return `<details class="attack${mark && isHot(r) ? ' hot' : ''}" data-fold-id="${esc(id)}"${open}><summary id="${anchor}">
    <span class="a-what">${r.number === null ? '' : `<span class="ref">Risk ${r.number}</span>`}<strong>${esc(r.title)}</strong>${who ? `<span class="who">${who}</span>` : ''}${tags}</span>
    ${level}${state}<span class="chev" aria-hidden="true"></span></summary>
    ${more.length ? `<div class="a-more">${more.join('')}</div>` : ''}</details>`;
}

/** The open questions as the file has them: one per list item at the left margin. */
export const openCount = (text) => String(text ?? '').split(/\r?\n/).filter((l) => /^([-*+]|\d+[.)])\s+\S/.test(l)).length;

const fact = (cls, head, text) => `<li${cls ? ` class="${cls}"` : ''}><b>${head}</b><span>${text}</span></li>`;
const goto = (id, text) => `<button type="button" class="link-like" data-goto="${id}">${text}</button>`;

/** The box that says how many questions about the baselines wait for you. */
const asked = (baselines) => {
  const said = questionsFact(baselines);
  return said ? fact('asks', said[0], `${said[1]}${goto(QUESTIONS_ID, 'below the attacks')}`) : '';
};

/** The row of counts. They are of the whole list, whatever the filter shows. `unread`: lines of the file were not read. */
function factsHtml(d, risks, questions, unread, baselines) {
  const marks = risks.filter((r) => r.against === null).map((r) => [r, attackMark(r)]);
  const hot = marks.filter(([r]) => isHot(r));
  const of = (list, mark) => list.filter(([, m]) => m === mark).length;
  const measures = risks.flatMap((r) => measuresOf(d, r));
  const at = (state) => measures.filter((m) => m.at === state).length;
  const notStarted = at('waiting') + at('asked');
  const stands = [
    `${at('built')} built`,
    at('merged') && `${at('merged')} merged and not seen yet`,
    at('building') && `${at('building')} being built`,
    notStarted && `${notStarted} not started`,
    at('closed') && `${at('closed')} closed without a merge, not seen`,
    at('unknown') && `${at('unknown')} not known`,
  ].filter(Boolean).join(', ');
  const other = risks.length - marks.length;
  // "0 high" alone would sound safe about what nobody rated, so what has no estimate is always said with it.
  const unrated = risks.filter(isUnrated).length;
  const [first, ...rest] = [
    hot.length ? `${hot.length} high, not fully covered` : unrated ? `${unrated} not estimated, may be high` : '0 high, not fully covered',
    hot.length ? `${of(hot, 'open')} open, ${of(hot, 'partly')} partly.` : unrated ? 'No other attack is high and not fully covered.' : 'Of the attacks in this list.',
    hot.length && unrated ? `${unrated} not estimated, so ${unrated === 1 ? 'it' : 'they'} may be high.` : '',
    unread ? 'Some lines of the file could not be read.' : '',
  ];
  return `<ul class="facts">
    ${fact(hot.length ? 'hot' : unrated || unread ? 'unknown' : '', first, rest.filter(Boolean).join(' '))}
    ${fact('', many(risks.length, 'attack'), `${of(marks, 'covered')} covered, ${of(marks, 'partly')} partly, ${of(marks, 'open')} open${other ? `, ${other} without a mark` : ''}`)}
    ${fact('', many(measures.length, 'measure'), measures.length ? stands : 'None named.')}
    ${baselinesFact(baselines)}
    ${questions ? fact('asks', many(questions, 'open question'), `for you, ${goto('security-open', 'at the bottom of this screen')}`) : ''}${asked(baselines)}
  </ul>`;
}

/** What "High, not fully covered" keeps: also what has no estimate, because it may be high. */
const mayBeHot = (r) => (r.against === null && isHot(r)) || isUnrated(r);

/** The bar: the part filter (only with modules on the map) and "All" next to "High, not fully covered". */
function barHtml(model, about, found, chosen, show) {
  const hot = model.risks.filter(mayBeHot).length;
  const button = (id, name, n) => `<button type="button" id="show-risks-${id}" data-security-show="${id}" aria-pressed="${show === id}">${name} <span class="count">${n}</span></button>`;
  return `<div class="a-bar"><div class="bar-left">${about ? partFilterHtml([...found.values()], about.modules, chosen) : ''}<div class="seg" role="group" aria-label="Show">${button('all', 'All', model.risks.length)}${button('high', 'High, not fully covered', hot)}</div></div>
    <p class="muted">In order of chance × impact. Within the same height, what is open stands first.</p></div>`;
}

/** The attacks of a threat model, narrowed by the filters and in three groups. */
function listHtml(d, r, sec, ui) {
  const { doc, model, about } = sec;
  const found = new Map(model.risks.map((x) => [x, about ? riskParts(x, about.map) : null]));
  const chosen = about ? choiceFor(ui.part, about.modules) : '';
  const show = ui.show === 'high' ? 'high' : 'all';
  const narrowed = model.risks.filter((x) => !about || inChoice(found.get(x), chosen, about.modules));
  const shown = narrowed.filter((x) => show === 'all' || mayBeHot(x));
  const all = `<button type="button" class="quiet" id="show-risks-everything" data-part-show="" data-security-show="all" data-then="show-risks-all">Show all ${many(model.risks.length, 'attack')}</button>`;
  const ordered = inOrder(shown);
  const bands = BANDS.map(([id, name]) => {
    const list = ordered.filter((x) => bandOf(heightOf(x)) === id);
    if (!list.length) return '';
    const open = list.filter((x) => x.against !== null || attackMark(x) !== 'covered').length;
    const note = open ? `${open} not fully covered` : list.length === 1 ? 'covered' : 'all covered';
    return `<section class="a-band"><h2>${name} <span class="count">${list.length}</span> <span class="muted">${note}</span></h2>${list.map((x) => attackHtml(d, doc, x, 'model', ui, found.get(x))).join('')}</section>`;
  }).join('');
  let none = '';
  if (!shown.length) {
    const name = chosen.startsWith('m:') ? chosen.slice(2) : { whole: WHOLE, other: 'Other parts', none: 'No part yet' }[chosen];
    none = chosen && !narrowed.length
      ? `<p class="none-line">No attack names ${esc(name)}. That is not the same as safe: the threat model has nothing that names it. ${all}</p>`
      : `<p class="none-line">No attack in this view is high and not fully covered. ${all}</p>`;
  } else if (chosen || show === 'high') {
    const unrated = show === 'high' ? shown.filter(isUnrated).length : 0;
    const whole = chosen.startsWith('m:') ? model.risks.filter((x) => found.get(x)?.whole && !narrowed.includes(x)).length : 0;
    none = `<p class="muted part-on">Showing ${shown.length} of ${many(model.risks.length, 'attack')}.${whole ? ` ${whole} more ${whole === 1 ? 'holds' : 'hold'} for the whole product.` : ''}${unrated ? ` ${unrated} ${unrated === 1 ? 'is' : 'are'} not estimated and kept here, because ${unrated === 1 ? 'it' : 'they'} may be high.` : ''} ${all}</p>`;
  }
  return `${barHtml(model, about, found, chosen, show)}<div class="attacks">${bands}${none}</div>`;
}

/** What the board could not read, so that nothing is left out without a word. */
function problemsHtml(d, doc, problems) {
  if (!problems.length) return '';
  return `<div class="not-read" role="status"><p><strong>${many(problems.length, 'line')} of docs/security.md could not be read.</strong> What could be read is shown here. ${out(doc.url, 'Open the file')}</p>
    <details data-fold-id="security:problems"><summary>Which lines</summary><ul>${problems.map((p) => `<li>Line ${p.line}: ${esc(p.text)}</li>`).join('')}</ul></details></div>`;
}

const fold = (d, doc, id, title, text, ui) => (text ? `<details class="doc a-doc" data-fold-id="security:${id}"${ui.folds?.[`security:${id}`] ? ' open' : ''}><summary>${title}</summary><div class="md">${markdown(text, d.repo, { levels: true, base: doc.url })}</div></details>` : '');

/** `ui`: what the page lends: folds, part (the part filter), show ('all' or 'high'), req (the request being sent). */
export function securityHtml(d, r, ui, file) {
  const sec = securityOf(d, file);
  if (!sec) return '';
  const { doc, mode, model } = sec;
  const name = esc(d.name);
  const head = mode === 'model'
    ? `<header class="screen-head"><h1>Security</h1><p>Each row is one attack someone could try on ${name}, thought up by the security specialist from the specs, with what is done against it. What has the highest chance and impact stands first; the agents build against this list.</p></header>`
    : screenHeadHtml('security', d);
  const whole = out(doc.url, 'Open the whole file');
  // Without a risk file that can be read the numbers of the risks are not known, so none is checked against it.
  const baselines = baselinesOf(d, mode === 'unread' ? null : model.risks, ui.now);
  const compared = baselinesHtml(d, baselines, ui);
  if (mode === 'unread') return `<div class="docs docs-security">${head}<p class="not-read" role="status">Security could not be read: docs/security.md is too large, or is not text, to show here. ${whole}</p>${compared}</div>`;

  const { sections } = model;
  const questions = openCount(sections.open);
  const folds = `${sections.open ? `<section class="a-open" id="security-open" tabindex="-1"><h2>Open questions${questions ? ` <span class="count">${questions}</span>` : ''}</h2><div class="md">${markdown(sections.open, d.repo, { levels: true, base: doc.url })}</div></section>` : ''}
    ${fold(d, doc, 'how', 'How the security works: the full text, for the agents', sections.how, ui)}
    ${fold(d, doc, 'data', 'Sensitive data: what we keep, and where', sections.data, ui)}`;
  const problems = problemsHtml(d, doc, model.problems);
  // A file the board reads no risk from is never shown as one without risks.
  const nothing = model.risks.length ? '' : `<p class="none-line">The board read no risk in docs/security.md. That does not mean there is nothing to attack. ${whole}</p>`;
  const parts = sec.about ? new Map(model.risks.map((x) => [x, riskParts(x, sec.about.map)])) : null;
  const asWritten = () => `<div class="attacks">${model.risks.map((x) => attackHtml(d, doc, x, mode, ui, parts?.get(x))).join('')}</div>`;

  if (mode === 'written') {
    return `<div class="docs docs-security">${head}<p class="none-line">A threat model is only made for a project with a private repository and the security specialist on. These are the risks as docs/security.md has them. ${whole}</p>${problems}${nothing}${asWritten()}${folds}</div>`;
  }
  if (mode === 'none') {
    const n = model.risks.length;
    return `<div class="docs docs-security">${head}
      <ul class="facts">${fact('unknown', 'No threat model', 'Chance and impact are not estimated.')}${n ? fact('', many(n, 'risk'), 'as docs/security.md lists them today') : ''}${baselinesFact(baselines)}${questions ? fact('asks', many(questions, 'open question'), `for you, ${goto('security-open', 'at the bottom of this screen')}`) : ''}${asked(baselines)}</ul>
      <div class="empty-state"><strong>No threat model yet.</strong>
        <p>Nobody has worked out how ${name} could be attacked, so the board cannot say what is high. That does not mean there is nothing to attack.${n ? ` Below ${n === 1 ? 'is the risk' : `are the ${n} risks`} that docs/security.md lists today, in the order of the file.` : ''}</p>
        <p class="muted">The security specialist makes the threat model as a job of its own, from the specs, the map, the decisions and the code. Ask the lead to start it. ${whole}</p></div>
      ${problems}${nothing}${asWritten()}${compared}${folds}</div>`;
  }
  const updated = model.updated ? `The threat model was last updated on <strong>${esc(day(model.updated.date))}</strong>, because ${esc(model.updated.reason)}.` : 'The file does not say when the threat model was last updated, or why.';
  const source = `<p class="source-line">The list is the top of <strong>docs/security.md</strong>, the file the agents read. ${updated} Chance and impact are the specialist’s estimate, not a measurement. ${whole}</p>`;
  return `<div class="docs docs-security">${head}${source}${problems}${nothing}
    ${model.risks.length ? `${factsHtml(d, model.risks, questions, model.problems.length > 0, baselines)}${listHtml(d, r, sec, { ...ui, updated: model.updated?.date })}` : ''}
    ${compared}${folds}</div>`;
}

/** The block "Risks" on the page of a module: one row per attack that names it. Gives '' and 0 when none does. */
export function partRisks(d, r, part, ui) {
  const sec = securityOf(d);
  if (!sec?.about || !sec.model) return { n: 0, html: '' };
  const mine = sec.model.risks.filter((x) => riskParts(x, sec.about.map).parts.includes(part.name));
  const at = esc(ui.href({ project: r.project, view: 'security' }));
  const choose = `data-part-choose="m:${esc(part.name)}" data-security-show="all"`;
  const rows = (sec.mode === 'model' ? inOrder(mine) : mine).map((x) => {
    const anchor = `risk-${x.number ?? `line-${x.line}`}`;
    const mark = sec.mode === 'model' && x.against === null ? markHtml(...MARK[attackMark(x)]) : markHtml('later', 'No mark');
    return `<li>${mark}<a href="${at}" ${choose} data-want-spot="${anchor}">${x.number === null ? '' : `Risk ${x.number}: `}${esc(x.title)}</a></li>`;
  }).join('');
  const note = sec.mode === 'none' ? '<p class="muted">No threat model yet, so the board cannot say what is done against these.</p>' : '';
  return { n: mine.length, html: `${note}<ul class="a-rows">${rows}</ul><p class="muted"><a href="${at}" ${choose}>All on Security →</a></p>` };
}
