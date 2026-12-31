// The tab Team (AB-123): what the page says about who works on what. Invented agents only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { teamHtml } from '../public/team-tab.js';

const ago = (minutes) => Date.now() - minutes * 60_000;
const ticket = (n) => ({ kind: 'ticket', id: String(n), key: `LS-${n}`, name: `Ticket ${n}` });
const items = (...list) => ({ kind: 'items', items: list });
const agent = (id, over = {}) => ({ id, name: `Session ${id}`, link: `claude://x/${id}`, role: 'coder', state: 'work', since: ago(4), work: items(ticket(1)), ...over });
const page = (team, over = {}, ui) => teamHtml({ id: 'lemon', name: 'Lemon Shop', problems: [], team: team && { found: true, agents: [], last: null, ...team }, ...over }, ui);
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const now = (html) => words(/<section class="tm-now".*?<\/section>/s.exec(html)[0]);
const rows = (html) => html.match(/<li class="tm-agent.*?<\/li>/gs) ?? [];

test('the tab says what it is for, and that it is no score', () => {
  const html = page({ agents: [agent('a')] });
  assert.match(html, /<h1>Team<\/h1>/);
  assert.match(words(html), /is no score for a person or an agent/);
});

test('one row per agent in the order given, with its role, state, work and since when', () => {
  const html = page({ agents: [
    agent('w', { state: 'waits', since: ago(12) }),
    agent('l', { role: 'lead', since: ago(0), work: { kind: 'several' } }),
    agent('s', { role: 'security', work: { kind: 'job', name: 'The threat model' } }),
    agent('q', { role: 'designer', state: 'quiet', since: ago(60) }),
    agent('n', { role: 'tester', state: 'quiet', since: ago(0) }),
    agent('u', { role: 'scrum', state: 'quiet', since: 0 }),
  ] });
  assert.deepEqual(rows(html).map(words), [
    'Coder Waits for you LS-1 Ticket 1 Asked 12 min ago Open in Claude : Coder, Session w',
    'Lead At work Several things at once Active just now Open in Claude : Lead, Session l',
    'Security specialist At work The threat model Active 4 min ago Open in Claude : Security specialist, Session s',
    'Designer Quiet LS-1 Ticket 1 Quiet for 1 h Open in Claude : Designer, Session q',
    'Tester Quiet LS-1 Ticket 1 Quiet since just now Open in Claude : Tester, Session n',
    'Scrum assistant Quiet LS-1 Ticket 1 Not known since when Open in Claude : Scrum assistant, Session u',
  ]);
  assert.match(now(html), /^Now 2 agents at work , 1 waits for you, 3 are quiet /);
  assert.match(now(page({ agents: [agent('a')] })), /^Now 1 agent at work Coder/);
  assert.match(now(page({ agents: [agent('a', { state: 'waits' }), agent('b', { state: 'waits' }), agent('c', { state: 'quiet' })] })), /^Now No agent is at work , 2 wait for you, 1 is quiet /);
});

test('a ticket opens on top of Team, a brief on Home and a design on Designs, each link with an id of its own', () => {
  const html = page({ agents: [
    agent('a', { work: items(ticket(1), ticket(2)) }),
    agent('b', { work: items({ kind: 'brief', id: 'gifts', key: null, name: 'Gifts' }) }),
    agent('c', { work: items({ kind: 'design', id: 'gift-look', key: null, name: 'Gift look' }) }),
    agent('d', { work: items({ kind: 'ticket', id: '9', key: null, name: 'Without a key' }) }),
  ] });
  const links = [...html.matchAll(/<a id="([^"]*)" href="([^"]*)">(.*?)<\/a>/g)].map((m) => [m[1], m[2], words(m[3])]);
  assert.deepEqual(links, [
    ['team-a-0', '#/lemon/team/1', 'LS-1 Ticket 1'],
    ['team-a-1', '#/lemon/team/2', 'LS-2 Ticket 2'],
    ['team-b-0', '#/lemon/home/brief-gifts', 'Brief Gifts'],
    ['team-c-0', '#/lemon/designs/gift-look', 'Design Gift look'],
    ['team-d-0', '#/lemon/team/9', 'Without a key'],
  ]);
  assert.match(html, /id="team-a-open" href="claude:\/\/x\/a">Open in Claude/);
  const many = rows(page({ agents: [agent('a', { work: items(...[1, 2, 3, 4, 5].map(ticket)) })] }))[0];
  assert.match(words(many), /LS-1 Ticket 1 , LS-2 Ticket 2 , LS-3 Ticket 3 and 2 more/);
});

test('a role or work that is not known says so, with the name of the session as text', () => {
  const html = page({ agents: [
    agent('a', { work: null }),
    agent('b', { role: null }),
    agent('c', { role: null, work: null, name: '<img src=x onerror=alert(1)> "footer"' }),
    agent('d', { role: 'constructor' }),
  ] });
  const said = rows(html).map((r) => words(r).replace(/ Active.*/, ''));
  assert.deepEqual(said, [
    'Coder At work Work not known “Session a”',
    'Role not known At work “Session b” LS-1 Ticket 1',
    'Role not known At work Work not known “&lt;img src=x onerror=alert(1)&gt; &quot;footer&quot;”',
    'Role not known At work LS-1 Ticket 1',
  ]);
  assert.doesNotMatch(html, /<img/);
});

test('names of tickets, jobs and sessions are made safe', () => {
  const BAD = '<b onclick="x">bad</b>';
  const html = page({ agents: [
    agent(BAD, { name: BAD, link: `claude://x/"${BAD}`, work: items({ kind: 'ticket', id: BAD, key: BAD, name: BAD }) }),
    agent('b', { work: { kind: 'job', name: BAD } }),
    agent('c', { role: null, name: BAD }),
  ] });
  assert.doesNotMatch(html, /<b onclick/);
  assert.doesNotMatch(html, /href="[^"]*"</);
});

test('nobody at work: who was last, on what and when', () => {
  const last = (over) => now(page({ last: agent('a', { since: ago(180), ...over }) }));
  assert.equal(last(), 'Now No agent is working. The last one was the coder, 3 h ago: LS-1 Ticket 1');
  assert.equal(last({ role: null, work: null, since: 0 }), 'Now No agent is working. The last one was an agent whose role is not known, not known when: Work not known “Session a”');
  assert.equal(now(page({})), 'Now No agent is working. No session of this project was found.');
});

test('no sessions found is "Not known" with the reason, never nobody', () => {
  for (const html of [page({ found: false }), page(null)]) {
    assert.match(now(html), /^Now Not known The board found no sessions of Claude on this computer/);
    assert.doesNotMatch(now(html), /No agent/);
  }
});

test('what could not be read is said, with agents and without', () => {
  const said = /could not read everything just now/;
  for (const team of [{ agents: [agent('a')] }, {}]) {
    assert.match(now(page(team, { problems: ['GitHub did not answer.'] })), said);
    assert.match(now(page({ ...team, unread: true })), said);
    assert.doesNotMatch(now(page(team)), said);
  }
});

test('how it is counted is folded, and stays open when you opened it', () => {
  const html = page({ agents: [agent('a')] });
  assert.match(html, /<details class="rest" data-fold-id="team\/counted"><summary>How this is counted<\/summary>/);
  assert.match(page({}, {}, { folds: { 'team/counted': true } }), /data-fold-id="team\/counted" open>/);
  assert.match(html, /a “Quiet” lead has nothing to do at this moment, or is waiting for its team\./);
  assert.match(html, /A reviewer who stands by “Waits for the coder” whenever it is not at work: there is nothing for you to do\./);
  assert.match(words(html), /it can be stopped, or waiting for something/);
  assert.match(words(html), /The lead may answer it too/);
  assert.match(words(html), /never what is said in it/);
  assert.match(words(html), /can still hold a merge/);
  // The page and `status` can say something else for a while, so that is said.
  assert.match(words(html), /On a pause the line under the tabs also names whoever is at work here\. The command status goes by the older rule/);
});

test('a reviewer who stands by waits for the coder, in the quiet look, and is counted apart from who waits for you', () => {
  const reviewer = (id) => agent(id, { role: 'reviewer', state: 'coder', since: ago(12) });
  const one = page({ agents: [agent('a'), reviewer('r'), agent('q', { state: 'quiet' })] });
  assert.equal(words(rows(one)[1]), 'Reviewer Waits for the coder LS-1 Ticket 1 Last active 12 min ago Open in Claude : Reviewer, Session r');
  assert.match(rows(one)[1], /^<li class="tm-agent is-quiet">/);
  assert.match(now(one), /^Now 1 agent at work , 1 waits for the coder, 1 is quiet /);
  assert.match(now(page({ agents: [reviewer('r'), reviewer('s')] })), /^Now No agent is at work , 2 wait for the coder /);
  assert.doesNotMatch(now(one), /for you/);
});

test('an agent says that it waits to test or is testing, and since when, and it is counted after those at work', () => {
  const html = page({ agents: [
    agent('w', { state: 'waits', since: ago(12), test: { state: 'waits', since: ago(3) } }),
    agent('t', { test: { state: 'goes', since: ago(9) } }),
    agent('a'),
    agent('q', { state: 'test', test: { state: 'waits', since: ago(14) } }),
    agent('n', { state: 'test', test: { state: 'waits', since: ago(0) } }),
  ] });
  const said = rows(html).map((r) => words(r).replace(/ Open in Claude.*/, ''));
  assert.deepEqual(said, [
    'Coder Waits for you LS-1 Ticket 1 Asked 12 min ago, a test run waits',
    'Coder At work LS-1 Ticket 1 Testing for 9 min',
    'Coder At work LS-1 Ticket 1 Active 4 min ago',
    'Coder Waits to test LS-1 Ticket 1 In the queue for 14 min',
    'Coder Waits to test LS-1 Ticket 1 In the queue since just now',
  ]);
  assert.match(rows(html)[3], /^<li class="tm-agent is-quiet">/);
  assert.match(now(html), /^Now 2 agents at work , 2 wait to test, 1 waits for you /);
  assert.match(now(page({ agents: [agent('q', { state: 'test', test: { state: 'waits', since: ago(1) } })] })), /^Now No agent is at work , 1 waits to test /);
  assert.match(words(html), /“Waits to test” means that a test run of the session, heavy or light, waits for its turn/);
});

test('a line says how many test runs go on and wait, and a fold lists them in order; nothing when there are none', () => {
  const tests = (over) => ({ going: 2, waiting: 7, per: [{ project: 'Lemon', going: 2, waiting: 7 }], busy: false, unread: false,
    list: [{ ticket: '<i>LS-1</i>', id: 1, project: 'Lemon', since: ago(3), goes: true, light: false }, { ticket: '<u>PL-2</u>', project: '<b>Plum</b>', since: ago(0), goes: false, light: true }], ...over });
  const withTests = (over, more) => page({ agents: [agent('a')], tests: tests(over), ...more });
  const html = withTests();
  assert.match(words(html), /Tests: 2 runs going on, 7 waiting on this computer\. /);
  assert.doesNotMatch(words(html), /computer is busy|could not be read/);
  assert.match(words(html), /LS-1&lt;\/i&gt; · Lemon · going on for 3 min/);
  assert.match(words(html), /PL-2&lt;\/u&gt; · &lt;b&gt;Plum&lt;\/b&gt; · waiting since just now · light/);
  assert.doesNotMatch(html, /<i>LS|<b>Plum|<u>PL/);
  assert.equal(html.match(/id="team-run-1-0"/g).length, 1);
  // The name of a link stays when the runs before it are gone.
  const later = [{ ticket: 'LS-9', id: 9, project: 'Lemon', since: ago(5), goes: true, light: false }, { ticket: 'LS-1', id: 1, project: 'Lemon', since: ago(3), goes: false, light: false }, { ticket: 'LS-1', id: 1, project: 'Lemon', since: ago(1), goes: false, light: true }];
  assert.deepEqual(withTests({ list: later }).match(/team-run-[\w-]+/g), ['team-run-9-0', 'team-run-1-0', 'team-run-1-1']);
  assert.match(html, /<details class="rest" data-fold-id="team\/tests">/);
  assert.match(words(withTests({ per: [{ project: 'Lemon', going: 2, waiting: 3 }, { project: 'Plum', going: 0, waiting: 4 }] })), /on this computer: Lemon 2 going on and 3 waiting, Plum 4 waiting\./);
  assert.match(withTests({ per: [{ project: 'Lemon', going: 2, waiting: 3 }, { project: '<s>Fig</s>', going: 0, waiting: 4 }] }), /, &lt;s&gt;Fig&lt;\/s&gt; 4 waiting\./);
  assert.match(words(withTests({ going: 1, waiting: 0 })), /Tests: 1 run going on, none waiting on this computer\./);
  assert.match(words(withTests({ going: 0, waiting: 1 })), /Tests: 1 run waiting on this computer\./);
  assert.match(words(withTests({ busy: true })), /A run waits though a place is free: the computer is busy\./);
  assert.match(words(withTests({ unread: true })), /A test run could not be read, so there can be more\./);
  assert.match(words(withTests({ going: 0, waiting: 0, list: [], per: [], unread: true })), /Tests: a run could not be read, so the board can’t say what waits\./);
  assert.doesNotMatch(words(withTests({ going: 0, waiting: 0, list: [], per: [] })), /Tests:/);
  assert.doesNotMatch(words(page({ agents: [agent('a')] })), /Tests:/);
  // A fold that was opened stays open, and a time that is not known is said as such.
  assert.match(teamHtml({ id: 'lemon', team: { found: true, agents: [], last: null, tests: tests() } }, { folds: { 'team/tests': true } }), /<details class="rest" data-fold-id="team\/tests" open>/);
  assert.match(words(withTests({ list: [{ ticket: 'LS-1', project: 'Lemon', since: 0, goes: false, light: false }] })), /waiting since when not known/);
  assert.match(words(page({ found: false, agents: [], last: null, tests: tests() })), /found no sessions of Claude.*Tests: 2 runs going on/);
  // Also when nobody is listed.
  assert.match(words(page({ agents: [], last: null, tests: tests() })), /Tests: 2 runs going on/);
});

test('the tab names every source, holds the last 14 days under "Now" and explains their words', () => {
  const html = page({});
  assert.match(html, /Source: [^<]*sessions of Claude and the test runs on this computer[^<]*review reports\./);
  assert.ok(html.indexOf('class="tm-days"') > html.indexOf('class="tm-now"'));
  assert.match(words(html), /can add up to more than the total\..*closed without a merge don’t count\./);
});
