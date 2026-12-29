// The panel of a review: what it is about, the choice, and the rest behind two folds (AB-83). Invented data.
import assert from 'node:assert/strict';
import { test } from 'node:test';

// ticket.js and shared.js listen on the page when they load; only that much of a page is needed.
const elements = new Map();
const element = (id) => elements.get(id) ?? elements.set(id, { addEventListener() {}, click() {}, focus() {}, value: '', textContent: '' }).get(id);
globalThis.document = { getElementById: element };
const { justMerged } = await import('../public/decision.js');
const { foldKey, startsOpen } = await import('../public/folds.js');
const { aboutHtml } = await import('../public/about.js');
const { state } = await import('../public/shared.js');
const { justAnswered } = await import('../public/brief-view.js');
const { hooks } = await import('../public/shared.js');
const { applyDraft, ticketClick, ticketHtml } = await import('../public/ticket.js');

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
  assert.match(p.head, /data-pick-security="0"> <span class="tag sev sev-minor">Minor<\/span> <span class="tag security">Security<\/span> <span>secure-title/);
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
    assert.deepEqual([...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1]).slice(0, 5), ['Agent', 'Pull request', 'Review report', 'Findings', 'Security report'], column);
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

/* ---------- AB-84: the choice at a glance ---------- */
/** "Your decision" only. */
const choice = (html) => parts(html).head.split('tabindex="-1">Your decision</h3>')[1];
const boxOf = (html) => /<ul class="plain picks choose">[\s\S]*?<\/ul>(?=<details class="drop minor-fold"|<details class="drop note-fold"|\s|<p)/.exec(choice(html))?.[0] ?? '';
const foldOf = (html, key) => new RegExp(`<details class="drop ${key}-fold" data-key="${key}"( open)?>([\\s\\S]*?)</details>\\s*(?=<p|<details class="drop|$)`).exec(choice(html));
const titles = (html) => [...String(html).matchAll(/<span>([\w-]+-title|Fix the conflict with main)[<]/g)].map((m) => m[1]);

/** A card with just these findings, without a conflict unless asked. */
let cards = 0;
function simple({ findings = [], security = [], mergeable = 'MERGEABLE', report = {}, over = {} } = {}) {
  // Its own id each time: what was ticked belongs to a card.
  const card = full({ id: `s${++cards}`, ...over });
  card.report = { ...card.report, findings, verdictLine: 'verdict-line-text', wouldMerge: true, ...report };
  card.securityReport = { ...card.securityReport, findings: security };
  card.pr = { ...card.pr, mergeable };
  card.reviewAnswers = [];
  card.outcomes = [];
  return card;
}
const big = finding('big', { severity: 'important' });
const small = (name, more) => finding(name, more);

test('one important point and three minor ones give one line in the box and one fold with three', () => {
  const html = draw(simple({ findings: [small('s1'), big, small('s2')], security: [small('s3')], mergeable: 'CONFLICTING' }));
  assert.deepEqual(titles(boxOf(html)), ['Fix the conflict with main', 'big-title']);
  assert.match(choice(html), /<summary id="minor-summary">3 minor findings<span id="minor-ticked"><\/span><span class="muted"> · not needed for a merge<\/span>/);
  assert.deepEqual(titles(foldOf(html, 'minor')[2]), ['s1-title', 's2-title', 's3-title']);
  for (const name of ['conflict', 'f1', 'f0', 'f2', 's0']) assert.equal(count(choice(html), `<summary id="explain-${name}">`), 1, name);
  assert.match(choice(html), /What you notice<\/h4><p>This pull request conflicts with main, so you can’t merge it\.<\/p><h4>If you leave it<\/h4><p>The pull request keeps waiting until the conflict is fixed\.<\/p><\/details>/);
  assert.match(foldOf(html, 'minor')[2], /<span class="tag security">Security<\/span>/);
});

test('"Security" stands once on a point of the kind security, and a point of another kind keeps both labels', () => {
  const html = draw(simple({ security: [finding('sec', { severity: 'important', kind: 'security' }), finding('other', { severity: 'important', kind: 'bug' })] }));
  const labels = (i) => [...choice(html).matchAll(/<input type="checkbox" id="pick-s(\d)"[^>]*>([\s\S]*?)<\/label>/g)].find((m) => m[1] === String(i))[2].match(/class="tag[^"]*">[^<]*/g).map((t) => t.split('>')[1]);
  assert.deepEqual(labels(0), ['Important', 'Security']);
  assert.deepEqual(labels(1), ['Important', 'Security', 'Breaks']);
});

