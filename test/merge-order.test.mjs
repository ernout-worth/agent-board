// The order of merging that the lead writes down, and the one sequence that follows from it (AB-278). Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './no-github.mjs';
import { heldByOrder, linesOf, ordersFrom, sequenceOf, withOrder, withoutPr } from '../src/merge-order.mjs';

/** Pull request `pr` of ticket pr + 100, with `held` tickets waiting for it. */
const item = (pr, { held = 0, since = null, tickets = [pr + 100], waiting = Array.from({ length: held }, (_, i) => pr * 1000 + i) } = {}) => ({ pr, ref: `AB-${pr}`, tickets, waiting, since });
const order = (prs, reason = 'They touch the same file') => ({ prs, reason, at: '2030-01-01T10:00:00.000Z' });
const after = (pr, on) => ({ [pr]: { pr, on } });
const now = new Date('2030-01-02T10:00:00.000Z');

test('without an order what holds up the most stands on top, then what waited longest, then the lowest number', () => {
  const items = [item(1, { since: 30 }), item(2, { held: 2, since: 50 }), item(3, { since: 20 }), item(4), item(5, { since: 30 })];
  assert.deepEqual(sequenceOf({ items }), [2, 3, 1, 5, 4]);
});

test('the lowest number is that of the ticket, and a pull request without a ticket comes after those', () => {
  const items = [item(1, { tickets: [] }), item(2, { tickets: [209, 90] }), item(3, { tickets: [91] }), item(4, { tickets: [] })];
  assert.deepEqual(sequenceOf({ items }), [2, 3, 1, 4]);
});

test('an order beats what holds up more', () => {
  const items = [item(1), item(2, { held: 5 })];
  assert.deepEqual(sequenceOf({ items }), [2, 1]);
  assert.deepEqual(sequenceOf({ items, orders: [order([1, 2])] }), [1, 2]);
});

test('advice to wait places a pull request too, only when both are open', () => {
  const items = [item(1), item(2, { held: 5 }), item(3, { held: 1 })];
  assert.deepEqual(sequenceOf({ items, waits: after(2, 1) }), [1, 2, 3]);
  assert.deepEqual(sequenceOf({ items, waits: after(2, 9) }), [2, 3, 1]);
  assert.deepEqual(sequenceOf({ items, waits: { 2: { pr: 2, issue: 7 }, 9: { pr: 9, on: 1 } } }), [2, 3, 1]);
});

test('the one that has to go first is pulled up by what waits behind it, also two steps on', () => {
  const items = [item(1), item(2), item(3, { held: 4 }), item(4, { held: 3 })];
  assert.deepEqual(sequenceOf({ items, orders: [order([1, 2, 3])] }), [1, 2, 3, 4]);
});

test('what waits behind it is counted together with its own, each ticket once', () => {
  const items = [item(1, { waiting: [50, 51] }), item(2, { waiting: [51, 52, 53] }), item(3, { waiting: [60, 61, 62] })];
  // 1 stands for 50 to 53: more than the three of 3, though neither 1 nor 2 alone holds up more.
  assert.deepEqual(sequenceOf({ items: [items[0], items[2]] }), [3, 1]);
  assert.deepEqual(sequenceOf({ items, orders: [order([1, 2])] }), [1, 2, 3]);
  const twice = [item(1, { waiting: [50, 51] }), item(2, { waiting: [50, 51] }), item(3, { waiting: [60, 61, 62] })];
  assert.deepEqual(sequenceOf({ items: twice, orders: [order([1, 2])] }), [3, 1, 2]);
});

test('a pull request does not count its own tickets as waiting for it', () => {
  const items = [item(1, { tickets: [101], waiting: [] }), item(2, { tickets: [102], waiting: [101] }), item(3, { held: 1 })];
  assert.deepEqual(sequenceOf({ items, orders: [order([1, 2])] }), [3, 1, 2]);
});

test('two orders that have nothing to do with each other each keep their own', () => {
  const items = [item(1), item(2, { held: 3 }), item(3), item(4, { held: 2 })];
  assert.deepEqual(sequenceOf({ items, orders: [order([1, 2]), order([3, 4])] }), [1, 2, 3, 4]);
});

test('a merged or closed pull request no longer counts, and those around it keep their order', () => {
  const items = [item(1), item(3, { held: 2 })];
  const orders = [order([1, 2, 3]), order([4, 1])];
  assert.deepEqual(sequenceOf({ items, orders }), [1, 3]);
  assert.deepEqual(linesOf({ items, orders }), { 1: { after: null, before: 3, reason: orders[0].reason }, 3: { after: 1, before: null, reason: orders[0].reason } });
});

test('a circle still gives an answer, with every pull request once and what stands behind it after it', () => {
  const items = [item(1), item(2, { held: 1 }), item(3, { held: 9 }), item(4, { held: 2 })];
  const orders = [order([1, 2, 3])];
  assert.deepEqual(sequenceOf({ items, orders, waits: after(1, 2) }), [1, 2, 3, 4]);
  assert.deepEqual(sequenceOf({ items, orders: [order([1, 2]), order([2, 1]), order([4, 3])] }), [4, 3, 1, 2]);
});

