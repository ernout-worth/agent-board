// Whose work the team builds and the board merges (AB-332). GitHub is the stand-in; every account and project is invented.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { removeTempDir } from './temp-dir.mjs';
import './no-github.mjs';
import { buildBoard } from '../src/board.mjs';
import { storiesDir } from '../src/prototype.mjs';
import { freshTickets } from '../src/prototype-asks.mjs';
import { statusText, otherRefusal } from '../src/team.mjs';
import { accountOf, accounts, issueWriter, prWriter, split, writersOf } from '../src/writers.mjs';
import { closing, finding, ready, report, running, rounds, SHA } from './auto-merge-board.mjs';
import { board } from './board-on-fake.mjs';
import { runWatch } from './ports.mjs';
import { checks, fakeGitHub, issue as anyIssue, pull } from './fake-gh.mjs';

const PROJECT = { id: 'p', name: 'Invented', repo: 'o/r', writers: ['Listed-Friend', 'updater[bot]'] };
const WRITERS = writersOf(PROJECT, { viewer: 'The-Owner', isPrivate: false });
const PRIVATE = { ...WRITERS, isPrivate: true };
const STRANGER = { __typename: 'User', login: 'a-visitor' };
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

test('yours is what the own account or a listed one opened, whatever the capitals', () => {
  for (const author of ['The-Owner', 'the-owner', 'listed-friend', 'Updater[bot]']) assert.equal(issueWriter({ author, labels: [] }, WRITERS), 'yours', author);
  assert.equal(issueWriter({ author: 'a-visitor', labels: [] }, WRITERS), 'other');
  // A person can have the name of a bot: the type of the account tells them apart.
  assert.equal(accountOf({ __typename: 'Bot', login: 'updater' }), 'updater[bot]');
  assert.equal(accountOf({ __typename: 'Bot', login: 'updater[bot]' }), 'updater[bot]');
  assert.equal(accountOf({ __typename: 'User', login: 'updater' }), 'updater');
  assert.equal(issueWriter({ author: 'updater', labels: [] }, WRITERS), 'other');
});

test('an account that is gone, or one GitHub did not give, is not known', () => {
  for (const actor of [null, undefined, {}, { login: 'ghost', __typename: 'User' }, { login: 'The-Owner' }]) assert.equal(accountOf(actor), null);
  assert.equal(issueWriter({ author: null, labels: [] }, WRITERS), 'unknown');
  assert.equal(issueWriter({ labels: [] }, WRITERS), 'unknown');
  // Without the account the board reads with, nothing is known, also not what a listed account opened.
  const nobody = writersOf(PROJECT, { viewer: null });
  assert.deepEqual(accounts(nobody), []);
  for (const author of ['The-Owner', 'Listed-Friend', 'a-visitor']) assert.equal(issueWriter({ author, labels: [] }, nobody), 'unknown');
});

test('a pull request from another repository needs that owner to be yours too', () => {
  const from = (author, headOwner, fromFork = true) => prWriter({ author, headOwner, fromFork }, WRITERS);
  assert.equal(from('The-Owner', 'The-Owner', false), 'yours');
  assert.equal(from('a-visitor', null, false), 'other');
  assert.equal(from('The-Owner', 'listed-friend'), 'yours');
  assert.equal(from('Listed-Friend', 'updater[bot]'), 'yours');
  assert.equal(from('The-Owner', 'a-visitor'), 'other');
  assert.equal(from('a-visitor', 'The-Owner'), 'other');
  assert.equal(from('The-Owner', null), 'unknown');
  assert.equal(from(null, 'The-Owner'), 'unknown');
  assert.equal(from(null, 'a-visitor'), 'other');
  // GitHub did not say whether it is from another repository.
  assert.equal(prWriter({ author: 'The-Owner', headOwner: 'The-Owner', fromFork: null }, WRITERS), 'unknown');
  assert.equal(prWriter({ author: 'The-Owner' }, WRITERS), 'unknown');
});

