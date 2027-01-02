// Everything a project can have set up, in one list: what each point gives, when it is asked about and how the board sees
// that it is there. Pure: no disk and no network. `readSetup` in project.mjs brings the facts, setup-answers.mjs the answers.
//
// Does a change ask something of a project (a new role, setting, document or folder in data/)? Then it gets a point here,
// or a row in NEVER_ASKED. test/setup-points.test.mjs fails until it has one.
import { fullName, inUse, parseBaselines } from '../public/baselines.js';
import { agreementsOf } from './agreements.mjs';
import { environmentsOf } from './releases.mjs';
import { tryPlaceOf } from './try-ready.mjs';

/** When the lead asks, in this order. A project that has a repository is past `start`. */
export const MOMENTS = ['start', 'repository', 'finished'];

/**
 * The words the board has for where a point stands. `there` counts as set up; `not-needed` and `impossible` are left out of the count.
 */
export const STANDINGS = {
  there: 'There',
  agreed: 'Agreed, not there yet',
  later: 'Later',
  'not-needed': 'Not needed',
  'not-yet': 'Comes later',
  'not-set-up': 'Not set up',
  impossible: 'Can’t be here',
  unknown: 'Not known',
};

/** What `## Environments` of the releases document says when the project has none: `None.` as its first line. */
export function saysNone(text) {
  let inside = false;
  for (const line of String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const heading = line.match(/^(#{1,6}) +(.+?) *#*\s*$/);
    if (heading) inside = heading[1].length === 2 && /^environments$/i.test(heading[2]);
    else if (inside && line.trim()) return /^([-*+] +)?`?none\.?`?$/i.test(line.trim());
  }
  return false;
}

/**
 * One entry per point. `covers` names what in the code belongs to it (roles, settings of a project, documents, names in data/<project>/).
 * `ask` is the question in plain words, `advise` when to advise yes and `arrange` how a yes is arranged, filled in by `arrangeOf`.
 * `look(facts)` gives what is really there: { there, note? }, { unknown: why }, { impossible: why }, { none } or {} when there is nothing.
 * `facts`: { roles, hasRepo, isPrivate, prototype, securityDoc: true|false|null, testingDoc: true|false|null, testing: text|null|{ unread }, conventions: text|null|{ unread }, designs: true|false|{ unread }, releases: text|null|{ unread }, baselines: text|null|{ unread }, githubUnread }.
 * `once`: asked as soon as it can be and has no answer, also about what is there already, and whatever else the project has.
 */
export const POINTS = [
  {
    id: 'security',
    name: 'Security specialist',
    gives: 'Someone who looks only at security, in plans and in sensitive changes.',
    ask: 'Does someone have to look only at security, in plans and in sensitive changes?',
    advise: 'Advise yes when people sign in, pay or leave personal data.',
    arrange: '`node team.mjs role <project> security on`, then start its first job ("Starting a role" in team/roles/lead.md). Private repository only: without a repository save `yes` and do it right after `connect`.',
    moment: 'start',
    covers: { roles: ['security'], settings: ['roles', 'rolesOff'], documents: ['docs/security.md'], data: [] },
    look({ roles, hasRepo, isPrivate, securityDoc, githubUnread }) {
      if (roles.includes('security')) {
        if (securityDoc === true) return { there: true };
        return { there: true, note: securityDoc === false ? 'The first picture (docs/security.md) is still to be made.' : 'Whether docs/security.md is there could not be read.' };
      }
      // Whether a role can be turned on depends on what GitHub says about the repository.
      if (hasRepo && githubUnread) return { unknown: githubUnread };
      if (hasRepo && isPrivate !== true) return { impossible: 'The repository is not private.' };
      return {};
    },
  },
  {
    id: 'baselines',
    name: 'Security baselines',
    gives: 'The lists the security specialist holds your product against, chosen by you.',
    ask: 'Which baselines does this project use?',
    advise: 'Advise the lists of OWASP that fit: the Top 10 and ASVS for a web application, the list for APIs, the list for AI models. Name no other list yourself.',
    arrange: 'They go in docs/security-baselines.md, or `None.`: see "Baselines of a project" in team/roles/lead.md.',
    moment: 'start',
    once: true,
    covers: { roles: [], settings: [], documents: ['docs/security-baselines.md'], data: [] },
    look({ roles, hasRepo, isPrivate, baselines }) {
      if (!roles.includes('security')) return { impossible: 'The security specialist is off.' };
      if (baselines?.unread) return { unknown: baselines.unread };
      // The choice goes into the repository, so never ask for it once that is not private.
      if (hasRepo && isPrivate !== true) return { impossible: 'The repository is not private.' };
      if (baselines === null) return {};
      const model = parseBaselines(baselines);
      const used = inUse(model);
      if (!used.length) {
        if (model.lists.length) return { none: true, note: 'No baseline in docs/security-baselines.md is in use.' };
        return model.state === 'none' ? { none: true, note: 'docs/security-baselines.md says that this project uses none.' } : {};
      }
      const waiting = used.filter((l) => l.state === 'not yet').length;
      return { there: true, note: `In use: ${used.map(fullName).join('; ')}.${waiting ? ` Not compared yet: ${waiting}.` : ''}` };
    },
  },
  {
    id: 'tester',
    name: 'Tester',
    gives: 'Someone who walks through the screens after each epic and writes down what works.',
    ask: 'Should a tester walk through the screens after each epic?',
    advise: 'Advise yes when the product has screens; no for a command or a library.',
    arrange: '`node team.mjs role <project> tester on`. Before the first test, write docs/testing.md with the user from team/templates/testing.md.',
    moment: 'start',
    covers: { roles: ['tester'], settings: ['rolesOff'], documents: ['docs/testing.md'], data: [] },
    look({ roles, testingDoc }) {
      if (!roles.includes('tester')) return {};
      if (testingDoc === true) return { there: true };
      return { there: true, note: testingDoc === false ? 'He starts once docs/testing.md is there: the lead writes it with you before the first test.' : 'Whether docs/testing.md is there could not be read.' };
    },
  },
  {
    id: 'language',
    name: 'Language',
    gives: 'Code, documents and tickets in the language you choose.',
    ask: 'In which language should code, documents and tickets be written?',
    advise: 'Advise English when others may read the code or the repository may be public, otherwise the language the user speaks.',
    arrange: 'Write `- Language: <the language>` under `## This project` in docs/conventions.md (team/templates/conventions.md). Without a repository, note it in the brief and put it in with the first commit.',
    moment: 'start',
    covers: { roles: [], settings: [], documents: ['docs/conventions.md'], data: [] },
    look({ conventions }) {
      if (conventions?.unread) return { unknown: conventions.unread };
      return agreementsOf(conventions).language ? { there: true } : {};
    },
  },
  {
    id: 'designs',
    name: 'Designs',
    gives: 'Your sketches on the board, next to the work they belong to.',
    ask: 'Do you want sketches of the screens before they are built?',
    advise: 'Advise yes when the product has screens people see.',
    arrange: 'The designer puts each design in data/<id>/designs/ and the board finds it. A folder of sketches in the repository goes in `designs` of the project in config.json.',
    moment: 'repository',
    covers: { roles: [], settings: ['designs'], documents: ['docs/ux', 'docs/designs'], data: ['designs'] },
    look: ({ designs }) => (designs?.unread ? { unknown: designs.unread } : designs ? { there: true } : {}),
  },
  {
    id: 'prototype',
    name: 'Prototype',
    gives: 'What your prototype can do, next to what is built.',
    ask: 'Is there a prototype that shows what the product should do?',
    advise: 'Advise yes when you have one in a folder; otherwise no.',
    arrange: '`node team.mjs prototype <project> <folder>`, then `node team.mjs start architect <project> prototype-stories`.',
    moment: 'repository',
    covers: { roles: [], settings: ['prototype'], documents: [], data: ['prototype'] },
    look: ({ prototype }) => (prototype ? { there: true } : {}),
  },
  {
    id: 'modules',
    name: 'Modules',
    gives: 'The specs show each part of your product by itself.',
    ask: 'What counts as a module of your product?',
    advise: 'Advise naming them when the product has parts that stand by themselves; a small product has none.',
    arrange: 'Write `- Modules: <what counts, and where the list is>` under `## This project` in docs/conventions.md, or `- Modules: None.` when there are none.',
    moment: 'repository',
    covers: { roles: [], settings: [], documents: ['docs/conventions.md'], data: [] },
    look({ conventions }) {
      if (conventions?.unread) return { unknown: conventions.unread };
      const { modules } = agreementsOf(conventions);
      if (modules === 'None.') return { none: true, note: 'docs/conventions.md says that this product has none.' };
      return modules ? { there: true } : {};
    },
  },
  {
    id: 'environments',
    name: 'Environments',
    gives: 'Which tickets each build took along, and what waits for the next one.',
    ask: 'Where does the product run for others, when does it roll out, and does someone work with it already?',
    advise: 'Advise yes as soon as someone else uses it or you want to show it.',
    arrange: 'Write docs/releases.md with the user from team/templates/releases.md, with each address, when it rolls out and `- live: yes` where real users work with it, as a pull request in the project. In a public repository the address is not in that file: it stays on this computer, in `addresses` of the project in config.json.',
    moment: 'finished',
    covers: { roles: [], settings: ['addresses'], documents: ['docs/releases.md'], data: [] },
    look({ releases }) {
      if (releases?.unread) return { unknown: releases.unread };
      const environments = environmentsOf(releases);
      const unsaid = environments.filter((env) => !env.kind).map((env) => env.name);
      // Where things are tried out, a project can report how each release went (AB-312).
      const silent = environments.filter((env) => (env.kind === 'test' || env.kind === 'sandbox') && !env.reports).map((env) => env.name);
      const note = [
        unsaid.length && `What kind is not said for: ${unsaid.join(', ')}. Add “- kind: production”, “- kind: test” or “- kind: sandbox” under each in docs/releases.md.`,
        silent.length && `How a release went is not reported for: ${silent.join(', ')}. Once the project makes a deployment on GitHub for each release, add “- reports: deployments” under each.`,
      ].filter(Boolean).join(' ');
      if (environments.length) return { there: true, ...(note && { note }) };
      return saysNone(releases) ? { none: true, note: 'docs/releases.md says that this project has none.' } : {};
    },
  },
  {
    id: 'try-yourself',
    name: 'Things to try yourself',
    gives: 'After each epic a few things to do on the screens yourself, with the steps and what you should see.',
    ask: 'Do you want a few things to try yourself after each epic?',
    advise: 'Advise yes when the product has screens and the tester is on.',
    arrange: 'Add `## Try it yourself` to docs/testing.md with the user (team/templates/testing.md), as a pull request in the project.',
    moment: 'finished',
    covers: { roles: [], settings: [], documents: ['docs/testing.md'], data: ['ready'] },
    look({ roles, testing }) {
      if (!roles.includes('tester')) return { impossible: 'The tester is off.' };
      if (testing?.unread) return { unknown: testing.unread };
      const place = tryPlaceOf(testing);
      if (!place) return {};
      const note = place.wrong ?? (place.fill === null ? `There is no command yet that fills ${place.where}.` : null);
      return { there: true, ...(note && { note }) };
    },
  },
];

/** What is never asked about, with the reason in a few words. */
export const NEVER_ASKED = {
  roles: {
    lead: 'always in the team',
    architect: 'always in the team',
    designer: 'always in the team',
    coder: 'always in the team',
    reviewer: 'always in the team',
    scrum: 'always in the team',
  },
  settings: {
    account: 'chosen when the project is added',
    code: 'given by the board',
    dir: 'chosen when the project is added',
    id: 'given by the board',
    keys: 'read from the issue titles by post-test-ticket',
    mayMention: 'added by you when the check on a ticket refuses a word',
    name: 'given when the project starts',
    repo: 'made when the project starts',
    writers: 'added by the lead on your yes, when someone else works along',
  },
  documents: {
    'docs/adr': 'written when a decision is taken',
    'docs/design': 'the designer writes the rules',
    'docs/map': 'started when the user wants the map in pieces',
    'docs/map.md': 'the architect draws it',
  },
  data: {
    answers: 'made by your clicks',
    'baseline-answers': 'made by your clicks',
    'baselines-aside.json': 'made by your clicks',
    'auto-merge': 'made by your clicks',
    'changes.json': 'the board notes it itself',
    'merged-seen': 'the lead notes it',
    'auto-fix-stuck.json': 'the board notes it itself',
    'release-notes.json': 'the lead notes it',
    'release-told.json': 'the board notes it itself',
    github: 'the board keeps its last reading there',
    'play-taken.json': 'the lead notes it',
    'priority.json': 'made by your clicks',
    'refused-reports.json': 'the board notes it itself',
    'waiting-for-play': 'made by the work',
    'test-points': 'made by your clicks',
    'test-runs': 'made by the work',
    'own-tickets': 'made by the work',
    'no-review': 'the lead notes it',
    briefs: 'made by the work',
    'choice-answers': 'made by your clicks',
    choices: 'made by the work',
    'feedback-order.json': 'made by your clicks',
    'merge-order.json': 'made by the work',
    fixes: 'made by the work',
    handoffs: 'made by the work',
    ideas: 'made by your clicks',
    'last-status.json': 'made by the work',
    'map.md': 'a draft the architect draws',
    numbers: 'the board notes them itself',
    plans: 'made by the work',
    requests: 'made by your clicks',
    'review-answers': 'made by your clicks',
    reviews: 'made by the work',
    setup: 'the answers to this list itself',
    tests: 'made by the work',
    ticks: 'made by your clicks',
    waits: 'made by the work',
  },
};

/** The furthest moment reached, or null before the first brief is approved. */
export function momentReached({ approved, hasRepo, finished }) {
  if (hasRepo && finished) return 'finished';
  if (hasRepo) return 'repository';
  return approved ? 'start' : null;
}

/**
 * Where one point stands: { state, note? }. What is really there always wins over a saved answer.
 * `real` is what `look` gave, `answer` 'yes', 'later', 'no' or null, `broken` why the answer could not be read.
 */
export function standing({ point, real, answer = null, broken = null, reached }) {
  if (real.unknown) return { state: 'unknown', note: real.unknown };
  if (real.there) return { state: 'there', ...(real.note ? { note: real.note } : {}) };
  if (real.impossible) return { state: 'impossible', note: real.impossible };
  if (real.none) return { state: 'not-needed', none: true, ...(real.note ? { note: real.note } : {}) };
  if (broken) return { state: 'unknown', note: broken };
  if (answer === 'yes') return { state: 'agreed' };
  if (answer === 'later') return { state: 'later' };
  if (answer === 'no') return { state: 'not-needed' };
  return { state: reached && MOMENTS.indexOf(reached) >= MOMENTS.indexOf(point.moment) ? 'not-set-up' : 'not-yet' };
}

/** { there, of, unknown }: out of all points except those that are not needed or can't be here. */
export function countOf(states) {
  const counted = states.filter((s) => s !== 'not-needed' && s !== 'impossible');
  return { there: counted.filter((s) => s === 'there').length, of: counted.length, unknown: counted.filter((s) => s === 'unknown').length };
}

/** How a yes to this point is arranged: a command takes the code of the project, the folder in data/ has its id. */
export const arrangeOf = ({ arrange }, { code, id }) => arrange.replaceAll('<project>', code ?? id).replaceAll('<id>', id);

/** At most this many questions in a row. */
export const ASK_AT_MOST = 5;

/**
 * The points to ask about now, with the standing of `setupOf` and the saved `answers`. A project without tickets gets every point
 * without an answer whose moment has come. A project with tickets only when it got the questions at its start (an answer given at the
 * moment `start`, also when that point was answered again later), and then only the points of `finished`. In both, a point on "later" comes back at each moment later than the one it
 * was answered at. Any other project: nothing.
 *
 * A point with `once` goes by its own rule: it is asked in every project while it has no answer, also when it is there, and the question
 * then says what it found. An answer that can't be read (`broken`) is not "no answer". With tickets, "later" stays on Home.
 */
export function toAsk({ points, answers = {}, broken = {}, reached, hasTickets }) {
  const at = MOMENTS.indexOf(reached);
  const begun = !hasTickets || Object.values(answers).some((a) => a.moment === 'start' || a.start);
  const firstTime = (p) => p.once && !answers[p.id] && !broken[p.id];
  return points.filter((p) => {
    if (MOMENTS.indexOf(p.moment) > at) return false;
    if (firstTime(p)) return ['not-set-up', 'there', 'not-needed'].includes(p.state);
    if (!begun || (p.once && hasTickets)) return false;
    if (p.state === 'later') return at > MOMENTS.indexOf(answers[p.id]?.moment);
    return p.state === 'not-set-up' && (!hasTickets || p.moment === 'finished');
  }).slice(0, ASK_AT_MOST).map((p) => (firstTime(p) && p.note ? { ...p, ask: `${p.ask} ${p.note} Is that right?` } : p));
}

/** Every point with where it stands, and the count. `answers` and `broken` are by point id. */
export function setupOf({ facts, answers = {}, broken = {}, reached }) {
  const points = POINTS.map((point) => ({ ...point, ...standing({ point, real: point.look(facts), answer: answers[point.id]?.answer ?? null, broken: broken[point.id] ?? null, reached }) }));
  return { points, count: countOf(points.map((p) => p.state)) };
}
