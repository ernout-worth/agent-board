// The invented project of the demo with many finished tickets, for "The last 14 days" on Team (AB-127): 21 tickets merged in
// the last 14 days and 19 in the 14 days before, with their reviews. Every name here is made up.

/** Findings per ticket: the last 14 days, then the 14 before. Each word is one finding of that kind, a ticket is a list. */
const LAST = [
  'test test test bug bug', 'test test bug bug', 'test docs docs', 'test ticket', 'test duplicate', 'test', 'bug docs',
  'bug ticket', 'bug duplicate', 'docs ticket', 'docs', 'ticket', 'duplicate', 'choice choice', 'choice',
];
const BEFORE = [
  'test test bug bug docs docs', 'test docs ticket ticket', 'test bug docs', 'bug ticket ticket', 'bug docs', 'bug bug', 'docs',
  'ticket', 'ticket', 'choice choice', 'choice choice', 'choice', 'bug',
];
/** Rounds per ticket, by its place in the period: 3 tickets now, 10 before. */
const ROUNDS = { last: { 0: 3, 3: 1, 4: 1 }, before: { 0: 2, 1: 2, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1 } };
const NAMES = ['Mail when the delivery day changes', 'Show the delivery cost before checkout', 'Mail texts the shop can change', 'Remember the address of last time', 'Sort the catalogue by price', 'Search finds a word in the plural', 'Cancel an order yourself', 'Show the order number in My orders', 'Filter the catalogue by colour', 'Mail with the order, as a receipt'];

/** `repo`, `issue` and `pull` are the demo's own. `now` in milliseconds. Gives { issues, prs, reports, security, byPr }. */
export function demoTeamData({ repo, issue, pull, now = Date.now() }) {
  const issues = [];
  const prs = [];
  const reports = {};
  const security = {};
  const byPr = {};
  const today = new Date(now);
  /** Noon of the day that is `back` days ago; today never after now. */
  const noon = (back) => new Date(Math.min(now, new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, 12).getTime())).toISOString();
  let number = 0;
  const add = (period, count, found, first) => {
    for (let i = 0; i < count; i++) {
      number += 1;
      const pr = 200 + number;
      const at = noon(first + (i % 14));
      const name = NAMES[number % NAMES.length];
      issues.push({ ...issue(number, `LS-${number} · ${name}`, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: at, createdAt: noon(first + 16), body: '', labels: ['build'] }), url: `https://github.com/${repo}/issues/${number}` });
      prs.push(pull(pr, `LS-${number} · ${name}`, { state: 'MERGED', mergedAt: at, updatedAt: at, closes: [number], branch: `feature/ls-${number}`, url: `https://github.com/${repo}/pull/${pr}` }));
      // One ticket of the last 14 days was merged without a report.
      if (!(period === 'last' && i === count - 1)) {
        const findings = (found[i] ?? '').split(' ').filter(Boolean).map((kind, n) => ({ title: `Invented point ${n + 1}`, kind, severity: 'minor', status: 'resolved' }));
        reports[pr] = { pr, headSha: 'a'.repeat(40), createdAt: at, findings: findings.slice(1) };
        // The first finding of a ticket with two or more stands in the security report, so both are counted.
        if (findings.length > 1 && i < 3) security[pr] = { pr, headSha: 'a'.repeat(40), createdAt: at, findings: findings.slice(0, 1) };
        else reports[pr].findings = findings;
      }
      const rounds = ROUNDS[period][i] ?? 0;
      if (rounds) byPr[pr] = { fixes: Array.from({ length: rounds }, (_, n) => ({ headSha: `${n + 1}`.repeat(40), status: 'sent', note: 'Invented.' })) };
    }
  };
  add('last', 21, LAST, 0);
  add('before', 19, BEFORE, 14);
  return { issues, prs, reports, security, byPr };
}
