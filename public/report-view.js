// The parts of a report that the review and the security specialist's report have in common.
import { esc, markdown } from './markdown.js';
import { kindLabel } from './kinds.js';
import { markHtml } from './marks.js';
import { OUTCOMES, outcomeCounts, outcomeLabel, outcomeOf } from './outcomes.js';
import { ago, href, link, state } from './shared.js';

export const SEVERITY = { important: 'Important', minor: 'Minor', question: 'Question' };

/**
 * The severity of a finding as a tag, in the report and next to its tick box. A question that waits for the user has the mark `you`:
 * not `answered`, its finding not resolved, and `yours`, the user's turn on this report. Every other tag is neutral or keeps its own colour.
 */
export function severityTagHtml(x, { answered = false, yours = true } = {}) {
  if (x.severity === 'question' && x.status !== 'resolved' && !answered && yours) return markHtml('you', SEVERITY.question);
  return `<span class="tag sev sev-${esc(x.severity)}">${esc(SEVERITY[x.severity] ?? x.severity)}</span>`;
}

/** The kind of a finding as a tag, or nothing: the same in the report and next to its tick box. */
export const kindTagHtml = (x) => { const kind = kindLabel(x.kind); return kind ? ` <span class="tag kind">${esc(kind)}</span>` : ''; };

/** What the writer of a report would do with a finding: `null` for an older report. */
export const adviceOf = (x) => (['now', 'leave'].includes(x.advice?.do) ? x.advice : null);
const WHO = { f: 'the reviewer', s: 'the security specialist' };
/** "the reviewer would leave it". `key` is `f` for the review report and `s` for the security report. */
export const adviceText = (advice, key) => `${WHO[key]} would ${advice.do === 'now' ? 'do it now' : 'leave it'}`;

/** The ticket of a broad outcome: a link when the board knows it, else the words as the architect wrote them. */
function outcomeTicket(t) {
  if (t == null || t === '') return '';
  const word = String(t).trim();
  const card = state.data.cards.find((c) => (c.key && c.key.toLowerCase() === word.toLowerCase()) || (c.number != null && `#${c.number}` === word));
  return card ? ` <a href="${esc(href({ project: state.data.id, view: 'board', item: card.id }))}">${esc(word)}</a>` : ` <span class="muted">${esc(word)}</span>`;
}

/** What became of a point, in words: its label, the line the architect wrote and, for "Only here", that a point still open was not fixed. */
export function outcomeHtml(o, x) {
  const label = outcomeLabel(o?.outcome);
  if (!label) return '';
  const open = o.outcome === 'here' && x.status !== 'resolved';
  return `<p class="outcome outcome-${esc(o.outcome)}"><strong>${esc(label)}</strong>: ${esc(o.note)}${o.outcome === 'broad' ? outcomeTicket(o.ticket) : ''}${open ? ' <span class="muted">This point is not fixed.</span>' : ''}</p>`;
}

/** The file and line of a finding, its code and the text for the pull request: what the coder needs. `id` names the Copy button, so it keeps the focus. */
export function coderPartHtml(x, rep, id = '') {
  const where = x.file ? `${x.file}${x.line ? `:${x.line}` : ''}` : null;
  const blob = where && rep.headSha ? `https://github.com/${state.data.repo}/blob/${rep.headSha}/${x.file.split('/').map(encodeURIComponent).join('/')}${x.line ? `#L${Number(x.line)}` : ''}` : null;
  return `${x.code ? `<h4>The code</h4><pre><code>${esc(x.code)}</code></pre>` : ''}
    ${blob ? `<p class="where">${link(blob, where)}</p>` : ''}
    ${x.comment ? `<h4>Comment for the PR</h4><div class="comment"><p>${esc(x.comment)}</p><button type="button" class="quiet"${id ? ` id="${esc(id)}"` : ''} data-copy="${esc(x.comment)}">Copy</button></div>` : ''}`;
}

/** What the user reads of a finding. */
function readPartHtml(x, key, given, outcome) {
  const advice = adviceOf(x);
  return `<p>${esc(x.plain)}</p>
    ${x.ifLeft ? `<h4>If you leave it</h4><p>${esc(x.ifLeft)}</p>` : ''}
    ${advice ? `<h4>${esc(adviceText(advice, key).replace(/^t/, 'T'))}</h4><p>${esc(advice.because)}</p>` : ''}
    ${outcomeHtml(outcome, x)}
    ${given ? `<p class="answered"><strong>Your answer</strong>: “${esc(given.choice ?? given.own)}”</p>` : ''}
    ${x.why ? `<h4>Why it matters</h4><p>${esc(x.why)}</p>` : ''}`;
}

