// A report the board refuses reaches the lead through `watch`, and a part the pull request adds to the map is accepted
// (AB-300). team.mjs runs on a copy of the board, with a stand-in for GitHub; everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import './no-github.mjs';
import { fakeGitHub, issue, pull } from './fake-gh.mjs';
import { runWatch } from './ports.mjs';
import { removeTempDir } from './temp-dir.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const HEAD = '5'.repeat(40);
const BASE = 'c'.repeat(40);
const TEMPLATE = JSON.parse(await readFile(join(here, 'team', 'templates', 'review.json'), 'utf8'));
const map = (...names) => `# Parts\n\n${names.map((n) => `## ${n}\nDoes its work.\n- place: middle\n`).join('\n')}`;
const changed = (path) => ({ pageInfo: { hasNextPage: false }, nodes: [{ path, changeType: 'MODIFIED', additions: 1, deletions: 0 }] });

/** A board of one project with a reviewer that stopped five minutes ago, its report written then too. */
async function world(t, { files = 'docs/map.md', report = {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'refused-watch-'));
  const fake = await fakeGitHub({
    issues: [issue(1)],
    prs: [pull(5, { files: changed(files), closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })],
    map: map('Shop'), mapAt: { [BASE]: map('Shop'), [HEAD]: map('Shop', 'Gifts') },
  });
  t.after(async () => {
    await removeTempDir(dir);
    await removeTempDir(fake.bin);
  });
  for (const f of ['team', 'team.mjs', 'server.mjs', 'src', 'public']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  const code = join(dir, 'code');
  const folder = join(code, '.claude', 'worktrees', 'rev');
  await mkdir(join(folder, 'data', 'p', 'reviews'), { recursive: true });
  await mkdir(join(dir, 'sessions'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'Invented', code: 'P1AB', repo: 'o/r', dir: code }] }));
  const then = Date.now() - 5 * 60_000;
  await writeFile(join(dir, 'sessions', 'local_rev.json'), JSON.stringify({ sessionId: 'local_rev', title: 'Review of PR #5', cwd: folder, originCwd: code, branch: 'claude/rev', createdAt: then - 60_000, lastActivityAt: then, lastTurnEdgeAt: then, latestUserFrameAt: then - 40_000 }));
  const file = join(folder, 'data', 'p', 'reviews', '5.json');
  await writeFile(file, JSON.stringify({ ...TEMPLATE, pr: 5, headSha: HEAD, createdAt: '2026-06-02T10:00:00Z', part: 'Shop', ...report }));
  await utimes(file, new Date(then), new Date(then));
  const env = { ...process.env, PATH: fake.path, AGENT_BOARD_SESSIONS: join(dir, 'sessions') };
  const run = (args, timeout = 30_000) => new Promise((resolve) => execFile(process.execPath, ['team.mjs', ...args], { cwd: dir, env, timeout }, (e, out, err) => resolve({ code: e?.code ?? (e ? 1 : 0), out, err })));
  const asked = async (what) => (await fake.calls()).filter((c) => c.a.join(' ').includes(what)).length;
  // It ends by itself when a notice is due; `timeout` ends one that goes on waiting.
  const watch = (timeout = 30_000) => runWatch(['p'], { cwd: dir, env, timeout }).then(({ stdout, stderr }) => ({ out: stdout, err: stderr }), (e) => ({ out: e.stdout, err: e.stderr }));
  return { dir, folder, fake, run, watch, asked };
}

test('`watch` wakes the lead about a refused report, again until `report-told`, and not after it', async (t) => {
  const w = await world(t, { report: { summary: '', conventions: '' } });
  const first = await w.watch();
  const [notice] = JSON.parse(first.out);
  assert.deepEqual([notice.kind, notice.pr, notice.tickets, notice.session], ['report-refused', 5, ['T-1'], 'local_rev'], first.err);
  assert.match(notice.message, /"\\"summary\\" is missing"\n"\\"conventions\\" is missing"/);
  assert.equal(JSON.parse((await w.watch()).out)[0].after, notice.after);
  const [, , ...after] = notice.after.split(' ');
  assert.equal((await w.run(after)).code, 0);
  // Nothing is left to say, so it goes on waiting.
  const quiet = await w.watch(5000);
  assert.equal(quiet.out, '');
});

test('a part the pull request adds to the map is accepted by the board and by check-report, one it does not add is not', async (t) => {
  const w = await world(t, { report: { part: 'Gifts' } });
  const checked = await w.run(['check-report', 'p', '5', '--in', w.folder]);
  assert.equal(checked.code, 0, checked.err);
  assert.equal(JSON.parse(await readFile(join(w.dir, 'data', 'p', 'reviews', '5.json'), 'utf8')).part, 'Gifts');
  assert.ok(await w.asked(`compare/main...${HEAD}`));
});

test('a pull request that leaves the map alone is not asked about', async (t) => {
  const w = await world(t, { files: 'src/invented.js', report: { part: 'Gifts' } });
  const checked = await w.run(['check-report', 'p', '5', '--in', w.folder]);
  assert.match(checked.err, /"part" is "Gifts"; use one of "Shop"/);
  assert.equal(await w.asked('merge_base_commit'), 0);
});

test('a map that can’t be read at the reviewed commit is the reason, for check-report and in the notice', async (t) => {
  const w = await world(t, { report: { part: 'Gifts' } });
  await w.fake.set({ failing: '/compare/' });
  const checked = await w.run(['check-report', 'p', '5', '--in', w.folder]);
  assert.match(checked.err, /"part" is not on the map of the main branch, and the map of this pull request could not be read/);
  // What stands on the board's side counts its two minutes from the first look.
  await mkdir(join(w.dir, 'data', 'p'), { recursive: true });
  const waiting = await w.watch(8000);
  assert.equal(waiting.out, '');
  const saved = JSON.parse(await readFile(join(w.dir, 'data', 'p', 'refused-reports.json'), 'utf8'));
  assert.ok(saved['5-review'].waiting);
});
