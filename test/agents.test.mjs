// Who works on what, for the tab Team (AB-123): the state, the role and the work of a session. Invented sessions only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentsOf, atWorkOf, pauseWithAgents, stateOf, teamOfPage } from '../src/agents.mjs';
import { cutTitle, titleOf } from '../src/session-titles.mjs';

const NOW = Date.parse('2026-05-04T12:00:00Z');
const ago = (minutes) => NOW - minutes * 60_000;
const LONG = 'A customer can send back every single thing they ever ordered from us';
const session = (id, title, over = {}) => ({ id, title, link: `claude://x/${id}`, isArchived: false, lastActivityAt: ago(20), lastTurn: null, waiting: false, turnOpenAt: null, writtenAt: ago(20), ...over });
const card = (n, column, over = {}) => ({ id: String(n), number: n, key: `LS-${n}`, name: `Ticket ${n}`, column, pr: null, sessions: [], ...over });
const CARDS = [card(1, 'building'), card(2, 'review'), card(3, 'prereview', { pr: { number: 30 } }), card(4, 'review', { pr: { number: 40 } }), card(5, 'building')];
const state = (title, over) => stateOf(session('a', title, over), CARDS, NOW);
const of = (sessions, over = {}) => agentsOf({ sessions, cards: CARDS, now: NOW, ...over });
const one = (title, over, more) => of([session('a', title, { turnOpenAt: ago(1), ...over })], more).agents[0];

test('a turn that is open is at work while its transcript is written, however long ago the last activity was', () => {
  assert.equal(state('Any chat', { turnOpenAt: ago(180), lastActivityAt: ago(180), writtenAt: ago(20) }), 'work');
  assert.equal(state('Any chat', { turnOpenAt: ago(180), lastActivityAt: ago(180), writtenAt: ago(60) }), 'work');
  assert.equal(state('Any chat', { turnOpenAt: ago(180), lastActivityAt: ago(180), writtenAt: ago(61) }), null);
  assert.equal(state('LS-1 · Ticket 1', { turnOpenAt: ago(180), lastActivityAt: ago(180), writtenAt: ago(61) }), 'quiet');
  // The question of an earlier turn does not count while the next one runs.
  assert.equal(state('Any chat', { turnOpenAt: ago(1), waiting: true, lastTurn: 'blocked' }), 'work');
  // Its transcript was not found: the start of the turn decides.
  assert.equal(state('Any chat', { turnOpenAt: ago(20), writtenAt: null, lastTurn: 'completed' }), 'work');
});

test('without an open turn the last 5 minutes decide, unless the last turn ended', () => {
  assert.equal(state('Any chat', { lastActivityAt: ago(5) }), 'work');
  assert.equal(state('Any chat', { lastActivityAt: ago(6) }), null);
  assert.equal(state('Any chat', { lastActivityAt: ago(1), lastTurn: 'completed' }), null);
  assert.equal(state('Plan: Gift wrapping', { lastActivityAt: ago(1), lastTurn: 'completed' }), null);
});

test('a session whose last turn ended with a question waits for you, and an archived one is never listed', () => {
  assert.equal(state('Any chat', { waiting: true, lastTurn: 'blocked', lastActivityAt: ago(1) }), 'waits');
  for (const over of [{ waiting: true }, { turnOpenAt: ago(1) }, { lastActivityAt: ago(1) }]) assert.equal(state('LS-1 · Ticket 1', { ...over, isArchived: true }), null);
});

