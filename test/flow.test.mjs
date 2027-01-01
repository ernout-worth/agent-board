// "How the work flows" at the foot of Home: which parts and arrows stand in it follows from the tabs of the project.
import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, querySelector: () => null };
globalThis.localStorage = { getItem: () => '{}', setItem() {} };
globalThis.location = { hash: '' };
globalThis.window = globalThis;
const { flowHtml } = await import('../public/flow.js');
const { homeHtml } = await import('../public/home.js');

const project = (over = {}) => ({ id: 'shop', name: 'Shop', repo: 'example/shop', cards: [], briefs: [], epics: [], plans: [], chats: [], choices: [], requests: [], problems: [], notices: [], docs: [], columns: [], reviewStats: { prs: [] }, readme: null, ...over });
const docs = ['adr', 'design', 'security'].map((id) => ({ id, docs: [{}] }));
const full = () => project({ feedback: true, designs: [{}], tests: true, releases: true, docs, securityRole: true });
/** The arrows, as a screen reader hears them. */
const arrows = (html) => [...html.matchAll(/<span class="cy-say"><span class="cy-words">([^<]*)<\/span>([^<]*)<\/span>/g)].map((m) => m[1] + m[2]);
const links = (html) => [...html.matchAll(/<a href="([^"]*)"([^>]*)>([^<]*)<\/a>/g)].map((m) => [m[3], m[1]]);

test('a project with everything has every part with a link to a screen it has, in keyboard order, and every arrow as text', () => {
  const html = flowHtml(full());
  assert.deepEqual(links(html), [['Input', '#/shop/feedback'], ['Board', '#/shop/board'], ['Tests', '#/shop/tests'], ['Releases', '#/shop/releases'], ['Designs', '#/shop/designs'], ['Context', '#/shop/specs'], ['Reviews', '#/shop/board']]);
  assert.match(html, /<a href="#\/shop\/board" data-want-spot="column-review">Reviews<\/a>/);
  assert.deepEqual(arrows(html), [
    'Then, to Board: a ticket, or a brief with its plan',
    'Then, to Tests and Releases: merged tickets',
    'And back to Input: bugs, findings, reports from the app',
    'To Board: screens to build',
    'To Board: read before every ticket',
    'From reviews to Context: lessons: agreements, risks',
    'To Board: findings on the ticket',
  ]);
  assert.match(html, /Input → Board → Tests and Releases → and back to Input/);
});

test('what a project does not have is left out, with its arrows, and the folded line names only what it has', () => {
  const html = flowHtml(project());
  assert.deepEqual(links(html).map((l) => l[0]), ['Board', 'Context', 'Reviews']);
  assert.deepEqual(arrows(html), ['To Board: read before every ticket', 'From reviews to Context: lessons: agreements', 'To Board: findings on the ticket']);
  assert.match(html, /<span class="muted">Board<\/span>/);
  assert.match(flowHtml(project({ feedback: true })), /<span class="muted">Input → Board → and back to Input<\/span>/);
  assert.match(flowHtml(project({ tests: true, releases: true })), /<span class="muted">Board → Tests and Releases → and back to Board<\/span>/);
  const testsOnly = flowHtml(project({ feedback: true, tests: true }));
  assert.match(testsOnly, /Input → Board → Tests → and back to Input/);
  assert.doesNotMatch(testsOnly, /Releases|findings, reports/);
  assert.doesNotMatch(flowHtml(project({ feedback: true, releases: true })), /bugs, findings/);
});

test('the picture names Releases only for a project that has it', () => {
  const releases = { doc: { path: 'docs/releases.md' }, environments: [], error: null };
  assert.doesNotMatch(flowHtml(project({ tests: true, releases: { ...releases, none: true } })), /Releases|#\/shop\/releases/);
  assert.match(flowHtml(project({ tests: true, releases })), /href="#\/shop\/releases"/);
});

test('every place where you decide has the mark "you", with words that start with "You"', () => {
  const marks = (html) => [...html.matchAll(/<span class="tag waits">(?:<span[^>]*>[^<]*<\/span> )?([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(marks(flowHtml(full())), ['You approve the brief', 'You pick what to fix', 'You approve and merge', 'You pick the findings', 'You choose and approve', 'You …']);
  // Without Input the approval of a brief still has its place, on Board.
  assert.ok(marks(flowHtml(project())).includes('You approve the brief'));
});

test('the picture is the last block of Home, folded at first, and stays open once you opened it', () => {
  const readme = { path: 'README.md', url: 'https://github.com/example/shop', body: '# Shop\n\nAn invented shop.' };
  const html = homeHtml(project({ ...full(), readme }), { project: 'shop', view: 'home' });
  assert.ok(html.indexOf('The whole README') < html.indexOf('How the work flows'));
  assert.match(html, /<details class="cy-fold" data-fold-id="home\/flow">[^]*<\/details>(<p class="muted">What Shop is[^]*<\/p>)?<\/div>$/);
  assert.match(flowHtml(full(), true), /data-fold-id="home\/flow" open>/);
});

test('the words name only the documents and roles the project has', () => {
  assert.match(flowHtml(full()), />Specs, ADRs, design system, security: what every agent reads first\.<[^]*What the reviewer and the security specialist found\./);
  const small = flowHtml(project());
  assert.match(small, />Specs: what every agent reads first\.</);
  assert.match(small, />What the reviewer found\.</);
  assert.deepEqual(arrows(small)[1], 'From reviews to Context: lessons: agreements');
  assert.doesNotMatch(small, /ADRs|design system|security/);
  assert.match(flowHtml(project({ docs: docs.slice(0, 1) })), />Specs and ADRs: what every agent reads first\.</);
});

test('Input says what it holds: for a public project only points of the tester', () => {
  const own = flowHtml(full());
  assert.match(own, /<p>Ideas you type and reports from the app\. You accept them and put them in order\.<\/p>/);
  const open = flowHtml({ ...full(), repo: null, feedback: { items: [], local: true } });
  assert.match(open, /<p>What the tester is sure is a bug, and what you pick on Tests\. You can drop one you don’t want\.<\/p>/, 'without a repository there is no ticket to make');
  const onGitHub = flowHtml({ ...full(), feedback: { items: [], local: true } });
  assert.match(onGitHub, /You make a ticket of one, or drop it\./);
  assert.match(onGitHub, /You approve the brief/, 'a brief can still come from the chat');
  assert.ok(arrows(onGitHub).includes('Then, to Board: a ticket of a point'), arrows(onGitHub).join('\n'));
  assert.doesNotMatch(open, /Ideas you type|reports from the app/);
  assert.ok(arrows(open).includes('And back to Input: sure bugs, picked points'), arrows(open).join('\n'));
});

test('Home draws the picture as you left it', () => {
  const real = localStorage.getItem;
  localStorage.getItem = () => JSON.stringify({ 'home/flow': true });
  assert.match(homeHtml(project(), { project: 'shop', view: 'home' }), /data-fold-id="home\/flow" open>/);
  localStorage.getItem = real;
});
