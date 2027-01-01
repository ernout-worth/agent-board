// The tab Team: who of the team works now, and on what. Text in, text out. It shows the role, the state, the work and the name of a
// session, never a line of what is said in it. What the board does not know it says, and never guesses (docs/design/not-known.md).
import { atWork } from './at-work.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { screenHeadHtml } from './screen-head.js';
import { numbersHtml, NUMBERS_COUNTED } from './team-numbers.js';
import { TOKENS_COUNTED } from './team-tokens.js';
import { WAITING_COUNTED } from './waiting-time.js';
import { ago, href } from './shared.js';

const ROLES = {
  lead: 'Lead',
  architect: 'Architect',
  designer: 'Designer',
  coder: 'Coder',
  reviewer: 'Reviewer',
  security: 'Security specialist',
  tester: 'Tester',
  scrum: 'Scrum assistant',
};
const STATES = { waits: ['you', 'Waits for you'], work: ['making', 'At work'], test: ['later', 'Waits to test'], coder: ['later', 'Waits for the coder'], quiet: ['later', 'Quiet'] };
/** More tickets than this at one agent are counted, not listed. */
const SHOWN = 3;

const roleName = (role) => (Object.hasOwn(ROLES, role ?? '') ? ROLES[role] : 'Role not known');

/** A ticket and a brief open on top of Team, so closing one leaves you at its row (AB-356); a design opens on Designs. */
const urlOf = (project, item) => {
  if (item.kind === 'design') return href({ project, view: 'designs', item: item.id });
  return href({ project, view: 'team', item: item.kind === 'brief' ? `brief-${item.id}` : item.id });
};
const LABELS = { brief: 'Brief', design: 'Design' };

/** What an agent works on. `id` makes the ids of the links, so the keyboard finds its row again. */
function workHtml(project, { id, name, work }) {
  const called = `<span class="muted">“${esc(name)}”</span>`;
  if (!work) return `Work not known ${called}`;
  if (work.kind === 'several') return 'Several things at once';
  if (work.kind === 'job') return esc(work.name);
  const link = (item, i) => {
    const label = LABELS[item.kind] ?? item.key;
    return `<a id="${esc(`team-${id}-${i}`)}" href="${esc(urlOf(project, item))}">${label ? `<span class="key">${esc(label)}</span> ` : ''}${esc(item.name)}</a>`;
  };
  const more = work.items.length - SHOWN;
  return `${work.items.slice(0, SHOWN).map(link).join(', ')}${more > 0 ? ` <span class="muted">and ${more} more</span>` : ''}`;
}

/** "for 5 min", or "since just now". */
const forText = (at) => {
  const text = ago(at);
  if (text === 'unknown') return 'since when not known';
  return text === 'just now' ? 'since just now' : `for ${text.replace(/ ago$/, '')}`;
};

const sinceText = ({ state, since, test }) => {
  if (state === 'test') return `In the queue ${forText(test.since)}`;
  if (state === 'work' && test?.state === 'goes') return `Testing ${forText(test.since)}`;
  if (!since) return 'Not known since when';
  const at = ago(since);
  if (state === 'waits') return `Asked ${at}${test ? `, a test run ${test.state === 'goes' ? 'goes on' : 'waits'}` : ''}`;
  if (state === 'work') return `Active ${at}`;
  if (state === 'coder') return `Last active ${at}`;
  return `Quiet ${forText(since)}`;
};

function agentHtml(project, a) {
  const role = roleName(a.role);
  // Without a role the name of the session says which one it is; without work it stands there already.
  const called = !a.role && a.work ? ` <span class="muted">“${esc(a.name)}”</span>` : '';
  // Whoever waits for the coder or for a turn has the look of a quiet one: you have nothing to do.
  return `<li class="tm-agent is-${a.state === 'coder' || a.state === 'test' ? 'quiet' : a.state}"><p class="tm-role"><strong>${role}</strong> ${markHtml(...STATES[a.state])}${called}</p><p class="tm-work">${workHtml(project, a)}</p>
    <p class="tm-when"><span class="muted">${sinceText(a)}</span> <a class="button quiet" id="${esc(`team-${a.id}-open`)}" href="${esc(a.link)}">Open in Claude<span class="visually-hidden">: ${role}, ${esc(a.name)}</span></a></p></li>`;
}

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "3 agents at work, 1 waits for you, 1 is quiet". */
function countsHtml(agents) {
  const n = (state) => agents.filter((a) => a.state === state).length;
  const work = atWork(agents);
  const [waits, test, coder, quiet] = ['waits', 'test', 'coder', 'quiet'].map(n);
  return [`<strong>${work ? `${many(work, 'agent')} at work` : 'No agent is at work'}</strong>`, test && `${test} ${test === 1 ? 'waits' : 'wait'} to test`, waits && `${waits} ${waits === 1 ? 'waits' : 'wait'} for you`, coder && `${coder} ${coder === 1 ? 'waits' : 'wait'} for the coder`, quiet && `${quiet} ${quiet === 1 ? 'is' : 'are'} quiet`].filter(Boolean).join(', ');
}

