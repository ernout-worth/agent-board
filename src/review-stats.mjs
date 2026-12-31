// How many findings each review had, and which kinds come back. Pure: it gets the reports, it reads no file and asks GitHub nothing.
import { KIND_KEYS } from '../public/kinds.js';

/** How many pull requests count as "the last ones". */
export const WINDOW = 10;
/** A kind comes back when it was in at least this many of the last pull requests. */
export const COMES_BACK = 2;
/** The key for findings without a kind (older reports, or a kind the board does not know). */
export const NO_KIND = 'none';

const emptyCount = () => ({ points: 0, prs: 0 });
/** The findings of a report, also of one that is missing: then none. */
export const findingsOf = (report) => (Array.isArray(report?.findings) ? report.findings : []);
/** The kind of a finding, or `NO_KIND`. */
export const kindOf = (finding) => (KIND_KEYS.includes(finding?.kind) ? finding.kind : NO_KIND);

/**
 * `reports` and `security` are `{ [pr number]: report }`, as `readReports` gives them.
 * Returns:
 *  - `prs`: every pull request with a report, newest (highest number) first: `{ pr, review, security, total, at }`;
 *    `review` and `security` are the number of findings (open, fixed and questions together), or null when that report is missing;
 *  - `kinds`: per kind seen in the last `WINDOW` pull requests or in the `WINDOW` before: `{ kind, last, before, comesBack, stayedAway }`,
 *    each count `{ points, prs }`; findings without a known kind are counted under `NO_KIND`;
 *  - `comesBack`: the kinds (not `NO_KIND`) that were in `COMES_BACK` or more of the last pull requests;
 *  - `reports`, `points`: how many reports and findings the last `WINDOW` pull requests have together.
 */
export function reviewStats({ reports = {}, security = {} } = {}) {
  const findings = findingsOf;
  const numbers = [...new Set([...Object.keys(reports), ...Object.keys(security)])].map(Number).filter(Number.isInteger).sort((a, b) => b - a);
  const prs = numbers.map((pr) => {
    const [a, b] = [reports[pr], security[pr]];
    const [review, sec] = [a ? findings(a).length : null, b ? findings(b).length : null];
    const at = [a?.createdAt, b?.createdAt].filter((t) => Date.parse(t)).sort().at(-1) ?? null;
    return { pr, review, security: sec, total: (review ?? 0) + (sec ?? 0), at };
  });

  const counts = new Map(); // kind -> { last, before }
  numbers.slice(0, WINDOW * 2).forEach((pr, i) => {
    const slot = i < WINDOW ? 'last' : 'before';
    const seen = new Set();
    for (const f of [...findings(reports[pr]), ...findings(security[pr])]) {
      const kind = kindOf(f);
      const c = counts.get(kind) ?? { kind, last: emptyCount(), before: emptyCount() };
      counts.set(kind, c);
      c[slot].points += 1;
      if (!seen.has(kind)) c[slot].prs += 1;
      seen.add(kind);
    }
  });
  // The fixed order of the kinds, then the findings without a kind.
  const kinds = [...KIND_KEYS, NO_KIND].filter((k) => counts.has(k)).map((k) => {
    const { last, before } = counts.get(k);
    return { kind: k, last, before, comesBack: k !== NO_KIND && last.prs >= COMES_BACK, stayedAway: k !== NO_KIND && last.prs === 0 && before.prs >= COMES_BACK };
  });
  const recent = prs.slice(0, WINDOW);
  return {
    prs,
    kinds,
    comesBack: kinds.filter((k) => k.comesBack).map((k) => k.kind),
    reports: recent.reduce((n, p) => n + (p.review !== null) + (p.security !== null), 0),
    points: recent.reduce((n, p) => n + p.total, 0),
  };
}
