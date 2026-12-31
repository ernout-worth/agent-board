// What the session files on this computer give the tab Team (AB-123): whose sessions they are, the times and the state, and never a line
// of what is said. Every session is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { agentsOf } from '../src/agents.mjs';
import { readSessions } from '../src/local.mjs';
import { board } from './board-on-fake.mjs';
import { removeTempDir } from './temp-dir.mjs';

const MINUTE = 60_000;
const SHOP = '/work/shop';
const BLOG = '/work/blog.site';
const DIRS = [SHOP, BLOG];
const SAID = 'SAID-IN-THE-CHAT';
const summary = (status, about = 'last') => ({ lastAssistantUuid: 'last', postTurnSummary: { status_category: status, needs_action: SAID, title: SAID, summarizes_uuid: about } });

/** Session files, and transcripts as { path under projects/: minutes ago }, read as the board reads them. */
async function reading(t, sessions, transcripts = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'board-team-'));
  const was = { AGENT_BOARD_SESSIONS: process.env.AGENT_BOARD_SESSIONS, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
  t.after(async () => {
    for (const [name, value] of Object.entries(was)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await removeTempDir(dir);
  });
  Object.assign(process.env, { AGENT_BOARD_SESSIONS: join(dir, 'sessions'), CLAUDE_CONFIG_DIR: join(dir, 'claude') });
  await mkdir(join(dir, 'sessions'));
  for (const [id, more] of Object.entries(sessions)) {
    await writeFile(join(dir, 'sessions', `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, cliSessionId: `cli-${id}`, title: `Invented ${id}`, cwd: SHOP, lastActivityAt: Date.now() - 40 * MINUTE, ...more }));
  }
  const write = async (path, ago) => {
    const file = join(dir, 'claude', 'projects', path);
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file, SAID);
    const at = new Date(Date.now() - ago * MINUTE);
    await utimes(file, at, at);
  };
  for (const [path, ago] of Object.entries(transcripts)) await write(path, ago);
  const of = async (project = SHOP) => (await readSessions(project, DIRS)).teamSessions;
  return { of, write };
}
const byId = (list) => Object.fromEntries(list.map((s) => [s.id.replace('local_', ''), s]));

test('a session in one long step is at work by the time of its transcript, which is asked again on every reading', async (t) => {
  const open = { turnOpenAt: Date.now() - 180 * MINUTE };
  const { of, write } = await reading(t, {
    long: { ...open, cwd: '/work/shop/.claude/worktrees/x-1', originCwd: SHOP },
    stuck: { ...open },
    lost: { ...open },
    moved: { ...open },
    odd: { ...open, cliSessionId: '../../secret' },
    young: { turnOpenAt: Date.now() - 5 * MINUTE },
    archived: { ...open, isArchived: true },
  }, { '-work-shop--claude-worktrees-x-1/cli-long.jsonl': 20, '-work-shop/cli-stuck.jsonl': 90, '-work-shop/cli-archived.jsonl': 1, '../secret.jsonl': 1, '-somewhere-else/cli-moved.jsonl': 1 });
  const working = async () => agentsOf({ sessions: await of() }).agents.filter((a) => a.state === 'work').map((a) => a.id.replace('local_', '')).sort();
  assert.deepEqual(await working(), ['long', 'moved', 'young']);
  const sessions = byId(await of());
  assert.deepEqual(['lost', 'odd', 'archived'].map((id) => sessions[id].writtenAt), [null, null, null]);
  // Its session file is the same, only the transcript went on.
  await write('-work-shop/cli-stuck.jsonl', 1);
  assert.deepEqual(await working(), ['long', 'moved', 'stuck', 'young']);
});

test('how the last turn ended counts only when the summary is about the last answer', async (t) => {
  const { of } = await reading(t, { done: summary('completed'), older: summary('completed', 'an earlier one'), none: {}, words: summary(`${SAID} and more`), waits: summary('blocked') });
  const s = byId(await of());
  assert.deepEqual(Object.fromEntries(Object.entries(s).map(([id, x]) => [id, [x.lastTurn, x.waiting]])), { done: ['completed', false], older: [null, false], none: [null, false], words: [null, false], waits: ['blocked', true] });
});

test('the chat of the lead counts where most of the sessions it started run, and each session at one project', async (t) => {
  const by = (id) => ({ spawnedFrom: { sessionId: `local_${id}` } });
  const { of } = await reading(t, { lead: { cwd: '/work/elsewhere' }, a: by('lead'), b: { ...by('lead'), cwd: BLOG }, c: by('lead'), chat: {}, away: { ...by('chat'), cwd: '/work/of-no-project' }, blog: { cwd: BLOG } });
  const [shop, blog] = [byId(await of()), byId(await of(BLOG))];
  assert.deepEqual([Object.keys(shop).sort(), Object.keys(blog).sort()], [['a', 'c', 'chat', 'lead'], ['b', 'blog']]);
  assert.deepEqual(['lead', 'a', 'chat'].map((id) => [shop[id].chat, shop[id].startedSessions]), [[true, true], [false, false], [true, false]], 'a chat that only started sessions elsewhere is not the lead here');
});

test('of a session that waits only that it waits goes along, and no folder or branch', async (t) => {
  const { of } = await reading(t, { coder: { ...summary('blocked'), spawnedFrom: { sessionId: 'local_lead' }, branch: 'invented-branch', turnOpenAt: Date.now() } }, { '-work-shop/cli-coder.jsonl': 1 });
  const [coder] = await of();
  assert.equal(coder.waiting, true);
  assert.doesNotMatch(JSON.stringify(coder), new RegExp(`${SAID}|invented-branch|/work/`));
});

test('the server gives Team the designs of the project, so a designer shows with the design', async (t) => {
  const b = await board(t, {
    prepare: async (dir) => {
      const cwd = join(dir, 'data', 'p');
      await mkdir(join(cwd, 'designs', 'invented-look'), { recursive: true });
      await writeFile(join(cwd, 'designs', 'invented-look', 'one.html'), '<title>Invented</title>');
      await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, projects: [{ id: 'p', name: 'p', code: 'P1AB', dir: cwd }] }));
      await writeFile(join(dir, 'sessions', 'local_look.json'), JSON.stringify({ sessionId: 'local_look', title: 'Design: invented-look', cwd, lastActivityAt: Date.now(), turnOpenAt: Date.now() }));
    },
  });
  const { team } = await b.get();
  assert.deepEqual(team.agents.map((a) => [a.role, a.work]), [['designer', { kind: 'items', items: [{ kind: 'design', id: 'invented-look', key: null, name: 'invented-look' }] }]]);
});
