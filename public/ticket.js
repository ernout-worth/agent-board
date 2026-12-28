// The panel of a ticket: the pull request, the review report, and Your decision with its buttons.
import { aboutHtml } from './about.js';
import { answerParams, briefHtml, justAnswered } from './brief-view.js';
import { MERGED_HERE, approveButton, bundleOf, conflictPickHtml, conflictUnknownHtml, explainHtml, goesAlongText, justMerged, openMarksHtml, openNoteHtml, reasonHtml, reviewQuestions, securityOlderHtml, securityPicksHtml, staysOpenText, ticketsText, verdictHtml, verdictOf, waitsLineHtml } from './decision.js';
import { markHtml } from './marks.js';
import { esc, markdown } from './markdown.js';
import { focusNextRow, rowPlace, sayMerged } from './merged.js';
import { outcomeOf } from './outcomes.js';
import { questionsHtml } from './questions.js';
import { afterText, answerOf, conflictBase, conflictTitle, conventionsOf, hasOptions, placeOf, securityPicksOf } from './review.js';
import { findingHtml, fromText, securitySection, severityTagHtml, workHtml } from './report-view.js';
import { $, ago, checksTag, conflictTag, href, link, load, loadOverview, modelName, refOf, render, route, state } from './shared.js';

/** The verdict: it stays right above "Your decision". */
function summaryHtml(card) {
  const rep = card.report;
  const work = card.reviewerWork && ['prereview', 'review'].includes(card.column) ? `<p class="tags">${workHtml(card.reviewerWork, 'Reviewer', ago)}</p>` : '';
  if (!rep) return card.pr ? work || '<p class="muted">No review report yet.</p>' : '';
  const stale = !card.reportCurrent ? `<p class="notice">The PR has new commits since this report. It was written about ${esc(rep.headSha?.slice(0, 7))}.</p>` : '';
  const verdict = verdictHtml(card);
  const from = card.reportFromReviewer ? `<p class="muted">${esc(fromText('reviewer'))}</p>` : '';
  return `${work}${stale}${verdict ? `<p class="tags">${verdict}</p>` : ''}<p>${esc(rep.summary)}</p>${from}
    ${conventionsOf(rep) ? `<p class="muted">How we work here: ${esc(conventionsOf(rep))}</p>` : ''}
    <p class="muted">${esc(modelName(rep.model))}, ${esc(ago(rep.createdAt))}${rep.note ? `. ${esc(rep.note)}` : ''}</p>`;
}

