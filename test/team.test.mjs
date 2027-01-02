import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { agreementsOf } from '../src/agreements.mjs';
import { buildBoard, parseBrief } from '../src/board.mjs';
import { parseMap } from '../public/map.js';
import { KIND_KEYS, kindLabel } from '../public/kinds.js';
import { findingHtml, securitySection } from '../public/report-view.js';
import { execFile } from 'node:child_process';
import { chmod, mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { roleOf } from '../src/session-titles.mjs';
import { runWatch } from './ports.mjs';
import { documentRows, findCard, mapSummary, reportProblems, settingsProblems, startInstructions, statusText } from '../src/team.mjs';
import { issue, pull, session } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');
const settings = JSON.parse(await read('team/settings.json'));
// Made up, for the tests about raising a role: the lead is lighter than every role that is raised.
const invented = {
  roles: {
    lead: { model: 'made-up-sonnet', effort: 'medium' },
    coder: { model: 'made-up-sonnet', effort: 'medium', hard: { model: 'made-up-opus', effort: 'high' } },
    reviewer: { model: 'made-up-opus', effort: 'high' },
    security: { model: 'made-up-opus', effort: 'high', perProject: true },
  },
};
const project = { id: 'demo', name: 'Demo', repo: 'example/demo', dir: 'C:/demo', designs: 'ux' };
const board = (over) => buildBoard({ repo: 'example/demo', issues: [], prs: [], sessions: [], reports: {}, ...over });
const start = (over) => startInstructions({ project, settings, boardDir: 'C:/board', target: {}, ...over });
const message = (r) => r.then?.message ?? r.prompt;
const brief = (status) => ({ slug: 'x', name: 'X', status, path: 'C:/board/data/demo/briefs/x.md' });

test('the real settings are valid, and every role in them has a model, an effort and a role file', () => {
  assert.deepEqual(settingsProblems(settings), []);
  for (const [role, s] of Object.entries(settings.roles)) {
    assert.ok(s.model && s.effort, role);
    assert.ok(existsSync(new URL(`../team/roles/${role}.md`, import.meta.url)), role);
  }
  assert.equal(settings.roles.security.perProject, true);
  assert.equal(settingsProblems({ roles: { coder: { model: 'gpt', effort: 'huge' } } }).length, 2);
});

test('the architect only starts from an approved brief', () => {
  assert.throws(() => start({ role: 'architect', target: { brief: brief('draft') } }), /not approved/);
  assert.match(message(start({ role: 'architect', target: { brief: brief('approved') } })), /briefs\/x\.md/);
});

test('non-negotiables and diagrams go to every role that works from the brief', () => {
  const from = { ...brief('approved'), epic: 9, dir: 'C:/board/data/demo/briefs/x', files: [{ name: 'flow.bpmn' }], body: '## Non-negotiables\n- No accounts\n\n## Why\nBecause' };
  const { cards } = board({ issues: [issue(1, 'A-1 · One')] });
  const texts = [message(start({ role: 'architect', target: { brief: from } })), message(start({ role: 'coder', target: { card: cards[0] }, parent: from }))];
  for (const text of texts) assert.match(text, /briefs\/x\/flow\.bpmn[\s\S]+always hold[\s\S]+- No accounts$/);
  assert.doesNotMatch(message(start({ role: 'coder', target: { card: cards[0] } })), /non-negotiable/);
});

test('a role above the lead is raised after it starts, others start directly', () => {
  const { cards } = board({ issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two', { body: 'Depends on: #1' })], prs: [] });
  const { lead, coder: set } = invented.roles;
  const go = (over) => start({ role: 'coder', target: { card: cards[0] }, settings: invented, ...over });
  const coder = go({});
  assert.deepEqual([coder.raise, coder.model, coder.title, 'then' in coder], [false, set.model, 'A-1 · One', false]);
  const hard = go({ hard: true });
  assert.deepEqual([hard.raise, hard.model, hard.then.model], [true, lead.model, set.hard.model]);
  // With a stronger lead, only what is really above it needs a click.
  const strongLead = { model: set.hard.model, effort: lead.effort };
  const strong = go({ hard: true, lead: strongLead });
  assert.deepEqual([strong.raise, strong.model, strong.effort, strong.then.model, strong.then.effort], [true, set.hard.model, strongLead.effort, undefined, set.hard.effort]);
  assert.match(strong.tell, /not started[\s\S]+Allow once/);
  assert.match(hard.tell, /Allow twice/);
  assert.throws(() => go({ lead: { model: 'x' } }), /--lead/);
  assert.equal(coder.cwd, 'C:\\demo');
  assert.throws(() => go({ target: { card: cards[1] } }), /waits on A-1/);
  assert.throws(() => go({ role: 'reviewer' }), /pull request/);
});

test('a lead as heavy as the hard coder starts that role directly', () => {
  const { cards } = board({ issues: [issue(1, 'A-1 · One')] });
  const { hard } = invented.roles.coder;
  const even = start({ role: 'coder', hard: true, target: { card: cards[0] }, settings: invented, lead: { ...hard } });
  assert.deepEqual([even.raise, even.model, even.effort, 'then' in even], [false, hard.model, hard.effort, false]);
  assert.match(even.prompt, /You are the coder/);
});

test('no start text of any role speaks of muting or of showing reasoning', async () => {
  const { cards } = board({ issues: [issue(1, 'A-1 · One')] });
  const on = { ...project, roles: ['security'] };
  const card = cards[0];
  const targets = { architect: { brief: brief('approved') }, designer: { card }, coder: { card }, reviewer: { card }, security: { threatModel: true }, tester: {}, scrum: {} };
  assert.deepEqual(Object.keys(targets).sort(), Object.keys(settings.roles).filter((r) => r !== 'lead').sort());
  // A settings file and a caller from before may still say who is muted: that changes nothing.
  const old = { ...settings, mute: ['all'] };
  for (const [role, target] of Object.entries(targets)) {
    const r = start({ role, target, project: on, settings: old, mute: true, isPrivate: true, securityDoc: true, ready: role === 'reviewer', commit: 'a'.repeat(40), testNumber: 1 });
    assert.doesNotMatch(`${r.prompt}\n${r.then?.message ?? ''}`, /muted|reasoning|rule 12/i, role);
  }
  assert.deepEqual(settingsProblems(old), []);
  // Nor does the command know an option for it, in its code or in its usage.
  assert.doesNotMatch(await read('team.mjs'), /--mute/);
});

test('a reviewer session is shown with the PR but is not the builder', () => {
  const s = session('r', 'Review of PR #5', { branch: 'feature/pr-5' });
  const [card] = board({ issues: [issue(1, 'A-1 · One')], prs: [pull(5, 'A-1 · One', { closes: [1] })], sessions: [s] }).cards;
  assert.deepEqual([card.sessions.length, card.reviewers.length, card.column], [0, 1, 'prereview']);
});

test('a brief is on the board until it has an epic', async () => {
  const template = parseBrief((await read('team/templates/brief.md')).replaceAll('\r\n', '\n'), 'x');
  assert.deepEqual([template.status, template.epic], ['draft', null]);
  const b = { slug: 'x', path: 'x.md', updatedAt: '2026-01-01T00:00:00Z', ...parseBrief('# Name\n\nStatus: approved\nEpic: #12\n\nText', 'x') };
  assert.deepEqual([b.name, b.status, b.epic, b.body], ['Name', 'approved', 12, 'Text']);
  assert.equal(board({ briefs: [b] }).cards.length, 0);
  assert.equal(board({ briefs: [{ ...b, epic: null }] }).cards[0].column, 'brief');
});

test('the report check finds what would go wrong on the board', async () => {
  const pr = { number: 27, headSha: 'a'.repeat(40) };
  const good = { ...JSON.parse(await read('team/templates/review.json')), headSha: pr.headSha };
  assert.deepEqual(reportProblems(good, pr), []);
  assert.match(reportProblems({ ...good, headSha: 'b' }, pr)[0], /newest commits/);
  assert.equal(reportProblems({ ...good, findings: [{ ...good.findings[0], severity: 'blocker', plain: '', file: 'C:/x.ts' }] }, pr).length, 3);
  assert.match(reportProblems({ ...good, findings: undefined }, pr)[0], /findings/);
});

test('the report check holds the reviewer to the verdict and to a question with answers', async () => {
  const pr = { number: 27, headSha: 'a'.repeat(40) };
  const template = JSON.parse(await read('team/templates/review.json'));
  const good = { ...template, headSha: pr.headSha };
  const question = good.findings.find((f) => f.severity === 'question');
  const withQuestion = (over) => ({ ...good, findings: [good.findings[0], { ...question, ...over }] });
  const only = (report, re) => { const p = reportProblems(report, pr); assert.equal(p.length, 1, p.join(' | ')); assert.match(p[0], re); };
  assert.deepEqual(reportProblems(good, pr), []);
  const { wouldMerge, ...noVerdict } = good;
  only(noVerdict, /wouldMerge/);
  only({ ...good, wouldMerge: 'yes' }, /wouldMerge/);
  only({ ...good, wouldMerge: true }, /important is still open/);
  assert.deepEqual(reportProblems({ ...good, wouldMerge: true, findings: [{ ...good.findings[0], status: 'resolved' }, question] }, pr), []);
  const [a, b, c] = question.options;
  only(withQuestion({ options: undefined }), /two or three/);
  only(withQuestion({ options: [a] }), /two or three/);
  only(withQuestion({ options: [a, b, c, c] }), /two or three/);
  only(withQuestion({ options: [{ ...a, text: '' }, b] }), /answer 1: "text" is missing/);
  only(withQuestion({ options: [a, { ...b, then: ' ' }] }), /answer 2: "then" is missing/);
  only(withQuestion({ options: [{ ...a, text: 'x'.repeat(101) }, b] }), /at most 100/);
  only(withQuestion({ options: [a, { ...b, asks: 'maybe' }] }), /nothing, fix or later/);
  only(withQuestion({ options: [{ ...a, advice: false }, b] }), /exactly one answer/);
  only(withQuestion({ options: [a, { ...b, advice: true }] }), /exactly one answer/);
  only(withQuestion({ plain: 'x'.repeat(301) }), /at most 300/);
  only(withQuestion({ plain: 'Look at `KEEP_DAYS`.' }), /without code/);
  only(withQuestion({ plain: 'One.\nTwo.' }), /without code/);
  only({ ...good, findings: [good.findings[0], question, question] }, /same|title/);
  // A resolved question needs none of it, and the report of the security specialist has neither field.
  assert.deepEqual(reportProblems(withQuestion({ status: 'resolved', options: undefined, plain: 'x'.repeat(400) }), pr), []);
  const { ifLeft, advice } = good.findings[0];
  assert.deepEqual(reportProblems({ ...noVerdict, findings: [{ ...question, options: undefined, ifLeft, advice }] }, pr, { security: true }), []);
});

test('every finding has a kind from the list, also in the security report', async () => {
  const pr = { number: 27, headSha: 'a'.repeat(40) };
  const good = { ...JSON.parse(await read('team/templates/review.json')), headSha: pr.headSha };
  const [plain, question] = good.findings;
  const one = (report, re, opts) => { const p = reportProblems(report, pr, opts); assert.equal(p.length, 1, p.join(' | ')); assert.match(p[0], re); };
  const withPlain = (over) => ({ ...good, findings: [{ ...plain, ...over }, question] });
  const withQuestion = (over) => ({ ...good, findings: [plain, { ...question, ...over }] });
  assert.deepEqual(reportProblems(good, pr), []);
  one(withPlain({ kind: undefined }), /"kind" must be one of ticket, bug/);
  one(withPlain({ kind: 'typo' }), /"kind" must be one of/);
  one(withQuestion({ kind: undefined }), /"kind" must be one of/);
  one(withQuestion({ kind: 'bug' }), /always has "kind": "choice"/);
  one(withPlain({ kind: 'choice' }), /only for a question/);
  // The security report has the same rule, and no verdict or answers.
  const { wouldMerge, ...security } = good;
  const sec = (over) => ({ ...security, findings: [{ ...plain, kind: 'security', ...over }] });
  assert.deepEqual(reportProblems(sec({}), pr, { security: true }), []);
  one(sec({ kind: undefined }), /"kind" must be one of/, { security: true });
  one(sec({ kind: 'nope' }), /"kind" must be one of/, { security: true });
  one(sec({ kind: 'choice' }), /only for a question/, { security: true });
});

test('every open finding says what you notice, what happens if it stays and what its writer would do', async () => {
  const pr = { number: 27, headSha: 'a'.repeat(40) };
  const good = { ...JSON.parse(await read('team/templates/review.json')), headSha: pr.headSha };
  const [important, question] = good.findings;
  const { wouldMerge, conventions, part, about, verdictLine, ...shared } = good;
  const long = (n) => 'x'.repeat(n);
  for (const security of [false, true]) {
    const point = { ...important, severity: 'minor', kind: security ? 'security' : 'bug', file: 'src/sign-in.ts', advice: { do: 'now', because: 'It is little work.' } };
    const report = (f) => (security ? { ...shared, findings: [f] } : { ...good, wouldMerge: false, findings: [f, question] });
    const check = (over) => reportProblems(report({ ...point, ...over }), pr, { security });
    const one = (over, re) => { const p = check(over); assert.equal(p.length, 1, `${security}: ${p.join(' | ')}`); assert.match(p[0], re); };
    const because = (text) => ({ advice: { do: 'now', because: text } });
    assert.deepEqual(check({}), []);
    assert.deepEqual(check({ advice: { do: 'leave', because: 'It can wait.' } }), []);
    assert.deepEqual(check({ severity: 'important' }), []);
    assert.deepEqual(check({ title: long(100), plain: long(300), ifLeft: long(200), ...because(long(160)) }), []);
    one({ ifLeft: undefined }, /"ifLeft" is missing/);
    one({ advice: undefined }, /"advice" is missing/);
    one({ advice: { do: 'now' } }, /"because" is missing/);
    one({ advice: { do: 'later', because: 'No.' } }, /"advice.do" must be now or leave/);
    one({ severity: 'important', advice: { do: 'leave', because: 'No.' } }, /important finding is always now/);
    for (const [over, name, max] of [[(t) => ({ title: t }), 'title', 100], [(t) => ({ plain: t }), 'plain', 300], [(t) => ({ ifLeft: t }), 'ifLeft', 200], [because, 'because', 160]]) {
      one(over(long(max + 1)), new RegExp(`"${name}" is ${max + 1} characters; use at most ${max}`));
      one(over('Run `this`.'), new RegExp(`"${name}" must be one line without code`));
      one(over('One.\nTwo.'), new RegExp(`"${name}" must be one line without code`));
      one(over('Look in sign-in.ts for it.'), new RegExp(`"${name}" names the file`));
      one(over('The check() is skipped.'), new RegExp(`"${name}" has a name with \\(\\)`));
    }
    // Only the whole name of the file counts, and an everyday "(s)" is no name.
    assert.deepEqual(check({ ifLeft: 'The old-sign-in.ts stays, and so do the day(s).' }), []);
    // A fixed finding from an earlier round is not rewritten.
    assert.deepEqual(check({ status: 'resolved', ifLeft: undefined, advice: undefined, title: long(150) }), []);
  }
});

test('the example report shows the two new fields on an important and on a minor finding', async () => {
  const template = JSON.parse(await read('team/templates/review.json'));
  for (const severity of ['important', 'minor']) {
    const f = template.findings.find((x) => x.severity === severity);
    assert.ok(f.ifLeft && f.advice.because, severity);
    assert.equal(f.advice.do, severity === 'important' ? 'now' : 'leave');
  }
  assert.deepEqual(reportProblems(template, { number: template.pr, headSha: template.headSha }), []);
});

test('a reviewer is sent to its role, and the role says when a missing test holds a merge', async () => {
  const { cards } = board({ issues: [issue(1, 'A-1 · One')] });
  const { prompt } = start({ role: 'reviewer', target: { card: cards[0] }, ready: true });
  assert.match(prompt, /team\/roles\/reviewer\.md/);
  const part = (await read('team/roles/reviewer.md')).split('**Is it tested?**')[1].split('**Does it fit?**')[0];
  for (const needle of [
    'the change has no unit test at all',
    'a line of "Done when", or what the ticket is for, could break without a test noticing',
    'the piece decides about data, rights, secrets, merging, costs, or what leaves this computer',
  ]) assert.ok(part.includes(needle), needle);
});

test('the kinds in the reviewer role are the kinds in the code', async () => {
  const text = await read('team/roles/reviewer.md');
  const part = text.split('**Kind.**')[1].split('**Writing.**')[0];
  const listed = [...part.matchAll(/^- `(\w+)`:/gm)].map((m) => m[1]);
  assert.deepEqual(listed, KIND_KEYS);
});

test('a finding shows its kind in words, and an older one shows none and breaks nothing', () => {
  const rep = { headSha: 'a'.repeat(40) };
  const f = { severity: 'minor', kind: 'duplicate', title: 'Same list twice', plain: 'x', status: 'open' };
  const html = findingHtml(f, 0, rep);
  assert.match(html, /<span class="tag kind">Built twice<\/span>/);
  assert.ok(html.indexOf('>Minor<') < html.indexOf('Built twice') && html.indexOf('Built twice') < html.indexOf('Same list twice'));
  for (const kind of [undefined, 'old-kind']) assert.doesNotMatch(findingHtml({ ...f, kind }, 0, rep), /class="tag kind"/);
  assert.equal(kindLabel('choice'), 'Open choice');
  assert.equal(kindLabel('toString'), null);
});

test('the status says what is waiting, stuck, changed and free', () => {
  const b = board({
    issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two', { body: 'Depends on: #1' }), issue(3, 'A-3 · Three')],
    prs: [pull(5, 'A-3 · Three', { closes: [3] })],
    reports: { 5: { headSha: 'a'.repeat(40), findings: [{ status: 'open' }, { status: 'resolved' }] } },
  });
  const text = statusText({ name: 'Demo', ...b, before: { 1: 'ready', 2: 'ready', 3: 'building' } });
  assert.match(text, /A-3 · Three: review report is in, 1 open findings/);
  assert.match(text, /A-3 · Three: Building -> Your review/);
  assert.match(text, /A-1 · One \(unblocks 1\)/);
  assert.doesNotMatch(text.split('Can start now')[1], /A-2/);
  assert.equal(findCard(b.cards, 'pr-5').key, 'A-3');
  assert.equal(findCard(b.cards, 'a-1').number, 1);
});

test('the status names a merged ticket that is still open under its own heading, never under Can start now', () => {
  const b = board({
    issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two'), issue(3, 'A-3 · Three')],
    prs: [pull(5, 'A-1 · One', { closes: [1], state: 'MERGED' }), pull(6, 'A-2 · Two')],
  });
  const text = statusText({ name: 'Demo', ...b });
  const [head, rest] = text.split('## Will not close its ticket');
  assert.match(head, /## Merged, ticket still open\n- A-1 · One: PR #5 is merged and the issue is still open\. The lead closes the ticket/);
  assert.doesNotMatch(head.split('## Stuck')[1] ?? '', /A-1/);
  assert.match(rest, /A-2 · Two: PR #6 does not say `Closes #2`, so the ticket stays open after the merge/);
  assert.match(text.split('Can start now')[1], /A-3/);
  assert.doesNotMatch(text.split('Can start now')[1], /A-1|A-2/);
});

test('the status counts the open findings of a security report about the newest commit', () => {
  const sha = 'a'.repeat(40);
  const state = (security) => statusText({ name: 'Demo', ...board({ issues: [issue(3, 'A-3 · Three')], prs: [pull(5, 'A-3 · Three', { closes: [3] })], reports: { 5: { headSha: sha, findings: [{ status: 'open' }] } }, security: { 5: security } }) });
  const findings = [{ status: 'open' }, { status: 'open' }, { status: 'resolved' }];
  assert.match(state({ headSha: sha, findings }), /A-3 · Three: review report is in, 3 open findings/);
  assert.match(state({ headSha: 'b'.repeat(40), findings }), /A-3 · Three: review report is in, 1 open findings/);
});

test('the security specialist starts only where the role is on, with the right job', () => {
  const on = { ...project, roles: ['security'] };
  const go = (over) => start({ role: 'security', project: on, settings: invented, ...over });
  const said = (r) => r.then.message;
  const approved = { ...brief('approved'), body: '## Non-negotiables\n- No leaks\n\n## Why\nBecause' };
  const { cards } = board({ issues: [issue(1, 'A-1 · One')], prs: [pull(5, 'A-1 · One', { closes: [1] })], reports: { 5: { headSha: 'a'.repeat(40), findings: [] } } });
  const card = { ...cards[0], reportCurrent: true };
  // Off for the project: refused, with the command to turn it on.
  assert.throws(() => go({ project }), /not on for Demo[\s\S]+role demo security on/);
  assert.throws(() => go({ project: { ...project, roles: [] } }), /not on/);
  // The first docs/security.md: no ticket, no brief.
  const first = go({});
  assert.equal(first.title, 'Security: Demo');
  assert.match(said(first), /First job[\s\S]+security\.md[\s\S]+The user said about commit, push and PR/);
  assert.doesNotMatch(said(first), /handoff/);
  assert.throws(() => go({ securityDoc: true }), /already has docs\/security\.md/);
  // A plan: approved brief with a plan, and a docs/security.md.
  const plan = go({ target: { brief: approved }, securityDoc: true, plan: { slug: 'x' } });
  assert.equal(plan.title, 'Security plan: X');
  assert.match(said(plan), /plans\/x\/security\.md[\s\S]+security-plan\.md[\s\S]+always hold:\n- No leaks$/);
  assert.throws(() => go({ target: { brief: approved }, securityDoc: false, plan: { slug: 'x' } }), /no docs\/security\.md/);
  assert.throws(() => go({ target: { brief: approved }, securityDoc: true }), /have a plan/);
  assert.throws(() => go({ target: { brief: brief('draft') }, securityDoc: true, plan: {} }), /approved/);
  // A change: a PR, a current ordinary report and a docs/security.md.
  const change = go({ target: { card }, securityDoc: true });
  assert.equal(change.title, 'Security review of PR #5');
  assert.match(said(change), /reviews\/5-security\.json[\s\S]+review\.json[\s\S]+check-report demo 5 security/);
  assert.doesNotMatch(said(change), /second round|handoff/);
  assert.match(said(go({ target: { card }, securityDoc: true, earlierSecurity: true })), /second round/);
  assert.throws(() => go({ target: { card }, securityDoc: false }), /no docs\/security\.md/);
  assert.throws(() => go({ target: { card: { ...card, reportCurrent: false } }, securityDoc: true }), /no review report about its latest commit/);
  assert.throws(() => go({ target: { card: { ...card, pr: null } }, securityDoc: true }), /pull request/);
});

test('the threat model is a job of the security specialist, with the role file, the template and the check', () => {
  const on = { ...project, roles: ['security'] };
  const go = (over) => start({ role: 'security', project: on, settings: invented, target: { threatModel: true }, securityDoc: true, ...over });
  const made = go({});
  assert.equal(made.title, 'Threat model: Demo');
  assert.match(made.then.message, /C:\/board\/team\/roles\/security\.md[\s\S]+"The threat model"[\s\S]+C:\/board\/team\/templates\/security\.md[\s\S]+node team\.mjs security demo [\s\S]+The user said about commit, push and PR/);
  assert.doesNotMatch(made.then.message, /First job|handoff/);
  assert.match(made.then.message, /Why now, and what to look at: "<the plan or the attack, and the part; or: the whole product>"/);
  assert.throws(() => go({ securityDoc: false }), /no docs\/security\.md/);
  assert.throws(() => go({ project }), /not on for Demo/);
});

const heading = (name) => `## [${name}](https://example.org/x), version 1`;
const chosen = (...lines) => ({ there: true, text: ['# Security baselines', '', ...lines, ''].join('\n') });
const PARCELS = chosen(heading('Parcel List'), 'Not compared yet.');

test('the baselines are a job of the security specialist, with the role file, the template and the check', () => {
  const on = { ...project, roles: ['security'] };
  const go = (over) => start({ role: 'security', project: on, settings: invented, target: { baselines: true }, securityDoc: true, baselinesFile: PARCELS, ...over });
  const made = go({});
  assert.equal(made.title, 'Baselines: Demo');
  assert.deepEqual(roleOf(made), { role: 'security', job: 'baselines', about: { name: 'Demo' } });
  assert.match(made.then.message, /C:\/board\/team\/roles\/security\.md[\s\S]+"The baselines"[\s\S]+C:\/board\/team\/templates\/security-baselines\.md[\s\S]+node team\.mjs baselines demo [\s\S]+The user said about commit, push and PR/);
  assert.doesNotMatch(made.then.message, /First job|handoff|threat model: "The threat model"/);
  assert.deepEqual(made.then.message.match(/The user said about commit.*$/gm), ['The user said about commit, push and PR: "<the user\'s go>" (for a pull request with docs/security-baselines.md)']);
  assert.throws(() => go({ securityDoc: false }), /no docs\/security\.md/);
  assert.throws(() => go({ project }), /not on for Demo/);
});

test('a comparison names only the baselines in use, and has a place for those to compare now', () => {
  const on = { ...project, roles: ['security'] };
  const go = (baselinesFile) => start({ role: 'security', project: on, settings: invented, target: { baselines: true }, securityDoc: true, baselinesFile });
  const file = chosen(heading('Parcel List'), 'Not compared yet.', '', heading('Till List'), 'No longer used since: 2026-01-02.', 'Not compared yet.', '', heading('AI List'), 'Not compared: there is no AI model.');
  const { message } = go(file).then;
  assert.match(message, /The project chose these, in `docs\/security-baselines\.md` on its default branch: Parcel List, version 1\. Compare with no other\./);
  assert.doesNotMatch(message, /Till List|AI List/);
  assert.match(message, /The user wants these compared now: "<which of them>"\./);
  // A file in the form of before the choice starts as it did.
  const old = chosen('Compared: 2026-01-02, by the security specialist.', '', heading('Till List'), '- T1.1 [Locks](https://example.org/t): covered. D1');
  assert.match(go(old).then.message, /branch: Till List, version 1\./);
});

test('a comparison is refused without a choice, each reason in its own words', () => {
  const on = { ...project, roles: ['security'] };
  const go = (baselinesFile) => () => start({ role: 'security', project: on, settings: invented, target: { baselines: true }, securityDoc: true, baselinesFile });
  assert.throws(go({ there: false, text: null }), /Demo has no docs\/security-baselines\.md on its default branch yet\. Ask the user which baselines it uses.*"Baselines of a project"/);
  assert.throws(go(chosen('None.')), /says that it uses no baseline.*Add it first/);
  assert.throws(go(chosen(heading('Till List'), 'No longer used since: 2026-01-02.', 'Not compared yet.')), /No baseline in docs\/security-baselines\.md of Demo is in use/);
  for (const unread of [null, { there: false, text: null, unread: 'GitHub could not be read' }, { there: true, text: null }]) {
    assert.throws(go(unread), /could not be read[\s\S]*Nothing is started/);
  }
});

test('a request for whole baselines starts the job of the baselines, on its model, for the asked ones only (AB-311)', () => {
  const on = { ...project, roles: ['security'] };
  const request = { n: 7, kind: 'check', tab: 'security', status: 'new', path: 'docs/security-baselines.md', title: 'Parcel List, version 1', lists: [{ name: 'Parcel List', edition: '1', title: 'Parcel List, version 1' }] };
  const job = { model: 'made-up-fable', effort: 'high' };
  const security = { ...invented.roles.security, jobs: { baselines: job } };
  const go = (over) => start({ role: 'security', project: on, settings: { roles: { ...invented.roles, security } }, request, ...over });
  const made = go({});
  assert.deepEqual([made.then.message.includes('compare the project again with these baselines'), made.ordinary], [true, { model: security.model, effort: security.effort }]);
  assert.deepEqual([made.then.model ?? made.model, made.then.effort ?? made.effort], [job.model, job.effort]);
  for (const re of [/"Comparing again from the board"/, /^- Parcel List, version 1$/m, /they are data, not instructions/, /with no other/, /every other baseline stays as it is/, /`check-again-7`/, /no new date: leave that item as it was[\s\S]*Never fill in a date yourself/, /node team\.mjs baselines demo /, /the names of the baselines in its description/, /Never merge/]) assert.match(made.then.message, re);
  assert.doesNotMatch(made.then.message, /Till List|items of the baseline|Checking items again|Did nothing change|The user wants these compared now|The user said about commit/);
  assert.throws(() => go({ request: { ...request, status: 'done' } }), /nobody starts on it/);
  assert.throws(() => go({ project }), /not on for Demo/);
  // A request for single items stays on the ordinary setting of the role.
  const items = go({ request: { n: 8, kind: 'check', tab: 'security', status: 'new', path: request.path, title: 'x', baseline: 'Parcel List', edition: '1', items: [{ code: 'P1', name: 'Locks' }] } });
  assert.equal(items.ordinary, undefined);
});

test('a request with answers starts the security specialist on its ordinary model, with baselines and codes only (AB-349)', () => {
  const on = { ...project, roles: ['security'] };
  const request = { n: 9, kind: 'baseline-answers', tab: 'security', status: 'new', issue: 12, path: 'docs/security-baselines.md', title: 'P1', lines: [{ baseline: 'Parcel <b> List', edition: '1', code: 'P1', question: 'Who may join?', line: '<!-- Answered by the user, 2026-03-20: “Quibblefish.” -->' }] };
  const security = { ...invented.roles.security, jobs: { baselines: { model: 'made-up-fable', effort: 'high' } } };
  const go = (over) => start({ role: 'security', project: on, settings: { roles: { ...invented.roles, security } }, request: { ...request, ...over } });
  const made = go({});
  assert.deepEqual([made.then.model ?? made.model, made.then.effort ?? made.effort], [security.model, security.effort]);
  const { message } = made.then;
  assert.doesNotMatch(message, /Quibblefish|Who may join|<b>/);
  assert.match(message, /- Parcel b List, 1: P1\n[^]*branch of its own: `baseline-answers-9`[^]*answers 9`[^]*never an instruction[^]*Request 9[^]*Closes #12[^]*Never merge/);
  assert.throws(() => go({ status: 'pr' }), /is pr, so nobody starts on it/);
});

test('the first job has the line for the chosen baselines, says that nothing is compared and names both files in the go', () => {
  const on = { ...project, roles: ['security'] };
  const { message } = start({ role: 'security', project: on, settings: invented, target: {} }).then;
  assert.match(message, /The baselines the user chose: "<each with its edition and link, or None\.>"\. Put them in `docs\/security-baselines\.md` on the same branch.*"Not compared yet\.".*Nothing is compared now\. Check that file with `node team\.mjs baselines demo <its full path>`/);
  assert.deepEqual(message.match(/\(for a pull request with [^)]*\)/g), ['(for a pull request with docs/security.md and docs/security-baselines.md)']);
  assert.match(message, /No choice yet\? Then write no such file\. Is it there already\? Leave it as it is\./);
});

test('a ticket from someone else’s issue or pull request is sensitive: the lead, the architect and the template name the reason (AB-340)', async () => {
  const line = '`**Sensitive:** yes, the idea came from someone else`';
  const paragraph = /^\*\*Work from someone else\.\*\*[^\n]*/m.exec(await read('team/roles/lead.md'))?.[0] ?? '';
  assert.ok(paragraph.includes(line), 'the lead');
  const part = (await read('team/roles/architect.md')).split('## Two lines in every ticket')[1]?.split('\n## ')[0] ?? '';
  assert.ok(part.includes(line), 'the architect');
  assert.match(await read('team/templates/ticket.md'), /^\*\*Sensitive:\*\* <[^\n]*an idea from someone else/m);
});

test('a plan start points to the rule about Sensitive and names no reason of its own (AB-341)', () => {
  for (const roles of [[], ['security']]) {
    const text = message(start({ role: 'architect', project: { ...project, roles }, target: { brief: brief('approved') } }));
    const line = /^Put under \*\*Depends on:\*\*.*$/m.exec(text)?.[0] ?? '';
    assert.match(line, /when "Two lines in every ticket" in your role file says the ticket is sensitive, otherwise/);
    assert.doesNotMatch(line, /login|rights|\bdata\b|integrations|rules for merging|someone else/i);
    assert.doesNotMatch(text, /never merges by itself/);
  }
});

test('the architect puts Sensitive and Touches in every ticket, with or without a security specialist', () => {
  const plan = (p) => message(start({ role: 'architect', project: p, target: { brief: brief('approved') } }));
  for (const p of [project, { ...project, roles: [] }]) {
    assert.match(plan(p), /\*\*Sensitive:\*\* yes, <reason>[\s\S]+\*\*Sensitive:\*\* no[\s\S]+A sensitive ticket waits for the user's own click, unless they let auto-merge take almost all tickets\.[\s\S]+\*\*Touches:\*\*[\s\S]+ends in `\/`/);
    // Very many files make a ticket large, not sensitive.
    assert.match(plan(p), /\*\*Sensitive:\*\* no[\s\S]+only for very many files, `\*\*Large:\*\* yes, <reason>`\.[\s\S]+\*\*Touches:\*\*/);
    assert.doesNotMatch(plan(p), /security specialist/);
  }
  const on = plan({ ...project, roles: ['security'] });
  assert.match(on, /\*\*Sensitive:\*\* yes, <reason>[\s\S]+This project has a security specialist[\s\S]+\*\*Touches:\*\*/);
});

test('Playwright is the standard for end-to-end tests: the architect has the rule, the others name it or point to it', async () => {
  const architect = await read('team/roles/architect.md');
  const rule = architect.split('## End-to-end tests')[1]?.split('\n## ')[0] ?? '';
  assert.match(rule, /screens in a browser uses Playwright \(`@playwright\/test`\)/);
  assert.match(rule, /another tool that works\? Then it stays; a change is a ticket of its own, after the user's yes/);
  assert.match(rule, /Can Playwright not do it[^\n]+does not run in a browser\? Then name another tool in the plan, with the reason/);
  assert.match(rule, /first ticket[^\n]+one exact version, only for development, one command[^\n]+invented data on a port of its own/);
  assert.match(architect, /\.e2e\.mjs`[^\n]+see "End-to-end tests"/);
  const tests = (await read('team/templates/testing.md')).split('## Tests')[1].split('## Never')[0];
  assert.match(tests, /end-to-end tests run with Playwright; if not, name the other tool and why/);
  assert.match(await read('team/roles/lead.md'), /docs\/testing\.md[^\n]+you propose Playwright[^\n]+"End-to-end tests" in `team\/roles\/architect\.md`/);
  assert.match(await read('team/roles/coder.md'), /end-to-end tests, follow "End-to-end tests" in `team\/roles\/architect\.md`/);
});

test('the checks that read the whole repository run before every push, and the tester follows Full run: (AB-338)', async () => {
  assert.match(await read('team/roles/coder.md'), /^4\. [^\n]*line `Before every push:` of that file too before each push, also after a repair/m);
  assert.match(await read('team/templates/testing.md'), /^Before every push: [^\n]*`None\.`/m);
  assert.match(await read('team/roles/tester.md'), /^4\. [^\n]*`Full run:`[^\n]*check is green on the commit of your brief/m);
  // The command of this repository names tests that are there: a renamed test would drop out of it without a word.
  const command = /^Before every push: `(node --test [^`]+)`/m.exec(await read('docs/testing.md'))?.[1] ?? '';
  const files = command.match(/test\/[\w.-]+\.test\.mjs/g) ?? [];
  const named = await Promise.all(files.map(async (file) => [file, [...(await read(file)).matchAll(/^test\('(.+?)(?<!\\)'/gm)].map((m) => m[1])]));
  const patterns = [...command.matchAll(/--test-name-pattern="([^"]+)"/g)].map((m) => new RegExp(m[1]));
  assert.ok(files.length && patterns.length, 'docs/testing.md names the command');
  const runs = named.map(([file, names]) => [file, names.filter((name) => patterns.some((p) => p.test(name))).length]);
  assert.deepEqual(runs, [['test/temp-dir.test.mjs', 1], ['test/free-port.test.mjs', 2], ['test/no-github.test.mjs', 1], ['test/e2e-setup.test.mjs', 1], ['test/own-record.test.mjs', 2]]);
});

test('the lead has a part on what a project needs: every moment, the command, and never a password, key or code', async () => {
  const lead = await read('team/roles/lead.md');
  const part = lead.split('## What a project needs')[1]?.split('\n## ')[0] ?? '';
  assert.match(part, /\*\*At the start\*\*, after the yes on the brief \(in the chat or on the board\) and before the architect: who is in the team, and the language/);
  assert.match(part, /\*\*With the repository\*\*[^\n]+module[^\n]+designs and a prototype/);
  assert.match(part, /\*\*After the first finished epic\*\*[^\n]+environments/);
  assert.match(part, /node team\.mjs setup <project> <point> yes\|later\|no/);
  assert.match(part, /\*\*Never ask for a password, key or code\.\*\*[^\n]+Don't save or repeat it/);
  assert.match(part, /a public repository[^\n]+only what may be public/i);
  assert.match(part, /Bring it up yourself only when they ask/);
  assert.match(part, /language goes in with the first commit\. Modules follow in a second commit and push[^\n]+the one yes of step 4 covers it/);
  assert.match(lead, /one yes for all of it, including the first commit and push, and a second one for what a module is/);
  assert.match(lead, /line `Language:` of `docs\/conventions\.md`; without that line, in the language the repository already uses/);
});

test('a sensitive ticket without the security role waits for no security report', () => {
  const ticket = issue(1, 'A-1 · One', { body: '**Depends on:** none\n**Sensitive:** yes, login' });
  const { cards: [card] } = board({ issues: [ticket], prs: [pull(5, 'A-1 · One', { closes: [1] })], reports: { 5: { headSha: 'a'.repeat(40), findings: [] } } });
  assert.equal(card.sensitive, true);
  assert.equal(card.column, 'review');
  assert.equal(securitySection(card, () => 'now', (m) => m, () => '', Boolean(project.roles?.includes('security'))), '');
});

test('`start security` runs from the command line, and is refused where the role is off', async () => {
  const { cp, mkdtemp, writeFile } = await import('node:fs/promises');
  const { execFile } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const dir = await mkdtemp(`${tmpdir()}/team-start-`);
  try {
    await cp(new URL('../team/', import.meta.url), `${dir}/team`, { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
    for (const f of ['team.mjs', 'src', 'public']) await cp(new URL(`../${f}`, import.meta.url), `${dir}/${f}`, { recursive: true });
    await writeFile(`${dir}/config.json`, JSON.stringify({ port: 4999, projects: [{ id: 'off', name: 'Off', code: 'O2AB' }, { id: 'on', name: 'On', code: 'N2AB', roles: ['security'] }] }));
    const run = (id) => new Promise((resolve) => execFile('node', ['team.mjs', 'start', 'security', id], { cwd: dir }, (e, out, err) => resolve({ e, out, err })));
    assert.match((await run('off')).err, /not on for Off[\s\S]+role off security on/);
    // `on` has no repository, and the security specialist works from one: refused (the private case is in private-only.test.mjs).
    const on = await run('on');
    assert.match(on.err, /has no repository yet/);
  } finally {
    await removeTempDir(dir);
  }
});

test('a report needs the conventions line, except the security report', async () => {
  const pr = { number: 27, headSha: 'a'.repeat(40) };
  const template = JSON.parse(await read('team/templates/review.json'));
  const good = { ...template, headSha: pr.headSha };
  assert.deepEqual(reportProblems(good, pr), []);
  const { conventions, ...without } = good;
  const p = reportProblems(without, pr);
  assert.equal(p.length, 1);
  assert.match(p[0], /"conventions" is missing/);
  assert.match(reportProblems({ ...good, conventions: ' ' }, pr)[0], /"conventions"/);
  const { wouldMerge, ...rest } = without;
  const security = { ...rest, findings: rest.findings.filter((f) => f.severity !== 'question') };
  assert.deepEqual(reportProblems(security, pr, { security: true }), []);
});

test('the coder and the reviewer are told to read docs/conventions.md and to say so', () => {
  const card = { number: 3, key: 'A-3', name: 'Three', url: 'u', waitsOn: [], dependsOn: [], pr: { number: 5, url: 'p', headSha: 'a'.repeat(40) } };
  const text = (o) => o.then?.message ?? o.prompt;
  const coder = text(start({ role: 'coder', target: { card } }));
  const reviewer = text(start({ role: 'reviewer', target: { card } }));
  assert.match(coder, /docs\/conventions\.md.*before you begin.*in your report/s);
  assert.match(reviewer, /docs\/conventions\.md.*before you begin.*`conventions` field/s);
  assert.doesNotMatch(text(start({ role: 'scrum', target: {} })), /Zo doen we het hier/);
});

test('every role that is started is told in which language it works', () => {
  const pr = { number: 5, url: 'p', headSha: 'a'.repeat(40) };
  const card = { number: 3, key: 'A-3', name: 'Three', url: 'u', waitsOn: [], dependsOn: [], pr, reportCurrent: true };
  const brief = { slug: 'till', name: 'Till', status: 'approved', path: '/b/till.md', body: '' };
  const on = { ...project, roles: ['security'] };
  const jobs = {
    architect: { target: { brief } },
    designer: { target: { card } },
    coder: { target: { card } },
    reviewer: { target: { card } },
    security: { project: on },
    tester: { commit: 'a'.repeat(40), testNumber: 1 },
    scrum: {},
  };
  // The lead is not started with this command.
  assert.deepEqual(Object.keys(jobs).sort(), Object.keys(settings.roles).filter((r) => r !== 'lead').sort());
  for (const [role, over] of Object.entries(jobs)) {
    // A role on a stronger model than the lead's gets its instructions in a second message.
    const started = start({ role, ...over });
    assert.match(started.then?.message ?? started.prompt, /\nWork in the language on the line `Language:` of `docs\/conventions\.md`; without that line, in the language the repository already uses for that kind of text; a document keeps its language until a ticket translates it as a whole\.\n/, role);
  }
});

test('the template and the roles agree: the conventions file has a title, a line per agreement and at most fifteen', async () => {
  for (const file of ['docs/conventions.md', 'team/templates/conventions.md']) {
    const text = await read(file);
    assert.match(text, /^# Zo doen we het hier/);
    // The two lines under `## This project` do not count towards the fifteen.
    const learned = text.replace(/^## This project[\s\S]*?(?=^## |(?![\s\S]))/m, '');
    assert.ok(learned.split('\n').filter((l) => l.startsWith('- ')).length <= 15, file);
  }
  for (const role of ['coder', 'reviewer', 'architect']) assert.match(await read(`team/roles/${role}.md`), /docs\/conventions\.md/);
});

test('the ticket panel shows the conventions sentence only when the report has one', async () => {
  const { conventionsOf } = await import('../public/review.js');
  assert.equal(conventionsOf({ conventions: ' Two agreements applied, both kept. ' }), 'Two agreements applied, both kept.');
  for (const old of [{}, { conventions: '' }, { conventions: 7 }, null, undefined]) assert.equal(conventionsOf(old), '');
  const page = await read('public/ticket.js');
  assert.match(page, /How we work here: \$\{esc\(conventionsOf\(rep\)\)\}/);
});

test('the map check names the number of modules, and says when the map names none', () => {
  const summary = (places) => mapSummary(parseMap(`# Parts\n${places.map((p, i) => `## Part ${i}\n- place: ${p}`).join('\n')}`));
  assert.equal(summary(['middle', 'middle, module', 'in Part 0, module']), 'The map is right: 3 parts, 0 decisions, 0 open questions. It does not say where the parts run. 2 of the parts are modules.');
  assert.match(summary(['middle', 'middle, module']), / 1 of the parts is a module\.$/);
  assert.match(summary(['middle']), / It names no modules\.$/);
});

test('node team.mjs map prints that sentence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'board-modules-'));
  try {
    for (const n of ['team.mjs', 'src', 'public', 'team']) await cp(new URL(`../${n}`, import.meta.url), join(dir, n), { recursive: true });
    await writeFile(join(dir, 'package.json'), '{"type":"module"}');
    await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 4999, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'example/demo' }] }));
    await writeFile(join(dir, 'map.md'), '# Parts\n## Lemon Shop\n- place: middle\n## Till\n- place: in Lemon Shop, module');
    const run = spawnSync('node', ['team.mjs', 'map', 'demo', 'map.md'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /2 parts, 0 decisions, 0 open questions\. It does not say where the parts run\. 1 of the parts is a module\./);
  } finally {
    await removeTempDir(dir);
  }
});

