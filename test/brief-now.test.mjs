// The line "Now" of a brief: one list of rules, the first that fits. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nowHtml, nowOf, nowRowHtml } from '../public/brief-now.js';

globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, querySelector: () => null };
globalThis.localStorage = { getItem: () => '{}', setItem() {} };
globalThis.location = { hash: '' };
globalThis.window = globalThis;
const { answerClick, briefHtml } = await import('../public/brief-view.js');
const { homeHtml } = await import('../public/home.js');

const since = new Date(Date.now() - 5 * 60_000).toISOString();
const ASKED = '\n\n## Open questions\n\n- Who pays for sending it back? Advies: the customer.\n- How long may it take? Advies: 30 days.';
const brief = (over = {}) => ({ slug: 'returns', name: 'Returns', status: 'draft', epic: null, body: '## What it is\n\n- A customer can send something back.', files: [], answers: [], approval: null, ...over });
const asked = (over = {}) => brief({ body: `## What it is\n\n- A thing.${ASKED}`, ...over });
const approved = (over = {}) => brief({ status: 'approved', epic: 9, ...over });
const ticket = (n, column, over = {}) => ({ id: `${n}`, number: n, key: `SH-${n}`, name: `Ticket ${n}`, column, epic: 9, waitsOn: [], together: [], sessions: [], turn: { who: column === 'review' ? 'you' : null }, ...over });
const briefCard = (turn) => ({ id: 'brief-returns', key: null, name: 'Returns', column: 'brief', turn, waitsOn: [], together: [] });
const project = (over = {}) => ({ id: 'shop', name: 'Shop', repo: 'example/shop', cards: [], briefs: [], epics: [], plans: [], chats: [], choices: [], requests: [], problems: [], notices: [], docs: [], columns: [], reviewStats: { prs: [] }, readme: null, ...over });
const turn = (who, line) => ({ who, line, since });

test('questions you have not answered come first, with their number', () => {
  const now = nowOf(asked(), project());
  assert.deepEqual([now.mark, now.text, now.short, now.questions], ['you', 'Your turn: 2 questions about the brief.', 'Your turn: 2 questions', 2]);
  // An answer on its way is not waiting for you any more.
  const one = nowOf(asked({ answers: [{ question: '**x**' }, { question: 'Who pays for sending it back? Advies: the customer.' }] }), project());
  assert.equal(one.questions, 1);
});

test('tickets of its plan in "Your review" wait for you, with their keys', () => {
  const d = project({ cards: [ticket(1, 'review'), ticket(2, 'done'), ticket(3, 'building'), ticket(4, 'review', { epic: 8 })] });
  const now = nowOf(approved(), d);
  assert.deepEqual([now.mark, now.text, now.short], ['you', 'Your turn: 1 ticket of its plan waits for your review.', 'Your turn: 1 ticket to review']);
  assert.match(nowHtml(approved(), d), /<a href="#\/shop\/home\/1">SH-1<\/a> <span class="muted">· 1 of 3 tickets done<\/span>/);
});

test('questions and tickets to review are one line that names both', () => {
  const now = nowOf(asked({ epic: 9 }), project({ cards: [ticket(1, 'review'), ticket(2, 'review')] }));
  assert.equal(now.text, 'Your turn: 2 questions about the brief, and 2 tickets of its plan wait for your review.');
  assert.equal(now.short, 'Your turn: 2 questions and 2 tickets to review');
});

test('a brief that is ready waits for your approval', () => {
  const now = nowOf(brief(), project({ cards: [briefCard(turn('you', 'ready for your approval'))] }));
  assert.deepEqual([now.mark, now.short], ['you', 'Your turn: approve it']);
});

