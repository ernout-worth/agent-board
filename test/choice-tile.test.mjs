// A click on the tile of an answer to a question of a brief, and a click on its title, send the same answer; a click next to them sends nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { questions } from '../public/brief.js';
import { questionsHtml } from '../public/questions.js';

// The page file listens to elements when it loads; this test gives it empty ones.
const element = () => ({ addEventListener() {}, click() {}, focus() {}, value: '', textContent: '' });
globalThis.document = { getElementById: element };
const sent = [];
globalThis.fetch = async (url, init) => {
  sent.push([url, JSON.parse(init.body)]);
  return { ok: true, json: async () => ({ message: 'Asked for.' }) };
};
const { answerClick } = await import('../public/brief-view.js');

const items = questions('- Where does it run?\n  - Advies: Here.\n  - There.');
const answer = { to: 'demo/briefs/b', scope: '', given: () => null, ago: () => 'now', text: () => '', error: () => '', busy: false };
const html = questionsHtml(items, { inline: (t) => t, answer });
const QUESTION = 'Where does it run?';

// The page is not a browser here: a click is the chain of elements it went through, and `closest` answers for each selector the click code asks.
const qa = { dataset: { to: 'demo/briefs/b', q: QUESTION, key: 'k', scope: '' }, querySelector: () => null };
const QA = /^\.qa$/;
const choice = (text, over = {}) => ({ dataset: { answerChoice: text }, disabled: false, closest: (s) => (QA.test(s) ? qa : null), ...over });
const tile = (text, button = choice(text)) => ({ querySelector: (s) => (/data-answer-choice/.test(s) ? button : null) });
const click = (...chain) => ({
  target: { closest: (s) => chain.find(([match]) => match.test(s))?.[1] ?? null },
});
const CHOICE = /data-answer-choice/;
const TILE = /^li\.pick$/;
const LINK = /^a$/;
const settle = () => new Promise((resolve) => setImmediate(resolve));

async function press(e, text = '') {
  sent.length = 0;
  globalThis.getSelection = () => ({ toString: () => text });
  const handled = answerClick(e);
  await settle();
  return { handled, sent: [...sent] };
}

test('the markup has a tile around each answer, with the button inside it', () => {
  assert.match(html, /<li class="advised pick"><button type="button" class="opt quiet" data-answer-choice="Here\.">Here\.<\/button>/);
  assert.match(html, /<li class="pick"><button type="button" class="opt quiet" data-answer-choice="There\.">There\.<\/button><\/li>/);
});

test('a click on the tile and a click on the title send the same answer', async () => {
  const onTitle = await press(click([CHOICE, choice('There.')]));
  const onTile = await press(click([TILE, tile('There.')]));
  assert.equal(onTitle.sent.length, 1);
  assert.deepEqual(onTile.sent, onTitle.sent);
  assert.deepEqual(onTile.sent[0], ['/api/projects/demo/briefs/b/answer', { question: QUESTION, choice: 'There.' }]);
});

test('a click next to the tiles, on a link in a tile, or at the end of selecting text sends nothing', async () => {
  const next = await press(click());
  assert.deepEqual([next.handled, next.sent], [false, []]);
  const onLink = await press(click([LINK, {}], [TILE, tile('There.')]));
  assert.deepEqual([onLink.handled, onLink.sent], [false, []]);
  const selecting = await press(click([TILE, tile('There.')]), 'some selected words');
  assert.deepEqual([selecting.handled, selecting.sent], [false, []]);
});

test('a tile whose button is off sends nothing, and a click on it is still taken', async () => {
  const r = await press(click([TILE, tile('There.', choice('There.', { disabled: true }))]));
  assert.deepEqual([r.handled, r.sent], [true, []]);
});
