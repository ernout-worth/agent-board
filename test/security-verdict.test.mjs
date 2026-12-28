// One verdict on a pull request: an important security finding turns it red (D62b). Everything here is invented.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { verdictHtml, verdictOf } from '../public/decision.js';
import { buildBoard } from '../src/board.mjs';
import { readReports } from '../src/local.mjs';
import { statusText } from '../src/team.mjs';

const finding = (severity, status = 'open') => ({ severity, title: `${severity} ${status}`, status });
const card = (over, findings = null, current = true) => ({
  report: { wouldMerge: true }, securityReport: findings && { findings }, securityCurrent: Boolean(findings) && current, ...over,
});
const red = (why) => ({ merge: false, why });
const green = { merge: true, why: '' };

test('an open important security finding about the newest commit turns the verdict red, with the number', () => {
  assert.deepEqual(verdictOf(card({}, [finding('important')])), red('Security: 1 important finding is still open.'));
  assert.deepEqual(verdictOf(card({}, [finding('important'), finding('important'), finding('minor')])), red('Security: 2 important findings are still open.'));
  // Also when the reviewer would not merge it, and when the reviewer's report is from before the verdict existed.
  assert.deepEqual(verdictOf(card({ report: { wouldMerge: false } }, [finding('important')])), red('Security: 1 important finding is still open.'));
  assert.deepEqual(verdictOf(card({ report: {} }, [finding('important')])), red('Security: 1 important finding is still open.'));
  assert.match(verdictHtml(card({}, [finding('important')])), /^<span class="tag verdict-no">Would not merge yet<\/span> <span class="muted verdict-why">Security: 1 important finding is still open\.<\/span>$/);
});

test('a fixed finding, a minor one and a question leave the verdict to the reviewer', () => {
  for (const findings of [[], [finding('important', 'resolved')], [finding('minor'), finding('question')]]) {
    assert.deepEqual(verdictOf(card({}, findings)), green);
    assert.deepEqual(verdictOf(card({ report: { wouldMerge: false } }, findings)), { merge: false, why: '' });
  }
});

test('an important finding of a report about an older commit is never green', () => {
  assert.deepEqual(verdictOf(card({}, [finding('important')], false)), red('The security report is about an older commit, so the board can’t tell if its important finding is fixed.'));
  assert.deepEqual(verdictOf(card({}, [finding('important'), finding('important')], false)), red('The security report is about an older commit, so the board can’t tell if its 2 important findings are fixed.'));
  assert.match(verdictHtml(card({}, [finding('important')], false)), /verdict-no.*older commit/);
  assert.deepEqual(verdictOf(card({}, [finding('minor')], false)), green);
});

test('without a security report the verdict is the reviewer’s, as before', () => {
  assert.deepEqual(verdictOf(card()), green);
  assert.deepEqual(verdictOf(card({ report: { wouldMerge: false } })), { merge: false, why: '' });
  assert.equal(verdictOf(card({ report: {} })), null);
  assert.equal(verdictHtml(card()), '<span class="tag verdict-yes">Would merge</span>');
});

const sha = 'a'.repeat(40);
const pr = (closes) => ({ number: 5, title: 'A-1 · Thing', url: 'https://example.test/pull/5', state: 'OPEN', isDraft: false, body: '', branch: 'a-1', headSha: sha, mergeable: 'MERGEABLE', checks: [], closes, updatedAt: '2026-01-02T00:00:00Z' });
const issue = { number: 1, title: 'A-1 · Thing', state: 'OPEN', body: '', labels: [], url: 'https://example.test/issues/1', updatedAt: '2026-01-02T00:00:00Z' };
const board = (over) => buildBoard({ repo: 'x/y', issues: [issue], prs: [pr([1])], sessions: [], reports: { 5: { headSha: sha, wouldMerge: true, findings: [] } }, ...over });

test('a security report that can’t be read is never green, also on a pull request that closes no ticket', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-verdict-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, '5-security.json'), '{nope');
  const read = await readReports(dir);
  assert.deepEqual(read.unreadableSecurity, ['5']);
  const why = 'The security report can’t be read, so the board can’t tell what security found.';
  for (const over of [{}, { issues: [], prs: [pr([])] }]) {
    assert.deepEqual(verdictOf(board({ ...over, unreadableSecurity: read.unreadableSecurity }).cards[0]), red(why));
    assert.deepEqual(verdictOf(board(over).cards[0]), green);
    assert.deepEqual(verdictOf(board({ ...over, security: { 5: { headSha: sha, findings: [finding('important')] } } }).cards[0]), red('Security: 1 important finding is still open.'));
  }
});

test('`status` names the open important security finding at the ticket in review', () => {
  const of = (security) => statusText({ name: 'P', ...board({ security }) });
  assert.match(of({ 5: { headSha: sha, findings: [finding('important')] } }), /A-1.*review report is in, 1 open findings\. Would not merge yet\. Security: 1 important finding is still open\. https:/);
  // A report about an older commit: the ticket is not in review yet (D59b).
  assert.match(of({ 5: { headSha: 'old', findings: [finding('important')] } }), /Needs a pre-review\n- A-1.*waiting for the security report/);
  assert.match(of({ 5: { headSha: sha, findings: [finding('minor')] } }), /A-1.*1 open findings\. https:/);
});

test('every card of a bundle gives the same verdict and reason, and `status` says it once', () => {
  const second = { ...issue, number: 2, title: 'A-2 · Other', url: 'https://example.test/issues/2' };
  const why = 'Security: 1 important finding is still open.';
  for (const [over, expected] of [
    [{ security: { 5: { headSha: sha, findings: [finding('important')] } } }, why],
    [{ unreadableSecurity: ['5'] }, 'The security report can’t be read, so the board can’t tell what security found.'],
  ]) {
    const b = board({ issues: [issue, second], prs: [pr([1, 2])], ...over });
    assert.equal(b.cards.length, 2);
    for (const c of b.cards) {
      assert.equal(c.together.length, 1);
      assert.deepEqual(verdictOf(c), red(expected));
    }
    const status = statusText({ name: 'P', ...b });
    // A report that can't be read is not one about the newest commit, so that bundle waits in Pre-review.
    const unreadable = Boolean(over.unreadableSecurity);
    assert.equal(status.split(unreadable ? 'the security report can’t be read' : expected).length, 2);
    assert.match(status, unreadable ? /A-1.*A-2.*Review is in, the security report/ : /A-1.*A-2.*review report is in.*Would not merge yet/);
  }
});
