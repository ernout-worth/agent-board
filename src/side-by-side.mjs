// How much work may go on in the same code at once (AB-91). Pure: no disk, no network, and it goes only by what it is given.
// A ticket starts when it shares few code files with the running work, and a conflict that has nothing else to fix waits its
// turn. Only with auto-merge on does the board keep to this: the caller asks for it then, and only then.
import { mayMerge } from './actions.mjs';
import { conflictOnly } from './auto-fix.mjs';
import { ownText } from './board.mjs';

/** The limit: code files a ticket may share with one piece of running work, and with how many pieces it may share any. */
export const LIMIT = { files: 2, pieces: 2 };

/** How long a pull request in Pre-review, and another request for a conflict, hold a conflict back at most. */
export const TURN_WAITS = 2 * 60 * 60_000;

/** A name between backticks that is a path: a slash or an extension, so the name of a function is none. */
const isPath = (name) => !/[\s()<>]/.test(name) && !name.includes('://') && (name.includes('/') || /\.(?:[a-z0-9]{1,6}|[A-Z0-9]{1,6})$/.test(name));

const plain = (line) => line.replace(/<\/?\w+>|[*_>]/g, '').replace(/^\s*(?:[-+#]+ +|\d+[.)] +|\[.\] +)*/, '').trim();

/** The files a ticket says it touches: those on its line "Touches:", and without one those of the paragraph "Raakt" or "Touches". */
export function touchesOf(body) {
  const text = ownText(String(body ?? ''));
  let from = text.split(/\r\n|\r|\n/).filter((line) => /^touches\s*:/i.test(plain(line)));
  if (!from.length) from = text.split(/(?:\r?\n)[ \t]*(?:\r?\n)/).filter((part) => /^(?:raakt|touches)\b/i.test(plain(part.trim().split(/\r?\n/)[0])));
  const names = from.flatMap((part) => [...part.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].trim()));
  return [...new Set(names.filter(isPath).map((name) => name.replace(/^(?:\.?\/)+/, '')))];
}

/** Text is not code: two that change the same document stay out of each other's way. */
const isCode = (path) => !/\.md$/i.test(path);

/**
 * One piece of work from its cards (more than one: a bundle in one pull request): { id, key, numbers, files, known }.
 * `files` are the code files, from the tickets and from the open pull request. `known` is false when the board can't tell.
 */
function pieceOf(cards) {
  const [first] = cards;
  const pr = first.pr?.state === 'OPEN' ? first.pr : null;
  // A pull request without a ticket says nothing but what it changes.
  const said = cards.flatMap((c) => (c.number == null ? [] : touchesOf(c.body)));
  const all = [...new Set([...said, ...(pr?.files ?? [])])];
  const seen = !pr || (pr.filesComplete === true && !pr.filesMoved);
  return {
    id: first.id,
    key: cards.map((c) => c.key ?? (c.number == null ? `PR #${c.pr.number}` : `#${c.number}`)).join(', '),
    numbers: cards.flatMap((c) => (c.number == null ? [] : [c.number])),
    pr: pr?.number ?? null,
    files: all.filter(isCode),
    known: seen && all.length > 0,
  };
}

/** The cards as pieces of work: those of one pull request together. */
function piecesOf(cards) {
  const byWork = new Map();
  for (const card of cards) {
    const work = card.pr?.state === 'OPEN' ? card.pr.number : card.id;
    byWork.set(work, [...(byWork.get(work) ?? []), card]);
  }
  return [...byWork.values()].map(pieceOf);
}

/** The files two lists have in common. A path that ends in "/" is a whole folder. */
export function sharedFiles(a, b) {
  const both = a.flatMap((x) => b.flatMap((y) => {
    if (x === y || (y.endsWith('/') && x.startsWith(y))) return [x];
    return x.endsWith('/') && y.startsWith(x) ? [y] : [];
  }));
  return [...new Set(both)];
}

/**
 * Whether a card is work that is going on: being built, being reviewed, or in "Your review" and merged by the board itself.
 * What waits for the user, and what is merged already, holds nothing up.
 */
export const isRunning = (card) => card.pr?.state !== 'MERGED' && (['building', 'prereview'].includes(card.column) || (card.column === 'review' && mayMerge(card)));

/** The numbers of the tickets that wait on one of `numbers`, also through another: they never hold it up. */
function waitingOn(cards, numbers) {
  const found = new Set();
  let from = new Set(numbers);
  while (from.size) {
    const next = cards.filter((c) => c.number != null && !found.has(c.number) && (c.waitsOn ?? []).some((d) => from.has(d.number)));
    from = new Set(next.map((c) => c.number));
    for (const n of from) found.add(n);
  }
  return found;
}

const without = (pieces, waiting) => pieces.filter((p) => !p.numbers.some((n) => waiting.has(n)));

/**
 * Why `piece` can't start next to `running`: null when it may, otherwise { unsaid, waits: [{ id, key, files }] }.
 * `unsaid`: its ticket names no files. `files` of a wait are the shared ones, or null where the board can't tell.
 */
function holdOf(piece, running) {
  // Text only: nothing to share.
  if (piece.known && !piece.files.length) return null;
  const waitsFor = (list, files) => list.map((p) => ({ id: p.id, key: p.key, files: files(p) }));
  if (!piece.known) return running.length ? { unsaid: true, waits: waitsFor(running, () => null) } : null;
  const unknown = running.filter((p) => !p.known);
  const sharing = running.filter((p) => p.known && sharedFiles(piece.files, p.files).length);
  const much = sharing.filter((p) => sharedFiles(piece.files, p.files).length > LIMIT.files);
  const over = [...unknown, ...(sharing.length > LIMIT.pieces ? sharing : much)];
  return over.length ? { unsaid: false, waits: waitsFor(over, (p) => (p.known ? sharedFiles(piece.files, p.files) : null)) } : null;
}

/**
 * The tickets in Ready that have to wait, by card id. They are looked at one by one, as if each one that may start is running
 * already: first what has priority (AB-209), then the one that frees the most other tickets, otherwise the lowest number.
 * A ticket that waits on another ticket is not looked at: it can't start anyway.
 */
export function startsLater(cards) {
  const running = piecesOf(cards.filter(isRunning));
  const open = new Set(cards.filter((c) => c.column !== 'done').map((c) => c.id));
  const frees = (c) => (c.unblocks ?? []).filter((u) => open.has(u.id)).length;
  const ready = cards.filter((c) => c.column === 'ready' && c.number != null && !c.waitsOn?.length)
    .sort((a, b) => Boolean(b.priority) - Boolean(a.priority) || frees(b) - frees(a) || a.number - b.number);
  const later = new Map();
  for (const card of ready) {
    const piece = pieceOf([card]);
    const hold = holdOf(piece, without(running, waitingOn(cards, piece.numbers)));
    if (hold) later.set(card.id, hold);
    else running.push(piece);
  }
  return later;
}

/** What the card in Ready, `status` and `start coder` say of a ticket that has to wait. */
export const startText = ({ unsaid, waits }) => (unsaid ? 'The ticket doesn’t say which files it touches.' : `Starts after ${waits.map((w) => w.key).join(', ')}`);

/** The line per piece of work it waits for, for the ticket's panel: which files they share. */
export const waitLines = ({ unsaid, waits }) => (unsaid ? [] : waits.map((w) => (w.files ? `Shares ${w.files.join(', ')} with ${w.key}.` : `The board can’t tell which files ${w.key} touches.`)));

/** Only the conflict holds it from the board's own merge: once that is solved it goes by itself. */
const goesAfter = (blocks) => blocks.every((b) => b.id === 'conflict' || b.id === 'goes-back');

/**
 * Which of the conflicts that auto-fix would send back have to wait, by pull request number: { why, for }. `why` is 'merge'
 * (something else can be merged first), 'request' (another conflict is being solved), 'review' (work in the same code is about
 * to be merged) or 'order' (another goes first), and `for` the key of what goes first. A conflict with an important finding
 * never waits. Only for auto-merge on; `cards` are as `applyAutoFix` and `setAutoMerge` left them, `send` what the first gave.
 * `attempts` are those of auto-fix by pull request. `since` is by pull request when its conflict was first seen, in ms: without
 * it Pre-review does not hold it. `blocksOf(card)` gives what `autoMergeBlocks` says of a card that goes back.
 */
export function conflictTurns(cards, { send, attempts = {}, since = {}, blocksOf, now = Date.now() }) {
  const turns = new Map();
  const cardOf = (number) => cards.find((c) => c.pr?.number === number);
  // One whose request is saved already is on its way: it is not asked to wait any more.
  const waiting = [...send].filter(([number, what]) => what.points.alone && !what.send && cardOf(number)?.goesBack).map(([number]) => number);
  if (!waiting.length) return turns;
  const keyOf = (number) => piecesOf(cards.filter((c) => c.pr?.number === number))[0].key;
  const hold = (numbers, why, first) => {
    for (const number of numbers) turns.set(number, { why, for: keyOf(first) });
  };

  const merges = cards.find((c) => c.column === 'review' && mayMerge(c) && !waiting.includes(c.pr.number));
  if (merges) {
    hold(waiting, 'merge', merges.pr.number);
    return turns;
  }
  const asked = Object.entries(attempts).find(([number, list]) => {
    const card = cardOf(Number(number));
    const last = list.at(-1);
    return card?.pr.state === 'OPEN' && last && conflictOnly(last.request) && !last.withdrawn && now - Date.parse(last.requestedAt) < TURN_WAITS
      // Until it has a report about a newer commit.
      && !(card.reportCurrent && card.pr.headSha !== last.headSha);
  });
  if (asked) {
    hold(waiting.filter((number) => number !== Number(asked[0])), 'request', Number(asked[0]));
    return turns;
  }

  // A conflict that waits its turn is in Building already, so it is never among these.
  const reviewed = piecesOf(cards.filter((c) => c.column === 'prereview' && c.pr?.state === 'OPEN'));
  const free = waiting.filter((number) => {
    const mine = piecesOf(cards.filter((c) => c.pr?.number === number))[0];
    if (!(now - since[number] < TURN_WAITS)) return true;
    const first = without(reviewed, waitingOn(cards, mine.numbers))
      // Where the board can't tell which files, they count as shared.
      .find((p) => p.pr !== number && (!p.known || !mine.known || sharedFiles(mine.files, p.files).length));
    if (first) turns.set(number, { why: 'review', for: first.key });
    return !first;
  });
  const rank = new Map(free.map((number) => [number, goesAfter(blocksOf(cardOf(number))) ? 0 : 1]));
  const [first, ...rest] = free.sort((a, b) => rank.get(a) - rank.get(b) || a - b);
  hold(rest, 'order', first);
  return turns;
}
