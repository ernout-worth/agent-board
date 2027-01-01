// "Per plan" on Team (AB-134): the page. Every plan and number here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plansHtml } from '../public/team-plans.js';
import { planLookbackHtml } from '../public/report-view.js';

const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,:])/g, '$1').trim();
const cards = [{ id: '1', number: 1, key: 'SH-1', name: 'Send a mail' }, { id: '2', number: 2, key: 'SH-2', name: 'Text <of> the mail' }];
const row = (id, fresh, over = {}) => ({ id, findings: 2, rounds: { rounds: 1, atLeast: false }, conflicts: 0, waited: { party: 'you', ms: 86_400_000, for: [] }, tokens: fresh && { fresh, memory: 0, atLeast: false }, ...over });
const numbers = (over = {}) => ({
  slug: 'mails', name: 'Mails', epic: 10, finished: true, total: 2, done: 2, from: Date.parse('2026-06-02T12:00:00Z'), mergedAt: Date.parse('2026-06-22T12:00:00Z'),
  rows: [row('1', 400_000), row('2', 2_400_000)],
  findings: { points: 4, tickets: 2, of: 2, noReport: 0, unread: 0, shared: false }, outcomes: { here: 3, broad: 1, learn: 0 },
  rounds: { rounds: 2, tickets: 2, of: 2, unreviewed: 0, atLeast: false, most: { id: '1', rounds: 1 } },
  conflicts: { count: 0, tickets: 0, unread: 0 },
  waiting: { measured: 2, notMeasured: 0, parties: { you: 172_800_000, reviewer: 0, coder: 0, ticket: 0 }, longest: { id: '1', ms: 86_400_000, party: 'you' } },
  bugs: { reports: 1, list: [] },
  tokens: { total: { fresh: 2_800_000, memory: 1_000_000, gone: 0 }, steps: [{ step: 'lookback', fresh: 200_000, memory: 0 }], other: { fresh: 0 }, lookback: { together: 2 }, missed: 0 },
  ...over,
});
const LOOKBACK = '# Look-back: Mails\n\nUpdated: 23 June, by the architect\n\n## In short\nAll <script>alert(1)</script> fine.\n\n## Proposals\n- One [thing](javascript:alert(1)).\n\n## Left over\n- A small point.';
const project = (plans, lookback = LOOKBACK, over = {}) => ({ id: 'shop', name: 'Shop', repo: 'example/shop', cards, plans: [{ slug: 'mails', lookback }], numbers: { plans }, ...over });
const page = (d, plan) => plansHtml(d, { project: 'shop', view: 'plans', ...(plan && { query: { plan } }) });

test('a finished plan shows its numbers next to what the architect learned, and its tickets the most tokens first', () => {
  const html = page(project([numbers()]));
  const text = words(html);
  assert.match(text, /22 June\. 2 tickets, from 2 June to 22 June\./);
  assert.match(text, /Most on you: 2 days of the 2 days of waiting\. Longest: SH-1, 1 day\./);
  assert.match(text, /Findings 4, in 2 tickets\. The architect wrote down what became of 4 points\. Only here: 3\. Across the project: 1\. Learned from: 0\./);
  assert.match(text, /Merge conflicts None seen\./);
  assert.match(text, /Bugs found None found by the tester\. A bug report from the app names no plan, so it is not here\./);
  assert.match(text, /written together with 2 other plans: its tokens stand here once, and are not divided\./);
  assert.match(text, /Without the lead, who works on several plans at once\./);
  assert.match(text, /Look-back of 23 June/);
  assert.ok(html.indexOf('plan-row-2') < html.indexOf('plan-row-1'));
  assert.match(html, /href="#\/shop\/plans\/2\?plan=mails"/);
  assert.match(html, /<td data-label="New tokens">2\.4 M<\/td>/);
});

