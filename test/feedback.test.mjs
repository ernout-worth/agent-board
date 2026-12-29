import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFeedback, feedbackColumn } from '../src/feedback.mjs';
import { inputHtml } from '../public/input.js';
import { demoProject, issue } from './demo.mjs';

const fb = (n, labels = [], over = {}) => issue(n, `Report ${n}`, { labels: ['feedback', ...labels], ...over });
const CLOSED = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: new Date(Date.now() - 1e6).toISOString() };

test('a report lands in the column its labels and state say', () => {
  assert.equal(feedbackColumn(fb(1)), 'new');
  assert.equal(feedbackColumn(fb(1, ['status:accepted'])), 'accepted');
  assert.equal(feedbackColumn(fb(1, ['status:ticket'])), 'progress');
  assert.equal(feedbackColumn(fb(1, [], CLOSED)), 'done');
  assert.equal(feedbackColumn(fb(1, [], { ...CLOSED, stateReason: 'NOT_PLANNED' })), 'rejected');
  assert.equal(feedbackColumn(fb(1, ['status:rejected'])), 'rejected');
  assert.equal(feedbackColumn(fb(1, ['status:ticket'], CLOSED)), 'done');
});

test('a public repository has no Feedback tab, not even with reports', () => {
  const issues = [fb(1), fb(2, ['status:accepted'])];
  assert.equal(buildFeedback({ issues, isPrivate: false }), null);
  assert.equal(buildFeedback({ issues, isPrivate: undefined }), null);
  assert.ok(buildFeedback({ issues, isPrivate: true }));
});

test('a private repository has the Feedback tab without reports or ideas, so the first idea can be typed', () => {
  const f = buildFeedback({ issues: [issue(1, 'A-1 · Thing')], isPrivate: true });
  assert.deepEqual(f.items, []);
  assert.equal(buildFeedback({ issues: [issue(1, 'A-1 · Thing')], isPrivate: false }), null);
});

test('labels become kind, level and env; Done shows the newest first', () => {
  const old = new Date(Date.now() - 5e6).toISOString();
  const f = buildFeedback({
    isPrivate: true,
    issues: [fb(1, ['kind:bug', 'level:high', 'env:web']), fb(2, [], { ...CLOSED, closedAt: old }), fb(3, [], CLOSED)],
  });
  const one = f.items.find((x) => x.number === 1);
  assert.deepEqual([one.type, one.level, one.env], ['bug', 'high', 'web']);
  assert.deepEqual(f.items.filter((x) => x.column === 'done').map((x) => x.number), [3, 2]);
});

test('a report that is a ticket shows the column of that ticket on Board', () => {
  const f = buildFeedback({ isPrivate: true, issues: [fb(4, ['status:ticket'], { title: 'FB-4 · Dark mode' })], cards: [{ number: 4, column: 'building' }] });
  assert.equal(f.items[0].name, 'Dark mode');
  assert.deepEqual(f.items[0].ticket, { id: undefined, key: undefined, column: 'building' });
});

test('the demo has a report in every column and one rejected', () => {
  const d = demoProject().github();
  assert.equal(d.isPrivate, true);
  const f = buildFeedback({ issues: d.issues, isPrivate: d.isPrivate });
  for (const c of ['new', 'accepted', 'progress', 'done', 'rejected']) assert.ok(f.items.some((x) => x.column === c), c);
});

test('the page shows the groups, Done and Rejected folded, and a report in full', () => {
  const d = demoProject().github();
  const f = buildFeedback({ issues: d.issues, isPrivate: true });
  const ui = { href: (r) => `#/${r.project}/${r.view}/${r.item ?? ''}`, ic: () => '', ago: () => 'then' };
  const html = inputHtml({ repo: 'example/demo' }, { project: 'demo', view: 'feedback' }, f, null, {}, ui);
  for (const t of ['New', 'Accepted and on its way']) assert.ok(html.includes(`aria-label="${t}"`), t);
  assert.match(html, /<details class="in-group in-done" data-in-fold="done"><summary id="input-fold-done"><h2>Done /);
  assert.match(html, /<details class="in-group in-rejected" data-in-fold="rejected"><summary id="input-fold-rejected"><h2>Rejected /);
  const open = inputHtml({ repo: 'example/demo' }, { project: 'demo', view: 'feedback' }, f, '9', {}, ui);
  assert.match(open, /half hidden on a small phone/);
  assert.match(open, /issues\/9/);
  assert.match(open, /Back to Input/);
});