test('while the security report is still to come, the findings of the reviewer stand between the two reports', () => {
  const card = { ...simple({ over: { column: 'prereview', securityReview: true } }), securityReport: null };
  const html = draw(card);
  const at = (text) => html.indexOf(text);
  const order = ['<h3>Review report</h3>', '<h3>Findings</h3>', '<h3>Security report</h3>', 'The security report is still to come.'].map(at);
  assert.ok(order.every((n) => n >= 0), order.join());
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

/** Draws the card with a fix asked for, clicks "Withdraw", and gives what the form holds when the points are back, `after` that. */
async function withdrawn(card, fix, after = (c) => c) {
  const asked = { ...card, column: 'building', fix: { kind: undefined, headSha: sha, status: 'new', requestedAt: at, findings: [], answers: [], note: '', ...fix } };
  draw(asked);
  globalThis.location = { hash: `#/demo/board/${card.id}` };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ message: 'Withdrawn.' }) });
  Object.assign(hooks, { render() {}, load: async () => {} });
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'withdraw' } } : null) } });
  const html = draw(after(card));
  const boxes = (kind) => [...html.matchAll(new RegExp(`data-${kind}="(\\d+)"`, 'g'))].map((m) => ({ dataset: { [kind === 'pick' ? 'pick' : 'pickSecurity']: m[1] }, checked: false }));
  const [review, security, conflict] = [boxes('pick'), boxes('pick-security'), [{ checked: false }]];
  applyDraft({ querySelectorAll: (s) => ({ '[data-pick]': review, '[data-pick-security]': security, '[data-pick-conflict]': conflict })[s] });
  const ticked = (list, key) => list.filter((b) => b.checked).map((b) => Number(b.dataset[key]));
  return { picked: ticked(review, 'pick'), security: ticked(security, 'pickSecurity'), conflict: conflict[0].checked, note: element('fix-note').value, html };
}
const request = () => simple({ findings: [big, small('one'), small('two')], security: [finding('sec', { severity: 'important' }), finding('other')] });
const asksFor = { findings: [{ title: 'two-title' }], securityFindings: [{ title: 'other-title' }], note: 'my-words', conflict: undefined };

test('after "Withdraw the fix request" the ticks and the text are those of the request', async () => {
  const card = request();
  const got = await withdrawn(card, asksFor);
  assert.deepEqual([got.picked, got.security, got.conflict, got.note], [[2], [1], false, 'my-words']);
  assert.match(got.html, /<details class="drop note-fold" data-key="note" open>/);
});

test('a point of the request that is no longer in the report is left out without an error', async () => {
  const card = request();
  const got = await withdrawn(card, asksFor, (c) => ({ ...c, report: { ...c.report, findings: [big] }, securityReport: { ...c.securityReport, findings: [finding('other')] } }));
  assert.deepEqual([got.picked, got.security, got.note], [[], [0], 'my-words']);
  assert.doesNotMatch(got.html, /role="alert"/);
});

test('a request you took back fills the form once: a later report has its own ticks', async () => {
  const card = request();
  await withdrawn(card, asksFor);
  const ticks = (html) => {
    const boxes = [...html.matchAll(/data-pick="(\d+)"/g)].map((m) => ({ dataset: { pick: m[1] }, checked: false }));
    applyDraft({ querySelectorAll: (s) => (s === '[data-pick]' ? boxes : []) });
    return boxes.filter((b) => b.checked).map((b) => Number(b.dataset.pick));
  };
  const later = { ...card, report: { ...card.report, findings: [...card.report.findings, finding('new', { severity: 'important' })] } };
  assert.deepEqual(ticks(draw(later)), [0, 3]);
  // Another ticket, and back: the request does not come over what the form holds by then.
  draw(simple());
  assert.deepEqual(ticks(draw(card)), [0]);
});

test('a question in the old form stands in the box, not in the fold', () => {
  const html = draw(simple({ findings: [finding('old', { severity: 'question' })] }));
  assert.deepEqual(titles(boxOf(html)), ['old-title']);
  assert.equal(foldOf(html, 'minor'), null);
});

test('the line of the fold says how many the reviewer would do now', () => {
  const now = { advice: { do: 'now', because: 'b' } };
  const line = (card) => /<span class="muted"> · not needed for a merge([^<]*)<\/span>/.exec(draw(card))[1];
  assert.equal(line(simple({ findings: [small('a', now), small('b')] })), ' · the reviewer would do 1 now');
  assert.equal(line(simple({ findings: [small('a', now)], security: [small('b', now)] })), ' · the reviewers would do 2 now');
  assert.equal(line(simple({ findings: [small('a')] })), '');
  assert.equal(line(simple({ findings: [small('a', { advice: undefined })] })), '');
  // A report about an older commit says nothing about what to do now.
  assert.equal(line(simple({ findings: [small('a', now)], over: { reportCurrent: false } })), '');
  assert.match(draw(simple({ findings: [small('a')] })), /<summary id="minor-summary">One minor finding</);
});

