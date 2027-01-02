// A file of the board that can't be read gets one line that names it, and stops only what needs that file (AB-101).
// Everything here is invented; GitHub is the fake of board-on-fake.mjs.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { DATA_FOLDERS } from '../src/store.mjs';
import { board, click, later, ready } from './board-on-fake.mjs';
import { checks, pull } from './fake-gh.mjs';

const run = promisify(execFile);
const SHA = (n) => String(n % 10).repeat(40);
const BROKEN = '{ half';
const finding = (over = {}) => ({ title: 'Invented finding', severity: 'minor', plain: 'Invented.', comment: 'Invented.', ...over });
const report = (pr, findings = [finding()]) => ({ pr, headSha: SHA(pr), createdAt: later(), summary: 'Invented.', findings });
const outcome = (over = {}) => ({ pr: 5, report: 'review', title: 'Invented finding', outcome: 'here', note: 'Invented.', ...over });
const OUTCOMES = { 'plans/one/plan.md': '# Plan', 'plans/one/outcomes.json': { outcomes: [outcome()] } };

async function put(data, files) {
  for (const [path, value] of Object.entries(files)) {
    const file = join(data, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
  }
}

/** The board over a fake GitHub with the given files in the project's data/ folder. */
async function running(t, files = {}, start = ready()) {
  const b = await board(t, { start });
  const data = join(b.dir, 'data', 'p');
  await put(data, files);
  return { ...b, data };
}
const linesOf = (answer) => [...answer.problems, ...answer.notices];
const naming = (lines, name) => lines.filter((line) => line.includes(name));

/** A file that is whole and one that is not, for every folder of the list. `name` is what the line must say. */
const FOLDERS = {
  'answers/*': { good: { 'briefs/shop.md': '# Shop\nStatus: draft\n', 'answers/shop/1.json': { n: 1, question: 'q', status: 'new', at: later() } }, bad: 'answers/shop/61.json' },
  'auto-merge': { bad: 'auto-merge/fix-62-1.json' },
  'baseline-answers': { bad: 'baseline-answers/76.json' },
  'choice-answers/*': { good: { 'choice-answers/1/1.json': { n: 1, question: 'Which?', status: 'new', choice: 'A', at: later() } }, bad: 'choice-answers/1/63.json' },
  choices: { good: { 'choices/1.json': { n: 1, at: later(), status: 'open', item: 'Which?', q: 'Which?', options: [{ text: 'A' }, { text: 'B' }] } }, bad: 'choices/64.json' },
  fixes: { good: { 'fixes/5.json': { pr: 5, headSha: SHA(5), status: 'new', kind: 'reviewed', requestedAt: later() } }, bad: 'fixes/65.json' },
  ideas: { good: { 'ideas/3.json': { number: 3, status: 'new' } }, bad: 'ideas/66.json' },
  'no-review': { bad: `no-review/79-${'a'.repeat(40)}.json` },
  'own-tickets': { bad: `own-tickets/67-${'a'.repeat(40)}.json` },
  'plans/*': { good: OUTCOMES, bad: 'plans/two/outcomes.json', with: { 'plans/two/plan.md': '# Another plan' } },
  'prototype/asks': { good: { 'prototype/asks/1.json': { n: 1, kind: 'build', stories: ['P1'], version: 1, commit: null, at: later(), status: 'new', free: [] } }, bad: 'prototype/asks/75.json' },
  requests: { good: { 'requests/1.json': { n: 1, tab: 'specs', kind: 'change', status: 'new', text: 'Invented.', requestedAt: later() } }, bad: 'requests/68.json' },
  'review-answers/*': { good: { 'review-answers/5/1.json': { n: 1, question: 'Which way?', status: 'new', headSha: SHA(5), at: later() } }, bad: 'review-answers/5/69.json' },
  reviews: { good: { 'reviews/5.json': report(5) }, bad: 'reviews/70.json' },
  ready: { good: { 'ready/gifts.json': { brief: 'gifts', things: [] } }, bad: 'ready/shop.json' },
  'reviews/found': { bad: 'reviews/found/71.json' },
  'ticks/*': { bad: 'ticks/review/76-1.json' },
  'test-points': { good: { 'test-points/1.json': { report: 1, title: 'Invented', status: 'dropped' } }, bad: 'test-points/74.json' },
  tests: { good: { 'tests/1.json': { createdAt: later(), brief: null, findings: [] } }, bad: 'tests/72.json' },
  waits: { bad: 'waits/73.json' },
};
const nameOf = (path) => (path.startsWith('plans/') ? 'plan two' : path.split('/').at(-1));
const files = (broken) => Object.assign({}, ...Object.values(FOLDERS).map((f) => ({ ...f.good, ...f.with, [f.bad]: broken })));

test('every folder of the list has a case here', () => {
  assert.deepEqual(Object.keys(FOLDERS).sort(), [...DATA_FOLDERS].sort());
});

for (const [what, broken] of [['is not JSON', BROKEN], ['misses what it must have', '{}']]) {
  test(`in every folder a file that ${what} gives one line with its name, and the whole files are still there`, async (t) => {
    const b = await running(t, files(broken));
    const answer = await b.get();
    for (const [folder, { bad }] of Object.entries(FOLDERS)) assert.equal(naming(linesOf(answer), nameOf(bad)).length, 1, `${folder}: ${linesOf(answer).join('\n')}`);
    assert.equal(linesOf(answer).length, DATA_FOLDERS.length, linesOf(answer).join('\n'));
    assert.deepEqual(answer.problems, [], 'no file stops every click');
    assert.deepEqual(answer.briefs[0].answers.map((a) => a.n), [1]);
    assert.deepEqual(answer.choices.map((c) => [c.n, c.answer?.choice]), [[1, 'A']]);
    assert.deepEqual(answer.requests.map((r) => r.n), [1]);
    assert.deepEqual(answer.plans.find((p) => p.slug === 'one').outcomes, [outcome()]);
    const card = answer.cards.find((c) => c.pr?.number === 5);
    assert.deepEqual([card.report.pr, card.fix.kind, card.reviewAnswers.map((a) => a.n)], [5, 'reviewed', [1]]);
  });
}

test('a folder that is not there gives no line', async (t) => {
  const b = await running(t);
  const answer = await b.get();
  assert.deepEqual(linesOf(answer), []);
});

test('a folder that can’t be opened as one gives a line', async (t) => {
  const b = await running(t, { choices: 'a file where the folder should be' });
  assert.equal(naming(linesOf(await b.get()), 'data/p/choices').length, 1);
});

/** Two pull requests the board can merge, each with its report. */
const two = () => {
  const start = ready();
  start.prs.push(pull(6, { commits: checks('SUCCESS') }));
  return start;
};
const REPORTS = { 'reviews/5.json': report(5), 'reviews/6.json': report(6) };
const press = async (b, pr, action) => b.post(`prs/${pr}/${action}`, click((await b.get()).cards.find((c) => c.pr?.number === pr)));

test('a broken choice, answer or outcomes file stops no button of a pull request', async (t) => {
  const b = await running(t, { ...REPORTS, 'choices/9.json': BROKEN, 'answers/shop/9.json': BROKEN, 'review-answers/5/9.json': BROKEN, 'plans/one/plan.md': '# Plan', 'plans/one/outcomes.json': BROKEN }, two());
  assert.equal(linesOf(await b.get()).length, 4);
  const fix = await press(b, 5, 'fix');
  assert.equal(fix.status, 200, fix.text);
  const merge = await press(b, 6, 'merge');
  assert.equal(merge.status, 200, merge.text);
});

test('a broken review report stops the buttons of its own pull request only', async (t) => {
  const b = await running(t, { ...REPORTS, 'reviews/5.json': BROKEN }, two());
  for (const action of ['merge', 'fix', 'reviewed', 'withdraw']) {
    const refused = await press(b, 5, action);
    assert.equal(refused.status, 409, `${action}: ${refused.text}`);
    assert.match(refused.text, /Review report 5\.json is not valid JSON/, action);
  }
  const merge = await press(b, 6, 'merge');
  assert.equal(merge.status, 200, merge.text);
});

test('a map that can’t be read is a line that stops no click', async (t) => {
  const b = await running(t, REPORTS, { ...two(), failing: 'contents/docs/map.md' });
  const answer = await b.get();
  assert.deepEqual(answer.problems, []);
  assert.equal(naming(answer.notices, 'docs/map.md').length, 1, answer.notices.join('\n'));
  const merge = await press(b, 6, 'merge');
  assert.equal(merge.status, 200, merge.text);
});

test('the architect hears of a broken report before the list, and nothing of a broken choice', async (t) => {
  const b = await running(t, { 'reviews/5.json': report(5, [finding({ severity: 'important' })]), 'reviews/9.json': BROKEN, 'reviews/found/8.json': BROKEN, 'choices/9.json': BROKEN });
  const team = async (...args) => (await run(process.execPath, ['team.mjs', ...args], { cwd: b.dir, env: b.env })).stdout;
  const status = await team('status', 'p');
  const section = status.slice(status.indexOf('For the architect')).split('\n\n')[0];
  assert.match(section, /Cannot tell everything that waits: Review report 9\.json[^]*PR #5, review report/);
  assert.doesNotMatch(section, /Choice 9\.json|found\/8\.json/);
  assert.match(status, /Problem: Choice 9\.json is not valid JSON/, 'the choice is still said');
  const { prompt } = JSON.parse(await team('start', 'architect', 'p', 'lookback', '--lead', 'claude-opus-5-5', 'xhigh'));
  assert.match(prompt, /The board could not read these[^]*Review report 9\.json[^]*Points without an outcome/);
  assert.doesNotMatch(prompt, /Choice 9\.json|found\/8\.json/);
});

test('an entry of outcomes.json with an unknown outcome gives a line that says which one', async (t) => {
  const b = await running(t, { 'reviews/5.json': report(5), 'plans/one/plan.md': '# Plan', 'plans/one/outcomes.json': { outcomes: [outcome(), outcome({ title: 'Second', outcome: 'maybe' })] } });
  const answer = await b.get();
  assert.deepEqual(linesOf(answer), ['The outcomes of the plan one: entry 2 of outcomes.json is not shown, "outcome" must be one of here, broad, learn']);
  assert.deepEqual(answer.plans[0].outcomes, [outcome()]);
});

test('a broken approval of a brief gives a line that names it', async (t) => {
  const b = await running(t, { 'briefs/shop.md': '# Shop\nStatus: draft\n', 'answers/shop/approve.json': BROKEN });
  const lines = linesOf(await b.get());
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /approval approve\.json of the brief “shop” is not valid JSON/);
});

test('`status` names a broken file of a design, as the page does', async (t) => {
  const b = await running(t, { 'designs/shop/a.html': '<p>Invented.</p>', 'designs/shop/canvas.json': BROKEN });
  assert.equal(naming((await b.get()).notices, 'canvas.json').length, 1);
  const { stdout } = await run(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env });
  assert.match(stdout, /Problem: canvas\.json of the design shop can’t be read/);
});
