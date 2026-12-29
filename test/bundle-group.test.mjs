// On Board the cards of a bundle stand together as one group (AB-202). Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issue, pull, session } from './demo.mjs';
import { planBundles, parseBundles } from '../src/bundles.mjs';
import { buildBoard } from '../src/board.mjs';
import { unreadOf } from '../public/decision.js';

globalThis.document = { getElementById: () => ({ addEventListener() {} }) };
const { boardViewHtml } = await import('../public/board-view.js');

const NOW = Date.parse('2026-05-10T12:00:00Z');
const epics = [issue(90, 'PL · A plan', { labels: ['epic'], body: '## All\n\n- [ ] #1\n- [ ] #2\n- [ ] #3' }), issue(91, 'PM · Another plan', { labels: ['epic'], body: '## All\n\n- [ ] #4' })];
const ticket = (n) => issue(n, `AB-${n} · Thing ${n}`);
const sha = 'a'.repeat(40);
const bundlePr = (closes) => pull(50, `${closes.map((n) => `AB-${n}`).join(', ')} · Things`, { closes, headSha: sha, checks: [{ name: 'tests', result: 'SUCCESS' }] });
const report = { pr: 50, headSha: sha, wouldMerge: true, findings: [{ severity: 'minor', title: 'x' }] };
const coder = (title, over) => session('coder', title, over);
const plan = (lines, slug = 'things') => ({ slug, body: `# Plan\n\n## Bundles\n\n${lines}\n\n## Risks\n\n- none` });

function build({ prs = [], sessions = [], reports = {}, plans = [], numbers = [1, 2, 3, 4] } = {}) {
  const board = buildBoard({ repo: 'example/demo', issues: [...epics, ...numbers.map(ticket)], prs, sessions, reports });
  const notices = planBundles(board.cards, plans);
  return { id: 'demo', ...board, briefs: [], chats: [], choices: [], specQuestions: 0, problems: [], notices };
}
const view = (d, over) => boardViewHtml(d, { project: 'demo', view: 'board' }, { now: NOW, folds: { 'board/cards': true }, ...over });
/** The groups on the page: their line and the keys of their cards. */
const groups = (html) => [...html.matchAll(/<p class="bundle-line" id="([^"]+)">([^<]*)<\/p>\s*<ul class="bundle-cards" aria-labelledby="\1">(.*?)<\/ul>/gs)].map((m) => [m[2], [...m[3].matchAll(/<span class="ref">([^<]*)</g)].map((x) => x[1])]);
const times = (html, text) => html.split(text).length - 1;

test('three cards of a bundle stand together under one line, and what holds for the pull request stands once', () => {
  // AB-2 is another pull request, so it would stand between them.
  const prs = [bundlePr([1, 3, 4]), pull(51, 'AB-2 · Alone', { closes: [2], headSha: sha })];
  const d = build({ prs, reports: { 50: report, 51: { ...report, pr: 51 } }, numbers: [1, 2, 3, 4] });
  for (const c of d.cards) c.epic = 90;
  const html = view(d);
  assert.deepEqual(groups(html), [['Built together · 3 tickets', ['AB-1', 'AB-3', 'AB-4']]]);
  assert.ok(html.indexOf('>AB-4<') < html.indexOf('>AB-2<'), 'the group stands where its first card is');
  const group = html.slice(html.indexOf('<li class="bundle">'), html.indexOf('<li style="view-transition-name:card-2">'));
  for (const once of ['verdict-yes', '1 finding', 'Checks pass']) assert.equal(times(group, once), 1, once);
  assert.match(group, /<\/ul><a class="bundle-foot tags" href="#\/demo\/board\/1"><span class="visually-hidden">The pull request of AB-1, AB-3 and AB-4: <\/span>/);
  assert.doesNotMatch(group, /Together with/);
  // Each card keeps its own link.
  for (const n of [1, 3, 4]) assert.ok(html.includes(`<a class="card" href="#/demo/board/${n}">`), `card ${n}`);
  // With a filter on, the group stays whole.
  for (const filter of [{ needs: true }, { column: 'review' }, { epic: '90' }]) assert.deepEqual(groups(view(d, filter)), groups(html), JSON.stringify(filter));
});

test('a planned bundle in Ready says "Planned together", and "Built together" once the coder has started', () => {
  const plans = [plan('- AB-1, AB-3: they touch the same files.')];
  const planned = view(build({ plans }));
  assert.deepEqual(groups(planned), [['Planned together · 2 tickets', ['AB-1', 'AB-3']]]);
  assert.doesNotMatch(planned, /bundle-foot|together with/i);
  const built = view(build({ plans, sessions: [coder('AB-1, AB-3 · Thing 1')] }));
  assert.deepEqual(groups(built), [['Built together · 2 tickets', ['AB-1', 'AB-3']]]);
});

test('cards in two columns or two epics give no group, and each names the others', () => {
  const twoEpics = view(build({ plans: [plan('- AB-1, AB-4: why')] }));
  assert.deepEqual(groups(twoEpics), []);
  assert.match(twoEpics, />Planned together with AB-4</);
  assert.match(twoEpics, />Planned together with AB-1</);
  // The list of one epic can hold a ticket that sits in another one, when both list it: still no group.
  const shared = build({ plans: [plan('- AB-1, AB-4: why')] });
  shared.epics.find((e) => e.number === 91).groups[0].items.push({ number: 1 });
  assert.deepEqual(groups(view(shared, { epic: '91' })), []);
  const d = build({ prs: [bundlePr([1, 2])] });
  d.cards.find((c) => c.number === 2).column = 'done';
  d.cards.find((c) => c.number === 2).movedAt = new Date(NOW).toISOString();
  const twoColumns = view(d);
  assert.deepEqual(groups(twoColumns), []);
  assert.match(twoColumns, />Together with AB-2</);
  assert.match(twoColumns, />Together with AB-1</);
});

