// The reports from a project's app, read from the issues with the label `feedback`. Pure functions only.
// The status lives on the issue itself: `status:` labels, and whether it is closed and why.

import { buildIdeas, isIdea } from './ideas.mjs';
import { privateOnly } from './private-only.mjs';
import { starsOf } from './stars.mjs';

const COLUMN_NAMES = { new: 'New', accepted: 'Accepted', progress: 'In progress', done: 'Done', rejected: 'Rejected' };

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

/** "kind:bug" is a bug, whatever else; what you added can say it is feedback; a report from the app is feedback otherwise. */
export function inputKind(issue) {
  const labels = issue.labels ?? [];
  if (labels.includes('kind:bug')) return 'bug';
  return isFeedback(issue) || labels.includes('kind:feedback') ? 'feedback' : 'idea';
}

/** The page of the app a report is about, when its text says so on a line "Page: …". */
const pageOf = (body) => /^[ \t>*_-]*Page[*_]*[ \t]*:[*_ \t]*([^\r\n]*)/im.exec(body ?? '')?.[1].replace(/(?<![*_\s])[*_\s]+$/, '').slice(0, 60) || null;

/**
 * What Input shows, or null: `items` is one list of the reports from the app and of what you added yourself, in the order of
 * the page. A repository that is not private (or not known to be) gives nothing, even with reports; a private one always has
 * the screen, so the first idea can be typed: what people write in an app does not belong on a public page.
 * `cards` are the board's cards, so what became a ticket shows its key and where it is.
 * `order` is the order you once gave by hand: it only decides between rows with the same stars.
 * `epics` are the board's epics: what you added says which epic it is under.
 */
export function buildFeedback({ issues, isPrivate, cards = [], order = [], epics = [] }) {
  if (privateOnly(isPrivate, 'feedback')) return null;
  const epicOf = new Map(buildIdeas({ issues, epics }).flatMap((g) => g.items.map((x) => [x.number, g.epic])));
  const open = new Map(epics.filter((e) => e.state === 'OPEN').map((e) => [e.number, e]));
  const items = issues.filter((i) => isFeedback(i) || isIdea(i)).map((i) => {
    const card = cards.find((c) => c.number === i.number);
    const source = isFeedback(i) ? 'app' : 'user';
    const column = feedbackColumn(i);
    // An idea that became a ticket keeps its label epic:<n>.
    const epic = source === 'app' ? null : (epicOf.get(i.number) ?? open.get(card?.epic) ?? null);
    return {
      number: i.number,
      name: nameOf(i.title),
      url: i.url,
      body: i.body ?? '',
      source,
      type: inputKind(i),
      // You added it yourself, so there is nothing to accept.
      column: source === 'user' && column === 'new' ? 'accepted' : column,
      level: labelValue(i.labels, 'level'),
      env: labelValue(i.labels, 'env'),
      stars: starsOf(i.labels),
      page: source === 'app' ? pageOf(i.body) : null,
      epic: epic && { number: epic.number, name: epic.name, url: epic.url },
      createdAt: i.createdAt,
      closedAt: i.closedAt ?? null,
      ticket: card && column !== 'new' ? { id: card.id, key: card.key, column: card.column } : null,
    };
  });
  const rank = new Map(order.map((n, i) => [n, i]));
  const rankOf = (x) => rank.get(x.number) ?? order.length;
  const time = (x) => Date.parse(x.closedAt ?? x.createdAt) || 0;
  const newest = (a, b) => time(b) - time(a) || b.number - a.number;
  // First what has no stars yet, then what you gave stars, then Done (newest first, like Done on Board) and Rejected.
  const group = (x) => (x.column === 'done' ? 2 : x.column === 'rejected' ? 3 : x.stars ? 1 : 0);
  const within = (a, b) => {
    if (group(a) === 3) return a.number - b.number;
    if (group(a) !== 1) return newest(a, b);
    return b.stars - a.stars || rankOf(a) - rankOf(b) || newest(a, b);
  };
  items.sort((a, b) => group(a) - group(b) || within(a, b));
  return { items };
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
    return `#${issue.number} is in ${COLUMN_NAMES[column]} now. ${ONLY[action]} Look at the board again.`;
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
