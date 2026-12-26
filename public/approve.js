// "Approve the brief": the button under "Still open", the question before it, and what is said after.
// Only text in, text out: no page needed, so a test can read the markup.
import { approveBlocks } from './brief.js';
import { esc } from './markdown.js';

export const ASK = 'Approve this brief? The lead sets it to approved and starts the architect.';

/** What the lead hears is said in the text, so the user knows who does what. */
export const waitingText = (ago, at) => `You approved it, ${ago(at)}. The lead sets it to approved and starts the architect.`;

/**
 * `b` is a brief as the page has it: { slug, status, body, answers, approval }.
 * `scope` prefixes the ids, because the same brief is on the page twice. `asking` and `busy` and `error` come from outside.
 * Empty for a brief that is approved already.
 */
export function approveHtml(b, { scope = '', to, ago, asking = false, busy = false, error = '' }) {
  if (b.status !== 'draft') return '';
  const id = `${scope}approve-${b.slug}`;
  const attrs = `data-to="${esc(to)}" data-scope="${esc(scope)}"`;
  if (b.approval) return `<div class="approve"><p class="signal" id="${esc(id)}-said" tabindex="-1"><strong>${esc(waitingText(ago, b.approval.at))}</strong></p></div>`;
  const why = approveBlocks(b);
  const fail = error ? `<p class="notice" role="alert">${esc(error)}</p>` : '';
  if (asking && !why.length) {
    return `<div class="approve" ${attrs}><p id="${esc(id)}-ask" role="group"><strong>${ASK}</strong></p>
      <div class="actions"><button type="button" id="${esc(id)}-yes" data-approve-yes${busy ? ' disabled' : ''}>${busy ? 'Sending…' : 'Yes, approve it'}</button> <button type="button" class="quiet" id="${esc(id)}-no" data-approve-no${busy ? ' disabled' : ''}>Not yet</button></div>${fail}</div>`;
  }
  const reason = why.length ? `<p class="muted merge-why" id="${esc(id)}-why">${esc(why.join(' '))}</p>` : '';
  return `<div class="approve" ${attrs}><div class="actions"><button type="button" id="${esc(id)}" data-approve-ask${why.length ? ` disabled aria-describedby="${esc(id)}-why"` : ''}>Approve the brief</button></div>${reason}${fail}</div>`;
}