test('the pull requests of a circle stand together, also when another one would come between them', () => {
  const items = [item(1, { since: 10 }), item(2, { since: 30 }), item(3, { since: 20 })];
  assert.deepEqual(sequenceOf({ items }), [1, 3, 2]);
  assert.deepEqual(sequenceOf({ items, waits: { ...after(1, 2), ...after(2, 1) } }), [1, 2, 3]);
});

test('an order with one open pull request left says nothing, and of two orders written by hand with the same one the first speaks', () => {
  const items = [item(1), item(2), item(3)];
  assert.deepEqual(linesOf({ items: [items[0]], orders: [order([1, 2])] }), {});
  const orders = [order([1, 3], 'First'), order([2, 3], 'Second')];
  assert.deepEqual(linesOf({ items, orders })[3], { after: 1, before: null, reason: 'First' });
  assert.equal(heldByOrder({ items, orders })[3], "The lead's order puts AB-1 first.");
});

test('a card says what it is best after and before; a pull request without an order says nothing', () => {
  const items = [item(1), item(2), item(3), item(4)];
  const orders = [order([1, 2, 3], 'Same file')];
  assert.deepEqual(linesOf({ items, orders }), {
    1: { after: null, before: 2, reason: 'Same file' },
    2: { after: 1, before: 3, reason: 'Same file' },
    3: { after: 2, before: null, reason: 'Same file' },
  });
});

test('an order is added next to the others and takes the place of those it shares a pull request with', () => {
  const items = [1, 2, 3, 4, 5].map((pr) => item(pr));
  const first = order([1, 2]);
  const second = order([3, 4]);
  const added = withOrder({ orders: [first], items, prs: [3, 4], reason: '  Same file  ', now });
  assert.deepEqual(added, { orders: [first, { prs: [3, 4], reason: 'Same file', at: now.toISOString() }], replaced: [], loose: [] });
  const again = withOrder({ orders: [first, second], items, prs: [2, 1, 5], reason: 'Other way', now });
  assert.deepEqual(again.orders.map((o) => o.prs), [[3, 4], [2, 1, 5]]);
  assert.deepEqual(again.replaced, [first]);
});

test('a new order says which open pull requests stand in no order any more', () => {
  const items = [1, 2, 3, 5].map((pr) => item(pr));
  const first = order([1, 2, 3]);
  const made = withOrder({ orders: [first], items, prs: [2, 5], reason: 'Same file', now });
  assert.deepEqual([made.replaced, made.loose], [[first], [1, 3]]);
  // A merged one is nothing to write down again, and one that is in another order is not loose.
  assert.deepEqual(withOrder({ orders: [order([1, 2, 4])], items, prs: [2, 5], reason: 'x', now }).loose, [1]);
});

test('an order is refused with a sentence, and nothing is handed back to write', () => {
  const items = [1, 2, 3].map((pr) => item(pr));
  const base = { orders: [], items, prs: [1, 2], reason: 'Same file', now };
  const refused = (more, message) => assert.throws(() => withOrder({ ...base, ...more }), { message });
  refused({ prs: [1, 9] }, 'PR #9 is not an open pull request of this project.');
  refused({ prs: [NaN, 2] }, 'PR #NaN is not an open pull request of this project.');
  refused({ prs: [1, 2, 1] }, 'PR #1 stands in the order twice.');
  refused({ prs: [1] }, 'Give at least two pull requests, first to last.');
  for (const reason of ['', '   ', 'two\nlines', 'x'.repeat(161)]) refused({ reason }, 'Give the reason in one line of at most 160 characters.');
  refused({ reason: undefined }, 'Give the reason in one line of at most 160 characters.');
  refused({ broken: true }, 'The orders of the lead can’t be read, so nothing is written over them. Put the file right or remove it first.');
});

test('an order that would go round with the advice to wait, or with another order, is refused', () => {
  const items = [1, 2, 3].map((pr) => item(pr));
  const tried = (orders, waits, prs) => () => withOrder({ orders, waits, items, prs, reason: 'Same file', now });
  assert.throws(tried([], after(1, 2), [1, 2]), { message: 'This would go round: AB-2 before AB-1 before AB-2, by the orders, the advice to wait and Depends on together.' });
  // Through advice to wait and on to the next step of the new order.
  assert.throws(tried([], after(1, 3), [1, 2, 3]), { message: 'This would go round: AB-2 before AB-3 before AB-1 before AB-2, by the orders, the advice to wait and Depends on together.' });
  // Another order is in the circle only by way of the advice.
  const items4 = [1, 2, 3, 4].map((pr) => item(pr));
  const round = { ...after(3, 2), ...after(1, 4) };
  assert.throws(() => withOrder({ orders: [order([3, 4])], waits: round, items: items4, prs: [1, 2], reason: 'Same file', now }), /AB-2 before AB-3 before AB-4 before AB-1 before AB-2/);
  // A circle that stands there already does not stop an order that has nothing to do with it.
  const standing = { ...after(1, 2), ...after(2, 1) };
  assert.equal(tried([], standing, [3, 1])().orders.length, 1);
});

