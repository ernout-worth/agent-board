// A small change without a review (D346): the lead says "no review needed" for one commit of a pull request, and the board
// checks the limit. The project writes down which files it is for, in docs/conventions.md on its main branch. The word is
// kept in data/<project>/no-review/<pr>-<commit>.json on this computer, { pr, headSha, why, at }. In doubt the answer is no.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MERGING_FILES } from './actions.mjs';
import { createJson, readJsonDir } from './store.mjs';
import { prWriter } from './writers.mjs';

export const MAX_LINES = 30;
export const MAX_WHY = 300;

const CONVENTIONS = 'docs/conventions.md';

/** One entry of the list: a file, or a folder with or without its slash. No pattern, and nothing that leads elsewhere. */
const entryOf = (text) => {
  const path = text.replace(/\/$/, '');
  const parts = path.split('/');
  return path && !/[*?\[\]{}<>\\\s]/.test(path) && parts.every((p) => p && p !== '.' && p !== '..') ? path : null;
};

/**
 * The files and folders of the line `No review for:` under `## This project`, from the text of docs/conventions.md.
 * Empty without that line, and with a line that can't be read: more than names between backticks, a second line, or a
 * line that goes on below. What came instead of the text (`{ unread }`, null) gives an empty list too.
 */
export function noReviewListOf(text) {
  if (typeof text !== 'string') return [];
  const lines = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '').split(/\r?\n/);
  const said = [];
  let inside = false;
  let fenced = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return;
    const heading = line.match(/^(#{1,6}) +(.+?) *#*\s*$/);
    if (heading) {
      if (heading[1].length <= 2) inside = heading[1].length === 2 && /^this project$/i.test(heading[2]);
      return;
    }
    const found = inside && line.match(/^\s*(?:[-*+] +)?[*_]*No review for[*_]*\s*:[*_]*(.*)$/i);
    if (found) said.push({ value: found[1], next: lines[i + 1] ?? '' });
  });
  if (said.length !== 1) return [];
  const [{ value, next }] = said;
  // The next line is a list item, a heading, a label or empty: anything else would belong to this line.
  if (next.trim() && !/^(?:[-*+] |#{1,6} |[*_]*[A-Z][\w ]*[*_]*:)/.test(next)) return [];
  const names = [...value.matchAll(/`([^`]*)`/g)].map((m) => entryOf(m[1]));
  const between = value.replace(/`[^`]*`/g, ' ').replace(/\band\b|[,.;]/g, ' ');
  return between.trim() || names.some((n) => n == null) ? [] : names;
}

const onList = (path, list) => list.some((entry) => path === entry || path.startsWith(`${entry}/`));

/** A file that no list can give away. `own` says the project is the board's own folder, as in `autoMergeBlocks`. */
const never = (path, own) => {
  const low = path.toLowerCase();
  return low === CONVENTIONS || low === '.github' || low.startsWith('.github/') || low.split('/').at(-1) === 'codeowners'
    || (own !== false && [...MERGING_FILES, 'src/no-review.mjs'].includes(low));
};

/**
 * Why this pull request can't go without a review: [{ id, text }], empty when it can. Pure: everything it goes by is given.
 * `card` is a card of the board with a pull request and `cards` are all of them. `list` is what `noReviewListOf` gave of the
 * main branch, `writers` says whose work it is, `own` that the project is the board's own folder (not given counts as yes),
 * and `unread` that the board could not read something it needs. Whether the change can be shown is `shownChange`.
 */
export function noReviewBlocks(card, { cards = [card], list = [], writers = null, own, unread = false } = {}) {
  const { pr } = card;
  const why = [];
  const add = (id, text) => why.push({ id, text });
  const files = Array.isArray(pr.files) ? pr.files : [];

  if (pr.state !== 'OPEN') add('closed', 'This pull request is not open.');
  if (unread) add('unread', "The board can't read everything it needs to decide this.");
  if (!list.length) add('list', 'The project names no files that may go without a review.');
  if (pr.filesComplete !== true || !files.length || files.length !== pr.changedFiles) add('files', "The board can't see all files of this pull request.");
  if (list.length && files.some((f) => !onList(f, list))) add('off-list', 'It changes a file that is not on the list of the project.');
  if (files.some((f) => never(f, own))) add('never', 'It changes a file that always needs a review.');
  if (!Number.isInteger(pr.additions) || !Number.isInteger(pr.deletions) || pr.additions + pr.deletions > MAX_LINES) add('lines', `It changes more than ${MAX_LINES} lines.`);
  if (pr.filesMoved !== false) add('moved', 'It moves a file.');

  const same = cards.filter((c) => c.pr?.number === pr.number || c.otherPrs?.some((p) => p.number === pr.number));
  const numbers = new Set(same.map((c) => c.number).filter((n) => n != null));
  if (!numbers.size) add('no-ticket', "This pull request has no ticket, so the board can't tell whether it is sensitive.");
  if (same.some((c) => c.sensitive || c.prSensitive || c.large || c.prLarge)) add('flagged', 'Its ticket is or was sensitive or large.');
  if (same.some((c) => c.ticketDoubts?.length) || (pr.closes ?? []).some((n) => !numbers.has(n))) add('doubt', "The board can't tell for sure which tickets this is for, or whether they are sensitive.");
  if (same.some((c) => c.securityReview || c.securityReport || c.securityUnreadable || c.securitySessions?.length)) add('security', 'The security specialist has a part in this one.');
  // The tickets on the board are the user's already (`split`), so only the pull request itself is left to ask about.
  if (!writers || prWriter(pr, writers) !== 'yours') add('writer', "The board can't tell that this is your own work.");
  return why;
}

const dirOf = (root, id) => join(root, 'data', id, 'no-review');
const NAME = /^(\d+)-([0-9a-f]+)(?:-\d+)?\.json$/i;
const oneLine = (why) => typeof why === 'string' && why.trim().length > 0 && why.length <= MAX_WHY && !/[\r\n\u2028\u2029]/.test(why);
const isRecord = (r) => Boolean(r) && Number.isInteger(r.pr) && typeof r.headSha === 'string' && oneLine(r.why) && !Number.isNaN(Date.parse(r.at));

/** The words of the lead by pull request, oldest first, and a notice for each file that can't be read: it counts for nothing. */
export async function readNoReview(root, id) {
  const words = {};
  const notices = [];
  const line = (name) => `The board can’t read data/${id}/no-review/${name}, so that pull request waits for a review.`;
  for (const { value } of await readJsonDir(dirOf(root, id), { match: NAME, check: (r) => (isRecord(r) ? null : 'is no record'), line, unread: notices })) (words[value.pr] ??= []).push(value);
  for (const list of Object.values(words)) list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { words, notices };
}

/** Saves the word of the lead for the newest commit of a pull request. A file is never replaced. */
export async function saveNoReview(root, id, { pr, headSha, why, at = new Date().toISOString() }) {
  const record = { pr, headSha, why, at };
  if (!isRecord(record) || !/^[0-9a-f]{40}$/i.test(headSha)) throw new Error(`A word without a review needs the pull request, its commit and one line of at most ${MAX_WHY} characters that says why.`);
  await mkdir(dirOf(root, id), { recursive: true });
  for (let n = 1; ; n++) if (await createJson(join(dirOf(root, id), `${Number(pr)}-${headSha}${n === 1 ? '' : `-${n}`}.json`), record)) return record;
}

/** The newest word for the commit the pull request is at now, or null: a new commit takes it away. */
export const wordFor = (words, pr) => words?.[pr.number]?.findLast((r) => r.headSha === pr.headSha) ?? null;

/**
 * The change as the card shows it: the files of `readChange`, or null when it can't be shown whole. Every file of the pull
 * request has to be there once with its lines, and they have to add up to what GitHub says of the pull request.
 */
export function shownChange(files, pr) {
  if (!Array.isArray(files) || files.length !== pr.files?.length) return null;
  if (!pr.files.every((path) => files.filter((f) => f.path === path).length === 1)) return null;
  if (!files.every((f) => typeof f.patch === 'string' && f.patch && !['renamed', 'copied'].includes(f.status))) return null;
  const count = (sign) => files.reduce((sum, f) => sum + f.patch.split('\n').filter((l) => l.startsWith(sign)).length, 0);
  return count('+') === pr.additions && count('-') === pr.deletions ? files : null;
}
