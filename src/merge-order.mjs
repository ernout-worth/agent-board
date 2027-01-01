// The order of merging that the lead writes down, and the one sequence in which pull requests stand (AB-278). The orders are
// in data/<project>/merge-order.json, on this computer only. Only `readOrders` and `saveOrders` touch it: every other
// function gets its data. An order only places pull requests and adds holds; it never takes one away.
//
// `items` are all open pull requests of one project, one each, also when several tickets share one:
// { pr, ref, priority: one of its tickets has priority (AB-209), tickets: [their numbers], waiting: [numbers of the tickets that wait for them], since: when it began to wait, or null }.
// `waits` are pairs { pr, on }: `pr` waits until `on` is merged (`advicePairs` in src/waits.mjs gives them of the advice).
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { keysText } from '../public/decision.js';
import { reviewedAt } from '../public/review.js';
import { saveJson } from './store.mjs';
import { REASON_MAX, advicePairs, dependsPairs } from './waits.mjs';

const isPr = (n) => Number.isInteger(n) && n > 0;
const isOrder = (o) => Array.isArray(o?.prs) && o.prs.length > 1 && o.prs.every(isPr) && new Set(o.prs).size === o.prs.length
  && typeof o.reason === 'string' && o.reason.trim() !== '';

/**
 * { orders, broken } of the text of the file with the orders, `null` when there is no file. A file that holds one thing that is
 * no order is broken as a whole: the board can't know what was meant to go first.
 */
