import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewStats, NO_KIND } from '../src/review-stats.mjs';
import { reviewsLine, statusText } from '../src/team.mjs';
import { reviewsHtml } from '../public/report-view.js';

const finding = (kind, extra = {}) => ({ severity: 'minor', ...(kind ? { kind } : {}), title: 'Invented', status: 'open', ...extra });
const report = (pr, kinds, at = '2026-01-02T10:00:00Z') => ({ pr, createdAt: at, findings: kinds.map((k) => finding(k)) });

// Twelve invented pull requests, 1 to 12. Pull request 12 is the newest.
const reports = {
  12: report(12, ['test', 'test', 'bug']),
  11: report(11, ['test']),
  10: report(10, ['bug', null]),
  9: report(9, []),
  8: report(8, ['docs']),
  7: report(7, ['convention']),
  6: report(6, ['convention']),
  5: report(5, ['made-up']),
  4: report(4, ['duplicate']),
  3: report(3, ['bug']),
  2: report(2, ['convention', 'docs']),
  1: report(1, ['convention']),
};
const security = { 12: report(12, ['security']), 3: report(3, ['security', 'security']) };

test('counts the findings of every pull request, review and security apart, the newest first', () => {
  const { prs } = reviewStats({ reports, security });
  assert.deepEqual(prs.map((p) => p.pr), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(prs[0], { pr: 12, review: 3, security: 1, total: 4, at: '2026-01-02T10:00:00Z' });
  assert.deepEqual([prs[1].review, prs[1].security, prs[1].total], [1, null, 1]);
  assert.deepEqual([prs[3].review, prs[3].total], [0, 0]);
  assert.deepEqual([prs[9].review, prs[9].security, prs[9].total], [1, 2, 3]);
});

test('a pull request with only a security report is counted too', () => {
  const { prs } = reviewStats({ reports: {}, security: { 7: report(7, ['security']) } });
  assert.deepEqual(prs.map((p) => [p.pr, p.review, p.security, p.total]), [[7, null, 1, 1]]);
});

test('counts per kind for the last ten pull requests and the ten before', () => {
  const { kinds } = reviewStats({ reports, security });
  const by = Object.fromEntries(kinds.map((k) => [k.kind, k]));
  // Last ten are 12 down to 3; the ten before are 2 and 1.
  assert.deepEqual(by.test.last, { points: 3, prs: 2 });
  assert.deepEqual(by.bug.last, { points: 3, prs: 3 });
  assert.deepEqual(by.convention.last, { points: 2, prs: 2 });
  assert.deepEqual(by.convention.before, { points: 2, prs: 2 });
  assert.deepEqual(by.docs.last, { points: 1, prs: 1 });
  assert.deepEqual(by.docs.before, { points: 1, prs: 1 });
  assert.deepEqual(by.security.last, { points: 3, prs: 2 });
  assert.deepEqual(by.duplicate.last, { points: 1, prs: 1 });
});

test('a finding without a kind, or with one the board does not know, counts as without a kind', () => {
  const { kinds } = reviewStats({ reports, security });
  assert.deepEqual(kinds.find((k) => k.kind === NO_KIND).last, { points: 2, prs: 2 }); // pull request 10 and pull request 5
  assert.equal(kinds.at(-1).kind, NO_KIND);
});

test('a kind comes back only when it is in two or more of the last ten pull requests', () => {
  const { kinds, comesBack } = reviewStats({ reports, security });
  assert.deepEqual(comesBack, ['bug', 'test', 'convention', 'security']);
  assert.equal(kinds.find((k) => k.kind === 'docs').comesBack, false); // two points in the last ten, but in one pull request: 8
  assert.equal(kinds.find((k) => k.kind === 'duplicate').comesBack, false);
  assert.equal(kinds.find((k) => k.kind === NO_KIND).comesBack, false);
});

test('a kind that came back and is now gone stays in the list', () => {
  const old = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, report(i + 1, i < 10 ? ['convention'] : ['test'])]));
  const { kinds, comesBack } = reviewStats({ reports: old });
  const convention = kinds.find((k) => k.kind === 'convention');
  assert.deepEqual([convention.last.prs, convention.before.prs, convention.comesBack, convention.stayedAway], [0, 10, false, true]);
  assert.deepEqual(comesBack, ['test']);
});

test('the numbers of the status are those of the last ten pull requests', () => {
  const stats = reviewStats({ reports, security });
  assert.deepEqual([stats.reports, stats.points], [12, 15]); // 10 pull requests: 12 down to 3, two of them with a security report
});

test('no reports gives empty lists, not an error', () => {
  for (const input of [undefined, {}, { reports: {}, security: {} }, { reports: { 4: {} } }]) {
    const s = reviewStats(input);
    assert.deepEqual([s.kinds, s.comesBack, s.points], [[], [], 0]);
  }
});

test('the status has one line about the reviews', () => {
  const line = reviewsLine(reviewStats({ reports, security }));
  assert.match(line, /^Reviews: 12 reports with 15 findings in the last 10 pull requests\. Kinds that come back: Breaks, Test missing, Against a convention, Security\. 2 without a kind\.$/);
  assert.equal(reviewsLine(reviewStats({})), 'Reviews: no reviews yet');
  const text = statusText({ name: 'Demo', cards: [], columns: [], stats: reviewStats({ reports, security }) });
  assert.match(text, /\n\nReviews: 12 reports/);
  assert.match(statusText({ name: 'Demo', cards: [], columns: [] }), /Reviews: no reviews yet$/);
});

test('Home shows the numbers as text, and says so when there are no reviews', () => {
  const d = { id: 'demo', repo: 'example/demo', cards: [{ id: 'pr-12', pr: { number: 12 } }], reviewStats: reviewStats({ reports, security }) };
  const html = reviewsHtml(d);
  assert.match(html, /PR #12<\/a><span class="bar" aria-hidden="true">.*?<\/span><span>4 findings<span class="muted"> \(3 findings in the review, 1 finding in the security report/);
  assert.match(html, /href="#\/demo\/board\/pr-12"/); // a pull request on the board goes to its ticket
  assert.match(html, /href="https:\/\/github\.com\/example\/demo\/pull\/11"/); // one that is not goes to GitHub
  assert.match(html, /<th scope="row">Test missing<\/th><td>3 in 2 pull requests<\/td><td>none<\/td><td><span class="tag">comes back<\/span>/);
  assert.match(html, /<th scope="row">No kind<\/th>/);
  assert.match(html, /older reports/);
  const gone = reviewsHtml({ ...d, reviewStats: reviewStats({ reports: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, report(i + 1, i < 10 ? ['convention'] : ['test'])])) }) });
  assert.match(gone, /<th scope="row">Against a convention<\/th><td>none<\/td><td>10 in 10 pull requests<\/td><td><span class="muted">stayed away/);
  const none = reviewsHtml({ ...d, reviewStats: reviewStats({}) });
  assert.match(none, /No reviews yet/);
  assert.doesNotMatch(none, /<table|<ol/);
});