test('the input of an order is left as it was', () => {
  const orders = [order([1, 2])];
  const before = structuredClone(orders);
  withOrder({ orders, items: [1, 2, 3].map((pr) => item(pr)), prs: [2, 3], reason: 'Same file', now });
  withoutPr({ orders, pr: 1 });
  assert.deepEqual(orders, before);
});

test('a pull request is taken out of its order; an order of one is none', () => {
  const orders = [order([1, 2, 3]), order([4, 5])];
  const items = [1, 2, 3, 4, 5].map((pr) => item(pr));
  assert.deepEqual(withoutPr({ orders, items, pr: 2 }), { found: true, orders: [{ ...orders[0], prs: [1, 3] }, orders[1]], loose: [] });
  // The other one of an order of two stands in no order any more, unless it is merged.
  assert.deepEqual(withoutPr({ orders, items, pr: 4 }), { found: true, orders: [orders[0]], loose: [5] });
  assert.deepEqual(withoutPr({ orders, items: items.slice(0, 4), pr: 4 }).loose, []);
  assert.deepEqual(withoutPr({ orders, items, pr: 9 }), { found: false, orders, loose: [] });
  assert.throws(() => withoutPr({ orders, pr: NaN }), { message: 'Give the number of the pull request.' });
  assert.throws(() => withoutPr({ orders, pr: 1, broken: true }), /nothing is written over them/);
});

test('the file with the orders is read, and one thing that is no order makes all of it unreadable', () => {
  const good = order([1, 2]);
  assert.deepEqual(ordersFrom(null), { orders: [], broken: false });
  assert.deepEqual(ordersFrom(JSON.stringify({ orders: [good] })), { orders: [good], broken: false });
  const bad = [
    '{', '', 'null', '[]', '{}', '{"orders":{}}',
    ...[null, { ...good, prs: '12' }, { ...good, prs: [1] }, { ...good, prs: [1, 1] }, { ...good, prs: [1, '2'] }, { ...good, prs: [0, 2] }, { ...good, reason: ' ' }, { ...good, reason: 3 }]
      .map((o) => JSON.stringify({ orders: [good, o] })),
  ];
  for (const text of bad) assert.deepEqual(ordersFrom(text), { orders: [], broken: true }, text);
});

test('a later one is held while an earlier one of its order is open, and goes after that merge', () => {
  const items = [1, 2, 3, 4].map((pr) => item(pr));
  const orders = [order([1, 2, 3])];
  assert.deepEqual(heldByOrder({ items, orders }), { 2: "The lead's order puts AB-1 first.", 3: "The lead's order puts AB-1 first." });
  assert.deepEqual(heldByOrder({ items: items.slice(1), orders }), { 3: "The lead's order puts AB-2 first." });
  assert.deepEqual(heldByOrder({ items: items.slice(2), orders }), {});
});

test('orders that can’t be read hold every pull request', () => {
  const held = heldByOrder({ items: [item(1), item(2)], orders: [], broken: true });
  const sentence = 'The orders of the lead can’t be read, so the board merges nothing by itself.';
  assert.deepEqual(held, { 1: sentence, 2: sentence });
});

// Many invented projects, also with circles, which only a file or two commands at once can make. What must always be true: every
// pull request stands in the sequence once, none above one that has to go before it, and nothing but the first open one of an
// order is left free by it. That auto-merge keeps every other hold is tested where auto-merge is.
test('whatever the orders and the advice, the sequence keeps every step that is no circle', () => {
  let seed = 7;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const items = [1, 2, 3, 4, 5, 6].map((pr) => item(pr, { held: pick(4), since: pick(3) }));
  for (let run = 0; run < 500; run++) {
    const orders = Array.from({ length: pick(3) }, () => order([...new Set([1 + pick(7), 1 + pick(7), 1 + pick(7)])])).filter((o) => o.prs.length > 1);
    const [pr, on] = [1 + pick(6), 1 + pick(6)];
    const waits = after(pr, on);
    const sequence = sequenceOf({ items, orders, waits });
    assert.deepEqual([...sequence].sort(), [1, 2, 3, 4, 5, 6]);

    const steps = orders.flatMap((o) => o.prs.filter((n) => n <= 6).flatMap((n, i, open) => (i ? [[open[i - 1], n]] : [])));
    if (pr !== on) steps.push([on, pr]);
    const leads = (from, to, seen = new Set()) => steps.some(([a, b]) => a === from && !seen.has(b) && (b === to || leads(b, to, seen.add(b))));
    for (const [a, b] of steps) if (!leads(b, a)) assert.ok(sequence.indexOf(a) < sequence.indexOf(b), `${a} before ${b} in ${sequence}, ${JSON.stringify(steps)}`);

    const held = heldByOrder({ items, orders });
    for (const o of orders) for (const n of o.prs.filter((x) => x <= 6).slice(1)) assert.ok(held[n], `${n} is held in ${o.prs}`);
  }
});
