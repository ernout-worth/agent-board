// The lead's advice to merge another pull request first (AB-206): data/<project>/waits/<PR number>.json, on this computer only.
// It holds nothing back: the board only doesn't ask the user yet, for as long as the other pull request is open.
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { saveJson } from './store.mjs';
import { ticketTurn } from './turns.mjs';

export const REASON_MAX = 160;
const dirOf = (root, id) => join(root, 'data', id, 'waits');
const fileOf = (root, id, pr) => join(dirOf(root, id), `${pr}.json`);
const isPr = (n) => Number.isInteger(n) && n > 0;

/** { waits: { [PR number]: { pr, on, ticket, reason, at } }, notices }. A file that can't be read is named, and hides nothing. */
export async function readWaits(root, id) {
  const waits = {};
  const notices = [];
  const unread = (where, what) => notices.push(`The advice to wait in ${where} can’t be read, so ${what} for you as usual.`);
  const names = await readdir(dirOf(root, id)).catch((e) => {
    if (e.code !== 'ENOENT') unread(`data/${id}/waits (${e.code})`, 'every pull request asks');
    return [];
  });
  for (const name of names) {
    const pr = Number(/^([1-9]\d*)\.json$/.exec(name)?.[1]);
    if (!pr) continue;
    const wait = await readFile(join(dirOf(root, id), name), 'utf8').then(JSON.parse).catch(() => null);
    if (wait?.pr === pr && isPr(wait.on) && typeof wait.reason === 'string' && wait.reason.trim()) waits[pr] = wait;
    else unread(`data/${id}/waits/${name}`, `PR #${pr} asks`);
  }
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

/**
 * The pull requests that are advised to wait and whose advice goes round, one list per circle. Only an open pull request holds the next
 * one: `waitFor` refuses a circle, but a pull request that is opened again, two commands at once or a file of its own can still make one.
 */
function circlesOf(cards, waits) {
  const next = (pr) => (openCardsOf(cards, pr).length && openCardsOf(cards, waits[pr]?.on).length ? waits[pr].on : null);
  const circles = [];
  const placed = new Set();
  for (const start of Object.keys(waits).map(Number).sort((a, b) => a - b)) {
    const chain = [];
    let at = start;
    while (at && !placed.has(at) && !chain.includes(at)) {
      chain.push(at);
      at = next(at);
    }
    if (chain.includes(at)) circles.push(chain.slice(chain.indexOf(at)).sort((a, b) => a - b));
    for (const pr of chain) placed.add(pr);
  }
  return circles;
}

/** A pull request by its tickets, with its number next to them; only the number when it has none. */
const namedBy = (cards, pr) => {
  const refs = openCardsOf(cards, pr).map(refOf).filter((ref) => ref !== `PR #${pr}`);
  return refs.length ? `${refs.join(', ')} (PR #${pr})` : `PR #${pr}`;
};

/** { text: who waits for whom, notice: the line on the page } of one circle. */
function goesRound(cards, circle) {
  const names = circle.map((pr) => namedBy(cards, pr));
  const one = circle.length === 1;
  const text = one ? `${names[0]} waits for itself` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)} wait for each other`;
  return { text, notice: `The advice to wait goes round: ${text}, so ${one ? 'it asks' : 'they ask'} for you as usual.` };
}

/**
 * Gives every card of a pull request that is advised to wait `advisedWait`, for as long as the other one is open. A bundle shares its
 * pull request, so it waits as one. Advice that goes round would hide all of it, so it counts for none of them: each circle is handed back.
 */
export function holdWaits(cards, waits = {}) {
  const circles = circlesOf(cards, waits);
  const round = new Set(circles.flat());
  for (const card of cards) {
    const wait = card.pr?.state === 'OPEN' && !round.has(card.pr.number) ? waits[card.pr.number] : null;
    if (!wait) continue;
    const on = openCardsOf(cards, wait.on);
    const target = on.find((c) => refOf(c) === wait.ticket) ?? on[0];
    if (!target) continue;
    card.advisedWait = { id: target.id, ref: refOf(target), name: target.name, reason: wait.reason };
    // With the advice, who has the turn on it changes too (AB-142).
    if (card.column === 'review') card.turn = ticketTurn(card);
  }
  return circles.map((circle) => goesRound(cards, circle));
}

/** The advice as it is saved, or an error that says why it can't be. `target` is the card of the ticket to wait for. */
export function waitFor({ cards, waits, pr, target, reason = '', now = new Date() }) {
  const why = reason.trim();
  if (!why || /[\r\n]/.test(why) || why.length > REASON_MAX) throw new Error(`Give the reason in one line of at most ${REASON_MAX} characters.`);
  if (!openCardsOf(cards, pr).length) throw new Error(`PR #${pr} is not an open pull request on the board.`);
  const name = target.key ?? (target.number ? `#${target.number}` : target.name);
  if (target.column === 'done') throw new Error(`${name} is done, so there is nothing to wait for.`);
  if (target.pr?.state !== 'OPEN') throw new Error(`${name} has no open pull request, so there is nothing to wait for.`);
  const on = target.pr.number;
  if (on === pr) throw new Error(`PR #${pr} is the pull request of ${name} itself.`);
  // Follows what already waits, for as long as that advice holds.
  const seen = new Set();
  for (let at = on; at && !seen.has(at) && openCardsOf(cards, at).length; at = waits[at]?.on) {
    if (at === pr) throw new Error(`${name} (PR #${on}) already waits for PR #${pr}, so the two would wait for each other.`);
    seen.add(at);
  }
  return { pr, on, ticket: refOf(target), reason: why, at: now.toISOString() };
}
