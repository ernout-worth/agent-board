// The panel of a review: what it is about, the choice, and the rest behind two folds (AB-83). Invented data.
import assert from 'node:assert/strict';
import { test } from 'node:test';

// ticket.js and shared.js listen on the page when they load; only that much of a page is needed.
const element = () => ({ addEventListener() {}, click() {}, focus() {}, value: '', textContent: '' });
globalThis.document = { getElementById: element };
const { justMerged } = await import('../public/decision.js');
const { startsOpen } = await import('../public/folds.js');
const { aboutHtml } = await import('../public/about.js');
const { state } = await import('../public/shared.js');
const { ticketHtml } = await import('../public/ticket.js');

const sha = 'a'.repeat(40);
const at = new Date().toISOString();
const finding = (name, more = {}) => ({
  severity: 'minor', kind: 'bug', title: `${name}-title`, plain: `${name}-plain`, ifLeft: `${name}-ifleft`, advice: { do: 'leave', because: `${name}-because` },
  why: `${name}-why`, file: `src/${name}.ts`, line: 3, code: `${name}-code`, comment: `${name}-comment`, status: 'open', ...more,
});
const options = [{ text: 'Ten', then: 'then-ten', asks: 'nothing' }, { text: 'Twenty', then: 'then-twenty', asks: 'fix' }];
const session = (title) => ({ title, model: 'claude-sonnet-5-5', lastActivityAt: Date.now(), link: 'claude://x' });

/** A ticket in "Your review" that has every part of the table in AB-83. */
function full(over = {}) {
  const report = {
    pr: 7, headSha: sha, model: 'claude-opus-5-5', createdAt: at, wouldMerge: false, part: 'Shop', about: ['about-one.', 'about-two.'], summary: 'review-conclusion', note: 'review-note', conventions: 'conventions-sentence',
    checked: ['review-checked'],
    findings: [finding('open', { severity: 'important' }), finding('solved', { status: 'resolved' }), finding('asked', { severity: 'question', kind: 'choice', options }), finding('answered', { severity: 'question', kind: 'choice', options })],
  };
  const securityReport = { pr: 7, headSha: sha, model: 'claude-opus-5-5', createdAt: at, summary: 'security-conclusion', checked: ['security-checked'], findings: [finding('secure', { kind: 'security' }), finding('closed', { status: 'resolved' })] };
  const pr = { number: 7, url: 'https://example.com/pull/7', title: 'pr-title', headSha: sha, baseRefName: 'main', state: 'OPEN', isDraft: false, mergeable: 'CONFLICTING', checks: [{ name: 'check-name', result: 'FAILURE', url: 'https://example.com/c' }], checksState: 'fail', changedFiles: 1, additions: 2, deletions: 3 };
  return {
    id: '41', number: 41, url: 'https://example.com/issues/41', key: 'AB-1', name: 'One', column: 'review', body: 'story-text', sensitive: true, wontClose: true,
    dependsOn: [{ state: 'CLOSED', ref: '#1', name: 'depends-name' }], unblocks: [{ id: '42', name: 'unblocks-name' }], waitsOn: [],
    sessions: [session('agent-session')], reviewers: [session('reviewer-session')], securitySessions: [session('security-session')],
    otherPrs: [{ number: 8, url: 'https://example.com/pull/8', title: 'other-pr', state: 'CLOSED' }],
    reviewAnswers: [{ question: 'answered-title', choice: 'Ten', asks: 'nothing', at }], outcomes: [{ pr: 7, report: 'review', title: 'open-title', outcome: 'here', note: 'outcome-note' }],
    mergeBlocks: [], pr, report, reportCurrent: true, securityReport, securityCurrent: true, ...over,
  };
}
function draw(card, columns = ['building', 'prereview', 'review', 'done']) {
  state.data = { id: 'demo', repo: 'example/demo', cards: [card], columns: columns.map((id) => ({ id, title: id })), briefs: [], securityRole: true };
  return ticketHtml(card, state.data, { project: 'demo', view: 'board', item: card.id });
}
/** The three parts of the panel: above the folds, "Details" and "Notes for the agent". */
function parts(html) {
  const details = html.indexOf('<details class="drop more-fold" data-key="details">');
  const notes = html.indexOf('<details class="drop more-fold" data-key="agent">');
  assert.ok(details > 0 && notes > details, 'the panel has both folds, in this order');
  return { head: html.slice(0, details), details: html.slice(details, notes), notes: html.slice(notes) };
}
const count = (html, text) => html.split(text).length - 1;
/** Where a text stands: [above the folds, Details, Notes]. */
const where = (p, text) => [count(p.head, text), count(p.details, text), count(p.notes, text)];
const HEAD = [1, 0, 0];
const DETAILS = [0, 1, 0];
const NOTES = [0, 0, 1];

