// A small change without a review (D346): the lead says "no review needed" for one commit of a pull request, and the board
// checks the limit. The project writes down which files it is for, in docs/conventions.md on its main branch. The word is
// kept in data/<project>/no-review/<pr>-<commit>.json on this computer, { pr, headSha, why, at }. In doubt the answer is no.
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { atWork } from './local.mjs';
import { isMergingFile, MERGING_FILES } from './merging-files.mjs';
import { createJson, readJsonDir } from './store.mjs';
import { prWriter } from './writers.mjs';

export const MAX_LINES = 30;
export const MAX_WHY = 300;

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

/**
 * The files no list can give away, in any folder: the agreements of the project, what goes live and who has to approve, the
 * checks, and what steers the agents.
 */
const NEVER = [
  /(^|\/)docs\/(conventions|releases|testing)\.md$/,
  /(^|\/)codeowners$/,
  /(^|\/)\.(github|claude|agents|codex|cursor|windsurf)(\/|$)/,
  /(^|\/)(claude|claude\.local|agents|agents\.override|gemini|contributing)\.md$/,
  /(^|\/)(\.cursorrules|\.windsurfrules|\.mcp\.json|\.clinerules|\.aider\.conf\.yml)$/,
  /(^|\/)\.(clinerules|junie|kiro|roo|claude-plugin)(\/|$)/,
  /(^|\/)(qwen|skill)\.md$/,
  // Decisions of the user that the agents follow.
  /(^|\/)docs\/(security[\w-]*\.md$|adr\/|map\.md$|map\/)/,
];

/** `own` says the project is the board's own folder, as in `autoMergeBlocks`: there its rules for merging and its team too. */
const never = (path, own) => {
  const low = path.toLowerCase();
  return NEVER.some((pattern) => pattern.test(low))
    // Also a file of the list in a folder of its own: in doubt the answer is no.
    || (own !== false && (low.startsWith('team/') || isMergingFile(low) || MERGING_FILES.some((file) => low.endsWith(`/${file}`))));
};

/** What an earlier report can hold it for: the card then says why it still needs a review. */
const EARLIER = ['finding', 'verdict', 'question'];

/** Why an earlier review keeps this pull request from going without one, when nothing else does: words for the card. */
export function earlierHolds(card, facts) {
  const why = noReviewBlocks(card, facts);
  return why.length && why.every((b) => EARLIER.includes(b.id)) ? why.map((b) => b.text).join(' ') : null;
}

/** Whether a report, about whatever commit, may still hold an important finding that is open. One that can't be read may. */
const holdsImportant = (report) => !Array.isArray(report.findings) || report.findings.some((f) => !f || typeof f !== 'object' || (f.severity !== 'minor' && f.severity !== 'question' && f.status !== 'resolved'));

/**
 * Why this pull request can't go without a review: [{ id, text }], empty when it can. Pure: everything it goes by is given.
 * `card` is a card of the board with a pull request and `cards` are all of them. `list` is what `noReviewListOf` gave of the
 * main branch, `writers` says whose work it is, `own` that the project is the board's own folder (not given counts as yes),
 * `unread` that the board could not read something it needs, and `earlier` the reports about this pull request that the card
 * no longer carries. This holds for the word and for the card; a merge asks `mergeWithoutReviewBlocks` too.
 */