function nobodyHtml(project, last) {
  if (!last) return '<p>No agent is working. No session of this project was found.</p>';
  const who = last.role ? `the ${roleName(last.role).toLowerCase()}` : 'an agent whose role is not known';
  return `<p>No agent is working. The last one was ${who}, ${last.since ? ago(last.since) : 'not known when'}: ${workHtml(project, last)}</p>`;
}

const UNREAD = 'The board could not read everything just now, so an agent, its role or its work can be missing here.';

function nowHtml(d, folds) {
  const team = d.team;
  // The queue is known also when the sessions are not.
  if (!team?.found) return `<p>${markHtml('later', 'Not known')} The board found no sessions of Claude on this computer, so it can’t say who is working.</p>${testsHtml(d.id, team?.tests, folds['team/tests'])}`;
  const unread = d.problems?.length || team.unread ? `<p class="notice">${UNREAD}</p>` : '';
  const tests = testsHtml(d.id, team.tests, folds['team/tests']);
  if (!team.agents.length) return `${unread}${nobodyHtml(d.id, team.last)}${tests}`;
  return `<p>${countsHtml(team.agents)}</p>${unread}${tests}<ul class="tm-agents">${team.agents.map((a) => agentHtml(d.id, a)).join('')}</ul>`;
}

const runsOf = (going, waiting) => [going && `${going} going on`, waiting && `${waiting} waiting`].filter(Boolean).join(' and ');

/** The line about the test runs of this computer and the fold with their order, or nothing when none waits or goes on. */
function testsHtml(project, tests, open) {
  if (!tests) return '';
  const { going, waiting, per, list, busy, unread } = tests;
  const lost = unread ? '<p class="notice">A test run could not be read, so there can be more.</p>' : '';
  if (!going && !waiting) return unread ? '<p class="notice">Tests: a run could not be read, so the board can’t say what waits.</p>' : '';
  const first = going ? `${many(going, 'run')} going on, ${waiting || 'none'} waiting` : `${many(waiting, 'run')} waiting`;
  const each = per.length > 1 ? `: ${per.map((p) => `${esc(p.project)} ${runsOf(p.going, p.waiting)}`).join(', ')}` : '';
  const why = busy ? ' <span class="muted">A run waits though a place is free: the computer is busy.</span>' : '';
  const row = (r, i) => {
    // Named after its ticket, so the keyboard finds it again when the queue has moved.
    const nth = list.slice(0, i).filter((other) => other.id === r.id).length;
    const ticket = r.id === undefined ? esc(r.ticket) : `<a id="${esc(`team-run-${r.id}-${nth}`)}" href="${esc(urlOf(project, { kind: 'ticket', id: r.id }))}">${esc(r.ticket)}</a>`;
    return `<li><span class="key">${ticket}</span> · ${esc(r.project)} · <span class="muted">${r.goes ? 'going on' : 'waiting'} ${forText(r.since)}</span>${r.light ? ' · light' : ''}</li>`;
  };
  return `<p class="tm-tests"><strong>Tests:</strong> ${first} on this computer${each}.${why}</p>${lost}
    <details class="rest" data-fold-id="team/tests"${open ? ' open' : ''}><summary>The runs, in the expected order</summary>
    <ol>${list.map(row).join('')}</ol><p class="muted">A new run or a busy computer can change the order. The board doesn’t know how long a run takes.</p></details>`;
}

const COUNTED = `<h3>Now</h3>
  <p>“At work” means that a turn of the session is running, or that it did something in the last 5 minutes. “Waits for you” means that its last turn ended with a question. The lead may answer it too. A reviewer who stands by “Waits for the coder” whenever it is not at work: there is nothing for you to do.</p>
  <p>“Waits to test” means that a test run of the session, heavy or light, waits for its turn on this computer. While its run goes on it is “At work”, with “Testing”. A session that does something else meanwhile stays “At work”. The line about tests counts every project on this computer, also a run of an agent that is not listed.</p>
  <p>“Quiet” means none of these, while its work is not finished: it can be stopped, or waiting for something. The board can’t see which. The lead is always listed: a “Quiet” lead has nothing to do at this moment, or is waiting for its team. A reviewer or security specialist who is “Quiet” can still hold a merge: there the board waits longer, to be safe.</p>
  <p>On a pause the line under the tabs also names whoever is at work here. The command <code>status</code> goes by the older rule of the pause, so for a while it can name fewer.</p>
  <p>The role and the work come from the name and the branch of a session. If they don’t say it, the board does not guess. You see the name of a session, never what is said in it.</p>`;

/** The tab. `d` is the project; `d.team` is what `agentsOf` gave (src/agents.mjs), with `unread` when a session could not be read. */
export function teamHtml(d, { folds = {} } = {}) {
  return `<div class="tm-page">${screenHeadHtml('team', d)}
    <section class="tm-now" aria-labelledby="team-now"><h2 id="team-now" tabindex="-1">Now</h2>${nowHtml(d, folds)}</section>
    ${numbersHtml(d, { folds })}
    <details class="rest" data-fold-id="team/counted"${folds['team/counted'] ? ' open' : ''}><summary>How this is counted</summary>${COUNTED}${NUMBERS_COUNTED}${WAITING_COUNTED}${TOKENS_COUNTED}</details></div>`;
}
