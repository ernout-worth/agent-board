// Asks Git which files of a prototype there are on a commit. Only reads: a list of arguments, no shell.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// --literal-pathspecs: a folder name is never read as a pattern. LC_ALL: the message below is compared.
const git = async (dir, args) => (await run('git', ['--literal-pathspecs', ...args], { cwd: dir, env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 64 << 20, timeout: 60_000, windowsHide: true })).stdout;

/** The files under `path` (from the root of the repository) on a commit, or null when Git doesn't have that commit. */
const filesOn = async (dir, commit, path) => git(dir, ['ls-tree', '-r', '-z', '--name-only', '--full-tree', commit, '--', path]).then((out) => out.split('\0').filter(Boolean), () => null);

/**
 * What Git knows about `folder` of the project in `dir`:
 * `prefix`: the folder from the root of the repository, which is what the stories name their files from.
 * `tracked`: the folder is in Git now. `files`: what is in it on `commit`, null when that commit is not there or none was given.
 * `failed`: Git could not be asked at all, with why; then nothing else is known.
 */
export async function lookInGit(dir, folder, commit) {
  let above;
  try {
    above = (await git(dir, ['rev-parse', '--show-prefix'])).replace(/\r?\n$/, '');
  } catch (e) {
    if (/not a git repository/i.test(e.stderr ?? '')) return { prefix: folder, tracked: false, files: null };
    return { prefix: folder, failed: (e.stderr || e.message).trim().split('\n')[0] };
  }
  const prefix = above + folder;
  const now = await filesOn(dir, 'HEAD', prefix); // null in a repository without a commit
  return { prefix, tracked: Boolean(now?.length), files: commit ? await filesOn(dir, commit, prefix) : null };
}
