// Asking for a change to an ADR, a design rule or a decision in the specs: the words, what is allowed, and what the page draws.
// The server uses the same words and rules (src/requests.mjs), so page and server never disagree.
import { esc } from './markdown.js';

export const MAX_REQUEST = 2000;
/** The states of a request that has not ended: the document waits for it. */
export const RUNNING = ['new', 'taken', 'pr'];

// A status is known only as a whole: one of these words, in English or Dutch, and after it nothing or a known form.
const HOLDS = 'accepted|decided|in force|geaccepteerd|aanvaard|aangenomen|besloten|vastgesteld|van kracht|geldig';
const WITHDRAWN = 'withdrawn|ingetrokken|superseded|vervangen|deprecated';
const MONTH = '(?:january|february|march|april|may|june|july|august|september|october|november|december|januari|februari|maart|mei|juni|juli|augustus|oktober)';
const DATE = String.raw`(?:\d{4}-\d\d-\d\d|\d{1,2}[-./]\d{1,2}[-./]\d{4}|\d{1,2} ${MONTH} \d{4}|${MONTH} \d{1,2},? \d{4})`;
const FORM = String.raw`(?:(?:(?:on|op) )?${DATE}|\((?:(?:on|op) )?${DATE}\)|(?:by|door|supersedes) ADR[- ]?\d+)`;
const KNOWN = new RegExp(String.raw`^(?:(${HOLDS})|(${WITHDRAWN}))(?:(?:,? *[-–—:] *|, *| +)${FORM})*\.?$`, 'i');

/** 'holds', 'withdrawn', or null when the board is not sure (or there is no status): then the card shows the words of the file. */
export function statusKind(status) {
  // A link counts as its words. A comment and a line break at the end are not part of the status.
  const said = String(status ?? '').replace(/<!--.*?(-->|$)/g, '').replace(/\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, '$1').replace(/(?:\\|<br *\/?>)\s*$/i, '').trim();
  const found = KNOWN.exec(said);
  return !found ? null : found[1] ? 'holds' : 'withdrawn';
}

/** A status that says the document is withdrawn or replaced: what gives the mark "Withdrawn" and takes away the button. */
export const isWithdrawn = (status) => statusKind(status) === 'withdrawn';

export const ASKS = {
  change: { button: 'Change', verb: 'change', label: 'What should be different?', empty: 'Say what should be different first.' },
  withdraw: { button: 'Withdraw', verb: 'withdraw', label: 'Why withdraw it? The ADR stays readable, with the status withdrawn and your reason.', empty: 'Give a reason first.' },
  delete: { button: 'Delete', verb: 'delete', label: 'Why delete it? The whole document goes. To take out one rule, choose Change.', empty: 'Give a reason first.' },
  // One click, without words of your own: the card of a document without a short version has this button.
  short: { button: 'Ask for a short version', verb: 'ask for a short version of', label: null, empty: null },
  // An answer to an open question in the specs has no buttons of its own: it is drawn like the questions of a brief (public/questions.js).
  answer: { button: 'Answer', verb: 'answer', label: 'Your own answer', empty: 'Choose an option, or write your own answer first.' },
  // One click on a measure of the threat model that has no ticket (public/security-view.js).
  ticket: { button: 'Make ticket', verb: 'make a ticket for', label: null, empty: null },
  // Items of a baseline that are past their date (public/baselines-view.js).
  check: { button: 'Ask to check again', verb: 'check again', label: null, empty: null },
  // The user's answers to the questions about a baseline, sent with "I'm done" (public/baseline-questions.js).
  'baseline-answers': { button: 'Send your answers', verb: 'send answers about', label: null, empty: null },
};
/** In the refusal of "Send" when the repository turned public: the page then offers no button to send any more (AB-349). */
export const PUBLIC_NOW = 'is public now';
/** What can be asked on a tab: an ADR or a decision in the specs is changed or withdrawn, a design rule is changed or deleted. */
export const TAB_KINDS = { adr: ['change', 'withdraw'], design: ['change', 'delete'], specs: ['change', 'withdraw'] };

/** The question above the field. A decision in the specs is not a document: it goes under Withdrawn in the map. */
export const labelOf = (kind, tab) => (kind === 'withdraw' && tab === 'specs' ? 'Why withdraw it? It stays readable under Withdrawn, with your reason.' : ASKS[kind].label);