/** The findings and what was checked, with the agents that reviewed. */
function reportHtml(card) {
  const rep = card.report;
  if (!rep) return '';
  return `${(rep.findings ?? []).map((x, i) => findingHtml(x, i, card.report, 'f', hasOptions(x) ? answerOf(card.reviewAnswers, x) : null, outcomeOf(card.outcomes, 'review', x.title), card.column === 'review')).join('') || '<p>No findings.</p>'}
    ${rep.checked?.length ? `<details class="checked" data-key="checked"><summary>What was checked</summary><ul>${rep.checked.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></details>` : ''}`;
}

/* What you ticked and typed for the open ticket. Gone when the PR gets a new commit. */
let draft = { id: null };
/** The security ticks are set again when a new security report arrives; the rest of the draft stays. */
const importantOf = (card) => new Set(securityPicksOf(card.securityReport, card.securityCurrent).flatMap(({ f, i }) => (f.severity === 'important' ? [i] : [])));
function draftFor(card) {
  const id = `${state.data.id}/${bundleOf(card)[0].id}/${card.pr.headSha}`;
  const securityId = card.securityCurrent ? `${card.securitySeen ?? card.securityReport?.createdAt}` : '';
  const reportId = card.reportSeen ?? '';
  if (draft.id !== id) {
    const picked = new Set((card.report.findings ?? []).flatMap((f, i) => (f.severity === 'important' && f.status !== 'resolved' ? [i] : [])));
    // The security report's findings are ticked by their number in that report, apart from the reviewer's.
    draft = { id, securityId, reportId, picked, pickedSecurity: importantOf(card), conflict: true, note: '', confirm: false, busy: false, error: null };
  } else if (draft.reportId !== reportId || draft.securityId !== securityId) {
    // Another report: its ticks are set again, and a question about merging is asked again.
    if (draft.reportId !== reportId) draft.picked = new Set((card.report.findings ?? []).flatMap((f, i) => (f.severity === 'important' && f.status !== 'resolved' ? [i] : [])));
    if (draft.securityId !== securityId) draft.pickedSecurity = importantOf(card);
    Object.assign(draft, { reportId, securityId, confirm: false });
  }
  return draft;
}

/** Where a ticket this one waits on is on the board, for the line above the choices. */
const waitsTarget = (card, r, d) => (dep) => { const t = dep.number != null && d.cards.find((c) => c.number === dep.number); return t ? href({ ...r, item: t.id }) : null; };

/** The two buttons, for a ticket in "Your review". */
function decisionHtml(card, r, d) {
  const x = draftFor(card);
  const { pr } = card;
  const answers = card.reviewAnswers ?? [];
  const open = (card.report.findings ?? []).map((f, i) => ({ f, i })).filter(({ f }) => placeOf(f, answers) === 'plain');
  const security = securityPicksOf(card.securityReport, card.securityCurrent);
  const unanswered = reviewQuestions(card.report, answers).filter((q) => !answerOf(answers, { title: q.item })).length;
  const toCoder = reviewQuestions(card.report, answers).length - unanswered;
  const off = x.busy ? ' disabled' : '';
  const error = x.error ? `<p class="notice" role="alert">${esc(x.error)}</p>` : '';
  if (x.confirm) {
    const count = open.length + security.length;
    const left = count ? ` ${count === 1 ? 'One finding is' : `${count} findings are`} still open.` : '';
    const asks = `${unanswered ? ` ${unanswered === 1 ? 'One question has' : `${unanswered} questions have`} no answer yet.` : ''}${toCoder ? ` Your ${toCoder === 1 ? 'answer to one question has' : `answers to ${toCoder} questions have`} not gone to the coder. ${toCoder === 1 ? 'It goes' : 'They go'} with Fix selected.` : ''}`;
    const stays = staysOpenText(card);
    const waits = card.waitsOn.length ? ` ${card.together?.length ? 'These tickets still wait' : 'The ticket still waits'} on ${esc(card.waitsOn.map((d) => d.key ?? d.ref).join(', '))}.` : '';
    // What security does to the verdict is said again here: the mark above may be scrolled out of view.
    const why = verdictOf(card)?.why;
    const warning = why ? ` ${esc(why)}` : '';
    return `<div class="confirm" role="group" aria-labelledby="confirm-text"><p id="confirm-text"><strong>Merge PR #${pr.number} into ${esc(pr.baseRefName)}?</strong>${goesAlongText(card)}${left}${warning}${asks}${stays}${waits} The commits become one commit. You can't undo this here.</p>
      <p class="actions"><button type="button" id="merge-now" data-act="merge"${off}>${x.busy ? 'Merging…' : 'Merge now'}</button><button type="button" class="quiet" data-cancel${off}>Cancel</button></p></div>${error}`;
  }
  const picks = open.map(({ f, i }) => `<li><label><input type="checkbox" id="pick-${i}" data-pick="${i}"${off}> ${severityTagHtml(f)} <span>${esc(f.title)}</span></label>${explainHtml(f, i)}</li>`).join('');
  const fromSecurity = securityPicksHtml(security, off);
  const older = securityOlderHtml(card);
  const to = `${state.data.id}/prs/${pr.number}`;
  const asked = reviewQuestions(card.report, answers, justAnswered.to === to ? justAnswered.item : null);
  const answer = answerParams(to, 'panel-', (x) => answers.find((a) => a.question === x.item) ?? null, { says: afterText, head: pr.headSha });
  const questions = asked.length ? `<div class="review-questions">${questionsHtml(asked, { inline: esc, by: 'reviewer', answer })}</div>` : '';
  const conflict = conflictPickHtml(pr, off);
  const list = (items) => (items ? `<ul class="plain picks">${items}</ul>` : '');
  // The conflict is the first point: above the questions, and in one list with the findings when there are none.
  const points = asked.length ? `${list(conflict)}${questions}${list(picks + fromSecurity)}` : list(conflict + picks + fromSecurity) || '<p>Nothing is open.</p>';
  return `${waitsLineHtml(card, waitsTarget(card, r, d))}${points}${conflictUnknownHtml(pr)}${older}
    <label class="note" for="fix-note">Something else that should change (optional)</label>
    <textarea id="fix-note" rows="2" maxlength="4000"${off}></textarea>
    <p class="actions"><button type="button" id="fix" class="quiet" data-act="fix"${off}>${x.busy ? 'Asking…' : 'Fix selected'}</button>${approveButton(card, 'panel', 'data-confirm', off)}</p>
    ${reasonHtml(card, 'panel')}${error}`;
}

/** For a PR you looked at yourself on GitHub. The lead hears it and reads your comments there. */
function reviewedHtml(card) {
  const { pr, fix } = card;
  if (pr?.state !== 'OPEN' || pr.isDraft || (fix && fix.kind !== 'reviewed')) return '';
  const error = draft.fixError === card.id ? `<p class="notice" role="alert">${esc(draft.error)}</p>` : '';
  if (fix) {
    return `<p class="signal"><strong>You said your review is done</strong>, ${esc(ago(fix.requestedAt))}. ${fix.status === 'sent' ? 'The lead has picked it up.' : 'The lead hears it when it watches the board, or the next time you use /team.'}</p>
      <p class="actions"><button type="button" class="quiet" data-act="withdraw">Withdraw</button></p>${error}`;
  }
  return `<p>${link(`${pr.url}/files`, `Review PR #${pr.number} on GitHub`)} and write your comments there. Click the button when you are done, and the lead takes it from there.</p>
    <p class="actions"><button type="button" id="reviewed" class="quiet" data-act="reviewed"${draft.busy ? ' disabled' : ''}>${draft.busy ? 'Sending…' : 'My review is done'}</button></p>${error}`;
}

/** After "Fix selected", until the agent pushes a new commit. */
function fixHtml(card) {
  const { fix } = card;
  const agent = card.sessions.find((s) => !s.isArchived);
  const error = draft.fixError === card.id ? `<p class="notice" role="alert">${esc(draft.error)}</p>` : '';
  const where = fix.status === 'sent' ? `Sent to the agent ${esc(ago(fix.sentAt))}.` : `Asked ${esc(ago(fix.requestedAt))}. A lead that watches the board sends it to the agent.${agent ? ' No lead open? Copy the message and paste it in the agent’s session.' : ' No session is open for this ticket, so the lead has to start one.'}`;
  return `<p>${where}</p>
    ${fix.conflict || fix.findings.length || fix.securityFindings?.length ? `<ul>${fix.conflict ? `<li>${esc(conflictTitle(fix.conflict.base))}</li>` : ''}${fix.findings.map((f) => `<li>${esc(f.title)}</li>`).join('')}${(fix.securityFindings ?? []).map((f) => `<li><span class="tag security">Security</span> ${esc(f.title)}<span class="visually-hidden"> (from the security report)</span></li>`).join('')}</ul>` : ''}${fix.answers?.length ? `<ul>${fix.answers.map((a) => `<li>${esc(a.question)} <strong>${esc(a.own ? `Your own answer: ${a.own}` : `You chose “${a.answer}”`)}</strong></li>`).join('')}</ul>` : ''}${fix.note ? `<p>${esc(fix.note)}</p>` : ''}
    <p class="actions"><button type="button" class="quiet" data-copy="${esc(card.fixMessage)}" data-label="Copy message">Copy message</button><button type="button" class="quiet" data-act="withdraw">Withdraw</button></p>${error}`;
}

/** The "Depends on" line has its own section with names and states, so it is left out of the text. */
const storyText = (card) => (card.dependsOn.length ? card.body.replace(/^\W*depends on\b.*$/im, '') : card.body);

export function ticketHtml(card, d, r) {
  const column = d.columns.find((c) => c.id === card.column).title;
  const dep = (x) => {
    const target = x.number != null && d.cards.find((c) => c.number === x.number);
    const text = x.name ? (x.key ? `${x.key} · ${x.name}` : x.name) : x.ref;
    return `<li>${markHtml(x.state === 'CLOSED' ? 'holds' : 'later', x.state === 'CLOSED' ? 'Done' : x.state === 'OPEN' ? 'Open' : 'Unknown')} ${target ? `<a href="${esc(href({ ...r, item: target.id }))}">${esc(text)}</a>` : link(x.url, text)}</li>`;
  };
  const agents = (list) => list
    .map(
      (s) => `<li class="agent"><div><strong>${esc(s.title)}</strong>
        <span class="muted">${esc(modelName(s.model))}${s.effort ? `, ${esc(s.effort)} effort` : ''}. Last active ${esc(ago(s.lastActivityAt))}${s.isArchived ? ', archived' : ''}</span></div>
        <a class="button" href="${esc(s.link)}">Open in Claude</a></li>`,
    )
    .join('');
  const sessions = agents(card.sessions);
  const pr = card.pr;
  const section = (title, html) => (html ? `<section><h3>${title}</h3>${html}</section>` : '');
  const others = (card.together ?? []).map((t) => `<a href="${esc(href({ ...r, item: t.id }))}">${esc(t.key ? `${t.key} · ${t.name}` : t.name)}</a>`).join(', ');
  return `<header class="panel-head">
      <p><span class="ref">${esc(refOf(card))}</span> <span class="tag state-${card.column}">${esc(column)}</span></p>
      <button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(card.name)}</h2>
      <p>${card.number ? link(card.url, `Issue #${card.number} on GitHub`) : `<span class="muted">${card.brief ? esc(card.brief.path) : 'This PR closes no issue.'}</span>`}</p>
    </header>
    ${others ? `<p class="together">Together with ${others}. ${card.pr ? 'One pull request for all of them: what you choose here holds for every one.' : 'They are built in one pull request.'}</p>` : ''}
    ${card.column === 'review' ? aboutHtml(card.report) : ''}
    ${section('Agent', card.brief ? '' : sessions ? `<ul class="plain">${sessions}</ul>` : `<p class="muted">${card.column === 'ready' || card.column === 'brief' ? 'Nobody has started on this yet.' : 'No session matches this ticket. The work was probably done inside another session.'}</p>`)}
    ${section('Pull request', pr && `<p>${link(pr.url, `#${pr.number} ${pr.title}`)}</p>
      <p class="tags"><span class="tag">${pr.isDraft ? 'Draft' : pr.state === 'MERGED' ? `Merged ${esc(ago(pr.mergedAt))}` : pr.state === 'OPEN' ? 'Open' : 'Closed'}</span>${checksTag(pr.checksState)}${conflictTag(pr)}${openMarksHtml(card)}<span class="tag">${pr.changedFiles} files, +${pr.additions} −${pr.deletions}</span></p>
      ${openNoteHtml(card)}
      ${pr.checks.filter((c) => !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(c.result)).map((c) => `<p>${link(c.url, c.name)}: ${esc(String(c.result).toLowerCase().replaceAll('_', ' '))}</p>`).join('')}
      ${card.otherPrs.map((p) => `<p class="muted">Also ${link(p.url, `#${p.number} ${p.title}`)} (${esc(p.state.toLowerCase())})</p>`).join('')}`)}
    ${section('Review report', summaryHtml(card))}
    ${securitySection(card, ago, modelName, agents, d.securityRole)}
    ${card.column === 'review' ? `<section><h3 id="decision" tabindex="-1">Your decision</h3>${justMerged.has(pr?.url) ? `<p>${MERGED_HERE}</p>` : decisionHtml(card, r, d)}</section>` : ''}
    ${section('Findings', reportHtml(card) + (card.reviewers.length ? `<ul class="plain">${agents(card.reviewers)}</ul>` : ''))}
    ${section('Your own review', justMerged.has(pr?.url) ? '' : reviewedHtml(card))}
    ${section('Fix asked for', card.fix && card.fix.kind !== 'reviewed' && fixHtml(card))}
    ${section('Depends on', card.dependsOn.length && `<ul class="plain">${card.dependsOn.map(dep).join('')}</ul>`)}
    ${section('Unblocks', card.unblocks.length && `<ul class="plain">${card.unblocks.map((u) => `<li><a href="${esc(href({ ...r, item: u.id }))}">${esc(u.key ? `${u.key} · ${u.name}` : u.name)}</a></li>`).join('')}</ul>`)}
    ${card.brief ? section('Brief', briefHtml(d.briefs.find((b) => `brief-${b.slug}` === card.id), d, 'panel-')) : section(card.number ? 'Story' : 'Description', `<div class="md">${markdown(storyText(card), d.repo) || '<p class="muted">No description.</p>'}</div>`)}`;
}

/** Merge, fix, reviewed or withdraw. The server checks everything again before it does anything. */
async function act(card, action) {
  if (draft.busy) return;
  draft.busy = true;
  draft.error = null;
  draft.fixError = null;
  render();
  const project = state.data.id;
  try {
    const res = await fetch(`/api/projects/${project}/prs/${card.pr.number}/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ headSha: card.pr.headSha, report: card.reportSeen, securityReport: card.securitySeen, findings: action === 'fix' ? [...draft.picked] : undefined, securityFindings: action === 'fix' ? [...draft.pickedSecurity] : undefined, note: action === 'fix' ? draft.note : undefined, conflict: action === 'fix' && draft.conflict && Boolean(conflictBase(card.pr)) }),
    });
    if (!res.ok) throw new Error(await res.text());
    const done = (await res.json()).message;
    draft = { id: null };
    if (action === 'merge') return await afterMerge(card, project);
    $('said').textContent = done;
  } catch (e) {
    Object.assign(draft, { busy: false, confirm: false, fixError: ['withdraw', 'reviewed'].includes(action) ? card.id : null });
    draft.error = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  await load();
}