test('a ticket that was planned in a bundle but is built alone is in no group', () => {
  const plans = [plan('- AB-1, AB-2: why')];
  for (const over of [{ sessions: [coder('AB-1 · Thing 1')] }, { prs: [pull(51, 'AB-1 · Alone', { closes: [1] })] }]) {
    const html = view(build({ plans, ...over }));
    assert.deepEqual(groups(html), []);
    assert.doesNotMatch(html, /together/i);
  }
  // The other tickets of the line are still planned together.
  const three = view(build({ plans: [plan('- AB-1, AB-2, AB-3: why')], sessions: [coder('AB-1 · Thing 1')] }));
  assert.deepEqual(groups(three), [['Planned together · 2 tickets', ['AB-2', 'AB-3']]]);
});

test('a line under "## Bundles" that is not understood is named, and the board still draws', () => {
  const d = build({ plans: [plan('- AB-1, AB-3: why,\n  on two lines.\n- none: the rest stays apart.\nAB-2 goes with AB-4.\n  - AB-2 and AB-4: why')] });
  assert.equal(d.notices.length, 1);
  assert.match(d.notices[0], /plan “things” have lines the board does not understand: “AB-2 goes with AB-4\.”, “- AB-2 and AB-4: why”\. The form is “- AB-1, AB-2: why”\./);
  assert.deepEqual(groups(view(d)), [['Planned together · 2 tickets', ['AB-1', 'AB-3']]]);
  // Such a line holds no work for the user.
  assert.equal(unreadOf(d), null);
  // One ticket alone, one ticket twice and a ticket in two lines are no bundle.
  assert.deepEqual(parseBundles(plan('- AB-1: why\n- AB-2, AB-2: why\n- AB-3, AB-4: why\n- AB-4, AB-5: why').body), { bundles: [['AB-3', 'AB-4']], unread: ['- AB-1: why', '- AB-2, AB-2: why', '- AB-4, AB-5: why'] });
  // Only the part "## Bundles" is read.
  assert.deepEqual(parseBundles('# Plan\n\n- AB-1, AB-2: why\n\n## Risks\n\nSome text.'), { bundles: [], unread: [] });
});

test('a column without a bundle has the same markup as before', () => {
  const html = view(build({ prs: [pull(51, 'AB-1 · Alone', { closes: [1], headSha: sha, checks: [{ name: 'tests', result: 'SUCCESS' }] })], reports: { 51: { ...report, pr: 51 } }, numbers: [1] }));
  assert.ok(html.includes(`<ul class="cards"><li style="view-transition-name:card-1">
    <a class="card" href="#/demo/board/1">
      <span class="ref">AB-1</span>
      <span class="name">Thing 1</span>
      
      <span class="tags"><span class="tag holds"><span aria-hidden="true">✓</span> Checks pass</span><span class="tag waits">1 finding</span><span class="tag verdict-yes">Would merge</span></span>`), /<ul class="cards">.*?<\/ul>/s.exec(html)?.[0]);
});

test('a ticket that two plans name in a bundle stands in the first one only, and a notice names both plans', () => {
  const plans = [plan('- AB-1, AB-2: why', 'first'), plan('- AB-2, AB-3: why', 'second')];
  const d = build({ plans });
  for (const c of d.cards) c.epic = 90;
  assert.deepEqual(groups(view(d)), [['Planned together · 2 tickets', ['AB-1', 'AB-2']]]);
  assert.equal(times(view(d), '<span class="ref">AB-2</span>'), 1);
  assert.equal(d.cards.find((c) => c.number === 3).plannedWith, undefined);
  assert.deepEqual(d.notices, ['The bundles in the plan “second” name AB-2, which the plan “first” already bundles. The board keeps the bundle of “first” and leaves out “AB-2, AB-3” of “second”.']);
  assert.equal(unreadOf(d), null);
  // A plan whose bundle makes no group takes no ticket: its other one is done.
  const later = build({ plans, numbers: [2, 3] });
  for (const c of later.cards) c.epic = 90;
  assert.deepEqual(groups(view(later)), [['Planned together · 2 tickets', ['AB-2', 'AB-3']]]);
  assert.deepEqual(later.notices, []);
});

test('a card never stands in two groups, also when what it is told about its mates does not agree', () => {
  const d = build();
  for (const c of d.cards) c.epic = 90;
  const [one, two, three] = [1, 2, 3].map((n) => d.cards.find((c) => c.number === n));
  const mate = ({ id, key, name, number }) => ({ id, key, name, number });
  one.plannedWith = [mate(two)];
  three.plannedWith = [mate(two)];
  two.plannedWith = [mate(three)];
  assert.equal(times(view(d), '<span class="ref">AB-2</span>'), 1);
});

test('the lines of the reviewer and the specialist, and whose report it is, stand once under a group', () => {
  const atReview = { 50: { review: { state: 'working', since: NOW - 60_000 }, security: { state: 'working', since: NOW - 60_000 } } };
  const board = buildBoard({ repo: 'example/demo', issues: [...epics, ...[1, 2].map(ticket)], prs: [bundlePr([1, 2])], sessions: [], reports: { 50: report }, fromReviewer: { 50: true }, atReview });
  const d = { id: 'demo', ...board, briefs: [], chats: [], choices: [], specQuestions: 0, problems: [], notices: [] };
  for (const c of d.cards) c.epic = 90;
  const html = view(d);
  for (const once of ['Reviewer at work', 'Security specialist at work', 'Report from the reviewer']) {
    assert.equal(times(html, once), 1, once);
    assert.ok(html.indexOf('class="bundle-foot') < html.indexOf(once), `${once} is under the group`);
  }
});
