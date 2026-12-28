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

const question = (title, more = {}) => ({ severity: 'question', title, plain: 'Invented.', status: 'open', ...more });
const options = [{ text: 'Ten', asks: 'nothing' }, { text: 'Twenty', asks: 'fix' }];

/** A ticket in "Your review" whose two reports ask something. */
function asking({ state: prState = 'OPEN', column = 'review' } = {}) {
  const report = { headSha: 'abc', summary: 'Invented.', findings: [question('Open question', { options }), question('Answered question', { options }), question('Old form question'), question('Closed question', { status: 'resolved' })] };
  const securityReport = { headSha: 'abc', summary: 'Invented.', findings: [question('Security question'), question('Closed security question', { status: 'resolved' })] };
  const pr = { number: 7, url: 'u', title: 'PR', headSha: 'abc', baseRefName: 'main', state: prState, mergeable: 'MERGEABLE', checks: [], checksState: 'pass', changedFiles: 1, additions: 1, deletions: 0 };
  return { id: 'issue-1', number: 1, name: 'One', column, body: '', dependsOn: [], unblocks: [], waitsOn: [], sessions: [], reviewers: [], securitySessions: [], otherPrs: [], reviewAnswers: [{ question: 'Answered question', choice: 'Ten', asks: 'nothing', at: new Date().toISOString() }], outcomes: [], mergeBlocks: [], comments: [], pr, report, reportCurrent: true, securityReport, securityCurrent: true };
}
const panelOf = (card) => {
  state.data = { id: 'demo', cards: [card], columns: [{ id: card.column, title: 'Column' }], requests: [], securityRole: true };
  return ticketHtml(card, state.data, { project: 'demo', view: 'board' });
};
const amber = '<span class="tag waits">Question</span>';
const neutral = '<span class="tag sev sev-question">Question</span>';
/** title -> the tag before it, in the findings of both reports. */
const inReport = (html) => Object.fromEntries([...html.matchAll(/<summary>(<span class="tag [^"]*">Question<\/span>) <span>([^<]*)<\/span>/g)].map((m) => [m[2], m[1]]));
/** title -> the tag next to its tick box. */
const inList = (html) => Object.fromEntries([...html.matchAll(/data-pick(?:-security)?="\d+"[^>]*> (<span class="tag [^"]*">Question<\/span>)(?: <span class="tag security">Security<\/span>)? <span>([^<]*)/g)].map((m) => [m[2], m[1]]));

test('an open question without an answer is amber in the report and in the list to choose from; an answered or closed one is neutral', () => {
  const html = panelOf(asking());
  assert.deepEqual(inReport(html), { 'Open question': amber, 'Answered question': neutral, 'Old form question': amber, 'Closed question': neutral, 'Security question': amber, 'Closed security question': neutral });
  assert.deepEqual(inList(html), { 'Old form question': amber, 'Security question': amber });
});

test('no question is amber on a pull request that is merged or closed', () => {
  for (const prState of ['MERGED', 'CLOSED']) {
    const found = inReport(panelOf(asking({ state: prState, column: 'done' })));
    assert.equal(Object.keys(found).length, 6);
    assert.deepEqual([...new Set(Object.values(found))], [neutral], prState);
  }
});