test('every part of the panel of a review stands exactly once, in its place', () => {
  const p = parts(draw(full()));
  const table = {
    // What it is about and the choice.
    'about-one.': HEAD, 'open-plain': HEAD, 'open-ifleft': HEAD, 'open-because': HEAD, 'open-why': HEAD, 'outcome-note': HEAD, 'asked-ifleft': HEAD, 'asked-why': HEAD, 'secure-plain': HEAD, 'secure-ifleft': HEAD, 'secure-why': HEAD,
    // Details.
    'Issue #41 on GitHub': DETAILS, '>#7 pr-title</a>': DETAILS, '>Open</span>': DETAILS, 'Checks fail': DETAILS, 'Conflicts with main': DETAILS, 'close the ticket</span>': DETAILS, 'Closes #41': DETAILS, '>check-name</a>': DETAILS, '>#8 other-pr</a>': DETAILS,
    'data-act="reviewed"': DETAILS, 'review-note': DETAILS, 'security-conclusion': DETAILS, 'solved-plain': DETAILS, 'answered-plain': DETAILS, '“Ten”': DETAILS, 'closed-plain': DETAILS,
    'depends-name': DETAILS, 'unblocks-name': DETAILS, 'story-text': DETAILS,
    // Notes for the agent.
    'review-checked': NOTES, 'security-checked': NOTES, 'conventions-sentence': NOTES, 'agent-session': NOTES, 'reviewer-session': NOTES, 'security-session': NOTES,
  };
  for (const [text, place] of Object.entries(table)) assert.deepEqual(where(p, text), place, text);
  // The verdict and the conclusion stand twice: by the choice and in the report.
  assert.deepEqual(where(p, 'review-conclusion'), [1, 1, 0]);
  assert.deepEqual(where(p, 'verdict-no'), [1, 1, 0]);
  // The title of a point stands where the point is, and once more under Notes.
  for (const name of ['open', 'solved', 'answered', 'secure', 'closed']) assert.equal(count(p.notes, `${name}-title</strong>`), 1, name);
  // The header has no link to the issue any more.
  assert.doesNotMatch(p.head.split('</header>')[0], /Issue #41|<a /);
});

test('a point to choose has its kind and its explanation at the choice, and is not listed under Details', () => {
  const p = parts(draw(full()));
  assert.match(p.head, /data-pick="0"> <span class="tag sev sev-important">Important<\/span> <span class="tag kind">Breaks<\/span> <span>open-title<\/span>/);
  assert.match(p.head, /data-pick-security="0"> <span class="tag sev sev-minor">Minor<\/span> <span class="tag security">Security<\/span> <span class="tag kind">Security<\/span> <span>secure-title/);
  assert.match(p.head, /<p class="q[^"]*">asked-title <span class="tag waits">Question<\/span> <span class="tag kind">Open choice<\/span><\/p>/);
  for (const name of ['open', 'asked', 'secure']) assert.doesNotMatch(p.details, new RegExp(`${name}-(title|plain|why)`), name);
  assert.equal(count(p.details, '2 open findings are under Your decision.'), 1);
  assert.equal(count(p.details, 'One open finding is under Your decision.'), 1);
  // A point without a kind gets no label.
  const bare = full();
  bare.report.findings = [finding('bare', { kind: undefined })];
  assert.match(draw(bare), /<\/span> <span>bare-title<\/span>/);
});

test('with nothing to choose every point is under Details', () => {
  const card = full();
  justMerged.add(card.pr.url);
  const p = parts(draw(card));
  justMerged.delete(card.pr.url);
  for (const name of ['open', 'solved', 'asked', 'answered', 'secure', 'closed']) assert.deepEqual(where(p, `${name}-plain`), DETAILS, name);
  assert.doesNotMatch(p.details, /under Your decision/);
});

test('a security report about an older commit keeps all its points under Details', () => {
  const p = parts(draw(full({ securityCurrent: false })));
  assert.deepEqual(where(p, 'secure-plain'), DETAILS);
  assert.deepEqual(where(p, 'closed-plain'), DETAILS);
});

test('the file, the code and the text for the pull request are under Notes and not under Details', () => {
  const p = parts(draw(full()));
  for (const name of ['open', 'solved', 'asked', 'answered', 'secure', 'closed']) {
    for (const text of [`${name}-code`, `>src/${name}.ts:3</a>`, `data-copy="${name}-comment"`]) assert.deepEqual(where(p, text), NOTES, text);
  }
  assert.match(p.notes, /id="copy-f0" data-copy="open-comment"/);
  assert.match(p.notes, /id="copy-s0" data-copy="secure-comment"/);
});

test('each fold says what is really in it, and keeps the focus on its line', () => {
  const p = parts(draw(full()));
  assert.match(p.details, /<summary id="details-summary">Details<span class="muted">The pull request, your own review, the review report, the security report, what it waits on, what it unblocks and the ticket<\/span>/);
  assert.match(p.notes, /<summary id="agent-summary">Notes for the agent<span class="muted">The text for the pull request and the code, what was checked and the sessions<\/span>/);
  assert.match(p.details, /<summary id="finding-f1">/);
  const bare = parts(draw(full({ sensitive: false, securityReport: null, securitySessions: [], dependsOn: [], unblocks: [], reviewers: [], sessions: [] })));
  assert.match(bare.details, /<span class="muted">The pull request, your own review, the review report and the ticket<\/span>/);
  assert.match(bare.notes, /No session matches this ticket/);
});

test('the other columns keep the panel they had', () => {
  for (const column of ['building', 'prereview', 'done']) {
    const html = draw(full({ column }));
    assert.doesNotMatch(html, /more-fold|under Your decision|Notes for the agent|for-coder|id="finding-/, column);
    assert.deepEqual([...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1]).slice(0, 5), ['Agent', 'Pull request', 'Review report', 'Security report', 'Findings'], column);
    assert.match(html.split('</header>')[0], /Issue #41 on GitHub/, column);
    // A finding is whole there: what you read, then the code and the text for the pull request.
    assert.match(html, /open-why[\s\S]{0,200}open-code[\s\S]{0,400}data-copy="open-comment"/, column);
    assert.match(html, /<summary>What was checked<\/summary>/, column);
  }
});

test('a fold on the screen stays as it was, and a new one starts as the markup says', () => {
  const was = new Map([['details', true], ['agent', false]]);
  assert.equal(startsOpen(was, 'details', false), true, 'the same ticket, opened');
  assert.equal(startsOpen(was, 'agent', true), false, 'the same ticket, closed by the user');
  assert.equal(startsOpen(was, 'new', true), true, 'a fold that is new on this screen');
  assert.equal(startsOpen(new Map(), 'details', false), false, 'another ticket');
  assert.equal(startsOpen(new Map(), 'details', true), true, 'another ticket');
  assert.equal(startsOpen(was, undefined, true), true, 'a fold without a key');
});

test('without a summary the panel points at Details with a button', () => {
  assert.match(aboutHtml({}), /is under <button type="button" class="link-like" data-open-fold="details">Details<\/button>, in the ticket’s own words\./);
});

test('text of a report, an issue and a session is made safe in both folds', () => {
  const bad = (name) => `<img src=x onerror=${name}>`;
  const card = full({ body: bad('body'), sessions: [session(bad('session'))] });
  card.report.findings = [finding('x', { status: 'resolved', title: bad('title'), plain: bad('plain'), code: bad('code'), comment: bad('comment'), file: bad('file') })];
  card.report.checked = [bad('checked')];
  card.securityReport.checked = [bad('securitychecked')];
  const p = parts(draw(card));
  for (const [name, html] of Object.entries(p)) assert.doesNotMatch(html, /<img/, name);
  for (const name of ['plain', 'body']) assert.ok(p.details.includes(`onerror=${name}&gt;`), name);
  for (const name of ['title', 'code', 'comment', 'checked', 'securitychecked', 'session']) assert.ok(p.notes.includes(`onerror=${name}&gt;`), name);
});
