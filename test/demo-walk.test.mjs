// One walk through the demo, from the server to the page (AB-100). The demo server runs, the board's own page code (app.js) draws every
// project, tab, ticket and the overview without a browser, and the list below holds every part the server gives: where its example is in
// the demo and what shows it on the page. A part the server gives and the list does not have fails too. Everything here is invented.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { verdictHtml } from '../public/decision.js';
import { demoProject } from './demo.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

/* ---------- just enough of a page ---------- */
const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const at = {
      id, open: false, hidden: false, textContent: '', innerHTML: '', value: '', scrollTop: 0, style: {}, dataset: {},
      addEventListener() {}, showModal: () => (at.open = true), close: () => (at.open = false), classList: { add() {}, remove() {}, toggle() {} },
      contains: () => false, querySelector: () => null, querySelectorAll: () => [], focus() {}, click() {},
    };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null, hidden: false, title: '' };
globalThis.location = { hash: '' };
globalThis.history = { pushState() {}, replaceState() {} };
// These read the full cards; the board opens compact (AB-147).
globalThis.localStorage = { getItem: (k) => (k.startsWith('lanes:') ? '{"board/cards":true}' : null), setItem() {} };
globalThis.matchMedia = () => ({ matches: true });
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.addEventListener = () => {};

const PROJECTS = ['demo', 'greenhouse', 'orchard', 'library', 'planner', 'lantern'];
const answers = {}; // project id -> what the server answers for it
const pages = {}; // project id -> { home, specs, …, bar, tabs, problems, sync, tickets: { card id -> panel } }
let overview;
let overviewPage;
let server;
let base;
let copy; // the demo runs from a copy of the board, so what it writes shows, and never lands in this one
let said = '';