export function noReviewBlocks(card, { cards = [card], list = [], writers = null, own, unread = false, earlier = [], now = Date.now() } = {}) {
  const { pr } = card;
  const why = [];
  const add = (id, text) => why.push({ id, text });
  const files = Array.isArray(pr.files) ? pr.files : [];

  if (pr.state !== 'OPEN') add('closed', 'This pull request is not open.');
  if (pr.intoMain !== true) add('branch', 'It goes into another branch than the main one.');
  if (unread) add('unread', "The board can't read everything it needs to decide this.");
  if (!list.length) add('list', 'The project names no files that may go without a review.');
  if (pr.filesComplete !== true || !files.length || files.length !== pr.changedFiles) add('files', "The board can't see all files of this pull request.");
  if (list.length && files.some((f) => !onList(f, list))) add('off-list', 'It changes a file that is not on the list of the project.');
  if (files.some((f) => never(f, own))) add('never', 'It changes a file that always needs a review.');
  if (!Number.isInteger(pr.additions) || !Number.isInteger(pr.deletions) || pr.additions + pr.deletions > MAX_LINES) add('lines', `It changes more than ${MAX_LINES} lines.`);
  if (pr.filesMoved !== false) add('moved', 'It moves a file.');
  if (pr.filesWithoutLines !== false) add('no-lines', 'It changes a file that can’t be read line by line.');
  // As auto-merge has it: one who is at work can still find something, and a report the board refused may hold it already.
  if (card.reviewers?.some((s) => atWork(s, now)) || [card.reviewerWork, card.securityWork].some((w) => w?.why || w?.state === 'working')) add('reviewer', 'A reviewer is still at it, or left a report the board did not take.');
  // A list GitHub cut off may hide a failing check or a sensitive ticket.
  if (pr.restComplete !== true) add('rest', "The board can't see all checks or tickets of this pull request.");
  if (card.reportCurrent) add('reviewed', 'There is a report about the newest commit, and that goes first.');
  const before = [card.report, ...earlier].filter((r) => r && r.headSha !== pr.headSha);
  if (before.some(holdsImportant)) add('finding', 'A review of an earlier commit has an important finding that is still open.');
  // In doubt no: also a report without a verdict.
  if (before.some((r) => r.wouldMerge !== true)) add('verdict', 'A review of an earlier commit would not merge it.');
  if (before.some((r) => Array.isArray(r.findings) && r.findings.some((f) => f?.severity === 'question' && f.status !== 'resolved'))) add('question', 'A review of an earlier commit has a question that is still open.');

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

/**
 * Why it can't be merged without a review at this moment: the limit, then that at least one check really ran and passed, and
 * that the change can be shown whole. `change` is what `readChange` gave; without it the answer is no.
 */
export function mergeWithoutReviewBlocks(card, { change = null, ...facts } = {}) {
  const why = noReviewBlocks(card, facts);
  if (!card.pr.checks?.some((c) => c.result === 'SUCCESS')) why.push({ id: 'no-check', text: 'No check ran and passed on this commit.' });
  if (!shownChange(change, card.pr)) why.push({ id: 'unshown', text: 'The board can’t show the whole change.' });
  return why;
}

/** What `noReviewBlocks` is given for one pull request, from what the board was built with (`board.noReviewFacts`). */
export const factsFor = ({ list, writers, own, unread, unreadReports = [] } = {}, pr, cards) => ({ cards, list, writers, own, unread: Boolean(unread) || unreadReports.includes(String(pr.number)) });

const MERGED = /^merged-(\d+)-([0-9a-f]+)\.json$/i;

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
  // The merges the board did without a review, by pull request.
  const merged = {};
  const lost = (name) => `The board can’t read data/${id}/no-review/${name}, the record of a merge without a review.`;
  for (const { value } of await readJsonDir(dirOf(root, id), { match: MERGED, check: (r) => (isRecord(r) ? null : 'is no record'), line: lost, unread: notices, folderLine: () => null })) merged[value.pr] = value;
  return { words, merged, notices: notices.filter(Boolean) };
}

/** Writes down that the board merged this pull request without a review, so that a look back can count them. */
export async function saveUnreviewedMerge(root, id, { pr, headSha, why, at = new Date().toISOString() }) {
  await mkdir(dirOf(root, id), { recursive: true });
  await createJson(join(dirOf(root, id), `merged-${Number(pr)}-${headSha.replace(/[^0-9a-f]/gi, '')}.json`), { pr, headSha, why, at });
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
  if (!files.every((f) => typeof f.patch === 'string' && f.patch && !f.odd && !['renamed', 'copied'].includes(f.status))) return null;
  const count = (sign) => files.reduce((sum, f) => sum + f.patch.split('\n').filter((l) => l.startsWith(sign)).length, 0);
  return count('+') === pr.additions && count('-') === pr.deletions ? files : null;
}

/** What the user looked at, in one word: the branch it goes into, and every file with its lines. The click sends it back. */
export const changePrint = (files, pr) => createHash('sha256').update(JSON.stringify([pr.baseRefName, (files ?? []).map((f) => [f.path, f.patch]).sort(([a], [b]) => (a < b ? -1 : 1))])).digest('hex');
