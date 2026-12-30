// A file or folder that can't be opened or saved (AB-296): `watch` says which and goes on for the other projects, and
// `next` on pause still tells the agent not to begin. Everything here is invented and runs in a temporary folder.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { board, later, sleep } from './board-on-fake.mjs';
import { issue } from './fake-gh.mjs';
import { unusableLine } from '../src/team.mjs';
import { spawnWatch } from './ports.mjs';

const run = promisify(execFile);

/** A board with a second project `q`. `write` puts a file in data/<project>/, `watch` starts `watch` for all projects. */
async function twoProjects(t) {
  const b = await board(t, { start: { issues: [issue(1)], prs: [] } });
  const config = JSON.parse(await readFile(join(b.dir, 'config.json'), 'utf8'));
  config.projects.push({ id: 'q', name: 'Other', code: 'Q1CD' });
  await writeFile(join(b.dir, 'config.json'), JSON.stringify(config));
  const at = (project, path) => join(b.dir, 'data', project, path);
  const write = async (project, path, value) => {
    await mkdir(join(at(project, path), '..'), { recursive: true });
    await writeFile(at(project, path), typeof value === 'string' ? value : JSON.stringify(value));
  };
  /** An answer to a brief, which `watch` hands out. */
  const answer = async (project, question) => {
    await write(project, 'briefs/shop.md', '# Shop\nStatus: draft\n');
    await write(project, 'answers/shop/1.json', { n: 1, question, choice: 'Green', status: 'new', at: later() });
  };
  const watch = () => {
    const child = spawnWatch([], { cwd: b.dir, env: b.env });
    t.after(() => child.kill());
    const said = { out: '', err: '', child };
    child.stdout.on('data', (c) => (said.out += c));
    child.stderr.on('data', (c) => (said.err += c));
    said.ended = new Promise((resolve) => child.on('close', resolve));
    return said;
  };
  return { ...b, at, write, answer, watch };
}

/** Waits until `watch` has said this much, then two more looks, so a line said twice would show. */
async function looks(said, words) {
  for (const end = Date.now() + 20_000; !words.test(said.err); await sleep(100)) {
    assert.ok(Date.now() < end && said.child.exitCode === null, `no ${words} in: ${said.err}`);
  }
  await sleep(4500);
}

test('a file in the place of a folder stops nothing: `watch` says it once with the project, and hears the other one', async (t) => {
  const b = await twoProjects(t);
  await b.write('p', 'merged-seen', 'not a folder');
  // One broken file is named the same way, also next to the folder.
  await b.write('p', 'answers/shop/approve.json', '{ half');
  const said = b.watch();
  await looks(said, /merged-seen/);
  assert.equal(said.child.exitCode, null, said.err);
  assert.equal(said.err.match(/^watch: Invented: The approval approve\.json of the brief “shop” is not valid JSON.*$/gm)?.length, 1, said.err);
  await b.answer('q', 'Which size?');
  assert.equal(await said.ended, 0, said.err);
  assert.match(said.out, /Which size/);
  assert.deepEqual(said.err.match(/^.*merged-seen.*$/gm), ['watch: Invented: The board can’t use data/p/merged-seen (ENOTDIR), so it may not hand out all of this project.']);
});

test('a broken record of a merge is named once, also next to a folder that stops the merges', async (t) => {
  const b = await twoProjects(t);
  await b.write('p', 'merged-seen', 'not a folder');
  await b.write('p', `auto-merge/5-${'5'.repeat(40)}.json`, '{ half');
  const said = b.watch();
  await looks(said, /auto-merge/);
  assert.equal(said.err.match(/^watch: Invented: The board can’t read data\/p\/auto-merge\/5-.*$/gm)?.length, 1, said.err);
});

test('`watch` names every folder it reads that can’t be opened, and hears the project once that folder is right again', async (t) => {
  const b = await twoProjects(t);
  const folders = ['fixes', 'ideas', 'requests', 'briefs', 'answers', 'review-answers', 'choices', 'choice-answers', 'merged-seen', 'own-tickets'];
  for (const folder of folders) await b.write('p', folder, 'not a folder');
  const said = b.watch();
  await looks(said, /own-tickets/);
  for (const folder of folders) assert.equal(said.err.match(new RegExp(`^watch: Invented: .*data/p/${folder} \\(ENOTDIR\\).*$`, 'gm'))?.length, 1, `${folder}: ${said.err}`);
  assert.equal(said.out, '');
  await rm(b.at('p', 'briefs'));
  await rm(b.at('p', 'answers'));
  await b.answer('p', 'Which colour?');
  assert.equal(await said.ended, 0, said.err);
  assert.match(said.out, /Which colour/);
});

