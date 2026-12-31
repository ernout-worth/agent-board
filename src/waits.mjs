// The lead's advice to merge a pull request later (AB-206, AB-279): data/<project>/waits/<PR number>.json, on this computer only.
// It holds nothing back: the board only doesn't ask the user yet. It says one of three things, for as long as that holds:
// `on`, another pull request that is open; `issue`, a ticket without one that is not done yet; `step: true`, something of the user's own.
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { readJsonDir, saveJson } from './store.mjs';
import { ticketTurn } from './turns.mjs';

export const REASON_MAX = 160;
const dirOf = (root, id) => join(root, 'data', id, 'waits');
const fileOf = (root, id, pr) => join(dirOf(root, id), `${pr}.json`);
const isPr = (n) => Number.isInteger(n) && n > 0;

/** { waits: { [PR number]: { pr, on | issue | step, ticket, reason, at } }, notices }. A file that can't be read is named, and hides nothing. */
export async function readWaits(root, id) {
  const waits = {};
  const notices = [];
  const unread = (where, what) => `The advice to wait in ${where} can’t be read, so ${what} for you as usual.`;
  const prOf = (name) => Number.parseInt(name, 10);
  const found = await readJsonDir(dirOf(root, id), {
    match: /^[1-9]\d*\.json$/,
    check: (wait, name) => (wait?.pr === prOf(name) && [isPr(wait.on), isPr(wait.issue), wait.step === true].filter(Boolean).length === 1 && typeof wait.reason === 'string' && wait.reason.trim() ? null : 'is no advice'),
    line: (name) => unread(`data/${id}/waits/${name}`, `PR #${prOf(name)} asks`),
    folderLine: (code) => unread(`data/${id}/waits (${code})`, 'every pull request asks'),
    unread: notices,
  });
  for (const { value } of found) waits[value.pr] = value;
  return { waits, notices };
}

export async function writeWait(root, id, wait) {
  await mkdir(dirOf(root, id), { recursive: true });
  await saveJson(fileOf(root, id, wait.pr), wait);
}

/** True when there was one to take away. */
export async function removeWait(root, id, pr) {
  if (!isPr(pr)) throw new Error('Give the number of the pull request.');
  return rm(fileOf(root, id, pr)).then(() => true, (e) => {
    if (e.code === 'ENOENT') return false;
    throw e;
  });
}

const openCardsOf = (cards, pr) => cards.filter((c) => c.pr?.state === 'OPEN' && c.pr.number === pr);
const refOf = (card) => card.key ?? (card.number ? `#${card.number}` : `PR #${card.pr.number}`);

const openPrOf = (card) => (card?.pr?.state === 'OPEN' ? card.pr.number : null);
/** The card of a ticket that is not done yet, or nothing: what is closed or merged holds nobody. */
const unfinished = (cards, number) => cards.find((c) => c.number === number && c.column !== 'done');

/**
 * What an advice waits for, as nodes of one graph: a pull request is its number, a ticket without an open one is "#<number>". An
 * advised pull request waits for what its advice names; such a ticket waits for what it depends on, as it can't be built before that.
 */
function nextOf(cards, waits, node, orders = []) {
  const nodeOf = (card) => (card ? [openPrOf(card) ?? `#${card.number}`] : []);
  if (typeof node === 'string') return (unfinished(cards, Number(node.slice(1)))?.waitsOn ?? []).flatMap((d) => (d.number ? nodeOf(unfinished(cards, d.number)) : []));
  // An order of the lead (AB-278) makes a pull request wait for the open one before it. Only `waitFor` gives the orders: an
  // order never counts where advice is taken away for going round.
  // A merged one in between is walked through.
  const before = orders.flatMap(({ prs }) => (prs.indexOf(node) > 0 ? [prs[prs.indexOf(node) - 1]] : []));
  const wait = waits[node];
  if (!wait || !openCardsOf(cards, node).length) return before;
  if (wait.on) return openCardsOf(cards, wait.on).length ? [...before, wait.on] : before;
  return wait.issue ? [...before, ...nodeOf(unfinished(cards, wait.issue))] : before;
}

/** Everything that `node` waits for, also through others. */
function reachOf(cards, waits, node, orders) {
  const found = new Set();
  const todo = [...nextOf(cards, waits, node, orders)];
  while (todo.length) {
    const at = todo.pop();
    if (found.has(at)) continue;
    found.add(at);
    todo.push(...nextOf(cards, waits, at, orders));
  }
  return found;
}

/**
 * The advice that goes round, one { prs, tickets } per circle. Only what is open or not done holds the next one: `waitFor` refuses a
 * circle, but a pull request that is opened again, a dependency that is added later, two commands at once or a file of its own can
 * still make one.
 */
function circlesOf(cards, waits) {
  const circles = [];
  const placed = new Set();
  for (const start of Object.keys(waits).map(Number).sort((a, b) => a - b)) {
    if (placed.has(start)) continue;
    const reach = reachOf(cards, waits, start);
    if (!reach.has(start)) continue;
    const members = [...reach].filter((node) => reachOf(cards, waits, node).has(start));
    for (const node of members) placed.add(node);
    circles.push({ prs: members.filter((n) => typeof n === 'number').sort((a, b) => a - b), tickets: members.filter((n) => typeof n === 'string').map((n) => Number(n.slice(1))).sort((a, b) => a - b) });
  }
  return circles;
}

/** A pull request by its tickets, with its number next to them; only the number when it has none. */
const namedBy = (cards, pr) => {
  const refs = openCardsOf(cards, pr).map(refOf).filter((ref) => ref !== `PR #${pr}`);
  return refs.length ? `${refs.join(', ')} (PR #${pr})` : `PR #${pr}`;
};

