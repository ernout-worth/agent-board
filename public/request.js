// Asking for a change to an ADR or a design rule: the words, what is allowed, and what the page draws.
// The server uses the same words and rules (src/requests.mjs), so page and server never disagree.
import { esc } from './markdown.js';

export const MAX_REQUEST = 2000;
/** The states of a request that has not ended: the document waits for it. */
export const RUNNING = ['new', 'taken', 'pr'];

/** A status that says the document is withdrawn or replaced. Case does not matter. */
export const isWithdrawn = (status) => /\b(withdrawn|ingetrokken|superseded|vervangen|deprecated)\b/i.test(status ?? '');

export const ASKS = {
  change: { button: 'Change', verb: 'change', label: 'What should be different?', empty: 'Say what should be different first.' },
  withdraw: { button: 'Withdraw', verb: 'withdraw', label: 'Why withdraw it? The ADR stays readable, with the status withdrawn and your reason.', empty: 'Give a reason first.' },
  delete: { button: 'Delete', verb: 'delete', label: 'Why delete it? The whole document goes. To take out one rule, choose Change.', empty: 'Give a reason first.' },
};
/** What can be asked on a tab: an ADR is changed or withdrawn, a design rule is changed or deleted. */
export const TAB_KINDS = { adr: ['change', 'withdraw'], design: ['change', 'delete'] };

/** The buttons a document gets. A document whose status says it is withdrawn (or replaced, deprecated) can only be changed. */
export const kindsOf = (tab, status) => (TAB_KINDS[tab] ?? []).filter((k) => k === 'change' || !isWithdrawn(status));

/** The request that holds a document, and the one that ended without a merge (only while the document is as it was). */
export function requestsOn(requests, doc) {
  const mine = (requests ?? []).filter((r) => r.path === doc.path);
  return {
    running: mine.find((r) => RUNNING.includes(r.state)) ?? null,
    closed: mine.filter((r) => r.state === 'closed' && r.version === doc.version).sort((a, b) => b.n - a.n)[0] ?? null,
  };
}

const prLink = (r) => (r.pr?.url ? `<a href="${esc(r.pr.url)}" target="_blank" rel="noopener noreferrer">PR #${r.pr.number}</a>` : `PR #${r.pr?.number}`);

/** The line that says what you asked and where it stands. Your words are text, never markup. */
export function signalHtml(r, ago) {
  const issue = r.issue ? ` ${r.issue.url ? `<a href="${esc(r.issue.url)}" target="_blank" rel="noopener noreferrer">Issue #${r.issue.number}</a>` : `Issue #${r.issue.number}`} holds it on GitHub.` : '';
  const asked = `<strong>You asked to ${ASKS[r.kind].verb} this</strong>, ${esc(ago(r.at))}: “${esc(r.text)}”.${issue}`;
  const rest = {
    new: 'A lead that watches the board hears it now; otherwise at the next /team.',
    taken: 'The team is making a pull request for it.',
    pr: `${prLink(r)} waits for you. The document changes once you merge it.`,
  }[r.state];
  return `<p class="signal" id="req-said" tabindex="-1">${asked} ${rest}</p>`;
}

/**
 * Under the line with status and path of an open document: the buttons, and a small form under them.
 * `ui`: { requests, ago, privateRepo (the repository is private), req: { kind, path, text, error, busy } } (`req` is what is being typed, if anything).
 */
export function requestHtml(doc, tab, ui) {
  const kinds = kindsOf(tab, doc.status);
  if (!kinds.length) return '';
  const { running, closed } = requestsOn(ui.requests, doc);
  const draft = ui.req?.path === doc.path && !running && kinds.includes(ui.req.kind) ? ui.req : null;
  const button = (k) => `<button type="button" class="quiet" data-req="${k}" data-path="${esc(doc.path)}"${running || ui.req?.busy ? ' disabled' : ''}${draft?.kind === k ? ' aria-expanded="true"' : ''}>${ASKS[k].button}</button>`;
  const form = draft ? `<form class="request-form" data-req-form="${draft.kind}" data-tab="${esc(tab)}" data-path="${esc(doc.path)}" data-version="${esc(doc.version)}">
      <label for="req-text">${esc(ASKS[draft.kind].label)}</label>
      <textarea id="req-text" name="text" rows="4" maxlength="${MAX_REQUEST}" required>${esc(draft.text)}</textarea>
      <p class="hint">${ui.privateRepo ? 'This becomes an issue in this project’s private repository on GitHub. Write no names.' : 'This stays on this computer. The lead hears it.'}</p>
      ${draft.error ? `<p class="notice" role="alert">${esc(draft.error)}</p>` : ''}
      <div class="fb-actions"><button type="submit"${draft.busy ? ' disabled' : ''}>Send</button><button type="button" class="quiet" data-req="cancel">Cancel</button></div></form>` : '';
  return `<div class="request">
    ${running ? signalHtml(running, ui.ago) : ''}${closed ? `<p class="notice">${prLink(closed)} was closed without merging, so nothing changed.</p>` : ''}
    <p class="request-buttons">${kinds.map(button).join('')}</p>${running ? '<p class="hint">You can ask again once this request is done.</p>' : ''}${form}</div>`;
}