test('a report that became a ticket is yours in a private repository only', () => {
  // What GitHub says of the repository is what counts, and only a plain yes.
  for (const [said, got] of [[true, true], [false, false], ['yes', false], [undefined, false]]) assert.equal(writersOf(PROJECT, { viewer: 'The-Owner', isPrivate: said }).isPrivate, got);
  const report = { author: 'the-app[bot]', labels: ['feedback', 'status:ticket'] };
  assert.equal(issueWriter(report, PRIVATE), 'yours');
  assert.equal(issueWriter(report, WRITERS), 'other');
  assert.equal(issueWriter({ ...report, labels: ['feedback'] }, PRIVATE), 'other');
  assert.equal(issueWriter({ ...report, labels: ['status:ticket'] }, PRIVATE), 'other');
});

test('a list that is not a row of names counts as empty, and the board says so', () => {
  for (const writers of ['Listed-Friend', { name: 'Listed-Friend' }, ['Listed-Friend', 7], null]) {
    const got = writersOf({ name: 'Invented', writers }, { viewer: 'The-Owner' });
    assert.deepEqual(accounts(got), ['The-Owner'], JSON.stringify(writers));
    if (writers !== null) assert.match(got.problem, /"writers" of Invented in config\.json is not a list of names/);
  }
  for (const writers of [undefined, []]) assert.equal(writersOf({ name: 'Invented', writers }, { viewer: 'The-Owner' }).problem, undefined);
});

const item = (number, over = {}) => ({ number, title: `T-${number} · Invented`, url: `https://example.test/${number}`, state: 'OPEN', stateReason: null, body: '', createdAt: '2026-05-01T10:00:00Z', updatedAt: '2026-05-02T10:00:00Z', closedAt: null, labels: [], author: 'The-Owner', ...over });
const work = (number, over = {}) => ({ number, title: `Invented work ${number}`, url: `https://example.test/pull/${number}`, state: 'OPEN', body: '', createdAt: '2026-05-01T10:00:00Z', updatedAt: '2026-05-02T10:00:00Z', mergedAt: null, closes: [], closesElsewhere: false, checks: [], files: [], filesComplete: true, branch: `work-${number}`, headSha: 'a'.repeat(40), baseRefName: 'main', author: 'The-Owner', fromFork: false, headOwner: 'The-Owner', ...over });
const build = (issues, prs, more = {}) => buildBoard({ repo: 'o/r', issues, prs, sessions: [], reports: {}, writers: WRITERS, ...more });

const MINE = {
  issues: [item(1, { body: '**Sensitive:** no' }), item(2, { body: '**Depends on:** #1' }), item(3, { title: 'An epic', labels: ['epic'], body: '## Part\n\n- [ ] #1\n- [ ] #2' })],
  prs: [work(5, { title: 'T-1 · Invented', closes: [1] })],
};
// Each takes the place of one of yours if it counts: the key of a ticket, the highest pull request that closes it, an epic over your tickets.
const THEIRS = {
  issues: [
    item(10, { title: 'T-1 · Not yours', author: 'a-visitor' }),
    item(11, { title: 'A plan of someone', author: 'a-visitor', body: '## Part\n\n- [ ] #1\n- [ ] #2' }),
    item(12, { title: 'T-2 · An account that is gone', author: null }),
    item(13, { title: 'Done already', author: 'a-visitor', state: 'CLOSED' }),
  ],
  prs: [
    work(20, { title: 'T-1 · Not yours either', closes: [1], author: 'a-visitor' }),
    work(21, { title: 'T-2 · From a copy', author: 'The-Owner', fromFork: true, headOwner: 'a-visitor' }),
    work(22, { title: 'T-1 · Merged already', author: 'a-visitor', state: 'MERGED', mergedAt: '2026-05-02T10:00:00Z' }),
  ],
};

