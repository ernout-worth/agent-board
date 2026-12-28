// After "Fix selected" the panel keeps the form of a review (AB-85). Invented data.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const found = new Map();
const focused = [];
const element = (id) => {
  if (!found.has(id)) found.set(id, { id, value: '', textContent: '', addEventListener() {}, click() {}, focus: () => focused.push(id) });
  return found.get(id);
};
globalThis.document = { getElementById: element };
const { hooks, state } = await import('../public/shared.js');
const { ticketClick, ticketHtml } = await import('../public/ticket.js');
const { columnFor } = await import('../src/board.mjs');

const sha = 'c'.repeat(40);
const at = new Date(Date.now() - 20 * 60e3).toISOString();
const later = new Date(Date.now() - 18 * 60e3).toISOString();
const pr = { number: 12, url: 'u', title: 't', headSha: sha, baseRefName: 'main', state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', checks: [], checksState: 'pass', changedFiles: 1, additions: 1, deletions: 0 };
const finding = (title) => ({ severity: 'important', title, plain: 'P', file: 'a.ts', comment: 'c', status: 'open' });
const fixOf = (over = {}) => ({
  pr: 12, headSha: sha, status: 'new', requestedAt: at, note: 'own-note', conflict: { base: 'main' },
  findings: [{ title: 'picked-review' }], securityFindings: [{ title: 'picked-security' }], answers: [{ question: 'asked-question', answer: 'Ten', own: '' }], ...over,
});

/** The card as the board builds it: with a fix it is in Building only when the fix is for the newest commit. */
function cardOf({ fix = fixOf(), over = {} } = {}) {
  const report = { headSha: sha, summary: 'S', verdictLine: 'the-verdict', wouldMerge: false, findings: [finding('picked-review')] };
  const current = fix?.headSha === sha ? fix : null;
  const column = columnFor({ issue: { state: 'OPEN', labels: [] }, pr, sessions: [], report, fix: current });
  return {
    id: '12', name: 'Twelve', column, body: '', dependsOn: [], unblocks: [], waitsOn: [], sessions: [], reviewers: [], securitySessions: [], otherPrs: [], reviewAnswers: [], outcomes: [], mergeBlocks: [], pr, report, reportCurrent: true,
    securityReport: { headSha: sha, findings: [finding('picked-security')] }, securityCurrent: true, fix: current, fixMessage: current ? 'the fix message text' : undefined, ...over,
  };
}
function draw(card) {
  state.data = { id: 'demo', cards: [card], columns: ['building', 'review'].map((id) => ({ id, title: id === 'building' ? 'Building' : 'Your review' })) };
  return ticketHtml(card, state.data, { project: 'demo', view: 'board', item: card.id });
}
const part = (html, start, end) => html.split(start)[1]?.split(end)[0] ?? '';
const decision = (html) => part(html, 'tabindex="-1">Your decision</h3>', '<details class="drop more-fold"');
const details = (html) => part(html, 'data-key="details">', 'data-key="agent">');
const notes = (html) => html.split('data-key="agent">')[1] ?? '';
const count = (html, text) => html.split(text).length - 1;

test('a fix asked for the newest commit keeps the form of a review, with the label Building', () => {
  const card = cardOf();
  assert.equal(card.column, 'building');
  const html = draw(card);
  assert.match(html, /<span class="tag state-building">Building<\/span>/);
  assert.match(html, /What it is about/);
  assert.match(decision(html), /the-verdict[\s\S]*You asked for a fix/);
  assert.doesNotMatch(html, /data-pick|id="fix"|Something else that should change/);
  // Without a request, or with one for an older commit, Building keeps its own panel.
  for (const fix of [null, fixOf({ headSha: 'old' })]) {
    const other = draw(cardOf({ fix, over: { column: 'building' } }));
    assert.doesNotMatch(other, /more-fold|Your decision/);
    assert.match(other, /<h3>Findings<\/h3>/);
  }
  const older = draw(cardOf({ over: { column: 'building', fix: fixOf({ headSha: 'old' }) } }));
  assert.doesNotMatch(older, /more-fold|You asked for a fix/);
});

test('what was asked stands once under "Your decision": finding, security, conflict, answer and own words', () => {
  const html = decision(draw(cardOf()));
  for (const text of ['picked-review', 'picked-security', 'Fix the conflict with main', 'asked-question', 'own-note']) assert.equal(count(html, text), 1, text);
  assert.match(html, /<span class="tag security">Security<\/span> picked-security/);
  assert.match(html, /You chose “Ten”/);
  assert.match(html, /A new review comes here when the agent has pushed the fix\./);
});

test('a request that is new or sent says where it is, and never that the agent is working', () => {
  const fresh = decision(draw(cardOf()));
  assert.match(fresh, /<strong>You asked for a fix<\/strong>, 20 min ago\. A lead that watches the board sends it to the agent\./);
  assert.match(fresh, /under Notes for the agent/);
  assert.doesNotMatch(fresh, /The lead sent it/);
  const session = decision(draw(cardOf({ over: { sessions: [{ title: 's', lastActivityAt: Date.now(), link: 'claude://x' }] } })));
  assert.match(session, /No lead open\? Copy the message under Notes for the agent/);
  const sent = decision(draw(cardOf({ fix: fixOf({ status: 'sent', sentAt: later }) })));
  assert.match(sent, /20 min ago\. The lead sent it to the agent 18 min ago\./);
  assert.doesNotMatch(sent, /A lead that watches/);
  for (const html of [fresh, sent]) assert.doesNotMatch(html, /working|busy/i);
});

test('"Approve and merge" is off with the reason, and the reason belongs to the button', () => {
  const html = decision(draw(cardOf()));
  assert.match(html, /<button type="button" id="approve" data-confirm disabled aria-describedby="panel-why-12">Approve and merge<\/button>/);
  assert.match(html, /<p class="muted merge-why" id="panel-why-12">Can&#39;t merge from here: A fix was asked for on this commit\. Withdraw the fix request first\.<\/p>|<p class="muted merge-why" id="panel-why-12">Can't merge from here: A fix was asked for on this commit\. Withdraw the fix request first\.<\/p>/);
  assert.match(html, /data-act="withdraw">Withdraw the fix request</);
  // The server's own reason is used when it gives one.
  assert.match(decision(draw(cardOf({ over: { mergeBlocks: ['A check fails.'] } }))), /Can't merge from here: A check fails\. Withdraw the fix request first\./);
});

test('the message to copy stands only under Notes, and is the same as before', () => {
  const html = draw(cardOf());
  assert.equal(count(html, 'data-copy="the fix message text"'), 1);
  assert.match(notes(html), /<h3>The fix message<\/h3><p class="actions"><button type="button" id="copy-fix" class="quiet" data-copy="the fix message text" data-label="Copy message">Copy message<\/button>/);
  assert.ok(notes(html).indexOf('The fix message') < notes(html).indexOf('Per finding, for the coder'));
  assert.match(details(html), /<h3>Fix asked for<\/h3><p>Asked 20 min ago\. Not sent to the agent yet\.<\/p>/);
  assert.equal(count(html, 'own-note'), 1);
  // Nothing is choosable, so every point is under Details.
  assert.match(details(html), /picked-review/);
});

test('own text and titles are made safe', () => {
  const bad = (name) => `<img src=x onerror=${name}>`;
  const card = cardOf({ fix: fixOf({ note: bad('note'), findings: [{ title: bad('title') }], securityFindings: [{ title: bad('secure') }], answers: [{ question: bad('question'), answer: null, own: bad('own') }], conflict: { base: bad('base') } }) });
  const html = draw({ ...card, fixMessage: bad('message') });
  assert.doesNotMatch(html, /<img/);
  for (const name of ['note', 'title', 'secure', 'question', 'own', 'base']) assert.ok(html.includes(`onerror=${name}&gt;`), name);
});

test('after "Fix selected" and after "Withdraw" the keyboard goes to "Your decision"', async () => {
  const card = cardOf();
  draw(card);
  globalThis.location = { hash: '#/demo/board/12' };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ message: 'Done.' }) });
  Object.assign(hooks, { render() {}, load: async () => focused.push('loaded') });
  // "Fix selected" is clicked in a review, "Withdraw" in the panel after it.
  for (const act of ['withdraw', 'fix']) {
    draw(act === 'fix' ? cardOf({ fix: null }) : card);
    state.data.cards = [card];
    focused.length = 0;
    await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act } } : null) } });
    assert.deepEqual(focused, ['loaded', 'decision'], act);
    assert.equal(element('said').textContent, 'Done.');
  }
});

