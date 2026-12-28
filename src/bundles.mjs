// The bundles an architect planned: the part "## Bundles" of a plan, one line each (AB-202). Pure functions only: no disk.

/** "- AB-1, AB-2: why". */
const LINE = /^[-*]\s+([A-Z][A-Z0-9]*-\d+(?:\s*,\s*[A-Z][A-Z0-9]*-\d+)+)\s*:/;
/** "- none: why": the architect says that no tickets go together. */
const NONE = /^[-*]\s+none\b/i;

/** { bundles: [[key]], unread: [line] } of a plan. A line that is not in the fixed form is handed back, never skipped. */
export function parseBundles(plan = '') {
  const bundles = [];
  const unread = [];
  const taken = new Set();
  let inside = false;
  for (const line of plan.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    if (/^#{1,2}\s/.test(line)) {
      inside = /^##\s+Bundles\s*$/i.test(line);
      continue;
    }
    // An indented line that is no list item goes on with the reason above it.
    if (!inside || !line.trim() || /^\s+(?![-*]\s)\S/.test(line)) continue;
    const plain = line.replace(/`|\*\*/g, '');
    if (NONE.test(plain)) continue;
    const keys = LINE.exec(plain)?.[1].split(/\s*,\s*/);
    // A ticket is in one bundle, and once.
    if (!keys || new Set(keys).size < keys.length || keys.some((k) => taken.has(k))) unread.push(line.trim());
    else {
      for (const k of keys) taken.add(k);
      bundles.push(keys);
    }
  }
  return { bundles, unread };
}

/**
 * Gives every card that is planned in a bundle and not started yet `plannedWith`, the other such cards of its line. What is built goes
 * before what was planned: a ticket an agent has started is in no planned bundle. A ticket is in one bundle over all plans: the first one
 * that makes a group. Returns a notice per plan with a line that is not understood, and per later bundle that is left out.
 */
export function planBundles(cards, plans = []) {
  const byKey = new Map(cards.filter((c) => c.key).map((c) => [c.key, c]));
  const notices = [];
  // The plan whose bundle each placed ticket is in.
  const placedBy = new Map();
  for (const plan of plans) {
    const { bundles, unread } = parseBundles(plan.body);
    if (unread.length) notices.push(`The bundles in the plan “${plan.slug}” have ${unread.length === 1 ? 'a line' : 'lines'} the board does not understand: ${unread.map((l) => `“${l}”`).join(', ')}. The form is “- AB-1, AB-2: why”.`);
    for (const keys of bundles) {
      const waiting = keys.map((k) => byKey.get(k)).filter((c) => c && ['brief', 'ready'].includes(c.column) && !c.together?.length);
      if (waiting.length < 2) continue;
      const taken = waiting.find((c) => placedBy.has(c));
      if (taken) {
        const first = placedBy.get(taken);
        notices.push(`The bundles in the plan “${plan.slug}” name ${taken.key}, which the plan “${first}” already bundles. The board keeps the bundle of “${first}” and leaves out “${keys.join(', ')}” of “${plan.slug}”.`);
        continue;
      }
      for (const card of waiting) placedBy.set(card, plan.slug);
      for (const card of waiting) card.plannedWith = waiting.filter((x) => x !== card).map(({ id, key, name, number }) => ({ id, key, name, number }));
    }
  }
  return notices;
}
