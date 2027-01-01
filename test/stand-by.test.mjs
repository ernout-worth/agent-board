// A reviewer starts together with the coder and waits for the start sign (AB-268). Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { buildBoard } from '../src/board.mjs';
import { readReports, readSessions } from '../src/local.mjs';
import { buildWithReports } from '../src/project.mjs';
import { roleOf } from '../src/session-titles.mjs';
import { reviewerFor, startInstructions } from '../src/team.mjs';
import { board } from './board-on-fake.mjs';
import { issue, pull } from './demo.mjs';
import { issue as onGitHub, pull as pullOnGitHub } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const settings = JSON.parse(await read('team/settings.json'));
const STANDS_BY = 'Reviewer standing by (ticket 1)';
const issues = [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two'), issue(3, 'A-3 · Three')];
const session = (id, title, over = {}) => ({ id: `local_${id}`, title, branch: `claude/${id}`, isArchived: false, createdAt: 1, lastActivityAt: 1, ...over });
const cardsWith = (sessions = []) => buildBoard({ repo: 'o/r', issues, prs: [pull(5, 'A-2 · Two', { closes: [2] })], sessions, reports: {} }).cards;
const card = (n, sessions) => cardsWith(sessions).find((c) => c.number === n);
const start = (role, target, over = {}) => {
  const r = startInstructions({ role, project: { id: 'p', name: 'Invented', repo: 'o/r' }, settings, boardDir: '/board', target, ...over });
  return { title: r.title, text: r.then?.message ?? r.prompt };
};

test('a reviewer who stands by gets a title without the key, and a text that says what to prepare and to wait', () => {
  const { title, text } = start('reviewer', { card: card(1) }, { ready: true });
  assert.equal(title, STANDS_BY);
  assert.ok(text.includes(card(1).url));
  for (const line of [
    '- Read the rules, the ticket and the main branch.',
    '- Write down for each line of "Done when" what you will check, and how you will try to break it.',
    "- Never look at the coder's branch or session.",
    '- Then end your turn and wait. Do not look again and do not wait in a loop.',
  ]) assert.ok(text.includes(line), line);
  // What to do at the start sign.
  assert.match(text, /`PR <number>, head <full commit>, round <n>`/);
  assert.match(text, /give your own session the title `Review of PR #<number>`/);
  assert.match(text, /Check that the commit is the newest/);
  assert.match(text, /node "\/board\/team\.mjs" start reviewer p pr-<number>/);
});

test('the user’s non-negotiables go along, and no handoff and no brief', () => {
  const parent = { slug: 'x', path: '/board/data/p/briefs/x.md', body: '## Non-negotiables\n\n- Only invented data.\n' };
  const { text } = start('reviewer', { card: card(1) }, { ready: true, parent, handoffs: [{ slug: 'a-1', path: '/board/data/p/handoffs/a-1.md' }] });
  assert.match(text, /Only invented data\./);
  assert.doesNotMatch(text, /handoffs\/|briefs\/x\.md/);
});

test('with an open pull request it refuses and names the ordinary way; one that is closed is no reason', () => {
  assert.throws(() => start('reviewer', { card: card(2) }, { ready: true }), /Pull request #5 is already open for A-2 · Two\. Start the reviewer in the ordinary way: node team\.mjs start reviewer p pr-5/);
  const closed = { ...card(2), pr: { ...card(2).pr, state: 'CLOSED' } };
  assert.equal(start('reviewer', { card: closed }, { ready: true }).title, 'Reviewer standing by (ticket 2)');
  // Also when it is of another ticket of the bundle than the first.
  assert.throws(() => start('reviewer', { cards: [1, 2].map((n) => ({ ...card(n), epic: 9 })) }, { ready: true }), /Pull request #5 is already open for A-2/);
});

test('only a reviewer stands by, and only for a ticket', () => {
  assert.throws(() => start('coder', { card: card(1) }, { ready: true }), /Only the reviewer stands by/);
  assert.throws(() => start('reviewer', {}, { ready: true }), /stands by for a ticket/);
});

test('one reviewer stands by for a whole bundle, and the coder of the bundle is told', () => {
  const cards = [1, 3].map((n) => ({ ...card(n), epic: 9 }));
  const { title, text } = start('reviewer', { cards }, { ready: true });
  assert.equal(title, STANDS_BY);
  for (const c of cards) assert.ok(text.includes(c.url));
  assert.match(text, /These tickets are one bundle/);
  const waits = session('r', STANDS_BY);
  assert.equal(reviewerFor([...cards].reverse(), [waits]), waits);
});

test('the session that stands by is not the coder’s and reviews no pull request yet', () => {
  assert.deepEqual(roleOf({ title: STANDS_BY }), { role: 'reviewer', job: 'standBy', about: { ticket: 1 } });
  // Its branch could name the ticket: it still builds nothing.
  const waits = session('r', STANDS_BY, { branch: 'claude/issue-1' });
  const cards = cardsWith([waits]);
  for (const c of cards) {
    assert.deepEqual(c.sessions, [], c.key);
    assert.deepEqual(c.reviewers, [], c.key);
  }
  assert.equal(cards.find((c) => c.number === 1).column, 'ready');
});

test('after the new title the board finds its report in its own folder', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-stand-by-'));
  const before = process.env.AGENT_BOARD_SESSIONS;
  t.after(() => {
    if (before === undefined) delete process.env.AGENT_BOARD_SESSIONS;
    else process.env.AGENT_BOARD_SESSIONS = before;
    return removeTempDir(root);
  });
  const HEAD = 'a'.repeat(40);
  const code = join(root, 'code');
  const own = join(code, '.claude', 'worktrees', 'r');
  const boards = join(root, 'data', 'p', 'reviews');
  const file = join(own, 'data', 'p', 'reviews', '5.json');
  process.env.AGENT_BOARD_SESSIONS = join(root, 'sessions');
  await Promise.all([mkdir(join(own, 'data', 'p', 'reviews'), { recursive: true }), mkdir(boards, { recursive: true }), mkdir(join(root, 'sessions'))]);
  await writeFile(file, JSON.stringify({ ...JSON.parse(await read('team/templates/review.json')), pr: 5, headSha: HEAD, part: 'Shop' }));
  const minutes = (n) => Date.now() - n * 60_000;
  await utimes(file, new Date(minutes(3)), new Date(minutes(3)));
  // It was made long before the pull request: only its title changes.
  const titled = (title) => writeFile(join(root, 'sessions', 'local_r.json'), JSON.stringify({ sessionId: 'local_r', title, cwd: own, originCwd: code, branch: 'claude/r', createdAt: minutes(90), lastActivityAt: minutes(2), lastTurnEdgeAt: minutes(2) }));
  const look = async () => {
    const [local, found] = await Promise.all([readSessions(code), readReports(boards)]);
    const gh = { viewer: 'demo-owner', issues: [issue(2, 'A-2 · Two')], prs: [pull(5, 'A-2 · Two', { closes: [2], headSha: HEAD })], map: null };
    const made = await buildWithReports({ project: { id: 'p', name: 'Invented', repo: 'o/r' }, root, gh, local: { ...local, reports: found.reports, security: found.security, plans: [] } });
    return made.cards.find((c) => c.number === 2);
  };
  await titled('Reviewer standing by (ticket 2)');
  assert.equal((await look()).report, null);
  await titled('Review of PR #5');
  assert.equal((await look()).report?.headSha, HEAD);
});

test('the coder is told which session its reviewer is, or that there is none yet', () => {
  const named = start('coder', { card: card(1) }, { reviewer: session('r', STANDS_BY) }).text;
  assert.ok(named.includes(`Your reviewer is the session \`local_r\` ("${STANDS_BY}"). Send it the start sign yourself`));
  assert.doesNotMatch(named, /There is no reviewer yet/);
  const none = start('coder', { card: card(1) }).text;
  assert.match(none, /There is no reviewer yet\. The lead starts it/);
  assert.doesNotMatch(none, /Your reviewer is/);
});

test('the reviewer of a ticket: the newest that is not archived, and that of an open pull request first', () => {
  const list = [session('old', STANDS_BY), session('new', STANDS_BY, { createdAt: 5 }), session('gone', STANDS_BY, { createdAt: 9, isArchived: true }), session('other', 'Reviewer standing by (ticket 12)', { createdAt: 9 })];
  assert.equal(reviewerFor([card(1)], list)?.id, 'local_new');
  assert.equal(reviewerFor([card(3)], list), null);
  const two = [session('first', 'Review of PR #5'), session('fresh', 'Review of PR #5', { createdAt: 7 }), session('waits', 'Reviewer standing by (ticket 2)', { createdAt: 9 })];
  assert.equal(reviewerFor([card(2, two)], two)?.id, 'local_fresh');
  // The reviewer of a pull request that is merged has nothing more to review.
  const merged = card(2, two.slice(0, 2));
  assert.equal(merged.reviewers.length, 2);
  assert.equal(reviewerFor([{ ...merged, pr: { ...merged.pr, state: 'MERGED' } }], two.slice(0, 2)), null);
});

test('`start` with `ready`, and `start coder` with the session that stands by in the folder of the project', async (t) => {
  const closing = { closingIssuesReferences: { pageInfo: { hasNextPage: false }, nodes: [{ number: 2, repository: { nameWithOwner: 'o/r' } }] } };
  const b = await board(t, { start: { issues: [onGitHub(1), onGitHub(2), onGitHub(3), onGitHub(9, { labels: { nodes: [{ name: 'epic' }] }, subIssues: { nodes: [1, 3].map((number) => ({ number, repository: { nameWithOwner: 'o/r' } })) } })], prs: [pullOnGitHub(5, closing)] } });
  const run = async (...args) => {
    const r = JSON.parse((await promisify(execFile)(process.execPath, ['team.mjs', 'start', ...args], { cwd: b.dir, env: b.env })).stdout);
    return { title: r.title, text: r.then?.message ?? r.prompt };
  };
  assert.equal((await run('reviewer', 'p', '#1', 'ready')).title, STANDS_BY);
  // A bundle, and the word in capitals.
  const bundle = await run('reviewer', 'p', '#1', '#3', 'READY');
  assert.equal(bundle.title, STANDS_BY);
  for (const n of [1, 3]) assert.ok(bundle.text.includes(onGitHub(n).url), String(n));
  await assert.rejects(run('reviewer', 'p', '#2', 'ready'), /Pull request #5 is already open/);
  assert.equal((await run('reviewer', 'p', '#2')).title, 'Review of PR #5');
  const waits = (cwd) => writeFile(join(b.dir, 'sessions', 'local_r.json'), JSON.stringify({ sessionId: 'local_r', title: STANDS_BY, cwd, originCwd: cwd, createdAt: 1, lastActivityAt: 1 }));
  // Another project can have a ticket with the same number.
  await waits(join(b.dir, 'elsewhere'));
  assert.match((await run('coder', 'p', '#1')).text, /There is no reviewer yet/);
  await waits(join(await realpath(b.dir), 'data', 'p')); // team.mjs goes by the real path
  assert.match((await run('coder', 'p', '#1')).text, /Your reviewer is the session `local_r`/);
});

test('the files of the lead, the coder and the reviewer name the same start sign and the same title', async () => {
  const [lead, coder, reviewer] = await Promise.all(['lead', 'coder', 'reviewer'].map((role) => read(`team/roles/${role}.md`)));
  for (const role of [coder, reviewer]) assert.ok(role.includes('`PR <number>, head <full commit>, round <n>`'));
  assert.ok(reviewer.includes('`Review of PR #<number>`'));
  assert.ok(lead.includes('node team.mjs start reviewer <project> <ticket> ready'));
  // The board goes by the report: a doubt that is only in a message would not hold a merge.
  assert.match(reviewer, /Not sure also means `wouldMerge` is `false`/);
  assert.match(lead, /For a pull request of another role [^.]*`docs\/security\.md`\) you give the start sign yourself/);
  assert.match(coder, /^\*\*The start sign\.\*\*/m);
  assert.match(reviewer, /^\*\*Standing by\.\*\*/m);
});
