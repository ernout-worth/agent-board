// The overview: what waits for the user in every project, side by side. Invented projects only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { statusText } from '../src/team.mjs';
import { briefWaitsFor, waitingOf } from '../public/decision.js';
import { barCount, countOf, overviewHtml, totalOf } from '../public/overview.js';
import { overviewRead, route, state } from '../public/shared.js';
import { waitListHtml } from '../public/waiting.js';
import { overviewOf, usable, waitingPart } from '../src/overview.mjs';
import { idFor, OVERVIEW_ID } from '../src/setup.mjs';

const WRITTEN = '## Why\n\nBecause.\n';
const report = { summary: 'Works, one message leaks.', findings: [{ severity: 'minor' }] };
const review = (id, over = {}) => ({ id, key: `A-${id}`, name: `Ticket ${id}`, column: 'review', report, pr: { number: 5 }, mergeBlocks: [], reviewAnswers: [], ...over });
const brief = (slug) => ({ id: `brief-${slug}`, key: null, name: `Brief ${slug}`, column: 'brief' });
const chat = (over = {}) => ({ id: 'local_c1', title: 'A chat', line: 'Which of the two?', link: 'claude://x/local_c1', lastActivityAt: Date.now() - 600e3, ...over });
// What the server answers for one project: more than the overview keeps.
const project = (id, over = {}) => ({ id, name: `Project ${id}`, readAt: 1000, readme: { body: 'x'.repeat(50) }, cards: [review(1), { id: '9', column: 'building', name: 'Busy' }, brief('b'), brief('gone')], briefs: [{ slug: 'b', status: 'draft', body: WRITTEN }, { slug: 'other', status: 'draft', body: WRITTEN }], chats: [chat()], problems: [], ...over });

test('the overview has, per project, the same things that wait as the project itself', async () => {
  const a = project('one');
  const b = project('two', { cards: [], chats: [], briefs: [] });
  const o = await overviewOf([{ id: 'one', name: a.name }, { id: 'two', name: b.name }], async (p) => (p.id === 'one' ? a : b));
  assert.deepEqual(o.projects.map((p) => p.id), ['one', 'two']);
  for (const [part, full] of [[o.projects[0], a], [o.projects[1], b]]) {
    assert.deepEqual(waitingOf(part), waitingOf(full));
    assert.equal(countOf(part), waitingOf(full).length);
  }
  // Only what waits is kept: not the busy ticket, not a brief that does not wait, not the README.
  assert.deepEqual(o.projects[0].cards.map((c) => c.id), [1, 'brief-b', 'brief-gone']);
  assert.deepEqual(o.projects[0].briefs.map((x) => x.slug), ['b']);
  assert.equal(o.projects[0].readme, undefined);
  assert.equal(o.readAt, 1000);
  assert.equal(totalOf(o), 4);
});

test('a project that cannot be read gives its reason, the others still show', async () => {
  const o = await overviewOf([{ id: 'one', name: 'One' }, { id: 'bad', name: 'Bad' }, { id: 'three', name: 'Three' }], async (p) => {
    if (p.id === 'bad') throw new Error('GitHub did not answer.\nmore detail on a second line');
    return project(p.id);
  });
  assert.deepEqual(o.projects.map((p) => p.id), ['one', 'bad', 'three']);
  assert.deepEqual(o.projects[1], { id: 'bad', name: 'Bad', error: 'GitHub did not answer.' });
  assert.equal(countOf(o.projects[0]), 4);
  assert.equal(countOf(o.projects[2]), 4);
  assert.equal(totalOf(o), 8);
});

test('the projects are read side by side, not one after the other', async () => {
  let running = 0;
  let most = 0;
  await overviewOf([{ id: 'a' }, { id: 'b' }, { id: 'c' }], async (p) => {
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, 20));
    running--;
    return project(p.id);
  });
  assert.equal(most, 3);
});