/** The ADR that a decision of the map links to ("adr/0001-name.md" in docs/map.md), as a path in the repository, or null. */
export function linkedAdr(url) {
  if (!url || /^[a-z][a-z0-9+.-]*:|^[/#?]/i.test(url)) return null;
  try {
    const path = decodeURIComponent(new URL(url, 'https://map.invalid/docs/map.md').pathname.slice(1));
    return /^docs\/adr\/[^/]+\.md$/.test(path) ? path : null;
  } catch {
    return null;
  }
}

/** The buttons a document gets. A document whose status says it is withdrawn (or replaced, deprecated) can only be changed. */
export const kindsOf = (tab, status) => (TAB_KINDS[tab] ?? []).filter((k) => k === 'change' || !isWithdrawn(status));

/** The request that holds a document, and the one that ended without a merge (only while the document is as it was). */
export function requestsOn(requests, doc) {
  // A request on a decision that links to this ADR holds the ADR too.
  const mine = (requests ?? []).filter((r) => r.path === doc.path || (r.tab === 'specs' && r.linked === doc.path));
  return {
    running: mine.find((r) => RUNNING.includes(r.state)) ?? null,
    closed: mine.filter((r) => r.state === 'closed' && r.version === doc.version).sort((a, b) => b.n - a.n)[0] ?? null,
  };
}

/** The same for a decision of the map: its own request, one on the ADR it links to, and a closed one while the line is as it was. */
export function requestsOnDecision(requests, decision) {
  const linked = linkedAdr(decision.url);
  const mine = (requests ?? []).filter((r) => (r.tab === 'specs' && r.decision === decision.id) || (linked && r.tab === 'adr' && r.path === linked));
  return {
    running: mine.find((r) => RUNNING.includes(r.state)) ?? null,
    closed: mine.filter((r) => r.state === 'closed' && r.tab === 'specs' && r.line === decision.raw).sort((a, b) => b.n - a.n)[0] ?? null,
  };
}

/** The request for a ticket for one measure against an attack, and the one that ended without a merge (the latest one, when none is running). */
export function requestsOnMeasure(requests, risk, measure) {
  const mine = (requests ?? []).filter((r) => r.kind === 'ticket' && r.risk === risk && r.measure === measure).sort((a, b) => b.n - a.n);
  return { running: mine.find((r) => RUNNING.includes(r.state)) ?? null, closed: mine[0]?.state === 'closed' ? mine[0] : null };
}

/** Per code of one baseline the latest request to check it again, with its state. */
export function requestsOnItems(requests, baseline, edition, all = []) {
  const holds = (r) => r.lists?.some((l) => l.name === baseline && l.edition === edition) ?? (r.baseline === baseline && r.edition === edition);
  const mine = (requests ?? []).filter((r) => r.kind === 'check' && holds(r)).sort((a, b) => a.n - b.n);
  // A request for the whole baseline names no codes: it holds all of them.
  return new Map(mine.flatMap((r) => (r.codes ?? all).map((code) => [code, r])));
}

/** The request that answers an open question of the map, and the one that ended without a merge (the latest one on that question, when it is not running). */
export function requestsOnQuestion(requests, question) {
  const mine = (requests ?? []).filter((r) => r.kind === 'answer' && r.tab === 'specs' && r.question === question.item).sort((a, b) => b.n - a.n);
  return { running: mine.find((r) => RUNNING.includes(r.state)) ?? null, closed: mine[0]?.state === 'closed' ? mine[0] : null };
}

/** A link to the pull request or the issue. Without a number or an address, its words only. */
const linkTo = (at, words) => {
  const text = `${words} #${esc(at?.number)}`;
  return at?.url && at.number ? `<a href="${esc(at.url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text;
};
const prLink = (r) => linkTo(r.pr, 'PR');
const issueSays = (r) => (r.issue ? ` ${linkTo(r.issue, 'Issue')} holds it on GitHub.` : '');

/** The line that says what you asked and where it stands. Your words are text, never markup. */
export function signalHtml(r, ago, { id = 'req-said', about = 'this' } = {}) {
  const issue = issueSays(r);
  const asked = r.kind === 'short' ? `<strong>You asked for a short version of ${about}</strong>, ${esc(ago(r.at))}.${issue}` : `<strong>You asked to ${ASKS[r.kind].verb} ${about}</strong>, ${esc(ago(r.at))}: “${esc(r.text)}”.${issue}`;
  const rest = {
    new: 'A lead that watches the board hears it now; otherwise at the next /team.',
    taken: 'The team is making a pull request for it.',
    pr: `${prLink(r)} waits for you. The ${r.tab === 'specs' ? 'map changes' : 'document changes'} once you merge it.`,
  }[r.state];
  return `<p class="signal" id="${esc(id)}" tabindex="-1">${asked} ${rest}</p>`;
}

/**
 * After the click on an answer: where the answer is, as markup. It goes in the line "You chose …", which says what you chose and when.
 * `ticketHref` gives the address of a card, for an answer that goes along with a ticket (`r.ticket`).
 */
export function answerSaysHtml(r, ticketHref) {
  const waits = 'Your answer is noted. It goes along with the next pull request that changes the specs.';
  const carrier = () => {
    const name = esc([r.ticket.key, r.ticket.name].filter(Boolean).join(' · ') || `#${r.ticket.number}`);
    return `Your answer is noted. It goes along with ticket ${r.ticket.id && ticketHref ? `<a href="${esc(ticketHref(r.ticket.id))}">${name}</a>` : name}.`;
  };
  const rest = {
    new: `${waits} A lead that watches the board hears it now; otherwise at the next /team.`,
    taken: r.ticket ? carrier() : waits,
    pr: `${prLink(r)} waits for you. The question moves to the decisions once you merge it.`,
  }[r.state] ?? '';
  return `${rest}${issueSays(r)}`;
}

/** Is the draft (what is being typed) for this one document or decision? */
const isDraftFor = (req, target) => Boolean(req) && (target.decision != null ? req.decision === target.decision : req.decision == null && req.path === target.path);

/** The button on a document without a short version: nothing to type. `ui.req` is what is being sent, or why it was refused. */
export function askShortHtml(doc, tab, ui) {
  if (requestsOn(ui.requests, doc).running) return '';
  const mine = ui.req?.kind === 'short' && ui.req.path === doc.path ? ui.req : null;
  return `<p class="ask-short"><button type="button" class="quiet" data-req="short" data-tab="${esc(tab)}" data-path="${esc(doc.path)}" data-version="${esc(doc.version)}"${ui.req?.busy ? ' disabled' : ''}>${ASKS.short.button}</button></p>${mine?.error ? `<p class="notice" role="alert">${esc(mine.error)}</p>` : ''}`;
}

/**
 * The buttons and the small form, for one document or one decision of the map. Both use this, so the words are the same.
 * `target` is `{ path }` or `{ decision }`; `data` is what the form sends along (`data-version`, or `data-line`).
 */
function askHtml({ kinds, tab, target, data, running, closed, signal, ui }) {
  const draft = isDraftFor(ui.req, target) && !running && kinds.includes(ui.req.kind) ? ui.req : null;
  const where = target.decision != null ? `data-decision="${esc(target.decision)}"` : `data-path="${esc(target.path)}"`;
  const button = (k) => `<button type="button" class="quiet" data-req="${k}" ${where}${running || ui.req?.busy ? ' disabled' : ''}${draft?.kind === k ? ' aria-expanded="true"' : ''}>${ASKS[k].button}</button>`;
  const form = draft ? `<form class="request-form" data-req-form="${draft.kind}" data-tab="${esc(tab)}" ${where} ${data}>
      <label for="req-text">${esc(labelOf(draft.kind, tab))}</label>
      <textarea id="req-text" name="text" rows="4" maxlength="${MAX_REQUEST}" required>${esc(draft.text)}</textarea>
      <p class="hint">${ui.privateRepo ? 'This becomes an issue in this project’s private repository on GitHub. Write no names.' : 'This stays on this computer. The lead hears it.'}</p>
      ${draft.error ? `<p class="notice" role="alert">${esc(draft.error)}</p>` : ''}
      <div class="fb-actions"><button type="submit"${draft.busy ? ' disabled' : ''}>Send</button><button type="button" class="quiet" data-req="cancel">Cancel</button></div></form>` : '';
  return `<div class="request">
    ${running ? signal(running) : ''}${closed ? `<p class="notice">${prLink(closed)} was closed without merging, so nothing changed.</p>` : ''}
    <p class="request-buttons">${kinds.map(button).join('')}</p>${running ? '<p class="hint">You can ask again once this request is done.</p>' : ''}${form}</div>`;
}

/**
 * Under the line with status and path of an open document: the buttons, and a small form under them.
 * `ui`: { requests, ago, privateRepo (the repository is private), req: { kind, path, text, error, busy } } (`req` is what is being typed, if anything).
 */
export function requestHtml(doc, tab, ui) {
  const kinds = kindsOf(tab, doc.status);
  if (!kinds.length) return '';
  const { running, closed } = requestsOn(ui.requests, doc);
  return askHtml({ kinds, tab, target: { path: doc.path }, data: `data-version="${esc(doc.version)}"`, running, closed, ui, signal: (r) => signalHtml(r, ui.ago, { about: r.tab === 'specs' ? 'the decision that links to this' : 'this' }) });
}

/**
 * On a card of the Specs tab: the same buttons and form for one decision under "Why it is built this way".
 * `ui`: as for requestHtml, with `req: { kind, decision, ... }`.
 */
export function decisionRequestHtml(decision, ui) {
  const { running, closed } = requestsOnDecision(ui.requests, decision);
  return askHtml({ kinds: TAB_KINDS.specs, tab: 'specs', target: { decision: decision.id }, data: `data-line="${esc(decision.raw)}"`, running, closed, ui, signal: (r) => signalHtml(r, ui.ago, { id: `req-said-${decision.id}`, about: r.tab === 'adr' ? 'the ADR it links to' : 'this' }) });
}