/**
 * The merge went through: the data is read again, the ticket closes on whatever tab it was open, and one sentence says what happened.
 * The data is read while the panel is still open, so the page under it is drawn at once and not as a moving transition. On Home the keyboard goes to the next row that waits.
 */
async function afterMerge(card, project) {
  justMerged.add(card.pr.url);
  const onHome = { project, view: 'home' };
  // A bundle has one row, which links to one of its tickets: not always the one that was open.
  const urls = [card, ...(card.together ?? [])].map((c) => href({ ...onHome, item: c.id }));
  const url = urls.find((u) => rowPlace(u) >= 0) ?? urls[0];
  const place = rowPlace(url);
  await load();
  loadOverview(); // its rows and its number are read again too
  sayMerged(project, card.together?.length ? `${ticketsText(card)} were merged` : `${refOf(card)} was merged`);
  const r = route();
  // Meanwhile the user may have closed the panel or opened something else: that stays as it is.
  const open = r.project === project && r.item === card.id;
  if (open) history.replaceState(null, '', href({ project, view: r.view }));
  render();
  if (open && r.view === 'home') focusNextRow(place, url);
}

/** What was ticked and typed is put back when the panel is drawn again. */
export function applyDraft(panel) {
  for (const x of panel.querySelectorAll('[data-pick]')) x.checked = draft.picked.has(Number(x.dataset.pick));
  for (const x of panel.querySelectorAll('[data-pick-security]')) x.checked = draft.pickedSecurity.has(Number(x.dataset.pickSecurity));
  for (const x of panel.querySelectorAll('[data-pick-conflict]')) x.checked = draft.conflict;
  if ($('fix-note')) $('fix-note').value = draft.note;
}