test('the first thing that went wrong in a project goes with it, and its rows still show', () => {
  const part = waitingPart(project('one', { problems: ['A review file can’t be read.', 'second'] }));
  assert.equal(part.problem, 'A review file can’t be read.');
  assert.equal(waitingOf(part).length, 4);
});

const o = (...projects) => ({ projects: projects.map((p) => (p.error ? p : waitingPart(p))) });

test('the page has a block per project with something waiting, the total, and one line for the quiet ones', () => {
  const html = overviewHtml(o(project('one'), project('two', { cards: [], chats: [], briefs: [] }), project('three', { cards: [review(2)], chats: [], briefs: [] })));
  assert.match(html, /<h2>5 waiting for you<\/h2>/);
  assert.equal(html.match(/<section class="t tone you ask">/g).length, 2);
  assert.match(html, /<a href="#\/one\/home">Project one<\/a> <span class="muted">4 waiting<\/span>/);
  assert.match(html, /<a href="#\/three\/home">Project three<\/a> <span class="muted">1 waiting<\/span>/);
  assert.match(html, /Nothing is waiting in:<\/p><ul class="plain"><li><a href="#\/two\/home">Project two<\/a>/);
  // A row goes to the ticket, the brief or the chat in its own project.
  assert.match(html, /href="#\/one\/home\/1"/);
  assert.match(html, /href="#\/one\/home\/brief-b"/);
  assert.match(html, /href="#\/three\/home\/2"/);
  assert.match(html, /href="claude:\/\/x\/local_c1"/);
  // The same rows as Home: the verdict line and the counts.
  assert.match(html, /Works, one message leaks\./);
  assert.match(html, /1 minor/);
});

test('nothing on the overview merges or approves, or asks for a fix', () => {
  const html = overviewHtml(o(project('one')));
  assert.doesNotMatch(html, /<button/);
  assert.doesNotMatch(html, /data-home-merge|data-want|Approve and merge|Choose what to fix|Still open/);
  // Home keeps its buttons: same list, same rows.
  const d = project('one');
  const home = waitListHtml(d, waitingOf(d), { max: 4 });
  assert.match(home, /data-home-merge="1"/);
  assert.match(home, /Choose what to fix/);
  assert.match(home, /Go to the brief/);
});

test('nothing waiting anywhere says so and has no number', () => {
  const none = o(project('one', { cards: [], chats: [], briefs: [] }), project('two', { cards: [], chats: [], briefs: [] }));
  const html = overviewHtml(none);
  assert.match(html, /Nothing is waiting for you/);
  assert.doesNotMatch(html, /\d+ waiting for you/);
  assert.equal(barCount(none), '');
  assert.match(html, /Nothing is waiting in:.*Project one.*Project two/);
});

test('the number at Overview in the bar is text a screen reader hears', () => {
  assert.equal(barCount(o(project('one'), project('two'))), '<span class="bar-count">8<span class="visually-hidden"> waiting for you</span></span>');
  assert.equal(barCount(null), '');
});

test('a project that cannot be read has its reason in one line, the others are there', () => {
  const html = overviewHtml(o(project('one'), { id: 'bad', name: 'Bad <b>', error: 'The folder is gone.' }));
  assert.match(html, /Couldn’t read this project: The folder is gone\./);
  assert.match(html, /Bad &lt;b&gt;/);
  assert.match(html, /href="#\/one\/home\/1"/);
  assert.equal(totalOf(o(project('one'), { id: 'bad', name: 'Bad', error: 'x' })), 4);
});

