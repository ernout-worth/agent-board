// What became of a point of a review: the words, the finding of one, and the counts. Shared by the page and src/.
export const OUTCOMES = {
  here: 'Only here',
  broad: 'Across the project',
  learn: 'Learned from',
};
export const OUTCOME_KEYS = Object.keys(OUTCOMES);
export const REPORT_KEYS = ['review', 'security'];

export const outcomeLabel = (key) => (typeof key === 'string' && Object.hasOwn(OUTCOMES, key) ? OUTCOMES[key] : null);

/** The outcome of one point, by report and title (a point belongs to its pull request, report and title). */
export const outcomeOf = (list, report, title) => (list ?? []).find((o) => o.report === report && o.title === title) ?? null;

/** { here, broad, learn }: how many points got each outcome. */
export function outcomeCounts(list) {
  const counts = Object.fromEntries(OUTCOME_KEYS.map((k) => [k, 0]));
  for (const o of list ?? []) if (Object.hasOwn(counts, o?.outcome)) counts[o.outcome]++;
  return counts;
}

const text = (v) => typeof v === 'string' && v.trim() !== '';
/** An entry that can be shown: the form only. Whether the point exists is for check-lookback. */
export const outcomeShown = (o) => Boolean(o) && typeof o === 'object' && Number.isInteger(o.pr) && REPORT_KEYS.includes(o.report) && text(o.title) && OUTCOME_KEYS.includes(o.outcome) && text(o.note);
