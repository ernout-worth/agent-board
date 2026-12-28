// Asks Git which files of a prototype there are on a commit. Only reads: a list of arguments, no shell.
import { execFile } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// --literal-pathspecs: a folder name is never read as a pattern. LC_ALL: the messages below are compared.
const git = async (dir, args) => (await run('git', ['--literal-pathspecs', ...args], { cwd: dir, env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 64 << 20, timeout: 60_000, windowsHide: true })).stdout;

/**
 * Whether Git has this as a commit. "No" is exit 1 without an error (not there) or with the one that says it is another
 * kind of object. Exit 1 with any other error, such as a damaged pack index, and every other failure throw.
 */
const isCommit = (dir, rev) => git(dir, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]).then(() => true, (e) => {
  if (e.code === 1 && /^(error: [^\n]*expected commit type[^\n]*\n)?$/.test(e.stderr)) return false;
  throw e;
});

/** Whether HEAD has a commit. Only a repository that says it has none counts as none. */
const hasHead = (dir) => git(dir, ['log', '-1', '--format=']).then(() => true, (e) => {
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
    // --no-optional-locks: looking does not write the index. --untracked-files: whatever the user's settings say.
    const dirty = (await git(dir, ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=all', '--', folder])).trim() !== '';
    return { prefix, commit, dirty };
  } catch (e) {
    return { failed: firstLine(e) };
  }
}
