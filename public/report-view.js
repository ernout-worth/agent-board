// The parts of a report that the review and the security specialist's report have in common.
import { esc, markdown } from './markdown.js';
import { kindLabel } from './kinds.js';
import { link, state } from './shared.js';

export const SEVERITY = { important: 'Important', minor: 'Minor', question: 'Question' };

/** A finding of one report. `rep` is the report it is in; `key` keeps the open state apart from the other report's. `given` is the user's answer to a question. */
export function findingHtml(x, i, rep, key = 'f', given = null) {
  const kind = kindLabel(x.kind);
  const where = x.file ? `${x.file}${x.line ? `:${x.line}` : ''}` : null;
  const blob = where && rep.headSha ? `https://github.com/${state.data.repo}/blob/${rep.headSha}/${x.file.split('/').map(encodeURIComponent).join('/')}${x.line ? `#L${Number(x.line)}` : ''}` : null;
  return `<details class="finding sev-${esc(x.severity)}" data-key="${key}${i}">
    <summary><span class="tag sev">${esc(SEVERITY[x.severity] ?? x.severity)}</span>${kind ? ` <span class="tag kind">${esc(kind)}</span>` : ''} <span>${esc(x.title)}</span>${x.status === 'resolved' ? ' <span class="tag">Resolved</span>' : ''}${given ? ' <span class="tag state-done">Answered</span>' : ''}</summary>
    <p>${esc(x.plain)}</p>
    ${given ? `<p class="answered"><strong>Your answer</strong>: “${esc(given.choice ?? given.own)}”</p>` : ''}
    ${x.why ? `<h4>Why it matters</h4><p>${esc(x.why)}</p>` : ''}
    ${x.code ? `<h4>The code</h4><pre><code>${esc(x.code)}</code></pre>` : ''}
    ${blob ? `<p class="where">${link(blob, where)}</p>` : ''}
    ${x.comment ? `<h4>Comment for the PR</h4><div class="comment"><p>${esc(x.comment)}</p><button type="button" class="quiet" data-copy="${esc(x.comment)}">Copy</button></div>` : ''}
  </details>`;
}

/** "Security report" in a ticket's panel: one that has a report, or a sensitive ticket in a project where the security role is on. Else a report never comes, so nothing is said. */
export function securitySection(card, ago, modelName, agents, roleOn = false) {
  const rep = card.securityReport;
  if (!rep && !(card.sensitive && roleOn)) return '';
  if (!rep) return '<section><h3>Security report</h3><p class="muted">The security report is still to come.</p></section>';
  const stale = !card.securityCurrent ? `<p class="notice">The PR has new commits since this report. It was written about ${esc(rep.headSha?.slice(0, 7))}.</p>` : '';
  const found = (rep.findings ?? []).map((x, i) => findingHtml(x, i, rep, 's')).join('') || '<p>No findings.</p>';
  const checked = rep.checked?.length ? `<details class="checked" data-key="s-checked"><summary>What was checked</summary><ul>${rep.checked.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></details>` : '';
  const who = card.securitySessions.length ? `<ul class="plain">${agents(card.securitySessions)}</ul>` : '';
  return `<section><h3>Security report</h3>${stale}<p>${esc(rep.summary)}</p>
    <p class="muted">${esc(modelName(rep.model))}, ${esc(ago(rep.createdAt))}${rep.note ? `. ${esc(rep.note)}` : ''}</p>${found}${checked}${who}</section>`;
}

/** Under a plan on Home: what the security specialist wrote about it, or that it is still to come. */
export function planSecurityHtml(plan, d) {
  if (plan.security == null) return d.securityRole ? '<h3>Security report</h3><p class="muted">Security report still to come.</p>' : '';
  return `<h3>Security report</h3><div class="md page">${markdown(plan.security, d.repo, { levels: true })}</div>`;
}
