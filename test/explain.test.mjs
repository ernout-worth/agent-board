// What stands at a tick box: what you notice, what happens if the finding stays and what its writer would do (AB-86). Invented data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixInstructions, fixRequest } from '../src/actions.mjs';
import { buildBoard } from '../src/board.mjs';
import { demoProject, pull } from './demo.mjs';

// The page files look for elements when they load; none of this test needs them.
const element = () => ({ addEventListener() {}, click() {}, focus() {}, value: '', textContent: '' });
globalThis.document = { getElementById: element };
const { ticketHtml, applyDraft } = await import('../public/ticket.js');
const { state } = await import('../public/shared.js');
const { findingHtml } = await import('../public/report-view.js');

const demo = demoProject();
const gh = demo.github();
const board = buildBoard({ repo: 'example/demo', issues: gh.issues, prs: gh.prs, external: gh.external, sessions: demo.sessions(), reports: demo.reports(), security: demo.security(), briefs: demo.briefs(), fixes: demo.fixes, reviewAnswers: demo.reviewAnswers() });
state.data = { id: 'demo', ...board, briefs: [], securityRole: false };
const cardOf = (key) => board.cards.find((c) => c.key === key);
const panel = (card) => ticketHtml({ ...card, mergeBlocks: [] }, state.data, { project: 'demo', view: 'board', item: card.id });

const escaped = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** Every row with a tick box under "Your decision", by the id of the box: what is in its label and what stands after it. */
const rows = (html) => Object.fromEntries([...html.matchAll(/<li><label>(<input type="checkbox" id="([\w-]+)"[\s\S]*?)<\/label>([\s\S]*?)<\/li>/g)].map((m) => [m[2], { label: m[1], after: m[3] }]));

test('every tick box has its own explanation and advice beside it, not in its label', () => {
  const card = cardOf('DEMO-2');
  const found = rows(panel(card));
  // A question with answers to choose from stands with its buttons, without a tick box.
  const points = [...card.report.findings.map((f, i) => [`pick-${i}`, f, 'the reviewer', `explain-f${i}`]).filter(([, f]) => !f.options), ...card.securityReport.findings.map((f, i) => [`pick-s${i}`, f, 'the security specialist', `explain-s${i}`])];
  const explained = points.filter(([, f]) => f.ifLeft);
  assert.ok(explained.some(([, f]) => f.severity === 'minor' && f.advice.do === 'now'), 'the demo has a minor finding to do now');
  assert.ok(explained.some(([, f]) => f.severity === 'minor' && f.advice.do === 'leave'), 'the demo has a minor finding to leave');
  assert.ok(explained.some(([box]) => box.startsWith('pick-s')), 'the demo explains a finding of security');
  assert.deepEqual(Object.keys(found).sort(), points.map(([box]) => box).sort());
  for (const [box, f, who, id] of explained) {
    const { label, after } = found[box];
    assert.doesNotMatch(label, /<details|What it means/);
    const now = f.advice.do === 'now';
    assert.ok(after.startsWith(`<details class="explain" data-key="${id}"><summary id="${id}">What it means · ${who} would ${now ? 'do it now' : 'leave it'}<span class="visually-hidden">: ${escaped(f.title)}</span></summary>`), after);
    assert.ok(after.includes(`<h4>What you notice</h4><p>${escaped(f.plain)}</p><h4>If you leave it</h4><p>${escaped(f.ifLeft)}</p><h4>${now ? 'Why now' : 'Why it can wait'}</h4><p>${escaped(f.advice.because)}</p><h4>Why it matters</h4><p>${escaped(f.why)}</p>`), after);
    assert.doesNotMatch(after, /<details[^>]* open/);
  }
});

