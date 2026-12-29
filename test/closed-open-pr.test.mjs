import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitingOf } from '../public/decision.js';
import { buildBoard, columnFor } from '../src/board.mjs';
import { statusText } from '../src/team.mjs';
import { issue, pull } from './demo.mjs';

// The pages hook their buttons at load; this gives them somewhere to hook to. Only the markup is looked at.
const element = () => ({ addEventListener() {}, querySelectorAll: () => [] });
globalThis.document ??= { getElementById: element };
// These read the full cards; the board opens compact (AB-147).
globalThis.localStorage ??= { getItem: (k) => (k.startsWith('lanes:') ? '{"board/cards":true}' : null), setItem() {} };
const { boardHtml } = await import('../public/board.js');
const { homeHtml } = await import('../public/home.js');
const { ticketHtml } = await import('../public/ticket.js');

const CLOSED = { state: 'CLOSED', closedAt: '2026-01-01T00:00:00Z' };
const board = (over) => buildBoard({ repo: 'example/demo', issues: [], prs: [], sessions: [], reports: {}, ...over });
const one = { ...issue(1, 'A-1 · Receipts'), ...CLOSED };
const open = pull(9, 'A-1 · Receipts', { closes: [1] });
const sameCommit = { headSha: open.headSha };
const column = (over) => board(over).cards[0].column;

test('a closed issue with an open pull request is where that pull request is', () => {
  const issueOf = (i) => ({ issue: i, sessions: [], report: null, fix: null });
  assert.equal(columnFor({ ...issueOf(one), pr: open }), 'prereview');
  assert.equal(columnFor({ ...issueOf(one), pr: open, report: sameCommit }), 'review');
  assert.equal(columnFor({ ...issueOf(one), pr: open, report: { headSha: 'older' } }), 'prereview');
  assert.equal(columnFor({ ...issueOf(one), pr: { ...open, isDraft: true } }), 'building');
  assert.equal(columnFor({ ...issueOf(one), pr: open, fix: { headSha: open.headSha, kind: 'fix' } }), 'building');
  // The same through the board, which picks the pull request.
  assert.equal(column({ issues: [one], prs: [open] }), 'prereview');
  assert.equal(column({ issues: [one], prs: [open], reports: { 9: sameCommit } }), 'review');
});

test('a closed issue with no open pull request is Done', () => {
  assert.equal(column({ issues: [one], prs: [{ ...open, state: 'MERGED' }] }), 'done');
  assert.equal(column({ issues: [one], prs: [{ ...open, state: 'CLOSED' }] }), 'done');
  assert.equal(column({ issues: [one], prs: [{ ...open, state: 'MERGED' }, { ...pull(8, 'A-1 · Old', { closes: [1] }), state: 'CLOSED' }] }), 'done');
  assert.equal(column({ issues: [one] }), 'done');
  // An open one next to a merged one still counts.
  assert.equal(column({ issues: [one], prs: [{ ...pull(7, 'A-1 · First', { closes: [1] }), state: 'MERGED' }, open] }), 'prereview');
});

test('only a closed issue with an open pull request carries the mark', () => {
  const by = (issues, prs) => board({ issues, prs }).cards[0].closedOpenPr;
  assert.equal(by([one], [open]), true);
  assert.equal(by([issue(1, 'A-1 · Receipts')], [open]), false);
  assert.equal(by([one], [{ ...open, state: 'MERGED' }]), false);
  assert.equal(by([one], []), false);
});

test('such a ticket waits for the user in Your review, and its plan is not finished', () => {
  const b = board({ issues: [one, issue(2, 'A-2 · Next')], prs: [open], reports: { 9: sameCommit } });
  const d = { ...b, chats: [], briefs: [] };
  assert.deepEqual(waitingOf(d).map((x) => x.card.number), [1]);
  assert.equal(statusText({ name: 'P', ...b }).includes('Waiting for the user\n- A-1 · Receipts: review report is in'), true);
  // The plan on Home: the card, not the issue, says what is done.
  const epic = { ...issue(3, 'Whole'), labels: ['epic'], body: '## Slice\n- [ ] #1\n- [ ] #2' };
  const e = board({ issues: [epic, one, issue(2, 'A-2 · Next')], prs: [open] });
  const home = (cards) => homeHtml({ ...e, cards, chats: [], briefs: [], plans: [], name: 'P', id: 'p' }, { project: 'p', view: 'home' });
  assert.match(home(e.cards), /0 of 2 done, 1 being made/);
  // Break: with the pull request merged the same plan counts the ticket as done.
  const merged = board({ issues: [epic, one, issue(2, 'A-2 · Next')], prs: [{ ...open, state: 'MERGED' }] });
  assert.match(home(merged.cards), /1 of 2 done/);
});

test('statusText puts it with the pull requests that need a review, not with Done', () => {
  const b = board({ issues: [one], prs: [open] });
  const text = statusText({ name: 'P', ...b });
  assert.match(text, /## Needs a pre-review\n- A-1 · Receipts/);
  assert.match(text, /Done 0/);
});

test('the card and the panel say it in words, a normal card says nothing extra', () => {
  const b = board({ issues: [one, issue(2, 'A-2 · Other')], prs: [open, pull(10, 'A-2 · Other', { closes: [2] })] });
  const d = { ...b, chats: [], briefs: [] };
  const r = { project: 'p', view: 'board' };
  const html = boardHtml(d, r);
  assert.equal((html.match(/Issue closed, PR still open/g) ?? []).length, 1);
  const panel = (c) => ticketHtml(c, d, { ...r, item: c.id });
  assert.match(panel(b.cards.find((c) => c.number === 1)), /The issue is already closed, but this pull request is still open/);
  assert.doesNotMatch(panel(b.cards.find((c) => c.number === 2)), /Issue closed|already closed/);
});

test('a ticket that waits on such an issue does not wait: the issue is closed', () => {
  const next = issue(2, 'A-2 · Next', { body: '**Depends on:** #1' });
  const b = board({ issues: [one, next], prs: [open] });
  assert.deepEqual(b.cards.find((c) => c.number === 2).waitsOn, []);
  const open1 = board({ issues: [issue(1, 'A-1 · Receipts'), next], prs: [open] });
  assert.equal(open1.cards.find((c) => c.number === 2).waitsOn.length, 1);
});
