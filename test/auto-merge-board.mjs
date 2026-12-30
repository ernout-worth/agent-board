// The board with auto-merge on, for the tests of what it merges by itself (D77). GitHub is the stand-in of fake-gh.mjs; everything is invented.
import { execFile } from 'node:child_process';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { board as server, later, sleep } from './board-on-fake.mjs';
import { checks, issue as anyIssue, pull } from './fake-gh.mjs';

export const run = promisify(execFile);
export const posix = process.platform !== 'win32';
export const SHA = (n) => String(n % 10).repeat(40);
export const issue = (n, over = {}) => anyIssue(n, { body: '**Sensitive:** no', ...over });
export const closing = (...numbers) => ({ pageInfo: { hasNextPage: false }, nodes: numbers.map((number) => ({ number, repository: { nameWithOwner: 'o/r' } })) });
/** Ticket n - 4 with pull request n, that may merge by itself. */
export const ready = (...prs) => ({ issues: prs.map((n) => issue(n - 4)), prs: prs.map((n) => pull(n, { title: `T-${n - 4} · Invented`, commits: checks('SUCCESS'), closingIssuesReferences: closing(n - 4) })) });
export const finding = (severity, advice, more = {}) => ({ severity, kind: 'bug', title: `Invented ${severity}`, plain: 'Invented.', ifLeft: 'Invented.', why: 'Invented.', comment: 'Invented.', status: 'open', advice: { do: advice, because: 'Invented.' }, ...more });
export const report = (pr, more = {}) => ({
  pr, headSha: SHA(pr), model: 'm', createdAt: later(), part: 'Shop', about: ['A customer sees the date.', 'This belongs to the shop.'], verdictLine: 'It does what the ticket asks.',
  summary: 'Invented.', conventions: 'Nothing applied.', checked: [], wouldMerge: true, findings: [], ...more,
});

/** The board with auto-merge on, and for each pull request a report and the quiet session of its reviewer. `files` go in data/. */
export async function running(t, { start = ready(5), auto = { merge: true }, files = {}, refreshSeconds = 0.4, reviewers = start.prs.map((p) => p.number), ...more } = {}) {
  const at = Date.now() - 600_000;
  const session = (root, id, title, over = {}) => writeFile(join(root, 'sessions', `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, title, cwd: join(root, 'data', 'p'), createdAt: at, lastActivityAt: at, lastTurnEdgeAt: at, latestUserFrameAt: at - 5000, ...over }));
  const put = async (root, name, value) => {
    const file = join(root, 'data', 'p', name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
  };
  // The server knows its folder by its real path, and a session has to lie in it.
  let dir;
  const b = await server(t, {
    start, auto, refreshSeconds, ...more,
    prepare: async (made) => {
      dir = await realpath(made);
      for (const n of reviewers) await session(dir, `r${n}`, `Review of PR #${n}`);
      for (const p of start.prs) await put(dir, `reviews/${p.number}.json`, report(p.number));
      for (const [name, value] of Object.entries(files)) await put(dir, name, value);
      await more.prepare?.(dir);
    },
  });
  const folder = join(dir, 'data', 'p', 'auto-merge');
  const json = (name) => readFile(join(folder, name), 'utf8').then(JSON.parse, () => null);
  return {
    ...b, data: join(dir, 'data', 'p'), folder, json, put: (name, value) => put(dir, name, value), session: (...a) => session(dir, ...a),
    tried: (n = 5) => json(`${n}-${SHA(n)}.json`),
    merges: async () => (await b.fake.calls()).filter(({ a }) => a[0] === 'pr' && a[1] === 'merge').map(({ a }) => a),
    card: async (n = 5) => (await b.get()).cards.find((c) => c.pr?.number === n),
  };
}
export async function until(look, what) {
  for (let i = 0; i < 200; i++) {
    const found = await look();
    if (found) return found;
    await sleep(100);
  }
  throw new Error(`Never came: ${what}`);
}
/** Until the timer has read GitHub this many times more. */
export async function rounds(b, n = 2) {
  const count = async () => (await b.fake.calls()).filter(({ a }) => a.join(' ').includes('/commits/HEAD')).length;
  const from = await count();
  await until(async () => (await count()) >= from + n + 1, 'a next look');
}
export const reasons = (card) => card.autoMerge.blocks.map((x) => x.id);