test('the look-back is made safe, shows its four parts and keeps the rest behind a click', () => {
  const html = page(project([numbers()]));
  assert.doesNotMatch(html, /<script>|javascript:alert\(1\)"/);
  assert.match(html, /Text &lt;of&gt; the mail/);
  const [open, whole] = html.split('<summary>Read the whole look-back</summary>');
  assert.match(open, /In short/);
  assert.doesNotMatch(open, /A small point/);
  assert.match(whole, /A small point/);
});

test('a look-back in another form is shown whole, and without one the page says when it comes', () => {
  const other = page(project([numbers()], 'It went well.'));
  assert.match(other, /It went well\./);
  assert.doesNotMatch(other, /Read the whole look-back/);
  assert.match(words(page(project([numbers()], null))), /The look-back is not written yet\./);
  const under = words(page(project([numbers({ finished: false, done: 1 })], '  ')));
  assert.match(under, /Follows when the last ticket is merged\./);
  assert.match(under, /Under way 1 of 2 tickets done\. These are the numbers so far\./);
  assert.match(under, /Findings 4 so far, in 2 tickets\./);
});

test('what is not measured says why, and no number is 0 in its place', () => {
  const old = numbers({ waiting: { why: 'kept' }, tokens: { why: 'gone' }, rounds: null, conflicts: { why: { kind: 'since', at: Date.parse('2026-06-30T12:00:00Z') } }, findings: { of: 0 }, bugs: { reports: 0, list: [] }, rows: [row('1', null, { findings: null, rounds: null, conflicts: null, waited: null })], total: 1 });
  const text = words(page(project([old])));
  for (const why of ['the board did not keep times yet', 'no session of this plan is left to count', 'the board can’t read the kept review rounds', 'the board keeps merge conflicts only since 30 June', 'the board has no report of these tickets that it can read', 'the tester made no report about this plan']) assert.ok(text.includes(`Not measured: ${why}.`), why);
  assert.equal(page(project([old])).match(/Not measured<\/span><\/td>/g).length, 5);
});

test('the address says which plan is chosen, else the first; without a plan the page says why there is none', () => {
  const two = [numbers(), numbers({ slug: 'phone', name: 'Phone', finished: false, done: 1 })];
  assert.match(page(project(two)), /<h2 id="plan-name" tabindex="-1">Mails<\/h2>/);
  const chosen = page(project(two), 'phone');
  assert.match(chosen, /<h2 id="plan-name" tabindex="-1">Phone<\/h2>/);
  assert.match(chosen, /<a id="pp-pick-phone" href="#\/shop\/plans\?plan=phone" aria-current="true">/);
  assert.match(words(chosen), /Finished Mails 2 tickets, 22 June Under way Phone 1 of 2 done/);
  assert.match(words(page(project([]))), /No plan to show yet/);
  assert.match(words(page(project([], null, { numbers: null }))), /Not known\./);
  assert.match(words(page(project([], null, { numbers: null, repo: null }))), /no repository on GitHub/);
});

test('nothing counted is "not measured", a shared session and an unreadable report are said', () => {
  const gone = { fresh: 0, memory: 0, atLeast: true, measured: false };
  const plan = numbers({ rows: [row('1', null, { tokens: gone }), row('2', null, { shared: true })], bugs: { reports: 1, unread: true, list: [] } });
  plan.tokens = { ...plan.tokens, counting: true, steps: [{ step: 'review', ...gone }] };
  const text = words(page(project([plan])));
  assert.doesNotMatch(text, /at least none/i);
  assert.match(text, /In a session with other tickets/);
  assert.match(text, /Bugs found None seen\. A test report can’t be read, so there can be more\./);
  assert.match(text, /The board is still counting the tokens of this computer\./);
});

test('a look-back in another language shows its first four parts, and one with fewer is shown whole', () => {
  const four = '## Kort\nAlles ging goed.\n\n## Wat terugkomt\nDe mail.\n\n## Dubbel gebouwd\nDe datum.\n\n## Voorstellen\nEen afspraak.\n\n## Over\nEen klein punt.';
  const [open, whole] = page(project([numbers()], four)).split('<summary>Read the whole look-back</summary>');
  for (const text of ['Alles ging goed.', 'De mail.', 'De datum.', 'Een afspraak.']) assert.ok(open.includes(text), text);
  assert.doesNotMatch(open, /Een klein punt/);
  assert.match(whole, /Een klein punt/);
  const three = page(project([numbers()], '## Kort\nEen.\n\n## Wat terugkomt\nTwee.\n\n## Over\nDrie.'));
  assert.doesNotMatch(three, /Read the whole look-back/);
  assert.match(three, /Drie\./);
});

test('waiting on another ticket, on nobody, a ticket without a review and the link of a bug', () => {
  const rows = [row('1', 1, { waited: { party: 'ticket', ms: 7_200_000, for: [2, 'example/other#4'] } }), row('2', 2, { waited: { party: null, ms: 0 } })];
  const bugs = { reports: 1, list: [{ title: 'On a card', card: '2' }, { title: 'Only an <issue>', url: 'https://github.com/example/shop/issues/9' }, { title: 'Bad link', url: 'javascript:alert(1)' }] };
  const html = page(project([numbers({ rows, bugs, rounds: { rounds: 0, tickets: 0, of: 1, unreviewed: 1, atLeast: false, most: null } })]));
  const text = words(html);
  assert.match(text, /SH-2 and example\/other#4, 2 hours/);
  assert.match(html, /<td data-label="Waited longest on">none<\/td>/);
  assert.match(text, /1 ticket had no review and is not counted\./);
  assert.match(html, /<a id="plan-bug0-2" href="#\/shop\/plans\/2\?plan=mails">SH-2<\/a> On a card/);
  assert.match(html, /<a href="https:\/\/github.com\/example\/shop\/issues\/9"[^>]*>Only an &lt;issue&gt;<\/a>/);
  assert.doesNotMatch(html, /href="javascript:/);
  assert.match(words(page(project([numbers({ rounds: { rounds: 0, of: 0 } })]))), /Not measured: the board knows no review of these tickets\./);
});

test('a heading inside a block of code is no part, and a later title ends the part before it', () => {
  const [open] = page(project([numbers()], '## In short\nFine.\n\n```\n## Left over\n```\nStill short.\n\n# Appendix\nNot in short.')).split('<summary>Read the whole look-back</summary>');
  assert.match(open, /Still short\./);
  assert.doesNotMatch(open, /Not in short/);
});

test('text from a look-back and the name of a plan stay text', () => {
  const html = page(project([numbers({ name: '<b onclick=a()>Mails' })], 'Updated: <img src=x onerror=a()>\n\n## In short\nFine.'));
  assert.doesNotMatch(html, /<img|<b onclick/);
  assert.match(html, /Look-back of &lt;img src=x onerror=a\(\)&gt;/);
  assert.match(html, /&lt;b onclick=a\(\)&gt;Mails/);
});

test('shared pull requests, an unknown look-back session, gone and missing sessions and what is not split are said', () => {
  const plan = numbers({
    findings: { points: 4, tickets: 2, of: 2, noReport: 0, unread: 0, shared: true },
    rounds: { rounds: 2, tickets: 2, of: 2, unreviewed: 0, atLeast: true, shared: true, most: null },
    conflicts: { count: 1, tickets: 2, unread: 0, shared: true },
    tokens: { total: { fresh: 2_800_000, memory: 0, gone: 1, atLeast: true }, steps: [], other: { fresh: 400_000, memory: 0, atLeast: true }, lookback: { unknown: true }, missed: 1, missing: 2, unreadSessions: true, roundsUnread: true },
  });
  const text = words(page(project([plan])));
  assert.equal(text.match(/A pull request of several tickets counts once here/g).length, 3);
  assert.match(text, /At least 2, in 2 tickets\./);
  assert.match(text, /At least 2\.8 M new\./);
  assert.match(text, /Building or repair, not split At least 0\.4 M/);
  assert.match(text, /The look-back is not in it: the board can’t tell which session wrote it\. 1 session is gone\. Of 1 finished ticket the board has no session\./);
  assert.match(text, /no numbers of 2 sessions of this project, so they are not in here\./);
  assert.match(text, /could not read every session just now/);
  assert.match(text, /repair can stand under Building\./);
  assert.match(words(page(project([numbers({ tokens: { why: 'missing', missing: 1 } })]))), /Not measured: the board has no numbers of 1 session of this project\./);
  assert.match(words(page(project([numbers({ findings: { of: 0 } })]))), /that it can read\. The architect wrote down what became of 4 points\. Only here: 3\. Across the project: 1\. Learned from: 0\./);
});

test('under a plan on Home one link goes to its numbers and look-back, and the text is gone there', () => {
  const written = { slug: 'mails', lookback: '## In short\nThe mail went well.', outcomes: [{ outcome: 'here' }] };
  const html = planLookbackHtml(written, project([numbers()]));
  assert.equal(html, '<p><a id="home-numbers-mails" href="#/shop/plans?plan=mails" data-want-spot="plan-name">Numbers and look-back</a></p>');
  // Also before the look-back is written.
  assert.equal(planLookbackHtml({ slug: 'mails', lookback: null, outcomes: [] }, project([numbers()])), html);
  // A plan that "Per plan" does not have, and a page without numbers, keep the look-back on Home.
  for (const d of [project([numbers({ slug: 'other' })]), project([numbers()], LOOKBACK, { numbers: null })]) assert.match(planLookbackHtml(written, d), /<h3>Look-back<\/h3>.*Only here.*The mail went well/s);
});

test('"Open the plan" asks for the line of that plan on Home', () => {
  assert.match(page(project([numbers()])), /data-want-spot="home-plan-mails" data-home-worse="home\/plan-mails">Open the plan</);
});

test('closing a ticket gives the address of the same plan, also after a reload and after a link in the panel', async (t) => {
  const listeners = {};
  const looked = [];
  const before = { document: globalThis.document, location: globalThis.location, history: globalThis.history, ResizeObserver: globalThis.ResizeObserver };
  t.after(() => Object.assign(globalThis, before));
  const blank = () => ({ addEventListener() {}, contains: () => false, focus() {}, showModal() {}, querySelector: () => null, querySelectorAll: () => [], classList: { toggle() {} }, style: {}, hidden: true, textContent: '', innerHTML: '' });
  const elements = new Map();
  const pushed = [];
  globalThis.document = { getElementById: (id) => elements.get(id) ?? elements.set(id, blank()).get(id), activeElement: null, documentElement: { scrollTop: 0 }, body: { scrollTop: 0 } };
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.history = { pushState: (_, __, address) => pushed.push(address) };
  const panel = document.getElementById('panel');
  Object.assign(panel, { open: false, addEventListener: (type, run) => (listeners[type] = run), showModal: () => (panel.open = true), close: () => (panel.open = false) });
  const view = document.getElementById('view');
  Object.assign(view, { ownerDocument: document, querySelector: (selector) => (looked.push(selector), null) });
  const ticket = (n) => ({ id: String(n), number: n, key: `SH-${n}`, name: 'Send a mail', column: 'done', body: '', labels: [], dependsOn: [], unblocks: [], waitsOn: [], sessions: [], reviewers: [], securitySessions: [], otherPrs: [], reviewAnswers: [], outcomes: [], mergeBlocks: [] });
  const { state, hooks, route } = await import('../public/shared.js');
  const { renderPanel } = await import('../public/panel.js');
  const draw = (hash) => {
    globalThis.location = { hash };
    renderPanel(state.data, route());
  };
  hooks.render = () => {};
  state.projects = [{ id: 'shop' }];
  state.data = { id: 'shop', numbers: { plans: [numbers()] }, docs: [], designs: [], columns: [{ id: 'done', title: 'Done' }], cards: [ticket(1), ticket(2)], briefs: [], problems: [] };
  const escape = () => listeners.cancel({ preventDefault() {} });
  // As after a reload: the panel opens on an address with the ticket and the plan.
  draw('#/shop/plans/1?plan=mails');
  escape();
  assert.equal(pushed.at(-1), '#/shop/plans?plan=mails');
  // Nothing had the keyboard then: it goes to the row of the ticket in the table, not to the first link to it.
  const row = document.getElementById('plan-row-1');
  let focused = 0;
  Object.assign(row, { matches: (selector) => selector === 'a[href="#/shop/plans/1?plan=mails"]', focus: () => (focused += 1) });
  view.contains = (el) => el === row;
  draw('#/shop/plans?plan=mails');
  assert.equal(focused, 1);
  view.contains = () => false;
  draw('#/shop/plans/1?plan=mails');
  // A link in the panel to another ticket has no plan in its address: the one the panel was opened on still counts.
  draw('#/shop/plans/2');
  escape();
  assert.equal(pushed.at(-1), '#/shop/plans?plan=mails');
  // And the keyboard goes back to the ticket that was opened, in that plan.
  draw('#/shop/plans?plan=mails');
  assert.ok(looked.some((selector) => selector.startsWith('a[href="#/shop/plans/1?plan=mails"]')), looked.join(' '));
});

test('what the architect did with points is a sentence of its own under "Findings", and absent where nothing was written down', () => {
  const says = (outcomes) => /Findings (.*?) New tokens/.exec(words(page(project([numbers({ outcomes })]))))[1];
  assert.equal(says({ here: 0, broad: 1, learn: 0 }), '4, in 2 tickets. The architect wrote down what became of 1 point. Only here: 0. Across the project: 1. Learned from: 0.');
  assert.match(says({ here: 1, broad: 1, learn: 1 }), /what became of 3 points\. Only here: 1\./);
  for (const none of [null, { here: 0, broad: 0, learn: 0 }]) assert.equal(says(none), '4, in 2 tickets.');
});
