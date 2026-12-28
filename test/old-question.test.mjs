// A question in the old form (no answers to choose from) keeps its tick box in the ticket's panel. Invented data from the demo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBoard } from '../src/board.mjs';
import { demoProject } from './demo.mjs';

// The page files look for elements when they load; none of this test needs them.
const element = () => ({ addEventListener() {}, click() {}, focus() {}, value: '', textContent: '' });
globalThis.document = { getElementById: element };
const { ticketHtml } = await import('../public/ticket.js');
const { state } = await import('../public/shared.js');

const demo = demoProject();
const gh = demo.github();
const board = buildBoard({ repo: 'example/demo', issues: gh.issues, prs: gh.prs, external: gh.external, sessions: demo.sessions(), reports: demo.reports(), security: demo.security(), briefs: demo.briefs(), fixes: demo.fixes, reviewAnswers: demo.reviewAnswers() });
const card = board.cards.find((c) => c.pr?.number === 424);
state.data = { id: 'demo', ...board, briefs: [], securityRole: false };
const panel = (c) => ticketHtml({ ...c, mergeBlocks: [] }, state.data, { project: 'demo', view: 'board', item: c.id });
const picks = (html) => [...html.matchAll(/<li><label><input type="checkbox" id="pick-(\d+)" data-pick="\d+"[^>]*> <span class="tag (?:sev sev-)?(\w+)">(\w+)<\/span>(?: <span class="tag kind">[^<]*<\/span>)? <span>([^<]*)<\/span>/g)].map((m) => m.slice(1));

test('the demo has one question in the old form, with no answers, next to a plain finding', () => {
  const questions = card.report.findings.filter((f) => f.severity === 'question');
  assert.equal(questions.length, 1);
  assert.equal(questions[0].options, undefined);
  assert.equal(card.report.findings.length, 2);
});

test('a question without answers is a tick box with its tag Question, in the box and not with the minor findings', () => {
  assert.deepEqual(picks(panel(card)), [['1', 'waits', 'Question', 'Should an export keep its old file name?'], ['0', 'minor', 'Minor', 'The file name has no date']]);
  assert.ok(panel(card).indexOf('Should an export keep') < panel(card).indexOf('minor-fold'));
});

test('a question with answers is not a tick box: it is asked above them, with its choices', () => {
  const asked = board.cards.find((c) => c.pr?.number === 423);
  const html = panel(asked);
  assert.deepEqual(picks(html).map((p) => p[3]), ['A comment still says 14 days']);
  assert.match(html, /data-answer-choice="90 days"/);
});
