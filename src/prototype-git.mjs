// Asks Git about the folder of a prototype: its files on a commit, and what changed since the stories were written.
// Only reads: a list of arguments and no shell, `--` before a path, a time limit, nothing from the network, and no
// other program started, whatever the settings of the user or of the folder say (AB-117).
import { execFile } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** How long one call may take. A shorter time is only for the tests. */
const GIT_MS = Number(process.env.AGENT_BOARD_GIT_MS) || 30_000;

// The variables of Git that stay: where the settings are, and two that only make Git stricter. Others can point Git
// at another repository, add settings, start a program or write a trace.
const KEPT = /^GIT_(CONFIG_(GLOBAL|SYSTEM|NOSYSTEM)|CEILING_DIRECTORIES|EXEC_PATH|TEST_ASSUME_DIFFERENT_OWNER)$/i;

/** The environment of a call. `settings` win over every file of settings. */
function environment(settings) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name) || KEPT.test(name)));
  settings.forEach(([key, value], i) => Object.assign(env, { [`GIT_CONFIG_KEY_${i}`]: key, [`GIT_CONFIG_VALUE_${i}`]: value }));
  return Object.assign(env, {
    LC_ALL: 'C', // the messages below are compared
    GIT_CONFIG_COUNT: String(settings.length),
    GIT_OPTIONAL_LOCKS: '0',
    // A partial clone fetches what it misses, over the network and with the user's ssh or password helper.
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: '',
    GIT_TERMINAL_PROMPT: '0',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_TRACE2: '0',
    GIT_TRACE2_EVENT: '0',
    GIT_TRACE2_PERF: '0',
  });
}