before(async () => {
  copy = await mkdtemp(join(tmpdir(), 'agent-board-walk-'));
  const here = fileURLToPath(new URL('..', import.meta.url));
  for (const f of ['server.mjs', 'package.json', 'src', 'public', join('test', 'demo.mjs'), join('test', 'demo-releases.mjs'), join('test', 'demo-prototype.mjs'), join('test', 'demo-team.mjs'), join('team', 'settings.json')]) await cp(join(here, f), join(copy, f), { recursive: true });
  const started = await startServer({ shared: true, args: ['server.mjs', '--demo'], cwd: copy, env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1', AGENT_BOARD_DEMO_CHATS: '2', AGENT_BOARD_DEMO_CHOICES: '', AGENT_BOARD_DEMO_PROJECTS: '' } });
  server = started.server;
  const { port } = started;
  said += started.stderr();
  server.stderr.on('data', (chunk) => (said += chunk));
  base = `http://127.0.0.1:${port}`;
  const real = globalThis.fetch;
  globalThis.fetch = (url, options) => real(`${base}${url}`, options);
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = () => 0; // the page looks again every few seconds; the test draws itself
  location.hash = '#/demo/home';
  await import('../public/app.js');
  globalThis.setInterval = realInterval;
  const { hooks, state, viewsOf } = await import('../public/shared.js');

  for (const id of PROJECTS) {
    answers[id] = await (await fetch(`/api/projects/${id}`)).json();
    location.hash = `#/${id}/home`;
    await hooks.load();
    const page = (pages[id] = { tickets: {} });
    for (const [view] of viewsOf(id)) {
      location.hash = `#/${id}/${view}`;
      hooks.render();
      page[view] = element('view').innerHTML;
      // The second row is only drawn on a screen of its own tab, so each is kept.
      page.subtabs = `${page.subtabs ?? ''}${element('subtabs').innerHTML}`;
    }
    for (const [key, at] of [['bar', 'projects'], ['pauseSlot', 'pause-slot'], ['tabs', 'tabs'], ['problems', 'problems']]) page[key] = element(at).innerHTML;
    page.sync = element('sync').textContent;
    for (const card of state.data.cards) {
      location.hash = `#/${id}/board/${card.id}`;
      hooks.render();
      assert.ok(element('panel').open, `the panel of ${id}/${card.id} did not open`);
      page.tickets[card.id] = element('panel').innerHTML;
    }
    location.hash = `#/${id}/board`;
    hooks.render();
  }
  overview = await (await fetch('/api/overview')).json();
  location.hash = '#/overview';
  await hooks.load();
  overviewPage = { view: element('view').innerHTML, sync: element('sync').textContent };
});
// Only the server this test started, by its own process.
after(async () => {
  if (server && server.exitCode === null) {
    const gone = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await gone;
  }
  if (copy) await removeTempDir(copy);
});

/* ---------- the parts ---------- */
const has = (html, ...texts) => texts.every((t) => String(html).includes(t));
const escaped = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** The cards of the demo shop that have this part, and whether the page shows it for one of them. */
const someCard = (part, shows) => (d, p) => d.cards.some((c) => filled(c[part]) && shows(c, p.tickets[c.id], p, d));
const filled = (v) => !(v === undefined || v === null || v === false || v === '' || (typeof v === 'object' && !Object.keys(v).length));
/** One `<section>` of a ticket's panel, by its heading, so a text somewhere else in the panel does not count. */
const section = (panel, title) => panel.split('<section').find((s) => s.includes(`<h3>${title}</h3>`) || s.includes(`tabindex="-1">${title}</h3>`)) ?? '';

/** Every part of the answer for a project: [the project of the demo that has an example of it, what shows it on the page]. */
const PARTS = {
  id: ['demo', (d, p) => has(p.home, 'href="#/demo/')],
  // Said in the panel of auto-merge and its question, which open on a press: test/auto-page.test.mjs. Of the shop the board isn't sure.
  live: ['demo', (d) => d.live.is === 'unsure'],
  name: ['demo', (d, p) => has(p.home, `<h1>${d.name}</h1>`)],
  code: ['demo', (d, p) => has(p.home, `/team ${d.code}`)],
  repo: ['demo', (d, p) => has(p.home, `href="https://github.com/${d.repo}"`)],
  readAt: ['demo', (d, p) => has(p.sync, 'GitHub read')],
  projects: ['demo', (d, p) => d.projects.every((x) => has(p.bar, `>${x.name}<span class="signs`))],
  readme: ['demo', (d, p) => has(p.home, 'The whole README', 'An invented web shop')],
  baselines: ['demo', (d, p) => has(p.security, 'id="security-baselines"', 'Where the gaps are')],
  baselinesJob: ['demo', (d, p) => has(p.security, 'It runs on a stronger model and costs more.')],
  docs: ['demo', (d, p) => d.docs.every((t) => has(p.subtabs, `>${t.name}`) && has(p[t.id], t.id === 'security' ? 'class="attacks"' : escaped(t.docs[0].short?.state === 'step' ? t.docs[0].short.rule : t.docs[0].title)))],
  changes: ['demo', (d, p) => has(p.adr, 'New 6 days ago', 'Changed 3 days ago', 'data-docs-changed="1"') && has(p.specs, 'Changed 3 days ago')],
  priority: ['demo', (d, p) => has(p.board, `data-priority-remove="${d.priority.epic}"`) && has(p.home, `data-priority-remove="${d.priority.epic}"`)],
  others: ['demo', (d, p) => has(p.board, 'From someone else (2)', 'invented-visitor', 'another-visitor')],
  prototype: ['demo', (d, p) => has(p.tabs, '>Prototype</a>')],
  prototypeView: ['demo', (d, p) => has(p.home, 'href="#/demo/prototype"><strong>Prototype</strong>', '2 of 12 stories built') && has(p.prototype, '2 of 12 stories built', 'Put a product in the cart', 'data-copy="node test/demo-prototype.mjs"')],
  team: ['demo', (d, p) => has(p.team, 'Role not known', 'Work not known', 'Several things at once', '4 agents at work</strong>, 1 waits to test, 2 wait for you, 4 are quiet', '1 run going on, 2 waiting on this computer')],
  releases: ['demo', (d, p) => has(p.home.split('</header>')[0], 'class="home-release"', 'Latest build on') && has(p.releases, 'class="env"', 'class="hist-rows"')],
  tests: ['demo', (d, p) => has(p.tests, 'What the tester saw', 'A holiday on a Monday can still be picked', 'How Demo is tested')],
  setup: ['demo', (d, p) => has(p.home, 'data-fold-id="home/setup"', `Set up: ${d.setup.count.there} of ${d.setup.count.of}`, 'Not set up: Language')],
  feedback: ['demo', (d, p) => has(p.tabs, '>Input</a>') && has(p.feedback, escaped(d.feedback.items[0].name), escaped(d.feedback.items.find((x) => x.source === 'user').name))],
  map: ['demo', (d, p) => has(p.specs, 'How Demo works', 'Why it is built this way')],
  mapUnread: ['library', (d, p) => has(p.specs, 'Can’t show the map') && has(p.problems, escaped(d.mapUnread))],
  briefs: ['demo', (d, p) => has(p.home, 'Brief: Returns')],
  plans: ['demo', (d, p) => has(p.home, 'Plan: Returns', 'the form, the label, the refund')],
  numbers: ['demo', (d, p) => has(p.team, 'The last 14 days', 'What goes wrong', 'Repair rounds', 'Findings in reviews')],
  requests: ['demo', (d, p) => has(p.specs, 'May someone order without giving a phone number?', 'You chose “Yes, the number is optional.”', 'It goes along with the next pull request that changes the specs.', 'It goes along with ticket <a href="#/demo/board/7">DEMO-7 · Audit log</a>.')],
  privateRepo: ['demo', (d, p) => has(p.specs, 'private repository on GitHub')],
  noneSays: ['greenhouse', (d, p) => has(p.board, `None of the ${d.noneSays} open tickets says whether it is sensitive`)],
  securityRole: ['demo', (d, p) => d.cards.some((c) => c.sensitive && !c.securityReport && has(p.tickets[c.id], 'Review is in, waiting for the security report', 'The security report is still to come.'))],
  auto: ['demo', (d, p) => has(p.board, `aria-label="Auto-fix: off"`, `aria-label="Auto-merge: off"`)],
  // The line under the tabs is only there on pause, which the demo starts without: test/pause.test.mjs.
  pause: ['demo', (d, p) => has(p.pauseSlot, 'data-pause="demo"', '>Pause<') && has(p.bar, 'title="Playing, auto-fix and auto-merge are off. 4 at work."')],
  atWork: ['greenhouse', (d, p) => has(p.bar, 'title="Auto-fix is on. 1 at work."', 'title="On pause.')],
  steps: ['library', (d, p) => has(p.home, 'aria-label="Where the project is"', `Now: ${d.steps.find((s) => s.current).now}`)],
  problems: ['orchard', (d, p) => has(p.problems, d.problems[0])],
  notices: ['greenhouse', (d, p) => has(p.problems, escaped(d.notices[0]))],
  designs: ['demo', (d, p) => d.designs.every((x) => has(p.designs, `<strong>${escaped(x.title)}</strong>`)) && has(p.designs, '/designs/demo/returns/form.html')],
  choices: ['demo', (d, p) => has(p.home, 'Which payment provider should the shop start with?', 'class="verdict choice"')],
  chats: ['demo', (d, p) => has(p.home, escaped(d.chats[1].title), 'class="verdict chat"')],
  columns: ['demo', (d, p) => d.columns.every((c) => has(p.board, `data-board-column="${c.id}" aria-pressed="false">${c.title} `))],
  cards: ['demo', (d, p) => d.cards.some((c) => has(p.board, `<span class="name">${escaped(c.name)}</span>`))],
  epics: ['demo', (d, p) => has(p.stories, `<section class="epic">`, escaped(d.epics[0].name))],
};

/** Every part of a card, as CARD_PARTS[name] = what shows it for a ticket of the demo shop. `null`: the page does not draw it, the board only works with it. */
const CARD_PARTS = {
  // A small change of text that nobody reviewed (AB-346): waiting for the user, and merged that way.
  noReview: someCard('noReview', (c, panel) => has(panel, '<strong>Nobody reviewed this.</strong>')),
  mergedUnreviewed: someCard('mergedUnreviewed', (c, panel) => has(panel, 'Merged without a review.')),
  place: null,
  priority: someCard('priority', (c, panel, p) => has(p.board, `<span class="tag priority">${c.priority}</span>`)),
  mergeOrder: someCard('mergeOrder', (c, panel, p) => has(p.board, 'merge-order">Best ')),
  // Said with auto-merge on, as one of its reasons; the demo starts with it off.
  orderHold: null,
  securityReview: someCard('securityReview', (c, panel) => has(panel, '<h3>Security report</h3>')),
  id: someCard('id', (c, panel, p) => has(p.board, `href="#/demo/board/${c.id}"`)),
  number: someCard('number', (c, panel) => has(panel, `Issue #${c.number} on GitHub`)),
  key: someCard('key', (c, panel) => has(panel, `<span class="ref">${c.key}</span>`)),
  name: someCard('name', (c, panel) => has(panel, `<h2 id="panel-title">${escaped(c.name)}</h2>`)),
  url: someCard('url', (c, panel) => has(panel, `href="${c.url}"`)),
  parts: someCard('parts', (c, panel) => has(panel, '<a class="part-link" href="#/demo/specs/', 'class="tag part"') && c.parts.parts.length > 0),
  body: someCard('body', (c, panel) => has(panel, 'A customer keeps the addresses they send to.')),
  labels: null,
  column: someCard('column', (c, panel, p, d) => has(panel, `<span class="tag state-${c.column}">${d.columns.find((x) => x.id === c.column).title}</span>`)),
  leftOpen: someCard('leftOpen', (c, panel) => has(panel, 'PR merged, issue still open')),
  closedOpenPr: someCard('closedOpenPr', (c, panel) => has(panel, 'Issue closed, PR still open')),
  wontClose: someCard('wontClose', (c, panel) => has(panel, `Closes #${c.number}`)),
  dropped: someCard('dropped', (c, panel, p) => has(p.board, 'Not planned')),
  dependsOn: someCard('dependsOn', (c, panel) => has(section(panel, 'Depends on'), '<li>')),
  waitsOn: someCard('waitsOn', (c, panel, p) => has(p.board, `Waits on ${c.waitsOn[0].key}`)),
  movedAt: someCard('movedAt', (c, panel, p) => /<span class="foot">.*?<span>[^<]*(ago|just now)<\/span><\/span>/.test(p.board)),
  pr: someCard('pr', (c, panel) => has(section(panel, 'Pull request'), `#${c.pr.number} `)),
  otherPrs: someCard('otherPrs', (c, panel) => has(section(panel, 'Pull request'), 'Also ', `#${c.otherPrs[0].number} `)),
  sessions: someCard('sessions', (c, panel) => has(section(panel, 'Agent') || section(panel, 'Sessions'), escaped(c.sessions[0].title))),
  reviewers: someCard('reviewers', (c, panel) => has(section(panel, 'Sessions') || section(panel, 'Findings'), escaped(c.reviewers[0].title))),
  fix: someCard('fix', (c, panel) => has(section(panel, 'Your decision'), 'An empty postcode is saved') && has(section(panel, 'Fix asked for'), 'Asked ')),
  fixDone: someCard('fixDone', (c, panel) => c.column === 'review' && has(section(panel, 'Fix asked for'), 'Done without a new commit. The reviewer looked again.', escaped(c.fixDone.findings[0].title))),
  fixMessage: someCard('fixMessage', (c, panel) => has(section(panel, 'The fix message'), 'data-copy="The user chose on the agent board')),
  // The summary by "Your decision", and at the top what the pull request is about.
  report: someCard('report', (c, panel) => has(section(panel, 'Review report'), escaped(c.report.summary)) && Boolean(c.report.about) && has(panel, 'class="about-text"', escaped(c.report.about[0]))),
  reportCurrent: someCard('reportCurrent', (c, panel, p) => /<span class="tag waits">(\d+ findings?|No findings)<\/span>/.test(p.board)),
  reviewAnswers: someCard('reviewAnswers', (c, panel) => has(section(panel, 'Findings') || section(panel, 'Review report'), '<strong>Your answer</strong>: “Ten”')),
  ownTickets: someCard('ownTickets', (c, panel, p) => has(p.board, 'has its own ticket') && has(panel, 'Own ticket')),
  outcomes: someCard('outcomes', (c, panel) => has(panel, 'class="outcome ')),
  sensitive: someCard('sensitive', (c, panel) => has(panel, 'The security report is still to come.') && !c.securityReport),
  // Only with attempts, which the demo has with the switches off too. What a switch that is on adds: test/auto-page.test.mjs.
  autoFix: someCard('autoFix', (c, panel, p) => has(panel, 'Fix asked for', `Fix ${c.autoFix.n} of 2`) && has(p.board, `Fix ${c.autoFix.n} of 2`)),
  securityReport: someCard('securityReport', (c, panel) => has(section(panel, 'Security report'), escaped(c.securityReport.summary))),
  securityCurrent: someCard('securityCurrent', (c, panel) => has(panel, 'data-pick-security=')),
  reviewerWork: someCard('reviewerWork', (c, panel, p) => has(p.board, 'Reviewer at work, started') && has(section(panel, 'Review report'), 'Reviewer ')),
  reportFromReviewer: someCard('reportFromReviewer', (c, panel, p) => has(p.board, 'Report from the reviewer') && has(section(panel, 'Review report'), 'came from the reviewer')),
  securityFromSpecialist: someCard('securityFromSpecialist', (c, panel) => has(section(panel, 'Security report'), 'came from the security specialist')),
  reportSeen: null, // sent back with a click, never shown
  securitySeen: null,
  securitySessions: someCard('securitySessions', (c, panel) => has(section(panel, 'Sessions') || section(panel, 'Security report'), escaped(c.securitySessions[0].title))),
  together: someCard('together', (c, panel, p) => has(panel, '<p class="together">Together with ', `href="#/demo/board/${c.together[0].id}"`) && has(p.board, '>Built together · 2 tickets<')),
  plannedWith: someCard('plannedWith', (c, panel, p) => has(p.board, '>Planned together · 2 tickets<')),
  checksWait: someCard('checksWait', (c, panel, p) => c.column === 'review' && has(panel, escaped(c.checksWait.text)) && has(p.board, escaped(c.checksWait.text))),
  advisedWait: someCard('advisedWait', (c, panel, p) => has(panel, 'Advised to wait for DEMO-3', escaped(c.advisedWait.reason)) && has(p.board, '>Advised to wait for DEMO-3<') && has(p.home, 'better merged later')),
  holdsUp: someCard('holdsUp', (c, panel, p) => has(p.home, `>${c.holdsUp} ticket${c.holdsUp === 1 ? ' waits' : 's wait'} for this<`)),
  unblocks: someCard('unblocks', (c, panel) => has(section(panel, 'Unblocks'), escaped(c.unblocks[0].name))),
  epic: someCard('epic', (c, panel, p, d) => has(p.board, `<h3>${escaped(d.epics.find((e) => e.number === c.epic).name)}</h3>`)),
  brief: someCard('brief', (c, panel) => has(section(panel, 'Brief'), 'class="brief"')),
  turn: someCard('turn', (c, panel, p, d) => d.cards.some((x) => x.turn.who === 'designer') && has(p.board, 'With the designer', 'With the architect')),
  mergeBlocks: someCard('mergeBlocks', (c, panel) => has(panel, `Can't merge from here: ${escaped(c.mergeBlocks.join(' '))}`)),
  autoMerge: null, // only shown with auto-merge on, which the demo starts without: test/auto-merge.test.mjs
  ticketDoubts: null, // only for auto-merge, as autoMerge
  prSensitive: null, // the board decides with it; `sensitive` is what the page draws
  prLarge: null, // as prSensitive, with `large`
  sensitiveWhy: someCard('sensitiveWhy', (c, panel) => has(panel, `<strong>Sensitive:</strong> ${escaped(c.sensitiveWhy)}.`)),
  large: someCard('large', (c, panel) => has(panel, '<span class="flags"> · Sensitive · Large</span>')),
  largeWhy: someCard('largeWhy', (c, panel) => has(panel, `<strong>Large:</strong> ${escaped(c.largeWhy)}.`)),
  sensitiveUnsaid: someCard('sensitiveUnsaid', (c, panel) => has(panel, 'Not clear if sensitive', 'Ask the lead to write it in the ticket.')),
  unsaidMark: someCard('unsaidMark', (c, panel, p) => has(p.board, '>Not clear if sensitive</span>')),
  stars: someCard('stars', (c, panel) => has(panel, `aria-label="${c.stars} of 3 stars"`)),
};

/** Every part of a plan and of a brief: the server puts them together from files. */
const PLAN_PARTS = {
  slug: ['demo', (p) => has(p.home, 'data-fold-id="home/plan-returns"')],
  body: ['demo', (p) => has(p.home, 'the form, the label, the refund')],
  tickets: ['demo', (p) => has(p.home, '3 tickets</span>')],
  security: ['demo', (p) => has(p.home, 'Security: Returns')],
  outcomes: ['demo', (p) => has(p.home, 'class="plain outcomes"')],
  lookback: ['demo', (p) => has(p.home, 'Demo look-back.')],
  keys: null,
  lookbackAt: null, // says which look-back session wrote it, and is not shown
};
const BRIEF_PARTS = {
  slug: ['demo', (p) => has(p.home, 'data-fold-id="home/brief-returns"')],
  name: ['demo', (p) => has(p.home, 'Brief: Returns')],
  status: ['demo', (p) => has(p.home, '>Draft</span>')],
  epic: null, // empty for a brief that has no tickets yet; a brief with an epic has no card
  body: ['demo', (p) => has(p.home, 'Customers can send something back.')],
  files: ['library', (p) => has(p.home, '>lending.txt</a>')],
  updatedAt: null, // Home only says it for the brief of a new project, checked with `steps`
  answers: ['library', (p) => has(p.home, 'Anyone, when nobody waits')],
  approval: ['library', (p) => has(p.home, 'You approved it,')],
};

/* ---------- the walk ---------- */
test('the server works out the turn of a brief from the answers and approvals too', () => {
  // In the new project the user answered the question and approved: nothing of it is theirs any more.
  const loans = answers.library.cards.find((c) => c.id === 'brief-loans');
  assert.deepEqual([loans.turn.who, loans.turn.line], ['lead', 'approved, the architect has not started']);
});

const keysOf = (list) => [...new Set(list.flatMap((x) => Object.keys(x)))];
const unknown = (given, list, what) => assert.deepEqual(given.filter((k) => !(k in list)), [], `the server gives ${what} that are not in the list of this test`);

test('the server gives no part that this test does not know', () => {
  const all = Object.values(answers);
  unknown(keysOf(all), PARTS, 'parts');
  // `reportProof` and `securityProof` are empty when all is well, and only auto-merge reads them: test/report-proof.test.mjs.
  unknown(keysOf(all.flatMap((d) => d.cards)).filter((k) => !['reportProof', 'securityProof'].includes(k)), CARD_PARTS, 'parts of a ticket');
  unknown(keysOf(all.flatMap((d) => d.plans)), PLAN_PARTS, 'parts of a plan');
  unknown(keysOf(all.flatMap((d) => d.briefs)), BRIEF_PARTS, 'parts of a brief');
});

for (const [part, [project, shows]] of Object.entries(PARTS)) {
  test(`part "${part}" is given, has an example in "${project}" and is on the page`, () => {
    for (const d of Object.values(answers)) assert.ok(part in d, `the answer for "${d.id}" has no "${part}"`);
    assert.ok(filled(answers[project][part]), `"${part}" is empty in "${project}"`);
    assert.ok(shows(answers[project], pages[project]), `"${part}" is not on the page where it belongs`);
  });
}

for (const [part, shows] of Object.entries(CARD_PARTS)) {
  test(`part "${part}" of a ticket is given${shows ? ' and is on the page' : ''}`, () => {
    const { cards } = answers.demo;
    assert.ok(cards.some((c) => filled(c[part])), `no ticket of the demo shop has "${part}"`);
    if (shows) assert.ok(shows(answers.demo, pages.demo), `"${part}" is not on the page where it belongs`);
  });
}

for (const [what, list, of] of [['plan', PLAN_PARTS, (d) => d.plans], ['brief', BRIEF_PARTS, (d) => d.briefs]]) {
  for (const [part, entry] of Object.entries(list)) {
    test(`part "${part}" of a ${what} is given${entry ? ' and is on the page' : ''}`, () => {
      const all = Object.values(answers).flatMap(of);
      assert.ok(all.length && all.every((x) => part in x), `not every ${what} has "${part}"`);
      if (!entry) return;
      const [project, shows] = entry;
      assert.ok(of(answers[project]).some((x) => filled(x[part])), `"${part}" is empty in "${project}"`);
      assert.ok(shows(pages[project]), `"${part}" is not on the page where it belongs`);
    });
  }
}

/** Every part of the overview, and of one project in it. */
const OVERVIEW_PARTS = {
  projects: (o, html) => o.projects.every((p) => has(html.view, `>${p.name}</a>`)),
  readAt: (o, html) => has(html.sync, 'GitHub read'),
};
const OVERVIEW_PROJECT = {
  id: (p, html) => has(html, `href="#/${p.id}/home`),
  name: (p, html) => has(html, `>${p.name}</a>`),
  readAt: null, // the page says the oldest one, the `readAt` of the overview
  pause: (p, html) => has(html, `data-pause="${p.id}"`),
  auto: (p, html) => has(html, 'Auto-fix on'),
  atWork: (p, html) => has(html, `${p.atWork} at work`),
  cards: (p, html) => p.cards.some((c) => has(html, escaped(c.name))),
  briefs: (p, html) => has(html, 'Brief, '),
  chats: (p, html) => has(html, escaped(p.chats[0].title)),
  choices: (p, html) => has(html, 'Which payment provider should the shop start with?'),
  specQuestions: (p, html) => has(html, `Specs: ${p.specQuestions} open question`),
  baselineQuestions: (p, html) => has(html, `Security: ${p.baselineQuestions} questions about the baselines`),
  prototypeChanged: (p, html) => has(html, `Prototype: ${p.prototypeChanged.length} built story changed`, escaped(p.prototypeChanged[0].title)),
  problem: (p, html) => has(html, 'Not everything could be read', escaped(p.problem.replace(/[.\s]+$/, ''))),
};

test('every part of the overview is given and is on the page', () => {
  unknown(Object.keys(overview), OVERVIEW_PARTS, 'parts of the overview');
  unknown(keysOf(overview.projects), OVERVIEW_PROJECT, 'parts of a project in the overview');
  for (const [part, shows] of Object.entries(OVERVIEW_PARTS)) {
    assert.ok(filled(overview[part]), `the overview has no "${part}"`);
    assert.ok(shows(overview, overviewPage), `"${part}" is not on the overview`);
  }
  for (const [part, shows] of Object.entries(OVERVIEW_PROJECT)) {
    assert.ok(overview.projects.every((p) => part in p), `not every project of the overview has "${part}"`);
    const example = overview.projects.find((p) => filled(p[part]));
    assert.ok(example, `no project of the overview has "${part}"`);
    if (shows) assert.ok(shows(example, overviewPage.view), `"${part}" is not on the overview`);
  }
});

test('the project that cannot be read opens with what could not be read, and no error of the board', async () => {
  assert.deepEqual(answers.orchard.problems.slice(0, 1), ['GitHub did not answer for example/orchard.']);
  assert.match(pages.orchard.problems, /GitHub did not answer for example\/orchard\./);
  assert.doesNotMatch(pages.orchard.problems, /The board hit an error/);
  assert.equal(said, '');
});

test('the project with many finished tickets shows the last 14 days, and Home has no reviews', () => {
  assert.match(pages.lantern.team, /21 finished tickets <span class="muted">· next to [^<]*19 finished tickets/);
  assert.match(pages.lantern.team, /3 tickets went back to the coder after a review\./);
  assert.match(pages.lantern.team, /Before: 10 of 19\./);
  assert.match(pages.lantern.team, /1 ticket had no report and is not counted/);
  assert.match(pages.lantern.team, /Comes back the most: <strong>/);
  assert.match(pages.lantern.team, /3 found after merging\. Before: 1\./);
  assert.match(pages.lantern.team, /At least 10 tickets had one\. Before: at least 2 of 19\./);
  assert.match(pages.lantern.team, /Waiting<\/span> <span class="tm-verdict is-worse">.*Merge conflicts<\/span> <span class="tm-verdict is-worse">.*Repair rounds<\/span> <span class="tm-verdict is-better">.*Findings in reviews<\/span> <span class="tm-verdict"><span aria-hidden="true">=<\/span>.*Bugs found<\/span> <span class="tm-verdict">Too few to compare/s);
  assert.match(pages.demo.team, /Too few to compare/);
  assert.match(pages.lantern.home, /<p class="tm-worse">Work waits longer than before and more tickets had a merge conflict\. <a /);
  assert.doesNotMatch(pages.demo.home, /tm-worse/);
  assert.match(pages.lantern.home, /Which agents are working right now stands on/);
  // Per plan (AB-134): the finished plan with the newest merge first, with its look-back and its tickets.
  assert.match(pages.lantern.plans, /<h2 id="plan-name" tabindex="-1">Order mails<\/h2>.*What the architect learned.*Built twice.*The 8 tickets/s);
  assert.match(pages.lantern.plans, /id="pp-pick-delivery-choices".*5 of 6 done/s);
  assert.match(pages.lantern.plans, /id="pp-pick-shop-on-a-phone"/);
  // Home links to each plan of "Per plan" in place of its look-back (AB-336).
  assert.match(pages.lantern.home, /<summary id="home-plan-order-mails">Plan: Order mails/);
  assert.match(pages.lantern.home, /href="#\/lantern\/plans\?plan=order-mails" data-want-spot="plan-name">Numbers and look-back</);
  // The server hands the times and the tokens to the numbers of the plans.
  assert.match(pages.lantern.plans, /Most on you: \d+ days of the.*Only here: 1.*[0-9.]+ M new\./s);
  assert.match(pages.lantern.team, /16 of 21 tickets waited more than a day\. .{0,60}Before: 6 of 19\./);
  assert.match(pages.demo.team, /Merge conflicts<\/span> <span class="tm-says">None seen\./);
  for (const page of [pages.demo, pages.lantern]) assert.doesNotMatch(page.home, /home\/reviews|class="stats"/);
});

/* ---------- what the demo serves and keeps ---------- */
test('the demo serves the design and the file of a brief that the page links to', async () => {
  assert.match(await (await fetch('/designs/demo/checkout/checkout.html')).text(), /Invented screen of the demo shop/);
  assert.equal((await (await fetch('/api/projects/library/files/library/lending.txt')).json()).text, 'Ask, borrow, bring back.');
});

test('saving a file in the demo is refused', async () => {
  const { url } = await fetch('/api/projects');
  const origin = new URL(url).origin;
  const res = await fetch('/api/projects/library/files/loans/add', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'loans.txt', text: 'Invented.' }) });
  assert.equal(res.status, 409);
  assert.equal(await res.text(), 'The demo keeps no files.');
});