test('Done is newest first, also with an open report between two finished ones', () => {
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const f = buildFeedback({ isPrivate: true, issues: [fb(1, [], { ...CLOSED, closedAt: ago(50) }), fb(2), fb(3, [], { ...CLOSED, closedAt: ago(1) })] });
  assert.deepEqual(f.items.filter((x) => x.column === 'done').map((x) => x.number), [3, 1]);
});

import { cleanOrder, cleanReason, feedbackBlocks, mergeOrder, MAX_REASON } from '../src/feedback.mjs';
import { feedbackArgs, labelArgs } from '../src/github.mjs';

test('the order keeps what is accepted, drops the rest, and puts new ones last', () => {
  assert.deepEqual(mergeOrder([5, 3, 9], [3, 5, 7]), [5, 3, 7]);
  assert.deepEqual(mergeOrder([], [8, 2, 4]), [2, 4, 8]);
  assert.deepEqual(mergeOrder('x', [1]), [1]);
  assert.deepEqual(mergeOrder([2, 2, 1], [1, 2]), [2, 1]);
});

test('accepted reports show in the saved order', () => {
  const issues = [fb(1, ['status:accepted']), fb(2, ['status:accepted']), fb(3, ['status:accepted'])];
  const numbers = (order) => buildFeedback({ issues, isPrivate: true, order }).items.map((x) => x.number);
  assert.deepEqual(numbers([3, 1]), [3, 1, 2]);
  assert.deepEqual(numbers([]), [1, 2, 3]);
});

test('cleanOrder and cleanReason refuse what is not valid', () => {
  assert.throws(() => cleanOrder('1,2'));
  assert.throws(() => cleanOrder([1, 'a']));
  assert.deepEqual(cleanOrder([2, 1]), [2, 1]);
  assert.throws(() => cleanReason('   '), /why/i);
  assert.throws(() => cleanReason('x'.repeat(MAX_REASON + 1)), /under/);
  assert.equal(cleanReason(' too \n  late '), 'too late');
});

test('a click is refused unless the repository is private and the report is in the right column', () => {
  for (const isPrivate of [false, undefined, 'true']) {
    for (const action of ['accept', 'reject', 'order']) assert.match(feedbackBlocks(action, fb(1), isPrivate), /not private/);
  }
  assert.equal(feedbackBlocks('accept', fb(1), true), null);
  assert.equal(feedbackBlocks('reject', fb(1, ['status:accepted']), true), null);
  assert.match(feedbackBlocks('accept', fb(1, ['status:accepted']), true), /Accepted now/);
  assert.match(feedbackBlocks('reject', fb(1, ['status:ticket']), true), /In progress now/);
  assert.match(feedbackBlocks('reject', fb(1, [], CLOSED), true), /Done now/);
  assert.match(feedbackBlocks('accept', issue(1, 'A-1 · Thing'), true), /not a report/);
  assert.match(feedbackBlocks('accept', undefined, true), /not a report/);
});

test('the calls to GitHub for accept and reject', () => {
  assert.deepEqual(feedbackArgs({ repo: 'o/r', number: 4, action: 'accept' }), [['issue', 'edit', '4', '--repo', 'o/r', '--add-label', 'status:accepted']]);
  assert.deepEqual(feedbackArgs({ repo: 'o/r', number: 4, action: 'reject', reason: 'Not now', labels: ['feedback', 'status:accepted', 'kind:bug'] }), [
    ['issue', 'edit', '4', '--repo', 'o/r', '--add-label', 'status:rejected', '--remove-label', 'status:accepted'],
    ['issue', 'comment', '4', '--repo', 'o/r', '--body', 'Afgewezen: Not now'],
    ['issue', 'close', '4', '--repo', 'o/r', '--reason', 'not planned'],
  ]);
  assert.deepEqual(labelArgs({ repo: 'o/r', name: 'status:accepted' }).slice(0, 5), ['label', 'create', 'status:accepted', '--repo', 'o/r']);
});

