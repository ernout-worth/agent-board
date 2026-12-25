import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBoard } from '../src/board.mjs';
import { buildFeedback } from '../src/feedback.mjs';
import { buildIdeas, isIdea } from '../src/ideas.mjs';
import { feedbackHtml } from '../public/feedback.js';
import { demoProject, issue } from './demo.mjs';

const idea = (n, labels = [], over = {}) => issue(n, `Idea ${n}`, { labels: ['idea', ...labels], ...over });
const epic = (n, over = {}) => issue(n, `E${n} · Release`, { labels: ['epic'], ...over });
const CLOSED = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: new Date(Date.now() - 1e6).toISOString() };
const board = (issues) => buildBoard({ repo: 'example/demo', issues, prs: [], sessions: [], reports: {} });
const groupsOf = (issues) => buildIdeas({ issues, epics: board(issues).epics }).map((g) => [g.epic?.number ?? null, g.items.map((x) => x.number)]);

test('an issue with idea and without feedback is an idea; with feedback it stays a report', () => {
  assert.equal(isIdea(idea(1)), true);
  assert.equal(isIdea(issue(2, 'R', { labels: ['feedback', 'idea'] })), false);
  assert.equal(isIdea(issue(3, 'R', { labels: ['feedback', 'kind:idea'] })), false);
  const f = buildFeedback({ isPrivate: true, issues: [issue(2, 'R', { labels: ['feedback', 'idea'] }), issue(3, 'R', { labels: ['feedback', 'kind:idea'] })] });
  assert.deepEqual(f.items.map((x) => x.number), [2, 3]);
  assert.deepEqual(f.ideas, []);
});

test('a closed idea and an idea that is a ticket are not in the column', () => {
  assert.deepEqual(groupsOf([idea(1), idea(2, [], CLOSED), idea(3, ['status:ticket'])]), [[null, [1]]]);
});

test('epic:<n> of an open epic gives that group; anything else gives No epic', () => {
  const issues = [epic(10), epic(11, CLOSED), issue(12, 'A-12 · Plain ticket'), idea(1, ['epic:10']), idea(2, ['epic:11']), idea(3, ['epic:12']), idea(4, ['epic:']), idea(5, ['epic:abc']), idea(6, ['epic:99']), idea(7)];
  assert.deepEqual(groupsOf(issues), [[10, [1]], [null, [2, 3, 4, 5, 6, 7]]]);
  assert.equal(buildIdeas({ issues, epics: board(issues).epics })[0].epic.name, 'E10 · Release');
});

test('with several epic labels the first open epic counts', () => {
  const issues = [epic(10, CLOSED), epic(11), epic(12), idea(1, ['epic:10', 'epic:12', 'epic:11'])];
  assert.deepEqual(groupsOf(issues), [[12, [1]]]);
});

test('groups follow the order of the epics on Board, No epic is last, ideas keep the order they came in', () => {
  const issues = [idea(1), idea(2, ['epic:20']), idea(3, ['epic:10']), idea(4, ['epic:20']), epic(20), epic(10)];
  assert.deepEqual(groupsOf(issues), [[10, [3]], [20, [2, 4]], [null, [1]]]);
});

test('a public repository, or one not known, has no tab and no ideas; a private one has the tab, with only ideas or with only closed ones', () => {
  const issues = [idea(1), issue(2, 'R', { labels: ['feedback'] })];
  assert.equal(buildFeedback({ issues, isPrivate: false }), null);
  assert.equal(buildFeedback({ issues, isPrivate: undefined }), null);
  assert.equal(buildFeedback({ issues: [idea(1)], isPrivate: false }), null);
  const f = buildFeedback({ issues: [idea(1)], isPrivate: true });
  assert.deepEqual(f.items, []);
  assert.deepEqual(f.ideas.map((g) => g.items.map((x) => x.number)), [[1]]);
  assert.deepEqual(buildFeedback({ issues: [idea(1, [], CLOSED)], isPrivate: true }).ideas, []);
});

test('Board makes no card of an idea without status:ticket, and an idea is never an epic', () => {
  const listed = idea(1, [], { body: '## Basics\n\n- [ ] #2\n- [ ] #3' });
  const withLabel = idea(4, ['epic']);
  const ticket = issue(5, 'I-5 · Made from an idea', { labels: ['idea', 'status:ticket'], body: '## Basics\n\n- [ ] #2\n- [ ] #3' });
  const b = board([listed, withLabel, ticket, issue(2, 'A-2 · Thing'), issue(3, 'A-3 · Thing')]);
  assert.deepEqual(b.cards.map((c) => c.number), [2, 3, 5]);
  assert.deepEqual(b.epics, []);
});

test('the demo shows ideas under its epic and under No epic; the report with kind:idea stays a report', () => {
  const d = demoProject().github();
  const f = buildFeedback({ issues: d.issues, isPrivate: true, epics: board(d.issues).epics });
  assert.deepEqual(f.ideas.map((g) => [g.epic?.number ?? null, g.items.length]), [[8, 1], [null, 3]]);
  assert.ok(f.items.some((x) => x.number === 10));
  const ui = { href: (r) => `#/${r.project}/${r.view}/${r.item ?? ''}`, ic: () => '' };
  const r = { project: 'demo', view: 'feedback' };
  const html = feedbackHtml({ repo: 'example/demo' }, r, f, null, {}, ui);
  assert.match(html, /<section class="fb-ideas" aria-label="Ideas"><h2>Ideas <span class="count">4<\/span><\/h2><p class="hint">Your own ideas, by epic<\/p><form[\s\S]*<\/form><h3>DEMO/);
  assert.ok(html.indexOf('<h3>No epic</h3>') > html.indexOf('<h3>DEMO'));
  assert.ok(html.indexOf('Gift wrapping') < html.indexOf('A weekly summary'));
  const open = feedbackHtml({ repo: 'example/demo' }, r, f, '18', {}, ui);
  assert.match(open, /Let a customer save a wish list/);
  assert.match(open, /Epic: <a [^>]*>DEMO · First release \(#8\)<\/a>/);
  assert.match(open, /issues\/18/);
  assert.match(feedbackHtml({ repo: 'example/demo' }, r, f, '19', {}, ui), /Epic: No epic/);
});
