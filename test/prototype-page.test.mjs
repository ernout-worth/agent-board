// The tab Prototype as the page draws it. Everything here is invented.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { OPEN_UP_TO, prototypeHtml, prototypeLineHtml } from '../public/prototype.js';
import { tabsOf } from '../public/tabs.js';
import { prototypeView } from '../src/prototype.mjs';
import { demoProject } from './demo.mjs';

const r = { project: 'shop', view: 'prototype', item: null };
const story = (id, more = {}) => ({ id, title: `Story ${id}`, does: ['You add products.'], where: 'Orders → New', files: ['prototype/a.html'], part: 'Shop', state: 'todo', tickets: [], seen: null, missing: null, ...more });
const ticket = (number) => ({ number, key: `SH-${number}`, name: 'Show the total', url: `https://example.test/${number}`, open: true });
const epic = (name, stories) => ({ name, about: `About ${name}.`, stories, built: stories.filter((s) => s.state === 'built').length, total: stories.length });
const view = (more = {}) => ({
  folder: 'prototype', dir: 'C:/Invented/shop', there: true, unread: false, asOf: null, version: 3, note: null, commit: '0123456789'.padEnd(40, 'a'), createdAt: '2026-12-16T10:00:00Z',
  start: { steps: [{ text: 'Install it.', command: 'cd prototype && npm install' }, { text: 'Sign in.', command: null }], port: 4400, note: '' },
  unseen: 'The mail was not seen.',
  epics: [
    epic('Orders', [story('P1', { state: 'built', seen: 'src/orders' }), story('P2', { state: 'board', tickets: [ticket(7), ticket(8)] })]),
    epic('Stock', [story('P4', { missing: 'The total.', part: 'Office' })]),
  ],
  gone: [story('P3', { state: 'built' })], built: 1, total: 3, ...more,
});
const project = (v, more = {}) => ({ id: 'shop', name: 'Shop', code: 'SH', cards: [], prototypeView: v, ...more });
const draw = (v, more, opts) => prototypeHtml(project(v, more), r, opts);
const MAP = { map: { text: '# Parts\n\n## All\nAll of it.\n- place: middle\n\n## Shop\nSells.\n- place: in All, module\n\n## Office\nWorks.\n- place: in All, module\n' } };

test('the tab is there only for a project with a prototype', () => {
  const names = (d) => tabsOf(d).map((t) => t.name);
  assert.ok(!names({ designs: [1] }).includes('Prototype'));
  assert.deepEqual(names({ prototype: 'prototype', designs: [1] }).slice(-3), ['Designs', 'Prototype', 'Team']);
});

test('the screen starts with its title and how working with a prototype goes', () => {
  const html = draw(view());
  assert.match(html, /<h1>Prototype<\/h1><p>What the prototype of Shop can do, story by story, and which stories are built in the product\.<\/p><\/header>/);
  assert.match(html, /You try things fast: no pull requests, no tests, no rules\.[^]*Happy with it\?[^]*It is built again by the rules of the project: a plan you approve, tickets, tests and a review\./);
  assert.doesNotMatch(html, /Tick |type="checkbox"/);
});

test('it says how far it is in percent, in words and as a bar, and on which commit and day the stories were written', () => {
  const html = draw(view());
  assert.match(html, /<span class="num">33%<\/span><strong>1 of 3 stories built<\/strong><span class="muted">1 on the board, 1 not brought over<\/span>/);
  assert.match(html, /<i class="b-done" style="flex:1"><\/i><i class="b-busy" style="flex:1"><\/i><i class="b-todo" style="flex:1"><\/i>/);
  assert.match(html, /The architect wrote them on 16 Dec 2026, from commit <code>0123456<\/code>\./);
  assert.match(draw(view({ commit: null })), /The architect wrote them on 16 Dec 2026\./);
  assert.doesNotMatch(html, /As it was/);
  assert.match(draw(view({ asOf: Date.now() - 3 * 3_600_000 })), /1 of 3 stories built[^]*<p class="muted">As it was 3 h ago, when the board last read GitHub\.<\/p>/);
});

test('how you open it: a command is shown in full and copied as it is shown, a step without one has no button', () => {
  const command = 'echo "a" < b.txt && say \'x\'';
  const html = draw(view({ start: { steps: [{ text: 'Run it.', command }, { text: 'Look.', command: null }], port: null, note: '' } }));
  const escaped = 'echo &quot;a&quot; &lt; b.txt &amp;&amp; say &#39;x&#39;';
  assert.ok(html.includes(`<pre><code>${escaped}</code></pre>`));
  assert.ok(html.includes(`data-copy="${escaped}"`));
  assert.equal(html.match(/data-copy=/g).length, 1);
  assert.match(html, /You start it yourself\. Paste each line in a terminal, in the folder <code>C:\/Invented\/shop<\/code>\./);
  assert.doesNotMatch(html, /localhost|link to open it/);
});

test('when something runs on the port there is a link with what it does not say, and how you start it is folded', () => {
  const html = draw(view({ running: 4400 }));
  assert.match(html, /<h2>Open the prototype<\/h2><p><a class="button" id="pt-open" href="http:\/\/localhost:4400" target="_blank" rel="noopener noreferrer">Open localhost:4400 <span aria-hidden="true">↗<\/span><\/a><\/p><p class="muted small">Something runs on that port\. The board can’t see whether it is this prototype\.<\/p><details data-fold-id="prototype\/start"><summary>How you start it<\/summary><p class="small">You start it yourself\./);
  assert.match(html, /cd prototype &amp;&amp; npm install[^]*Sign in\.<\/span><\/li><\/ol><\/details><\/section>/);
  assert.doesNotMatch(html, /a link to open it stands here/);
  assert.match(draw(view({ running: 4400 }), {}, { folds: { 'prototype/start': true } }), /<details data-fold-id="prototype\/start" open>/);
});

