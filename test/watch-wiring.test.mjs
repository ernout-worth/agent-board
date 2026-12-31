// What `watch` itself does so that no request stays with it (AB-305). team.mjs runs on a copy of the board, with a stand-in
// for GitHub; everything here is invented.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFile, chmod, cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakeGitHub, issue, pull } from './fake-gh.mjs';
import './no-github.mjs';
import { runWatch } from './ports.mjs';
import { removeTempDir } from './temp-dir.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const HEAD = '5'.repeat(40);

/** A board of one project. `fix` is a request for a fix that lies on this computer. */
async function world(t, { fix = true, account } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'watch-wiring-'));
  const fake = await fakeGitHub({ issues: [issue(1)], prs: [pull(5, { headRefOid: HEAD, closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] });
  t.after(async () => {
    await removeTempDir(dir);
    await removeTempDir(fake.bin);
  });
  for (const f of ['team', 'team.mjs', 'server.mjs', 'src', 'public']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await mkdir(join(dir, 'sessions'));
  await mkdir(join(dir, 'data', 'p', 'fixes'), { recursive: true });
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'Invented', code: 'P1AB', repo: 'o/r', account, dir: join(dir, 'code') }] }));
  if (fix) await writeFile(join(dir, 'data', 'p', 'fixes', '5.json'), JSON.stringify({ kind: 'reviewed', pr: 5, headSha: HEAD, requestedAt: '2026-06-02T10:00:00Z', status: 'new', note: '', findings: [] }));
  const env = { ...process.env, PATH: fake.path, AGENT_BOARD_SESSIONS: join(dir, 'sessions') };
  // `timeout` ends a `watch` that goes on waiting.
  const watch = (more = {}, timeout = 30_000) => runWatch(['p'], { cwd: dir, env: { ...env, ...more }, timeout, killSignal: 'SIGKILL' }).then(({ stdout, stderr }) => ({ code: 0, out: stdout, err: stderr }), (e) => ({ code: e.code, signal: e.signal, late: e.killed, out: e.stdout, err: e.stderr }));
  /** A `gh` of the test's own, before the stand-in: `script` is run by the shell. */
  const gh = async (script) => {
    await mkdir(join(dir, 'bin'), { recursive: true });
    await writeFile(join(dir, 'bin', 'gh'), `#!/bin/sh\n${script}\n`);
    await chmod(join(dir, 'bin', 'gh'), 0o755);
    env.PATH = `${join(dir, 'bin')}${delimiter}${fake.path}`;
  };
  /** A file that never answers: a pipe nobody writes into. It goes with the folder. */
  const silent = async (...path) => {
    await mkdir(join(dir, ...path.slice(0, -1)), { recursive: true });
    execFileSync('mkfifo', [join(dir, ...path)]);
  };
  /** `watch` ended by itself, also with a thread that is still reading, and said the line of the stuck look. */
  const stuckAt = (ended, what) => {
    assert.ok(!ended.late, `watch kept running:\n${ended.err}`);
    assert.equal(ended.signal, 'SIGKILL');
    assert.match(ended.err, new RegExp(`^watch: the look at ${what} has not ended .*start it again\\.$`, 'm'));
  };
  return { dir, fake, watch, gh, silent, stuckAt };
}

const shell = { skip: process.platform === 'win32' && 'the stand-in is a shell script, and the pipe needs mkfifo' };

/** A choice of the lead that the user answered: a request that needs no GitHub. */
async function choice(w) {
  for (const folder of ['choices', 'choice-answers/1']) await mkdir(join(w.dir, 'data', 'p', ...folder.split('/')), { recursive: true });
  await writeFile(join(w.dir, 'data', 'p', 'choices', '1.json'), JSON.stringify({ n: 1, status: 'open', item: 'Invented?', q: 'Invented?', options: [{ text: 'Yes', advised: true }, { text: 'No' }] }));
  await writeFile(join(w.dir, 'data', 'p', 'choice-answers', '1', '1.json'), JSON.stringify({ n: 1, question: 'Invented?', status: 'new', choice: 'Yes' }));
}

