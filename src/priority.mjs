// The one epic of a project that goes first (AB-209): data/<project>/priority.json holds { epic, at }, on this computer only.
// When all its tickets are done it also holds { ended: { name, at } } until the user has seen that. Only this file writes it. What follows from the choice works on the board as `buildBoard` gives it, { cards, epics }.
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { readJsonFile, saveJson } from './store.mjs';

const dirOf = (root, id) => join(root, 'data', id);
const fileOf = (root, id) => join(dirOf(root, id), 'priority.json');

/**
 * { choice: { epic, at, ended? } or null, notices }. No file is no choice. A file that can't be read is no choice either, and is named,
 * so the user doesn't take it for one they never made.
 */
export async function readPriority(root, id) {
  const notices = [];
  const value = await readJsonFile(fileOf(root, id), {
    check: (choice) => (Number.isInteger(choice?.epic) && choice.epic > 0 ? null : 'names no epic'),
    line: () => `The choice of priority in data/${id}/priority.json can’t be read, so no epic has priority.`,
    unread: notices,
  });
  return { choice: value ?? null, notices };
}

const isDone = (card) => card.column === 'done';

/**
 * The tickets of an epic as { number, card, done }: those it lists and those whose card is in it, each once, as the lanes of Board
 * count them. An epic it lists is not a ticket. A listed ticket without a card goes by what GitHub says of it.
 */
function ticketsOf({ cards, epics }, epic) {
  const isEpic = (n) => epics.some((e) => e.number === n);
  const byNumber = new Map(cards.filter((c) => c.number != null).map((c) => [c.number, c]));
  const found = new Map();
  for (const card of byNumber.values()) {
    if (card.epic === epic.number) found.set(card.number, { number: card.number, card, done: isDone(card) });
  }
  for (const item of epic.groups.flatMap((g) => g.items)) {
    if (item.number != null && isEpic(item.number)) continue;
    const card = byNumber.get(item.number) ?? null;
    // A ticket of another repository has no number here: its ref tells them apart.
    found.set(item.number ?? item.ref, { number: item.number, card, done: card ? isDone(card) : item.state === 'CLOSED' });
  }
  return [...found.values()];
}

/** An epic is finished when it has tickets and all of them are done. It gets no button to give it priority. */
export function isFinished(board, epic) {
  const tickets = ticketsOf(board, epic);
  return tickets.length > 0 && tickets.every((t) => t.done);
}

const chosenOf = (board, choice) => board.epics.find((e) => e.number === choice?.epic) ?? null;

/** The epic that has priority, or null: without a choice, and for an epic that is closed, gone or finished. */
export function priorityEpic(board, choice) {
  const epic = chosenOf(board, choice);
  // A choice that has ended stays ended, also when a ticket of the epic is opened again.
  return epic && !choice.ended && epic.state !== 'CLOSED' && !isFinished(board, epic) ? epic : null;
}

/**
 * The epic whose choice has ended because all its tickets are done, or null. An epic that is not on the board ends nothing:
 * the board may only have failed to read it, and the choice of the user stays.
 */
export function endedEpic(board, choice) {
  const epic = chosenOf(board, choice);
  return epic && isFinished(board, epic) ? epic : null;
}

/** What Home says once when a choice ends. */
export const endedText = (epic) => `${epic.name} is finished. No epic has priority now.`;

/**
 * Sets `priority` on every card that goes first, in words, and gives the cards back: the open tickets of the chosen epic, and
 * every open ticket one of them waits for, also through another ticket and from another epic. No other card is touched, so
 * without a choice every order stays as it is.
 */
export function markPriority(board, choice) {
  const epic = priorityEpic(board, choice);
  if (!epic) return board.cards;
  const open = new Map(board.cards.filter((c) => c.number != null && !isDone(c)).map((c) => [c.number, c]));
  const own = new Set(ticketsOf(board, epic).map((t) => t.number).filter((n) => open.has(n)));
  const reached = new Set(own);
  // A set also visits what is added to it while it is walked, and adds nothing twice: a circle of tickets ends.
  for (const n of reached) {
    for (const d of open.get(n).waitsOn) if (open.has(d.number)) reached.add(d.number);
  }
  for (const n of reached) open.get(n).priority = own.has(n) ? 'Priority' : `Priority: ${epic.name} waits for this`;
  return board.cards;
}

/** Whether an epic gets the button: open, not finished, and with tickets of its own, so not one that only lists other epics. */
export const takesPriority = (board, epic) => epic.state !== 'CLOSED' && ticketsOf(board, epic).length > 0 && !isFinished(board, epic);

