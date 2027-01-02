// The stories of a prototype, data/<project>/prototype/stories/<n>.json: their fixed form and the check on them.
// Each version is a new file, the highest number counts, and an older file never changes. The form, with invented
// values, is in team/templates/prototype-stories.json. Nothing here writes, and nothing goes to GitHub.
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { parseMap } from '../public/map.js';
import { isEpic, ownText, splitTitle } from './board.mjs';
import { isLoneFeedback } from './feedback.mjs';
import { readMap, readRepo } from './github.mjs';
import { mapFile, mapOf } from './project.mjs';
import { isLoneIdea } from './ideas.mjs';
import { compareWithStories, lastCommitOf, lookInGit, touchedBy } from './prototype-git.mjs';

export const storiesDir = (root, id) => join(root, 'data', id, 'prototype', 'stories');
const VERSION = /^([1-9]\d*)\.json$/;

// Control, format (also what turns the reading direction around), line breaks, what is drawn as nothing, and every space but the usual one.
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]|(?! )\p{Zs}/u;
const PRODUCT_STATES = ['none', 'part', 'all'];
// What a line of "changes" is about: the prototype does something else, or only its description was not right.
const CHANGE_KINDS = ['prototype', 'text'];

const isObject = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const filled = (x) => typeof x === 'string' && x.trim() !== '';
const oneLine = (x) => filled(x) && !/[\n\r\u2028\u2029]/.test(x);
const numberOf = (id) => Number(id.slice(1));

/** The ports no prototype can have: the board's and the demo's, which is one higher. */
export const portsOf = (boardPort = 4317) => [Number(boardPort), Number(boardPort) + 1];

/** Whether a prototype can run on `port`: a whole number from 1024 to 65535 that is none of `ports`, the board's. */
export const isPrototypePort = (port, ports) => Number.isInteger(port) && port >= 1024 && port <= 65535 && !ports.includes(port);

/** Why this is not a path from the root of the repository, or null. `folders` also allows a folder, ending in "/". */
function pathProblem(path, folders) {
  if (!filled(path)) return 'must be a path';
  const parts = (folders && path.endsWith('/') ? path.slice(0, -1) : path).split('/');
  return path.includes('\\') || parts.some((s) => s === '' || s === '.' || s === '..') ? `"${path}" is not a path from the root of the repository${folders ? '' : ' to a file'}, with "/" and without ".."` : null;
}

/**
 * Reads the form of a file of stories: the mistakes, and what is well formed enough to check further.
 * `name` is the file, which every line about the file as a whole starts with.
 */
