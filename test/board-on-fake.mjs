// The board's own server on a copy, for the tests that play GitHub with `fakeGitHub`. Every project here is invented.
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, fakeGitHub, issue, pull } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const later = (s = 0) => new Date(Date.parse('2026-06-01T10:00:00Z') + s * 1000).toISOString();

/**
 * The board's own server on a copy in a temporary folder, with the fake GitHub as the only `gh` it can find first. `auto` ({ fix, merge })
 * are the switches at the start, and auto-merge counts as built then. `prepare(dir)` puts more in the copy before the server starts.
 */
export async function board(t, { start = {}, refreshSeconds = 60, account, clickWait, auto = null, roles, ghMs, prepare } = {}) {
  const fake = await fakeGitHub(start);
  const dir = await mkdtemp(join(tmpdir(), 'board-memory-'));
  let running;
  t.after(async () => {
    // First the server: one that still writes would keep its folder from going.
    if (running && running.exitCode === null && running.signalCode === null) {
      const gone = new Promise((resolve) => running.once('exit', resolve));
      running.kill();
      await gone;
    }
    // Its `gh` may still be running, and `watch` of a test that failed.
    await removeTempDir(dir);
    await removeTempDir(fake.bin);
  });
  for (const f of ['server.mjs', 'team.mjs', 'src', 'public', 'team']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await mkdir(join(dir, 'sessions'));
  // One chat of another folder: without any, the board says so and takes no click.
  await writeFile(join(dir, 'sessions', 'local_x.json'), JSON.stringify({ sessionId: 'local_x', title: 'Invented', cwd: join(dir, 'elsewhere') }));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds, projects: [{ id: 'p', name: 'Invented', code: 'P1AB', repo: 'o/r', ...(account && { account }), ...(roles && { roles }) }] }));
  if (auto) {
    const file = join(dir, 'src', 'auto.mjs');
    const code = await readFile(file, 'utf8');
    if (!/fix: true, merge: (true|false) \}/.test(code)) throw new Error('src/auto.mjs does not say what is built.');
    await writeFile(file, code.replace('fix: true, merge: false }', 'fix: true, merge: true }'));
    await mkdir(join(dir, 'data', 'p', 'auto-merge'), { recursive: true });
    const at = (on) => ({ on: Boolean(on), changedAt: later() });
    await writeFile(join(dir, 'data', 'p', 'auto-merge', 'switch.json'), JSON.stringify({ fix: at(auto.fix), merge: at(auto.merge) }));
  }
  await prepare?.(dir);
  const env = { ...process.env, PATH: fake.path, AGENT_BOARD_SESSIONS: join(dir, 'sessions'), AGENT_BOARD_RECORD_MS: '600000', ...(clickWait && { AGENT_BOARD_CLICK_WAIT_MS: String(clickWait) }), ...(ghMs && { AGENT_BOARD_GH_MS: String(ghMs) }) };
  const { server, port } = await startServer({ cwd: dir, env });
  running = server;
  const base = `http://127.0.0.1:${port}`;
  const get = async (query = '') => (await fetch(`${base}/api/projects/p${query}`)).json();
  const post = async (path, body) => {
    const res = await fetch(`${base}/api/projects/p/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  };
  return { fake, dir, env, server, base, get, post };
}

/** A pull request with a report on its commit and a passing check: the board can merge it. */
export const ready = () => ({ issues: [issue(1)], prs: [pull(5, { commits: checks('SUCCESS'), closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] });
export const report = (dir) => mkdir(join(dir, 'data', 'p', 'reviews'), { recursive: true }).then(() => writeFile(join(dir, 'data', 'p', 'reviews', '5.json'), JSON.stringify({ pr: 5, headSha: '5'.repeat(40), createdAt: later(), summary: 'Invented.', findings: [{ title: 'Invented finding', severity: 'minor', plain: 'Invented.', comment: 'Invented.' }, { title: 'Which way?', severity: 'question', plain: 'Invented.', comment: 'Invented.', options: [{ text: 'This way', asks: 'nothing' }, { text: 'That way', asks: 'fix' }] }] })));
export const click = (shown) => ({ headSha: shown.pr.headSha, report: shown.reportSeen, securityReport: shown.securitySeen, findings: [0], note: 'Please' });
export const askedForPull = async (fake) => (await fake.calls()).filter((c) => c.a.join(' ').includes('pullRequest(number:$n)')).length;
