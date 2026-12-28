// The tab Feedback: the reports from the project's app in columns, the ideas by epic, and one of them open.
import { esc, markdown } from './markdown.js';

const tags = (x) => [x.kind, x.level, x.env].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join('');

const MAX_REASON = 300;

/** A report with the rejected label that GitHub has not closed yet: its rejection stopped halfway. */
export const unfinished = (x) => x.column === 'rejected' && !x.closedAt;

const MAX_IDEA = 2000;

/** `f`: { columns, rejected, items }. `ticketColumns`: board column titles by id. `ui`: href(route), ic(name), fb: { rejecting, reason, error, busy }, idea: { text, error, notice, busy }. */
export function feedbackHtml(d, r, f, item, ticketColumns, ui) {
  if (!f) return `<div class="docs"><p class="empty">This project has no reports or ideas.</p></div>`;
  const open = item && (f.items.find((x) => String(x.number) === item) ?? (f.ideas ?? []).flatMap((g) => g.items).find((x) => String(x.number) === item));
  if (open) return openHtml(d, r, open, ticketColumns, ui);
  const fb = ui.fb ?? {};
  const accepted = f.items.filter((x) => x.column === 'accepted');
  const btn = (act, x, label, extra = '') => `<button type="button" class="${act === 'accept' || act === 'ticket' ? '' : 'quiet'}" data-fb="${act}" data-n="${x.number}"${fb.busy ? ' disabled' : ''}${extra}>${label}</button>`;
  const move = (x, dir) => {
    const at = accepted.indexOf(x);
    const off = fb.busy || (dir === 'up' ? at === 0 : at === accepted.length - 1);
    return `<button type="button" class="quiet" data-fb="${dir}" data-n="${x.number}"${off ? ' disabled' : ''} aria-label="Move ${dir === 'up' ? 'up' : 'down'}: ${esc(x.name)}">${dir === 'up' ? '↑' : '↓'}</button>`;
  };
  const actions = (x) => {
    if (x.column === 'new') return `${btn('accept', x, 'Accept')}${btn('reject', x, 'Reject')}`;
    // A rejection that stopped halfway has its label but is still open: it can be rejected again, to finish it.
    if (unfinished(x)) return btn('reject', x, 'Reject it again');
    if (x.column === 'accepted') return `${move(x, 'up')}${move(x, 'down')}${btn('ticket', x, 'Make ticket')}${btn('reject', x, 'Reject')}`;
    return '';
  };
  const form = (x) => fb.rejecting !== x.number ? '' : `<form class="fb-reject" data-fb-form="${x.number}">
      <label for="fb-reason">Why do you reject it?</label>
      <input id="fb-reason" name="reason" maxlength="${MAX_REASON}" value="${esc(fb.reason ?? '')}" autocomplete="off" required>
      <p class="hint">This goes on the issue on GitHub, so write no names.</p>
      ${fb.error ? `<p class="notice" role="alert">${esc(fb.error)}</p>` : ''}
      <div class="fb-actions"><button type="submit"${fb.busy ? ' disabled' : ''}>Reject it</button><button type="button" class="quiet" data-fb="cancel">Cancel</button></div></form>`;
  const card = (x) => `<li class="fb-item" data-n="${x.number}"${x.column === 'accepted' ? ' draggable="true"' : ''}><a class="card" href="${esc(ui.href({ project: r.project, view: 'feedback', item: String(x.number) }))}">
    <span class="name">${esc(x.name)}</span>
    <span class="tags">${tags(x)}${x.ticket ? `<span class="tag">Ticket: ${esc(ticketColumns[x.ticket.column] ?? x.ticket.column)}</span>` : ''}</span></a>
    ${actions(x) ? `<div class="fb-actions">${actions(x)}</div>` : ''}${form(x)}</li>`;
  const of = (id) => f.items.filter((x) => x.column === id);
  const cols = f.columns.map((c) => `<section class="fb-col" aria-label="${esc(c.title)}"><h2>${esc(c.title)} <span class="count">${of(c.id).length}</span></h2><p class="hint">${esc(c.hint)}</p><ul class="cards"${c.id === 'accepted' ? ' data-fb-list' : ''}>${of(c.id).map(card).join('')}</ul></section>`);
  const no = of(f.rejected.id);
  const half = no.filter(unfinished);
  const idea = (x) => `<li class="idea-item"><a class="card" href="${esc(ui.href({ project: r.project, view: 'feedback', item: String(x.number) }))}"><span class="name">${esc(x.name)}</span></a>
    <div class="fb-actions">${ideaTicketButton(x, fb)}</div></li>`;
  const groups = (f.ideas ?? []).map((g) => `<h3>${g.epic ? `${esc(g.epic.name)} <span class="muted">#${g.epic.number}</span>` : 'No epic'}</h3><ul class="cards">${g.items.map(idea).join('')}</ul>`);
  const ideaCount = (f.ideas ?? []).reduce((n, g) => n + g.items.length, 0);
  const typed = ui.idea ?? {};
  const ideaForm = `<form class="idea-form" data-idea-form>
      <label for="idea-text">New idea</label>
      <textarea id="idea-text" name="text" rows="3" maxlength="${MAX_IDEA}" aria-describedby="idea-hint">${esc(typed.text ?? '')}</textarea>
      <p class="hint" id="idea-hint">This goes to GitHub, as an issue in this project's private repository. Write no names.</p>
      ${typed.notice ? `<p class="notice">${esc(typed.notice)}</p>` : ''}
      ${typed.error ? `<p class="notice" role="alert">${esc(typed.error)}</p>` : ''}
      <div class="fb-actions"><button type="submit"${typed.busy ? ' disabled' : ''}>Add idea</button></div></form>`;
  const ideas = `<section class="fb-ideas" aria-label="Ideas"><h2>Ideas <span class="count">${ideaCount}</span></h2><p class="hint">Your own ideas, by epic</p>${ideaForm}${groups.join('') || '<p class="muted">No ideas yet.</p>'}</section>`;
  const reports = f.items.length ? `<div class="fb-cols">${cols.join('')}</div>` : '<p class="muted">No reports from the app yet.</p>';
  const halfway = half.length ? `<section class="fb-halfway" aria-label="Rejection not finished"><h2>Rejection not finished <span class="count">${half.length}</span></h2><p class="hint">GitHub stopped halfway. Reject it again to finish.</p><ul class="cards">${half.map(card).join('')}</ul></section>` : '';
  return `<div class="feedback">${fb.notice ? `<p class="notice" role="alert">${esc(fb.notice)}</p>` : ''}${halfway}${reports}
    ${ideas}
    ${f.items.length ? `<details class="fb-rejected"><summary>${esc(f.rejected.title)} <span class="count">${no.length - half.length}</span></summary>${no.length - half.length ? `<ul class="cards">${no.filter((x) => !unfinished(x)).map(card).join('')}</ul>` : '<p class="muted">Nothing was rejected.</p>'}</details>` : ''}</div>`;
}

/** One click, no second question, like Make ticket on a report. */
const ideaTicketButton = (x, fb) => `<button type="button" data-idea-ticket data-n="${x.number}"${fb.busy ? ' disabled' : ''}>Make ticket</button>`;

function openHtml(d, r, x, ticketColumns, ui) {
  const fb = ui.fb ?? {};
  return `<div class="docs">${'epic' in x && fb.notice ? `<p class="notice" role="alert">${esc(fb.notice)}</p>` : ''}<a class="m-back" href="${esc(ui.href({ project: r.project, view: 'feedback' }))}">${ui.ic('back')}Back to Feedback</a>
    <h1>${esc(x.name)}</h1>
    <p class="docs-meta"><span class="tags">${tags(x)}</span> <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Open issue #${x.number} on GitHub</a></p>
    ${'epic' in x ? `<p class="docs-meta">Epic: ${x.epic ? `<a href="${esc(x.epic.url)}" target="_blank" rel="noopener noreferrer">${esc(x.epic.name)} (#${x.epic.number})</a>` : 'No epic'}</p>` : ''}
    ${'epic' in x ? `<div class="fb-actions">${ideaTicketButton(x, fb)}</div>` : ''}
    <div class="md page">${markdown(x.body, d.repo)}</div></div>`;
}
