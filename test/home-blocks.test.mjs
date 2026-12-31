// Home of a project with tickets: its blocks in a fixed order, and who of the team has the turn. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocksHtml, teamHtml } from '../public/home-blocks.js';
import { specsHtml } from '../public/specs.js';

const folds = {};
globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, querySelector: () => null };
globalThis.localStorage = { getItem: () => JSON.stringify(folds), setItem() {} };
globalThis.location = { hash: '' };
globalThis.window = globalThis;
const { homeHtml } = await import('../public/home.js');

const R = { project: 'shop', view: 'home' };
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
let number = 0;
/** A ticket with the turn `who`, as the board gives it to the page. */
const card = (who, over = {}) => {
  number += 1;
  return { id: `${number}`, number, key: `SH-${number}`, name: `Ticket ${number}`, column: who === 'you' ? 'review' : 'building', turn: { who, line: 'being built', since: ago(number) }, waitsOn: [], together: [], sessions: [], epic: null, ...over };
};
const brief = (slug, name, status = 'approved') => ({ slug, name, status, body: '## What it is\n\n- A thing.\n', files: [], answers: [], approval: null });
const briefCard = (slug, name, turn) => ({ id: `brief-${slug}`, key: null, name, column: 'brief', turn, waitsOn: [], together: [] });
const epic = (items) => ({ number: 90, key: null, name: 'Ordering', body: 'A customer orders.', groups: [{ name: null, items: items.map((c) => ({ number: c.number, state: 'OPEN' })) }] });
const project = (over = {}) => ({ id: 'shop', name: 'Shop', repo: 'example/shop', cards: [], briefs: [], epics: [], plans: [], chats: [], choices: [], requests: [], problems: [], notices: [], docs: [], columns: [], reviewStats: { prs: [] }, readme: { path: 'README.md', url: 'https://github.com/example/shop/blob/main/README.md', body: '# Shop\n\nAn invented shop.\n\n## The story\n\nSam orders bread.\n' }, ...over });
const headings = (html) => [...html.matchAll(/<h2[^>]*>(?:<svg.*?<\/svg>)?([^<]*)/g)].map((m) => m[1].trim());
/** The rows of "With the team": the mark and the name of each. */
const rows = (html) => [...(html.split('<ul class="rows turns">')[1]?.split('</ul>\n')[0] ?? html.split('<ul class="rows turns">')[1] ?? '').matchAll(/<span class="tag (?:turn|later)">([^<]*)<\/span><div class="turn-what">(.*?)<\/div>/g)].map((m) => [m[1], m[2].replace(/<span class="muted">.*$/, '').replace(/<[^>]*>/g, '').trim()]);

test('the blocks come in their order, and the old ones are gone', () => {
  const coder = card('coder');
  const free = card(null, { column: 'ready', turn: { who: null, line: 'nobody has started it' } });
  const d = project({ cards: [coder, free], epics: [epic([coder, free])] });
  const html = homeHtml(d, R);
  assert.deepEqual(headings(html), ['Nothing is waiting for you', 'How far each epic is', 'With the team', 'Good to start next', 'How the work flows']);
  assert.doesNotMatch(html, /What it is<\/h2>|With the lead<\/h2>|In progress<\/h2>|How far each part|id="tale"/);
  assert.match(html, /Nobody has the turn on these yet\./);
  // The last line says where the story went.
  assert.match(html, /What Shop is, and its story, are under <a href="#\/shop\/specs">Context → Specs<\/a>\.<\/p><\/div>$/);
});

test('finished epics are counted as epics', () => {
  const done = card(null, { column: 'done', turn: { who: null } });
  const html = blocksHtml(project({ cards: [done], epics: [epic([done])] }), R, { waiting: '' });
  assert.match(html, /<p>Every epic is finished\.<\/p>/);
  assert.match(html, /<summary>1 finished epic<\/summary>/);
});