test('who says nothing is quiet only while the work is not finished', () => {
  assert.equal(state('LS-1 · Ticket 1'), 'quiet');
  assert.equal(state('LS-1 · Ticket 1', { lastTurn: 'completed' }), 'quiet');
  assert.equal(state('LS-2 · Ticket 2'), null, 'the ticket is in your review');
  assert.equal(state('LS-2, LS-5 · Two things'), 'quiet', 'one of the two is still being built');
  assert.equal(state('LS-99 · Not on this board'), null);
  assert.equal(state('Review of PR #30', { lastTurn: 'completed' }), 'quiet');
  for (const lastTurn of [null, 'completed']) assert.equal(state('Security review of PR #30', { lastTurn }), 'quiet');
  for (const lastTurn of [null, 'completed']) assert.equal(state('Security review of PR #40', { lastTurn }), null);
  assert.equal(state('Review of PR #40'), null);
  assert.equal(state('Reviewer standing by (ticket 3)'), 'coder');
  assert.equal(state('Reviewer standing by (ticket 1)'), 'coder', 'its pull request is still to come');
  for (const title of ['Plan: Gift wrapping', 'Design: Gift wrapping', 'Look-back: Lemon Shop', 'Request 4: Change a rule']) {
    assert.equal(state(title), 'quiet', title);
    assert.equal(state(title, { lastTurn: 'blocked' }), 'quiet', title);
    for (const lastTurn of ['completed', 'review_ready']) assert.equal(state(title, { lastTurn }), null, title);
  }
  assert.equal(state('Try a new footer'), null, 'nobody knows its work, so not that it is unfinished either');
});

test('each title of the team gives the role and the work, also when it was cut off', () => {
  const briefs = [{ slug: 'returns', name: LONG }, { slug: 'gifts', name: 'Gift wrapping' }];
  const designs = [{ id: 'gift-look', title: 'How gifts look', brief: 'gifts' }];
  const requests = [{ n: 4, tab: 'adr', title: LONG }, { n: 5, tab: 'design', title: 'Colours' }];
  const read = (title) => {
    const { role, work } = one(cutTitle(title), {}, { briefs, designs, requests });
    return [role, work?.items?.map((i) => `${i.kind} ${i.id}`).join(', ') ?? work?.name ?? work];
  };
  assert.deepEqual(read(titleOf('plan', LONG)), ['architect', 'brief returns']);
  assert.deepEqual(read(titleOf('securityPlan', LONG)), ['security', 'brief returns']);
  assert.deepEqual(read(titleOf('test', LONG)), ['tester', 'brief returns']);
  assert.deepEqual(read(titleOf('design', LONG)), ['designer', 'brief returns']);
  assert.deepEqual(read(titleOf('design', 'Gift wrapping')), ['designer', 'design gift-look']);
  assert.deepEqual(read(titleOf('design', 'How gifts look')), ['designer', 'design gift-look']);
  assert.deepEqual(read(titleOf('design', `LS-1 · ${LONG}`)), ['designer', 'ticket 1']);
  assert.deepEqual(read(titleOf('ticket', `LS-1 · ${LONG}`)), ['coder', 'ticket 1']);
  assert.deepEqual(read(titleOf('ticket', `LS-1, LS-5 · ${LONG}`)), ['coder', 'ticket 1, ticket 5']);
  assert.deepEqual(read(titleOf('review', 30)), ['reviewer', 'ticket 3']);
  assert.deepEqual(read(titleOf('securityReview', 40)), ['security', 'ticket 4']);
  assert.deepEqual(read(titleOf('standBy', 5)), ['reviewer', 'ticket 5']);
  assert.deepEqual(read(titleOf('request', { n: 4, title: LONG })), ['architect', `Request 4: ${LONG}`]);
  assert.deepEqual(read(titleOf('request', { n: 5, title: 'Colours' })), ['designer', 'Request 5: Colours']);
  assert.deepEqual(read(titleOf('request', { n: 6, title: 'Gone' })), [null, 'Request 6: Gone']);
  assert.deepEqual(read(titleOf('numberedTest', { n: 3, name: 'Lemon Shop' })), ['tester', 'Test 3']);
  const project = { map: 'architect', context: 'architect', lookback: 'architect', stories: 'architect', security: 'security', threatModel: 'security', baselines: 'security', status: 'scrum' };
  for (const [job, role] of Object.entries(project)) {
    const [found, name] = read(titleOf(job, 'Lemon Shop'));
    assert.equal(found, role, job);
    assert.match(name, /^The /, job);
  }
});