test('without it there is no link, only how you start it, and nothing says that it is off', () => {
  const html = draw(view());
  assert.match(html, /<h2>Open the prototype<\/h2><p class="small">You start it yourself\.[^]*<\/ol><p class="muted small">Once it runs, a link to open it stands here\.<\/p><\/section>/);
  assert.doesNotMatch(html, /localhost|<summary>How you start it|not running|is off/);
});

test('an epic says how far it is, and with few stories it starts open', () => {
  const html = draw(view());
  assert.match(html, /<details data-fold-id="prototype\/epic:Orders" open><summary><h2>Orders<\/h2> <span class="muted">About Orders\.<\/span><\/summary><\/details>/);
  assert.match(html, /1 of 2 built, 1 on the board/);
  assert.match(html, /0 of 1 built</);
  assert.match(draw(view(), {}, { folds: { 'prototype/epic:Orders': false } }), /data-fold-id="prototype\/epic:Orders"><summary>/);
});

test('with very many stories every epic starts closed, unless it was opened', () => {
  const many = view({ total: OPEN_UP_TO + 1 });
  assert.doesNotMatch(draw(many), /<details data-fold-id="prototype\/epic:[^"]*" open>/);
  assert.match(draw(many, {}, { folds: { 'prototype/epic:Orders': true } }), /data-fold-id="prototype\/epic:Orders" open>/);
});

test('a story has its number, title and state, and opens to everything about it', () => {
  const html = draw(view(), { cards: [{ id: 'card-7', number: 7, column: 'building' }], columns: [{ id: 'building', title: 'Building' }] }, { folds: { 'prototype/P2': true } });
  assert.match(html, /data-fold-id="prototype\/P2" open><summary><span class="ref">P2<\/span><span><span class="name">Story P2<\/span><\/span><span class="pt-end"><span class="ref">SH-7, SH-8<\/span><span class="tag making">On the board<\/span>/);
  for (const part of ['<li>You add products.</li>', '<p class="path">Orders → New</p>', '1 file', '<code>prototype/a.html</code>', '<span class="tag part">Shop</span>', 'Built when both tickets are done.', 'Still missing: The total.', '<a href="#/shop/prototype/card-7"><span class="key">SH-7</span> Show the total</a> <span class="tag state-building">Building</span>', 'The architect saw it in the product: src/orders', 'The product has a piece of this already']) assert.ok(html.includes(part), part);
  // A ticket the board has no card of goes to GitHub.
  assert.ok(draw(view()).includes('<a href="https://example.test/7" target="_blank" rel="noopener noreferrer">'));
});

test('the buttons count the stories and narrow the list; what is left is open and that is not remembered', () => {
  const all = draw(view());
  for (const [name, n] of [['All', 3], ['Not brought over', 1], ['On the board', 1], ['Built', 1]]) assert.match(all, new RegExp(`>${name} <span class="count">${n}</span>`));
  const html = draw(view(), {}, { show: 'board', folds: { 'prototype/epic:Orders': false } });
  assert.match(html, /data-story-show="board" aria-pressed="true"/);
  assert.match(html, /<details data-filter-fold="prototype\/epic:Orders" open>/);
  assert.match(html, />P2</);
  assert.doesNotMatch(html, />P1<|>P4<|>Stock<|No longer in the prototype/);
});

test('the filter Part narrows the list and the counts on the buttons, for a project with modules', () => {
  assert.doesNotMatch(draw(view()), /id="part-filter"/);
  const html = draw(view(), MAP, { part: 'm:Office' });
  assert.match(html, /<option value="m:Office" selected>/);
  assert.match(html, />All <span class="count">1</);
  assert.match(html, />P4</);
  assert.doesNotMatch(html, />P1<|>Orders</);
  // What the part has no story of says so, with the way back.
  assert.match(draw(view(), MAP, { part: 'm:Office', show: 'built' }), /No story is like this\. <button type="button" class="quiet" data-story-show="all" data-part-show="" data-then="story-show-all">/);
});

test('what is no longer in the prototype stands last, folded, and says when the product still does it', () => {
  const html = draw(view());
  assert.match(html, /data-fold-id="prototype\/gone"><summary><strong>No longer in the prototype<\/strong> <span class="count">1<\/span>/);
  assert.match(html, /<span class="sub">The product still does it<\/span>/);
  const since = (state) => draw(view({ gone: [story('P3', { state, since: '2026-12-14T10:00:00Z' })] }));
  assert.match(since('todo'), /<span class="sub">The architect no longer found it on 14 Dec 2026<\/span>/);
  assert.match(since('built'), /on 14 Dec 2026\. The product still does it</);
  assert.doesNotMatch(draw(view({ gone: [] })), /No longer in the prototype/);
  // An epic with nothing left in it is not drawn.
  assert.doesNotMatch(draw(view({ epics: [epic('Empty', []), epic('Stock', [story('P4')])] })), />Empty</);
  assert.match(html, /<strong>What the architect couldn’t see:<\/strong> The mail was not seen\./);
  assert.doesNotMatch(draw(view({ unseen: '' })), /couldn’t see/);
});

test('without stories it says who writes them, with the line to ask for it', () => {
  const html = draw(view({ epics: null }));
  assert.match(html, /<strong>No stories yet<\/strong>/);
  assert.match(html, /data-copy="\/team SH write the stories of the prototype"/);
});

test('a version that is not right is said, with the version you see', () => {
  const html = draw(view({ note: '4.json is not right, so these are the stories of 3.json.' }));
  assert.match(html, /The newest version of the stories can’t be read\.<\/strong> 4\.json is not right[^]*This is version 3\./);
  // No version at all is right: the note alone, not that there are none.
  const none = draw(view({ epics: null, note: 'No version of the stories is right.' }));
  assert.match(none, /No version of the stories is right\./);
  assert.doesNotMatch(none, /No stories yet/);
});

