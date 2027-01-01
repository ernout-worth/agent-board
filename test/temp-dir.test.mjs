// Every test cleans up its folders with `removeTempDir`: a plain removal fails on a busy computer while something still
// writes there. This reads the test files and looks for a removal of a folder that goes another way.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// The helper itself, and this file, which quotes the calls below.
const SKIP = ['test/temp-dir.mjs', 'test/temp-dir.test.mjs'];

// Removals of a folder that stay as they are: [file, the call, how often it is there, why].
const ALLOWED = [
  ['test/found-report.test.mjs', "rm(join(w.folder('rev'), 'data'), { recursive: true })", 2, 'the test is about a worktree whose reports are gone'],
  ['test/found-report.test.mjs', "rm(join(w.folder('sec'), 'data'), { recursive: true })", 1, 'the test is about a worktree whose reports are gone'],
  ['test/found-report.test.mjs', "rm(join(w.folder('rev'), 'data'), { recursive: true, force: true })", 1, 'the next case starts without the report of the one before'],
  ['test/found-report.test.mjs', 'rm(w.boards, { recursive: true, force: true })', 2, 'the test is about a board without this folder'],
  ['test/map-files.test.mjs', 'rm(folder, { recursive: true })', 1, 'the test is about a map folder that is gone'],
  ['test/no-github.mjs', 'rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })', 1, 'runs while the process exits, where nothing can be awaited'],
  ['test/own-tickets.test.mjs', "rm(join(b.dir, 'data', 'p', 'own-tickets'), { recursive: true })", 1, 'the test is about a project without this folder'],
  ['test/pause.test.mjs', "rm(join(b.dir, 'data', 'q'), { recursive: true })", 1, 'the next watch of that test must not hand out what the other project asked'],
  ['test/prototype-git.test.mjs', "rm(join(p.dir, 'proto/deeper'), { recursive: true })", 1, 'the test is about a folder removed since the stories'],
  ['test/prototype-git.test.mjs', "rm(join(p.dir, 'proto'), { recursive: true })", 1, 'the test is about a prototype folder that is gone'],
  ['test/prototype.test.mjs', 'rm(dir, { recursive: true })', 2, 'the test empties the folder and fills it again'],
  ['test/rounds.test.mjs', "rm(join(root, 'data', 'p', 'fixes', 'rounds'), { recursive: true })", 1, 'the test is about rounds that are gone'],
  ['test/rounds.test.mjs', "rm(join(dir, 'data', 'p', 'reviews', 'rounds'), { recursive: true })", 2, 'the test is about rounds that are gone'],
  ['test/rounds.test.mjs', "rm(join(fixes, 'rounds'), { recursive: true })", 1, 'the test is about rounds that are gone'],
  ['test/waiting-chats.test.mjs', 'rm(sessions, { recursive: true, force: true })', 1, 'the test is about a board that can’t read the sessions'],
  ['test/waits-notices.test.mjs', "rm(join(root, 'data', 'demo', 'reviews'), { recursive: true, force: true })", 1, 'the test is about a project without reviews'],
];

/** The calls in a source that remove a folder: an `rm` or `rmdir` that says `recursive`, from its name to its last bracket. */
function folderRemovals(source) {
  const calls = [];
  for (const { index } of source.matchAll(/\b(?:rm|rmdir)(?:Sync)?\(/g)) {
    let depth = 0;
    let end = source.indexOf('(', index);
    do depth += source[end] === '(' ? 1 : source[end] === ')' ? -1 : 0;
    while (depth && ++end < source.length);
    const call = source.slice(index, end + 1);
    if (/\brecursive\b/.test(call)) calls.push(call);
  }
  return calls;
}

test('no test removes a temporary folder without removeTempDir', async () => {
  const found = new Map();
  for (const folder of ['test', 'e2e']) {
    for (const name of await readdir(join(ROOT, folder), { recursive: true })) {
      const file = `${folder}/${name.replaceAll('\\', '/')}`;
      if (!/\.[cm]?js$/.test(file) || SKIP.includes(file)) continue;
      for (const call of folderRemovals(await readFile(join(ROOT, file), 'utf8'))) {
        const key = `${file}: ${call}`;
        found.set(key, (found.get(key) ?? 0) + 1);
      }
    }
  }
  const allowed = new Map(ALLOWED.map(([file, call, times]) => [`${file}: ${call}`, times]));
  const byHand = [...found].filter(([key, times]) => times > (allowed.get(key) ?? 0)).map(([key]) => key);
  assert.deepEqual(byHand, [], 'use removeTempDir from test/temp-dir.mjs, or add the removal to ALLOWED with why');
  const stale = [...allowed].filter(([key, times]) => times > (found.get(key) ?? 0)).map(([key]) => key);
  assert.deepEqual(stale, [], 'these are no longer there: take them out of ALLOWED');
});
