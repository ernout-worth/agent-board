// The user's own ideas, read from the issues with the label `idea`. Pure functions only.
// An idea is an issue with `idea` and without `feedback`: one with both is a report from the app.

const labelsOf = (issue) => issue.labels ?? [];

export const isIdea = (issue) => labelsOf(issue).includes('idea') && !labelsOf(issue).includes('feedback');
/** An idea that is not a ticket yet has no card on Board. */
export const isLoneIdea = (issue) => isIdea(issue) && !labelsOf(issue).includes('status:ticket');

/** The numbers in the labels "epic:<n>", in the order of the labels. "epic:abc" and "epic:" give nothing. */
const epicNumbers = (issue) => labelsOf(issue).map((l) => /^epic:(\d+)$/.exec(l.trim())?.[1]).filter(Boolean).map(Number);

/**
 * The ideas the Feedback tab shows, in groups: one per open epic that has ideas, in the order of `epics`
 * (the board's epics), and "No epic" (epic: null) last. Inside a group they keep the order they came in.
 * An idea goes under the first `epic:<n>` that is an open epic; any other label means No epic.
 */
export function buildIdeas({ issues, epics = [] }) {
  const open = new Map(epics.filter((e) => e.state === 'OPEN').map((e) => [e.number, e]));
  const groups = new Map();
  for (const i of issues.filter((x) => isLoneIdea(x) && x.state === 'OPEN').sort((a, b) => a.number - b.number)) {
    const epic = open.get(epicNumbers(i).find((n) => open.has(n))) ?? null;
    const key = epic?.number ?? null;
    if (!groups.has(key)) groups.set(key, { epic: epic && { number: epic.number, name: epic.name, url: epic.url }, items: [] });
    groups.get(key).items.push({
      number: i.number,
      name: i.title.replaceAll('`', '').trim(),
      url: i.url,
      body: i.body ?? '',
      createdAt: i.createdAt,
      epic: groups.get(key).epic,
    });
  }
  const order = [...open.keys(), null];
  return order.filter((k) => groups.has(k)).map((k) => groups.get(k));
}