test('when the folder of the prototype is not there, the stories stay and how you start it goes', () => {
  const html = draw(view({ there: false }));
  assert.match(html, /The folder of the prototype is not there\.<\/strong> The board looks for <code>prototype\/<\/code> in the folder of Shop/);
  assert.match(html, />P1</);
  assert.doesNotMatch(html, /Open the prototype|data-copy|data-pt-jump/);
  assert.match(draw(view()), /data-pt-jump>How you open it</);
});

test('without GitHub the tab shows no number, no state and no "Not brought over"', () => {
  const unread = view({ unread: true, built: null, epics: [{ name: 'Orders', about: 'x', built: null, total: 1, stories: [story('P1', { state: null })] }], gone: [] });
  const html = draw(unread, {}, { show: 'built' });
  assert.match(html, /The board could not read GitHub\.<\/strong> So it doesn’t know which stories are built, and gives no number\./);
  assert.match(html, /<span class="tag later">Not known<\/span>/);
  assert.match(html, /How far: not known/);
  assert.match(html, /Not known: the board could not read the tickets\./);
  // With nothing to show, "Show all stories" sends the keyboard to the filter Part: the buttons are not there.
  assert.match(draw(unread, MAP, { part: 'm:Office' }), /data-then="part-filter">Show all stories/);
  assert.match(html, />P1</);
  assert.doesNotMatch(html, /stories built<|of 1 built|null|Not brought over|data-story-show|class="num"/);
});

test('text from the stories is shown as text, never as HTML', () => {
  const bad = '<img src=x onerror=alert(1)>';
  const html = draw(view({
    unseen: bad, note: bad,
    start: { steps: [{ text: bad, command: bad }], port: null, note: bad },
    epics: [epic(bad, [story(bad, { title: bad, does: [bad], where: bad, files: [bad], part: bad, missing: bad, seen: bad, tickets: [{ number: 1, key: null, name: bad, url: bad, open: false }] })])],
    gone: [],
  }));
  assert.ok(!html.includes('<img'));
});

test('before the server has said anything, it says it is reading', () => {
  assert.match(draw(undefined), /Reading the stories…/);
});

test('a built story without a ticket and without a place says that the architect did not say where', () => {
  const html = draw(view({ epics: [epic('Orders', [story('P1', { state: 'built' })])], gone: [] }));
  assert.match(html, /<p>The architect saw it in the product, and didn’t say where\.<\/p>/);
  assert.doesNotMatch(html, /Nothing yet/);
  // With a place or a ticket, or not built, the sentence is not there.
  for (const more of [{ state: 'built', seen: 'src/x' }, { state: 'built', tickets: [ticket(7)] }, { state: 'todo' }]) assert.doesNotMatch(draw(view({ epics: [epic('Orders', [story('P1', more)])], gone: [] })), /didn’t say where/);
});

test('the folders of the project and of the prototype are text, never HTML', () => {
  const html = draw(view({ dir: 'C:/<b>shop', folder: '<i>proto', there: true }));
  assert.match(html, /<code>C:\/&lt;b&gt;shop<\/code>/);
  assert.match(draw(view({ folder: '<i>proto', there: false })), /<code>&lt;i&gt;proto\/<\/code>/);
});

/** A view with `built` of `total` stories built, and `gone` ones the prototype no longer has. */
const counted = (built, total, more = {}) => view({
  epics: [epic('Orders', Array.from({ length: total }, (_, i) => story(`P${i + 1}`, { state: i < built ? 'built' : 'todo' })))],
  gone: [], built, total, ...more,
});
const line = (v, opts) => prototypeLineHtml(project(v), opts);

test('the share is rounded down, and one of very many is less than 1%: the same number on Home and on the tab', () => {
  for (const [built, total, percent] of [[12, 30, '40%'], [29, 30, '96%'], [30, 30, '100%'], [0, 30, '0%'], [1, 100, '1%'], [1, 164, 'Less than 1%']]) {
    assert.ok(line(counted(built, total)).includes(`<span>${percent}, ${built} of ${total} stories built</span>`), `${built} of ${total} on Home`);
    assert.ok(draw(counted(built, total)).includes(`<span class="num">${percent}</span><strong>${built} of ${total} stories built</strong>`), `${built} of ${total} on the tab`);
  }
  // A story the prototype no longer has is not part of the whole.
  assert.match(line(counted(1, 2, { gone: [story('P9', { state: 'built' })] })), /50%, 1 of 2 stories built/);
});

test('the line on Home has the name, the bar and a link to the tab', () => {
  const html = line(counted(1, 3));
  assert.match(html, /^<a class="pt-total" style="color:inherit;text-decoration:none" href="#\/shop\/prototype"><strong>Prototype<\/strong><span class="pt-bar" aria-hidden="true"><i class="b-done" style="flex:1"><\/i><i class="b-todo" style="flex:2"><\/i><\/span><span>33%, 1 of 3 stories built<\/span><\/a>$/);
  assert.match(line(counted(1, 3), { above: true }), /border-bottom:1px solid var\(--line\)/);
  assert.equal(prototypeLineHtml(project(null)), '');
});

test('without stories there is no percentage', () => {
  for (const v of [view({ epics: null, built: null, total: null, gone: [] }), counted(0, 0)]) {
    assert.match(line(v), /<strong>Prototype<\/strong><span>No stories yet<\/span><span class="muted">The architect still has to write them<\/span><\/a>/);
    assert.doesNotMatch(line(v), /%|pt-bar/);
  }
  assert.doesNotMatch(draw(counted(0, 0)), /class="num"/);
});

test('when the board does not know how far it is, it says why and gives no number', () => {
  for (const [v, why] of [
    [counted(1, 3, { unread: true, built: null }), 'The board could not read GitHub'],
    [view({ epics: null, note: 'No version of the stories is right: <1.json>.' }), 'No version of the stories is right: &lt;1.json&gt;.'],
  ]) {
    assert.ok(line(v).includes(`<strong>Prototype</strong><span>How far it is, is not known</span><span class="muted">${why}</span></a>`), why);
    assert.doesNotMatch(line(v), /%|stories built|pt-bar/);
  }
});

