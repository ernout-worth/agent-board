// What goes better or worse than the 14 days before (AB-132). One rule for every subject: it compares in how many finished
// tickets something happened, so one odd ticket never makes a trend, and it says more or fewer only when chance alone gives
// such a difference less than 2 times in 100. Pure: it gets the numbers the other parts of Team already counted.

/** From this many finished tickets, and bug moments, on the board compares. */
export const ENOUGH = 10;
const CHANCE = 0.02;
/** A share has to differ by this many points out of 100 as well. */
const POINTS = 10;

const logs = [0];
function logFactorial(n) {
  for (let i = logs.length; i <= n; i++) logs.push(logs[i - 1] + Math.log(i));
  return logs[n];
}
const logChoose = (n, k) => logFactorial(n) - logFactorial(k) - logFactorial(n - k);

/** Both sides of an exact test: the chance of every outcome from `low` to `high` that is no more likely than `seen`. */
function twoSided(logP, seen, low, high) {
  const limit = logP(seen) + 1e-7;
  let sum = 0;
  for (let x = low; x <= high; x++) if (logP(x) <= limit) sum += Math.exp(logP(x));
  return sum;
}

/** Fisher's exact test: `a` of `n` next to `c` of `m`. */
export const fisher = (a, n, c, m) => {
  const k = a + c;
  return twoSided((x) => logChoose(n, x) + logChoose(m, k - x) - logChoose(n + m, k), a, Math.max(0, k - m), Math.min(k, n));
};

/** The exact binomial test: `k` of `n` moments fell on a side that each had the chance `p` to fall on. */
export const binomial = (k, n, p) => twoSided((x) => logChoose(n, x) + x * Math.log(p) + (n - x) * Math.log(1 - p), k, 0, n);

function verdict(a, n, c, m) {
  // In whole numbers, so that exactly 10 points apart counts.
  if (Math.abs(a * m - c * n) * 100 < POINTS * n * m || !(fisher(a, n, c, m) < CHANCE)) return 'same';
  return a * m > c * n ? 'more' : 'fewer';
}

/**
 * The last period next to the one before, each { hit, of, open } or null when it was not measured. `of` are the tickets it
 * was measured for, `hit` those where it happened. `open` of them may or may not: then more or fewer is only said when it
 * holds however they turn out. Gives 'more', 'fewer', 'same', 'few' or 'unmeasured'.
 */
export function compare(last, before) {
  if (!last || !before) return 'unmeasured';
  if (last.of < ENOUGH || before.of < ENOUGH) return 'few';
  const [a, b] = [last.open ?? 0, before.open ?? 0];
  const least = verdict(last.hit, last.of, before.hit + b, before.of);
  if (least === 'more') return 'more';
  const most = verdict(last.hit + a, last.of, before.hit, before.of);
  if (most === 'fewer') return 'fewer';
  return least === 'same' && most === 'same' ? 'same' : 'unmeasured';
}

/** Bugs belong to no ticket: `last` and `before` are moments, `of` the finished tickets of the two periods. */
export function compareMoments(last, before, of) {
  if (of.last < ENOUGH || of.before < ENOUGH || last + before < ENOUGH) return 'few';
  const p = of.last / (of.last + of.before);
  if (!(binomial(last, last + before, p) < CHANCE)) return 'same';
  return last > (last + before) * p ? 'more' : 'fewer';
}

/** A day on which people reported a bug is one moment. The tester's bugs are not compared: it finds more when it tests more. */
const moments = (list) => new Set(list.filter((bug) => bug.from !== 'tester').map((bug) => new Date(bug.at).toDateString())).size;

/** Each subject: per period what `compare` takes. What its own row on Team calls not measured is null here. */
const SUBJECTS = {
  waiting: ({ periods, waiting }, name) => {
    const { measured, notMeasured, overDay } = waiting?.[name] ?? {};
    const since = Date.parse(waiting?.began ?? '');
    // While work can't be taken off, the waiting can look longer, as the block says: then it is not compared.
    if (!(since <= periods[name].from) || (!measured && notMeasured) || waiting.counting || waiting.unreadSessions !== 0) return null;
    return { hit: overDay, of: measured };
  },
  conflicts: ({ conflicts }, name) => {
    const p = conflicts?.[name];
    return !p || p.why ? null : { hit: p.tickets, of: p.of - p.unread };
  },
  rounds: ({ rounds }, name) => {
    const p = rounds?.[name];
    return p ? { hit: p.tickets, of: p.of, open: p.unsure } : null;
  },
  findings: ({ findings }, name) => ({ hit: findings[name].tickets, of: findings[name].of }),
};

/** Not measured while the board can't tell whether the app reports bugs. What is unread of the tester changes nothing here. */
const bugsIn = ({ bugs }, name) => (bugs?.state !== 'counted' || bugs.app === 'unknown' ? null : moments(bugs[name].list));

/** No report ever came in from the app and the user never typed a bug: then only the tester reports. */
const testerOnly = ({ bugs }) => bugs?.state === 'counted' && ['none', 'public'].includes(bugs.app) && !bugs.you;

/**
 * `numbers` as the page gets them. Gives [{ subject, verdict, only }] in the order of the list on Team: waiting, conflicts,
 * rounds, findings, bugs. `only` is 'before' when the last period was measured and the one before was not. With fewer than
 * 10 finished tickets in a period every subject is 'few', except bugs that only the tester reports: those are 'tester'.
 */
export function compareAll(numbers) {
  const small = numbers.finished.last < ENOUGH || numbers.finished.before < ENOUGH;
  return ['waiting', 'conflicts', 'rounds', 'findings', 'bugs'].map((subject) => {
    const [last, before] = ['last', 'before'].map((name) => (subject === 'bugs' ? bugsIn(numbers, name) : SUBJECTS[subject](numbers, name)));
    if (subject === 'bugs' && testerOnly(numbers)) return { subject, verdict: 'tester' };
    if (small) return { subject, verdict: 'few' };
    const measured = last !== null && before !== null;
    const said = subject !== 'bugs' ? compare(last, before) : measured ? compareMoments(last, before, numbers.finished) : 'unmeasured';
    return { subject, verdict: said, ...(last !== null && before === null && { only: 'before' }) };
  });
}