test('a block that stands alone on its line takes the whole line', () => {
  const free = card(null, { column: 'ready', turn: { who: null } });
  assert.match(blocksHtml(project({ cards: [free] }), R, { waiting: '' }), /<section class="t whole"><h2>Good to start next/);
  assert.match(blocksHtml(project({ cards: [card('coder')] }), R, { waiting: '' }), /<section class="t whole team">/);
  assert.match(blocksHtml(project({ cards: [card('coder'), free] }), R, { waiting: '' }), /<section class="t eight team">[^]*<section class="t four">/);
});

test('"With the team" has one row per card with a turn of the team, in the order of the roles, at most three per role', () => {
  number = 0;
  const cards = [card('lead'), card('security', { column: 'prereview' }), card('reviewer', { column: 'prereview' }), card('coder'), card('coder'), card('coder'), card('coder'), card('coder'), card('you'), card(null, { column: 'ready' })];
  const stock = brief('stock', 'Stock alerts');
  const gifts = brief('gifts', 'Gift wrapping', 'draft');
  const d = project({
    cards: [...cards, briefCard('stock', 'Stock alerts', { who: 'architect', line: 'Writing the plan', since: ago(5) }), briefCard('gifts', 'Gift wrapping', { who: 'designer', line: 'Drawing the screens', since: ago(5) })],
    briefs: [stock, gifts],
  });
  const html = teamHtml(d);
  assert.deepEqual(rows(html).map((r) => r[0]), ['With the designer', 'With the architect', 'With a coder', 'With a coder', 'With a coder', 'With the reviewer', 'With the security specialist', 'With the lead']);
  assert.deepEqual(rows(html)[0], ['With the designer', 'Brief Gift wrapping']);
  // The newest first, and what does not fit is counted; the number at the head counts all.
  assert.match(html, /and 2 more on the <a href="#\/shop\/board">board<\/a>/);
  assert.match(html, /With the team <span class="count">10<\/span>/);
  assert.match(html, /<a href="#\/shop\/home\/4"><span class="key">SH-4<\/span> Ticket 4<\/a><span class="muted">Being built\.<\/span><\/div><span class="muted turn-when">\d+ min ago/);
  // Card 9 is yours and card 10 is nobody's; cards 7 and 8 are the two oldest of the coders.
  assert.doesNotMatch(html, /SH-(7|8|9|10)</);
  assert.match(html, /Nothing here needs you\. What does, stands under “Waiting for you”\./);
});

test('a choice you answered stands there as "With the lead", with what you chose, and is never cut off', () => {
  const choice = { n: 1, item: 'Which day?', q: 'Which day?', options: [{ text: 'Friday' }], answer: { choice: 'Friday', own: '', at: ago(10) } };
  const answer = () => ({ to: 'shop/choices/1', scope: 'choice-1-', given: () => choice.answer, ago: () => '10 min ago', says: () => 'The lead gets it.' });
  const html = teamHtml(project({ cards: [card('lead'), card('lead'), card('lead')] }), { answered: [choice], answer });
  assert.deepEqual(rows(html).map((r) => r[0]), ['With the lead', 'With the lead', 'With the lead']);
  assert.match(html, /<li class="choice">.*Which day\?.*You chose “Friday”/s);
  assert.match(html, /and 1 more on the/);
});

test('with nothing for the team the block is not there', () => {
  assert.equal(teamHtml(project({ cards: [card('you'), card(null, { column: 'done' })] })), '');
});

test('when the sessions could not be read the block says so and names no role', () => {
  const stock = briefCard('stock', 'Stock alerts', { who: null, unknown: true });
  const d = project({ sessionsUnread: true, cards: [card('coder'), card('reviewer', { column: 'prereview' }), stock], briefs: [brief('stock', 'Stock alerts')] });
  const html = teamHtml(d);
  assert.match(html, /The board can’t see who is working\./);
  assert.deepEqual(rows(html).map((r) => r[0]), ['Not known', 'Not known', 'Not known']);
  assert.match(html, /In Building\./);
  assert.match(html, /In Pre-review: the pull request is open\./);
  assert.match(html, /Approved\. Its tickets are not written yet\./);
  // Also without a row it says it, and never that nobody is on it.
  assert.match(teamHtml(project({ sessionsUnread: true })), /can’t see who is working/);
  assert.match(blocksHtml(project({ sessionsUnread: true, cards: [card(null, { column: 'ready' })] }), R, { waiting: '' }), /Not known whether someone is on these\./);
});

