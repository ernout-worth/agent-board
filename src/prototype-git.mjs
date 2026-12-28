// Asks Git which files of a prototype there are on a commit. Only reads: a list of arguments, no shell.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// --literal-pathspecs: a folder name is never read as a pattern. LC_ALL: the message below is compared.
const git = async (dir, args) => (await run('git', ['--literal-pathspecs', ...args], { cwd: dir, env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 64 << 20, timeout: 60_000, windowsHide: true })).stdout;

/** Whether Git has this as a commit. Exit 1 says no (not there, or a tree or a file); every other failure throws. */
const isCommit = (dir, rev) => git(dir, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]).then(() => true, (e) => {
  if (e.code === 1) return false;
  throw e;
});

/** The files under `path` (from the root of the repository) on a commit, or null when Git doesn't have that commit. */
const filesOn = async (dir, commit, path) => ((await isCommit(dir, commit)) ? (await git(dir, ['ls-tree', '-r', '-z', '--name-only', '--full-tree', commit, '--', path])).split('\0').filter(Boolean) : null);

const firstLine = (e) => (e.stderr || e.message).trim().split('\n')[0];

/**
 * What Git knows about `folder` of the project in `dir`:
 * `prefix`: the folder from the root of the repository, which is what the stories name their files from.
 * `tracked`: the folder is in Git now. `files`: what is in it on `commit`, null when that commit is not there or none was given.
 * `failed`: Git could not be asked, or gave an error, with why; then nothing else is known.
 */
export async function lookInGit(dir, folder, commit) {
  let above;
  try {
    above = (await git(dir, ['rev-parse', '--show-prefix'])).replace(/\r?\n$/, '');
  } catch (e) {
    if (/not a git repository/i.test(e.stderr ?? '')) return { prefix: folder, tracked: false, files: null };
    return { prefix: folder, failed: firstLine(e) };
  }
  const prefix = above + folder;
  try {
    const now = await filesOn(dir, 'HEAD', prefix); // null in a repository without a commit
    return { prefix, tracked: Boolean(now?.length), files: commit ? await filesOn(dir, commit, prefix) : null };
  } catch (e) {
    return { prefix, failed: firstLine(e) };
  }
}