// After the walk: every project, its file and its design have been asked for.
test('running the demo leaves nothing in data/', () => {
  assert.equal(existsSync(join(copy, 'data')), false);
});

/* ---------- the numbers ---------- */
test('no number of a ticket, pull request, report or idea is used twice in the demo', (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const before = process.env.AGENT_BOARD_DEMO_STILL;
  t.after(() => (before === undefined ? delete process.env.AGENT_BOARD_DEMO_STILL : (process.env.AGENT_BOARD_DEMO_STILL = before)));
  delete process.env.AGENT_BOARD_DEMO_STILL;
  const demo = demoProject();
  // What the clicks of the demo add: two ideas, two requests with their issue, and later their pull requests. Past 20 seconds a card moves too.
  demo.addIdea('Offer a gift card');
  demo.addIdea('Show the opening hours');
  const requestIssues = [1, 2].map((n) => {
    const { number } = demo.requestIssue({});
    demo.request({ n: n + 1, at: new Date(now).toISOString(), kind: 'change', tab: 'adr', path: 'docs/adr/0001-use-email-for-sign-in.md', title: 'T', text: 'Invented.', issue: number });
    return number;
  });
  now += 25_000;
  const { issues, prs } = demo.github();
  const reports = [...Object.entries(demo.reports()), ...Object.entries(demo.security())];
  // A report of a pull request of the demo shares that pull request's number. An invented older one has a number to itself.
  const older = [...new Set(reports.filter(([, r]) => r.summary.startsWith('Demo report of an invented pull request')).map(([n]) => Number(n)))];
  assert.ok(older.length);
  for (const [n, r] of reports) assert.equal(r.pr, Number(n));
  const numbers = [...issues.map((i) => i.number), ...prs.map((p) => p.number), ...older, ...requestIssues, ...demo.requests().slice(0, 1).map((r) => r.issue)];
  assert.ok(issues.filter((i) => i.number >= 500).length >= 2, 'the two typed ideas are there');
  assert.deepEqual(numbers.filter((n, i) => numbers.indexOf(n) !== i), []);
  // The ticket that waits for its first review has no old report.
  const first = prs.find((p) => p.closes.includes(5));
  assert.ok(first && !demo.reports()[first.number] && !demo.security()[first.number]);
});