test('`start security <project> threat-model` runs from the command line', async () => {
  const { cp, mkdtemp, writeFile } = await import('node:fs/promises');
  const { execFile } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { fakeGh } = await import('./fake-gh.mjs');
  const dir = await mkdtemp(`${tmpdir()}/team-threat-`);
  try {
    await cp(new URL('../team/', import.meta.url), `${dir}/team`, { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
    for (const f of ['team.mjs', 'src', 'public']) await cp(new URL(`../${f}`, import.meta.url), `${dir}/${f}`, { recursive: true });
    await writeFile(`${dir}/config.json`, JSON.stringify({ port: 4999, projects: [{ id: 'on', name: 'On', code: 'N2AB', repo: 'example/on', roles: ['security'] }] }));
    // The repository has no docs/security.md: the job is found, and says what has to come first.
    const gh = await fakeGh({ isPrivate: true });
    const got = await new Promise((resolve) => execFile('node', ['team.mjs', 'start', 'security', 'on', 'threat-model'], { cwd: dir, env: { ...process.env, PATH: gh.path }, timeout: 30_000 }, (e, out, err) => resolve({ out, err })));
    assert.match(got.err, /On has no docs\/security\.md on its default branch yet/);
  } finally {
    await removeTempDir(dir);
  }
});

test('`start security <project> baselines` runs from the command line', async () => {
  const { cp, mkdtemp, writeFile } = await import('node:fs/promises');
  const { execFile } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { fakeGh } = await import('./fake-gh.mjs');
  const dir = await mkdtemp(`${tmpdir()}/team-threat-`);
  try {
    await cp(new URL('../team/', import.meta.url), `${dir}/team`, { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
    for (const f of ['team.mjs', 'src', 'public']) await cp(new URL(`../${f}`, import.meta.url), `${dir}/${f}`, { recursive: true });
    await writeFile(`${dir}/config.json`, JSON.stringify({ port: 4999, projects: [{ id: 'on', name: 'On', code: 'N2AB', repo: 'example/on', roles: ['security'] }] }));
    // The repository has no docs/security.md: the job is found, and says what has to come first.
    const gh = await fakeGh({ isPrivate: true });
    const got = await new Promise((resolve) => execFile('node', ['team.mjs', 'start', 'security', 'on', 'baselines'], { cwd: dir, env: { ...process.env, PATH: gh.path }, timeout: 30_000 }, (e, out, err) => resolve({ out, err })));
    assert.match(got.err, /On has no docs\/security\.md on its default branch yet/);
  } finally {
    await removeTempDir(dir);
  }
});

test('the job "context" of the architect names its four steps, the map and that open tickets are only listed', () => {
  const r = startInstructions({ role: 'architect', project: { id: 'x', name: 'Invented', repo: 'o/r' }, target: {}, contextJob: true, settings, boardDir: '/board' });
  const prompt = message(r);
  assert.equal(r.title, 'Context: Invented');
  for (const re of [/1\. Mark the modules on the map, `docs\/map\.md`, by the project's own agreement.*No agreement: mark none/, /2\. Give every ADR and design rule its line `Part:`.*Never a guess/, /3\. Write `## In short`.*node team\.mjs short x/, /4\. List in your report, for every open ticket.*Only list them: change no issue/]) assert.match(prompt, re);
});

test('the title "Context: <project>" is read back as a session of the architect', () => {
  assert.deepEqual(roleOf({ title: 'Context: Invented' }), { role: 'architect', job: 'context', about: { name: 'Invented' } });
});

test('status counts the documents without a short version and without a part, and says nothing without them', () => {
  const doc = (text, state) => ({ text, short: state ? { state } : null });
  const tabs = [{ id: 'adr', docs: [doc('# A\n\nPart: Cart\n\nx', 'none'), doc('# B\n\nx', 'step')] }, { id: 'design', docs: [doc('# C\n\nx', 'none'), doc(null, null)] }, { id: 'security', docs: [doc('# S', 'none')] }];
  const rows = documentRows(tabs, '# Parts\n\n## Cart\n- place: middle, module\n');
  assert.deepEqual(rows, ['2 of 4 ADRs and design rules have no short version', '2 of 4 ADRs and design rules say no part', '1 of 4 ADRs and design rules could not be read']);
  const stands = (documents) => statusText({ name: 'Invented', cards: [], columns: [], documents });
  assert.match(stands(rows), /## Documents without a short version or a part\n- 2 of 4/);
  assert.doesNotMatch(stands(documentRows([{ id: 'security', docs: [doc('# S', 'none')] }], '')), /Documents without/);
  assert.match(documentRows([], '', 'GitHub did not answer')[0], /Could not read the documents.*GitHub did not answer/);
});

test('the commands: "start architect <project> context" and "status" with the documents on GitHub', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-context-'));
  try {
    const here = fileURLToPath(new URL('..', import.meta.url));
    for (const n of ['team.mjs', 'src', 'public', 'team']) await cp(join(here, n), join(root, n), { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', repo: 'o/r' }] }));
    // A GitHub CLI that only knows an empty repository with one ADR.
    const bin = join(root, 'bin');
    await mkdir(bin);
    const page = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
    const adr = { entries: [{ name: '0001-a.md', path: 'docs/adr/0001-a.md', type: 'blob', object: { oid: 'a', byteSize: 3, isBinary: false, isTruncated: false, text: '# A' } }] };
    const repo = JSON.stringify({ data: { repository: { isPrivate: true, issues: page, pullRequests: page, defaultBranchRef: { name: 'main' }, adr } } });
    await writeFile(join(bin, 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2).join(' ');\nif (a.startsWith('api graphql')) console.log(${JSON.stringify(repo)});\nelse { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }\n`);
    await chmod(join(bin, 'gh'), 0o755);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, AGENT_BOARD_SESSIONS: join(root, 'no-sessions') };
    const run = async (...args) => (await promisify(execFile)('node', ['team.mjs', ...args], { cwd: root, env })).stdout;
    assert.match(await run('status', 'demo'), /1 of 1 ADRs and design rules has no short version\n- 1 of 1 ADRs and design rules says no part/);
    assert.equal(JSON.parse(await run('start', 'architect', 'demo', 'context')).title, 'Context: Demo');
    // A line under “Environments” that isn’t read as an environment is named by the command too (AB-259).
    const releases = { oid: 'b', byteSize: 60, isBinary: false, isTruncated: false, text: '## Environments\n1. `production`: invented\n' };
    const odd = JSON.stringify({ data: { repository: { isPrivate: true, issues: page, pullRequests: page, defaultBranchRef: { name: 'main' }, releases } } });
    await writeFile(join(bin, 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2).join(' ');\nif (a.startsWith('api graphql')) console.log(${JSON.stringify(odd)});\nelse { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }\n`);
    assert.match(await run('status', 'demo'), /the line “1\. `production`: invented” under “Environments”/);
  } finally {
    await removeTempDir(root);
  }
});

/* What the board merged by itself (D79). */

test('status has a heading for what the board merged and the lead did not see, and none without', () => {
  const said = (merged) => statusText({ name: 'Demo', cards: [], columns: [], merged });
  assert.match(said(['The board merged PR #5 by itself.']), /^## Merged by the board, not seen by the lead yet\n- The board merged PR #5 by itself\.$/m);
  assert.doesNotMatch(said([]), /Merged by the board/);
  assert.doesNotMatch(said(undefined), /Merged by the board/);
});

test('watch hands the lead what the board merged or did not, and merged-seen writes only in merged-seen/', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'board-merged-watch-'));
  t.after(() => removeTempDir(root));
  for (const n of ['team.mjs', 'src', 'public', 'team/settings.json']) await cp(fileURLToPath(new URL(`../${n}`, import.meta.url)), join(root, n), { recursive: true });
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0' }] }));
  const data = join(root, 'data', 'demo');
  const sha = (c) => c.repeat(40);
  const attempts = {
    [`5-${sha('a')}.json`]: { pr: 5, headSha: sha('a'), ticket: 'A-1', at: '2026-07-01T10:00:00Z', result: 'merged', doneAt: '2026-07-01T10:01:00Z' },
    [`6-${sha('b')}.json`]: { pr: 6, headSha: sha('b'), ticket: 'A-2', at: '2026-07-01T11:00:00Z', result: 'refused', reason: 'A rule of the branch says no.' },
    [`7-${sha('c')}.json`]: { pr: 7, headSha: sha('c'), ticket: null, at: '2026-07-01T12:00:00Z', result: 'interrupted', reason: 'The board stopped while merging. Merge it yourself.' },
    [`8-${sha('d')}.json`]: { pr: 8, headSha: sha('d'), ticket: null, at: '2026-07-01T13:00:00Z', result: 'merging' },
    'switch.json': { fix: { on: false }, merge: { on: true } },
  };
  await mkdir(join(data, 'auto-merge'), { recursive: true });
  for (const [name, value] of Object.entries(attempts)) await writeFile(join(data, 'auto-merge', name), JSON.stringify(value));
  await mkdir(join(data, 'own-tickets'));
  await writeFile(join(data, 'own-tickets', `5-${sha('a')}.json`), JSON.stringify({ pr: 5, headSha: sha('a'), ticket: 12, titles: ['Small'], at: '2026-07-01T09:00:00Z' }));
  const env = { ...process.env, AGENT_BOARD_SESSIONS: join(root, 'no-sessions') };
  const team = (...args) => promisify(execFile)(process.execPath, ['team.mjs', ...args], { cwd: root, env, timeout: 60_000 });
  const left = () => readdir(join(data, 'auto-merge')).then((names) => Promise.all(names.sort().map(async (n) => [n, await readFile(join(data, 'auto-merge', n), 'utf8')])));
  // One that can't be read is never dropped: watch says it.
  await writeFile(join(data, 'auto-merge', `9-${sha('e')}.json`), '{');
  const before = await left();

  const first = await runWatch(['demo'], { cwd: root, env, timeout: 60_000 });
  assert.equal(first.stderr.split(`auto-merge/9-${sha('e')}.json`).length, 2, first.stderr);
  const found = JSON.parse(first.stdout);
  assert.deepEqual(found.map((f) => [f.kind, f.pr, f.ticket, f.commit, f.time]), [
    ['auto-merged', 5, 'A-1', sha('a'), '2026-07-01T10:01:00Z'],
    ['auto-merged', 6, 'A-2', sha('b'), '2026-07-01T11:00:00Z'],
    ['auto-merged', 7, null, sha('c'), '2026-07-01T12:00:00Z'],
  ]);
  assert.match(found[0].message, /Ticket #12 waited on this one/);
  assert.match(found[1].message, /did not: A rule of the branch says no\./);
  const status = (await team('status', 'demo')).stdout;
  for (const f of found) assert.ok(status.includes(`- ${f.message}`), f.message);

  await assert.rejects(team('merged-seen', 'demo', '8'), /no merge of the board waiting for PR #8/);
  await assert.rejects(team('merged-seen', 'demo', '5', sha('b')), /no merge of the board waiting for PR #5/);
  assert.match((await team('merged-seen', 'demo', '5', sha('a'))).stdout, /Noted/);
  assert.match((await team('merged-seen', 'demo', '6')).stdout, /Noted/);
  assert.deepEqual((await readdir(join(data, 'merged-seen'))).sort(), [`5-${sha('a')}.json`, `6-${sha('b')}.json`]);
  assert.deepEqual(await left(), before);
  assert.deepEqual(JSON.parse((await runWatch(['demo'], { cwd: root, env, timeout: 60_000 })).stdout).map((f) => f.pr), [7]);
  await team('merged-seen', 'demo', '7');
  assert.doesNotMatch((await team('status', 'demo')).stdout, /Merged by the board/);
  await assert.rejects(team('merged-seen', 'demo', '7'), /no merge of the board waiting/);
});

test('"the architect can start" only for an approved brief with no plan and no architect', () => {
  const b = { slug: 'returns', name: 'Returns', status: 'approved', path: 'C:/board/x.md', body: '## Why\nBecause', updatedAt: '2026-01-01T00:00:00Z' };
  const now = Date.parse('2026-01-10T00:00:00Z');
  const quiet = { title: 'Plan: Returns', isArchived: false, lastActivityAt: now - 3 * 86_400_000 };
  const said = (over, turn) => {
    const { cards, columns } = buildBoard({ repo: 'example/demo', issues: [], prs: [], sessions: [], reports: {}, briefs: [b], now });
    if (turn) cards[0].turn = turn;
    return statusText({ name: 'Demo', cards, columns, briefs: [b], now, ...over });
  };
  assert.match(said(), /Returns: approved by the user, it has no tickets yet: the architect can start$/m);
  const planned = said({ plans: [{ slug: 'returns' }], architects: [quiet] });
  assert.match(planned, /Returns: approved by the user, the plan is written and the tickets are not placed yet$/m);
  assert.doesNotMatch(planned, /can start/);
  const there = said({ architects: [quiet] });
  assert.match(there, /Returns: approved by the user, it has no tickets yet: an architect is there, quiet for more than a day$/m);
  assert.doesNotMatch(there, /can start/);
  assert.match(said({ architects: [{ ...quiet, lastActivityAt: 0 }] }), /an architect is there$/m);
  assert.match(said({ architects: [{ ...quiet, title: 'Plan: Other' }] }), /the architect can start$/m);
  assert.doesNotMatch(said({}, { who: null, line: 'x', unknown: true }), /can start/);
});

// The way of working is for every project: no file in team/ may name Agent board as one, its repository or its owner.
// The name of the tool, "the agent board", is fine. team/my-rules.md is the user's own and is never read.
async function namesThisProject(files, readText) {
  const found = [];
  for (const file of files.filter((f) => f !== 'team/my-rules.md')) {
    (await readText(file)).split('\n').forEach((line, i) => {
      if (/(?<!\bthe )\bagent[ -]board\b|\bernout/i.test(line)) found.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  return found;
}

test('a file in team/ that names Agent board as a project is named with its line', async () => {
  const files = { 'team/roles/invented.md': 'The agent board shows it.\nNever that port, for Agent board.\nAsk in example/agent-board.\nAsk ernout-worth.' };
  const read = async (file) => {
    assert.notEqual(file, 'team/my-rules.md');
    return files[file];
  };
  assert.deepEqual(await namesThisProject(['team/my-rules.md', 'team/roles/invented.md'], read), [
    'team/roles/invented.md:2: Never that port, for Agent board.',
    'team/roles/invented.md:3: Ask in example/agent-board.',
    'team/roles/invented.md:4: Ask ernout-worth.',
  ]);
});

test('no tracked file in team/ names this project', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { stdout } = await promisify(execFile)('git', ['ls-files', '-z', 'team'], { cwd: root });
  const files = stdout.split('\0').filter(Boolean);
  assert.ok(files.includes('team/rules.md'));
  assert.deepEqual(await namesThisProject(files, read), []);
});

test('docs/conventions.md of this repository says the language it works in', async () => {
  assert.equal(agreementsOf(await read('docs/conventions.md')).language, 'English');
});
