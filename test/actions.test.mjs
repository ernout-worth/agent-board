import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixInstructions, fixRequest, mergeBlocks, squashMessage } from '../src/actions.mjs';
import { buildBoard } from '../src/board.mjs';
import { mergeArgs } from '../src/github.mjs';
import { issue, pull, session } from './demo.mjs';

const pr = (over) => pull(5, 'A-1 · One', { closes: [1], ...over });
const report = { headSha: 'a'.repeat(40), findings: [{ severity: 'important', title: 'T', plain: 'P', comment: 'C', file: 'a.ts', line: 3, status: 'open' }, { title: 'Old', status: 'resolved' }] };
const run = (result) => ({ name: 'build', result });

test('the reviewer’s verdict holds nothing back', () => {
  assert.deepEqual(mergeBlocks(pr(), { ...report, wouldMerge: false }), mergeBlocks(pr(), { ...report, wouldMerge: true }));
  assert.deepEqual(mergeBlocks(pr(), { ...report, wouldMerge: false }), []);
});

test('a PR merges only when it is reviewed, green and without conflict', () => {
  assert.deepEqual(mergeBlocks(pr(), report), []);
  for (const [over, rep] of [
    [{ checks: [run('FAILURE')] }, report],
    [{ checks: [run('IN_PROGRESS')] }, report],
    [{ checks: [] }, report],
    [{ isDraft: true }, report],
    [{ state: 'MERGED' }, report],
    [{ mergeable: 'CONFLICTING' }, report],
    [{ headSha: 'b'.repeat(40) }, report],
    [{}, null],
  ]) assert.equal(mergeBlocks(pr(over), rep).length, 1, JSON.stringify(over));
});

test('the merge is tied to the reviewed commit and never forces', () => {
  const args = mergeArgs({ repo: 'example/demo', number: 5, headSha: 'abc', subject: 'S', body: '' });
  assert.equal(args[args.indexOf('--match-head-commit') + 1], 'abc');
  assert.ok(!args.includes('--admin') && !args.includes('--auto'));
});

test('the merged commit keeps the text and drops an AI co-author', () => {
  const one = squashMessage(pr(), ['A-1: one\n\nWhat changed.\n\nDrafted with AI assistance (Claude).\n\nCo-Authored-By: Claude <noreply@anthropic.com>']);
  assert.deepEqual(one, { subject: 'A-1 · One (#5)', body: 'What changed.\n\nDrafted with AI assistance (Claude).' });
  const two = squashMessage(pr(), ['First', 'Second\n\nCo-authored-by: A Person <a@example.org>']);
  assert.equal(two.body, '* First\n\n* Second\n\nCo-authored-by: A Person <a@example.org>');
});

test('a fix request holds the ticked findings and refuses an odd choice', () => {
  const ask = (over) => fixRequest({ pr: pr(), report, picked: [0], note: '', ...over });
  assert.deepEqual(ask().findings.map((f) => f.title), ['T']);
  assert.equal(ask({ picked: [], note: ' Rename it ' }).note, 'Rename it');
  for (const over of [{ picked: [] }, { picked: [1] }, { picked: [9] }, { picked: ['0'] }, { picked: null }, { pr: pr({ headSha: 'b'.repeat(40) }) }]) assert.throws(() => ask(over));
});

test('a fix goes to the open session, and the ticket is building until a new commit', () => {
  const fix = fixRequest({ pr: pr(), report, picked: [0], note: 'N' });
  const board = (over, sessions) => buildBoard({ repo: 'example/demo', issues: [issue(1, 'A-1 · One')], prs: [pr(over)], sessions, reports: { 5: report }, fixes: { 5: fix } }).cards[0];
  const card = board({}, [session('x', 'A-1: One')]);
  assert.equal(card.column, 'building');
  assert.equal(board({ headSha: 'b'.repeat(40) }, []).column, 'prereview');
  const go = (c) => fixInstructions({ project: { id: 'demo' }, card: c, fix, boardDir: 'C:/board' });
  assert.equal(go(card).to, 'local_x');
  assert.match(go(card).message, /a\.ts:3/);
  assert.equal(go(board({}, [session('x', 'A-1: One', { isArchived: true })])).to, null);
});

