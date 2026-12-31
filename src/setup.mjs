// Finds repositories on this computer and keeps the list of projects in config.json.
import { randomInt } from 'node:crypto';
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { readSetupAnswers, saveSetupAnswer } from './setup-answers.mjs';
import { POINTS } from './setup-points.mjs';
import { createJson, saveJson } from './store.mjs';
import { privateOnly } from './private-only.mjs';
import { privateRole } from './team.mjs';

/** "https://github.com/Owner/name.git" or "git@github.com:Owner/name.git" -> "Owner/name" */
export function repoFromConfig(text) {
  const origin = /\[remote "origin"\]([^[]*)/.exec(text)?.[1] ?? '';
  const m = /^\s*url\s*=\s*(?:https?:\/\/(?:[^@/\s]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/im.exec(origin);
  return m?.[1] ?? null;
}

/** The overview of the board has this address (#/overview), so no project can have it as its id. */
export const OVERVIEW_ID = 'overview';

export function idFor(name, taken) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
  if (base === OVERVIEW_ID) throw new Error('A project can’t be called “Overview”: that is the page above the projects, with what waits for you in all of them. Give it another name.');
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** A short code for /team, without signs that look alike. It always has a digit, so it is never a word. */
export function newCode(taken) {
  const [letters, digits] = ['ABCDEFGHJKMNPQRSTUVWXYZ', '23456789'];
  const pick = (from) => from[randomInt(from.length)];
  for (;;) {
    const code = pick(letters) + pick(digits) + pick(letters + digits) + pick(letters + digits);
    if (!taken.some((t) => t.toLowerCase() === code.toLowerCase())) return code;
  }
}
const takenBy = (list) => list.flatMap((p) => [p.code, p.id].filter(Boolean));
export const withCodes = (list) => list.reduce((out, p) => [...out, p.code ? p : { ...p, code: newCode([...takenBy(list), ...takenBy(out)]) }], []);

/** A project by its code or its id. */
export const findProject = (list, ref) => list.find((p) => p.code?.toLowerCase() === ref?.toLowerCase()) ?? list.find((p) => p.id === ref?.toLowerCase());

/** "orders-api" -> "Orders api". A name that has capitals already is kept. */
export const nameFor = (repo) => {
  const n = repo.split('/')[1].replace(/[-_]+/g, ' ');
  return /[A-Z]/.test(n) ? n : n[0].toUpperCase() + n.slice(1);
};

/** The account of another project of this owner, or the owner itself, or the active one. */
export function accountFor(repo, projects, accounts) {
  const owner = repo.split('/')[0].toLowerCase();
  const same = projects.find((p) => p.account && p.repo?.split('/')[0].toLowerCase() === owner)?.account;
  return same ?? accounts.find((a) => a.login.toLowerCase() === owner)?.login ?? accounts.find((a) => a.active)?.login ?? null;
}

const DESIGN_FOLDERS = ['ux', 'design', 'designs', 'docs/ux', 'docs/design', 'docs/designs'];
async function designsIn(dir) {
  for (const d of DESIGN_FOLDERS) if ((await readdir(join(dir, d)).catch(() => [])).some((n) => n.endsWith('.html'))) return d;
  return null;
}

/** A folder that is a clone of a GitHub repository, or null. */
export async function readClone(dir) {
  const text = await readFile(join(dir, '.git', 'config'), 'utf8').catch(() => null);
  const repo = text && repoFromConfig(text);
  return repo ? { dir: resolve(dir).replaceAll('\\', '/'), repo, designs: await designsIn(dir) } : null;
}

/**
 * Clones next to the projects the board knows, next to the board, in the user's own folder (`home`) and in
 * its Documents/GitHub, where GitHub Desktop puts them. A folder that is not there or can't be read gives none.
 */
export async function findClones(projects, here, home = homedir()) {
  const roots = new Map([home, join(home, 'Documents', 'GitHub'), dirname(here), ...projects.filter((p) => p.dir).map((p) => dirname(p.dir))].map((d) => [resolve(d).toLowerCase(), resolve(d)]));
  const found = new Map();
  for (const root of roots.values()) {
    const folders = (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && !e.name.startsWith('.'));
    for (const clone of await Promise.all(folders.map((e) => readClone(join(root, e.name))))) {
      // By where it really is: Documents/GitHub may be a link to a folder that is looked in under its own name too.
      if (clone) found.set((await realpath(clone.dir).catch(() => clone.dir)).toLowerCase(), clone);
    }
  }
  const known = new Set(projects.map((p) => p.repo?.toLowerCase()));
  return [...found.values()].filter((c) => !known.has(c.repo.toLowerCase())).sort((a, b) => basename(a.dir).localeCompare(basename(b.dir)));
}

/**
 * Checks what was filled in and turns it into a project. Throws with a message for the user.
 * With `connect`, the repository goes to a project that has none yet, which keeps its id and name.
 */
export async function newProject(input, projects, accounts) {
  const text = (k) => (typeof input[k] === 'string' ? input[k].trim() : '');
  const dir = text('dir').replace(/^"(.*)"$/, '$1');
  if (!/^([a-z]:[\\/]|\/)/i.test(dir)) throw new Error('Give the full path of the folder, for example C:/Users/you/my-project.');
  if (!(await stat(dir).catch(() => null))?.isDirectory()) throw new Error(`There is no folder ${dir}.`);
  const clone = await readClone(dir);
  if (!clone) throw new Error('That folder is not a clone of a GitHub repository. The board needs the folder that holds .git, with GitHub as "origin".');
  const same = projects.find((p) => p.repo?.toLowerCase() === clone.repo.toLowerCase());
  if (same) throw new Error(`${clone.repo} is already on the board as ${same.name}.`);
  const to = text('connect') && projects.find((p) => p.id === text('connect'));
  if (text('connect') && !to) throw new Error('That project is not on the board.');
  if (to?.repo) throw new Error(`${to.name} already has a repository: ${to.repo}.`);
  const name = to?.name ?? (text('name').slice(0, 40) || nameFor(clone.repo));
  const designs = 'designs' in input ? text('designs').replaceAll('\\', '/').replace(/^\.?\/+|\/+$/g, '') : clone.designs;
  if (designs) {
    const folder = resolve(dir, designs);
    if (!folder.startsWith(resolve(dir) + sep) || !(await stat(folder).catch(() => null))?.isDirectory()) throw new Error(`There is no folder "${designs}" in this project. Leave it empty if it has no designs.`);
  }
  const account = text('account') || accountFor(clone.repo, projects, accounts);
  if (account && !accounts.some((a) => a.login === account)) throw new Error(`The GitHub CLI is not signed in as ${account}.`);
  return { id: to?.id ?? idFor(name, projects.map((p) => p.id)), name, ...(to?.code ? { code: to.code } : {}), repo: clone.repo, dir: clone.dir, ...(designs ? { designs } : {}), ...(account ? { account } : {}) };
}

/**
 * Names the folder of the prototype of a project, or takes it away with "none". Returns the project; throws with the reason.
 * The folder is inside the project's folder, also after following links, and is kept from there with "/".
 */
export async function setPrototype(project, folder) {
  if (!folder) throw new Error('Use: node team.mjs prototype <project> <folder | none>');
  const { prototype, ...rest } = project;
  if (folder === 'none') return rest;
  const root = project.dir && (await realpath(project.dir).catch(() => null));
  if (!root || !(await stat(root)).isDirectory()) throw new Error(`${project.name} has no folder on this computer, so there is no place for a prototype.`);
  const real = await realpath(resolve(root, folder)).catch(() => null);
  if (!real || !real.startsWith(root + sep) || !(await stat(real)).isDirectory()) throw new Error(`There is no folder "${folder}" in ${project.name}. Name a folder inside the project's folder.`);
  return { ...rest, prototype: relative(root, real).replaceAll('\\', '/') };
}

/** Adds a project to the list, or replaces the one with the same id. */
export const put = (project) => (list) => (list.some((p) => p.id === project.id) ? list.map((p) => (p.id === project.id ? project : p)) : [...list, project]);

/**
 * Turns a role that is set per project on or off for one project. Returns the project; throws with the reason.
 * `isPrivate` is what GitHub says about the repository. A role that asks the private check (`privateRole`) only goes on for a private one;
 * any other goes on for every project, also one without a repository. A role that is on by default is kept in `rolesOff` when it is off.
 */
export function setRole(project, role, state, settings, isPrivate) {
  if (!['on', 'off'].includes(state)) throw new Error('Use: node team.mjs role <project> <role> on|off');
  if (role === 'lead' || !settings.roles?.[role]) throw new Error(`Unknown role "${role ?? ''}". Choose from ${Object.keys(settings.roles ?? {}).filter((r) => r !== 'lead').join(', ')}.`);
  if (!settings.roles[role].perProject) throw new Error(`The ${role} is not set per project: it can't be turned ${state}.`);
  const asks = privateRole(role, settings);
  const byDefault = settings.roles[role].default === 'on' && !asks;
  if (state === 'on' && asks) {
    if (!project.repo) throw new Error(`${project.name} has no repository yet. The ${role} works from the repository.`);
    const refused = privateOnly(isPrivate, 'role', { name: project.name, role });
    if (refused) throw new Error(refused);
  }
  // A list that becomes empty leaves the project, so off and on again gives the project it was.
  const out = { ...project };
  const keep = (name, wanted) => {
    const list = (project[name] ?? []).filter((r) => r !== role);
    if (wanted) list.push(role);
    if (list.length) out[name] = list;
    else delete out[name];
  };
  keep('roles', state === 'on' && !byDefault);
  keep('rolesOff', state === 'off' && byDefault);
  return out;
}

/**
 * Your settings and projects. The first time there is no config.json yet, so it is made.
 * Two servers may start at once: the one that loses the race reads what the other made. The file
 * is put in place whole (never a write over it), and an empty one is waited for briefly. When it can't be made, one sentence says so.
 */
export async function readConfig(file) {
  const config = { port: 4317, refreshSeconds: 60, projects: [] };
  for (let tries = 0; ; tries++) {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`config.json can't be read: ${e.message}`);
      // Something is at that name but there is nothing to read (a link to nowhere): trying again would never end.
      const cantMake = new Error(`config.json can't be made in ${dirname(resolve(file))}: something is in the way, or the disk doesn't let the board write there.`);
      if (await lstat(file).then(() => true, () => false)) {
        if (await readFile(file).then(() => true, (err) => err.code !== 'ENOENT')) continue; // another server made it just now
        throw cantMake;
      }
      if (tries >= 50) throw cantMake;
      try {
        if (await createJson(file, config, { newline: true })) return config;
      } catch (err) {
        throw new Error(`config.json can't be made in ${dirname(resolve(file))}: ${err.message}`);
      }
      continue;
    }
    if (text.trim() === '' && tries < 50) {
      await new Promise((r) => setTimeout(r, 20));
      continue;
    }
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error(`config.json can't be read: ${e.message}`);
    }
  }
}

