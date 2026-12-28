import assert from 'node:assert/strict';
import { test } from 'node:test';

// ticket.js and shared.js listen on the page when they load; only that much of a page is needed.
globalThis.document = { getElementById: () => ({ addEventListener() {} }) };
const { conflictPickHtml } = await import('../public/decision.js');
const { checksTag, conflictTag, state } = await import('../public/shared.js');
const { ticketHtml } = await import('../public/ticket.js');

const conflicting = { state: 'OPEN', mergeable: 'CONFLICTING', baseRefName: 'main' };

test('the checks of a pull request are drawn as their own kind, with its sign', () => {
  assert.equal(checksTag('pass'), '<span class="tag holds"><span aria-hidden="true">✓</span> Checks pass</span>');
  assert.equal(checksTag('fail'), '<span class="tag open"><span aria-hidden="true">✕</span> Checks fail</span>');
  assert.equal(checksTag('running'), '<span class="tag making">Checks running</span>');
  assert.equal(checksTag('none'), '<span class="tag later">No checks</span>');
});

test('a conflict is drawn as open, on the card and on its tick box', () => {
  const open = '<span class="tag open"><span aria-hidden="true">✕</span> ';
  assert.equal(conflictTag(conflicting), `${open}Conflicts with main</span>`);
  assert.ok(conflictPickHtml(conflicting).includes(`${open}Conflict</span>`));
});

test('the tickets a ticket depends on are not amber in its panel', () => {
  state.data = { id: 'demo', cards: [] };
  const dependsOn = ['CLOSED', 'OPEN', 'UNKNOWN'].map((s, i) => ({ state: s, ref: `#${i}` }));
  const card = { id: 'issue-1', number: 1, name: 'One', column: 'ready', body: '', dependsOn, unblocks: [], waitsOn: [], sessions: [], reviewers: [], securitySessions: [], otherPrs: [], reviewAnswers: [], outcomes: [], mergeBlocks: [], comments: [] };
  const html = ticketHtml(card, { id: 'demo', cards: [card], columns: [{ id: 'ready', title: 'Ready' }], requests: [] }, { project: 'demo', view: 'board' });
  assert.match(html, /<li><span class="tag holds"><span aria-hidden="true">✓<\/span> Done<\/span> /);
  assert.match(html, /<li><span class="tag later">Open<\/span> /);
  assert.match(html, /<li><span class="tag later">Unknown<\/span> /);
  assert.doesNotMatch(html, /tag waits/);
});