/** Where the keyboard goes when a panel is opened from Home: the decision, or the question before a merge. */
export const want = { item: null, id: null };

/** "Approve and merge" on Home: the panel opens with the same question as its own button gives. */
export function askMerge(card) {
  const x = draftFor(card);
  x.confirm = true;
  x.error = null;
  Object.assign(want, { item: card.id, id: 'merge-now' });
}

/** "Go to Still open" on Home: the brief's window opens on that heading. */
export function askBrief(card) {
  Object.assign(want, { item: card.id, id: `panel-open-${card.id.replace(/^brief-/, '')}` });
}

/** "Choose what to fix" on Home: the panel opens on the tick boxes, also when a merge question was left open before. */
export function askFix(card) {
  const x = draftFor(card);
  x.confirm = false;
  x.error = null;
  Object.assign(want, { item: card.id, id: 'decision' });
}

/** A click in the panel of a ticket that is none of the shared ones. */
export function ticketClick(e) {
  const card = state.data?.cards.find((c) => c.id === route().item);
  if (!card) return;
  const action = e.target.closest('[data-act]')?.dataset.act;
  if (action) return act(card, action);
  const ask = e.target.closest('[data-confirm]');
  if (ask || e.target.closest('[data-cancel]')) {
    draft.confirm = Boolean(ask);
    draft.error = null;
    render();
    $(ask ? 'merge-now' : 'approve')?.focus();
  }
}
$('panel').addEventListener('input', (e) => {
  if (e.target.id === 'fix-note') draft.note = e.target.value;
  const pick = e.target.dataset.pick;
  if (e.target.dataset.pickConflict != null) draft.conflict = e.target.checked;
  if (pick != null) draft.picked[e.target.checked ? 'add' : 'delete'](Number(pick));
  const pickSecurity = e.target.dataset.pickSecurity;
  if (pickSecurity != null) draft.pickedSecurity[e.target.checked ? 'add' : 'delete'](Number(pickSecurity));
});
