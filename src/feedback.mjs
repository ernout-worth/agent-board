// The reports from a project's app, read from the issues with the label `feedback`. Pure functions only.
// The status lives on the issue itself: `status:` labels, and whether it is closed and why.

import { buildIdeas } from './ideas.mjs';
import { privateOnly } from './private-only.mjs';

export const FEEDBACK_COLUMNS = [
  { id: 'new', title: 'New', hint: 'Nobody has looked yet' },
  { id: 'accepted', title: 'Accepted', hint: 'Worth building' },
  { id: 'progress', title: 'In progress', hint: 'A ticket is on it' },
  { id: 'done', title: 'Done', hint: 'Built and closed' },
];
export const REJECTED = { id: 'rejected', title: 'Rejected', hint: 'Closed as not planned' };

export const isFeedback = (issue) => (issue.labels ?? []).includes('feedback');
export const isTicket = (issue) => (issue.labels ?? []).includes('status:ticket');
/** A report that is not a ticket yet has no card on Board. */
export const isLoneFeedback = (issue) => isFeedback(issue) && !isTicket(issue);

/** The column of one report: new, accepted, progress, done or rejected. */
export function feedbackColumn(issue) {
  const labels = issue.labels ?? [];
  if (labels.includes('status:rejected')) return 'rejected';
  if (issue.state === 'CLOSED') return issue.stateReason === 'NOT_PLANNED' ? 'rejected' : 'done';
  if (labels.includes('status:ticket')) return 'progress';
  if (labels.includes('status:accepted')) return 'accepted';
  return 'new';
}

/** "kind:bug" -> "bug". Without such a label: null. */
const labelValue = (labels, prefix) => labels.find((l) => l.startsWith(`${prefix}:`))?.slice(prefix.length + 1).trim() || null;

/** "FB-4 · Button is cut off" -> "Button is cut off". */
const nameOf = (title) => title.replaceAll('`', '').replace(/^FB-\d+\s*[·:–-]\s*/i, '').trim();

/**
 * What the Feedback tab shows, or null. A repository that is not private (or not known to be) gives
 * nothing, even with reports; a private one always has the tab, so the first idea can be typed: what people write in an app does not belong on a public page.
 * `cards` are the board's cards, so a report that became a ticket shows where that ticket is.
 * `order` is the saved order of the accepted reports; one that is not in it comes last.
 * `epics` are the board's epics: the ideas go in groups by epic. They come with the reports and have their own column.
 */
export function buildFeedback({ issues, isPrivate, cards = [], order = [], epics = [] }) {
  if (privateOnly(isPrivate, 'feedback')) return null;
  const items = issues.filter(isFeedback).map((i) => {
    const card = cards.find((c) => c.number === i.number);
    return {
      number: i.number,
      name: nameOf(i.title),
      url: i.url,
      body: i.body ?? '',
      column: feedbackColumn(i),
      kind: labelValue(i.labels, 'kind'),
      level: labelValue(i.labels, 'level'),
      env: labelValue(i.labels, 'env'),
      createdAt: i.createdAt,
      closedAt: i.closedAt ?? null,
      ticket: card ? { column: card.column } : null,
    };
  });
  const ideas = buildIdeas({ issues, epics });
  const rank = new Map(mergeOrder(order, items.filter((x) => x.column === 'accepted').map((x) => x.number)).map((n, i) => [n, i]));
  const time = (x) => Date.parse((x.column === 'done' || x.column === 'rejected' ? x.closedAt : null) ?? x.createdAt) || 0;
  // Done shows the newest first, like Done on Board. The others keep the order they came in.
  // Compare the column first, so the order is consistent: an open report between two done ones can't upset it.
  items.sort((a, b) => (a.column === b.column ? (a.column === 'done' ? time(b) - time(a) : a.column === 'accepted' ? rank.get(a.number) - rank.get(b.number) : a.number - b.number) : a.column < b.column ? -1 : 1));
  return { columns: FEEDBACK_COLUMNS, rejected: REJECTED, items, ideas };
}

export const MAX_REASON = 300;
const ACTIONS = { accept: ['new'], reject: ['new', 'accepted'], ticket: ['accepted'] };
const ONLY = { accept: 'Only a report in New can be accepted.', reject: 'Only a report in New or Accepted can be rejected.', ticket: 'Only a report in Accepted can become a ticket.' };

/**
 * Why a click on a report can't go through, or null. `issue` is the fresh issue from GitHub:
 * { number, labels, state, stateReason }. Nothing is written to a repository that is not known to be private.
 */
export function feedbackBlocks(action, issue, isPrivate) {
  const refused = privateOnly(isPrivate, 'feedback');
  if (refused) return refused;
  if (!issue || !isFeedback(issue)) return 'That issue is not a report from the app.';
  const column = feedbackColumn(issue);
  const from = ACTIONS[action];
  if (!from) return 'The board does not know that click.';
  // A rejection that stopped halfway has its label but is still open: it can be rejected again, to finish it.
  if (action === 'reject' && column === 'rejected' && issue.state !== 'CLOSED') return null;
  if (!from.includes(column)) {
    return `#${issue.number} is in ${(column === 'rejected' ? REJECTED : FEEDBACK_COLUMNS.find((c) => c.id === column)).title} now. ${ONLY[action]} Look at the board again.`;
  }
  return null;
}

/** The reason for a rejection, on one line, or an Error that says what is wrong. */
export function cleanReason(text) {
  const reason = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!reason) throw new Error('Say why you reject it. The reason goes on the issue.');
  if (reason.length > MAX_REASON) throw new Error(`Keep the reason under ${MAX_REASON} characters. It is ${reason.length} now.`);
  return reason;
}

/** The saved order, cut to the numbers that are accepted now; accepted ones that were not in it come last, by number. */
export function mergeOrder(saved, accepted) {
  const now = new Set(accepted);
  const kept = [...new Set(Array.isArray(saved) ? saved : [])].filter((n) => now.has(n));
  const rest = accepted.filter((n) => !kept.includes(n)).sort((a, b) => a - b);
  return [...kept, ...rest];
}

/** The order the page asks for: a list of whole numbers, or an Error. */
export function cleanOrder(list) {
  if (!Array.isArray(list) || list.length > 500 || !list.every((n) => Number.isInteger(n) && n > 0)) throw new Error('The order is not valid.');
  return list;
}
