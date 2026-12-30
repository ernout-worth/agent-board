// The tab Prototype as the page draws it. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prototypeHtml } from '../public/prototype.js';
import { tabsOf } from '../public/tabs.js';

const r = { project: 'shop', view: 'prototype', item: null };
const story = (id, more = {}) => ({ id, title: `Story ${id}`, does: ['You add products.'], where: 'Orders → New', files: ['prototype/a.html'], part: 'Shop', state: 'todo', tickets: [], seen: null, missing: null, ...more });
const view = (more = {}) => ({
  folder: 'prototype', dir: 'C:/Invented/shop', there: true, unread: false, note: null, commit: '0123456789'.padEnd(40, 'a'), createdAt: '2026-12-16T10:00:00Z',
  start: { steps: [{ text: 'Install it.', command: 'cd prototype && npm install' }, { text: 'Sign in.', command: null }], port: 4400, note: '' },
  unseen: 'The mail was not seen.',
  epics: [{ name: 'Orders', about: 'Taking orders.', built: 1, total: 2, stories: [story('P1', { state: 'built', seen: 'src/orders' }), story('P2', { state: 'board', tickets: [{ number: 7, key: 'SH-7', name: 'Show the total', url: 'https://example.test/7', open: true }], missing: 'The total.' })] }],
  gone: [story('P3')], built: 1, total: 2, ...more,
});
const draw = (v, more = {}, folds) => prototypeHtml({ id: 'shop', name: 'Shop', code: 'SH', cards: [], prototypeView: v, ...more }, r, folds);

test('the tab is there only for a project with a prototype', () => {
  const names = (d) => tabsOf(d).map((t) => t.name);
  assert.ok(!names({ designs: [1] }).includes('Prototype'));
  assert.deepEqual(names({ prototype: 'prototype', designs: [1] }).slice(-2), ['Designs', 'Prototype']);
});

test('the screen starts with its title and how you work with a prototype', () => {
  const html = draw(view());
  assert.match(html, /<h1>Prototype<\/h1>/);
  assert.match(html, /Work on the prototype without pull requests, tests or rules, so you can try things fast\. Happy with it\? Bring it over to your product\. From there the team’s normal steps apply: tickets, tests and a review\./);
});

test('it says how many stories are built, on which commit and day they were written', () => {
  const html = draw(view());
  assert.match(html, /1 of 2 stories built/);
  assert.match(html, /Stories written 16 Dec 2026 on commit <code>0123456<\/code>\./);
  assert.match(draw(view({ commit: null })), /Stories written 16 Dec 2026\./);
});

test('the steps to start it: a command is shown in full and copied as it is shown, a step without one has no button', () => {
  const command = 'echo "a" < b.txt && say \'x\'';
  const html = draw(view({ start: { steps: [{ text: 'Run it.', command }, { text: 'Look.', command: null }], port: null, note: '' } }));
  const escaped = 'echo &quot;a&quot; &lt; b.txt &amp;&amp; say &#39;x&#39;';
  assert.ok(html.includes(`<pre><code>${escaped}</code></pre>`));
  assert.ok(html.includes(`data-copy="${escaped}"`));
  assert.equal(html.match(/data-copy=/g).length, 1);
  assert.match(html, /Paste these in the folder of the project: <code>C:\/Invented\/shop<\/code>/);
});

test('an epic is a block that opens, with its name, sentence and count', () => {
  const html = draw(view());
  assert.match(html, /data-fold-id="prototype\/epic:Orders"><summary><strong>Orders<\/strong> <span class="muted">1 of 2 built<\/span><\/summary><p>Taking orders\.<\/p>/);
  assert.match(draw(view(), {}, { 'prototype/epic:Orders': true }), /data-fold-id="prototype\/epic:Orders" open>/);
});

test('a story has its number, title and state, and opens to everything about it', () => {
  const html = draw(view(), { cards: [{ id: 'card-7', number: 7 }] }, { 'prototype/P2': true });
  assert.match(html, /data-fold-id="prototype\/P2" open><summary><span class="ref">P2<\/span> <span class="name">Story P2<\/span> <span class="tag making">On the board<\/span>/);
  for (const part of ['<li>You add products.</li>', 'Where you find it: Orders → New', '<code>prototype/a.html</code>', '<span class="tag part">Shop</span>', 'Still missing: The total.', '<a href="#/shop/prototype/card-7"><span class="key">SH-7</span> Show the total</a> <span class="muted">open</span>', 'The architect saw it in the product: src/orders']) assert.ok(html.includes(part), part);
  // A ticket the board has no card of goes to GitHub.
  assert.ok(draw(view()).includes('<a href="https://example.test/7" target="_blank" rel="noopener noreferrer">'));
});

test('what is no longer in the prototype is folded, and what the architect could not see is said', () => {
  const html = draw(view());
  assert.match(html, /data-fold-id="prototype\/gone"><summary>No longer in the prototype<\/summary>/);
  assert.match(html, /<h2>What the architect could not see<\/h2><p>The mail was not seen\.<\/p>/);
  assert.doesNotMatch(draw(view({ gone: [], unseen: '' })), /No longer in|could not see/);
});

test('without stories it says who writes them, with the line to ask for it', () => {
  const html = draw(view({ epics: null }));
  assert.match(html, /There are no stories yet\. The architect writes them\./);
  assert.match(html, /data-copy="\/team SH write the stories of the prototype"/);
});

test('a version that is not right, a folder that is not there and GitHub that was not read are each said', () => {
  assert.match(draw(view({ note: '3.json is not right, so these are the stories of 2.json.' })), /3\.json is not right, so these are the stories of 2\.json\./);
  assert.match(draw(view({ there: false })), /The folder of the prototype, “prototype”, is not on this computer\./);
  // No version at all is right: the note alone, not that there are none.
  const broken = draw(view({ epics: null, note: 'No version of the stories is right.' }));
  assert.match(broken, /No version of the stories is right\./);
  assert.doesNotMatch(broken, /There are no stories yet/);
});

test('without GitHub the tab shows no count and no "Not brought over"', () => {
  const unread = view({ unread: true, built: null, epics: [{ name: 'Orders', about: 'x', built: null, total: 1, stories: [story('P1', { state: null })] }], gone: [] });
  const html = draw(unread);
  assert.match(html, /The board could not read GitHub, so it does not know what is built\./);
  assert.match(html, /<span class="tag later">Not known<\/span>/);
  assert.doesNotMatch(html, /stories built|of 1 built|null|Not brought over/);
});

test('text from the stories is shown as text, never as HTML', () => {
  const bad = '<img src=x onerror=alert(1)>';
  const html = draw(view({
    unseen: bad, note: bad,
    start: { steps: [{ text: bad, command: bad }], port: null, note: bad },
    epics: [{ name: bad, about: bad, built: 0, total: 1, stories: [story(bad, { title: bad, does: [bad], where: bad, files: [bad], part: bad, missing: bad, seen: bad, tickets: [{ number: 1, key: null, name: bad, url: bad, open: false }] })] }],
    gone: [],
  }));
  assert.ok(!html.includes('<img'));
});

test('before the server has said anything, it says it is reading', () => {
  assert.match(draw(undefined), /Reading the stories…/);
});
