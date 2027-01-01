// The titles the team gives its sessions, made by src/team.mjs and read back by the board. Invented names only.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildBoard } from '../src/board.mjs';
import { isFor, keysAtStart, roleOf, titleOf } from '../src/session-titles.mjs';
import { startInstructions } from '../src/team.mjs';

const settings = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));
const project = { id: 'demo', name: 'Demo shop', repo: 'example/demo', dir: '/work/demo', roles: ['security'] };
const LONG = 'A customer can send back every single thing they ever ordered from us';
const brief = (name, status = 'approved') => ({ slug: 'returns', name, status, body: '## Why\n\nBecause.\n', path: 'data/demo/briefs/returns.md', files: [] });
const pr = { number: 7, url: 'https://github.com/example/demo/pull/7', headSha: 'a'.repeat(40) };
const card = { id: '1', number: 1, key: 'DEMO-1', name: LONG, url: 'https://github.com/example/demo/issues/1', pr, reportCurrent: true, together: [], dependsOn: [], waitsOn: [], column: 'ready', epic: 9 };
const request = { n: 4, tab: 'adr', kind: 'change', status: 'new', title: LONG, path: 'docs/adr/1.md', text: 'Change it.' };
const start = (role, target, over = {}) => startInstructions({ role, project, target, settings, boardDir: '/work/board', ...over }).title;

test('every title src/team.mjs makes is read back to its role and its subject', () => {
  const read = (title) => {
    const { role, about } = roleOf({ title });
    return [role, about];
  };
  const cut = (start) => ({ name: LONG.slice(0, 59 - start.length) });
  const cases = [
    [start('architect', { brief: brief(LONG) }), 'architect', cut('Plan: ')],
    [start('architect', {}, { mapJob: true }), 'architect', { name: 'Demo shop' }],
    [start('architect', {}, { lookbackJob: true, waiting: { plans: [{ slug: 'returns', name: 'Returns', tickets: 1 }], points: [], unreadable: [] } }), 'architect', { name: 'Demo shop' }],
    [start('designer', { brief: brief(LONG) }), 'designer', cut('Design: ')],
    [start('designer', { card }), 'designer', { name: `DEMO-1 · ${LONG}`.slice(0, 59 - 'Design: '.length) }],
    [start('security', { brief: brief(LONG) }, { plan: {}, securityDoc: true }), 'security', cut('Security plan: ')],
    [start('security', { card }, { securityDoc: true }), 'security', { pr: 7 }],
    [start('security', {}), 'security', { name: 'Demo shop' }],
    [startInstructions({ role: 'architect', project: { ...project, prototype: 'proto' }, settings, boardDir: '/work/board', target: { storiesJob: { folder: '/work/demo/proto', prefix: 'proto', commit: null, dirty: false, next: 1, previous: null } } }).title, 'architect', { name: 'Demo shop' }],
    [start('reviewer', { card }), 'reviewer', { pr: 7 }],
    [start('tester', { brief: brief(LONG) }, { commit: 'b'.repeat(40), testNumber: 3, cards: [], boardPort: 4317 }), 'tester', cut('Test: ')],
    [start('tester', {}, { commit: 'b'.repeat(40), testNumber: 3, cards: [], boardPort: 4317 }), 'tester', { n: 3, name: 'Demo shop' }],
    [start('coder', { card }), 'coder', { keys: ['DEMO-1'] }],
    [start('coder', { cards: [card, { ...card, id: '2', number: 2, key: 'DEMO-2' }] }), 'coder', { keys: ['DEMO-1', 'DEMO-2'] }],
    [start('scrum', {}), 'scrum', { name: 'Demo shop' }],
    [start('reviewer', { card: { ...card, pr: null } }, { ready: true }), 'reviewer', { ticket: 1 }],
    [start('architect', {}, { contextJob: true }), 'architect', { name: 'Demo shop' }],
    // A request says which one it is. Who works on it follows from its tab (src/agents.mjs).
    [start('architect', {}, { request }), null, { n: 4, name: LONG.slice(0, 59 - 'Request 4: '.length) }],
  ];
  for (const [title, role, about] of cases) {
    assert.ok(title.length <= 59, title);
    assert.deepEqual(read(title), [role, about], title);
  }
});

test('the security specialist writing the whole threat model is read too', () => {
  const title = start('security', { threatModel: true }, { securityDoc: true });
  assert.equal(title, 'Threat model: Demo shop');
  assert.deepEqual(roleOf({ title }), { role: 'security', job: 'threatModel', about: { name: 'Demo shop' } });
});

test('a long project name is cut in every title, also the kinds with the project in them', () => {
  const long = { ...project, name: LONG };
  for (const [role, over] of [['security', {}], ['tester', { commit: 'b'.repeat(40), testNumber: 3, cards: [], boardPort: 4317 }], ['scrum', {}]]) {
    assert.equal(startInstructions({ role, project: long, target: {}, settings, boardDir: '/work/board', ...over }).title.length, 59, role);
  }
});

test('a brief with a name longer than the cut is still its own', () => {
  const title = start('designer', { brief: brief(LONG) });
  assert.equal(title.length, 59);
  assert.ok(isFor({ title }, 'design', LONG));
  assert.ok(!isFor({ title }, 'design', 'Another brief'));
  assert.ok(!isFor({ title }, 'plan', LONG));
});

test('a title of a chat you started gives no role', () => {
  for (const title of ['Planning the next release with the lead', 'Design of the checkout', 'Review of the plan', 'DEMO-1: Sign-in page', 'About DEMO-1 · later', 'demo-1 · small', 'Team DEMO', '', undefined]) {
    assert.deepEqual(roleOf({ title }), { role: null, job: null, about: null }, String(title));
  }
});

test('a title that starts with "Reviewer standing by" is a reviewer, whatever follows, and the ticket is the number after "ticket"', () => {
  for (const title of ['Reviewer standing by (ticket 12)', 'Reviewer standing by LS-3 (ticket 12)', 'Reviewer standing by (ticket 12, LS-3)', 'reviewer standing by for Ticket #12']) {
    assert.deepEqual(roleOf({ title }), { role: 'reviewer', job: 'standBy', about: { ticket: 12 } }, title);
  }
  for (const title of ['Reviewer standing by', 'Reviewer standing by for LS-3']) assert.deepEqual(roleOf({ title }), { role: 'reviewer', job: 'standBy', about: {} }, title);
  assert.equal(roleOf({ title: 'Reviewer standing bytes' }).role, null);
  const coder = 'LS-3 · Reviewer standing by (ticket 12)';
  assert.deepEqual([roleOf({ title: coder }).role, keysAtStart(coder)], ['coder', ['LS-3']]);
});

test('a reviewer who stands by is never a session that builds the ticket, also with a key in its title', () => {
  const issues = [{ number: 12, title: 'LS-3 · Invented', state: 'OPEN', labels: [], body: '', url: 'u', createdAt: '2026-05-01T10:00:00Z', subIssues: [] }];
  const session = (id, title) => ({ id, title, link: `claude://x/${id}`, isArchived: false, lastActivityAt: 1, createdAt: 1 });
  const { cards } = buildBoard({ repo: 'o/r', issues, prs: [], reports: {}, sessions: [session('c', 'LS-3 · Invented'), session('r', 'Reviewer standing by LS-3 (ticket 12)')] });
  assert.deepEqual(cards[0].sessions.map((s) => s.id), ['c']);
});
