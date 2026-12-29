import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBoard, keyOf } from '../src/board.mjs';
import { buildFeedback } from '../src/feedback.mjs';
import { ideaTicketArgs } from '../src/github.mjs';
import { ideaTicketBlocks, ticketTitle } from '../src/ideas.mjs';
import { findCard } from '../src/team.mjs';
import { inputHtml } from '../public/input.js';
import { demoProject, issue } from './demo.mjs';

const idea = (n, title, labels = [], over = {}) => issue(n, title, { labels: ['idea', ...labels], ...over });
const args = (i, over) => ideaTicketArgs({ repo: 'o/mine', isPrivate: true, issue: i, ...over });
const board = (issues) => buildBoard({ repo: 'o/mine', issues, prs: [], sessions: [], reports: {} });

test('the gh calls: the label, then one edit with status:ticket and IDEA-<n> in the title', () => {
  const a = args(idea(12, 'Gift wrapping', ['epic:3']));
  assert.deepEqual(a.label.slice(0, 5), ['label', 'create', 'status:ticket', '--repo', 'o/mine']);
  assert.deepEqual(a.edit, ['issue', 'edit', '12', '--repo', 'o/mine', '--add-label', 'status:ticket', '--title', 'IDEA-12 · Gift wrapping']);
});

test('a title that starts with IDEA-<its own number> stays; another key still gets IDEA-<n> in front', () => {
  assert.deepEqual(args(idea(12, 'IDEA-12 · Gift wrapping')).edit, ['issue', 'edit', '12', '--repo', 'o/mine', '--add-label', 'status:ticket']);
  assert.equal(ticketTitle(12, 'IDEA-12: Gift wrapping'), 'IDEA-12: Gift wrapping');
  assert.equal(ticketTitle(12, 'IDEA-123 · Other'), 'IDEA-12 · IDEA-123 · Other');
  assert.equal(ticketTitle(12, 'IDEA-7 · Other'), 'IDEA-12 · IDEA-7 · Other');
  assert.deepEqual(args(idea(5, 'USB-3: Charge faster')).edit.slice(-2), ['--title', 'IDEA-5 · USB-3: Charge faster']);
});

test('a public or unknown repository gives an error and no arguments', () => {
  for (const isPrivate of [false, undefined, null, 'true']) assert.throws(() => args(idea(12, 'A'), { isPrivate }), /not private/);
  assert.throws(() => args(idea(12, 'A'), { repo: undefined, isPrivate: undefined }), /not private/);
});

test('refused for a report, a closed idea, a ticket, another issue and a missing one', () => {
  assert.equal(ideaTicketBlocks(idea(1, 'A'), true), null);
  assert.match(ideaTicketBlocks(idea(1, 'A'), false), /not private/);
  assert.match(ideaTicketBlocks(issue(2, 'A report', { labels: ['idea', 'feedback'] }), true), /not an idea/);
  assert.match(ideaTicketBlocks(issue(2, 'A report', { labels: ['feedback'] }), true), /not an idea/);
  assert.match(ideaTicketBlocks(issue(3, 'Plain'), true), /not an idea/);
  assert.match(ideaTicketBlocks(undefined, true), /not an idea/);
  assert.match(ideaTicketBlocks(idea(4, 'A', [], { state: 'CLOSED' }), true), /closed/);
  assert.match(ideaTicketBlocks(idea(5, 'A', ['status:ticket']), true), /ticket already/);
  assert.throws(() => args(idea(5, 'A', ['status:ticket'])), /ticket already/);
});