test('the work of a designer is the design, found by its folder too and called by its title', () => {
  const look = (title, design) => one(title, {}, { designs: [design] }).work?.items;
  const design = { id: 'gift-look', title: 'How gifts look', brief: null };
  const found = [{ kind: 'design', id: 'gift-look', key: null, name: 'How gifts look' }];
  assert.deepEqual(look('Design: gift-look', design), found);
  assert.deepEqual(look('Design: How gifts look', design), found);
  assert.deepEqual(look('Design: gift-look', { id: 'gift-look' }), [{ ...found[0], name: 'gift-look' }], 'a design without a title');
});

test('a role or a work that the title and the branch do not say is not known, never guessed', () => {
  const two = [{ slug: 'a', name: `${LONG}, the first` }, { slug: 'b', name: `${LONG}, the second` }];
  assert.equal(one(cutTitle(titleOf('plan', two[0].name)), {}, { briefs: two }).work, null, 'two briefs fit what is left of the title');
  assert.equal(one('LS-99 · Not on this board').work, null);
  assert.equal(one('LS-99 · Not on this board').role, 'coder');
  const loose = one('Try a new footer');
  assert.deepEqual([loose.role, loose.work, loose.name], [null, null, 'Try a new footer']);
  // The board shows this session at the ticket already, by its branch.
  const byBranch = one('Try a new footer', {}, { cards: [card(7, 'building', { sessions: [{ id: 'a' }] }), card(8, 'building', { sessions: [{ id: 'b' }] })] });
  assert.deepEqual([byBranch.role, byBranch.work.items.map((i) => i.key)], [null, ['LS-7']]);
});

test('the lead is a chat of the user that started sessions here, or one with the name of the team', () => {
  const role = (title, over, more) => one(title, over, more).role;
  assert.equal(role('Lemon things', { chat: true, startedSessions: true }), 'lead');
  assert.deepEqual(one('Lemon things', { chat: true, startedSessions: true }).work, { kind: 'several' });
  assert.equal(role('Team LS', { chat: true }, { code: 'LS' }), 'lead');
  assert.equal(role('team ls', { chat: true }, { code: 'LS' }), 'lead');
  assert.equal(role('Team LS', { chat: true }), null);
  assert.equal(role('Team null', { chat: true }), null, 'a project without a code');
  assert.equal(role('Team LS and more', { chat: true }, { code: 'LS' }), null);
  assert.equal(role('Lemon things', { chat: true }), null);
  assert.equal(role('Lemon things', { startedSessions: true }), null, 'a session that another one started');
  assert.equal(role('LS-1 · Ticket 1', { chat: true, startedSessions: true }), 'coder');
});

test('who waits for you comes first, then who is at work, then who is quiet, the newest first in each', () => {
  const list = of([
    session('quiet', 'LS-1 · Ticket 1', { lastActivityAt: ago(90), writtenAt: ago(90) }),
    session('work-old', 'Any chat', { turnOpenAt: ago(40), lastActivityAt: ago(2), writtenAt: ago(30) }),
    session('done', 'LS-2 · Ticket 2'),
    session('work-new', 'Any chat', { turnOpenAt: ago(50), lastActivityAt: ago(50), writtenAt: ago(1) }),
    session('waits-old', 'Any chat', { waiting: true, lastActivityAt: ago(300), writtenAt: ago(300) }),
    session('waits-new', 'Any chat', { waiting: true, lastActivityAt: ago(200), writtenAt: ago(200) }),
  ]);
  assert.deepEqual(list.agents.map((a) => [a.id, a.state]), [['waits-new', 'waits'], ['waits-old', 'waits'], ['work-new', 'work'], ['work-old', 'work'], ['quiet', 'quiet']]);
  assert.deepEqual(list.agents.map((a) => a.since), [ago(200), ago(300), ago(1), ago(2), ago(90)]);
  assert.equal(list.last, null);
});

test('with nobody at work the one that was active last is named, and without sessions nothing is known', () => {
  const none = of([session('old', 'LS-2 · Ticket 2', { lastActivityAt: ago(900), writtenAt: ago(900) }), session('new', 'Review of PR #40', { isArchived: true })]);
  assert.deepEqual([none.found, none.agents], [true, []]);
  assert.deepEqual([none.last.id, none.last.role, none.last.since, none.last.work.items[0].id], ['new', 'reviewer', ago(20), '4']);
  assert.deepEqual(of([]), { found: true, agents: [], last: null });
  assert.deepEqual(of([session('a', 'Any chat', { turnOpenAt: ago(1) })], { found: false }), { found: false, agents: [], last: null });
});