export function ordersFrom(text) {
  if (text == null) return { orders: [], broken: false };
  let saved = null;
  try {
    saved = JSON.parse(text);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  if (!Array.isArray(saved?.orders) || !saved.orders.every(isOrder)) return { orders: [], broken: true };
  return { orders: saved.orders, broken: false };
}

const fileOf = (root, id) => join(root, 'data', id, 'merge-order.json');

/** { orders, broken, notices } of a project. A file that can't be read is named; it hides nothing and holds auto-merge. */
export async function readOrders(root, id) {
  let text = null;
  try {
    text = await readFile(fileOf(root, id), 'utf8');
  } catch (e) {
    if (!e.code) throw e;
    if (e.code !== 'ENOENT') text = '';
  }
  const read = ordersFrom(text);
  return { ...read, notices: read.broken ? [`The order of merging in data/${id}/merge-order.json can’t be read, so the board merges nothing by itself.`] : [] };
}

export async function saveOrders(root, id, orders) {
  await mkdir(dirname(fileOf(root, id)), { recursive: true });
  await saveJson(fileOf(root, id), { orders });
}

const BROKEN = 'The orders of the lead can’t be read';
const byPr = (items) => new Map(items.map((item) => [item.pr, item]));

/** For every open pull request those that stand right after it: the next open one of its orders, and who was advised to wait for it. */
function nextOf(items, orders, waits) {
  const next = new Map(items.map((item) => [item.pr, new Set()]));
  for (const { prs } of orders) {
    const open = prs.filter((pr) => next.has(pr));
    for (let i = 1; i < open.length; i++) next.get(open[i - 1]).add(open[i]);
  }
  for (const wait of Object.values(waits)) if (next.has(wait.pr)) next.get(wait.on)?.add(wait.pr);
  return next;
}

/** Every pull request that has to stand after `from`, with the one it was reached through. A circle is walked once. */
function reachedFrom(next, from) {
  const through = new Map();
  const todo = [from];
  for (const pr of todo) {
    for (const after of next.get(pr) ?? []) {
      if (through.has(after)) continue;
      through.set(after, pr);
      todo.push(after);
    }
  }
  return through;
}

/**
 * The orders with one more, first to last, or an error that says why it can't be: then nothing is to be written. A new order
 * takes the place of every order that shares a pull request with it; those are handed back as `replaced`.
 */
export function withOrder({ orders, broken = false, items, waits = [], prs, reason = '', now = new Date() }) {
  if (broken) throw new Error(`${BROKEN}, so nothing is written over them. Put the file right or remove it first.`);
  const why = reason.trim();
  if (!why || /[\r\n]/.test(why) || why.length > REASON_MAX) throw new Error(`Give the reason in one line of at most ${REASON_MAX} characters.`);
  if (prs.length < 2) throw new Error('Give at least two pull requests, first to last.');
  const open = byPr(items);
  for (const [i, pr] of prs.entries()) {
    if (!open.has(pr)) throw new Error(`PR #${pr} is not an open pull request of this project.`);
    if (prs.indexOf(pr) !== i) throw new Error(`PR #${pr} stands in the order twice.`);
  }
  const shares = (order) => order.prs.some((pr) => prs.includes(pr));
  const kept = orders.filter((order) => !shares(order));
  const all = [...kept, { prs: [...prs], reason: why, at: now.toISOString() }];
  const next = nextOf(items, all, waits);
  // A new circle goes through the new order, so one of its steps has a way back.
  for (let i = 1; i < prs.length; i++) {
    const [first, then] = [prs[i - 1], prs[i]];
    const through = reachedFrom(next, then);
    if (!through.has(first)) continue;
    const way = [first];
    while (way[0] !== then) way.unshift(through.get(way[0]));
    const names = way.map((pr) => open.get(pr).ref);
    throw new Error(`This would go round: ${names.join(' before ')} before ${open.get(then).ref}, by the orders, the advice to wait and Depends on together.`);
  }
  const replaced = orders.filter(shares);
  return { orders: all, replaced, loose: looseOf(replaced, all, open) };
}

/** The open pull requests that stood in one of `before` and stand in none of `after`: what the lead may want to write down again. */
const looseOf = (before, after, open) => [...new Set(before.flatMap((order) => order.prs))]
  .filter((pr) => open.has(pr) && !after.some((order) => order.prs.includes(pr)));

/** The orders without one pull request. What stood before and after it keeps its order; an order of one is none. */
export function withoutPr({ orders, broken = false, items = [], pr }) {
  if (broken) throw new Error(`${BROKEN}, so nothing is written over them. Put the file right or remove it first.`);
  if (!isPr(pr)) throw new Error('Give the number of the pull request.');
  const found = orders.some((order) => order.prs.includes(pr));
  const left = orders.map((order) => ({ ...order, prs: order.prs.filter((n) => n !== pr) })).filter((order) => order.prs.length > 1);
  return { found, orders: left, loose: looseOf(orders, left, byPr(items)).filter((n) => n !== pr) };
}

// What decides between two pull requests that no order or advice places, first step first; lower goes first. `item` is the one,
// `behind` are it and all that have to come after it.
const mostHeldUp = (item, behind) => {
  const tickets = new Set(behind.flatMap((other) => other.waiting ?? []));
  for (const own of item.tickets ?? []) tickets.delete(own);
  return -tickets.size;
};
// What the user gave priority goes first (AB-209), and so does what has to be merged before it.
const hasPriority = (item, behind) => (behind.some((other) => other.priority) ? 0 : 1);
const longestWaiting = (item) => item.since ?? Number.MAX_SAFE_INTEGER;
const lowestTicket = (item) => Math.min(Number.MAX_SAFE_INTEGER, ...(item.tickets ?? []));
const lowestPr = (item) => item.pr;
const STEPS = [hasPriority, mostHeldUp, longestWaiting, lowestTicket, lowestPr];

const compare = (a, b) => {
  const at = a.findIndex((value, i) => value !== b[i]);
  return at < 0 ? 0 : a[at] - b[at];
};

/**
 * The numbers of the pull requests in the one sequence. None stands above one that has to go before it. Pull requests that have to
 * go before each other, in a circle, stand together, by the steps alone.
 */
export function sequenceOf({ items, orders = [], waits = [] }) {
  const open = byPr(items);
  const next = nextOf(items, orders, waits);
  const reached = new Map([...open.keys()].map((pr) => [pr, reachedFrom(next, pr)]));
  const keys = new Map(items.map((item) => {
    const behind = [item, ...[...reached.get(item.pr).keys()].map((pr) => open.get(pr))];
    return [item.pr, STEPS.map((step) => step(item, behind))];
  }));
  const inCircle = (a, b) => a === b || (reached.get(a).has(b) && reached.get(b).has(a));

  const left = new Set([...open.keys()].sort((a, b) => compare(keys.get(a), keys.get(b))));
  const sequence = [];
  while (left.size) {
    // There is always one with nothing left before it but its own circle.
    const first = [...left].find((pr) => [...left].every((other) => !reached.get(other).has(pr) || inCircle(pr, other)));
    for (const pr of [...left].filter((other) => inCircle(first, other))) {
      sequence.push(pr);
      left.delete(pr);
    }
  }
  return sequence;
}

/**
 * What a card says of its order, for every pull request in one: { after, before, reason }, the open one right before it and right
 * after it (`null` at an end). `after: 10` reads "Best after" the ref of 10.
 */
export function linesOf({ items, orders }) {
  const open = byPr(items);
  const lines = {};
  for (const { prs, reason } of orders) {
    const rest = prs.filter((pr) => open.has(pr));
    if (rest.length < 2) continue;
    for (const [i, pr] of rest.entries()) lines[pr] ??= { after: rest[i - 1] ?? null, before: rest[i + 1] ?? null, reason };
  }
  return lines;
}

/**
 * Why auto-merge may not take a pull request yet, for every one that an order holds: { [pr]: sentence }. It is held as long as an
 * earlier one of its order is open, whatever that one may do itself. Orders that can't be read hold all of them.
 */
export function heldByOrder({ items, orders, broken = false, depends = [] }) {
  const open = byPr(items);
  const held = {};
  if (broken) for (const pr of open.keys()) held[pr] = `${BROKEN}, so the board merges nothing by itself.`;
  const next = nextOf(items, orders, depends);
  for (const { prs } of orders) {
    const [first, ...later] = prs.filter((pr) => open.has(pr));
    for (const [i, pr] of later.entries()) {
      // A `Depends on` written after the order can say the opposite. The hold stays, and says the way out.
      const reached = reachedFrom(next, pr);
      const against = [first, ...later.slice(0, i)].find((earlier) => reached.has(earlier));
      held[pr] ??= against === undefined ? `The lead's order puts ${open.get(first).ref} first.`
        : `The lead's order puts ${open.get(against).ref} first, but that goes round with a Depends on: ask the lead to take the order out.`;
    }
  }
  return held;
}

const isOpen = (pr) => pr?.state === 'OPEN';

/** One item per open pull request of the board's cards, also one that is not the first of its ticket. */
export function itemsOf(cards) {
  const items = new Map();
  const of = (number) => items.get(number) ?? items.set(number, { pr: number, cards: [], tickets: [], waiting: [], since: null }).get(number);
  for (const card of cards) {
    for (const other of (card.otherPrs ?? []).filter(isOpen)) of(other.number);
    if (!isOpen(card.pr)) continue;
    const item = of(card.pr.number);
    item.cards.push(card);
    if (card.priority) item.priority = true;
    if (card.number != null) item.tickets.push(card.number);
    item.waiting.push(...(card.heldUpBy ?? []));
    if (card.report?.createdAt) item.since = reviewedAt(card);
  }
  // A pull request is named by its tickets; without one by its number.
  for (const item of items.values()) item.ref = item.tickets.length ? keysText(item.cards.filter((c) => c.number != null)) : `PR #${item.pr}`;
  return [...items.values()];
}

/**
 * Puts on every card of an open pull request its `place` in the one sequence, `mergeOrder` ({ after, before, reason }, each of
 * the first two { pr, ref, id } or null) when it stands in an order, and `orderHold`, why auto-merge may not take it yet.
 * After `holdWaits`; `waits` is the advice as `readWaits` gives it.
 */
export function placeCards(cards, { orders = [], broken = false } = {}, waits = {}) {
  const items = itemsOf(cards);
  const sequence = sequenceOf({ items, orders, waits: advicePairs(cards, waits) });
  const lines = linesOf({ items, orders });
  const held = heldByOrder({ items, orders, broken, depends: dependsPairs(cards) });
  const open = byPr(items);
  const named = (pr) => (pr == null ? null : { pr, ref: open.get(pr).ref, id: open.get(pr).cards[0]?.id ?? null });
  for (const card of cards.filter((c) => isOpen(c.pr))) {
    const { number } = card.pr;
    card.place = sequence.indexOf(number);
    const line = lines[number];
    if (line) card.mergeOrder = { after: named(line.after), before: named(line.before), reason: line.reason };
    if (held[number]) card.orderHold = held[number];
  }
  // What `countHeldUp` left for this is no part of a card that a page gets.
  for (const card of cards) delete card.heldUpBy;
}
