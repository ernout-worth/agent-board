// A conflict with the branch a pull request goes into is a point under "Your decision" (AB-60). Invented data; nothing is sent anywhere.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixInstructions, fixRequest } from '../src/actions.mjs';
import { buildBoard } from '../src/board.mjs';
import { statusText } from '../src/team.mjs';
import { demoProject } from './demo.mjs';

// Just enough of a page: the elements by their id and what listens on them.
const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const at = {
      id, open: false, hidden: false, textContent: '', innerHTML: '', value: '', scrollTop: 0, listeners: {},
      addEventListener: (type, fn) => (at.listeners[type] ??= []).push(fn),
      showModal: () => (at.open = true),
      close: () => (at.open = false),
      classList: { toggle() {} },
      contains: () => false,
      querySelector: () => null,
      querySelectorAll: () => [],
      focus() {},
      click() {},
    };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, activeElement: null };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.location = { hash: '' };
globalThis.history = { pushState() {}, replaceState() {} };

const { countsText } = await import('../public/decision.js');
const { allOpenOf } = await import('../public/review.js');
const { hooks, state } = await import('../public/shared.js');
const { applyDraft, askFix, ticketClick, ticketHtml } = await import('../public/ticket.js');

const sha = 'a'.repeat(40);
const finding = (title) => ({ severity: 'important', title, plain: 'P', why: 'W', comment: 'C', status: 'open' });
const pr = (over) => ({ number: 5, title: 'A-1 · One', url: 'https://example.test/pull/5', state: 'OPEN', isDraft: false, headSha: sha, baseRefName: 'main', mergeable: 'CONFLICTING', checks: [], checksState: 'pass', changedFiles: 1, additions: 1, deletions: 0, ...over });
const report = (findings = []) => ({ pr: 5, headSha: sha, model: 'claude-opus-5-5', createdAt: '2026-01-01T00:00:00Z', summary: 'S', wouldMerge: true, findings });
let made = 0;
/** A card in "Your review", each with an id of its own so no draft of another test is left. */
const card = (over, findings) => ({ id: `issue-${++made}`, number: 1, key: 'A-1', name: 'One', column: 'review', pr: pr(over), report: report(findings), reportCurrent: true, sessions: [], reviewers: [], securitySessions: [], otherPrs: [], dependsOn: [], waitsOn: [], unblocks: [], reviewAnswers: [], outcomes: [], body: '', mergeBlocks: [] });
const draw = (c) => {
  state.data = { id: 'demo', repo: 'example/demo', cards: [c], columns: [{ id: 'review', title: 'Your review' }, { id: 'building', title: 'Building' }], briefs: [] };
  return ticketHtml(c, state.data, { project: 'demo', view: 'board', item: c.id });
};
const panel = () => element('panel');
/** What the user does to the tick box of the conflict. */
const tick = (checked) => panel().listeners.input.forEach((fn) => fn({ target: { id: 'pick-conflict', checked, dataset: { pickConflict: '' }, closest: () => null } }));
/** The box as the page puts it back after drawing. */
const boxAfterDraw = () => {
  const box = { checked: null };
  applyDraft({ querySelectorAll: (s) => (s === '[data-pick-conflict]' ? [box] : []) });
  return box.checked;
};
/** Click "Fix selected" and give back what the page sent. */
async function fixBody(c) {
  let sent;
  globalThis.fetch = async (url, options) => ((sent = JSON.parse(options.body)), { ok: true, json: async () => ({ message: 'Asked for.' }) });
  hooks.load = async () => {};
  location.hash = `#/demo/board/${c.id}`;
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'fix' } } : null) } });
  return sent;
}