test('nothing of what is said in a session goes to the page', () => {
  const SAID = 'Shall I remove the old basket?';
  const secret = { waiting: true, waitsFor: SAID, needsAction: SAID, cwd: '/work/secret', branch: 'b', spawnedBy: 'lead' };
  const list = of([session('a', 'LS-1 · Ticket 1', secret)]);
  assert.equal(list.agents[0].state, 'waits');
  assert.deepEqual(Object.keys(list.agents[0]).sort(), ['id', 'link', 'name', 'role', 'since', 'state', 'work']);
  assert.doesNotMatch(JSON.stringify([list, of([session('a', 'LS-2 · Ticket 2', { ...secret, waiting: false })])]), /basket|secret/);
});

test('the number at work counts who is at work on Team, and without the sessions there is no number', () => {
  const sessions = [session('a', 'Any chat', { turnOpenAt: ago(1) }), session('b', 'Any chat', { waiting: true }), session('c', 'LS-1 · Ticket 1'), session('d', 'Any chat', { turnOpenAt: ago(2) })];
  assert.equal(atWorkOf(of(sessions)), 2);
  assert.equal(atWorkOf(of([])), 0);
  assert.equal(atWorkOf(of(sessions, { found: false })), undefined);
});

test('the page gets the agents of the project, and hears when a session could not be read', () => {
  const local = { found: true, teamSessions: [session('a', 'Team LS', { chat: true, turnOpenAt: ago(1) }), session('b', 'Plan: Gifts'), session('c', 'Request 4: Colours'), session('d', 'Design: How gifts look', { lastActivityAt: ago(30), writtenAt: ago(30) })], briefs: [{ slug: 'gifts', name: 'Gifts' }], requests: [{ n: 4, tab: 'design', title: 'Colours' }], unreadAt: 0 };
  const read = (over) => teamOfPage({ project: { code: 'LS' }, local: { ...local, ...over }, cards: CARDS, designs: [{ id: 'gift-look', title: 'How gifts look' }], now: NOW });
  assert.deepEqual(read().agents.map((a) => [a.role, a.state]), [['lead', 'work'], ['architect', 'quiet'], ['designer', 'quiet'], ['designer', 'quiet']]);
  assert.equal(read().agents[1].work.items[0].id, 'gifts');
  assert.equal(read().agents[3].work.items[0].id, 'gift-look');
  // Without sessions on this computer it is not known who works, which is not the same as nobody.
  assert.deepEqual(read({ found: false, teamSessions: [] }), { found: false, agents: [], last: null });
  assert.equal('unread' in read(), false);
  assert.equal(read({ unreadAt: 5 }).unread, true);
});

test('the line about a pause names whoever is at work on Team, and never says that nobody is', () => {
  const team = of([session('a', 'LS-1 · Ticket 1', { turnOpenAt: ago(50), writtenAt: ago(1) }), session('b', 'LS-5 · Ticket 5')]);
  const PAUSE = { paused: true, notes: [] };
  const a = { id: 'a', title: 'LS-1 · Ticket 1', link: 'claude://x/a' };
  assert.deepEqual(pauseWithAgents({ ...PAUSE, stands: { kind: 'still' } }, team), { ...PAUSE, stands: { kind: 'work', at: [a] } });
  assert.deepEqual(pauseWithAgents({ ...PAUSE, stands: { kind: 'unknown', why: 'x' } }, team).stands, { kind: 'work', at: [a] });
  // Its own rule counts more widely: whoever it names stays, each once.
  const b = { id: 'b', title: 'LS-5 · Ticket 5', link: 'claude://x/b' };
  assert.deepEqual(pauseWithAgents({ ...PAUSE, stands: { kind: 'work', at: [b, a] } }, team).stands.at, [b, a]);
  assert.deepEqual(pauseWithAgents({ ...PAUSE, stands: { kind: 'work', at: [b] } }, team).stands.at, [b, a]);
  for (const pause of [{ paused: false }, { ...PAUSE, stands: null }]) assert.equal(pauseWithAgents(pause, team), pause);
  const still = { ...PAUSE, stands: { kind: 'still' } };
  assert.equal(pauseWithAgents(still, of([session('b', 'LS-5 · Ticket 5')])), still);
});

