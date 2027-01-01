// Whose work an issue or a pull request is: the user's, someone else's, or not known. Pure functions only.
// The team starts nothing and the board merges nothing for what is not the user's, so anything in doubt is 'unknown'.
import { isFeedback, isTicket } from './feedback.mjs';

/**
 * The name of an account as the list in config.json writes it: a bot with `[bot]` after it, so a person with the same
 * name is someone else. Null when GitHub gave no account, also the one it puts in the place of a deleted one.
 */
export function accountOf(actor) {
  if (!actor?.login || actor.login === 'ghost' || !actor.__typename) return null;
  return actor.__typename === 'Bot' ? `${actor.login.replace(/\[bot\]$/i, '')}[bot]` : actor.login;
}

/**
 * What the answers below go by. `viewer` is the account the board reads the project with, as GitHub just said it, and
 * `isPrivate` what it says of the repository. The list is `writers` of the project in config.json, never of the repository.
 */
export function writersOf(project, { viewer, isPrivate } = {}) {
  const list = project.writers ?? [];
  const sound = Array.isArray(list) && list.every((name) => typeof name === 'string');
  return {
    viewer: viewer ?? null,
    isPrivate: isPrivate === true,
    list: sound ? list : [],
    ...(!sound && { problem: `The list "writers" of ${project.name} in config.json is not a list of names, so the board takes it as empty.` }),
  };
}

/** The accounts whose work and words count as the user's; none when GitHub did not say who the board reads with. */
export const accounts = ({ viewer, list }) => (viewer ? [...new Map([viewer, ...list].map((n) => [n.toLowerCase(), n])).values()] : []);

/** 'yours', 'other' or 'unknown' for one account. */
function whose(account, writers) {
  const yours = accounts(writers);
  if (!account || !yours.length) return 'unknown';
  return yours.some((n) => n.toLowerCase() === account.toLowerCase()) ? 'yours' : 'other';
}

export function issueWriter(issue, writers) {
  // In a private repository only people who were let in can set these labels: making the ticket was the user's yes.
  if (writers.isPrivate && isFeedback(issue) && isTicket(issue)) return 'yours';
  return whose(issue.author, writers);
}

/** A pull request from another repository can still be pushed to by its owner, so that account counts too. */
export function prWriter(pr, writers) {
  const opened = whose(pr.author, writers);
  if (pr.fromFork === false) return opened;
  if (pr.fromFork !== true) return 'unknown';
  const held = whose(pr.headOwner, writers);
  return [opened, held].find((w) => w === 'other') ?? [opened, held].find((w) => w === 'unknown') ?? 'yours';
}

/**
 * The issues and pull requests that are the user's, and `others`: one row for each open one that is not. A report of the
 * app that Input shows is in `onInput` instead: it has its place there, also when another account wrote it. Without
 * `writers` nobody asked whose they are, and all of them stay.
 */
export function split(issues, prs, writers) {
  const others = [];
  const onInput = [];
  if (!writers) return { issues, prs, others, onInput };
  const keep = (kind, writer) => (item) => {
    const said = writer(item, writers);
    if (said === 'yours') return true;
    // Input shows the reports of a private repository only, so in any other the report stays with the rest.
    const list = kind === 'issue' && writers.isPrivate && isFeedback(item) ? onInput : others;
    if (item.state === 'OPEN') list.push({ number: item.number, kind, title: item.title, account: item.author ?? null, unknown: said === 'unknown', createdAt: item.createdAt, url: item.url });
    return false;
  };
  const yours = { issues: issues.filter(keep('issue', issueWriter)), prs: prs.filter(keep('pr', prWriter)) };
  return { ...yours, onInput, others: others.sort((a, b) => a.number - b.number) };
}
