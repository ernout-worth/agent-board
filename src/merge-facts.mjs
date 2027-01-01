// What the board knows when it decides about merging, and the rules put on a board with it (AB-333). The server, `status`
// and the demo all come here. Why a pull request waits is decided in src/actions.mjs, from what is given to it.
import { realpath, stat } from 'node:fs/promises';
import { autoMergeBlocks, mainBlock } from './actions.mjs';
import { readAttempts, readMerges, readStuck } from './auto.mjs';
import { applyAutoFix } from './auto-fix.mjs';
import { withFoundEpics } from './board.mjs';
import { brokenFixes } from './fixes.mjs';
import { liveOf } from './live.mjs';
import { placeCards } from './merge-order.mjs';
import { applyOwnTickets, readOwnTickets } from './own-tickets.mjs';
import { dirOf, readRemembered, readSettings } from './project.mjs';
import { roleOn } from './team.mjs';
import { holdWaits } from './waits.mjs';

/**
 * What auto-fix does on a board that was just built (src/auto-fix.mjs): the columns and marks of the cards, and the decisions
 * that need a request. `attempts` can be given by the demo, which writes nothing. `blocked` and `failed` as in `applyAutoFix`.
 * Gives { send, notices, ownTickets, attempts, broken }: the last two are what `setAutoMerge` goes by.
 */
async function autoFix(cards, { project, root, on, fixes, attempts = null, ownTickets = null, blocked = false, failed = null, pause }) {
  // Before anything that goes by the findings: one with its own ticket doesn't go back and doesn't count (D95).
  const own = ownTickets ? { records: ownTickets, notices: [] } : await readOwnTickets(root, project.id);
  applyOwnTickets(cards, own.records);
  const read = attempts ? { attempts, broken: new Set(), notices: [] } : await readAttempts(root, project.id);
  if (!attempts) {
    const fixFiles = await brokenFixes(root, project.id);
    for (const pr of fixFiles.broken) read.broken.add(pr);
    read.notices.push(...fixFiles.unread);
  }
  const send = applyAutoFix(cards, { on, attempts: read.attempts, fixes, code: project.code ?? project.id, blocked, failed: failed ?? (await readStuck(root, project.id)), broken: read.broken, pause });
  // Only auto-fix goes by these: no part of a card that a page gets.
  for (const card of cards) delete card.ownRecords;
  return { send, notices: [...read.notices, ...own.notices], ownTickets: own.records, attempts: read.attempts, broken: read.broken };
}

/**
 * Puts on every card in "Your review" whether the board may merge it by itself: `card.autoMerge` = { on, blocks }. For the page and for
 * `status`, after `autoFix` (`fixing` is what that gave) and `holdWaits`. `releases` is what docs/releases.md says, null without one.
 * `circles` is what `holdWaits` gave, `waitsUnread` whether some advice to wait can't be read. `merging` is what `readMerging` gave, and
 * `again` by pull request why the last look could not go on. `main` is what `withLastMerge` gave; does a check fail there,
 * then the card has `mainFails`, also with auto-merge off. A ticket in Done that the board merged gets `mergedByBoard`: when.
 * `position`, `own` and `specialist` are for `autoMergeBlocks` (AB-258); what is missing of them holds.
 */
export function setAutoMerge(cards, { on, position, rolloutsUnread = false, own, specialist, fixing, pause, releases = null, releasesUnread = null, waitsUnread = false, circles = [], blocked = false, merging = NO_MERGING, again = {}, main = null }) {
  // A document that is there without its text says nothing about its environments.
  const unread = blocked || rolloutsUnread || waitsUnread || merging.sensitiveUnread || Boolean(releasesUnread) || Boolean(releases && releases.doc?.text == null);
  const onMain = mainBlock(main);
  for (const card of cards.filter((c) => c.column === 'review' && c.pr)) {
    if (onMain?.failing) card.mainFails = `A check on ${main.name} fails.`;
    const { number } = card.pr;
    const facts = { cards, goesBack: fixing.send.has(number), attempts: fixing.attempts[number], pause, environments: [...(releases?.environments ?? []), ...(releases?.unreadable ?? [])], round: circles.some((c) => c.prs.includes(number)), unread: unread || fixing.broken.has(number) || merging.broken.has(number),
      sensitiveSeen: merging.sensitive, largeSeen: merging.large, own, specialist, rulesSeen: merging.rules, tried: merging.merges[number]?.findLast((m) => m.headSha === card.pr.headSha), again: again[number], main: onMain };
    const blocks = (at) => autoMergeBlocks(card, { ...facts, position: at });
    // `goes`: whether it would merge on each position, for the question before a wider one. As `mayMerge`: `again` alone holds nothing.
    const goes = (at) => blocks(at).every((b) => b.id === 'again');
    card.autoMerge = { on: Boolean(on), position, specialist, blocks: blocks(position), goes: { ordinary: goes('ordinary'), all: goes('all') } };
  }
  for (const card of cards.filter((c) => c.column === 'done' && c.pr?.state === 'MERGED')) {
    const merged = merging.merges[card.pr.number]?.find((m) => m.result === 'merged');
    if (!merged) continue;
    card.mergedByBoard = merged.doneAt ?? merged.at;
    // What the file of the try says, for the line in the panel (AB-258). One from before has none of it.
    const ticket = merged.tickets?.find((t) => t.number === card.number);
    card.mergedRecord = { position: merged.position, sensitive: ticket?.sensitive === true, large: ticket?.large === true, securityReport: merged.securityReport === true, specialist: merged.specialist };
  }
}