test('with the designer, the architect or the lead, with the line and the time of the card', () => {
  for (const who of ['designer', 'architect', 'lead']) {
    const d = project({ cards: [briefCard(turn(who, 'Writing the tickets'))] });
    assert.deepEqual([nowOf(brief(), d).mark, nowOf(brief(), d).text], ['team', `With the ${who}: writing the tickets.`]);
    assert.match(nowHtml(brief(), d), /is-team"><span class="lbl">Now<\/span><span><strong>With the .*<\/strong> <span class="muted">· 5 min/);
  }
});

test('nothing waits for you: how many tickets are done and how many are being made', () => {
  const d = project({ cards: [ticket(1, 'done'), ticket(2, 'building'), ticket(3, 'prereview'), ticket(4, 'ready'), ticket(5, 'done', { dropped: true })] });
  const now = nowOf(approved(), d);
  assert.deepEqual([now.mark, now.text, now.short], ['none', 'Nothing waits for you. 1 of 4 tickets of its plan are done, 2 being made.', 'Nothing waits for you · 1 of 4 tickets done']);
});

test('finished when every ticket of its plan is done', () => {
  const now = nowOf(approved(), project({ cards: [ticket(1, 'done'), ticket(2, 'done')] }));
  assert.deepEqual([now.text, now.short], ['Finished: all 2 tickets of its plan are done.', 'Finished']);
});

test('without an epic and without a card nothing waits, and no numbers are made up', () => {
  const now = nowOf(approved({ epic: null }), project({ cards: [ticket(1, 'review', { epic: null })] }));
  assert.deepEqual([now.text, now.short], ['Nothing waits for you.', 'Nothing waits for you']);
});

test('what the board could not read is never "nothing"', () => {
  const unknown = nowOf(approved({ epic: null }), project({ cards: [briefCard({ who: null, line: 'x', unknown: true })] }));
  assert.equal(unknown.short, 'Not known who is on it');
  const unread = nowOf(approved(), project({ problems: ['GitHub did not answer.'] }));
  assert.doesNotMatch(unread.text, /Nothing waits/);
});

test('an opened brief starts with "Now", and its questions stand under their own heading', () => {
  const html = briefHtml(asked(), project(), 'panel-');
  assert.match(html, /^<div class="brief"><p class="brief-now is-you"><span class="lbl">Now<\/span><span><strong>Your turn: 2 questions about the brief\.<\/strong> <button type="button" class="linklike" data-brief-goto="panel-open-returns">To the questions<\/button>/);
  assert.match(html, /<h2 id="panel-open-returns" tabindex="-1">(<svg.*?<\/svg>)?Questions about this brief <span class="count">2<\/span><\/h2>/);
});

test('with no question, the block says that it is only about the text of the brief', () => {
  const html = briefHtml(approved(), project({ cards: [ticket(1, 'review')] }));
  assert.match(html, /Questions about this brief <span class="count">0<\/span><\/h2><p class="none">None open\. This is only about the text of the brief\. What waits for you about its plan stands at the top\.<\/p>/);
  assert.doesNotMatch(html, /data-brief-goto/);
});

test('the folded row of a brief and of its plan on Home says the same as the opened brief', () => {
  const b = asked({ epic: 9 });
  const d = project({ cards: [ticket(1, 'review')], briefs: [b], plans: [{ slug: 'returns', body: '# Plan', tickets: 1, outcomes: [] }] });
  const html = homeHtml(d, { project: 'shop', view: 'home' });
  const row = nowRowHtml(b, d);
  assert.match(row, /<span class="tag waits brief-row-now">Your turn: 2 questions and 1 ticket to review<\/span>/);
  assert.equal(html.split(row).length - 1, 2);
});

test('"To the questions" gives the heading of its own brief the keyboard', () => {
  const asked = [];
  const heading = { focus: () => asked.push('focus'), scrollIntoView: () => asked.push('scroll') };
  const real = document.getElementById;
  document.getElementById = (id) => (id === 'panel-open-returns' ? heading : real(id));
  const button = { dataset: { briefGoto: 'panel-open-returns' } };
  assert.equal(answerClick({ target: { closest: (s) => (s === '[data-brief-goto]' ? button : null) } }), true);
  document.getElementById = real;
  assert.deepEqual(asked, ['focus', 'scroll']);
});

test('a review that is better merged later does not wait for you in the line "Now"', () => {
  const later = ticket(1, 'review', { advisedWait: { ref: 'SH-2', reason: 'First that one.' } });
  assert.equal(nowOf(approved(), project({ cards: [later, ticket(2, 'building')] })).mark, 'none');
});

test('the numbers are those of the tickets the epic lists, as "How far each epic is" counts them', () => {
  const listed = (...numbers) => ({ number: 9, name: 'E', body: '', groups: [{ name: null, items: numbers.map((number) => ({ number, state: 'OPEN' })) }] });
  // A card belongs to one epic only, so a ticket this epic lists too says another.
  const other = ticket(1, 'done', { epic: 8 });
  assert.equal(nowOf(approved(), project({ cards: [other], epics: [listed(1)] })).text, 'Finished: all 1 ticket of its plan is done.');
  const closed = { number: 9, name: 'E', body: '', groups: [{ name: null, items: [{ number: 1, state: 'OPEN' }, { number: 7, state: 'CLOSED' }] }] };
  const d = project({ cards: [ticket(1, 'review', { advisedWait: { ref: 'SH-2', reason: 'x' } })], epics: [closed] });
  assert.equal(nowOf(approved(), d).text, 'Nothing waits for you. 1 of 2 tickets of its plan are done, 1 being made.');
});

test('the Home of a new project keeps the heading "Still open"', () => {
  const d = project({ briefs: [brief({ slug: 'shop' })], steps: [{ id: 'brief', now: 'the brief', short: 'Brief', text: 'Write it.', current: true }] });
  const html = homeHtml(d, { project: 'shop', view: 'home' });
  assert.match(html, /Still open<\/h2>/);
  assert.doesNotMatch(html, /Questions about this brief/);
});