// `core.fsmonitor` and hooks are programs of the user or the folder. A call that runs out of time is killed outright.
const SAFE = ['--literal-pathspecs', '--no-pager', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null'];
const git = async (dir, args, settings = []) => (await run('git', [...SAFE, ...args], { cwd: dir, env: environment(settings), maxBuffer: 64 << 20, timeout: GIT_MS, killSignal: 'SIGKILL', windowsHide: true })).stdout;

/**
 * What is not committed in `folder`, as `git status` says it. This is the one call that reads the files themselves, and
 * for that Git runs the filters of the settings: each is set to nothing here. A submodule is not entered, as Git would
 * start itself there with the submodule's own settings: `dirty` looks only at which commit it stands on and at whether
 * it was added, which needs no Git in there.
 */
async function uncommitted(dir, folder) {
  const names = await git(dir, ['config', '--null', '--name-only', '--get-regexp', '^filter\\.']).catch((e) => {
    if (e.code === 1 && !e.stderr) return '';
    throw e;
  });
  const drivers = new Set(names.split('\0').filter(Boolean).map((name) => name.slice(0, name.lastIndexOf('.'))));
  const off = [...drivers].flatMap((driver) => [[`${driver}.clean`, ''], [`${driver}.smudge`, ''], [`${driver}.process`, ''], [`${driver}.required`, 'false']]);
  const out = await git(dir, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=normal', '--ignore-submodules=dirty', '--', folder], off);
  return out !== '';
}

/**
 * Whether Git has this as a commit. "No" is exit 1 without an error (not there) or with the one that says it is another
 * kind of object. Exit 1 with any other error, such as a damaged pack index, and every other failure throw.
 */
const isCommit = (dir, rev) => git(dir, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]).then(() => true, (e) => {
  if (e.code === 1 && /^(error: [^\n]*expected commit type[^\n]*\n)?$/.test(e.stderr)) return false;
  throw e;
});

/** Whether HEAD has a commit. Only a repository that says it has none counts as none. */
const hasHead = (dir) => git(dir, ['log', '-1', '--no-show-signature', '--format=']).then(() => true, (e) => {
  if (/does not have any commits yet/.test(e.stderr ?? '')) return false;
  throw e;
});

/** The files under `path` (from the root of the repository) on a commit, or null when Git doesn't have that commit. */
const filesOn = async (dir, commit, path) => ((await isCommit(dir, commit)) ? (await git(dir, ['ls-tree', '-r', '-z', '--name-only', '--full-tree', commit, '--', path])).split('\0').filter(Boolean) : null);

const firstLine = (e) => (e.stderr || e.message).trim().split('\n')[0];

/** How many folders above `dir` the nearest `.git` is (0 is in `dir` itself), with those folders' names; null without one. */
async function nearestGit(dir) {
  const below = [];
  for (let at = await realpath(dir); ; at = dirname(at)) {
    const found = await lstat(join(at, '.git')).catch((e) => {
      if (e.code === 'ENOENT') return null;
      throw e;
    });
    if (found) return { up: below.length, below, at };
    if (dirname(at) === at) return null;
    below.unshift(basename(at));
  }
}

/**
 * What Git knows about `folder` of the project in `dir`:
 * `prefix`: the folder from the root of the repository, which is what the stories name their files from.
 * `tracked`: the folder is in Git now. `files`: what is in it on `commit`, null when that commit is not there or none was given.
 * `failed`: Git could not be asked, or gave an error, with why; then nothing else is known.
 */
export async function lookInGit(dir, folder, commit) {
  let above = null; // null: not in a repository
  try {
    above = (await git(dir, ['rev-parse', '--show-prefix'])).replace(/\r?\n$/, '');
  } catch (e) {
    if (!/not a git repository/i.test(e.stderr ?? '')) return { prefix: folder, failed: firstLine(e) };
  }
  try {
    // Git passes over a `.git` folder it doesn't recognise, and then answers from a repository further up or says
    // there is none. So the nearest `.git` has to be the one it used.
    const nearest = await nearestGit(dir);
    if (nearest && (above === null || nearest.up < above.split('/').length - 1)) {
      return { prefix: [...nearest.below, folder].join('/'), failed: `there is a .git in ${nearest.at.replaceAll('\\', '/')} that Git does not recognise` };
    }
  } catch (e) {
    if (!e.code) throw e;
    return { prefix: folder, failed: e.message };
  }
  if (above === null) return { prefix: folder, tracked: false, files: null };
  const prefix = above + folder;
  try {
    const now = (await hasHead(dir)) ? await filesOn(dir, 'HEAD', prefix) : null;
    return { prefix, tracked: Boolean(now?.length), files: commit ? await filesOn(dir, commit, prefix) : null };
  } catch (e) {
    return { prefix, failed: firstLine(e) };
  }
}

/**
 * The last commit of `folder` of the project in `dir`, and whether something in it is not committed. Only reads.
 * { prefix, commit, dirty }: `commit` is null when the folder is not in Git. { failed } when Git can't be asked, and
 * { nested: true } when the project keeps the folder as a repository of its own: its commits hold none of the files.
 */
export async function lastCommitOf(dir, folder) {
  const { prefix, tracked, failed } = await lookInGit(dir, folder, null);
  if (failed) return { failed };
  if (!tracked) return { prefix, commit: null, dirty: false };
  try {
    // Mode 160000 is how Git keeps a repository inside another one (a submodule or gitlink).
    if ((await git(dir, ['ls-tree', 'HEAD', '--', folder])).startsWith('160000 ')) return { nested: true };
    const commit = (await git(dir, ['log', '-1', '--no-show-signature', '--format=%H', 'HEAD', '--', folder])).trim();
    return { prefix, commit, dirty: await uncommitted(dir, folder) };
  } catch (e) {
    return { failed: firstLine(e) };
  }
}

/** Whether a commit keeps a repository inside another one (mode 160000) at or under `path`. */
const hasSubmodule = async (dir, commit, path) => (await git(dir, ['ls-tree', '-r', '-z', '--full-tree', commit, '--', path])).split('\0').some((line) => line.startsWith('160000 '));

const dayOf = async (dir, commit) => (await git(dir, ['rev-list', '-1', '--no-commit-header', '--format=%cI', commit])).trim();

/**
 * Compares `folder` of the project in `dir` on `commit` (that of the stories) with the last commit on this computer.
 * { compared: true, branch, from: { commit, at }, to: { commit, at }, changed, dirty }: `changed` are the files that
 * differ, from the root of the repository, a renamed one under both names; `branch` is null without one; `dirty` says
 * that something in the folder is not committed, which `changed` does not hold.
 * { compared: false, why, dirty? } when the board can't know, which is never "not changed". `why` is
 * 'not-in-git', 'no-commit' (the stories name none that is here with files of the folder), 'submodule' (part of the
 * folder is a repository of its own) or 'git' (Git gave an error, in `error`).
 */
export async function compareWithStories(dir, folder, commit) {
  // Anything else is not handed to Git: a text that starts with "-" would be read as an option.
  const from = typeof commit === 'string' && /^[0-9a-f]{40}$/.test(commit) ? commit : null;
  const found = await lookInGit(dir, folder, from);
  const cannot = (why, more) => ({ compared: false, why, ...more });
  if (found.failed) return cannot('git', { error: found.failed });
  // In Git now, or on the commit of the stories: a folder that was removed since then has changed.
  if (!found.tracked && !found.files?.length) return cannot('not-in-git');
  if (!found.files?.length) return cannot('no-commit');
  try {
    // Asked once: what follows is about one commit, also when another one is made meanwhile.
    const to = (await git(dir, ['rev-parse', '--verify', 'HEAD^{commit}'])).trim();
    if ((await hasSubmodule(dir, from, found.prefix)) || (await hasSubmodule(dir, to, found.prefix))) return cannot('submodule');
    const changed = (await git(dir, ['diff-tree', '-r', '-z', '--name-only', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-relative', '--ignore-submodules=none', from, to, '--', folder])).split('\0').filter(Boolean);
    const branch = await git(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD']).then((out) => out.trim(), (e) => {
      if (e.code === 1) return null;
      throw e;
    });
    return { compared: true, branch, from: { commit: from, at: await dayOf(dir, from) }, to: { commit: to, at: await dayOf(dir, to) }, changed, dirty: await uncommitted(dir, folder) };
  } catch (e) {
    return cannot('git', { error: firstLine(e) });
  }
}

/**
 * Which stories the changed files touch. `stories` is a version as `readStories` gives it. A file under "quiet" and in
 * no story or "shared" counts for nothing. A story that is gone holds no file.
 * { stories: ids, shared: paths, unknown: paths, files: [{ path, stories, shared }] }: nothing in it, then no notice.
 */
export function touchedBy(stories, changed) {
  // macOS can write a letter with an accent as two characters.
  const nfc = (text) => text.normalize('NFC');
  const holds = (list, path) => list.some((entry) => (entry.endsWith('/') ? path.startsWith(nfc(entry)) : path === nfc(entry)));
  const live = stories.epics.flatMap((epic) => epic.stories).filter((story) => !story.gone);
  const files = changed.flatMap((path) => {
    const p = nfc(path);
    const of = live.filter((story) => holds(story.files, p)).map((story) => story.id);
    const shared = holds(stories.shared, p);
    return !of.length && !shared && holds(stories.quiet, p) ? [] : [{ path, stories: of, shared }];
  });
  return {
    stories: [...new Set(files.flatMap((f) => f.stories))].sort((a, b) => a.slice(1) - b.slice(1)),
    shared: files.filter((f) => f.shared).map((f) => f.path),
    unknown: files.filter((f) => !f.shared && !f.stories.length).map((f) => f.path),
    files,
  };
}

/**
 * `compare` at most once in `seconds` per project: who asks in between gets the same answer, also while Git is still
 * being asked. One that still runs is not started again. With an earlier answer to the same question nobody waits longer
 * than `wait` ms: a slow Git holds up no page and no click. New stories (another commit) or another folder are looked at
 * at once. A project without a prototype gives null and starts no Git.
 */
export function comparedAtMost(seconds, { compare = compareWithStories, now = Date.now, wait = 2000 } = {}) {
  const last = new Map(); // id -> { question, at, done, answer, before }
  return async (project, commit) => {
    if (!project.prototype || !project.dir) return null;
    const question = JSON.stringify([project.dir, project.prototype, commit]);
    let entry = last.get(project.id);
    const same = entry?.question === question;
    if (!same || (entry.done && now() - entry.at >= seconds * 1000)) {
      const next = { question, at: now(), done: false, before: same ? entry.answer : null };
      // What goes wrong here is "not known" too: a page never fails on it.
      next.answer = Promise.resolve().then(() => compare(project.dir, project.prototype, commit)).catch(() => ({ compared: false, why: 'git' })).finally(() => (next.done = true));
      last.set(project.id, (entry = next));
    }
    if (entry.done || !entry.before) return entry.answer;
    let timer;
    const late = new Promise((resolve) => (timer = setTimeout(resolve, wait, entry.before)));
    return Promise.race([entry.answer, late]).finally(() => clearTimeout(timer));
  };
}