test('your cards, their pull requests and your epics are exactly the same with and without work from someone else', () => {
  const alone = build(MINE.issues, MINE.prs, { now: 0 });
  const mixed = build([...THEIRS.issues, ...MINE.issues, ...THEIRS.issues], [...THEIRS.prs, ...MINE.prs], { now: 0 });
  assert.deepEqual(mixed.cards, alone.cards);
  assert.deepEqual(mixed.epics, alone.epics);
  assert.deepEqual(mixed.cards.map((c) => c.number), [1, 2]);
  assert.equal(mixed.cards[0].pr.number, 5);
  assert.deepEqual(alone.others, []);
  const once = build([...MINE.issues, ...THEIRS.issues], [...MINE.prs, ...THEIRS.prs]);
  // The open ones only: what is closed or merged leaves the list.
  assert.deepEqual(once.others.map((o) => [o.number, o.kind, o.account, o.unknown]), [[10, 'issue', 'a-visitor', false], [11, 'issue', 'a-visitor', false], [12, 'issue', null, true], [20, 'pr', 'a-visitor', false], [21, 'pr', 'The-Owner', false]]);
  assert.deepEqual(once.accounts, ['The-Owner', 'Listed-Friend', 'updater[bot]']);
});

test('your pull request that closes an issue of someone else waits for you', () => {
  const [card] = build([item(10, { author: 'a-visitor' })], [work(5, { closes: [10] })]).cards;
  assert.equal(card.number, null);
  assert.deepEqual(card.ticketDoubts, ['unknown']);
});

test('your ticket that waits on an issue from someone else goes on when that one is closed, and shows none of its words', () => {
  const mine = item(1, { body: '**Depends on:** #10' });
  const theirs = (state) => item(10, { title: 'Words of a visitor', author: 'a-visitor', state });
  const waits = build([mine, theirs('OPEN')], []);
  assert.deepEqual(waits.cards[0].waitsOn.map((d) => [d.number, d.state, d.name, d.key]), [[10, 'OPEN', null, null]]);
  const goes = build([mine, theirs('CLOSED')], []);
  assert.deepEqual(goes.cards[0].waitsOn, []);
  // The order of merging reads this list too.
  assert.deepEqual(goes.closed, [10]);
});

test('without anybody asking whose they are, all of them stay', () => {
  assert.deepEqual(split([item(1, { author: undefined })], [], null).others, []);
});