function readForm(data, { name, ports }) {
  const problems = [];
  const stories = []; // [{ where, story }], with an id
  const paths = []; // [{ where, path, field, gone }]
  const wrong = (where, text) => problems.push(`${where}: ${text}`);
  const result = { problems, stories, paths };

  /** An object with these fields and no others. Gives false when it is no object. */
  const shape = (value, where, fields, optional = []) => {
    if (!isObject(value)) return wrong(where, 'must be an object'), false;
    for (const k of Object.keys(value)) if (!fields.includes(k) && !optional.includes(k)) wrong(where, `there is no field "${k}"`);
    for (const k of fields) if (!Object.hasOwn(value, k)) wrong(where, `"${k}" is missing`);
    return true;
  };
  const check = (o, k, where, ok, what) => {
    if (Object.hasOwn(o, k) && !ok(o[k])) wrong(where, `"${k}" must be ${what}`);
  };
  const line = (o, k, where) => check(o, k, where, oneLine, 'one line of text');
  const text = (o, k, where) => check(o, k, where, (x) => typeof x === 'string', 'a text');
  const list = (o, k, where) => {
    check(o, k, where, Array.isArray, 'a list');
    return Array.isArray(o[k]) ? o[k] : [];
  };
  const pathsOf = (o, k, where, { folders = false, gone = false } = {}) => {
    list(o, k, where).forEach((path, i) => {
      const bad = pathProblem(path, folders);
      if (bad) wrong(where, `"${k}" line ${i + 1}: ${bad}`);
      else paths.push({ where, path, field: k, gone });
    });
  };

  if (!shape(data, name, ['commit', 'createdAt', 'model', 'start', 'epics', 'shared', 'quiet', 'note'])) return result;
  check(data, 'commit', name, (x) => x === null || /^[0-9a-f]{40}$/.test(x), 'a full commit of 40 characters, or null');
  check(data, 'createdAt', name, (x) => filled(x) && !Number.isNaN(Date.parse(x)), 'a date and time');
  line(data, 'model', name);
  text(data, 'note', name);
  pathsOf(data, 'shared', name, { folders: true });
  pathsOf(data, 'quiet', name, { folders: true });

  if (Object.hasOwn(data, 'start') && shape(data.start, `${name}, start`, ['steps', 'port', 'note'])) {
    const { start } = data;
    const where = `${name}, start`;
    const steps = list(start, 'steps', where);
    if (Array.isArray(start.steps) && (steps.length < 1 || steps.length > 8)) wrong(where, '"steps" must have one to eight steps');
    steps.forEach((step, i) => {
      const at = `${name}, start step ${i + 1}`;
      if (!shape(step, at, ['text', 'command'])) return;
      line(step, 'text', at);
      const c = step.command;
      if (c === null || c === undefined) return;
      if (!filled(c)) wrong(at, '"command" must be a command or null');
      else if (HIDDEN.test(c)) wrong(at, '"command" must be one line without hidden characters');
      else if (c.length > 200) wrong(at, `"command" is ${c.length} characters; use at most 200`);
    });
    check(start, 'port', where, (x) => x === null || isPrototypePort(x, []), 'a whole number from 1024 to 65535, or null');
    if (ports.includes(start.port)) wrong(where, `"port" ${start.port} is the board's or the demo's. A prototype runs on another one`);
    text(start, 'note', where);
  }

  const ids = new Set();
  list(data, 'epics', name).forEach((epic, e) => {
    const at = `${name}, epic ${e + 1}`;
    if (!shape(epic, at, ['name', 'about', 'stories'])) return;
    line(epic, 'name', at);
    line(epic, 'about', at);
    list(epic, 'stories', at).forEach((story, s) => {
      const id = typeof story?.id === 'string' && /^P[1-9]\d*$/.test(story.id) ? story.id : null;
      const where = id ? `Story ${id}` : `${at}, story ${s + 1}`;
      if (!shape(story, where, ['id', 'title', 'does', 'where', 'files', 'part', 'product', 'gone'], ['changes'])) return;
      if (Object.hasOwn(story, 'id') && !id) wrong(where, '"id" must be P1, P2 and so on, without a dash');
      if (id) {
        if (ids.has(id)) wrong(where, 'this id is there twice');
        else stories.push({ where, story });
        ids.add(id);
      }
      list(story, 'changes', where).forEach((change, i) => {
        const at = `${where}, change ${i + 1}`;
        if (!shape(change, at, ['in', 'kind', 'was', 'now'], ['inProduct'])) return;
        check(change, 'inProduct', at, (x) => typeof x === 'boolean', 'true or false');
        check(change, 'in', at, (x) => Number.isInteger(x) && x > 0, 'the number of a version');
        check(change, 'kind', at, (x) => CHANGE_KINDS.includes(x), CHANGE_KINDS.join(' or '));
        for (const [k, least] of [['was', 1], ['now', 0]]) {
          const lines = list(change, k, at);
          if (Array.isArray(change[k]) && (lines.length < least || lines.length > 5)) wrong(at, `"${k}" must have one to five lines`);
          lines.forEach((d, n) => {
            if (!oneLine(d) || d.includes('`')) wrong(at, `"${k}" line ${n + 1} must be one line of text without a backtick`);
            else if (d.length > 200) wrong(at, `"${k}" line ${n + 1} is ${d.length} characters; use at most 200`);
          });
        }
      });
      line(story, 'title', where);
      if (story.title?.length > 100) wrong(where, `"title" is ${story.title.length} characters; use at most 100`);
      const does = list(story, 'does', where);
      if (Array.isArray(story.does) && (does.length < 1 || does.length > 8)) wrong(where, '"does" must have one to eight lines');
      does.forEach((d, i) => {
        if (!oneLine(d) || d.includes('`')) wrong(where, `"does" line ${i + 1} must be one line of text without a backtick`);
        else if (d.length > 200) wrong(where, `"does" line ${i + 1} is ${d.length} characters; use at most 200`);
      });
      line(story, 'where', where);
      pathsOf(story, 'files', where, { gone: story.gone === true });
      check(story, 'part', where, (x) => x === null || oneLine(x), 'the name of a part, or null');
      check(story, 'gone', where, (x) => typeof x === 'boolean', 'true or false');
      const { product } = story;
      if (!Object.hasOwn(story, 'product') || !shape(product, `${where}, product`, ['state', 'tickets', 'where', 'note'])) return;
      check(product, 'state', `${where}, product`, (x) => PRODUCT_STATES.includes(x), PRODUCT_STATES.join(', '));
      check(product, 'tickets', `${where}, product`, (x) => Array.isArray(x) && x.every((n) => Number.isInteger(n) && n > 0), 'a list of issue numbers');
      text(product, 'where', `${where}, product`);
      text(product, 'note', `${where}, product`);
      if (product.state === 'all' && !product.tickets?.length && !filled(product.where)) wrong(where, 'the product has it all ("all"), so name a ticket or say in "where" where you saw it');
      if (product.state === 'part' && !filled(product.note)) wrong(where, 'the product has part of it, so "note" says what is missing');
    });
  });
  return result;
}