test('code that changed on disk ends `watch` with a line, and unchanged code does not', async (t) => {
  const w = await world(t, { fix: false });
  const quiet = await w.watch({ AGENT_BOARD_CODE_MS: '100' }, 4000);
  assert.doesNotMatch(quiet.err, /code of the board changed/);
  let ended;
  const running = w.watch({ AGENT_BOARD_CODE_MS: '100' }).then((r) => (ended = r));
  // Changed again and again: nobody knows when a busy computer has `watch` started.
  while (!ended) {
    await new Promise((r) => setTimeout(r, 1000));
    await appendFile(join(w.dir, 'team.mjs'), '\n// invented change\n');
  }
  await running;
  assert.deepEqual([ended.code, ended.out], [0, '']);
  assert.match(ended.err, /^watch: the code of the board changed on disk.*start it again\.$/m);
});

test('a look that never ends is named with its reader, and `watch` ends', shell, async (t) => {
  const w = await world(t);
  await w.gh('exec sleep 8');
  w.stuckAt(await w.watch({ AGENT_BOARD_LOOK_MS: '2000' }), 'the fix requests of Invented');
});

test('what the other readers find still comes through when one never ends', shell, async (t) => {
  const w = await world(t);
  await w.gh('exec sleep 8');
  await choice(w);
  const ended = await w.watch({ AGENT_BOARD_LOOK_MS: '2000' });
  assert.equal(JSON.parse(ended.out || '[]')[0]?.kind, 'choice', ended.err);
  w.stuckAt(ended, 'the fix requests of Invented');
});

test('a file on this computer that never answers: the line is said and the program is gone', shell, async (t) => {
  for (const [path, what] of [[['data', 'p', 'requests', '1.json'], 'the other requests of Invented'], [['data', 'p', 'auto-merge', 'pause.json'], 'the pause of Invented'], [['src', 'invented.mjs'], 'the code of the board']]) {
    const w = await world(t, { fix: false });
    await w.silent(...path);
    w.stuckAt(await w.watch({ AGENT_BOARD_LOOK_MS: '2000' }, 20_000), what);
  }
});

test('a code file that stops answering while `watch` runs is named too', shell, async (t) => {
  const w = await world(t);
  await w.fake.set({ failing: 'graphql' });
  const running = w.watch({ AGENT_BOARD_LOOK_MS: '2000', AGENT_BOARD_CODE_MS: '100' }, 20_000);
  while (!(await w.fake.calls()).length) await new Promise((r) => setTimeout(r, 200));
  await w.silent('src', 'invented.mjs');
  w.stuckAt(await running, 'the code of the board');
});

test('a request that waits for GitHub is named once, and handed out when GitHub answers', async (t) => {
  const w = await world(t);
  await w.fake.set({ failing: 'graphql' });
  const running = w.watch();
  while (!(await w.fake.calls()).length) await new Promise((r) => setTimeout(r, 200));
  // Some looks more while GitHub is down.
  await new Promise((r) => setTimeout(r, 5000));
  await w.fake.set({ failing: null });
  const ended = await running;
  assert.equal(JSON.parse(ended.out)[0].pr, 5, ended.err);
  assert.equal(ended.err.match(/the fix for PR #5 waits since \d\d:\d\d, as GitHub can't be read\. It tries again at/g)?.length, 1, ended.err);
});

test('a `gh` that never gives the token of the account is ended, also when it ignores a polite signal', shell, async (t) => {
  const w = await world(t, { account: 'invented' });
  await w.gh('trap "" TERM; [ "$1" = auth ] && exec sleep 20; exit 1');
  const ended = await w.watch({ AGENT_BOARD_GH_MS: '500' }, 12_000);
  assert.match(ended.err, /GitHub can't be read for Invented \(.*`gh` did not give the token of invented in time\.\)/);
});

test('a reading that was left unfinished does not keep `watch` running after it handed out what it found', shell, async (t) => {
  const w = await world(t);
  // GitHub fails at once, while the same reading waits for a file that never answers.
  await w.fake.set({ failing: 'graphql' });
  await w.silent('data', 'p', 'plans', 'invented', 'plan.md');
  await choice(w);
  const ended = await w.watch({}, 20_000);
  assert.ok(!ended.late, `watch kept running:\n${ended.err}`);
  assert.equal(JSON.parse(ended.out)[0].kind, 'choice');
});