test('an older reading of GitHub keeps the number, with its time', () => {
  assert.match(line(counted(12, 30, { asOf: Date.now() - 3 * 3_600_000 })), /40%, 12 of 30 stories built<\/span><span class="muted">As it was 3 h ago, when the board last read GitHub<\/span>/);
});

test('when the newest stories can’t be read the number is that of the ones the tab shows, and Home says so', () => {
  assert.match(line(counted(1, 3, { note: '3.json is not right, so these are the stories of 2.json.' })), /33%, 1 of 3 stories built<\/span><span class="muted">The newest version of the stories can’t be read<\/span>/);
});

test('when every story is gone from the prototype, neither Home nor the tab gives a percentage or says none are written', () => {
  const v = counted(0, 0, { gone: [story('P1', { state: 'built' })] });
  assert.ok(line(v).includes('<span>No story is in the prototype any more</span><span class="muted">So there is nothing to count</span></a>'));
  assert.ok(draw(v).includes('<div class="pt-far"><strong>No story is in the prototype any more</strong>'));
  for (const html of [line(v), draw(v)]) assert.doesNotMatch(html, /%|No stories yet|still has to write/);
});

test('a broken file of stories is the reason, not GitHub, also when both are wrong', () => {
  const broken = { note: '3.json is not right, so these are the stories of 2.json.' };
  assert.match(line(counted(1, 3, { unread: true, built: null, ...broken })), /is not known<\/span><span class="muted">3\.json is not right, so these are the stories of 2\.json\.<\/span><\/a>/);
  assert.doesNotMatch(line(counted(1, 3, { unread: true, built: null, ...broken })), /GitHub/);
  assert.doesNotMatch(line(view({ epics: null, unread: true, note: 'No version of the stories is right: check 1.json.' })), /GitHub/);
});


// That the prototype changed since the stories were written (AB-117).

const commits = { from: { commit: '4c81d0e'.padEnd(40, '0'), at: '2026-12-21T09:00:00Z' }, to: { commit: '9e27b40'.padEnd(40, '0'), at: new Date().toISOString() } };
const compared = (more = {}) => ({ compared: true, branch: 'main', ...commits, dirty: false, stories: [], shared: 0, added: 0, files: [], more: 0, ...more });
const file = (path, stories = [], shared = false) => ({ path, stories, shared });
const two = compared({ stories: ['P1', 'P4'], added: 1, files: [file('prototype/a.html', ['P1', 'P4']), file('prototype/new.html')] });
const withChange = (change) => draw(view({ change }));
const homeOf = (change) => prototypeLineHtml(project(view({ change })));

test('a change stands above the number, with the stories it touches and what the board compared', () => {
  const html = withChange(two);
  assert.match(html, /<section class="pt-note" aria-label="The prototype changed"><h2>The prototype changed since these stories were written<\/h2><p>Two stories may no longer say what it does: P1 and P4\. One new file belongs to no story yet\.<\/p><p class="muted">The lead can have the stories updated\.<\/p><details data-fold-id="prototype\/compared"><summary>What the board compared<\/summary>/);
  assert.ok(html.indexOf('pt-note') < html.indexOf('pt-total"><div class="pt-far"'));
  assert.match(html, /<p class="muted">The prototype on this computer, branch <code>main<\/code>, commit <code>9e27b40<\/code> of today, with commit <code>4c81d0e<\/code> of 21 Dec 2026\.<\/p>/);
  assert.match(html, /<ul><li><code>prototype\/a\.html<\/code>: P1 and P4<\/li><li><code>prototype\/new\.html<\/code>: new<\/li><\/ul><\/details>/);
  assert.match(html, /<p class="small">Two of them may no longer fit\.<\/p>/);
  assert.equal(html.match(/May have changed/g).length, 2);
});

test('shared and new files are counted, one story is one, and what has no name is escaped', () => {
  const html = withChange(compared({ branch: null, stories: ['P2'], shared: 2, added: 13, more: 4, files: [file('prototype/<b>.js', ['P2'], true), file('prototype/data.js', [], true)] }));
  assert.match(html, /<p>One story may no longer say what it does: P2\. 13 new files belong to no story yet\. Two shared files changed\.<\/p>/);
  assert.match(html, /on this computer, no branch, commit/);
  assert.match(html, /<li><code>prototype\/&lt;b&gt;\.js<\/code>: P2, shared<\/li><li><code>prototype\/data\.js<\/code>: shared<\/li><\/ul><p class="muted">And 4 more\.<\/p>/);
  assert.match(html, /One of them may no longer fit\./);
  const only = withChange(compared({ shared: 1, files: [file('prototype/data.js', [], true)] }));
  assert.match(only, /<p>One shared file changed\.<\/p>/);
  assert.match(only, /The prototype changed since then, in no file of a story\./);
});

test('without a change there is no notice, and one line that the stories fit', () => {
  const html = withChange(compared());
  assert.doesNotMatch(html, /pt-note|pt-cant|May have changed/);
  assert.match(html, /<p class="small">They fit the prototype as it is now\.<\/p>/);
  assert.doesNotMatch(homeOf(compared()), /changed/);
  // Nothing was compared: nothing is said at all.
  assert.doesNotMatch(withChange(null), /pt-note|pt-cant|fit/);
});

test('what is not committed is said, beside a change and alone, and then nothing says that the stories fit', () => {
  const sentence = /<div class="pt-cant"><p><strong>The prototype has changes that are not committed\.<\/strong> The board sees them once they are\.<\/p><\/div>/;
  const alone = withChange(compared({ dirty: true }));
  assert.match(alone, sentence);
  assert.match(alone, /Whether they fit what is not committed is not known\./);
  assert.doesNotMatch(alone, /pt-note|as it is now/);
  const both = withChange({ ...two, dirty: true });
  assert.match(both, sentence);
  assert.match(both, /pt-note/);
});