test('status gives the numbers of work from someone else, never the titles', () => {
  const others = [{ number: 12, kind: 'issue', title: 'Secret words' }, { number: 14, kind: 'pr', title: 'T-3 · More words' }];
  const said = statusText({ name: 'Invented', cards: [], columns: [], others });
  assert.match(said, /^From someone else \(2\): #12, PR #14\. Nobody starts on these\.$/m);
  assert.doesNotMatch(said, /Secret words|More words/);
  assert.doesNotMatch(statusText({ name: 'Invented', cards: [], columns: [] }), /From someone else/);
  const refusal = '#14 is from someone else, so nobody starts on it. Does the user want it? Write a ticket of your own.';
  for (const ref of ['14', '#14', 'pr-14', 'PR#14', 't-3']) assert.equal(otherRefusal(others, ref), refusal, ref);
  for (const ref of ['pr-12', '13', 'T-4']) assert.equal(otherRefusal(others, ref), null, ref);
});

test('start takes nobody to work from someone else, for every role and in a bundle', async (t) => {
  const b = await board(t, {
    roles: ['security'],
    start: { issues: [anyIssue(1), anyIssue(2, { author: STRANGER, title: 'T-2 · Words of a visitor' })], prs: [pull(7, { author: STRANGER })] },
  });
  const team = (...args) => spawnSync(process.execPath, ['team.mjs', ...args], { cwd: b.dir, encoding: 'utf8', env: b.env });
  for (const args of [['coder', 'p', 'T-2'], ['coder', 'p', '#2'], ['reviewer', 'p', 'pr-7'], ['security', 'p', 'pr-7'], ['reviewer', 'p', 'T-2', '--ready'], ['coder', 'p', 'T-1', 'T-2'], ['tester', 'p', '2']]) {
    const run = team('start', ...args);
    assert.notEqual(run.status, 0, args.join(' '));
    assert.match(run.stderr, /#[27] is from someone else, so nobody starts on it\. Does the user want it\? Write a ticket of your own\./, args.join(' '));
    assert.doesNotMatch(run.stdout + run.stderr, /Words of a visitor/);
  }
  const status = team('status', 'p');
  assert.equal(status.status, 0, status.stderr);
  assert.match(status.stdout, /From someone else \(2\): #2, PR #7\./);
  assert.doesNotMatch(status.stdout, /Words of a visitor|Invented work 7/);
});

// Pull request 5 is someone else's in the second run; all else is the same, so the first shows that the board would act.
const theirs = () => {
  const start = ready(5);
  return { ...start, prs: start.prs.map((p) => ({ ...p, author: STRANGER, closingIssuesReferences: closing(1) })) };
};
// Your own pull request, from a repository of someone else.
const forked = () => {
  const start = ready(5);
  return { ...start, prs: start.prs.map((p) => ({ ...p, isCrossRepository: true, headRepositoryOwner: STRANGER })) };
};
const toFix = { 'reviews/5.json': report(5, { wouldMerge: false, findings: [finding('important', 'now')] }) };
const requests = (b) => readdir(join(b.data, 'fixes')).then((all) => all.filter((f) => f.endsWith('.json')), () => []);

test('with both switches on, the board sends nothing back for a pull request of someone else and does not merge it', async (t) => {
  const mine = await running(t, { start: ready(5), auto: { merge: true, fix: true }, files: toFix });
  await rounds(mine, 3);
  assert.deepEqual(await requests(mine), ['5.json']);
  const merged = await running(t, { start: ready(5), auto: { merge: true, fix: true } });
  await rounds(merged, 3);
  assert.equal((await merged.merges()).length, 1);
  for (const [start, files] of [[theirs, {}], [theirs, toFix], [forked, {}], [forked, toFix]]) {
    const b = await running(t, { start: start(), auto: { merge: true, fix: true }, files });
    await rounds(b, 3);
    assert.deepEqual(await b.merges(), []);
    assert.deepEqual(await requests(b), []);
    assert.equal(await b.card(5), undefined);
    assert.deepEqual((await b.get()).others.map((o) => o.number), [5]);
  }
});

test('the board says when the list in config.json is not a list of names', async (t) => {
  const b = await board(t, {
    start: { issues: [anyIssue(1), anyIssue(2, { author: STRANGER })] },
    prepare: async (dir) => {
      await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'Invented', code: 'P1AB', repo: 'o/r', writers: 'a-visitor' }] }));
    },
  });
  const data = await b.get();
  assert.deepEqual(data.cards.map((c) => c.number), [1]);
  assert.ok(data.notices.some((n) => /"writers" of Invented/.test(n)));
  const team = spawnSync(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, encoding: 'utf8', env: b.env });
  assert.match(team.stdout, /Problem: The list "writers" of Invented/);
});

test('an app report on Input counts in the bugs of Team, whoever wrote it', async (t) => {
  const report = anyIssue(3, { author: STRANGER, title: 'Invented fault', createdAt: new Date(Date.now() - 3_600_000).toISOString(), labels: { nodes: [{ name: 'feedback' }, { name: 'kind:bug' }] } });
  const b = await board(t, { start: { isPrivate: true, issues: [anyIssue(1), report], prs: [] } });
  const data = await b.get();
  assert.deepEqual(data.feedback.items.map((i) => i.number), [3]);
  assert.equal(data.numbers.bugs.app, 'yes');
  assert.deepEqual([...data.numbers.bugs.last.list, ...data.numbers.bugs.before.list].map((x) => x.number), [3]);
});

test('the board asks GitHub nothing about a repository that only work from someone else names', async (t) => {
  const b = await board(t, {
    start: { issues: [anyIssue(1, { body: 'Depends on: o/own#4' }), anyIssue(2, { author: STRANGER, body: 'Depends on: o/elsewhere#9' })], prs: [] },
  });
  await b.get();
  const asked = JSON.stringify(await b.fake.calls());
  assert.match(asked, /own/);
  assert.doesNotMatch(asked, /elsewhere/);
  // The same for a reading of the commands, which keeps nothing.
  const status = spawnSync(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, encoding: 'utf8', env: b.env });
  assert.equal(status.status, 0, status.stderr);
  assert.doesNotMatch(JSON.stringify(await b.fake.calls()), /elsewhere/);
});