test('a reviewer who stands by waits for the coder and never for you, and is not listed once the ticket is done', () => {
  const asks = { waiting: true, lastTurn: 'blocked' };
  for (const title of ['Reviewer standing by (ticket 1)', 'Reviewer standing by (ticket 3)', 'Reviewer standing by for the next one']) {
    for (const over of [asks, { ...asks, lastActivityAt: ago(1) }, { waiting: true, lastActivityAt: ago(1) }, { lastTurn: 'completed' }, {}]) assert.equal(state(title, over), 'coder', title);
    assert.equal(state(title, { turnOpenAt: ago(1) }), 'work');
    assert.equal(state(title, { lastActivityAt: ago(1) }), 'work');
  }
  const done = [card(7, 'done')];
  for (const more of [asks, {}]) assert.equal(stateOf(session('a', 'Reviewer standing by (ticket 7)', more), done, NOW), null);
  assert.equal(state('Review of PR #30', asks), 'waits', 'a reviewer who has started does wait for you');
  const team = of([session('s', 'Reviewer standing by (ticket 1)', asks), session('q', 'LS-5 · Ticket 5', { lastActivityAt: ago(8), writtenAt: ago(8) }), session('w', 'Any chat', { turnOpenAt: ago(1) })]);
  assert.deepEqual(team.agents.map((a) => `${a.id} ${a.state}`), ['w work', 's coder', 'q quiet']);
  assert.equal(team.agents[1].work.items[0].id, '1');
});

test('the lead is listed with nothing to do, only the chat active last as quiet, and it comes first among those', () => {
  const lead = (id, over = {}) => session(id, `Chat ${id}`, { chat: true, startedSessions: true, lastTurn: 'completed', ...over });
  const listed = (sessions) => of(sessions).agents.map((a) => `${a.id} ${a.state}`);
  assert.deepEqual(listed([lead('a', { lastActivityAt: ago(600), writtenAt: ago(600) })]), ['a quiet']);
  assert.deepEqual(listed([lead('a', { isArchived: true })]), []);
  assert.deepEqual(listed([lead('old', { lastActivityAt: ago(90), writtenAt: ago(90) }), lead('new', { lastActivityAt: ago(30), writtenAt: ago(30) })]), ['new quiet']);
  assert.deepEqual(listed([lead('rests'), lead('works', { turnOpenAt: ago(1) })]), ['works work', 'rests quiet']);
  assert.deepEqual(listed([lead('asks', { waiting: true, lastTurn: 'blocked' }), lead('rests')]), ['asks waits', 'rests quiet']);
  // Before a coder who was active later.
  assert.deepEqual(listed([session('coder', 'LS-1 · Ticket 1', { lastActivityAt: ago(10), writtenAt: ago(10) }), lead('a')]), ['a quiet', 'coder quiet']);
});

test('a quiet lead changes neither the number at work nor the one that waits for you', () => {
  const others = [session('w', 'Any chat', { turnOpenAt: ago(1) }), session('q', 'Review of PR #30', { waiting: true, lastTurn: 'blocked' })];
  const lead = session('l', 'Team LS', { chat: true, lastTurn: 'completed' });
  const counts = (team) => [atWorkOf(team), team.agents.filter((a) => a.state === 'waits').length];
  const without = of(others, { code: 'LS' });
  const with_ = of([...others, lead], { code: 'LS' });
  assert.deepEqual(counts(with_), counts(without));
  assert.equal(with_.agents.length, without.agents.length + 1);
});

// A run as `readRuns` gives it, with what must never reach the page.
const testRun = (session, state, minutes, over = {}) => ({ session, state, askedAt: new Date(ago(minutes)).toISOString(), ...(state === 'goes' && { since: new Date(ago(minutes)).toISOString() }), ticket: 'LS-1', commit: 'abc1234', same: 'deadbeef', light: false, name: 'x.json', pid: 4242, project: 'lemon', ...over });

