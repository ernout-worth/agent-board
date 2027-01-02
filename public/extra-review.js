// The section "Extra review" on Tests (AB-261): the sensitive and large tickets that the board merged without you, with
// what `extraReview` in src/extra-review.mjs gave. Only text in, text out.
import { flagWordsHtml } from './decision.js';
import { esc } from './markdown.js';
import { href } from './shared.js';
import { tickRowHtml } from './tick-row.js';

const day = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const POSITIONS = { ordinary: 'Ordinary tickets', all: 'Almost all tickets' };

/** The first paragraph of the ticket that is text: not a heading, a list or a field such as "Depends on". */
const opening = (body) => String(body ?? '').replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/^#{1,6}[ \t].*$/gm, '').split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !/^(?:[#>|<`]|\*\*|[-*+] |\d+\. )/.test(p)) ?? '';

/** Why it went by itself: what the board wrote down, and what it asks of every merge it does. */
function whyItWent(row) {
  const position = Object.hasOwn(POSITIONS, row.position) ? `Auto-merge was on “${POSITIONS[row.position]}”.` : '';
  const security = row.securityReport ? 'The security specialist’s report did not stop it.' : row.specialist === false ? 'The project had no security specialist then.' : 'There was no security report.';
  return [position, 'Its checks passed, and the reviewer would merge it.', security].filter(Boolean).join(' ');
}

function rowHtml(d, row, folds) {
  const number = row.key ?? `#${row.number}`;
  const title = row.title ?? 'A ticket without a name';
  const ticked = Boolean(row.tickedAt);
  const card = (d.cards ?? []).find((c) => c.number === row.number);
  const does = opening(card?.body);
  const github = d.repo && `https://github.com/${d.repo}`;
  const out = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  const ticket = card ? `<a href="${esc(href({ project: d.id, view: 'board', item: card.id }))}">Open the ticket</a>` : github ? out(`${github}/issues/${row.number}`, 'Open the ticket') : '';
  const links = [ticket, github && out(`${github}/pull/${row.pr}`, 'What changed on GitHub')].filter(Boolean).join(' · ');
  return tickRowHtml({
    kind: 'review',
    name: row.name,
    ticked,
    words: ticked ? 'Looked at' : 'Not looked at',
    note: ticked ? day(row.tickedAt) : '',
    label: `Looked at: ${number} ${title}`,
    head: `<span class="f-what"><strong><span class="key">${esc(number)}</span>${flagWordsHtml(row)} ${esc(title)}</strong>${row.why ? `<span>${esc(row.why)}</span>` : ''}</span><span class="f-end"><span class="muted">Merged by the board, ${esc(day(row.mergedAt))}</span></span>`,
    body: `<h4>What it does</h4><p${does ? '' : ' class="muted"'}>${esc(does || 'The board doesn’t have the text of this ticket now.')}</p><h4>Why it went by itself</h4><p>${esc(whyItWent(row))}</p>${links ? `<p>${links}</p>` : ''}`,
    button: ticked ? 'Not looked at after all' : 'I looked at it, tick it off',
    open: Boolean(folds[`tick/review/${row.name}`]),
  });
}

/** `review` is what `extraReview` gave, with `notices` about ticks that can't be read. */
export function extraReviewHtml(d, review, { folds = {}, tickError = null } = {}) {
  if (!review) return '';
  const { rows, unread = 0, failed = false, notices = [] } = review;
  const missing = unread ? `The board can’t read what it merged in ${unread} pull request${unread === 1 ? '' : 's'}, so this list may miss tickets.` : '';
  const broken = failed ? 'The board can’t read what it merged, so it doesn’t know which tickets need a look.' : missing;
  const lines = [broken, ...notices].filter(Boolean).map((text) => `<p class="notice">${esc(text)}</p>`).join('') + (tickError ? `<p class="notice" role="alert">${esc(tickError)}</p>` : '');
  const unknown = failed || unread > 0;
  const looked = rows.filter((r) => r.tickedAt).length;
  const count = rows.length ? `${looked} of ${rows.length} looked at` : unknown ? '' : '0';
  // With a merge that can't be read, an empty list is not known to be empty.
  const list = rows.length ? `<ul class="plain ticks">${rows.map((r) => rowHtml(d, r, folds)).join('')}</ul>` : unknown ? '' : '<p><strong>No ticket for extra review.</strong> <span class="muted">A sensitive or large ticket comes here when the board merges it by itself.</span></p>';
  return `<section class="sect extra-review"><header><h2>Extra review${count ? ` <span class="count">${count}</span>` : ''}</h2><span class="muted">Sensitive and large tickets that the board merged without you. Only you tick them off.</span></header>${lines}${list}</section>`;
}