test('where the board can not compare it says so, never that nothing changed', () => {
  const cant = (why, commit = commits.from.commit) => withChange({ compared: false, why, commit });
  assert.match(cant('not-in-git'), /<strong>The board can’t see whether the prototype changed\.<\/strong> Its folder is not in Git\./);
  const unknown = '<strong>Whether the prototype changed is not known.</strong> ';
  assert.ok(cant('no-commit').includes(`${unknown}The board can’t find the prototype on commit <code>4c81d0e</code> on this computer.`));
  assert.ok(cant('no-commit', null).includes(`${unknown}The stories name no commit.`));
  assert.ok(cant('git').includes(`${unknown}Git gave an error.`));
  assert.ok(cant('submodule').includes(`${unknown}Git gave an error.`));
  for (const why of ['not-in-git', 'no-commit', 'git', 'submodule']) {
    assert.match(cant(why), /Whether they still fit the prototype is not known\./);
    assert.doesNotMatch(cant(why), /as it is now|pt-note/);
    assert.doesNotMatch(homeOf({ compared: false, why }), /changed/);
  }
});

test('Home says that it changed under the line of the prototype, in grey, and the line leads to the tab', () => {
  const html = homeOf(two);
  assert.match(html, /^<a class="pt-total"[^>]*href="[^"]*prototype[^"]*">[^]*<span class="muted">The prototype changed since the stories were written<\/span><\/a>$/);
  // Also when there is no number to give.
  assert.match(prototypeLineHtml(project(view({ change: two, unread: true }))), /changed since the stories were written/);
});

test('the notice has no colour of something that waits for you', async () => {
  const css = await readFile(new URL('../public/prototype.css', import.meta.url), 'utf8');
  assert.deepEqual([...new Set(css.match(/var\(--[\w-]+\)/g))].sort(), ['var(--edge)', 'var(--link)', 'var(--paper)']);
  assert.doesNotMatch(withChange(two).match(/<section class="pt-note"[^]*?<\/section>/)[0], /class="[^"]*(waits|turn|is-you|notice)/);
  assert.match(await readFile(new URL('../public/index.html', import.meta.url), 'utf8'), /<link rel="stylesheet" href="\/prototype\.css">/);
});

test('the demo has a prototype in which two stories are touched and one file is new', () => {
  const found = demoProject().prototype('demo');
  const shown = prototypeView(found, {});
  assert.deepEqual([shown.change.stories, shown.change.added], [['P2', 'P6'], 1]);
});

test('what the board compared stays open when it was open, and a branch name is only text', () => {
  assert.match(withChange(two), /<details data-fold-id="prototype\/compared"><summary>What the board compared/);
  assert.match(draw(view({ change: two }), {}, { folds: { 'prototype/compared': true } }), /<details data-fold-id="prototype\/compared" open><summary>What the board compared/);
  const html = withChange({ ...two, branch: '<b>x' });
  assert.ok(html.includes('branch <code>&lt;b&gt;x</code>') && !html.includes('<b>x'));
});

const picked = (ids = [], more = {}) => ({ ticks: new Set(ids), asking: false, busy: false, asked: null, refused: null, failed: null, ...more });
const planned = (more = {}) => story('P5', { state: 'plan', plan: { n: 2, at: '2026-03-04T10:00:00Z' }, ...more });
const choosable = (more = {}) => view({
  epics: [
    epic('Orders', [story('P1', { state: 'built' }), story('P2', { state: 'board', tickets: [ticket(7)] }), story('P4'), story('P6'), planned()]),
    epic('Stock', [story('P7', { state: null })]),
  ],
  gone: [story('P3')], built: 1, total: 6, ...more,
});
const ticksIn = (html) => [...html.matchAll(/data-pt-tick="(P\d+)"/g)].map((m) => m[1]);

test('a tick box only where a story can go in a plan, and one for the epic that takes only those', () => {
  const html = draw(choosable(), {}, { pick: picked() });
  assert.deepEqual(ticksIn(html), ['P4', 'P6']);
  assert.equal(html.match(/data-pt-tick-epic=/g).length, 1);
  assert.match(html, /data-pt-tick-epic="P4 P6" aria-label="All 2 stories of Orders that are not brought over">/);
  assert.match(html, /data-pt-tick="P4" aria-label="P4 Story P4">/);
  // Without the tickets nobody knows what can be chosen.
  assert.doesNotMatch(draw(choosable({ unread: true, built: null }), {}, { pick: picked(['P4']) }), /checkbox|pt-go|data-pt-leave/);
});

test('ticks are drawn, the epic says all or some of them, and the strip names how many', () => {
  const some = draw(choosable(), {}, { pick: picked(['P4']) });
  assert.match(some, /data-pt-tick="P4" aria-label="P4 Story P4" checked>/);
  assert.match(some, /data-pt-tick-epic="P4 P6"[^>]*data-some class="some">/);
  assert.match(some, /<strong>1 story ticked<\/strong>[^]*Make a plan for 1 story/);
  const all = draw(choosable(), {}, { pick: picked(['P4', 'P6']) });
  assert.match(all, /data-pt-tick-epic="P4 P6" aria-label="[^"]*" checked>/);
  assert.match(all, /Make a plan for 2 stories/);
  // A ticked story that meanwhile is on its way is not counted any more.
  const stale = picked(['P2', 'P4', 'P5']);
  draw(choosable(), {}, { pick: stale });
  assert.deepEqual([...stale.ticks], ['P4']);
  // While GitHub can't be read nothing is forgotten.
  draw(choosable({ unread: true, built: null }), {}, { pick: stale });
  assert.deepEqual([...stale.ticks], ['P4']);
  assert.doesNotMatch(draw(choosable(), {}, { pick: picked(['P2', 'P5']) }), /pt-go/);
});