test('a run that waits makes a quiet agent wait to test, and one that goes on makes it work, since when', () => {
  const rows = (runs, more = {}) => of([session('a', 'LS-1 · Ticket 1', more)], { testRuns: runs }).agents.map((a) => [a.state, a.test?.state, a.test && (NOW - a.test.since) / 60_000]);
  assert.deepEqual(rows([testRun('a', 'waits', 8)]), [['test', 'waits', 8]]);
  assert.deepEqual(rows([testRun('a', 'goes', 3)]), [['work', 'goes', 3]]);
  // A session with nothing to do is listed for its run.
  assert.deepEqual(rows([testRun('a', 'waits', 8)], { title: 'Any chat' }), [['test', 'waits', 8]]);
  assert.deepEqual(rows([testRun('a', 'goes', 3)], { title: 'Any chat' }), [['work', 'goes', 3]]);
  // At work on something else, it stays at work.
  assert.deepEqual(rows([testRun('a', 'waits', 8)], { turnOpenAt: ago(1) }), [['work', 'waits', 8]]);
  // Waiting for you stays so.
  for (const state of ['waits', 'goes']) assert.deepEqual(rows([testRun('a', state, 8)], { waiting: true, lastTurn: 'blocked' }), [['waits', state, 8]]);
  assert.deepEqual(rows([testRun('a', 'waits', 8)], { isArchived: true }), []);
});

test('of more runs the one that goes on counts, then the one that waits longest; cut off, ended and unnamed runs do not', () => {
  const test_ = (runs) => of([session('a', 'LS-1 · Ticket 1')], { testRuns: runs }).agents[0];
  assert.equal(test_([testRun('a', 'waits', 8), testRun('a', 'waits', 20), testRun('a', 'goes', 2)]).test.state, 'goes');
  assert.equal(test_([testRun('a', 'waits', 8), testRun('a', 'waits', 20), testRun('a', 'waits', 12)]).test.since, ago(20));
  for (const run of [testRun('a', 'cut', 5), testRun('a', 'ended', 5), testRun(undefined, 'waits', 5), testRun('b', 'goes', 5)]) {
    const row = test_([run]);
    assert.deepEqual([row.state, 'test' in row], ['quiet', false], run.state);
  }
  const lead = session('l', 'Team LS', { chat: true, lastTurn: 'completed' });
  assert.deepEqual(of([lead], { code: 'LS', testRuns: [testRun('l', 'waits', 4)] }).agents.map((a) => a.state), ['test']);
});

test('who waits to test stands after those at work, and nothing else of a run goes to the page', () => {
  const sessions = [session('q', 'LS-5 · Ticket 5'), session('r', 'Reviewer standing by (ticket 1)'), session('t', 'LS-1 · Ticket 1'), session('w', 'Any chat', { turnOpenAt: ago(1) })];
  const team = of(sessions, { testRuns: [testRun('t', 'waits', 4, { folder: '/secret', command: 'npm test', output: 'out' })] });
  assert.deepEqual(team.agents.map((a) => a.id), ['w', 't', 'r', 'q']);
  assert.deepEqual(Object.keys(team.agents[1].test).sort(), ['since', 'state']);
  assert.doesNotMatch(JSON.stringify(team), /abc1234|deadbeef|4242|secret|npm test/);
  assert.equal(teamOfPage({ project: { code: 'LS' }, local: { teamSessions: sessions, found: true, briefs: [], requests: [], testRuns: [testRun('t', 'waits', 4)] }, cards: CARDS, now: NOW }).agents[1].state, 'test');
});

test('the page gets the queue of the computer with the team, also when no session was found', () => {
  const testQueue = { runs: [testRun('t', 'waits', 4)], names: { lemon: 'Lemon' } };
  const of_ = (found) => teamOfPage({ project: { id: 'lemon', code: 'LS' }, local: { teamSessions: [], found, briefs: [], requests: [], testRuns: [], testQueue }, cards: CARDS, now: NOW });
  for (const found of [true, false]) assert.deepEqual([of_(found).tests.waiting, of_(found).tests.per[0].project], [1, 'Lemon']);
});