/**
 * What is wrong with a file of stories, one line per mistake. Only the form, unless more is given:
 * `folder` (the prototype, from the root of the repository), `files` (what Git has in it on the commit),
 * `earlier` (the ids of the versions before this one), `previous` (the version before this one, which the "changes" are
 * checked against, with `number`, that of this one), `parts` (of the map) and `issues` (numbers).
 * What is not given (null) is not checked.
 */
export function storiesProblems(data, { name = 'The file', ports = portsOf(), folder = null, files = null, earlier = null, previous = null, number = null, parts = null, issues = null } = {}) {
  const { problems, stories, paths } = readForm(data, { name, ports });

  if (earlier) {
    const now = new Set(stories.map(({ story }) => story.id));
    const before = new Set(earlier);
    const highest = Math.max(0, ...earlier.map(numberOf));
    for (const id of before) if (!now.has(id)) problems.push(`Story ${id}: it was in an earlier version and is not in ${name}. Keep it, with "gone": true if the prototype no longer has it`);
    for (const { where, story } of stories) if (!before.has(story.id) && numberOf(story.id) < highest) problems.push(`${where}: a new id must be higher than P${highest}; a number is never used again`);
  }

  if (number) problems.push(...changeProblems(stories, previous, number));

  // A story that is gone names files that may be gone too: they are not looked for, and cover nothing.
  const live = paths.filter((p) => !p.gone);
  const onDisk = files && new Set(files.map((f) => f.normalize('NFC')));
  const covered = new Set();
  const coveredDirs = [];
  for (const { where, path } of live) {
    const p = path.normalize('NFC');
    if (folder && !p.startsWith(`${folder.normalize('NFC')}/`)) {
      problems.push(`${where}: "${path}" is not in the folder of the prototype (${folder}/)`);
      continue;
    }
    if (p.endsWith('/')) coveredDirs.push(p);
    else covered.add(p);
    if (onDisk && !(p.endsWith('/') ? [...onDisk].some((f) => f.startsWith(p)) : onDisk.has(p))) problems.push(`${where}: "${path}" is not there on the commit`);
  }
  // A file under "quiet" says nothing about a story, so it can't also belong to one or to "shared". The whole folder
  // would hide every file, also one that no story names.
  const whole = folder && `${folder.normalize('NFC')}/`;
  const others = [];
  const quiet = [];
  for (const { where, path, field } of live) {
    const p = path.normalize('NFC');
    if (p === whole && field !== 'files') problems.push(`${where}: "${field}" lists the whole folder of the prototype (${folder}/). Name the files or the folders inside it`);
    else (field === 'quiet' ? quiet : others).push({ p, path, owner: field === 'shared' ? '"shared"' : where });
  }
  const holds = (a, b) => a === b || (a.endsWith('/') && b.startsWith(a));
  for (const q of quiet) {
    for (const o of others) {
      const both = holds(q.p, o.p) ? o.path : holds(o.p, q.p) ? q.path : null;
      if (both) problems.push(`${name}: "${both}" is under "quiet" and also belongs to ${o.owner}. A quiet file belongs to no story and not to "shared"`);
    }
  }
  if (files) {
    const loose = files.filter((f) => !covered.has(f.normalize('NFC')) && !coveredDirs.some((d) => f.normalize('NFC').startsWith(d)));
    if (loose.length) problems.push(`${name}: ${loose.length} file(s) of the prototype belong to no story, "shared" or "quiet"${loose.length > 10 ? '; the first 10' : ''}: ${loose.slice(0, 10).join(', ')}`);
  }

  for (const { where, story } of stories) {
    if (parts && filled(story.part) && !parts.includes(story.part)) problems.push(`${where}: there is no part "${story.part}" on the map`);
    const tickets = Array.isArray(story.product?.tickets) ? story.product.tickets : [];
    if (issues) for (const n of tickets) if (Number.isInteger(n) && n > 0 && !issues.includes(n)) problems.push(`${where}: there is no ticket #${n}`);
  }
  return problems;
}