test('"In a plan" has its day, and its count in the line, at the epic and in the filter, only while there are such stories', () => {
  const html = draw(choosable(), {}, { pick: picked() });
  assert.match(html, /<span class="ref">4 Mar<\/span><span class="tag making">In a plan<\/span>/);
  assert.match(html, /Nothing yet\. You asked for a plan on 4 Mar, and the architect is writing it\./);
  assert.match(html, /1 on the board, 1 in a plan, 2 not brought over/);
  assert.match(html, /1 of 5 built, 1 on the board, 1 in a plan/);
  assert.match(html, /data-story-show="plan" aria-pressed="false">In a plan <span class="count">1<\/span>/);
  // In the bar it is still not brought over.
  assert.match(html, /<i class="b-done" style="flex:1"><\/i><i class="b-busy" style="flex:1"><\/i><i class="b-todo" style="flex:3"><\/i>/);
  const only = draw(choosable(), {}, { pick: picked(), show: 'plan' });
  assert.deepEqual([ticksIn(only), only.match(/class="pt-story"/g).length], [[], 1]);
  // With none left the filter is gone and everything shows again.
  const none = draw(view(), {}, { show: 'plan' });
  assert.doesNotMatch(none, /In a plan/);
  assert.match(none, /data-story-show="all" aria-pressed="true"/);
});

test('the question, what is said after the yes and after a refusal stand in the place of the strip', () => {
  const asking = draw(choosable(), { pause: { paused: true } }, { pick: picked(['P4'], { asking: true }) });
  assert.match(asking, /Make a plan for this story\?[^]*The project is on pause/);
  assert.doesNotMatch(asking, /class="pt-go"/);
  const asked = draw(choosable(), {}, { pick: picked([], { asked: 2 }) });
  assert.match(asked, /Asked\. The architect writes a plan for 2 stories\.[^]*href="#\/shop\/board"/);
  const refused = draw(choosable(), {}, { pick: picked(['P4', 'P2'], { refused: { reason: 'Story P2 is on the board already.', had: 2 } }) });
  assert.match(refused, /No plan was asked\.<\/strong> Story P2 is on the board already\.<\/p><p>The other 1 story is still ticked\.<\/p>/);
  assert.match(refused, /class="pt-go"/);
});

test('"Leave out" is in a story that is not brought over and nowhere else, and says when it did not work', () => {
  const html = draw(choosable(), {}, { pick: picked([], { failed: { id: 'P6', text: 'Story P6 is built <already>.' } }) });
  assert.deepEqual([...html.matchAll(/data-pt-leave="(P\d+)"/g)].map((m) => m[1]), ['P4', 'P6']);
  assert.match(html, /<strong>Not left out\.<\/strong> Story P6 is built &lt;already&gt;\./);
});

const without = (more = {}) => {
  const out = { ...story('P9', { title: 'A <b> thing' }), at: new Date().toISOString() };
  return view({ epics: [{ ...epic('Orders', [story('P1', { state: 'built' })]), leftOut: [out] }, { ...epic('Stock', []), leftOut: [{ ...out, id: 'P10' }] }], gone: [], built: 1, total: 1, leftOut: 2, ...more });
};

test('what is left out stands folded under its epic with "Bring back", also when the epic has nothing else', () => {
  const html = draw(without(), {}, { pick: picked() });
  assert.match(html, /<summary>Left out 1 · it doesn’t count<\/summary><ul><li><span class="ref">P9<\/span><span>A &lt;b&gt; thing <span class="muted">· you left it out today<\/span><\/span><button [^>]*data-pt-back="P9" aria-label="Bring back P9 A &lt;b&gt; thing">Bring back<\/button>/);
  assert.match(html, /<h2>Stock<\/h2>[^]*data-pt-back="P10"/);
  assert.match(html, /0 not brought over, 2 left out/);
  // An epic with everything left out says so, not "0 of 0 built".
  assert.match(html, /<h2>Stock<\/h2>[^]*All left out: nothing to count/);
  assert.doesNotMatch(html, /0 of 0 built/);
  // Also without GitHub a "Bring back" that fails says why.
  const failed = picked([], { failed: { id: 'P9', text: 'Not saved.' } });
  assert.match(draw(without({ unread: true, built: null }), {}, { pick: failed }), /<strong>Not brought back\.<\/strong> Not saved\./);
  // With a filter on a state they are not among the stories that are asked for.
  assert.doesNotMatch(draw(without(), {}, { pick: picked(), show: 'built' }), /Left out|Stock/);
});

test('Home says how many are left out, and every story left out is said in those words', () => {
  assert.match(prototypeLineHtml(project(without())), /<span class="muted">2 left out<\/span>/);
  const none = without({ built: 0, total: 0, epics: [{ ...epic('Orders', []), leftOut: [{ ...story('P9'), at: 'x' }] }], leftOut: 1 });
  assert.match(prototypeLineHtml(project(none)), /<span>Every story is left out<\/span><span class="muted">So there is nothing to count<\/span>/);
  assert.match(draw(none, {}, { pick: picked() }), /Every story is left out[^]*Left out 1/);
  assert.doesNotMatch(prototypeLineHtml(project(view())), /left out/);
});

test('it says that the stories of a plan that stopped are back', () => {
  const html = draw(choosable({ back: [{ ids: ['P4', 'P6'], at: '2026-03-04T10:00:00Z' }] }), {}, { pick: picked() });
  assert.match(html, /No plan is made for P4 and P6: they are back since 4 Mar\. You can choose them again\./);
});