test('a card in review with a conflict has the point on top, ticked; one without has none', async () => {
  const c = card({}, [finding('Something in the report')]);
  const html = draw(c);
  assert.match(html, /id="pick-conflict" data-pick-conflict>/);
  assert.ok(html.indexOf('Fix the conflict with main') < html.indexOf('data-pick="0"'));
  assert.ok(html.indexOf('id="decision"') < html.indexOf('Fix the conflict with main'));
  assert.equal(boxAfterDraw(), true);
  const without = draw(card({ mergeable: 'MERGEABLE' }, [finding('F')]));
  assert.doesNotMatch(without, /pick-conflict|Fix the conflict|hasn’t said/);
});

test('with nothing else open the conflict stands alone and "Fix selected" sends only it', async () => {
  const c = card();
  const html = draw(c);
  assert.doesNotMatch(html, /Nothing is open/);
  askFix(c);
  assert.equal((await fixBody(c)).conflict, true);
});

test('a question of the report stands above the points to choose, and the conflict first among those', () => {
  const question = { severity: 'question', title: 'Which one?', plain: 'P', options: [{ text: 'This', then: 'T', asks: 'nothing' }], status: 'open' };
  const html = draw(card({}, [question, finding('F')]));
  assert.ok(html.indexOf('Which one?') < html.indexOf('Fix the conflict with main'));
  assert.ok(html.indexOf('Fix the conflict with main') < html.indexOf('data-pick="1"'));
});

test('unticked, the conflict does not go along', async () => {
  const c = card({}, [finding('F')]);
  draw(c);
  askFix(c);
  tick(false);
  assert.equal(boxAfterDraw(), false);
  assert.equal((await fixBody(c)).conflict, false);
});

test('when GitHub has not said yet, there is no point and the panel says so', () => {
  const html = draw(card({ mergeable: 'UNKNOWN' }));
  assert.doesNotMatch(html, /pick-conflict/);
  assert.match(html, /GitHub hasn’t said yet whether this conflicts with main\./);
});

test('the name of the branch is escaped', () => {
  const html = draw(card({ baseRefName: '<img src=x>' }));
  assert.match(html, /Fix the conflict with &lt;img src=x&gt;/);
  assert.doesNotMatch(html, /<img src=x>/);
});

test('the name of the branch is escaped where GitHub has not said yet and under "Fix asked for"', () => {
  const baseRefName = '<img src=x>';
  const unknown = draw(card({ mergeable: 'UNKNOWN', baseRefName }));
  assert.match(unknown, /conflicts with &lt;img src=x&gt;\./);
  assert.doesNotMatch(unknown, /<img src=x>/);
  const asked = { ...card(), column: 'building', fixMessage: 'M' };
  asked.fix = { pr: 5, headSha: sha, status: 'new', note: '', findings: [], conflict: { base: baseRefName } };
  const html = draw(asked);
  assert.match(html, /<li>Fix the conflict with &lt;img src=x&gt;<\/li>/);
  assert.doesNotMatch(html, /<img src=x>/);
});

const project = { id: 'demo' };
const message = (fix) => fixInstructions({ project, card: { key: 'A-1', pr: pr(), sessions: [] }, fix, boardDir: '/board' }).message;

test('with only the conflict the request is valid and the message names the branch and how to take it in', () => {
  const fix = fixRequest({ pr: pr(), report: report(), picked: [], note: '', conflict: true });
  assert.deepEqual(fix.conflict, { base: 'main' });
  assert.match(message(fix), /1\. Fix the conflict with `main`\n.*merge, no rebase, no force push\. Keep both sides\./);
});

test('with the conflict and two findings all three are in the message, the conflict first', () => {
  const rep = report([finding('One'), finding('Two')]);
  const text = message(fixRequest({ pr: pr(), report: rep, picked: [0, 1], note: '', conflict: true }));
  const at = ['1. Fix the conflict with `main`', '2. One (important)', '3. Two (important)'].map((s) => text.indexOf(s));
  assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2], text);
});

