// Which agents work on a project: their role, their state and their work, for the tab Team. Pure. It goes by the title of a
// session, by times and by what the board knows already; of what is said in a session it gets nothing and gives nothing.
import { queueOnPage } from './test-runs.mjs';
import { isFor, keysAtStart, roleOf } from './session-titles.mjs';

const MINUTE = 60_000;
/** A session that did something this short ago is at work, unless its last turn has ended. */
export const JUST_NOW = 5 * MINUTE;
/** A turn that is open while nothing was written for this long is not at work any more. */
export const SILENT_AFTER = 60 * MINUTE;

/** How the last turn can have ended, in Claude desktop's own words, with nothing left to do for the session. */
const FINISHED = ['completed', 'review_ready'];

/** Jobs whose work is no ticket, brief or design: what they are called on the page. */
const JOB_NAMES = {
  map: 'The map of the specs',
  context: 'The context of the project',
  lookback: 'The look-back',
  stories: 'The stories of the prototype',
  security: 'The security of the project',
  threatModel: 'The threat model',
  baselines: 'The baselines',
  status: 'The status of the project',
};
/** Jobs about a brief. A test can be about one too. */
const ON_BRIEF = ['plan', 'securityPlan', 'design', 'test'];
const REQUEST_ROLE = { adr: 'architect', specs: 'architect', design: 'designer', security: 'security' };

const cardItem = ({ id, key, name }) => ({ kind: 'ticket', id, key: key ?? null, name });
/** The one that fits, or null: with two that fit the board does not choose. */
const onlyOne = (found) => (found.length === 1 ? found[0] : null);

/** The lead: a chat the user started, with no title of the team, that started sessions here or is called "Team <code>". `said` is what `roleOf` gives. */
export const isLead = (s, said, code) => Boolean(s.chat && !said.job && (s.startedSessions || (code && s.title.trim().toLowerCase() === `team ${code}`.toLowerCase())));

function cardsOf(s, said, cards) {
  if (said.about?.pr) return cards.filter((c) => c.pr?.number === said.about.pr);
  if (said.about?.ticket) return cards.filter((c) => c.number === said.about.ticket);
  if (said.about?.keys) return cards.filter((c) => said.about.keys.includes(c.key));
  // Its title says no ticket: those the board shows this session at already, by its branch or a key in its name.
  return cards.filter((c) => c.sessions?.some((x) => x.id === s.id));
}

function designOf(s, designs, briefs) {
  const names = (d) => [d.id, d.title, briefs.find((b) => b.slug === d.brief?.toLowerCase())?.name].filter(Boolean);
  return onlyOne(designs.filter((d) => names(d).some((name) => isFor(s, 'design', name))));
}

/** { kind: 'several' }, { kind: 'items', items: [{ kind: 'ticket' | 'brief' | 'design', id, key, name }] }, { kind: 'job', name }, or null: not known. */
function workOf(s, said, { cards, briefs, designs, requests }) {
  const items = (list) => (list.length ? { kind: 'items', items: list } : null);
  const { job, about } = said;
  if (job === 'request') {
    const request = requests.find((r) => r.n === about.n);
    return { kind: 'job', name: `Request ${about.n}: ${request?.title ?? about.name}` };
  }
  if (job === 'numberedTest') return { kind: 'job', name: `Test ${about.n}` };
  if (Object.hasOwn(JOB_NAMES, job ?? '')) return { kind: 'job', name: JOB_NAMES[job] };
  if (!ON_BRIEF.includes(job)) return items(cardsOf(s, said, cards).map(cardItem));
  if (job === 'design') {
    const design = designOf(s, designs, briefs);
    if (design) return items([{ kind: 'design', id: design.id, key: null, name: design.title ?? design.id }]);
    const [key] = keysAtStart(about.name);
    if (key) return items(cards.filter((c) => c.key === key).map(cardItem));
  }
  const brief = onlyOne(briefs.filter((b) => isFor(s, job, b.name)));
  return items(brief ? [{ kind: 'brief', id: brief.slug, key: null, name: brief.name }] : []);
}

/** Whether there is still something to do for a session that says nothing. Of a role that is not known nobody can tell, so it is not listed. */
function unfinished(s, said, cards) {
  const there = cardsOf(s, said, cards);
  if (said.job === 'ticket') return there.some((c) => c.column === 'building');
  if (['review', 'securityReview'].includes(said.job)) return there.some((c) => c.column === 'prereview');
  return Boolean(said.job) && !FINISHED.includes(s.lastTurn);
}

const lastSign = (s) => Math.max(s.lastActivityAt || 0, s.writtenAt || 0);

/** 'work', 'waits', 'coder' (a reviewer who stands by), 'quiet', or null: finished or archived, so not listed. `s` as in `agentsOf`. */
export function stateOf(s, cards = [], now = Date.now()) {
  if (s.isArchived) return null;
  // `lastActivityAt` stands still during a long turn, so an open turn goes by the time of the transcript, or of its start when that was not found.
  if (s.turnOpenAt && now - Math.max(s.writtenAt || 0, s.turnOpenAt) <= SILENT_AFTER) return 'work';
  const said = roleOf(s);
  // A reviewer who stands by waits for the coder, also when its turn ended with a question or a wait: never for you.
  const standsBy = said.job === 'standBy';
  if (s.waiting && !standsBy) return 'waits';
  if (!s.waiting && !s.lastTurn && now - (s.lastActivityAt || 0) <= JUST_NOW) return 'work';
  if (standsBy) return cardsOf(s, said, cards).some((c) => c.column === 'done') ? null : 'coder';
  return unfinished(s, said, cards) ? 'quiet' : null;
}