test('prototype-build counts the tickets that the page counts, not the work of someone else', async (t) => {
  const fake = await fakeGitHub({ issues: [anyIssue(1), anyIssue(2, { author: STRANGER })], prs: [] });
  const path = process.env.PATH;
  process.env.PATH = `${fake.bin}${delimiter}${path}`;
  t.after(async () => {
    process.env.PATH = path;
    await removeTempDir(fake.bin);
  });
  const { issues } = await freshTickets({ id: 'p', name: 'Invented', repo: 'o/r' });
  assert.deepEqual(issues.map((i) => i.number), [1]);
});

test('add-idea and sort-idea know the epics and ideas of your own only', async (t) => {
  const labels = (...names) => ({ nodes: names.map((name) => ({ name })) });
  const epic = (number, over) => anyIssue(number, { title: `Invented epic ${number}`, labels: labels('epic'), ...over });
  const b = await board(t, { start: { isPrivate: true, issues: [epic(1), epic(2, { author: STRANGER }), anyIssue(3, { labels: labels('idea') })], prs: [] } });
  const team = (...args) => spawnSync(process.execPath, ['team.mjs', ...args], { cwd: b.dir, encoding: 'utf8', env: b.env });
  const added = team('add-idea', 'p', 'An invented idea');
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stdout, /- #1 /);
  assert.doesNotMatch(added.stdout, /- #2 /);
  const refused = team('sort-idea', 'p', '3', '2');
  assert.match(refused.stderr, /#2 is not an open epic/);
  const sorted = team('sort-idea', 'p', '3', '1');
  assert.equal(sorted.status, 0, sorted.stderr);
});

test('a report of the app stands on Input and not with the work from someone else, and start says where it waits', async (t) => {
  const labels = { nodes: [{ name: 'feedback' }] };
  const issues = [anyIssue(1), anyIssue(3, { author: STRANGER, title: 'Words of an app', labels }), anyIssue(4, { author: STRANGER })];
  const b = await board(t, { start: { isPrivate: true, issues, prs: [] } });
  const data = await b.get();
  assert.deepEqual(data.others.map((o) => o.number), [4]);
  assert.deepEqual(data.feedback.items.map((i) => i.number), [3]);
  const team = (...args) => spawnSync(process.execPath, ['team.mjs', ...args], { cwd: b.dir, encoding: 'utf8', env: b.env });
  assert.match(team('status', 'p').stdout, /From someone else \(1\): #4\./);
  const run = team('start', 'coder', 'p', '#3');
  assert.match(run.stderr, /#3 is a report that waits on Input, so nobody starts on it\./);
  assert.doesNotMatch(run.stdout + run.stderr, /Words of an app/);
  // A public repository has no reports on Input: there it stays with the rest.
  await b.fake.set({ isPrivate: false });
  const open = team('status', 'p');
  assert.match(open.stdout, /From someone else \(2\): #3, #4\./);
});

test('after "My review is done", watch gives the lead the accounts whose words count', async (t) => {
  const b = await board(t, {
    start: { issues: [anyIssue(1)], prs: [pull(5, { closingIssuesReferences: closing(1) })] },
    prepare: async (dir) => {
      await mkdir(join(dir, 'data', 'p', 'fixes'), { recursive: true });
      await writeFile(join(dir, 'data', 'p', 'fixes', '5.json'), JSON.stringify({ pr: 5, kind: 'reviewed', status: 'new', headSha: '5'.repeat(40), requestedAt: new Date().toISOString() }));
    },
  });
  const run = await runWatch(['p'], { cwd: b.dir, env: b.env, timeout: 60_000 });
  assert.match(run.stdout, /Only what these accounts wrote counts as the user's: invented\./, run.stderr);
});

// Everything another account can add to what these places read.
const mineOnly = () => {
  const old = { createdAt: daysAgo(100), updatedAt: daysAgo(100) };
  const epic = { labels: { nodes: [{ name: 'epic' }] }, body: '## Tickets\n- [ ] #1', subIssues: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } };
  return { issues: [anyIssue(1, old), anyIssue(2, { ...epic, ...old })], prs: [pull(4, { createdAt: daysAgo(30), updatedAt: daysAgo(30), closingIssuesReferences: closing(1) })] };
};
const withOthers = () => {
  const labels = (...names) => ({ nodes: names.map((name) => ({ name })) });
  const old = { createdAt: daysAgo(100), updatedAt: daysAgo(100) };
  const closed = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: daysAgo(9), author: STRANGER, ...old };
  const mine = mineOnly();
  return {
    issues: [...mine.issues, anyIssue(5, { author: STRANGER, ...old }), anyIssue(6, { author: STRANGER, labels: labels('idea'), ...old }), anyIssue(7, { ...closed, labels: labels('epic'), body: '## Tickets\n- [x] #9', subIssues: { nodes: [{ number: 9, repository: { nameWithOwner: 'o/r' } }] } }), anyIssue(9, closed)],
    prs: [...mine.prs, pull(8, { author: STRANGER, state: 'MERGED', createdAt: daysAgo(100), updatedAt: daysAgo(9), mergedAt: daysAgo(9) })],
  };
};

test('a number, a story, a request, an idea and the setup are the same with work from someone else', async (t) => {
  const seen = [];
  for (const start of [mineOnly(), withOthers()]) {
    let dir;
    const b = await board(t, {
      start: { isPrivate: true, ...start },
      prepare: async (made) => {
        dir = made;
        await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'Invented', code: 'P1AB', repo: 'o/r', dir, prototype: 'prototype' }] }));
        const stories = JSON.parse(await readFile(join(dir, 'team', 'templates', 'prototype-stories.json'), 'utf8'));
        stories.epics[0].stories[0].product.tickets = [1, 5];
        const put = async (path, value) => {
          await mkdir(dirname(join(dir, 'data', 'p', path)), { recursive: true });
          await writeFile(join(dir, 'data', 'p', path), JSON.stringify(value));
        };
        await mkdir(join(dir, 'data', 'p', 'briefs'), { recursive: true });
        await writeFile(join(dir, 'data', 'p', 'briefs', 'invented.md'), '# Invented\n\nStatus: approved\nEpic: #2\n');
        await mkdir(join(dir, 'data', 'p', 'plans', 'invented'), { recursive: true });
        await writeFile(join(dir, 'data', 'p', 'plans', 'invented', 'plan.md'), '# Plan\n');
        await mkdir(storiesDir(dir, 'p'), { recursive: true });
        await writeFile(join(storiesDir(dir, 'p'), '1.json'), JSON.stringify(stories));
        await put('requests/1.json', { n: 1, kind: 'change', tab: 'specs', path: 'docs/map.md', title: 'Invented', text: 'Invented', at: daysAgo(20), status: 'pr', pr: 8 });
        // A time file that was begun for the pull request, and a week in which the board did not look.
        await put('numbers/tickets/pr-8.json', { turns: [{ column: 'progress', at: daysAgo(20) }], conflicts: [] });
        await put('numbers/looked.json', { began: daysAgo(40), stretches: [{ from: daysAgo(40), until: daysAgo(12) }, { from: daysAgo(5), until: daysAgo(0) }] });
      },
    });
    const data = await b.get();
    const setup = spawnSync(process.execPath, ['team.mjs', 'setup', 'p'], { cwd: b.dir, encoding: 'utf8', env: b.env });
    assert.equal(setup.status, 0, setup.stderr);
    const times = JSON.parse(await readFile(join(dir, 'data', 'p', 'numbers', 'tickets', 'pr-8.json'), 'utf8'));
    const story = data.prototypeView.epics[0].stories[0];
    seen.push({ plans: data.numbers.plans.map((p) => [p.slug, p.conflicts.why?.kind ?? null]), ideas: data.feedback.items.map((i) => i.number), story: [story.state, story.tickets.map((x) => x.number), story.missing], requests: data.requests.map((r) => [r.state, r.pr]), conflicts: [data.numbers.conflicts.last.why, data.numbers.conflicts.before.why?.kind], times: times.turns.map((x) => x.column), setup: setup.stdout });
  }
  assert.deepEqual(seen[0].plans, [['invented', null]]);
  assert.deepEqual(seen[1], seen[0]);
});