test('why "Leave out" was refused stays with the story that moved on, also when a filter hides it', () => {
  const failed = (id, back = false) => picked([], { failed: { id, back, text: 'It <moved> on.' } });
  // P2 is on the board meanwhile and P5 in a plan: no button, and the reason in the story.
  for (const id of ['P2', 'P5']) {
    const html = draw(choosable(), {}, { pick: failed(id) });
    assert.match(html, /<div class="wide"><p id="pt-failed" tabindex="-1" role="alert"><strong>Not left out\.<\/strong> It &lt;moved&gt; on\.<\/p><\/div>/);
    assert.equal(html.match(/id="pt-failed"/g).length, 1);
    assert.doesNotMatch(html, new RegExp(`data-pt-leave="${id}"`));
  }
  const hidden = draw(choosable(), {}, { pick: failed('P2'), show: 'todo' });
  assert.match(hidden, /<div class="not-read" id="pt-failed"[^>]*><p><strong>P2 was not left out\.<\/strong> It &lt;moved&gt; on\./);
  // Brought back elsewhere meanwhile: the row under "Left out" is gone.
  assert.match(draw(choosable(), {}, { pick: failed('P4', true) }), /Not brought back\./);
  // With the button still there it stands under it, once.
  assert.equal(draw(choosable(), {}, { pick: failed('P4') }).match(/id="pt-failed"/g).length, 1);
  assert.doesNotMatch(draw(choosable(), {}, { pick: picked() }), /pt-failed/);
});

test('a story with a piece built keeps saying what is missing while it is in a plan', () => {
  const html = draw(view({ epics: [epic('Orders', [planned({ missing: 'It prints, but shows the prices.' })])], gone: [], built: 0, total: 1 }), {}, { pick: picked() });
  assert.match(html, /The product has a piece of this already/);
  assert.match(html, /Still missing: It prints, but shows the prices\.<\/p><p>You asked for a plan on 4 Mar, and the architect is writing it\./);
  assert.doesNotMatch(html, /Nothing yet/);
});

// AB-118: the button "Update the stories", the block after it, and what changed per story.
const buttons = (html) => [...html.matchAll(/data-pt-update[^>]*>([^<]+)</g)].map((m) => m[1]);
const updatable = (change, more = {}) => draw(view({ change, ...more }), {}, { pick: picked() });

test('the notice has a button, under another name where the board can\'t compare, and none without a change', () => {
  const html = updatable(two);
  assert.deepEqual(buttons(html), ['Update the stories']);
  assert.match(html, /<\/details><p><button type="button" id="pt-update" data-pt-update>Update the stories<\/button><\/p><p class="muted">The architect reads only what changed\. The other stories stay as they are\./);
  for (const why of ['not-in-git', 'no-commit', 'git']) assert.deepEqual(buttons(updatable({ compared: false, why, commit: null })), ['Read the prototype again'], why);
  assert.deepEqual(buttons(updatable(compared())), []);
  assert.deepEqual(buttons(updatable(compared({ dirty: true }))), []);
  // Without the folder the architect has nothing to read.
  assert.deepEqual(buttons(updatable(two, { there: false })), []);
  assert.deepEqual(buttons(updatable({ compared: false, why: 'git', commit: null }, { there: false })), []);
  assert.deepEqual(buttons(draw(view({ change: two }))), []);
});

test('without stories the button asks for the first version', () => {
  const none = { epics: null, version: null };
  assert.deepEqual(buttons(draw(view(none), {}, { pick: picked() })), ['Let the architect read the prototype']);
  const asked = draw(view({ ...none, updating: { at: '2026-03-04T10:00:00Z' } }), {}, { pick: picked() });
  assert.deepEqual(buttons(asked), []);
  assert.match(asked, /With the architect[^]*The stories are being written/);
  assert.doesNotMatch(asked, /No stories yet/);
});

test('after the click the block says who has it and since when, without a button', () => {
  const html = updatable(two, { updating: { at: '2026-03-04T10:00:00Z' } });
  assert.match(html, /<section class="pt-note" id="pt-updating" tabindex="-1"[^>]*><p><span class="tag making">With the architect<\/span><\/p><h2>The stories are being updated<\/h2><p>You asked for it on 4 Mar\./);
  assert.match(html, /Until then you see the stories as they were\./);
  assert.deepEqual(buttons(html), []);
  assert.doesNotMatch(html, /changed since these stories were written<\/h2>/);
  // A newer version: nothing runs, the notice and the button are gone with the change.
  assert.doesNotMatch(updatable(compared()), /being updated|Update the stories/);
});

test('why the click did nothing is said, as text', () => {
  const html = draw(view({ change: two }), {}, { pick: picked([], { update: 'Not <now>.' }) });
  assert.match(html, /id="pt-update-failed" tabindex="-1" role="alert"><p><strong>The stories are not being updated\.<\/strong> Not &lt;now&gt;\./);
});

const said = (changes, more = {}) => draw(view({ epics: [epic('Orders', [story('P1', { changes, ...more })])], gone: [], built: 0, total: 1 }));
const does = { kind: 'prototype', was: ['It <was>.'], now: ['It is.'], at: '2026-03-04T10:00:00Z' };

test('an open story says what it was and what it is now, and a text change only that the description was updated', () => {
  const html = said([does]);
  assert.match(html, /<h3>What changed in the prototype, 4 Mar<\/h3><div class="pt-diff"><div><h4>It was<\/h4><ul><li>It &lt;was&gt;\.<\/li><\/ul><\/div><div class="now"><h4>It is now<\/h4><ul><li>It is\.<\/li><\/ul><\/div><\/div><\/div>\s*<div><h3>What the prototype does/);
  assert.match(said([{ ...does, now: [] }]), /<h4>It is now<\/h4><p>It is not in the prototype any more\./);
  const text = said([{ ...does, kind: 'text' }]);
  assert.match(text, /<span class="sub">The architect updated the description on 4 Mar<\/span>/);
  assert.doesNotMatch(text, /It was/);
  const both = said([does, { ...does, kind: 'text' }]);
  assert.match(both, /It was[^]*/);
  assert.match(both, /updated the description/);
  assert.doesNotMatch(said([{ ...does, kind: 'text' }, does]), /updated the description/);
  assert.doesNotMatch(said(undefined), /What changed|updated the description/);
});