test('a security report with an important finding changes nothing about merging', () => {
  const security = { headSha: report.headSha, findings: [{ severity: 'important', title: 'S', plain: 'P', status: 'open' }] };
  const card = buildBoard({ repo: 'example/demo', issues: [issue(1, 'A-1 · One')], prs: [pr()], sessions: [], reports: { 5: report }, security: { 5: security } }).cards[0];
  assert.deepEqual(mergeBlocks(card.pr, card.report), []);
  assert.equal(card.report.findings.length, 2);
});

// ---- findings of the security report (AB-32) ----
const sec = { headSha: report.headSha, findings: [{ severity: 'important', title: 'S1', plain: 'SP', comment: 'SC', file: 's.ts', line: 9, status: 'open' }, { severity: 'minor', title: 'S2', plain: 'SP2', comment: 'SC2', status: 'open' }, { severity: 'question', title: 'S3', plain: 'SP3', status: 'resolved' }] };

test('a fix request takes findings from the security report, kept apart from the reviewer’s', () => {
  const ask = (over) => fixRequest({ pr: pr(), report, picked: [0], pickedSecurity: [1, 0], securityReport: sec, note: '', ...over });
  const fix = ask();
  assert.deepEqual(fix.findings.map((f) => f.title), ['T']);
  assert.deepEqual(fix.securityFindings.map((f) => f.title), ['S2', 'S1']);
  // Number 0 of the security report is not number 0 of the reviewer's report.
  assert.deepEqual(ask({ picked: [], pickedSecurity: [0] }).securityFindings.map((f) => f.title), ['S1']);
  // Without a security choice the request looks as it did.
  assert.equal('securityFindings' in ask({ pickedSecurity: [] }), false);
  assert.equal('securityFindings' in ask({ pickedSecurity: undefined, securityReport: null }), false);
  for (const over of [{ pickedSecurity: [3] }, { pickedSecurity: [2] }, { pickedSecurity: [-1] }, { pickedSecurity: ['0'] }, { pickedSecurity: 0 }, { securityReport: null }]) assert.throws(() => ask(over), /not valid/, JSON.stringify(over));
  assert.throws(() => ask({ securityReport: { ...sec, headSha: 'b'.repeat(40) } }), /security report is about an older commit/);
  // An old security report is fine as long as none of its findings is chosen.
  assert.equal(ask({ pickedSecurity: [], securityReport: { ...sec, headSha: 'b'.repeat(40) } }).findings.length, 1);
});

test('only security findings, with no reviewer finding and no text, is a valid request', () => {
  const only = fixRequest({ pr: pr(), report, picked: [], pickedSecurity: [0], securityReport: sec, note: '' });
  assert.equal(only.findings.length, 0);
  assert.equal(only.securityFindings.length, 1);
  assert.throws(() => fixRequest({ pr: pr(), report, picked: [], pickedSecurity: [], securityReport: sec, note: '' }), /Tick a finding or write what should change\./);
  assert.throws(() => fixRequest({ pr: pr(), report, picked: [], note: '' }), /Tick a finding or write what should change\./);
});

test('the message to the coder says which finding comes from the security report', () => {
  const go = (fix) => fixInstructions({ project: { id: 'demo' }, card: { key: 'A-1', sessions: [], pr: { url: 'https://example.org/pr/5' } }, fix, boardDir: 'C:/board' }).message;
  const both = go(fixRequest({ pr: pr(), report, picked: [0], pickedSecurity: [0], securityReport: sec, note: '' }));
  assert.match(both, /1\. T \(important\)\n/);
  assert.match(both, /2\. S1 \(important\), from the security report\n/);
  assert.match(both, /s\.ts:9/);
  assert.doesNotMatch(go(fixRequest({ pr: pr(), report, picked: [0], note: '' })), /security/i);
  // A request saved before this existed has no security list and reads as before.
  assert.match(go({ pr: 5, headSha: 'a', findings: [report.findings[0]], answers: [] }), /1\. T \(important\)\n/);
});