test('a folder that breaks again is named again', async (t) => {
  const b = await twoProjects(t);
  await b.write('p', 'requests', 'not a folder');
  const said = b.watch();
  await looks(said, /requests/);
  await rm(b.at('p', 'requests'));
  await sleep(4500);
  await b.write('p', 'requests', 'not a folder');
  await looks(said, /requests[^]*requests/);
  assert.equal(said.err.match(/^watch: Invented: .*data\/p\/requests.*$/gm).length, 2, said.err);
});

test('only an error of a file in the folder of the project gets a line; every other one stops the command', () => {
  const error = (more) => Object.assign(new Error('invented'), more);
  const root = join('board');
  const path = join(root, 'data', 'p', 'fixes', '9.json');
  assert.match(unusableLine(root, 'p', error({ code: 'EACCES', path: `${path}.01234567-89ab-cdef-0123-456789abcdef.tmp` })), /^The board can’t use data\/p\/fixes\/9\.json \(EACCES\)/);
  for (const other of [join(root, 'config.json'), join(root, 'data', 'q', 'fixes'), join(root, 'data', 'pq')]) assert.equal(unusableLine(root, 'p', error({ code: 'EACCES', path: other })), null, other);
  assert.equal(unusableLine(root, 'p', error({ code: 'EISDIR' })), null);
  assert.equal(unusableLine(root, 'p', error({ path })), null);
});

test('after Play `next` says "Go on." when the note can’t be removed, and why', async (t) => {
  const b = await twoProjects(t);
  await b.write('p', 'waiting-for-play', 'not a folder');
  const env = { ...b.env, CLAUDE_CODE_HOST_SESSION_ID: 'local_one' };
  const { stdout, stderr } = await run(process.execPath, ['team.mjs', 'next', 'p', 'write the test'], { cwd: b.dir, env });
  assert.equal(stdout, 'Go on.\n');
  assert.match(stderr, /^Your note of the pause could not be removed \(E[A-Z]+\)\. That does not hold you back\.\n$/);
});

// Only there can a folder be made so that nothing can be written in it.
test('a save of `watch` that keeps failing is said once, and GitHub is not read at every look', { skip: process.platform === 'win32' || process.getuid() === 0 }, async (t) => {
  const b = await twoProjects(t);
  // A request for a pull request that is gone: `watch` wants to mark it as out of date.
  await b.write('p', 'fixes/9.json', { pr: 9, headSha: '5'.repeat(40), status: 'new', kind: 'reviewed', requestedAt: later() });
  await chmod(b.at('p', 'fixes'), 0o500);
  try {
    const calls = async () => (await b.fake.calls()).length;
    const before = await calls();
    const said = b.watch();
    for (const end = Date.now() + 20_000; !/fixes/.test(said.err); await sleep(100)) assert.ok(Date.now() < end, said.err);
    const reading = (await calls()) - before;
    // Past the second wait, so a line that a waiting reader drops would show again.
    await sleep(15_000);
    // One reading at the start, then after 2 and 10 more seconds: not one at every look, which would be eight.
    const all = (await calls()) - before;
    assert.ok(reading > 0 && all <= reading * 4, `${all} calls, ${reading} for the first reading`);
    assert.deepEqual(said.err.match(/^.*fixes.*$/gm), ['watch: Invented: The board can’t use data/p/fixes/9.json (EACCES), so it may not hand out all of this project.']);
    said.child.kill();
  } finally {
    await chmod(b.at('p', 'fixes'), 0o700);
  }
});

test('`next` on pause still says not to begin when the note can’t be saved', async (t) => {
  const b = await twoProjects(t);
  assert.equal((await b.post('pause', { paused: true })).status, 200);
  await b.write('p', 'waiting-for-play', 'not a folder');
  const env = { ...b.env, CLAUDE_CODE_HOST_SESSION_ID: 'local_one' };
  await assert.rejects(run(process.execPath, ['team.mjs', 'next', 'p', 'write the test'], { cwd: b.dir, env }), (e) => {
    assert.equal(e.code, 1);
    assert.match(e.stderr, /^Invented is on pause.*Do not begin this: save what you have and end your turn\. The lead tells you when it goes on\. Your next step could not be noted on the board \(E[A-Z]+\): name it in your report\.\n$/);
    return true;
  });
});