/**
 * The run of a session that counts: the one that goes on, else the one that waits longest, as { state, since }, or null.
 * Nothing else of a run goes to the page: no command, folder or output.
 */
function testOf(s, testRuns) {
  const mine = testRuns.filter((r) => r.session === s.id && (r.state === 'goes' || r.state === 'waits'));
  const at = (r) => Date.parse(r.state === 'goes' ? r.since : r.askedAt) || 0;
  const [run] = mine.sort((a, b) => (b.state === 'goes') - (a.state === 'goes') || at(a) - at(b));
  return run ? { state: run.state, since: at(run) } : null;
}

/**
 * The state with a test run: a run that goes on is work, and a run that waits is 'test' for whoever does nothing else.
 * Whoever waits for you stays so, with the run said behind it.
 */
function withTest(state, test) {
  if (!test || state === 'waits') return state;
  return test.state === 'goes' || state === 'work' ? 'work' : 'test';
}

const ORDER = ['waits', 'work', 'test', 'coder', 'quiet'];

/**
 * The agents of one project: { found, agents, last }. An agent is { id, name, link, role, state, since, work }, `role` and `work` null
 * when they are not known. Who waits for the user comes first, then who is at work, then who waits for a turn to test, then who
 * waits for the coder, then who is quiet, the newest first in each.
 * The lead comes first among those of its state, and is listed also with nothing to do: of the chats of the lead that would not be
 * listed, the one active last stands there as quiet. `last` is the session that was active last, only when nobody is listed. `found: false`: there were no sessions to look at.
 *
 * `sessions` are those of the project, with { id, title, link, isArchived, lastActivityAt } and:
 * - `chat`: the user started it; `startedSessions`: it started sessions of this project;
 * - `turnOpenAt`: since when a turn runs, or null; `writtenAt`: when its transcript was written last, only the time;
 * - `lastTurn`: how Claude desktop says its last turn ended ('completed', 'review_ready', 'blocked'), null when it does not say;
 * - `waiting`: whether it waits for the user, yes or no and never the line.
 *
 * `testRuns` are those of the project (`readRuns` in src/test-runs.mjs). An agent with one has `test`: { state, since }.
 */
export function agentsOf({ sessions = [], found = true, cards = [], briefs = [], designs = [], requests = [], testRuns = [], code = null, now = Date.now() }) {
  if (!found) return { found: false, agents: [], last: null };
  const leads = (s) => isLead(s, roleOf(s), code);
  const read = (s) => {
    const said = roleOf(s);
    const lead = isLead(s, said, code);
    const role = lead ? 'lead' : said.job === 'request' ? REQUEST_ROLE[requests.find((r) => r.n === said.about.n)?.tab] ?? null : said.role;
    // Only these go to the page.
    return { id: s.id, name: s.title, link: s.link, role, since: lastSign(s), work: lead ? { kind: 'several' } : workOf(s, said, { cards, briefs, designs, requests }) };
  };
  const resting = sessions.filter((s) => !s.isArchived && leads(s) && !stateOf(s, cards, now) && !testOf(s, testRuns)).sort((a, b) => lastSign(b) - lastSign(a))[0];
  const agents = sessions
    .flatMap((s) => {
      const test = s.isArchived ? null : testOf(s, testRuns);
      const state = s === resting ? 'quiet' : withTest(stateOf(s, cards, now), test);
      return state ? [{ ...read(s), state, ...(test && { test }) }] : [];
    })
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (b.role === 'lead') - (a.role === 'lead') || b.since - a.since);
  const newest = agents.length ? null : [...sessions].sort((a, b) => lastSign(b) - lastSign(a))[0];
  return { found: true, agents, last: newest ? read(newest) : null };
}

/**
 * The tab Team of a project, for the page: what `agentsOf` gives, with `unread` when a session could not be read. `local` is what `readLocal`
 * gave (src/project.mjs).
 */
export const teamOfPage = ({ project, local, cards, designs, now }) => ({
  ...agentsOf({ sessions: local.teamSessions, found: local.found, cards, briefs: local.briefs, designs, requests: local.requests, testRuns: local.testRuns, code: project.code, now }),
  ...(local.unreadAt && { unread: true }),
  ...(local.testQueue && { tests: queueOnPage(local.testQueue, { project: project.id, cards, now }) }),
});

/** How many are at work, or nothing when the sessions could not be read: the number after "at work" everywhere on the page. */
export const atWorkOf = (team) => (team.found ? team.agents.filter((a) => a.state === 'work').length : undefined);

/**
 * A pause as the page shows it. It has a rule of its own for who is still at work (`standOf` in src/pause.mjs), which misses who is in one long
 * step. Whoever is at work on Team is named here too, so no line says that nobody is.
 */
export function pauseWithAgents(pause, team) {
  if (!pause.stands) return pause;
  const at = pause.stands.at ?? [];
  const more = team.agents.filter((a) => a.state === 'work' && !at.some((s) => s.id === a.id));
  return more.length ? { ...pause, stands: { kind: 'work', at: [...at, ...more.map(({ id, name, link }) => ({ id, title: name, link }))] } } : pause;
}