test('keyOf and findCard find IDEA-<n>, also with no key in the title', () => {
  const t = idea(12, 'Gift wrapping', ['status:ticket']);
  assert.equal(keyOf(t), 'IDEA-12');
  assert.equal(keyOf(issue(7, 'A report', { labels: ['feedback', 'status:ticket'] })), 'FB-7');
  assert.equal(keyOf(idea(12, 'IDEA-12 · Gift wrapping', ['status:ticket'])), 'IDEA-12');
  assert.equal(keyOf(idea(12, 'Gift wrapping')), null);
  const b = board([t]);
  assert.equal(b.cards.length, 1);
  assert.equal(b.cards[0].column, 'ready');
  assert.equal(findCard(b.cards, 'IDEA-12').number, 12);
  assert.equal(findCard(b.cards, 'idea-12').number, 12);
  assert.equal(findCard(b.cards, '#12').number, 12);
  assert.equal(findCard(b.cards, '12').key, 'IDEA-12');
});

test('a card with epic:<n> is in the lane of that epic, when #n is an epic', () => {
  const e = (n) => issue(n, `Release ${n}`, { labels: ['epic'] });
  const t = (n, labels) => idea(n, 'Idea', ['status:ticket', ...labels]);
  const b = board([e(1), e(2), issue(3, 'Plain'), t(10, ['epic:1']), t(11, ['epic:3']), t(12, []), t(13, ['epic:1']), t(14, ['epic:x', 'epic:2'])]);
  const epicOf = (n) => b.cards.find((c) => c.number === n).epic;
  assert.equal(epicOf(10), 1);
  assert.equal(epicOf(11), null);
  assert.equal(epicOf(12), null);
  assert.equal(epicOf(14), 2);
});

test('a sub-issue or the list of an epic wins over the label', () => {
  const listed = issue(1, 'Release 1', { labels: ['epic'], body: '## A\n\n- [ ] #11' });
  const parent = issue(2, 'Release 2', { labels: ['epic'], subIssues: [{ repo: 'o/mine', number: 10 }] });
  const other = issue(3, 'Release 3', { labels: ['epic'] });
  const b = board([listed, parent, other, idea(10, 'A', ['status:ticket', 'epic:3']), idea(11, 'B', ['status:ticket', 'epic:3'])]);
  assert.equal(b.cards.find((c) => c.number === 10).epic, 2);
  assert.equal(b.cards.find((c) => c.number === 11).epic, 1);
});

test('the demo: Make ticket takes the idea out of Ideas and puts IDEA-<n> in Ready in the lane of the epic', () => {
  const demo = demoProject();
  const look = () => {
    const { issues, isPrivate } = demo.github();
    const b = buildBoard({ repo: 'example/demo', issues, prs: [], sessions: [], reports: {} });
    return { b, f: buildFeedback({ issues, isPrivate, cards: b.cards, epics: b.epics }) };
  };
  const row = () => look().f.items.find((x) => x.number === 18);
  assert.equal(row().column, 'accepted');
  assert.equal(findCard(look().b.cards, 'IDEA-18'), undefined);
  demo.ideaTicket(18);
  const { b, f } = look();
  // It stays in the list, on its way, with its ticket.
  assert.deepEqual([row().column, row().ticket.key], ['progress', 'IDEA-18']);
  assert.ok(f.items.length);
  const card = findCard(b.cards, 'IDEA-18');
  assert.deepEqual([card.column, card.epic, card.name], ['ready', 8, 'Let a customer save a wish list']);
});

test('the button is on every open idea in the list and on the open idea, one click', () => {
  const demo = demoProject();
  const { issues, isPrivate } = demo.github();
  const b = buildBoard({ repo: 'example/demo', issues, prs: [], sessions: [], reports: {} });
  const f = buildFeedback({ issues, isPrivate, cards: b.cards, epics: b.epics });
  const ideas = f.items.filter((x) => x.source === 'user' && x.column === 'accepted');
  const ui = { href: () => '#', ic: () => '', ago: () => 'then', fb: {} };
  const html = inputHtml({ repo: 'example/demo' }, { project: 'demo', view: 'feedback' }, f, null, {}, ui);
  assert.equal(html.match(/data-idea-ticket/g).length, ideas.length);
  const open = inputHtml({ repo: 'example/demo' }, { project: 'demo', view: 'feedback' }, f, '18', {}, ui);
  assert.equal(open.match(/data-idea-ticket/g).length, 1);
  assert.match(open, /Make ticket/);
});