test('a line from a chat is text, never markup', () => {
  const html = overviewHtml(o(project('one', { cards: [], briefs: [], chats: [chat({ line: '<img src=x onerror=alert(1)>', title: '<b>t</b>' })] })));
  assert.doesNotMatch(html, /<img|<b>t/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('the address #/overview opens the overview; with one project it stays on that project', () => {
  const at = (hash, projects) => {
    globalThis.location = { hash };
    state.projects = projects;
    return route();
  };
  const two = [{ id: 'one' }, { id: 'two' }];
  assert.equal(at('#/overview', two).overview, true);
  // The board opens there when the address is empty and there is more than one project.
  assert.equal(at('', two).overview, true);
  assert.equal(at('#/', two).overview, true);
  // An address that names a project opens that project.
  assert.deepEqual(at('#/two/board/7', two), { project: 'two', view: 'board', item: '7' });
  assert.equal(at('#/two', two).overview, undefined);
  // With one project: its Home, as before.
  assert.deepEqual(at('', [{ id: 'one' }]), { project: 'one', view: 'home', item: null });
  assert.equal(at('#/overview', [{ id: 'one' }]).overview, undefined);
  delete globalThis.location;
});

test('no project can be called Overview: it is refused with a reason, and one from config.json is left out', () => {
  assert.equal(OVERVIEW_ID, 'overview');
  assert.throws(() => idFor('Overview', []), /can’t be called “Overview”/);
  assert.throws(() => idFor(' overview!', ['x']), /Overview/);
  assert.equal(idFor('Overview page', []), 'overview-page');
  assert.deepEqual(usable([{ id: 'one' }, { id: 'overview' }, { id: 'two' }]).map((p) => p.id), ['one', 'two']);
});

test('a good read of the overview keeps the error of a project page, and ends its own', () => {
  const st = { failed: 'The project could not be read.' };
  overviewRead(st, false);
  assert.equal(st.failed, 'The project could not be read.');
  overviewRead(st, true);
  assert.equal(st.failed, null);
});

// A brief the user approved waits for the lead, not for the user.
test('an approved brief, or one the user just approved, is not waiting for the user; a draft is', () => {
  const d = { cards: [brief('draft'), brief('done'), brief('just'), brief('nobody')], briefs: [{ slug: 'draft', status: 'draft', body: WRITTEN }, { slug: 'done', status: 'approved', body: '' }, { slug: 'just', status: 'draft', approval: { at: 'x' }, body: '' }], chats: [] };
  assert.deepEqual(waitingOf(d).map((x) => x.card.id), ['brief-draft', 'brief-nobody']);
  // The overview follows without a rule of its own: rows, total and number in the bar.
  const part = waitingPart({ ...d, id: 'p', name: 'P', problems: [] });
  assert.deepEqual(part.cards.map((c) => c.id), ['brief-draft', 'brief-nobody']);
  const html = overviewHtml({ projects: [part] });
  assert.match(html, /2 waiting for you/);
  assert.doesNotMatch(html, /brief-done|brief-just/);
  assert.match(barCount({ projects: [part] }), />2</);
  const only = { ...d, cards: [brief('done')] };
  assert.equal(waitingOf(only).length, 0);
});

test('the status text puts an approved brief under its own heading, a draft stays under Waiting for the user', () => {
  const card = (slug, status) => ({ id: `brief-${slug}`, key: null, name: `Brief ${slug}`, column: 'brief', brief: { status }, sessions: [], waitsOn: [] });
  const text = statusText({ name: 'P', columns: [{ id: 'brief', title: 'Brief' }], cards: [card('a', 'draft'), card('b', 'approved')] });
  const [waiting, rest] = text.split('## Brief with the lead, not waiting for the user');
  assert.match(waiting, /## Waiting for the user\n- Brief a: brief \(draft\)/);
  assert.doesNotMatch(waiting, /Brief b/);
  assert.match(rest, /- Brief b: approved by the user, it has no tickets yet: the architect can start/);
});

const OPEN = '## Open questions\n\n- Who pays?\n- How long?\n';
const draft = (over = {}) => ({ slug: 'x', status: 'draft', body: OPEN, answers: [], ...over });
const wait = (b) => waitingOf({ cards: [brief('x')], briefs: [b], chats: [] }).length;

test('a brief waits for the user only when there is something for him to do', () => {
  assert.equal(wait(draft()), 1); // two questions, none answered
  assert.equal(wait(draft({ answers: [{ question: '- Who pays?'.slice(2) }] })), 1); // one answered, one still open
  assert.equal(wait(draft({ answers: [{ question: 'Who pays?' }, { question: 'How long?' }] })), 0); // all answered, the lead is working
  assert.equal(wait(draft({ body: '## Why\n\nx\n', answers: [] })), 1); // nothing open, no answer on its way: ready for approval
  assert.equal(wait(draft({ body: '## Why\n\nx\n', answers: [{ question: 'Old?' }] })), 0); // answers on their way, nothing else open
  // the words and the list agree
  assert.equal(briefWaitsFor(draft({ answers: [{ question: 'Who pays?' }, { question: 'How long?' }] })), 'the lead is working in your answers');
});

test('the status text puts a brief whose answers the lead is working in with the lead', () => {
  const b = draft({ answers: [{ question: 'Who pays?' }, { question: 'How long?' }] });
  const card = { id: 'brief-x', key: null, name: 'Brief x', column: 'brief', brief: { status: 'draft' }, sessions: [], waitsOn: [] };
  const text = statusText({ name: 'P', columns: [{ id: 'brief', title: 'Brief' }], cards: [card], briefs: [b] });
  assert.doesNotMatch(text.split('## Brief with the lead')[0], /Brief x/);
  assert.match(text, /## Brief with the lead, not waiting for the user\n- Brief x: the lead is working in your answers/);
});

test('a project that could not be read is not "nothing is waiting": not when the read failed, not when only part of it was read', () => {
  for (const bad of [{ id: 'bad', name: 'Project bad', error: 'GitHub did not answer.' }, project('bad', { cards: [], chats: [], briefs: [], problems: ['GitHub did not answer.'] })]) {
    const none = o(project('one', { cards: [], chats: [], briefs: [] }), bad);
    const html = overviewHtml(none);
    assert.doesNotMatch(html, /Nothing is waiting for you/);
    assert.match(html, /Can’t tell if anything is waiting for you/);
    assert.match(html, /Couldn’t read everything in Project bad, so something may be waiting there/);
    assert.match(html, /<a href="#\/bad\/home">Project bad<\/a>/);
    assert.match(html, /Something may be waiting here\./);
    assert.doesNotMatch(html, /\.\./);
    // Not in the heading of the block either: it must not say "nothing waiting" over a line that says something may.
    assert.doesNotMatch(html, /nothing waiting/);
    // The project that could be read is still said to be quiet, and only that one.
    assert.match(html, /Nothing is waiting in:<\/p><ul class="plain"><li><a href="#\/one\/home">Project one<\/a>/);
    assert.doesNotMatch(html, /Nothing is waiting in:(?:(?!<\/ul>).)*Project bad/);
  }
});

test('with something waiting elsewhere, an unreadable project is still named', () => {
  const html = overviewHtml(o(project('one'), { id: 'bad', name: 'Project bad', error: 'No answer' }));
  assert.match(html, /<h2>4 waiting for you<\/h2>/);
  assert.match(html, /Couldn’t read everything in Project bad/);
});

test('Home and the overview draw the same row for a ticket in review; the overview has no button', () => {
  const told = { ...report, wouldMerge: true, part: 'Checkout', about: ['The customer can wrap a gift.'] };
  const d = project('one', { cards: [review(1, { report: told, pr: { number: 5, state: 'OPEN', mergeable: 'CONFLICTING', baseRefName: 'main' } })], briefs: [], chats: [] });
  const row = (html) => /<li class="verdict">.*?<\/li>/s.exec(html)[0];
  const text = (html) => row(html).replace(/<span class="actions">.*<\/li>/s, '</li>').replace(/\s+/g, ' ');
  const home = waitListHtml(d, waitingOf(d));
  const over = overviewHtml(o(d));
  assert.match(row(home), /<button/);
  assert.doesNotMatch(row(over), /<button|class="button|class="actions"/);
  assert.equal(text(over), text(home));
  assert.match(text(over), /tag part">Checkout<\/span> The customer can wrap a gift\..*Would merge.*1 conflict, 1 minor/);
});
