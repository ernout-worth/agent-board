// "Extra review": the list of sensitive and large tickets that the board merged by itself, and how it is drawn (AB-261).
// Invented data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extraReview, KIND, rowName } from '../src/extra-review.mjs';

globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { extraReviewHtml } = await import('../public/extra-review.js');

const t = (number, over = {}) => ({ number, key: `LS-${number}`, name: `Invented ticket ${number}`, sensitive: false, large: false, sensitiveWhy: null, largeWhy: null, ...over });
const SENSITIVE = { sensitive: true, sensitiveWhy: 'It changes how you sign in.' };
const LARGE = { large: true, largeWhy: 'It touches 23 files.' };
const merge = (pr, tickets, over = {}) => ({ pr, headSha: 'a'.repeat(40), at: `2027-03-0${pr}T09:00:00Z`, doneAt: `2027-03-0${pr}T10:00:00Z`, result: 'merged', position: 'all', securityReport: true, specialist: true, tickets, ...over });
const merges = (...list) => Object.fromEntries(list.map((m) => [m.pr, [m]]));
const names = (found) => found.rows.map((r) => r.name);

test('on the list: sensitive, large and both, and of a bundle only those; newest first', () => {
  const found = extraReview({ merges: merges(merge(1, [t(1, SENSITIVE)]), merge(2, [t(2, LARGE)]), merge(3, [t(3, { ...SENSITIVE, ...LARGE })]), merge(4, [t(4)]), merge(5, [t(5, SENSITIVE), t(6)])) });
  assert.deepEqual(names(found), ['5-5', '3-3', '2-2', '1-1']);
  assert.deepEqual(found.rows.map((r) => [r.sensitive, r.large]), [[true, false], [true, true], [false, true], [true, false]]);
  assert.equal(found.rows[1].why, 'It changes how you sign in. It touches 23 files.');
  assert.equal(found.unread, 0);
});

test('not on the list: what the board only tried, what was refused, and a file from before without tickets', () => {
  const old = merge(2, undefined);
  delete old.tickets;
  const found = extraReview({ merges: merges(merge(1, [t(1, SENSITIVE)], { result: 'refused' }), old, merge(3, [t(3, SENSITIVE)], { result: 'interrupted' }), merge(4, [t(4, SENSITIVE)], { result: 'merging' })) });
  assert.deepEqual(found.rows, []);
});

test('a ticket you merged yourself has no file of a merge by the board, and one refused and later merged stands once', () => {
  const found = extraReview({ merges: { 7: [merge(7, [t(7, SENSITIVE)], { result: 'refused', headSha: 'b'.repeat(40) }), merge(7, [t(7, SENSITIVE)])] } });
  assert.deepEqual(names(found), ['7-7']);
});

test('it comes from the files alone, each pull request has its own tick, and a broken file is counted', () => {
  assert.equal(KIND, 'review');
  const found = extraReview({ merges: merges(merge(1, [t(9, SENSITIVE)]), merge(2, [t(9, SENSITIVE)])), broken: new Set([3, 4]), ticks: new Map([[rowName(1, 9), { at: '2027-03-05T10:00:00Z' }], ['2-9', { pr: 2 }]]) });
  assert.deepEqual(found.rows.map((r) => [r.name, r.title, r.tickedAt]), [['2-9', 'Invented ticket 9', null], ['1-9', 'Invented ticket 9', '2027-03-05T10:00:00Z']]);
  assert.equal(found.unread, 2);
});

const d = { id: 'p', repo: 'o/r', cards: [{ id: 'c1', number: 1, body: '## Goal\n\n**Depends on:** #0\n\nYou can reset an invented password.\n\nMore.' }] };
const listOf = (over = {}) => ({ ...extraReview({ merges: merges(merge(1, [t(1, SENSITIVE)]), merge(2, [t(2, LARGE)], { securityReport: false, specialist: false, position: 'all' })), ticks: new Map([['2-2', { at: '2027-03-06T12:00:00Z' }]]) }), ...over });
const html = (review, ui) => extraReviewHtml(d, review, ui);
const rows = (page) => page.split('<li class="tick-row').slice(1);