test('the block says what the architect reads: only the differences when there are some, and all of it otherwise', () => {
  const updating = { at: '2026-03-04T10:00:00Z' };
  assert.match(updatable(two, { updating }), /The architect reads only what changed in the prototype\. Until then you see the stories as they were\./);
  for (const change of [{ compared: false, why: 'no-commit', commit: null }, compared()]) {
    const html = updatable(change, { updating });
    assert.match(html, /The architect reads the prototype again\. Until then you see the stories as they were\./);
    assert.doesNotMatch(html, /only what changed/);
  }
  const first = draw(view({ epics: null, version: null, updating }), {}, { pick: picked() });
  assert.match(first, /<h2>The stories are being written<\/h2><p>You asked for it on 4 Mar\. The architect reads the prototype, and the stories come here\.<\/p>/);
  assert.doesNotMatch(first, /only what changed|as they were/);
});

// A built story whose prototype changed (AB-119).
const diff = { kind: 'prototype', was: ['You pick a day.'], now: ['You pick a day and a time.'], at: '2026-03-04T10:00:00Z', oldWay: true };
const changedStory = (more) => view({ epics: [epic('Orders', [story('P1', { state: 'built', ...more })])], gone: [] });
const shown = (more, pick = picked([], { changes: true })) => draw(changedStory(more), {}, { pick });
const toChoose = { change: { lines: [diff], at: diff.at } };

test('a changed built story has a yellow mark, what it was and is, and two buttons where they can do something', () => {
  const html = shown(toChoose);
  assert.match(html, /tag waits">Changed in the prototype/);
  assert.match(html, /1 built story changed/);
  assert.match(html, /It was<\/h4><ul><li>You pick a day\.<\/li>[^]*It is now<\/h4><ul><li>You pick a day and a time\./);
  assert.match(html, /Should the product change too\?<\/strong> It was built the old way\./);
  assert.match(html, /data-pt-change="P1">Change the product too<\/button> <button[^>]*data-pt-keep="P1">Keep the product as it is</);
  assert.match(html, /data-pt-tick="P1"/);
  const still = shown(toChoose, picked());
  assert.match(still, /Changed in the prototype/);
  assert.doesNotMatch(still, /data-pt-change|data-pt-keep|data-pt-tick="P1"/);
  assert.match(shown(toChoose, picked(['P1'], { changes: true })), /data-pt-tick="P1"[^>]* checked/);
});

test('the question before a plan stands in the place of the buttons', () => {
  const html = shown(toChoose, picked([], { changes: true, confirm: 'P1' }));
  assert.match(html, /Make a plan for this change\?[^]*data-pt-change-yes="P1">Yes, make the plan<[^]*data-pt-change-no="P1">Cancel</);
  assert.doesNotMatch(html, /data-pt-keep/);
});

test('a story gone from the prototype asks whether it goes out of the product', () => {
  const html = draw(view({ epics: [], gone: [story('P3', { state: 'built', gone: true, ...toChoose })] }), {}, { pick: picked([], { changes: true }) });
  assert.match(html, /data-fold-id="prototype\/gone" open/);
  assert.match(html, /Gone from the prototype</);
  assert.match(html, /Open it to choose: take it out of the product too, or keep it/);
  assert.match(html, /Should this go out of the product too\?[^]*since 4 Mar\.[^]*Take it out of the product<\/button> <button[^>]*>Keep it in the product</);
});

test('after each choice the story says so, without yellow', () => {
  const at = '2026-03-04T10:00:00Z';
  const planned = shown({ changing: { n: 1, at }, changes: [diff] });
  assert.match(planned, /You chose on 4 Mar that the product changes too\. The architect writes a plan for it/);
  assert.match(planned, /Change in a plan/);
  const kept = shown({ keptAt: at, changes: [diff] });
  assert.match(kept, /The product differs on purpose\. You chose that on 4 Mar/);
  assert.match(kept, /asks again\.<\/p><p><button[^>]*data-pt-change="P1">Change it after all</);
  for (const html of [planned, kept]) assert.doesNotMatch(html, /tag waits|built story changed|data-pt-keep/);
});

test('a story on the board that changed says its ticket is about how it was, and asks nothing', () => {
  const html = shown({ state: 'board', outdated: [61], tickets: [ticket(61), ticket(62)] });
  assert.match(html, /The prototype changed after the ticket was written\. SH-61 is about how it was/);
  assert.doesNotMatch(html, /tag waits|data-pt-change|data-pt-keep/);
});

test('the tickets for a change stand with the story, and a refusal with the buttons', () => {
  assert.match(shown({ changeTickets: [ticket(90)] }), /For the change:<\/p><ul class="pt-tix">[^]*SH-90/);
  const html = shown(toChoose, picked([], { changes: true, failed: { id: 'P1', keep: true, text: 'Invented reason.' } }));
  assert.equal(html.match(/Invented reason/g).length, 1);
  assert.match(html, /Not kept\./);
});

test('a refused keep or change of a story that a filter keeps off the page is said as what it was', () => {
  for (const [kind, said] of [['keep', 'kept'], ['change', 'chosen']]) {
    const pick = picked([], { changes: true, failed: { id: 'P1', [kind]: true, text: 'Invented reason.' } });
    const html = draw(changedStory(toChoose), {}, { show: 'todo', pick });
    assert.match(html, new RegExp(`P1 was not ${said}\\.</strong> Invented reason\\.`));
  }
});

test('about how a story was built the page says no more than the dates of its tickets tell', () => {
  const said = (...lines) => shown({ change: { lines, at: diff.at } });
  const { oldWay, ...bare } = diff;
  assert.match(said(diff), /Should the product change too\?<\/strong> It was built the old way\./);
  assert.match(said({ ...bare, laterTickets: ['AB-12'] }), /AB-12 built it, and that ticket was written after this change\. Look whether it is in\./);
  assert.match(said(diff, { ...bare, laterTickets: ['AB-12', 'AB-13'] }), /AB-12 and AB-13 built it, and those tickets were written after this change\./);
  for (const html of [said(bare), said(bare, diff)]) {
    assert.match(html, /It was built, and the board doesn’t know if this change is in\./);
    assert.doesNotMatch(html, /the old way/);
    assert.match(html, /data-pt-change="P1"[^]*data-pt-keep="P1"/);
  }
});