/**
 * What the pages need, put on a board that was just built: the mark on the cards (and on a card as another names it in `together`),
 * `takesPriority` on the epics that get the button, `priority` ({ epic, name }, or null) and `priorityEnded` ({ epic, text }).
 * Without a choice no order changes.
 */
export function applyPriority(board, choice = null) {
  for (const epic of board.epics) if (takesPriority(board, epic)) epic.takesPriority = true;
  const ended = choice?.ended ?? endedEpic(board, choice);
  if (ended) board.priorityEnded = { epic: choice.epic, text: endedText(ended) };
  const epic = priorityEpic(board, choice);
  board.priority = null;
  if (!epic) return board;
  board.priority = { epic: epic.number, name: epic.name };
  markPriority(board, choice);
  const marked = new Map(board.cards.filter((c) => c.priority).map((c) => [c.id, c.priority]));
  for (const mate of board.cards.flatMap((c) => c.together ?? [])) if (marked.has(mate.id)) mate.priority = marked.get(mate.id);
  return board;
}

/** Writes down that the choice ended, so Home can say it once. `removePriority` takes it away when the user has seen it. */
export async function recordEnd(root, id, choice, epic, now = new Date()) {
  const value = { epic: choice.epic, at: choice.at, ended: { name: epic.name, at: now.toISOString() } };
  await saveJson(fileOf(root, id), value);
  return value;
}

/** The epic that may be given priority, or an error that says why not. */
export function checkPriority(board, number) {
  const epic = board.epics.find((e) => e.number === number);
  if (!epic) throw new Error('That is not an epic of this project.');
  if (epic.state === 'CLOSED') throw new Error(`${epic.name} is closed, so it gets no priority.`);
  if (isFinished(board, epic)) throw new Error(`${epic.name} is finished, so it gets no priority.`);
  if (!takesPriority(board, epic)) throw new Error(`${epic.name} has no tickets of its own, so it gets no priority.`);
  return epic;
}

/** Gives one epic priority, instead of any other. An error says why it can't be: then nothing is written. */
export async function setPriority(root, id, board, number, now = new Date()) {
  checkPriority(board, number);
  await mkdir(dirOf(root, id), { recursive: true });
  const choice = { epic: number, at: now.toISOString() };
  await saveJson(fileOf(root, id), choice);
  return choice;
}

/** True when there was a choice to take away. */
export async function removePriority(root, id) {
  return rm(fileOf(root, id)).then(() => true, (e) => {
    if (e.code === 'ENOENT') return false;
    throw e;
  });
}

/**
 * Writes down that the choice ended, when the board just found it so. Reads the file again: a choice made since the board
 * was read stays as it is.
 */
export async function noteEnd(root, id, board, choice) {
  if (!board.priorityEnded || !choice || choice.ended) return;
  const now = (await readPriority(root, id)).choice;
  if (!now || now.ended || now.epic !== choice.epic || now.at !== choice.at) return;
  await recordEnd(root, id, now, board.epics.find((e) => e.number === now.epic));
}

/* What the lead was told (AB-209): data/<id>/priority-told.json holds { epic } of the last notice, no epic before the first. */

const toldFile = (root, id) => join(dirOf(root, id), 'priority-told.json');

/**
 * The notice for `watch` when the epic with priority is another one than the lead was last told, or none any more. A choice that
 * can't be read says nothing: `notices` names it, and the lead is not told that it is gone.
 */
export async function priorityRequests(root, id) {
  const { choice, notices } = await readPriority(root, id);
  if (notices.length) return { requests: [], notices };
  const epic = choice && !choice.ended ? choice.epic : null;
  let told = null;
  try {
    told = JSON.parse(await readFile(toldFile(root, id), 'utf8'))?.epic ?? null;
  } catch (e) {
    if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
  }
  if (told === epic) return { requests: [], notices };
  const message = epic
    ? `The user gave epic #${epic} priority on the board. See \`status\`, and start what has priority first, within the limits for working at the same time. Stop nothing.`
    : 'No epic has priority any more. Go on in the usual order.';
  return { requests: [{ kind: 'priority', project: id, epic, message, after: `node team.mjs priority-told ${id} ${epic ?? 'none'}` }], notices };
}

/** The lead has the notice about this epic, or about none. */
export async function tellPriority(root, id, epic) {
  await mkdir(dirOf(root, id), { recursive: true });
  await saveJson(toldFile(root, id), { epic });
}
