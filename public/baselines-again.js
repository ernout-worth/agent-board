// Which items of a baseline are past their date: a term ("Check again: every <n> months") or an end ("Until:"). The day is
// that of the computer the board runs on. The outcome of an item never changes by it: it is only said. Text in, text out.

/** The day of a time where the board runs, as "2026-03-10": the file has a day and no time, and it is written there. */
export const localDay = (time) => {
  const at = new Date(time);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
};

/** A day this many months and days later. A month that is too short gives its last day. Null past the year 9999. */
export function laterDay(day, months, days = 0) {
  const [year, month, date] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  const at = new Date(Date.UTC(year, month - 1 + months, Math.min(date, last) + days));
  return at.getUTCFullYear() <= 9999 ? at.toISOString().slice(0, 10) : null;
}

/** The first day a term is past, counting from the day of the last check. */
export const termDue = (checked, months) => laterDay(checked, months);

/**
 * When an item has to be checked again, or null when nothing in it says so: `on` is the first day it is past, `term` that day
 * by its term and `ends` the day after its `Until`, `past` whether `on` has come. What was not looked at, or has no readable
 * outcome, has no date that can pass.
 */
export function dueOf(item, today) {
  if (item.outcome === null || item.outcome === 'not looked at') return null;
  const term = item.term && item.checked ? termDue(item.checked, item.term.months) : null;
  const ends = item.until ? laterDay(item.until, 0, 1) : null;
  const on = [term, ends].filter(Boolean).sort()[0];
  return on ? { on, term, ends, past: today >= on } : null;
}

/** Only a baseline that was compared and was not replaced or dropped counts. */
export const counts = (list) => !list.closed && list.state === 'compared';

/**
 * Of one baseline: `past` are the items that are past their date, `next` the first day another one will be, `again` the items
 * that were checked after the comparison and `last` the day of the latest of those. All empty for a baseline that doesn't count.
 */
export function againOf(list, today) {
  const items = counts(list) ? list.items : [];
  const due = items.map((item) => [item, dueOf(item, today)]).filter(([, at]) => at);
  const again = list.compared ? items.filter((x) => x.checked && x.checked > list.compared) : [];
  return {
    past: due.filter(([, at]) => at.past).map(([item]) => item),
    next: due.filter(([, at]) => !at.past).map(([, at]) => at.on).sort()[0] ?? null,
    again,
    last: again.map((x) => x.checked).sort().at(-1) ?? null,
  };
}