const listed = (x) => (Array.isArray(x) ? x : []);
const lineOfChange = (c) => JSON.stringify([c?.in, c?.kind, c?.was, c?.now]);

/**
 * What is wrong with the "changes" of version `number` against `previous`, the version before it (null without one):
 * what does something else says so, the old lines stay as they were, and only a story that is gone since this version
 * has nothing under "now".
 */
function changeProblems(stories, previous, number) {
  const problems = [];
  const before = new Map(listed(previous?.epics).flatMap((e) => e.stories).map((s) => [s.id, s]));
  for (const { where, story } of stories) {
    const old = before.get(story.id);
    const had = listed(old?.changes);
    const has = listed(story.changes);
    if (had.some((c, i) => lineOfChange(c) !== lineOfChange(has[i]))) {
      problems.push(`${where}: a line of "changes" from an earlier version is gone or different. Keep each one as it was, and put new ones after them`);
      continue;
    }
    const added = has.slice(had.length);
    const goneNow = story.gone === true && old?.gone !== true;
    for (const c of added) {
      if (c?.in !== number) problems.push(`${where}: a new line of "changes" has "in": ${number}, the number of this version`);
      if (Array.isArray(c?.now) && !c.now.length && !goneNow) problems.push(`${where}: "now" of "changes" is empty. Only a story that is gone since this version has nothing there`);
    }
    if (!old || added.some((c) => c?.in === number)) continue;
    const other = ['title', 'where', 'does'].find((k) => JSON.stringify(old[k]) !== JSON.stringify(story[k]));
    const why = other ? `"${other}" is different` : goneNow ? 'it is gone since this version' : null;
    if (why) problems.push(`${where}: ${why}, so "changes" gets a line with "in": ${number}`);
  }
  return problems;
}

/** The port of the board as config.json says it. Reads only: a missing or broken file gives the usual one. */
const boardPortOf = async (root) => (await readFile(join(root, 'config.json'), 'utf8').then(JSON.parse).catch(() => null))?.port ?? 4317;

