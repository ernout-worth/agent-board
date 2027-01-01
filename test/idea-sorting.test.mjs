import assert from 'node:assert/strict';
import { chmod, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ideaInstructions, openEpics, sortIdeaArgs } from '../src/actions.mjs';
import { addIdea, sortIdea } from '../src/github.mjs';
import { markIdeaRequest, readIdeaRequests, writeIdeaRequest } from '../src/idea-requests.mjs';
import { statusText, waitingIdeas } from '../src/team.mjs';
import { issue } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

const project = { id: 'demo', name: 'Demo', repo: 'o/mine' };
const epic = (n, over = {}) => issue(n, `Release ${n}`, { labels: ['epic'], ...over });
const idea = (n, labels = [], over = {}) => issue(n, `Idea ${n}`, { labels: ['idea', ...labels], ...over });
const CLOSED = { state: 'CLOSED', stateReason: 'COMPLETED' };
const issues = [epic(1), epic(2), epic(3, CLOSED), idea(10), idea(11, ['epic:1', 'epic:2']), idea(12, ['status:ticket']), idea(13, [], CLOSED), issue(14, 'A report', { labels: ['idea', 'feedback'] }), issue(15, 'Plain', { labels: ['build'] })];
const sort = (over) => sortIdeaArgs({ repo: 'o/mine', isPrivate: true, issues, number: 10, epic: 1, ...over });
const request = (n) => ({ number: n, title: `Idea ${n}`, url: `https://github.com/o/mine/issues/${n}`, status: 'new' });

test('the instruction for an idea has the message, only open epics and the command to run after', () => {
  const i = ideaInstructions({ project, request: request(10), issues });
  assert.equal(i.kind, 'idea');
  assert.deepEqual([i.project, i.number, i.title, i.url], ['demo', 10, 'Idea 10', 'https://github.com/o/mine/issues/10']);
  assert.deepEqual(i.epics, [{ number: 1, name: 'Release 1' }, { number: 2, name: 'Release 2' }]);
  assert.equal(i.message, 'The user typed an idea on the board: #10 "Idea 10" (https://github.com/o/mine/issues/10). Sort it under the open epic it fits, or none. Never make a new epic, and never make the idea a ticket.');
  assert.equal(i.after, 'node team.mjs sort-idea demo 10 <epic number or none>');
});

test('a closed idea, a ticket, a report and a missing issue give no instruction', () => {
  for (const n of [12, 13, 14, 15, 99]) assert.equal(ideaInstructions({ project, request: request(n), issues }), null);
});

test('openEpics: open epics only, by number', () => {
  assert.deepEqual(openEpics(issues).map((e) => e.number), [1, 2]);
});

test('sorting adds epic:<e>, makes the label, and removes other epic: labels', () => {
  const a = sort({ number: 11, epic: 2 });
  assert.deepEqual(a.label, ['label', 'create', 'epic:2', '--repo', 'o/mine', '--description', 'Sorted under epic #2 on the agent board']);
  assert.deepEqual(a.edit, ['issue', 'edit', '11', '--repo', 'o/mine', '--add-label', 'epic:2', '--remove-label', 'epic:1']);
  assert.deepEqual(sort().edit, ['issue', 'edit', '10', '--repo', 'o/mine', '--add-label', 'epic:1']);
});

test('none only removes epic: labels, and does nothing when there are none', () => {
  const a = sort({ number: 11, epic: 'none' });
  assert.equal(a.label, null);
  assert.deepEqual(a.edit, ['issue', 'edit', '11', '--repo', 'o/mine', '--remove-label', 'epic:1', '--remove-label', 'epic:2']);
  assert.equal(sort({ epic: 'none' }).edit, null);
});

// An idea with labels besides its epic labels, and some that only look like an epic label. Epic 4 is open here.
const OTHER = ['idea', 'bug', 'priority:high', 'epic', 'epicenter:3', 'area:epic:9'];
const crowded = [epic(1), epic(2), epic(4), idea(11, [...OTHER, 'epic:1', 'epic:2'])];
const named = (args) => args.filter((x, i) => ['--add-label', '--remove-label'].includes(args[i - 1]));