let saving = Promise.resolve();

/**
 * Changes the list in config.json and keeps everything else in that file. One at a time within this program: two at once
 * would both read the old list, and a removed project could come back.
 */
export function saveProjects(file, change) {
  const saved = saving.then(async () => {
    const config = await readConfig(file);
    config.projects = withCodes(change(config.projects));
    await saveJson(file, config, { newline: true });
    return config.projects;
  });
  // The caller gets the error; the next one in line goes on.
  saving = saved.catch(() => {});
  return saved;
}

/**
 * A role on or off for one project, as the button on Home and `node team.mjs role` both do it: config.json and the answer
 * about that role. So a role that was turned off is "Not needed" and not something missing. `isPrivate` is what GitHub
 * said just now about `project.repo`; a project that meanwhile has another repository does not count as private.
 */
export async function turnRole({ root, project, role, state, settings, isPrivate, moment = null }) {
  await saveProjects(join(root, 'config.json'), (list) => {
    if (!list.some((p) => p.id === project.id)) throw new Error(`${project.name} is not on the board any more.`);
    return list.map((p) => (p.id === project.id ? setRole(p, role, state, settings, p.repo === project.repo && isPrivate) : p));
  });
  if (!POINTS.some((p) => p.id === role)) return;
  const before = (await readSetupAnswers(root, project.id)).answers[role];
  await saveSetupAnswer(root, project.id, role, state === 'on' ? 'yes' : 'no', before?.moment ?? moment);
}
