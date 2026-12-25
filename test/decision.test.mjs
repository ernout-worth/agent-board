import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approveButton, countsText, reasonHtml, waitingReviewHtml } from '../public/decision.js';

const report = { summary: 'Works, one message leaks.', findings: [{ severity: 'important' }, { severity: 'minor' }, { severity: 'minor' }, { severity: 'question' }, { severity: 'important', status: 'resolved' }] };
const card = (over) => ({ id: 'issue-4', key: 'A-4', name: 'Sign in', report, mergeBlocks: [], ...over });

test('the findings are counted by kind, resolved ones left out', () => {
  assert.equal(countsText(report), '1 important, 2 minor, 1 question');
  assert.equal(countsText({ findings: [{ severity: 'question' }, { severity: 'question' }] }), '2 questions');
  assert.equal(countsText({ findings: [] }), 'No findings');
});

test('Home shows the summary, the counts and both buttons', () => {
  const html = waitingReviewHtml(card(), '#/p/board/issue-4');
  assert.match(html, /Works, one message leaks\./);
  assert.match(html, /1 important, 2 minor, 1 question/);
  assert.match(html, /href="#\/p\/board\/issue-4"[^>]*data-want="decision"[^>]*>Choose what to fix</);
  assert.match(html, /<button[^>]*data-home-merge="issue-4"[^>]*>Approve and merge<\/button>/);
  assert.doesNotMatch(html, /disabled/);
});

test('a ticket that cannot be merged has the button off, with the reason, on Home and in the panel', () => {
  const blocked = card({ mergeBlocks: ['A check fails.', 'The PR conflicts with the branch it goes into.'] });
  const home = waitingReviewHtml(blocked, '#x');
  assert.match(home, /<button[^>]*disabled[^>]*aria-describedby="home-why-issue-4"[^>]*>Approve and merge/);
  assert.match(home, /id="home-why-issue-4">Can't merge from here: A check fails\. The PR conflicts/);
  const panel = approveButton(blocked, 'panel', 'data-confirm');
  assert.match(panel, /id="approve" data-confirm disabled aria-describedby="panel-why-issue-4"/);
  assert.match(reasonHtml(blocked, 'panel'), /id="panel-why-issue-4"/);
  assert.equal(reasonHtml(card(), 'panel'), '');
});

test('text from a report is escaped', () => {
  assert.doesNotMatch(waitingReviewHtml(card({ name: '<b>x</b>', report: { ...report, summary: '<i>y</i>' } }), '#x'), /<b>|<i>/);
});
