// The board stays quick with many sessions (AB-256): a title is read once per build, whatever the number of tickets, and the cards
// hold what they held before. It counts reads and measures no time. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBoard } from '../src/board.mjs';

const T = '2026-07-01T10:00:00Z';
const NOW = Date.parse('2026-07-02T10:00:00Z');
const issue = (number) => ({ number, title: `SHOP-${number} · Invented ${number}`, body: '', labels: [], state: 'OPEN', url: `https://github.com/example/shop/issues/${number}`, updatedAt: T });
const pull = (number, ticket, branch) => ({ number, title: `SHOP-${ticket} · Invented ${ticket}`, body: '', closes: [ticket], closesElsewhere: false, branch, state: 'OPEN', isDraft: false, headSha: 'a', checks: [], files: ['a.mjs'], filesComplete: true, url: `https://github.com/example/shop/pull/${number}`, updatedAt: T });
const build = (more) => buildBoard({ repo: 'example/shop', prs: [], reports: {}, securityRole: true, now: NOW, ...more });

/** 1000 sessions whose title counts how often it is read. */
function counted() {
  const title = (i) => [`SHOP-${(i % 50) + 1} · Work`, `Review of PR #${900 + (i % 20)}`, `Security review of PR #${900 + (i % 20)}`, 'SHOP-1 to SHOP-50 · Much at once', `Plan: Invented ${i}`, `A chat ${i}`, `Design: Invented ${i}`, `Status: Invented ${i}`][i % 8];
  return Array.from({ length: 1000 }, (_, i) => {
    const s = { id: `local_${i}`, branch: `claude/b-${i}`, isArchived: false, lastActivityAt: NOW - i, reads: 0 };
    return Object.defineProperty(s, 'title', { get: () => (s.reads++, title(i)) });
  });
}

test('a title is read a fixed number of times, whatever the number of tickets', () => {
  const brief = { slug: 'x', name: 'Invented', status: 'approved', epic: null, body: '', updatedAt: T };
  const reads = (tickets) => {
    const sessions = counted();
    const prs = Array.from({ length: 20 }, (_, i) => pull(900 + i, i + 1, `feature/${i}`));
    const { cards } = build({ issues: Array.from({ length: tickets }, (_, i) => issue(i + 1)), prs, sessions, briefs: [brief] });
    // The sessions are on the cards, so there was something to read them for.
    assert.ok(cards.find((c) => c.id === '30').sessions.length > 100);
    // A designer or an architect may also be read for each brief: that does not grow with the tickets.
    return sessions.filter((_, i) => i % 8 !== 4 && i % 8 !== 6).map((s) => s.reads);
  };
  for (const tickets of [50, 200]) {
    // Its role, the keys in it, and the keys it starts with: once each.
    assert.equal(Math.max(...reads(tickets)), 3, `${tickets} tickets`);
  }
});

test('the cards hold the same sessions in the same order: every role, title or branch, a range, two for one pull request', () => {
  const session = (id, title, ago, more = {}) => ({ id, title, branch: null, isArchived: false, lastActivityAt: NOW - ago * 1000, ...more });
  const sessions = [
    session('coder', 'SHOP-1 · Cart', 9),
    session('branch', 'No key in this one', 8, { branch: 'claude/shop-1-cart' }),
    session('pr-branch', 'Nothing here either', 7, { branch: 'feature/cart' }),
    session('issue-branch', 'Another chat', 6, { branch: 'x/issue-2' }),
    session('range', 'SHOP-1 to SHOP-3 · Three at once', 5),
    session('review-old', 'Review of PR #900: SHOP-1', 50),
    session('security-old', 'Security review of PR #900', 40),
    session('review-new', 'Review of PR #900', 4, { branch: 'feature/cart' }),
    session('security-new', 'Security review of PR #900', 3),
    session('review-other', 'Review of PR #999', 2),
    ...['Plan', 'Specs map', 'Context', 'Look-back', 'Prototype stories', 'Design', 'Security plan', 'Security', 'Threat model', 'Baselines', 'Test', 'Test 3', 'Status', 'Request 2'].map((start, i) => session(start, `${start}: SHOP-2`, 100 + i)),
  ];
  const { cards } = build({ issues: [issue(1), issue(2), issue(3)], prs: [pull(900, 1, 'feature/cart')], sessions });
  const on = (id, list) => cards.find((c) => c.id === id)[list].map((s) => s.id);
  assert.deepEqual(on('1', 'sessions'), ['range', 'pr-branch', 'branch', 'coder']);
  assert.deepEqual(on('1', 'reviewers'), ['review-new', 'review-old']);
  assert.deepEqual(on('1', 'securitySessions'), ['security-new', 'security-old']);
  assert.deepEqual(on('2', 'sessions'), ['range', 'issue-branch', 'Plan', 'Specs map', 'Context', 'Look-back', 'Prototype stories', 'Design', 'Security plan', 'Security', 'Threat model', 'Baselines', 'Test', 'Test 3', 'Status', 'Request 2']);
  assert.deepEqual(on('3', 'sessions'), ['range']);
  assert.deepEqual([on('2', 'reviewers'), on('3', 'securitySessions')], [[], []]);
});

test('a brief still has the designer or the architect that is on it', () => {
  const brief = (slug, name) => ({ slug, name, status: 'approved', epic: null, body: '', updatedAt: T });
  const sessions = [{ id: 'd', title: 'Design: Cart', lastActivityAt: NOW - 1000 }, { id: 'p', title: 'Plan: Mail', lastActivityAt: NOW - 1000 }];
  const { cards } = build({ issues: [], sessions, briefs: [brief('cart', 'Cart'), brief('mail', 'Mail')] });
  assert.deepEqual(cards.map((c) => [c.name, c.turn.who]), [['Cart', 'designer'], ['Mail', 'architect']]);
});

test('nothing is kept between two builds: a session can get another title at any moment', () => {
  const sessions = [{ id: 'a', title: 'SHOP-1 · Cart', lastActivityAt: 1 }];
  const of = () => build({ issues: [issue(1), issue(2)], sessions }).cards.map((c) => c.sessions.length);
  assert.deepEqual(of(), [1, 0]);
  sessions[0].title = 'SHOP-2 · Pay';
  assert.deepEqual(of(), [0, 1]);
});
