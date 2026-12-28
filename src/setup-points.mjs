// Everything a project can have set up, in one list: what each point gives, when it is asked about and how the board sees
// that it is there. Pure: no disk and no network. `readSetup` in project.mjs brings the facts, setup-answers.mjs the answers.
//
// Does a change ask something of a project (a new role, setting, document or folder in data/)? Then it gets a point here,
// or a row in NEVER_ASKED. test/setup-points.test.mjs fails until it has one.
import { agreementsOf } from './agreements.mjs';
import { environmentsOf } from './releases.mjs';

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
 * `look(facts)` gives what is really there: { there, note? }, { unknown: why }, { impossible: why }, { none } or {} when there is nothing.
 * `facts`: { roles, hasRepo, isPrivate, prototype, securityDoc: true|false|null, testingDoc: true|false|null, conventions: text|null|{ unread }, designs: true|false|{ unread }, releases: text|null|{ unread }, githubUnread }.
 */
export const POINTS = [
  {
    id: 'security',
    name: 'Security specialist',
    gives: 'Someone who looks only at security, in plans and in sensitive changes.',
    moment: 'start',
    covers: { roles: ['security'], settings: ['roles', 'rolesOff'], documents: ['docs/security.md', 'docs/security-baselines.md'], data: [] },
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
    id: 'tester',
    name: 'Tester',
    gives: 'Someone who walks through the screens after each epic and writes down what works.',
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
    moment: 'repository',
    covers: { roles: [], settings: ['designs'], documents: ['docs/ux', 'docs/designs'], data: ['designs'] },
    look: ({ designs }) => (designs?.unread ? { unknown: designs.unread } : designs ? { there: true } : {}),
  },
  {
    id: 'prototype',
    name: 'Prototype',
    gives: 'What your prototype can do, next to what is built.',
    moment: 'repository',
    covers: { roles: [], settings: ['prototype'], documents: [], data: ['prototype'] },
    look: ({ prototype }) => (prototype ? { there: true } : {}),
  },
  {
    id: 'modules',
    name: 'Modules',
    gives: 'The specs show each part of your product by itself.',
    moment: 'repository',
    covers: { roles: [], settings: [], documents: ['docs/conventions.md'], data: [] },
    look({ conventions }) {
      if (conventions?.unread) return { unknown: conventions.unread };
      const { modules } = agreementsOf(conventions);
      if (modules === 'None.') return { none: true };
      return modules ? { there: true } : {};
    },
  },
  {
    id: 'environments',
    name: 'Environments',
    gives: 'Which tickets each build took along, and what waits for the next one.',
    moment: 'finished',
    covers: { roles: [], settings: [], documents: ['docs/releases.md'], data: [] },
    look({ releases }) {
      if (releases?.unread) return { unknown: releases.unread };
      if (environmentsOf(releases).length) return { there: true };
      return saysNone(releases) ? { none: true } : {};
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
    name: 'given when the project starts',
    repo: 'made when the project starts',
  },
  documents: {
    'docs/adr': 'written when a decision is taken',
    'docs/design': 'the designer writes the rules',
    'docs/map': 'started when the user wants the map in pieces',
    'docs/map.md': 'the architect draws it',
  },
  data: {
    answers: 'made by your clicks',
    'auto-merge': 'made by your clicks',
    'auto-fix-stuck.json': 'the board notes it itself',
    briefs: 'made by the work',
    'choice-answers': 'made by your clicks',
    choices: 'made by the work',
    'feedback-order.json': 'made by your clicks',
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
  if (real.none) return { state: 'not-needed' };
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

/** Every point with where it stands, and the count. `answers` and `broken` are by point id. */
export function setupOf({ facts, answers = {}, broken = {}, reached }) {
  const points = POINTS.map((point) => ({ ...point, ...standing({ point, real: point.look(facts), answer: answers[point.id]?.answer ?? null, broken: broken[point.id] ?? null, reached }) }));
  return { points, count: countOf(points.map((p) => p.state)) };
}