test('the calls to GitHub for a ticket: one edit, the title only without a key', () => {
  assert.deepEqual(feedbackArgs({ repo: 'o/r', number: 4, action: 'ticket', title: 'Dark mode', labels: ['feedback', 'status:accepted', 'kind:idea'] }), [
    ['issue', 'edit', '4', '--repo', 'o/r', '--add-label', 'status:ticket', '--remove-label', 'status:accepted', '--title', 'FB-4 · Dark mode'],
  ]);
  assert.deepEqual(feedbackArgs({ repo: 'o/r', number: 4, action: 'ticket', title: 'DM-2 · Dark mode', labels: ['feedback', 'status:accepted'] }), [
    ['issue', 'edit', '4', '--repo', 'o/r', '--add-label', 'status:ticket', '--remove-label', 'status:accepted'],
  ]);
  for (const args of feedbackArgs({ repo: 'o/mine', number: 4, action: 'ticket', title: 'x', labels: [] })) assert.equal(args[args.indexOf('--repo') + 1], 'o/mine');
  assert.deepEqual(labelArgs({ repo: 'o/r', name: 'status:ticket' }).slice(0, 5), ['label', 'create', 'status:ticket', '--repo', 'o/r']);
});

test('a ticket is made only from an accepted report, in a private repository', () => {
  assert.equal(feedbackBlocks('ticket', fb(1, ['status:accepted']), true), null);
  assert.match(feedbackBlocks('ticket', fb(1, ['status:accepted']), false), /not private/);
  assert.match(feedbackBlocks('ticket', fb(1, ['status:accepted']), undefined), /not private/);
  assert.match(feedbackBlocks('ticket', fb(1), true), /New now.*Only a report in Accepted/);
  assert.match(feedbackBlocks('ticket', fb(1, ['status:ticket']), true), /In progress now/);
  assert.match(feedbackBlocks('ticket', fb(1, ['status:accepted'], CLOSED), true), /Done now/);
  assert.match(feedbackBlocks('ticket', issue(1, 'A-1 · Thing', { labels: ['status:accepted'] }), true), /not a report/);
});

test('an accepted report has a Make ticket button, the others have none', () => {
  const f = buildFeedback({ isPrivate: true, issues: [fb(1), fb(2, ['status:accepted']), fb(3, ['status:ticket'])] });
  const html = inputHtml({ repo: 'o/r' }, { project: 'p' }, f, null, {}, { href: () => '#', ic: () => '', ago: () => 'then', fb: {} });
  assert.match(html, /data-fb="ticket" data-n="2"[^>]*>Make ticket</);
  assert.doesNotMatch(html, /data-fb="ticket" data-n="[13]"/);
});

test('the page has Accept and Reject on New, and move buttons on Accepted', () => {
  const f = buildFeedback({ isPrivate: true, issues: [fb(1), fb(2, ['status:accepted']), fb(3, ['status:accepted'])] });
  const html = inputHtml({ repo: 'o/r' }, { project: 'p' }, f, null, {}, { href: () => '#', ic: () => '', ago: () => 'then', fb: {} });
  assert.match(html, /data-fb="accept" data-n="1"/);
  assert.match(html, /data-fb="reject" data-n="2"/);
  assert.match(html, /data-fb="up" data-n="2" disabled/);
  assert.match(html, /data-fb="down" data-n="2"(?! disabled)/);
  const asking = inputHtml({ repo: 'o/r' }, { project: 'p' }, f, null, {}, { href: () => '#', ic: () => '', ago: () => 'then', fb: { rejecting: 1, reason: 'a "b"' } });
  assert.match(asking, /write no names/);
  assert.match(asking, /value="a &quot;b&quot;"/);
});

test('a refusal shows on the Feedback page', () => {
  const f = buildFeedback({ isPrivate: true, issues: [fb(1)] });
  const html = inputHtml({ repo: 'o/r' }, { project: 'p' }, f, null, {}, { href: () => '#', ic: () => '', ago: () => 'then', fb: { notice: 'Already moved.' } });
  assert.match(html, /role="alert">Already moved\./);
});
