import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildBoard } from '../src/board.mjs';
import { lookbackProblems, outcomeProblems, outcomesByPr } from '../src/outcomes.mjs';
import { readPlans } from '../src/start.mjs';
import { findingHtml, planLookbackHtml } from '../public/report-view.js';
import { state } from '../public/shared.js';
import { issue, pull } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

const entry = (over = {}) => ({ pr: 5, report: 'review', title: 'Invented point', outcome: 'here', note: 'Invented line.', ...over });
const plan = (slug, outcomes) => JSON.stringify({ plan: slug, updatedAt: '2026-01-01T00:00:00Z', outcomes });

async function withPlans(files, fn) {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-outcomes-'));
  try {
    for (const [slug, parts] of Object.entries(files)) {
      await mkdir(join(root, 'data', 'p', 'plans', slug), { recursive: true });
      for (const [name, text] of Object.entries({ 'plan.md': '# Plan', ...parts })) await writeFile(join(root, 'data', 'p', 'plans', slug, name), text);
    }
    await fn(root);
  } finally {
    await removeTempDir(root);
  }
}

test('the outcomes of two plans reach the right pull request, and a broken file gives one notice and stops nothing', () => withPlans({
  one: { 'outcomes.json': plan('one', [entry(), entry({ pr: 6, title: 'Other', outcome: 'learn' })]), 'lookback.md': '## In short\nInvented.' },
  two: { 'outcomes.json': plan('two', [entry({ pr: 5, report: 'security', title: 'Invented secure point', outcome: 'broad', ticket: 'X-1' })]) },
  broken: { 'outcomes.json': '{ not json' },
  empty: {},
}, async (root) => {
  const plans = await readPlans(root, 'p');
  assert.equal(plans.find((p) => p.slug === 'one').lookback, '## In short\nInvented.');
  assert.equal(plans.find((p) => p.slug === 'two').lookback, null);
  assert.equal(plans.find((p) => p.slug === 'empty').outcomes.length, 0);
  assert.equal(outcomeProblems(plans).length, 1);
  assert.match(outcomeProblems(plans)[0], /plan broken/);
  const byPr = outcomesByPr(plans);
  assert.deepEqual(byPr[5].map((o) => [o.report, o.plan]).sort(), [['review', 'one'], ['security', 'two']]);
  assert.deepEqual(byPr[6].map((o) => o.outcome), ['learn']);
  // The ticket of that pull request gets them; another one gets none.
  const { cards } = buildBoard({ repo: 'x/y', issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two')], prs: [pull(5, 'A-1 · One', { closes: [1] }), pull(7, 'A-2 · Two', { closes: [2] })], sessions: [], reports: {}, outcomes: byPr });
  assert.equal(cards.find((c) => c.pr.number === 5).outcomes.length, 2);
  assert.deepEqual(cards.find((c) => c.pr.number === 7).outcomes, []);
}));

test('an outcomes file that is not a list is a notice, not a crash', () => withPlans({ odd: { 'outcomes.json': '{"outcomes": 3}' } }, async (root) => {
  const [p] = await readPlans(root, 'p');
  assert.deepEqual(p.outcomes, []);
  assert.match(p.outcomesProblems.join(), /has no list "outcomes"/);
}));

test('check-lookback names every fault on its own line, and a right file gives none', () => {
  const finding = (title) => ({ severity: 'minor', kind: 'bug', title, status: 'open' });
  const reports = { reports: { 5: { findings: [finding('Invented point'), finding('Second point')] } }, security: { 5: { findings: [finding('Secure point')] } } };
  const good = { outcomes: [entry(), entry({ title: 'Second point', outcome: 'broad', ticket: 'X-1' }), entry({ report: 'security', title: 'Secure point', outcome: 'learn', everywhere: false })] };
  assert.deepEqual(lookbackProblems(good, reports), []);
  assert.deepEqual(lookbackProblems({ outcomes: [] }, reports), []);
  const one = (o) => lookbackProblems({ outcomes: [o] }, reports);
  assert.equal(one(entry({ outcome: 'later' })).length, 1);
  assert.match(one(entry({ outcome: 'later' }))[0], /"outcome" must be one of here, broad, learn/);
  assert.match(one(entry({ title: 'Not in the report' }))[0], /has no point called "Not in the report"/);
  assert.match(one(entry({ pr: 9 }))[0], /PR #9 has no review report/);
  assert.match(one(entry({ report: 'security' }))[0], /security report of PR #5 has no point/);
  assert.equal(one(entry({ outcome: 'broad' })).length, 1);
  assert.match(one(entry({ outcome: 'broad' }))[0], /"broad" needs a "ticket"/);
  const twice = lookbackProblems({ outcomes: [entry(), entry({ note: 'Again.' })] }, reports);
  assert.equal(twice.length, 1);
  assert.match(twice[0], /in the list twice/);
  assert.match(lookbackProblems([], reports)[0], /not a JSON object/);
  assert.match(lookbackProblems({}, reports)[0], /"outcomes" must be a list/);
});

test('a lesson says whether it is for every project, and one that is names its draft', () => {
  const reports = { reports: { 5: { findings: [{ title: 'Invented point' }] } } };
  const one = (over) => lookbackProblems({ outcomes: [entry(over)] }, reports);
  const lesson = (over = {}) => one({ outcome: 'learn', ...over });
  assert.deepEqual(lesson({ everywhere: false }), []);
  assert.deepEqual(lesson({ everywhere: true, ticket: 'lookback-name' }), []);
  for (const missing of [lesson(), lesson({ everywhere: 'true', ticket: 'lookback-name' })]) {
    assert.equal(missing.length, 1);
    assert.match(missing[0], /^Outcome 1: "learn" needs "everywhere": true .*false/);
  }
  const noDraft = lesson({ everywhere: true, ticket: ' ' });
  assert.equal(noDraft.length, 1);
  assert.match(noDraft[0], /^Outcome 1: "everywhere": true needs a "ticket"/);
  assert.deepEqual(one({ outcome: 'here' }), []);
  assert.deepEqual(one({ outcome: 'broad', ticket: 'X-1' }), []);
});

test('an outcomes file from before the field is shown as before, with no notice', () => withPlans({ old: { 'outcomes.json': plan('old', [entry({ outcome: 'learn' })]) } }, async (root) => {
  const [p] = await readPlans(root, 'p');
  assert.deepEqual(p.outcomesProblems, []);
  assert.deepEqual(p.outcomes, [entry({ outcome: 'learn' })]);
}));

test('the template has a lesson of each kind and passes the check', async () => {
  const file = JSON.parse(await readFile(new URL('../team/templates/outcomes.json', import.meta.url), 'utf8'));
  const found = { reports: {}, security: {} };
  for (const o of file.outcomes) ((o.report === 'security' ? found.security : found.reports)[o.pr] ??= { findings: [] }).findings.push({ title: o.title });
  assert.deepEqual(lookbackProblems(file, found), []);
  assert.deepEqual(file.outcomes.filter((o) => o.outcome === 'learn').map((o) => o.everywhere), [false, true]);
});

const finding = (over = {}) => ({ severity: 'minor', kind: 'bug', title: 'Invented point', plain: 'Plain words.', why: 'Why.', comment: 'Fix it.', status: 'open', ...over });
const show = (x, outcome, sec = false) => findingHtml(x, 0, { headSha: null }, sec ? 's' : 'f', null, outcome);

test('a point shows what became of it, in words, in both reports', () => {
  state.data = { id: 'p', repo: 'x/y', cards: [{ id: 'issue-3', key: 'X-1', number: 3 }] };
  const here = show(finding(), entry());
  assert.match(here, /<span class="tag outcome">Only here<\/span>/);
  assert.match(here, /<strong>Only here<\/strong>: Invented line\./);
  assert.match(here, /This point is not fixed\./);
  assert.doesNotMatch(show(finding({ status: 'resolved' }), entry()), /not fixed/);
  const broad = show(finding(), entry({ outcome: 'broad', ticket: 'X-1', note: 'Wide line.' }), true);
  assert.match(broad, /Across the project<\/strong>: Wide line\. <a href="[^"]*issue-3[^"]*">X-1<\/a>/);
  assert.doesNotMatch(broad, /not fixed/);
  assert.match(show(finding(), entry({ outcome: 'broad', ticket: 'lookback-name' })), /<span class="muted">lookback-name<\/span>/);
  const learn = show(finding(), entry({ outcome: 'learn', note: 'An agreement.' }));
  assert.match(learn, /<strong>Learned from<\/strong>: An agreement\./);
  assert.doesNotMatch(learn, /not fixed/);
  // Nothing extra without an outcome, or with one the board does not know.
  for (const none of [null, undefined, entry({ outcome: 'made-up' })]) {
    const html = show(finding(), none);
    assert.doesNotMatch(html, /outcome|Only here|not fixed/);
  }
  assert.equal(show(finding(), null), show(finding()));
});

test('an outcome is escaped', () => {
  state.data = { id: 'p', repo: 'x/y', cards: [] };
  const html = show(finding(), entry({ note: '<img src=x onerror=alert(1)>' }));
  assert.doesNotMatch(html, /<img/);
});

test('Home: the numbers and the look-back under a plan, the numbers and a promise, or nothing', () => {
  const d = { repo: 'x/y' };
  const outcomes = [entry(), entry({ title: 'B', outcome: 'broad', ticket: 'X-1' }), entry({ title: 'C', outcome: 'broad', ticket: 'X-2' }), entry({ title: 'D', outcome: 'learn' })];
  const both = planLookbackHtml({ outcomes, lookback: '## In short\nInvented look-back text.' }, d);
  assert.match(both, /<h3>Look-back<\/h3>/);
  assert.match(both, /Only here<\/strong>: 1 point</);
  assert.match(both, /Across the project<\/strong>: 2 points</);
  assert.match(both, /Learned from<\/strong>: 1 point</);
  assert.match(both, /Invented look-back text\./);
  assert.doesNotMatch(both, /follows/);
  const waiting = planLookbackHtml({ outcomes, lookback: null }, d);
  assert.match(waiting, /Across the project<\/strong>: 2 points/);
  assert.match(waiting, /The look-back follows when the plan is done\./);
  assert.equal(planLookbackHtml({ outcomes: [], lookback: null }, d), '');
  assert.equal(planLookbackHtml({}, d), '');
  assert.match(planLookbackHtml({ outcomes: [], lookback: 'Only text.' }, d), /Only text\./);
});