test('the advice ticks nothing: a minor finding the reviewer would do now starts unticked', () => {
  const card = cardOf('DEMO-2');
  const i = card.report.findings.findIndex((f) => f.severity === 'minor' && f.advice?.do === 'now');
  assert.ok(i >= 0);
  panel(card);
  const boxes = card.report.findings.map((f, n) => ({ dataset: { pick: String(n) }, checked: false }));
  applyDraft({ querySelectorAll: (s) => (s === '[data-pick]' ? boxes : []) });
  assert.equal(boxes[i].checked, false);
  assert.deepEqual(boxes.map((b) => b.checked), card.report.findings.map((f) => f.severity === 'important'));
});

test('an older report shows what it has, and no advice', () => {
  const card = cardOf('DEMO-4');
  const found = rows(panel(card));
  assert.deepEqual(Object.keys(found).filter((box) => box !== 'pick-conflict').sort(), ['pick-0', 'pick-1']);
  for (const [i, f] of card.report.findings.entries()) {
    assert.equal(found[`pick-${i}`].after, `<details class="explain" data-key="explain-f${i}"><summary id="explain-f${i}">What it means<span class="visually-hidden">: ${escaped(f.title)}</span></summary><p>${escaped(f.plain)}</p><h4>Why it matters</h4><p>${escaped(f.why)}</p></details>`);
  }
  assert.doesNotMatch(panel(card), /would (do|leave) it|Why now|Why it can wait/);
  // Only the conflict, which the board explains itself, says what happens if you leave it.
  assert.equal(panel(card).split('If you leave it').length - 1, 1);
});

test('the whole finding says what happens if it stays and the advice, after what happens', () => {
  const f = { severity: 'minor', title: 'T', plain: 'Plain.', ifLeft: 'It stays.', advice: { do: 'leave', because: 'It can wait.' }, why: 'Why.' };
  const html = findingHtml(f, 0, {});
  assert.match(html, /<p>Plain\.<\/p>\s*<h4>If you leave it<\/h4><p>It stays\.<\/p>\s*<h4>The reviewer would leave it<\/h4><p>It can wait\.<\/p>/);
  assert.match(findingHtml({ ...f, advice: { do: 'now', because: 'B.' } }, 0, {}, 's'), /<h4>The security specialist would do it now<\/h4><p>B\.<\/p>/);
});

test('every text of a report is made safe', () => {
  const bad = (name) => `<img src=x onerror=${name}>`;
  const f = { severity: 'minor', title: bad('title'), plain: bad('plain'), ifLeft: bad('ifLeft'), why: bad('why'), comment: 'c', status: 'open', advice: { do: 'now', because: bad('because') } };
  const card = cardOf('DEMO-2');
  const html = panel({ ...card, report: { ...card.report, findings: [f, { ...f, ifLeft: undefined, advice: undefined }] }, securityReport: { ...card.securityReport, findings: [f] } });
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(findingHtml(f, 0, {}), /<img/);
  for (const name of ['title', 'plain', 'ifLeft', 'why', 'because']) assert.ok(html.includes(`&lt;img src=x onerror=${name}&gt;`), name);
});

test('the coder gets why a finding matters, and not what the user read to choose', () => {
  const pr = pull(5, 'X', { headSha: 'a'.repeat(40) });
  const finding = { severity: 'minor', title: 'T', plain: 'Plain.', why: 'Because of this.', comment: 'C.', status: 'open', ifLeft: 'LEFT ALONE', advice: { do: 'leave', because: 'CAN WAIT' } };
  const report = { pr: 5, headSha: pr.headSha, findings: [finding] };
  const fix = fixRequest({ pr, report, picked: [0], pickedSecurity: [0], securityReport: { ...report, findings: [{ ...finding, why: 'For safety.' }] }, note: '' });
  const { message } = fixInstructions({ project: { id: 'demo' }, card: { sessions: [], pr: { url: 'u' } }, fix, boardDir: 'C:/b' });
  assert.match(message, /What happens: Plain\.\n {3}Why it matters: Because of this\.\n {3}Review comment: C\./);
  assert.match(message, /Why it matters: For safety\./);
  assert.doesNotMatch(message, /LEFT ALONE|CAN WAIT/);
});