test('not chosen, the conflict is not in the request or the message', () => {
  const fix = fixRequest({ pr: pr(), report: report([finding('One')]), picked: [0], note: '' });
  assert.equal('conflict' in fix, false);
  assert.doesNotMatch(message(fix), /conflict/);
});

test('a conflict that is gone and one GitHub has not decided on are refused, each with its own sentence', () => {
  const refused = (mergeable) => () => fixRequest({ pr: pr({ mergeable }), report: report([finding('One')]), picked: [0], note: '', conflict: true });
  assert.throws(refused('MERGEABLE'), { message: 'The board sees no conflict with main any more. Reload the page.' });
  assert.throws(refused('UNKNOWN'), { message: 'GitHub hasn’t said yet whether this conflicts with main. Try again in a moment.' });
});

test('"Fix selected" on a pull request without a known conflict sends none', async () => {
  for (const mergeable of ['MERGEABLE', 'UNKNOWN']) {
    const c = card({ mergeable }, [finding('F')]);
    draw(c);
    askFix(c);
    const sent = await fixBody(c);
    assert.deepEqual([sent.findings, sent.conflict], [[0], false], mergeable);
  }
});

test('the conflict does not count with the open findings of the report', () => {
  const c = card({}, [finding('One')]);
  assert.equal(countsText(c.report), '1 important');
  assert.equal(allOpenOf(c).length, 1);
  assert.equal(countsText(report()), 'No findings');
});

test('status says "conflict only" for a request with only the conflict', () => {
  const at = (over) => {
    const fix = { pr: 5, headSha: sha, status: 'new', note: '', findings: [], conflict: { base: 'main' }, ...over };
    const c = { ...card(), column: 'building', fix };
    return statusText({ project: 'demo', cards: [c], columns: [{ id: 'building', title: 'Building' }], stats: { reports: 0, points: 0, prs: [], kinds: [] } });
  };
  assert.match(at(), /A-1.*: conflict only\. https:/);
  for (const over of [{ note: 'N' }, { findings: [finding('One')] }, { securityFindings: [finding('S')] }, { answers: [{ question: 'Q' }] }]) assert.doesNotMatch(at(over), /conflict only/);
});

test('the status names an open pull request whose conflict is not known yet, and nothing about one that can be merged', () => {
  const of = (over) => statusText({ project: 'demo', cards: [{ ...card(over), column: 'building' }], columns: [{ id: 'building', title: 'Building' }], stats: { reports: 0, points: 0, prs: [], kinds: [] } });
  assert.match(of({ mergeable: 'UNKNOWN' }), /## GitHub hasn’t said yet whether it conflicts\n- A-1.*: with main\. https:/);
  assert.doesNotMatch(of({ mergeable: 'MERGEABLE' }), /conflict/);
  assert.doesNotMatch(of({ mergeable: 'UNKNOWN', state: 'MERGED' }), /conflict/);
});

test('the sent request shows the conflict under "Fix asked for"', () => {
  const c = { ...card(), column: 'building', fixMessage: 'M' };
  c.fix = { pr: 5, headSha: sha, status: 'new', note: '', findings: [], conflict: { base: 'main' } };
  assert.match(draw(c), /<li>Fix the conflict with main<\/li>/);
});

test('the demo has one ticket that conflicts, in "Your review", with nothing ticked next to it', () => {
  const demo = demoProject();
  const gh = demo.github();
  const { cards } = buildBoard({ repo: 'example/demo', issues: gh.issues, prs: gh.prs, external: gh.external, sessions: demo.sessions(), reports: demo.reports(), security: demo.security(), briefs: demo.briefs() });
  const found = cards.filter((c) => c.pr?.mergeable === 'CONFLICTING');
  assert.ok(found[0].report.findings.every((f) => f.severity !== 'important'), 'so "Fix selected" sends only the conflict');
  assert.deepEqual(found.map((c) => [c.key, c.column, allOpenOf(c).length]), [['DEMO-4', 'review', 2]]);
});