test('sorting changes only the epic: labels of the idea and leaves every other label on the issue', () => {
  const a = sort({ issues: crowded, number: 11, epic: 4 });
  assert.deepEqual(a.edit, ['issue', 'edit', '11', '--repo', 'o/mine', '--add-label', 'epic:4', '--remove-label', 'epic:1', '--remove-label', 'epic:2']);
  for (const label of OTHER) assert.ok(!a.edit.includes(label), label);
  const none = sort({ issues: crowded, number: 11, epic: 'none' });
  assert.deepEqual(named(none.edit), ['epic:1', 'epic:2']);
  // Already under one of them: that label stays, the other goes.
  assert.deepEqual(sort({ issues: crowded, number: 11, epic: 1 }).edit.slice(5), ['--add-label', 'epic:1', '--remove-label', 'epic:2']);
  // Nothing about the title, the text, the state or who has it.
  for (const args of [a.edit, none.edit, a.label]) assert.ok(!args.some((x) => /^--(title|body|state|assignee|milestone|add-assignee|remove-assignee)/.test(x)));
});

test('the gh calls that sorting makes touch only epic: labels, as a recording stand-in sees them', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'idea-sort-gh-'));
  const was = process.env.PATH;
  try {
    const log = join(dir, 'calls.txt');
    await writeFile(join(dir, 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\n`);
    await chmod(join(dir, 'gh'), 0o755);
    process.env.PATH = `${dir}:${was}`;
    await sortIdea({}, sort({ issues: crowded, number: 11, epic: 4 }));
    const lines = (await readFile(log, 'utf8')).split('\n').filter(Boolean);
    assert.deepEqual(lines, [
      'label create epic:4 --repo o/mine --description Sorted under epic #4 on the agent board',
      'issue edit 11 --repo o/mine --add-label epic:4 --remove-label epic:1 --remove-label epic:2',
    ]);
  } finally {
    process.env.PATH = was;
    await removeTempDir(dir);
  }
});

test('sorting refuses, with no arguments: a public or unknown repository, a report, a ticket, a closed idea, a number that is no open epic', () => {
  for (const isPrivate of [false, undefined, null]) assert.throws(() => sort({ isPrivate }), /not private/);
  for (const number of [14, 12, 13, 15, 99]) assert.throws(() => sort({ number }), /not an open idea/);
  for (const epic of [3, 10, 15, 99]) assert.throws(() => sort({ epic }), /not an open epic/);
});

test('add-idea uses the same function as the board and that function refuses a public repository', async () => {
  const [team, server] = await Promise.all(['../team.mjs', '../server.mjs'].map((f) => readFile(new URL(f, import.meta.url), 'utf8')));
  for (const src of [team, server]) assert.match(src, /import \{[^}]*\baddIdea\b[^}]*\} from '\.\/src\/github\.mjs'/);
  await assert.rejects(addIdea({ repo: 'o/pub' }, { isPrivate: false, text: 'An idea' }), /not private/);
});

test('a request is marked sent or outdated and keeps its other fields; status lists only new ones', async () => {
  const root = await mkdtemp(join(tmpdir(), 'idea-sort-'));
  try {
    await writeIdeaRequest(root, 'demo', request(10));
    await writeIdeaRequest(root, 'demo', request(11));
    assert.equal(await markIdeaRequest(root, 'demo', 10, 'sent'), true);
    assert.equal(await markIdeaRequest(root, 'demo', 99, 'sent'), false);
    const found = await readIdeaRequests(root, 'demo');
    assert.equal(found[10].status, 'sent');
    assert.equal(found[10].title, 'Idea 10');
    assert.ok(found[10].sentAt);
    assert.deepEqual(waitingIdeas(found), ['#11 "Idea 11": https://github.com/o/mine/issues/11']);
    await markIdeaRequest(root, 'demo', 11, 'outdated');
    assert.deepEqual(waitingIdeas(await readIdeaRequests(root, 'demo')), []);
  } finally {
    await removeTempDir(root);
  }
});

test('status shows "Ideas to sort" only when there are some', () => {
  const base = { name: 'Demo', cards: [], columns: [{ id: 'ready', title: 'Ready' }] };
  assert.doesNotMatch(statusText(base), /Ideas to sort/);
  assert.match(statusText({ ...base, ideas: ['#11 "Idea 11": u'] }), /## Ideas to sort\n- #11 "Idea 11": u/);
});

test("the lead's role file has the part Ideas with both ways to get one, and never a new epic or a ticket", async () => {
  const lead = await readFile(new URL('../team/roles/lead.md', import.meta.url), 'utf8');
  const part = lead.split(/^## /m).find((p) => p.startsWith('Ideas'));
  assert.ok(part);
  for (const needle of ['told in the chat or typed on the board', 'you sort it under an epic', 'never a new epic', 'never a ticket', 'add-idea', 'sort-idea']) assert.ok(part.includes(needle), needle);
  assert.match(lead, /from an idea \(`IDEA-<number>`\)/);
});