test('after "Fix selected" the own words have the label "Your note:", also when they are all there is', () => {
  assert.match(decision(draw(cardOf())), /<li>Your note: “own-note”<\/li><\/ul>/);
  const only = fixOf({ findings: [], securityFindings: [], answers: [], conflict: undefined });
  assert.match(decision(draw(cardOf({ fix: only }))), /<ul><li>Your note: “own-note”<\/li><\/ul>/);
  assert.doesNotMatch(decision(draw(cardOf({ fix: fixOf({ note: '' }) }))), /Your note/);
});

test('what was asked still says what the pull request waits on', () => {
  const card = cardOf({ over: { waitsOn: [{ state: 'OPEN', number: 3, ref: '#3', key: 'AB-3', name: 'first' }] } });
  assert.match(decision(draw(card)), /This pull request waits on [\s\S]*AB-3[\s\S]*You asked for a fix/);
});

test('a refused "Withdraw the fix request" says why, under the buttons', async () => {
  const card = cardOf({ over: { id: '13' } });
  draw(card);
  globalThis.location = { hash: '#/demo/board/13' };
  globalThis.fetch = async () => ({ ok: false, text: async () => 'the-refusal' });
  Object.assign(hooks, { render() {}, load: async () => {} });
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'withdraw' } } : null) } });
  assert.match(decision(draw(card)), /data-act="withdraw"[\s\S]*<p class="notice" role="alert">the-refusal<\/p>/);
});

test('after "My review is done" the keyboard and the view go to the line that says it went through', async () => {
  const reviewed = { kind: 'reviewed', status: 'new', headSha: sha, requestedAt: at };
  assert.match(draw(cardOf({ fix: null, over: { column: 'review', fix: reviewed } })), /<p class="signal" id="reviewed-line" tabindex="-1"><strong>You said your review is done/);
  const card = cardOf({ fix: null, over: { id: '14' } });
  draw(card);
  globalThis.location = { hash: '#/demo/board/14' };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ message: 'Noted.' }) });
  Object.assign(hooks, { render() {}, load: async () => focused.push('loaded') });
  element('reviewed-line').scrollIntoView = () => focused.push('shown');
  focused.length = 0;
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'reviewed' } } : null) } });
  assert.deepEqual(focused, ['loaded', 'shown', 'reviewed-line']);
});