/** A whole finding, or with `apart` only what the user reads: the rest then stands under "Notes for the agent", and its line can keep the focus. */
export function findingHtml(x, i, rep, key = 'f', given = null, outcome = null, yours = true, apart = false) {
  const label = outcomeLabel(outcome?.outcome);
  return `<details class="finding sev-${esc(x.severity)}" data-key="${key}${i}">
    <summary${apart ? ` id="finding-${key}${i}"` : ''}>${severityTagHtml(x, { answered: Boolean(given), yours })}${kindTagHtml(x)} <span>${esc(x.title)}</span>${x.status === 'resolved' ? ' <span class="tag">Resolved</span>' : ''}${label ? ` <span class="tag outcome">${esc(label)}</span>` : ''}${given ? ' <span class="tag state-done">Answered</span>' : ''}</summary>
    ${readPartHtml(x, key, given, outcome)}
    ${apart ? '' : coderPartHtml(x, rep)}
  </details>`;
}

/** "3 open findings are under Your decision.", the line in a report for the points that are not listed again. */
export const underDecisionHtml = (n) => (n ? `<p class="muted">${n === 1 ? 'One open finding is' : `${n} open findings are`} under Your decision.</p>` : '');

/** "Security report" in a ticket's panel: one that has a report, or a sensitive ticket in a project where the security role is on. Else a report never comes, so nothing is said. */
export function securitySection(card, ago, modelName, agents, roleOn = false, above = null) {
  // In the panel of a review this line stands under "Your decision", not once more here.
  const work = above ? '' : workLineHtml(card.securityWork, 'Security specialist', ago);
  const rep = card.securityReport;
  // A report that is there but broken is said as that, on every ticket: it is not one that is still to come.
  if (card.securityUnreadable) return '<section><h3>Security report</h3><p class="notice">The security report is there but can’t be read.</p></section>';
  if (!rep && !(card.sensitive && roleOn) && !work) return '';
  if (!rep) return `<section><h3>Security report</h3>${work || '<p class="muted">The security report is still to come.</p>'}</section>`;
  const stale = !card.securityCurrent ? `<p class="notice">The PR has new commits since this report. It was written about ${esc(rep.headSha?.slice(0, 7))}.</p>` : '';
  // In the panel of a review (`above`: the numbers of the findings "Your decision" shows), the report is under Details: without those points, what the coder needs, and the sessions.
  const all = rep.findings ?? [];
  const found = all.map((x, i) => (above?.has(i) ? '' : findingHtml(x, i, rep, 's', null, outcomeOf(card.outcomes, 'security', x.title), card.column === 'review' && card.securityCurrent, Boolean(above)))).join('') || (all.length ? '' : '<p>No findings.</p>');
  const checked = !above && rep.checked?.length ? `<details class="checked" data-key="s-checked"><summary>What was checked</summary><ul>${rep.checked.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></details>` : '';
  const who = !above && card.securitySessions.length ? `<ul class="plain">${agents(card.securitySessions)}</ul>` : '';
  const from = card.securityFromSpecialist ? `<p class="muted">${esc(fromText('security specialist'))}</p>` : '';
  return `<section><h3>Security report</h3>${work}${stale}<p>${esc(rep.summary)}</p>${from}
    <p class="muted">${esc(modelName(rep.model))}, ${esc(ago(rep.createdAt))}${rep.note ? `. ${esc(rep.note)}` : ''}</p>${underDecisionHtml(above?.size ?? 0)}${found}${checked}${who}</section>`;
}

/** Where the reviewer or the security specialist is, as a mark in words: `work` is as src/found-reports.mjs gives it. '' when there is nothing to say. */
export function workHtml(work, who, ago) {
  if (!work) return '';
  if (work.state === 'working') return markHtml('making', `${who} at work, started ${ago(work.since)}`);
  return work.why ? markHtml('open', `${who} has stopped, report not taken: ${work.why}`) : markHtml('later', `${who} has stopped, no report yet`);
}