/** The numbers of the versions in a folder, lowest first. No folder gives none; one that can't be read throws. */
async function versionsIn(dir) {
  const names = await readdir(dir).catch((e) => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  return names.flatMap((n) => VERSION.exec(n)?.[1] ?? []).map(Number).sort((a, b) => a - b);
}

const readJson = (file) => readFile(file, 'utf8').then(JSON.parse);

/** A version whose form is right, or null. */
async function goodVersion(dir, n, ports) {
  const data = await readJson(join(dir, `${n}.json`)).catch(() => null);
  return data && !readForm(data, { name: `${n}.json`, ports }).problems.length ? data : null;
}

/** Version `v` as `readStories` would take it: its form is right. Null when it is not, or is not there. */
export const readVersion = async (root, id, v) => goodVersion(storiesDir(root, id), v, portsOf(await boardPortOf(root)));

/**
 * The newest version whose form is right: { n, stories, note }. `note` is a sentence when that is not the newest
 * file, or when nothing could be read (then `stories` is null). Null when there are no stories at all.
 */
export async function readStories(root, id) {
  const dir = storiesDir(root, id);
  let versions;
  try {
    versions = await versionsIn(dir);
  } catch (e) {
    return { n: null, stories: null, note: `The stories of the prototype can't be read: ${e.message}` };
  }
  if (!versions.length) return null;
  const ports = portsOf(await boardPortOf(root));
  const newest = versions.at(-1);
  for (const n of versions.toReversed()) {
    const stories = await goodVersion(dir, n, ports);
    if (stories) return { n, stories, note: n === newest ? null : `${newest}.json is not right, so these are the stories of ${n}.json.` };
  }
  return { n: null, stories: null, note: `No version of the stories is right: check ${newest}.json with node team.mjs check-prototype.` };
}

/**
 * What the architect is told before writing the stories: where the prototype is, its last commit, the number of the
 * next file and the version that is there already. Only reads. Throws with the reason when there is nothing to read.
 */
export async function storiesJob(root, project) {
  const folder = project.dir && join(project.dir, project.prototype);
  if (!folder || !(await stat(folder).catch(() => null))?.isDirectory()) throw new Error(`${project.name} has no folder "${project.prototype}" on this computer. Name it again: node team.mjs prototype ${project.id} <folder>`);
  const git = await lastCommitOf(project.dir, project.prototype);
  if (git.failed) throw new Error(`Git can't be asked about the prototype of ${project.name}: ${git.failed}`);
  if (git.nested) throw new Error(`The prototype of ${project.name}, "${project.prototype}", is a Git repository of its own inside the project (a submodule or gitlink). On the project's commits that folder is empty, so no stories can be checked against them. That kind of prototype can't be read yet.`);
  const versions = await versionsIn(storiesDir(root, project.id));
  // The next number comes after the highest file, also one that is not right: a file is never written over.
  const highest = versions.at(-1) ?? 0;
  const { n, note, stories } = highest ? await readStories(root, project.id) : {};
  // Without a commit now (the folder is not in Git any more) everything is read.
  const changed = stories && git.commit ? await changedSince(project, stories) : null;
  return { folder, ...git, next: highest + 1, previous: highest ? { n: n ?? highest, note } : null, ...(changed && { changed }) };
}

/**
 * What changed since `stories`, so the architect reads only that: both commits, the stories it touches and the new and
 * shared files. Null when everything has to be read: Git can't compare, or nothing changed and the architect is there
 * to correct a story.
 */
async function changedSince(project, stories) {
  const found = await compareWithStories(project.dir, project.prototype, stories.commit);
  if (!found.compared) return null;
  const { stories: touched, shared, unknown } = touchedBy(stories, found.changed);
  if (![touched, shared, unknown].some((list) => list.length)) return null;
  return { from: found.from.commit, to: found.to.commit, stories: touched, added: unknown, shared };
}

/**
 * Checks a file of stories, without one the newest version, against the versions before it, the files in Git,
 * the tickets on GitHub and the parts of the map. Gives { file, problems, unchecked }: `unchecked` says what
 * could not be looked at. Throws with a message when there is nothing to check.
 */
export async function checkStories(root, project, given) {
  if (!project.prototype) throw new Error(`${project.name} has no folder for a prototype. Name it first: node team.mjs prototype ${project.id} <folder>`);
  if (!project.dir || !(await stat(project.dir).catch(() => null))?.isDirectory()) throw new Error(`${project.name} has no folder on this computer.`);
  const dir = storiesDir(root, project.id);
  const versions = await versionsIn(dir);
  if (!given && !versions.length) throw new Error(`${project.name} has no stories yet: there is no <n>.json in ${dir.replaceAll('\\', '/')}.`);
  const file = given ? resolve(given) : join(dir, `${versions.at(-1)}.json`);
  const name = basename(file);
  const data = await readJson(file).catch((e) => { throw new Error(`${name} of ${project.name} is not readable: ${e.message}`); });
  const ports = portsOf(await boardPortOf(root));
  const unchecked = [];
  const problems = [];

  // A file that is one of the versions is compared with the ones below it, any other file with all of them.
  // Both as they really are: the same folder can be named through a link.
  const real = (path) => realpath(path).catch(() => path);
  const own = (await real(dirname(file))) === (await real(dir)) ? Number(VERSION.exec(name)?.[1]) || null : null;
  const earlier = [];
  let previous = null;
  for (const n of versions.filter((v) => !own || v < own)) {
    const old = await goodVersion(dir, n, ports);
    if (old) previous = old;
    if (old) earlier.push(...old.epics.flatMap((e) => e.stories.map((s) => s.id)));
    else unchecked.push(`the ids of ${n}.json: it is not right of form`);
  }

  const commit = /^[0-9a-f]{40}$/.test(data?.commit) ? data.commit : null;
  const git = await lookInGit(project.dir, project.prototype, commit);
  let files = null;
  if (git.failed) unchecked.push(`which files there are: Git can't be asked (${git.failed})`);
  else if (commit && git.files?.length) files = git.files;
  else if (commit) problems.push(`${name}: ${git.files ? `there are no files of the prototype on commit ${commit}` : `commit ${commit} is not in Git in the folder of ${project.name}`}`);
  else if (data?.commit === null && git.tracked) problems.push(`${name}: "commit" is null, but the folder of the prototype is in Git. Name the full commit`);
  if (!files && !git.failed) unchecked.push(`whether the paths are there and every file belongs somewhere: ${git.tracked || commit ? 'there is no commit to look at' : 'the folder is not in Git'}`);

  const stories = readForm(data, { name, ports }).stories.map(({ story }) => story);
  let issues = null;
  if (stories.some((s) => s.product?.tickets?.length)) {
    try {
      issues = project.repo ? (await readRepo(project.repo, project.account)).issues.map((i) => i.number) : [];
    } catch (e) {
      unchecked.push(`the tickets: GitHub can't be read (${(e.stderr || e.message).trim().split('\n').pop()})`);
    }
  }
  let parts = null;
  if (stories.some((s) => filled(s.part))) {
    // The map as the board shows it (`mapOf`): when the repository's can't be read, no draft stands in for it.
    let unread = null;
    const own = project.repo ? await readMap(project.repo, project.account).catch((e) => ((unread = e.message), null)) : null;
    const map = mapOf(project, own, await readFile(mapFile(root, project.id), 'utf8').catch(() => null), unread);
    if (map) parts = parseMap(map.text).parts.map((p) => p.name);
    else unchecked.push(`the parts: ${unread?.replace(/\.$/, '') ?? 'there is no map'}`);
  }

  problems.push(...storiesProblems(data, { name, ports, folder: git.prefix, files, earlier, previous, number: own ?? (versions.at(-1) ?? 0) + 1, parts, issues }));
  return { file, problems, unchecked };
}

// How far each story is, for the tab Prototype. The board compares nothing itself: the tickets say it, or the architect.

const namedOn = (body, start) => {
  const lines = ownText(String(body ?? '')).split(/\r\n|\r|\n/).filter((l) => l.startsWith(start));
  return [...new Set(lines.flatMap((l) => l.replace(/`[^`]*`/g, ' ').match(/\bP[1-9]\d*\b/g) ?? []))];
};

/** The stories a ticket names, on lines that start with `**Prototype:**`. Text between backticks is not a number. */
export const storiesOfTicket = (body) => namedOn(body, '**Prototype:**');

/** The same for `**Prototype change:**`: a ticket that changes in the product what was built of a story already. */
export const changesOfTicket = (body) => namedOn(body, '**Prototype change:**');

// Closed without anything being made of it.
const dropped = (issue) => ['NOT_PLANNED', 'DUPLICATE'].includes(issue.stateReason);
// A ticket is an issue that Board has a card for: not an epic, and not a report or an idea that is no ticket yet.
const isCard = (issue) => !isEpic(issue) && !isLoneFeedback(issue) && !isLoneIdea(issue);

/** The tickets that change story `id` in the product. */
export const changeTicketsFor = (issues, id) => issues.filter((i) => isCard(i) && !dropped(i) && changesOfTicket(i.body).includes(id));

/**
 * How far one story is: { state: 'built' | 'board' | 'todo', tickets, seen, missing }. `issues` are those of the
 * repository, no pull requests. Tickets that name the story count; without one the architect's `product` does.
 * An epic, a report and an idea are no tickets. `stillWork` has the numbers of the closed issues with a pull request
 * that is still open: they are not done, as on Board (`columnFor`).
 * `seen` is where the architect saw a story that is built without a ticket, `missing` what a partly built one lacks.
 */
export function storyState(story, issues, stillWork = new Set()) {
  const isOpen = (i) => i.state === 'OPEN' || stillWork.has(i.number);
  // A ticket for a change never says whether the story is built.
  const counted = issues.filter((i) => isCard(i) && !dropped(i) && !changesOfTicket(i.body).includes(story.id));
  const named = counted.filter((i) => storiesOfTicket(i.body).includes(story.id));
  const answer = (state, tickets, more = {}) => ({ state, tickets, seen: null, missing: null, ...more });
  if (named.length) return answer(named.some(isOpen) ? 'board' : 'built', named);
  const { product } = story;
  const theirs = counted.filter((i) => product.tickets.includes(i.number));
  if (theirs.some(isOpen)) return answer('board', theirs);
  if (product.state === 'all') return answer('built', theirs, { seen: theirs.length ? null : product.where || null });
  return answer('todo', theirs, { missing: product.state === 'part' ? product.note : null });
}

const ticketOf = (i, stillWork) => {
  const { key, name } = splitTitle(i.title);
  return { number: i.number, key, name, url: i.url, open: i.state === 'OPEN' || stillWork.has(i.number) };
};

/**
 * Since when each story of `stories` (version `n`) is gone: { id: createdAt of the version that first said so }. Only
 * told when a saved version before that one still had the story: else the board does not know when it went.
 */
async function goneSince(root, id, { n, stories }) {
  const gone = stories.epics.flatMap((e) => e.stories).filter((s) => s.gone).map((s) => s.id);
  if (!gone.length) return {};
  const dir = storiesDir(root, id);
  const ports = portsOf(await boardPortOf(root));
  const marked = {};
  const since = {};
  for (const v of (await versionsIn(dir)).filter((v) => v <= n)) {
    const version = await goodVersion(dir, v, ports);
    for (const s of version?.epics.flatMap((e) => e.stories) ?? []) {
      if (!gone.includes(s.id)) continue;
      // Back in the prototype: what counts is when it went the last time.
      if (!s.gone) marked[s.id] = false;
      else if (marked[s.id] === false) {
        marked[s.id] = true;
        since[s.id] = version.createdAt;
      }
    }
  }
  return since;
}

/** The day of each version that a line of "changes" names: { number: createdAt }. */
async function changeDays(root, id, { n, stories }) {
  const named = new Set(stories.epics.flatMap((e) => e.stories).flatMap((s) => listed(s.changes).map((c) => c.in)));
  const ports = portsOf(await boardPortOf(root));
  const days = {};
  for (const v of named) days[v] = v === n ? stories.createdAt : (await goodVersion(storiesDir(root, id), v, ports))?.createdAt ?? null;
  return days;
}

/** What this computer has of the prototype of a project: its folder and the stories. Null for a project without one. */
export async function readPrototype(root, project) {
  if (!project.prototype) return null;
  const folder = project.dir && join(project.dir, project.prototype);
  const there = Boolean(folder && (await stat(folder).catch(() => null))?.isDirectory());
  const read = await readStories(root, project.id);
  const days = read?.stories ? await changeDays(root, project.id, read) : {};
  return { folder: project.prototype, dir: project.dir ?? null, there, read, since: read?.stories ? await goneSince(root, project.id, read) : {}, ...(Object.keys(days).length && { days }) };
}

/** How many changed files the page names. */
const FILES_SHOWN = 200;

/**
 * What the page gets of a change of the prototype since its stories (AB-117): `found` is what `compareWithStories` gave,
 * null when nothing was compared. `stories` are the ids that may no longer fit; nothing changed when `files` is empty.
 */
export function changeOf(stories, found) {
  if (!found) return null;
  if (!found.compared) return { compared: false, why: found.why, commit: stories.commit };
  const { branch, from, to, dirty } = found;
  const touched = touchedBy(stories, found.changed);
  return { compared: true, branch, from, to, dirty, stories: touched.stories, shared: touched.shared.length, added: touched.unknown.length, files: touched.files.slice(0, FILES_SHOWN), more: Math.max(0, touched.files.length - FILES_SHOWN) };
}

/**
 * What the page gets for the tab: what `readPrototype` found, with how far each story is. With `unread` GitHub could
 * not be read: nothing is said about what is built, and nothing is counted. `asOf` is when the tickets were read, given
 * when that reading is older than it should be: the numbers then stand with that time.
 */
export function prototypeView(found, { issues = [], stillWork = [], unread = false, asOf = null } = {}) {
  const working = new Set(stillWork);
  if (!found) return null;
  const { read, since = {}, days = {}, compared = null, ...rest } = found;
  const stories = read?.stories;
  const view = { ...rest, unread, asOf, version: read?.n ?? null, note: read?.note ?? null, epics: null, gone: [], built: null, total: null };
  if (!stories) return view;
  const of = (story) => {
    const { id, title, does, where, files, part } = story;
    const state = unread ? { state: null, tickets: [], seen: null, missing: null } : storyState(story, issues, working);
    // On the board: the open tickets written before a line came are about how the story was.
    const unfinished = state.state === 'board' ? state.tickets.filter((t) => t.state === 'OPEN' || working.has(t.number)) : [];
    const before = (at) => unfinished.filter((t) => Date.parse(t.createdAt) < Date.parse(at)).map((t) => t.number);
    // Built: by when its finished tickets were written, what the board can say about a line that came to the story.
    const finished = state.state === 'built' ? [...state.tickets, ...changeTicketsFor(issues, id).filter((i) => !ticketOf(i, working).open)] : [];
    const builtWhen = (at) => {
      const newer = finished.filter((t) => Date.parse(t.createdAt) > Date.parse(at)).map((t) => ticketOf(t, working));
      if (newer.length) return { laterTickets: newer.map((t) => t.key ?? `#${t.number}`) };
      return finished.length && finished.every((t) => Date.parse(t.createdAt) < Date.parse(at)) ? { oldWay: true } : {};
    };
    const changes = listed(story.changes).map(({ in: v, kind, was, now, inProduct }) => {
      const older = kind === 'prototype' ? before(days[v]) : [];
      return { in: v, kind, was, now, at: days[v] ?? null, ...(inProduct && { inProduct }), ...(older.length && { afterTicket: older }), ...(kind === 'prototype' && builtWhen(days[v])) };
    });
    const changing = changes.length && !unread ? changeTicketsFor(issues, id).map((i) => ({ ...ticketOf(i, working), createdAt: i.createdAt ?? null })) : [];
    return { id, title, does, where, files, part, ...state, tickets: state.tickets.map((i) => ticketOf(i, working)), ...(changes.length && { changes }), ...(changing.length && { changeTickets: changing }) };
  };
  const count = (list) => (unread ? null : list.filter((s) => s.state === 'built').length);
  const epics = stories.epics.map((e) => {
    const live = e.stories.filter((s) => !s.gone).map(of);
    return { name: e.name, about: e.about, stories: live, built: count(live), total: live.length };
  });
  const all = epics.flatMap((e) => e.stories);
  return {
    ...view,
    change: changeOf(stories, compared),
    commit: stories.commit,
    createdAt: stories.createdAt,
    start: stories.start,
    unseen: stories.note,
    epics,
    gone: stories.epics.flatMap((e) => e.stories.filter((s) => s.gone).map((s) => ({ ...of(s), since: since[s.id] ?? null }))),
    built: count(all),
    total: all.length,
  };
}
