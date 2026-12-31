// The two periods of the numbers on Team (AB-127): today and the 13 days before it, and the 14 days before those, in whole
// days of this computer. Days are counted on the calendar, so a day of 23 or 25 hours is one day too. Pure.

export const DAYS = 14;

/** Midnight at the start of the day that is `back` days before the day of `now`. */
const midnight = (now, back) => {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
};

/** { last, before }, each { from, to } in milliseconds: from `from` on, and before `to`. */
export function periodsAt(now = Date.now()) {
  const from = midnight(now, DAYS - 1);
  return { last: { from, to: midnight(now, -1) }, before: { from: midnight(now, 2 * DAYS - 1), to: from } };
}

/** 'last' or 'before' for a time (milliseconds or a date text), or null when it is in neither period. */
export function periodOf(time, periods) {
  const t = typeof time === 'number' ? time : Date.parse(time ?? '');
  return ['last', 'before'].find((name) => t >= periods[name].from && t < periods[name].to) ?? null;
}
