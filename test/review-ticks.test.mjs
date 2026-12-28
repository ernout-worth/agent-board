// What is ticked and typed in the panel of a review: it opens its fold, is counted and goes along with "Fix selected" (AB-84). Invented data.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const listeners = {};
const found = new Map();
const element = (id) => {
  if (!found.has(id)) found.set(id, { id, value: '', textContent: '', addEventListener: (type, f) => (listeners[type] = f), click() {}, focus() {} });
  return found.get(id);
};
globalThis.document = { getElementById: element };
const { state } = await import('../public/shared.js');
const { applyDraft, askFix, ticketClick, ticketHtml } = await import('../public/ticket.js');

const sha = 'b'.repeat(40);
const finding = (title, severity = 'minor') => ({ severity, title, plain: 'P', status: 'open' });
const pr = { number: 9, url: 'u', title: 't', headSha: sha, baseRefName: 'main', state: 'OPEN', isDraft: false, mergeable: 'CONFLICTING', checks: [], checksState: 'pass', changedFiles: 1, additions: 1, deletions: 0 };
const card = {
  id: '9', name: 'Nine', column: 'review', body: '', dependsOn: [], unblocks: [], waitsOn: [], sessions: [], reviewers: [], securitySessions: [], otherPrs: [], reviewAnswers: [], outcomes: [], mergeBlocks: [], pr,
  report: { headSha: sha, summary: 'S', findings: [finding('big', 'important'), finding('one'), finding('two')] }, reportCurrent: true,
  securityReport: { headSha: sha, createdAt: 'x', findings: [finding('sec')] }, securityCurrent: true,
};
state.data = { id: 'demo', cards: [card], columns: [{ id: 'review', title: 'Your review' }] };
const draw = () => ticketHtml(card, state.data, { project: 'demo', view: 'board', item: '9' });
const opened = (html, key) => new RegExp(`data-key="${key}" open>`).test(html);
/** A tick or typing in the panel, as the page reports it. */
const input = (target) => listeners.input({ target: { dataset: {}, ...target } });
const tick = (name, value, checked, fold = null) => input({ dataset: { [name]: value }, checked, closest: () => fold });

test('a minor tick and text in the field open their folds on a new drawing, and are counted', () => {
  let html = draw();
  assert.equal(opened(html, 'minor'), false);
  assert.equal(opened(html, 'note'), false);
  assert.match(html, /<span id="minor-ticked"><\/span>/);
  // Right after a click, without drawing: the line of the fold counts along.
  const boxes = [{ checked: true }, { checked: false }, { checked: false }];
  tick('pick', '1', true, { querySelectorAll: () => boxes });
  assert.equal(element('minor-ticked').textContent, ', 1 ticked');
  boxes.forEach((b) => (b.checked = true));
  tick('pick', '2', true, { querySelectorAll: () => boxes });
  assert.equal(element('minor-ticked').textContent, ', all ticked');
  tick('pick', '2', false);
  html = draw();
  assert.equal(opened(html, 'minor'), true);
  assert.equal(opened(html, 'note'), false);
  assert.match(html, /<span id="minor-ticked">, 1 ticked<\/span>/);
  tick('pickSecurity', '0', true);
  assert.match(draw(), /<span id="minor-ticked">, 2 ticked<\/span>/);
  input({ id: 'fix-note', value: 'typed' });
  assert.equal(opened(draw(), 'note'), true);
  // applyDraft puts the ticks and the text back.
  const picks = [0, 1, 2].map((n) => ({ dataset: { pick: String(n) }, checked: false }));
  applyDraft({ querySelectorAll: (s) => (s === '[data-pick]' ? picks : []) });
  assert.deepEqual(picks.map((b) => b.checked), [true, true, false]);
  assert.equal(element('fix-note').value, 'typed');
});

test('"Fix selected" sends the same for the same ticks, of both reports and with the conflict', async () => {
  askFix(card);
  state.data = { id: 'demo', cards: [card], columns: [{ id: 'review', title: 'Your review' }] };
  globalThis.location = { hash: '#/demo/board/9' };
  let sent;
  globalThis.fetch = async (url, options) => {
    sent = { url, body: JSON.parse(options.body) };
    return { ok: false, text: async () => 'stop' };
  };
  const { hooks } = await import('../public/shared.js');
  Object.assign(hooks, { render() {}, load() {} });
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'fix' } } : null) } });
  assert.equal(sent.url, '/api/projects/demo/prs/9/fix');
  assert.deepEqual(sent.body, { headSha: sha, findings: [0, 1], securityFindings: [0], note: 'typed', conflict: true });
});