test('a project without tickets gets the Home of a new project, unchanged', () => {
  const steps = [{ id: 'brief', short: 'Brief', now: 'the brief', text: 'Read it.', done: false, current: true }];
  const html = homeHtml(project({ steps, briefs: [brief('shop', 'Shop')] }), R);
  assert.match(html, /aria-label="Where the project is"/);
  assert.match(html, /What it is<\/h2>/);
  assert.match(html, /id="tale">The story<\/h2>.*Sam orders bread/s);
  assert.doesNotMatch(html, /How far each epic|With the team|Context → Specs/);
});

// The numbers about reviews stand on Team (AB-127). `status` keeps its line about them (test/review-stats.test.mjs).
test('Home has no block "Reviews"', () => {
  const reviewStats = { prs: [{ pr: 5, review: 1, security: null, total: 1, at: '2026-01-01T00:00:00Z' }], kinds: [] };
  assert.doesNotMatch(homeHtml(project({ reviewStats }), R), /home\/reviews|<summary>Reviews/);
});

test('Specs shows "What it is" from the README with the story folded, with and without a map', () => {
  const map = { text: '# Parts\n\n## Store\nKeeps things.\n- place: middle\n', url: 'https://github.com/example/shop/blob/main/docs/map.md', version: 'a' };
  for (const over of [{ map }, { map: null }]) {
    const html = specsHtml(project(over), { project: 'shop', view: 'specs' }, null, { ic: () => '', href: () => '#', say: (x) => x, folds: {} });
    assert.match(html, /<h2>What it is<\/h2><div class="md"><p>An invented shop\.<\/p><\/div><details class="rest" data-fold-id="specs\/story"><summary>The story<\/summary>.*Sam orders bread/s);
    const none = specsHtml(project({ ...over, readme: null }), { project: 'shop', view: 'specs' }, null, { ic: () => '', href: () => '#', say: (x) => x, folds: {} });
    assert.match(none, /Nothing says yet what this project is\. Ask the lead to write a README/);
  }
});

test('on a sensitive ticket a failed check or a stop says more than what the security review waits for', () => {
  const line = (turn, over = {}) => teamHtml(project({ cards: [card('coder', { column: 'prereview', securityReview: true, turn, ...over })] }));
  assert.match(line({ who: 'coder', line: 'a check fails' }), />A check fails\.</);
  assert.match(line({ who: 'reviewer', line: 'the reviewer has stopped' }), />The reviewer has stopped\.</);
  assert.match(line({ who: 'security', line: 'the security specialist has stopped' }, { reportCurrent: true }), />The security specialist has stopped\.</);
  assert.match(line({ who: 'security', line: 'waiting for the security report' }, { reportCurrent: true }), />Review is in, waiting for the security report\.</);
});

test('a brief that waits for your approval stays out of the block, also when nobody can tell who has the turn', () => {
  const ready = brief('gifts', 'Gift wrapping', 'draft');
  const d = project({ sessionsUnread: true, briefs: [ready], cards: [briefCard('gifts', 'Gift wrapping', { who: null, line: 'x', unknown: true })] });
  assert.doesNotMatch(teamHtml(d), /Gift wrapping/);
});

test('an epic that mostly lists other epics is a map, and has no row of its own', () => {
  const inner = epic([card('coder')]);
  const second = { ...epic([card('coder')]), number: 92, name: 'Paying' };
  const map = { number: 91, key: null, name: 'All of it', body: '', groups: [{ name: null, items: [inner, second, card('coder')].map((x) => ({ number: x.number, state: 'OPEN' })) }] };
  const html = blocksHtml(project({ epics: [inner, second, map] }), R, { waiting: '' });
  assert.doesNotMatch(html, /All of it/);
});