const NO_MERGING = { merges: {}, broken: new Set(), sensitive: [], large: [], rules: [], sensitiveUnread: false, notices: [] };

/** The numbers the memory has as `key`: 'sensitive' or 'large'. */
const numbersOf = (tickets, key) => Object.entries(tickets).filter(([, t]) => t[key] != null).map(([n]) => Number(n));

/**
 * What `setAutoMerge` needs of the merges the board tried and of the tickets that were ever sensitive or large. The server and the
 * demo give what they keep themselves.
 */
export async function readMerging(root, id, { read = readMerges(root, id), sensitive = readRemembered(root, id, null) } = {}) {
  const [{ merges, broken = new Set(), notices = [] }, seen] = await Promise.all([read, sensitive]);
  return { merges, broken, sensitive: numbersOf(seen.tickets, 'sensitive'), large: numbersOf(seen.tickets, 'large'), rules: numbersOf(seen.tickets, 'rules'), sensitiveUnread: Boolean(seen.unread), notices: [...notices, ...(seen.unread ? [seen.unread] : [])] };
}

/** Whether the project's folder is the board's own, as far as that can be told: not knowing counts as yes (AB-258). */
export async function isBoardsOwn(project, root) {
  try {
    const [a, b] = await Promise.all([realpath(dirOf(project, root)), realpath(root)]);
    const [x, y] = await Promise.all([stat(a), stat(b)]);
    return x.dev === y.dev && x.ino === y.ino;
  } catch {
    return true;
  }
}

/**
 * The position the board merges by (AB-259). The widest one is looked at again here, so that it holds also before the server
 * has put it back, and for `status`: not accepted for live and not surely "not live" counts as ordinary tickets. Where the
 * document or the builds can't be read, `rolloutsUnread` says that nothing merges.
 */
function positionFacts(auto, releases, releasesUnread) {
  if (auto.merge.all !== true) return { position: 'ordinary' };
  const live = liveOf({ releases, releasesUnread, notLive: auto.notLive });
  const rolloutsUnread = live.unread || Boolean(releases?.error);
  if (!rolloutsUnread && !auto.merge.forLive && live.is !== 'not-live') return { position: 'ordinary' };
  return { position: 'all', rolloutsUnread };
}

/** What `setAutoMerge` needs to know of the project itself for the position of auto-merge. */
async function mergeFacts(project, root, auto, releases, releasesUnread) {
  // Settings that can't be read count as a specialist: then a sensitive ticket waits for that report.
  const specialist = await readSettings(root).then((settings) => roleOn(project, 'security', settings), () => true);
  return { ...positionFacts(auto, releases, releasesUnread), own: await isBoardsOwn(project, root), specialist };
}

/** What `applyRules` can't do without. A fact that is not there would read as "no", and a rule for merging would let through what it should hold. */
const NEEDED = ['project', 'root', 'board', 'local', 'auto', 'pause', 'blocked', 'remembered', 'releases', 'releasesUnread', 'main'];

/**
 * Puts the rules on a board that was just built, the one place for the page and for `status` (D283): what goes back to the coder, what is
 * advised to wait and what may merge by itself, in this order, and each brief with the epic the board found. Changes the cards.
 * Both give all of `NEEDED`, null for what is not there: `local` is what `readLocal` gave, `auto` the switches, `pause` the pause, `blocked`
 * whether something of the project could not be read, `remembered` which tickets were ever sensitive or large, `releases` and `releasesUnread`
 * docs/releases.md or why it can't be read, `main` what `withLastMerge` gave.
 * What only the server knows: `old`, what it has of GitHub was saved before this start, so nothing goes by itself (AB-249, AB-265);
 * `failed`, why its last try to send something back failed, which `status` reads from disk; `again`, by pull request why its last look
 * could not go on. The demo writes nothing: `invented` is its own { attempts, ownTickets, merges }.
 * Gives { fixing, circles, merging, briefs }: what `autoFix`, `holdWaits`, `readMerging` and `withFoundEpics` gave.
 */
export async function applyRules(given) {
  const missing = NEEDED.filter((name) => given[name] === undefined);
  if (missing.length) throw new TypeError(`The rules of the board need ${missing.join(', ')}.`);
  const { project, root, board, local, auto, pause, blocked, remembered, releases, releasesUnread, main, old = false, failed = null, again = {}, invented = null } = given;
  // Before anything that goes by the column: a card that goes back to the coder is in Building at once (D90).
  const fixing = await autoFix(board.cards, { project, root, on: auto.fix.on && !old, fixes: local.fixes, attempts: invented?.attempts, ownTickets: invented?.ownTickets, blocked, failed, pause });
  // Which pull requests the lead advised to merge later (AB-206).
  const circles = holdWaits(board.cards, local.waits, board.closed);
  // The one sequence of the pull requests, with the orders of the lead (AB-278).
  placeCards(board.cards, local.mergeOrder, local.waits);
  // Whether each may merge by itself, and why not (D76, D77).
  const merging = await readMerging(root, project.id, { ...(invented && { read: invented.merges }), sensitive: remembered });
  // Old data: what was known then of the checks on the main branch counts as not known (AB-249).
  setAutoMerge(board.cards, { on: auto.merge.on && !old, ...(await mergeFacts(project, root, auto, releases, releasesUnread)), fixing, pause, releases, releasesUnread, waitsUnread: local.waitsUnread, circles, blocked, merging, again, main: old ? null : main });
  return { fixing, circles, merging, briefs: withFoundEpics(local.briefs, board.forgotten) };
}