test('a ticket of the demo shop explains each finding at its tick box and in the finding itself', () => {
  const panels = Object.values(pages.demo.tickets);
  for (const text of ['What it means · the reviewer would do it now', 'What it means · the reviewer would leave it', 'What it means · the security specialist would do it now', '<h4>If you leave it</h4>', '<h4>Why it can wait</h4>', '<h4>Why it matters</h4>']) {
    assert.ok(panels.some((panel) => panel.includes(text)), text);
  }
});

test('the card, the row on Home, the row on the overview and the panel give one verdict, red for an important security finding', () => {
  // Home draws only the first rows, so the four places are compared on DEMO-2, which stands near the top.
  const of = (key) => answers.demo.cards.find((c) => c.key === key);
  const piece = (html, start) => html.split(start).slice(1).map((s) => s.slice(0, s.indexOf('</li>'))).join('');
  const onBoard = (c) => piece(pages.demo.board, `href="#/demo/board/${c.id}">`);
  const row = (html, c) => piece(html, `<li class="verdict"><a href="#/demo/home/${c.id}">`);
  const same = (ticket, places) => {
    const verdict = verdictHtml(ticket);
    assert.match(verdict, /Would not merge yet.*Security: 1 important finding is still open\./);
    for (const [name, html] of Object.entries(places)) {
      assert.ok(html.includes(verdict), `${ticket.key} ${name}`);
      assert.ok(!html.includes('verdict-yes'), `${ticket.key} ${name}`);
    }
  };
  const first = of('DEMO-2');
  same(first, { card: onBoard(first), home: row(pages.demo.home, first), overview: row(overviewPage.view, first), panel: pages.demo.tickets[first.id] });
  // Here the reviewer would merge: security alone turns it red.
  const would = of('DEMO-13');
  assert.equal(would.report.wouldMerge, true);
  same(would, { card: onBoard(would), panel: pages.demo.tickets[would.id] });
});

test('"Give priority" also works on the other projects of the demo', async () => {
  const id = PROJECTS.find((p) => p !== 'demo' && answers[p].epics.some((e) => e.takesPriority));
  assert.ok(id, 'no other project of the demo has an epic that can have priority');
  const { number } = answers[id].epics.find((e) => e.takesPriority);
  const post = (epic) => fetch(`/api/projects/${id}/priority`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ epic }) });
  const chosen = async () => (await (await fetch(`/api/projects/${id}`)).json()).priority?.epic ?? null;
  assert.equal((await post(number)).status, 200);
  assert.equal(await chosen(), number);
  await post(null);
  assert.equal(await chosen(), null);
});

test('the demo gives the screenshot of its report, and no other file of it', async () => {
  const shot = await fetch('/tests/demo/2/day-picker.png');
  assert.deepEqual([shot.status, shot.headers.get('content-type')], [200, 'image/png']);
  assert.equal(Buffer.from(await shot.arrayBuffer()).subarray(1, 4).toString(), 'PNG');
  assert.equal((await fetch('/tests/demo/2/other.png')).status, 404);
});
