// The row under "Waiting for you" of a prototype that changed what is built (AB-119). Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedStoriesOf, waitingOf } from '../public/decision.js';
import { waitListHtml } from '../public/waiting.js';
import { openFolds } from '../public/shared.js';
import { waitingPart } from '../src/overview.mjs';

const story = (id, more = {}) => ({ id, title: `Story ${id}`, state: 'built', ...more });
const data = (stories, gone = []) => ({ id: 'shop', name: 'Shop', cards: [], briefs: [], chats: [], choices: [], problems: [], prototypeView: { epics: [{ name: 'Delivery days', stories }], gone } });
const change = { change: { lines: [] } };
const listed = (d) => waitListHtml(d, waitingOf(d), { max: 0 });

test('one row per project with the built stories to choose about, on Home and on the overview', () => {
  const d = data([story('P1', change), story('P2', change), story('P3')]);
  assert.deepEqual(waitingOf(d).map((x) => Object.keys(x)), [['prototype']]);
  const html = listed(d);
  assert.match(html, /Prototype: 2 built stories changed<\/a><span class="muted">Story P1, Story P2\. Choose whether the product changes too\./);
  assert.match(html, /tag waits/);
  assert.match(html, /href="#[^"]*shop[^"]*prototype" data-want-spot="pt-story-P1"/);
  const part = waitingPart(d);
  assert.deepEqual(part.prototypeChanged, changedStoriesOf(d));
  assert.equal(listed(part), html);
});

test('no row without an open change, also not for a story on the board or one that was kept', () => {
  const d = data([story('P1', { state: 'board', outdated: true }), story('P2', { keptAt: 'then' }), story('P3', { changing: { n: 1 } })], [story('P4', { gone: true })]);
  assert.deepEqual(waitingOf(d), []);
  assert.deepEqual(waitingPart(d).prototypeChanged, []);
  assert.deepEqual(changedStoriesOf({ prototypeView: null }), []);
});

test('a story gone from the prototype asks whether it goes out of the product', () => {
  const gone = story('P4', { gone: true, ...change });
  assert.match(listed(data([], [gone])), /1 built story changed[^]*Choose whether it goes out of the product too\./);
  assert.match(listed(data([], [gone, { ...gone, id: 'P5' }])), /whether they go out of the product too/);
  assert.match(listed(data([story('P1', change)], [gone])), /what the product does with them/);
});

test('the link of the row opens the epic and the story when you arrive', (t) => {
  const kept = new Map();
  const had = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  t.after(() => { globalThis.localStorage = had; });
  const html = listed(data([story('P1', change)], [story('P4', { gone: true, ...change })]));
  const folds = /data-open-folds="([^"]*)"/.exec(html)[1].replaceAll('&quot;', '"');
  const link = { dataset: { openProject: 'shop', openFolds: folds } };
  assert.equal(openFolds({ target: { closest: () => link } }), 'shop');
  assert.deepEqual(JSON.parse(kept.get('lanes:shop')), { 'prototype/epic:Delivery days': true, 'prototype/P1': true, 'prototype/gone': true, 'prototype/P4': true });
  assert.equal(openFolds({ target: { closest: () => null } }), null);
});

test('a title is text of someone else: the row shows it as text', () => {
  const html = listed(data([story('P1', { ...change, title: '<img src=x>' })]));
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x&gt;/);
});