test('the verdict is one line: the sentence of the reviewer, or the conclusion of an older report, or what security says', () => {
  const lineOf = (card) => /<p class="verdict-line">([\s\S]*?)<\/p>/.exec(choice(draw(card)))[1];
  const text = (card) => lineOf(card).replace(/<[^>]*>/g, '');
  assert.equal(text(simple({ security: [] })), 'Would merge verdict-line-text');
  assert.match(lineOf(simple()), /^<span class="tag verdict-yes">Would merge<\/span> <span class="conclusion">verdict-line-text<\/span>$/);
  assert.doesNotMatch(choice(draw(simple())), /review-conclusion/);
  const long = 'A long conclusion. '.repeat(20).trim();
  assert.equal(text(simple({ report: { verdictLine: undefined, summary: long } })), `Would merge The reviewer’s conclusion: ${long}`);
  assert.equal(text(simple({ report: { verdictLine: undefined, wouldMerge: undefined, summary: 'c' } })), 'The reviewer’s conclusion: c');
  const red = [finding('r', { severity: 'important' })];
  assert.equal(text(simple({ security: red })), 'Would not merge yet Security: 1 important finding is still open. The reviewer would merge it.');
  assert.equal(text(simple({ security: red, report: { wouldMerge: false } })), 'Would not merge yet verdict-line-text Security: 1 important finding is still open.');
});

test('only minor, only security and nothing open each give the right block', () => {
  const only = draw(simple({ findings: [small('a')] }));
  assert.equal(boxOf(only), '');
  assert.ok(foldOf(only, 'minor'));
  assert.doesNotMatch(only, /Nothing to fix/);
  const secure = draw(simple({ security: [finding('sec', { severity: 'important' })] }));
  assert.deepEqual(titles(boxOf(secure)), ['sec-title']);
  assert.equal(foldOf(secure, 'minor'), null);
  assert.doesNotMatch(secure, /Nothing to fix/);
  const none = draw(simple());
  assert.match(choice(none), /<p>Nothing to fix\.<\/p>/);
  assert.equal(boxOf(none), '');
  assert.match(choice(none), /id="note-summary">Something else that should change\?<\/summary>[\s\S]*id="fix-note"[\s\S]*id="fix"[\s\S]*id="approve"/);
});

test('after "My review is done" that line stands above the buttons, and not once more under Details', () => {
  const card = simple({ over: { fix: { kind: 'reviewed', status: 'new', headSha: sha, requestedAt: at } } });
  const html = draw(card);
  const p = parts(html);
  assert.equal(count(html, 'You said your review is done'), 1);
  assert.ok(choice(html).indexOf('You said your review is done') < choice(html).indexOf('id="fix"'));
  assert.match(choice(html), /data-act="withdraw">Withdraw</);
  assert.doesNotMatch(p.details, /Your own review/);
});

test('the choice makes the text of a report safe, and no class is "why"', () => {
  const bad = (name) => `<img src=x onerror=${name}>`;
  const card = simple({ findings: [finding('a', { title: bad('title'), severity: 'important' }), small('m', { title: bad('minor') })], report: { verdictLine: bad('line'), summary: bad('sum') } });
  card.pr = { ...card.pr, mergeable: 'CONFLICTING', baseRefName: bad('base') };
  const html = draw(card);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(draw({ ...card, report: { ...card.report, verdictLine: undefined } }), /<img/);
  assert.doesNotMatch(html, /class="(?:[^"]* )?why(?: [^"]*)?"/);
});

// Lines of the panel that could be taken away unseen (the review of AB-83, AB-84 and AB-85).
const waitsOn = [{ state: 'OPEN', number: 3, ref: '#3', key: 'AB-3', name: 'first' }];

/** The panel of a card with the question before a merge open, as a click on "Approve and merge" leaves it. */
async function asking(card) {
  draw(card);
  globalThis.location = { hash: `#/demo/board/${card.id}` };
  hooks.render = () => {};
  await ticketClick({ target: { closest: (s) => (s === '[data-confirm]' ? {} : null) } });
  const html = draw(card);
  assert.match(html, /id="merge-now"/);
  return html;
}

test('during the question before a merge the open points are under Details, and the line about your review stays', async () => {
  const card = simple({ findings: [big], security: [small('sec')], over: { fix: { kind: 'reviewed', status: 'new', headSha: sha, requestedAt: at } } });
  const p = parts(await asking(card));
  assert.deepEqual(where(p, 'big-plain'), DETAILS);
  assert.deepEqual(where(p, 'sec-plain'), DETAILS);
  assert.deepEqual(where(p, 'You said your review is done'), HEAD);
});

test('a question answered just now stays at the choice and is not listed under Details too', () => {
  const card = full();
  Object.assign(justAnswered, { to: 'demo/prs/7', item: 'answered-title' });
  const p = parts(draw(card));
  Object.assign(justAnswered, { to: null, item: null });
  assert.deepEqual(where(p, 'answered-plain'), HEAD);
});

test('the choice says what the pull request waits on, and that the security report is older', () => {
  assert.match(choice(draw(simple({ findings: [big], over: { waitsOn } }))), /This pull request waits on [\s\S]*AB-3/);
  assert.match(choice(draw(simple({ security: [small('sec')], over: { securityCurrent: false } }))), /The security report is about an older commit/);
});

test('a fold without a key of its own is known by the one its page remembers it under, so the "N more" of a brief stays open', () => {
  const rest = { dataset: { foldId: 'home/returns-goal' } };
  assert.equal(foldKey(rest), 'home/returns-goal');
  assert.equal(foldKey({ dataset: { key: 'details' } }), 'details');
  assert.equal(startsOpen(new Map([[foldKey(rest), true]]), foldKey(rest), false), true);
});
