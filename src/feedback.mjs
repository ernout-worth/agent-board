// The reports from a project's app, read from the issues with the label `feedback`. Pure functions only.
// The status lives on the issue itself: `status:` labels, and whether it is closed and why.

import { buildIdeas, isIdea } from './ideas.mjs';
import { privateOnly } from './private-only.mjs';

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
 * `order` is the saved order of the accepted reports; one that is not in it comes last.
 * `epics` are the board's epics: what you added says which epic it is under.
 */
export function buildFeedback({ issues, isPrivate, cards = [], order = [], epics = [] }) {
  if (privateOnly(isPrivate, 'feedback')) return null;
  const epicOf = new Map(buildIdeas({ issues, epics }).flatMap((g) => g.items.map((x) => [x.number, g.epic])));
  // Your open ideas keep the order of today: by epic, as on Board, and by number inside it.
  const ideaRank = new Map([...epicOf.keys()].map((n, i) => [n, i]));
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
      page: source === 'app' ? pageOf(i.body) : null,
      epic: epic && { number: epic.number, name: epic.name, url: epic.url },
      createdAt: i.createdAt,
      closedAt: i.closedAt ?? null,
      ticket: card && column !== 'new' ? { id: card.id, key: card.key, column: card.column } : null,
    };
  });
  const rank = new Map(mergeOrder(order, items.filter((x) => x.source === 'app' && x.column === 'accepted').map((x) => x.number)).map((n, i) => [n, i]));
  const time = (x) => Date.parse(x.closedAt ?? x.createdAt) || 0;
  const COLUMN = { new: 0, accepted: 1, progress: 2, done: 3, rejected: 4 };
  // New on top. Accepted: the reports in your order, then your own. Done shows the newest first, like Done on Board.
  const within = (a, b) => {
    if (a.column === 'done') return time(b) - time(a);
    if (a.column !== 'accepted') return a.number - b.number;
    if (a.source !== b.source) return a.source === 'app' ? -1 : 1;
    return a.source === 'app' ? rank.get(a.number) - rank.get(b.number) : ideaRank.get(a.number) - ideaRank.get(b.number);
  };
  items.sort((a, b) => COLUMN[a.column] - COLUMN[b.column] || within(a, b));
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
