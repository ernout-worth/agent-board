// What Home says about the team (AB-133): one line when something is clearly worse, and how many agents are at work.
// Every ticket and number here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocksHtml } from '../public/home-blocks.js';
import { sentences } from '../public/stands-out.js';
import { teamHtml as teamTabHtml } from '../public/team-tab.js';

const R = { project: 'shop', view: 'home' };
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.:,])/g, '$1').trim();
const project = (over = {}) => ({ id: 'shop', name: 'Shop', repo: 'example/shop', cards: [], briefs: [], epics: [], plans: [], chats: [], choices: [], problems: [], notices: [], team: { found: true, agents: [] }, ...over });
const home = (over) => blocksHtml(project(over), R, { waiting: '' });
const SUBJECTS = ['waiting', 'conflicts', 'rounds', 'findings', 'bugs'];
const parties = Object.fromEntries(['you', 'reviewer', 'coder', 'ticket'].map((p) => [p, { ms: p === 'you' ? 5 : 0 }]));
/** The numbers with these subjects 'more' and every other one `rest`. */
const numbers = (more, rest = 'same') => ({ finished: { last: 21, before: 19 }, waiting: { last: { parties } }, compare: SUBJECTS.map((subject) => ({ subject, verdict: more.includes(subject) ? 'more' : rest })) });
const line = (html) => html.match(/<p class="tm-worse">.*?<\/p>/)?.[0];

test('one thing worse is Team’s own sentence, with a link to its block above the blocks of Home', () => {
  const html = home({ numbers: numbers(['waiting']) });
  assert.equal(words(line(html)), 'Work waits longer than before, most of all for you. See why on Team');
  assert.equal(sentences(numbers(['waiting']))[0], 'Work waits longer than before, most of all for you.');
  assert.match(line(html), /<a id="home-worse" href="#\/shop\/team" data-want-spot="team-waiting">See why on Team<\/a>/);
  assert.ok(html.indexOf('tm-worse') < html.indexOf('class="tiles"'));
  for (const [subject, says] of [['conflicts', 'More tickets had a merge conflict.'], ['rounds', 'More tickets had to go back to the coder.'], ['bugs', 'More bugs were found after merging.']]) {
    const own = line(home({ numbers: numbers([subject]) }));
    assert.equal(words(own), `${says} See why on Team`);
    assert.match(own, new RegExp(`data-want-spot="team-${subject}" data-home-worse="team/${subject}"`));
  }
});

test('two and four things worse are one line, in the order waiting, repair rounds, bugs, merge conflicts', () => {
  const two = line(home({ numbers: numbers(['conflicts', 'waiting']) }));
  assert.equal(words(two), 'Work waits longer than before and more tickets had a merge conflict. See why on Team');
  assert.match(two, /data-want-spot="team-waiting"/);
  const four = home({ numbers: numbers(['conflicts', 'bugs', 'rounds', 'waiting']) });
  assert.equal(words(line(four)), 'Work waits longer than before, more tickets had to go back to the coder, more bugs were found after merging, and more tickets had a merge conflict. See why on Team');
  assert.equal(four.match(/class="tm-worse"/g).length, 1);
  assert.match(line(home({ numbers: numbers(['conflicts', 'bugs']) })), /data-want-spot="team-bugs"/);
});

test('better, the same, too few, not measured, findings and no numbers give nothing at all', () => {
  const bare = home({ numbers: null });
  assert.doesNotMatch(bare, /tm-worse|See why/);
  for (const rest of ['same', 'fewer', 'few', 'unmeasured']) assert.equal(home({ numbers: numbers([], rest) }), bare);
  // Findings can also mean the reviewer looked well, and tokens are not compared.
  assert.equal(home({ numbers: { ...numbers(['findings']), tokens: { total: 9_000_000 } } }), bare);
});

const agent = (id, state) => ({ id, state, role: 'coder', name: 'A session', work: null, link: 'claude://x', since: null });
const onTeam = (over) => words(teamTabHtml(project(over), {}));
const block = { cards: [{ id: '1', number: 1, key: 'SH-1', name: 'Ticket', column: 'building', turn: { who: 'coder', line: 'being built', since: null }, waitsOn: [], together: [], sessions: [] }] };

test('the count of agents at work is the one of Team, under "With the team" or by itself', () => {
  const team = { found: true, agents: [agent('a', 'work'), agent('b', 'work'), agent('c', 'waits'), agent('d', 'quiet')] };
  for (const cards of [block, {}]) assert.match(words(home({ team, ...cards })), /Which agents are working right now stands on Team: 2 at work\./);
  assert.match(onTeam({ team }), /2 agents at work, 1 waits for you/);
  assert.match(words(home({ team, ...block })), /With the team 1 .*This is the work, and whose turn it is\./);
  assert.match(home({ team }), /<a id="home-at-work" href="#\/shop\/team">Team<\/a>/);
  // While the board can't see who is working, nothing says whose turn it is.
  const blind = words(home({ team, ...block, sessionsUnread: true }));
  assert.match(blind, /Which agents are working right now stands on/);
  assert.doesNotMatch(blind, /whose turn it is\./);
});

test('with nobody at work, no sessions found or not all read, Home says that as Team does', () => {
  const quiet = { found: true, agents: [agent('a', 'quiet')] };
  assert.match(words(home({ team: quiet })), /stands on Team: no agent is at work\./);
  assert.match(onTeam({ team: quiet }), /No agent is at work, 1 is quiet/);
  for (const team of [{ found: false, agents: [] }, undefined]) assert.match(words(home({ team })), /stands on Team: not known, the board found no sessions of Claude on this computer\./);
  assert.match(onTeam({ team: { found: false, agents: [] } }), /Not known The board found no sessions of Claude on this computer/);
  for (const over of [{ team: { ...quiet, unread: true } }, { team: quiet, problems: ['x'] }]) assert.match(words(home(over)), /no agent is at work, as far as the board could read\./);
});

test('a click on the line opens the row it goes to, so it is open when you arrive', async () => {
  const listeners = [];
  const kept = {};
  // Only the clicks on the screen itself: the other modules listen for other things.
  const element = (id) => ({ addEventListener: (type, run) => id === 'view' && type === 'click' && listeners.push(run) });
  globalThis.document = { getElementById: element, addEventListener() {}, querySelector: () => null };
  globalThis.localStorage = { getItem: (key) => kept[key] ?? null, setItem: (key, value) => (kept[key] = value) };
  globalThis.location = { hash: '' };
  globalThis.window = globalThis;
  await import('../public/home.js');
  const { state } = await import('../public/shared.js');
  state.data = { id: 'shop', cards: [] };
  const link = { dataset: { homeWorse: 'team/conflicts' } };
  for (const run of listeners) run({ target: { closest: (selector) => (selector === '[data-home-worse]' ? link : null) } });
  assert.deepEqual(JSON.parse(kept['lanes:shop']), { 'team/conflicts': true });
});
