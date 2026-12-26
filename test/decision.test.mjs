import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approveButton, countsText, reasonHtml, reviewQuestions, verdictHtml, waitingReviewHtml } from '../public/decision.js';
import { questionsHtml } from '../public/questions.js';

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

test('the verdict says it in words, and an old report shows none', () => {
  assert.match(verdictHtml({ wouldMerge: true }), /verdict-yes">Would merge</);
  assert.match(verdictHtml({ wouldMerge: false }), /verdict-no">Would not merge yet</);
  assert.equal(verdictHtml(report), '');
  assert.equal(verdictHtml(null), '');
  assert.match(waitingReviewHtml(card({ report: { ...report, wouldMerge: true } }), '#x'), /Would merge/);
  assert.doesNotMatch(waitingReviewHtml(card(), '#x'), /merge<\/span>|verdict-/);
});

const asked = { severity: 'question', title: 'Keep it <b>30</b> days?', plain: 'About <i>time</i>.', options: [
  { text: '30 <u>days</u>', then: 'Nothing <em>changes</em>.', asks: 'nothing', advice: true },
  { text: '90 days', then: 'The coder changes it.', asks: 'fix' },
  { text: 'A setting', then: 'A new ticket.', asks: 'later' }] };

test('an open question with answers is drawn with the advice marked, what happens and what it asks', () => {
  const items = reviewQuestions({ findings: [asked, { ...asked, status: 'resolved' }, { severity: 'question', title: 'Old', plain: 'p' }, { severity: 'minor', title: 'm' }] });
  assert.equal(items.length, 1);
  const html = questionsHtml(items, { inline: (t) => t.replace(/</g, '&lt;'), by: 'reviewer' });
  assert.equal((html.match(/The reviewer’s advice/g) ?? []).length, 1);
  assert.match(html, /30 &lt;u>days[\s\S]*The reviewer’s advice[\s\S]*Nothing &lt;em>changes/);
  for (const line of ['Asks nothing of this pull request', 'Asks a change in this pull request', 'Work for later, not in this pull request']) assert.match(html, new RegExp(line));
  assert.doesNotMatch(html, /<(b|i|u|em)>|<button|<textarea/);
});

test('a brief’s question looks as it did: the lead’s advice, no extra line', () => {
  const html = questionsHtml([{ item: 'Q', q: 'Q', options: [{ text: 'A', advised: true }, { text: 'B' }], advice: null }], { inline: (t) => t });
  assert.match(html, /The lead’s advice/);
  assert.doesNotMatch(html, /class="about"|detail line/);
});
