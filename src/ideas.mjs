// The user's own ideas, read from the issues with the label `idea`. Pure functions only.
// An idea is an issue with `idea` and without `feedback`: one with both is a report from the app.
import { privateOnly } from './private-only.mjs';

const labelsOf = (issue) => issue.labels ?? [];

export const isIdea = (issue) => labelsOf(issue).includes('idea') && !labelsOf(issue).includes('feedback');
/** An idea that is not a ticket yet has no card on Board. */
export const isLoneIdea = (issue) => isIdea(issue) && !labelsOf(issue).includes('status:ticket');

/** The numbers in the labels "epic:<n>", in the order of the labels. "epic:abc" and "epic:" give nothing. */
const epicNumbers = (issue) => labelsOf(issue).map((l) => /^epic:(\d+)$/.exec(l.trim())?.[1]).filter(Boolean).map(Number);

/**
 * The ideas the Feedback tab shows, in groups: one per open epic that has ideas, in the order of `epics`
 * (the board's epics), and "No epic" (epic: null) last. Inside a group they keep the order they came in.
 * An idea goes under the first `epic:<n>` that is an open epic; any other label means No epic.
 */
export function buildIdeas({ issues, epics = [] }) {
  const open = new Map(epics.filter((e) => e.state === 'OPEN').map((e) => [e.number, e]));
  const groups = new Map();
  for (const i of issues.filter((x) => isLoneIdea(x) && x.state === 'OPEN').sort((a, b) => a.number - b.number)) {
    const epic = open.get(epicNumbers(i).find((n) => open.has(n))) ?? null;
    const key = epic?.number ?? null;
    if (!groups.has(key)) groups.set(key, { epic: epic && { number: epic.number, name: epic.name, url: epic.url }, items: [] });
    groups.get(key).items.push({
      number: i.number,
      name: i.title.replaceAll('`', '').trim(),
      url: i.url,
      body: i.body ?? '',
      createdAt: i.createdAt,
      epic: groups.get(key).epic,
    });
  }
  const order = [...open.keys(), null];
  return order.filter((k) => groups.has(k)).map((k) => groups.get(k));
}

/**
 * Why a click on Make ticket can't go through, or null. `issue` is the fresh issue from GitHub:
 * { number, labels, state }. Nothing is written to a repository that is not known to be private.
 */
export function ideaTicketBlocks(issue, isPrivate) {
  const refused = privateOnly(isPrivate, 'idea-ticket');
  if (refused) return refused;
  if (!issue || !isIdea(issue)) return 'That issue is not an idea.';
  if (issue.state !== 'OPEN') return `Idea #${issue.number} is closed. Only an open idea can become a ticket.`;
  if (labelsOf(issue).includes('status:ticket')) return `Idea #${issue.number} is a ticket already. Look at the board again.`;
  return null;
}

/** The title of an idea that becomes a ticket: IDEA-<number> · <title>, unless it starts with IDEA-<number> already. */
export function ticketTitle(number, title = '') {
  const t = title.replaceAll('`', '').trim();
  return new RegExp(`^IDEA-${number}(?!\\d)`).test(t) ? t : `IDEA-${number} · ${t}`;
}

export const MAX_IDEA = 2000;
const MAX_TITLE = 100;

/** What you can add, and the label it gets next to `idea`. */
export const ADD_KINDS = { idea: null, feedback: 'kind:feedback', bug: 'kind:bug' };

/** The kind that was chosen, or an Error. Nothing chosen is an idea. */
export function cleanKind(kind = 'idea') {
  if (!Object.hasOwn(ADD_KINDS, kind)) throw new Error('Choose what it is: an idea, feedback or a bug.');
  return kind;
}

/**
 * The line `**Part:**` of what is added, or '' when the module is left open. `modules` are the modules of the map that is shown,
 * so only a name that is on it goes to GitHub.
 */
export function partLine(part, modules = []) {
  if (part === undefined || part === '') return '';
  if (!modules.includes(part)) throw new Error('That part is not on the map any more. Choose it again.');
  return `**Part:** ${part}`;
}

/** The text of a new idea as it is sent, or an Error that says what is wrong. What could start HTML becomes a plain mark. */
export function cleanIdea(text) {
  const t = typeof text === 'string' ? text.trim() : '';
  if (!t) throw new Error('Type the idea first.');
  if (t.length > MAX_IDEA) throw new Error(`Keep the idea under ${MAX_IDEA} characters. It is ${t.length} now.`);
  return t.replace(/<(?=[a-z!/?])/gi, '‹');
}

/** Why an idea can't be sent to this repository, or null. Only a repository that is known to be private gets one. */
export const ideaBlocks = (isPrivate) => privateOnly(isPrivate, 'idea');

/** The first line of the text, white space joined, at most 100 characters: cut at a word, with "…" when something is left out. */
export function ideaTitle(text) {
  const line = String(text).trim().split(/\r?\n/)[0].replace(/\s+/g, ' ').trim();
  if (line.length <= MAX_TITLE) return line;
  const cut = line.slice(0, MAX_TITLE - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > 0 ? cut.slice(0, at) : cut).trimEnd()}…`;
}