test('a row ticked and one not: the words, the count, the reason and who merged it', () => {
  const page = html(listOf());
  assert.match(page, /<h2>Extra review <span class="count">1 of 2 looked at<\/span><\/h2><span class="muted">Sensitive and large tickets that the board merged without you\. Only you tick them off\.<\/span>/);
  const [two, one] = rows(page);
  assert.match(two, /^ ticked">/);
  assert.match(two, /<input type="checkbox" id="tick-review-2-2" data-tick="review" data-tick-name="2-2" aria-label="Looked at: LS-2 Invented ticket 2" checked>/);
  assert.match(two, /<b>Looked at<\/b> <span class="muted">6 Mar<\/span>/);
  assert.match(two, /<span class="key">LS-2<\/span><span class="flags"> · Large<\/span> Invented ticket 2<\/strong><span>It touches 23 files\.<\/span>/);
  assert.match(two, /data-tick-to="off">Not looked at after all</);
  assert.match(one, /^">/);
  assert.doesNotMatch(one, / checked/);
  assert.match(one, /<b>Not looked at<\/b><\/span><\/label>/);
  assert.match(one, /Merged by the board, 1 Mar/);
  assert.match(one, /data-tick-to="on">I looked at it, tick it off</);
  assert.doesNotMatch(page, /class="tag (waits|open|holds)/);
});

test('the box stands beside the row and not in it, and both can be reached with the keyboard', () => {
  for (const row of rows(html(listOf()))) {
    assert.match(row, /<\/label><details data-fold-id="tick\/review\/[\d-]+"><summary id="tick-review-[\d-]+-row">/);
    assert.doesNotMatch(row.slice(row.indexOf('<summary'), row.indexOf('</summary>')), /<(input|label|button|a)\b/);
  }
});

test('opened: what it does, why it went by itself, and the two links', () => {
  const page = html(listOf(), { folds: { 'tick/review/1-1': true } });
  const [two, one] = rows(page);
  assert.match(one, /<details data-fold-id="tick\/review\/1-1" open>/);
  assert.doesNotMatch(two, /<details[^>]* open>/);
  assert.match(one, /<h4>What it does<\/h4><p>You can reset an invented password\.<\/p>/);
  assert.match(one, /Auto-merge was on “Almost all tickets”\. Its checks passed, and the reviewer would merge it\. The security specialist’s report did not stop it\./);
  assert.match(one, /<a href="#\/p\/board\/c1">Open the ticket<\/a> · <a href="https:\/\/github\.com\/o\/r\/pull\/1" [^>]*>What changed on GitHub<\/a>/);
  // A ticket the board no longer has: its text is not known, and it opens on GitHub.
  assert.match(two, /<p class="muted">The board doesn’t have the text of this ticket now\.<\/p>/);
  assert.match(two, /The project had no security specialist then\./);
  assert.match(two, /<a href="https:\/\/github\.com\/o\/r\/issues\/2" [^>]*>Open the ticket<\/a>/);
  assert.match(html(listOf({ rows: [{ ...listOf().rows[0], specialist: true }] })), /There was no security report\./);
});

test('empty, and both lines for what can’t be read', () => {
  assert.equal(html(null), '');
  const empty = html({ rows: [], unread: 0 });
  assert.match(empty, /<span class="count">0<\/span>/);
  assert.match(empty, /No ticket for extra review\.<\/strong> <span class="muted">A sensitive or large ticket comes here when the board merges it by itself\./);
  const unread = html({ rows: [], unread: 1, notices: ['The board can’t read data/p/ticks/review/5-1.json, so it counts as not ticked.'] });
  assert.match(unread, /<p class="notice">The board can’t read what it merged in 1 pull request, so this list may miss tickets\.<\/p><p class="notice">The board can’t read data\/p\/ticks/);
  assert.doesNotMatch(unread, /No ticket for extra review|class="count"/);
  assert.match(html(listOf({ unread: 2 })), /in 2 pull requests, so/);
});

test('a name, a reason and the ticket’s text with HTML in them are shown as text', () => {
  const bad = '<img src=x onerror=1>';
  const review = extraReview({ merges: merges(merge(1, [t(1, { key: bad, name: bad, sensitive: true, sensitiveWhy: bad })])) });
  const page = extraReviewHtml({ id: 'p', repo: 'o/r', cards: [{ id: 'c1', number: 1, body: `Invented ${bad}` }] }, review);
  assert.doesNotMatch(page, /<img/);
  assert.equal(page.match(/&lt;img/g).length, 6);
});