/** { prs: their numbers, text: who waits for whom, notice: the line on the page } of one circle. */
function goesRound(cards, { prs, tickets }) {
  const names = [...prs.map((pr) => namedBy(cards, pr)), ...tickets.map((n) => refOf(unfinished(cards, n)))];
  const one = names.length === 1;
  const text = one ? `${names[0]} waits for itself` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)} wait for each other`;
  return { prs, text, notice: `The advice to wait goes round: ${text}, so ${one ? 'it asks' : 'they ask'} for you as usual.` };
}

/**
 * The advice as pairs { pr, on } of two open pull requests, also when a ticket without one stands between them. Advice that
 * goes round counts for none. The order of merging places pull requests by these (AB-278).
 */
export function advicePairs(cards, waits = {}) {
  const round = new Set(circlesOf(cards, waits).flatMap((c) => c.prs));
  return Object.keys(waits).map(Number).filter((pr) => !round.has(pr)).flatMap((pr) => {
    const found = new Set(nextOf(cards, waits, pr));
    // A set also visits what is added while it is walked, and only a ticket is walked through.
    for (const node of found) if (typeof node === 'string') for (const next of nextOf(cards, waits, node)) found.add(next);
    return [...found].filter((node) => typeof node === 'number').map((on) => ({ pr, on }));
  });
}

/** The open `Depends on` between open pull requests as pairs { pr, on }, also through tickets without one (AB-278). */
export function dependsPairs(cards) {
  return cards.filter((c) => openPrOf(c) && c.number).flatMap((card) => {
    const found = new Set(nextOf(cards, {}, `#${card.number}`));
    for (const node of found) if (typeof node === 'string') for (const next of nextOf(cards, {}, node)) found.add(next);
    return [...found].filter((node) => typeof node === 'number').map((on) => ({ pr: openPrOf(card), on }));
  });
}

/**
 * What the card says it waits for, or nothing when that holds no more. A ticket without a card, as one that was split up into an epic,
 * is not known to be done: the advice holds, without `id`, until `closed` has its number.
 */
function waitsFor(cards, wait, closed) {
  if (wait.step) return { ref: 'a step of yours', step: true };
  if (wait.issue && !cards.some((c) => c.number === wait.issue)) return closed.includes(wait.issue) ? null : { ref: wait.ticket ?? `#${wait.issue}` };
  const on = wait.on ? openCardsOf(cards, wait.on) : [];
  const target = wait.on ? on.find((c) => refOf(c) === wait.ticket) ?? on[0] : unfinished(cards, wait.issue);
  return target && { id: target.id, ref: refOf(target), name: target.name };
}

/**
 * Gives every card of a pull request that is advised to wait `advisedWait` ({ ref, reason, at }, with `id` and `name` of the ticket or
 * `step: true`, neither for a ticket without a card), for as long as what it waits for holds. `closed` are the numbers of the closed issues. A bundle shares its pull request, so it waits as one. Advice that goes round
 * would hide all of it, so it counts for none of them: each circle is handed back.
 */
export function holdWaits(cards, waits = {}, closed = []) {
  const circles = circlesOf(cards, waits);
  const round = new Set(circles.flatMap((c) => c.prs));
  for (const card of cards) {
    const wait = card.pr?.state === 'OPEN' && !round.has(card.pr.number) ? waits[card.pr.number] : null;
    const what = wait && waitsFor(cards, wait, closed);
    if (!what) continue;
    card.advisedWait = { ...what, reason: wait.reason, at: wait.at };
    // With the advice, who has the turn on it changes too (AB-142).
    if (card.column === 'review') card.turn = ticketTurn(card);
  }
  return circles.map((circle) => goesRound(cards, circle));
}

/** The advice as it is saved, or an error that says why it can't be. `target` is the card of the ticket to wait for, with `step` none. */
export function waitFor({ cards, waits, pr, target, step = false, reason = '', orders = [], now = new Date() }) {
  const why = reason.trim();
  if (!why || /[\r\n]/.test(why) || why.length > REASON_MAX) throw new Error(`Give the reason in one line of at most ${REASON_MAX} characters.`);
  if (!openCardsOf(cards, pr).length) throw new Error(`PR #${pr} is not an open pull request on the board.`);
  const said = { reason: why, at: now.toISOString() };
  if (step) return { pr, step: true, ...said };
  const name = target.key ?? (target.number ? `#${target.number}` : target.name);
  if (target.column === 'done') throw new Error(`${name} is done, so there is nothing to wait for.`);
  const on = openPrOf(target);
  // A merged pull request with its issue still open is nothing to wait for, and neither is what is no ticket.
  if (!on && (target.leftOpen || !target.number || target.column === 'brief')) throw new Error(`${name} has no open pull request, so there is nothing to wait for.`);
  if (on === pr) throw new Error(`PR #${pr} is the pull request of ${name} itself.`);
  const wait = { pr, ...(on ? { on } : { issue: target.number }), ticket: refOf(target), ...said };
  if (circlesOf(cards, { ...waits, [pr]: wait }).some((c) => c.prs.includes(pr))) throw new Error(`${on ? `${name} (PR #${on})` : name} already waits for PR #${pr}, so the two would wait for each other.`);
  if (reachOf(cards, { ...waits, [pr]: wait }, pr, orders).has(pr)) throw new Error(`By the orders of the lead and the advice to wait, PR #${pr} has to go before ${on ? `${name} (PR #${on})` : name}, so it can’t wait for it. Change the order first: node team.mjs order.`);
  return wait;
}