const workLineHtml = (work, who, ago) => (work ? `<p class="tags">${workHtml(work, who, ago)}</p>` : '');

/** That the board took the report from the reviewer's own folder. */
export const fromText = (who) => `This report came from the ${who}: the board took it from that session’s folder.`;

/** Under a plan on Home: what the security specialist wrote about it, or that it is still to come. */
export function planSecurityHtml(plan, d) {
  if (plan.security == null) return d.securityRole ? '<h3>Security report</h3><p class="muted">Security report still to come.</p>' : '';
  return `<h3>Security report</h3><div class="md page">${markdown(plan.security, d.repo, { levels: true })}</div>`;
}

/** Under a plan on Home, after the security report: how many points got each outcome, and the look-back the architect wrote. Nothing when there is neither. */
export function planLookbackHtml(plan, d) {
  const list = plan.outcomes ?? [];
  if (!list.length && plan.lookback == null) return '';
  // A look-back that exists but has nothing in it yet is still to come.
  const written = Boolean(plan.lookback?.trim());
  const counts = outcomeCounts(list);
  const numbers = list.length ? `<ul class="plain outcomes">${Object.keys(OUTCOMES).map((k) => `<li><strong>${esc(OUTCOMES[k])}</strong>: ${plural(counts[k], 'point')}</li>`).join('')}</ul>` : '';
  const text = !written ? '<p class="muted">The look-back follows when the plan is done.</p>' : `<div class="md page">${markdown(plan.lookback, d.repo, { levels: true })}</div>`;
  return `<h3>Look-back</h3>${numbers}${text}`;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "5 in 3 pull requests", also for none: the number is always in words, never only a bar or a colour. */
const countText = ({ points, prs }) => (points ? `${points} in ${plural(prs, 'pull request')}` : 'none');

/** How many findings the reviews had, and which kind comes back. No goal and no warning colour: it only shows what is. */
export function reviewsHtml(d) {
  const stats = d.reviewStats;
  if (!stats?.prs.length) return '<p class="muted">No reviews yet. The numbers appear here after the first review report.</p>';
  const shown = stats.prs.slice(0, 20);
  const most = Math.max(1, ...shown.map((p) => p.total));
  const prLink = (n) => {
    const card = d.cards.find((c) => c.pr?.number === n);
    const to = card ? href({ project: d.id, view: 'board', item: card.id }) : d.repo ? `https://github.com/${d.repo}/pull/${n}` : null;
    return to ? `<a href="${esc(to)}"${card ? '' : ' target="_blank" rel="noopener noreferrer"'}>PR #${n}</a>` : `PR #${n}`;
  };
  const of = (p) => [p.review !== null && `${plural(p.review, 'finding')} in the review`, p.security !== null && `${plural(p.security, 'finding')} in the security report`].filter(Boolean).join(', ');
  const rows = shown.map((p) => `<li>${prLink(p.pr)}<span class="bar" aria-hidden="true"><i style="width:${Math.round((p.total / most) * 100)}%"></i></span><span>${plural(p.total, 'finding')}<span class="muted"> (${esc(of(p))}${p.at ? `, ${esc(ago(p.at))}` : ''})</span></span></li>`).join('');
  const kinds = stats.kinds.map((k) => `<tr><th scope="row">${esc(k.kind === 'none' ? 'No kind' : kindLabel(k.kind))}</th><td>${countText(k.last)}</td><td>${countText(k.before)}</td><td>${k.comesBack ? '<span class="tag">comes back</span>' : k.stayedAway ? '<span class="muted">stayed away</span>' : ''}</td></tr>`).join('');
  return `<p class="muted">The last ${plural(Math.min(shown.length, 20), 'pull request')} with a report, the newest first. A finding counts when it is open, fixed or a question.</p>
    <ol class="stats">${rows}</ol>
    <table class="kinds"><caption>Findings per kind: the last ten pull requests, and the ten before</caption><thead><tr><th scope="col">Kind</th><th scope="col">Last ten</th><th scope="col">The ten before</th><th scope="col"><span class="visually-hidden">Note</span></th></tr></thead><tbody>${kinds}</tbody></table>
    ${stats.kinds.some((k) => k.kind === 'none') ? '<p class="muted">“No kind” are findings of older reports, from before every finding got a kind.</p>' : ''}`;
}
