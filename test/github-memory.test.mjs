// The board asks GitHub only for what changed. Every `gh` here is a stand-in
// with an invented project.
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { createMemory, FULL_EVERY } from '../src/github-memory.mjs';
import { askedForPull, board, click, later, ready, report, sleep } from './board-on-fake.mjs';
import { checks, fakeGitHub, issue, pull } from './fake-gh.mjs';

/** A time after everything `many` holds. */
const after = (s) => later(1_000_000 + s);

/** A fake GitHub on the PATH of this process, for as long as the test lasts. */
async function github(t, start) {
  const fake = await fakeGitHub(start);
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = was;
    await rm(fake.bin, { recursive: true, force: true });
  });
  return fake;
}

// The three open ones are those longest untouched, so no list of recent changes holds them.
const many = () => ({
  issues: Array.from({ length: 150 }, (_, i) => issue(i + 1, { updatedAt: later(i * 3600) })),
  prs: Array.from({ length: 80 }, (_, i) => pull(200 + i, { updatedAt: later(i * 3600), ...(i >= 3 && { state: 'MERGED', mergedAt: later(i * 3600) }) })),
});
const project = (id) => ({ id, repo: 'o/r' });

test('a second reading of 150 issues and 80 pull requests with nothing changed asks at most three questions that count', async (t) => {
  const fake = await github(t, many());
  const memory = createMemory();
  const first = await memory.read(project('count'));
  const full = (await fake.counted()).length;
  assert.ok(full >= 6, `the first reading asks for everything: ${full}`);
  const second = await memory.read(project('count'));
  const asked = (await fake.counted()).length - full;
  assert.ok(asked <= 3, `${asked} questions`);
  assert.deepEqual(second, first);
  assert.deepEqual([second.issues.length, second.prs.length, second.readme.body], [150, 80, '# Invented']);
});

test('what changed is right after the next reading, and a deleted issue is gone after the daily full one', async (t) => {
  const start = many();
  start.issues[0] = issue(1, { updatedAt: later(0), title: 'Epic: Invented', labels: { nodes: [{ name: 'epic' }] } });
  start.issues[2] = issue(3, { updatedAt: later(2), state: 'CLOSED', closedAt: later(2) });
  const fake = await github(t, start);
  let time = Date.now();
  const memory = createMemory({ now: () => time });
  await memory.read(project('changes'));

  const { issues, prs } = fake.state;
  const change = (list, number, more) => Object.assign(list.find((x) => x.number === number), more);
  change(issues, 2, { title: 'T-2 · Renamed', updatedAt: after(0) });
  change(issues, 3, { state: 'OPEN', closedAt: null, updatedAt: after(1) });
  change(issues, 4, { state: 'CLOSED', closedAt: after(2), updatedAt: after(2) });
  issues.push(issue(151, { createdAt: after(3), updatedAt: after(3) }));
  // GitHub does not say the epic changed when a ticket is put under it.
  change(issues, 1, { subIssues: { nodes: [{ number: 151, repository: { nameWithOwner: 'o/r' } }] } });
  // Neither does a check or a conflict change the pull request.
  change(prs, 200, { commits: checks('FAILURE') });
  change(prs, 201, { mergeable: 'CONFLICTING' });
  change(prs, 202, { state: 'MERGED', mergedAt: after(4), updatedAt: after(4) });
  await fake.set({ issues: issues.filter((i) => i.number !== 5), prs });

  const next = await memory.read(project('changes'));
  const of = (list, number) => list.find((x) => x.number === number);
  assert.equal(of(next.issues, 2).title, 'T-2 · Renamed');
  assert.equal(of(next.issues, 3).state, 'OPEN');
  assert.equal(of(next.issues, 4).state, 'CLOSED');
  assert.equal(of(next.issues, 151).state, 'OPEN');
  assert.deepEqual(of(next.issues, 1).subIssues, [{ repo: 'o/r', number: 151 }]);
  assert.deepEqual(of(next.prs, 200).checks.map((c) => c.result), ['FAILURE']);
  assert.equal(of(next.prs, 201).mergeable, 'CONFLICTING');
  assert.equal(of(next.prs, 202).state, 'MERGED');
  assert.deepEqual([next.issues[0].number, next.issues.at(-1).number, next.prs[0].number], [1, 151, 279]);
  assert.ok(of(next.issues, 5), 'a deleted issue is in no list of changes');

  time += FULL_EVERY;
  const daily = await memory.read(project('changes'));
  assert.equal(of(daily.issues, 5), undefined);
});

test('more changes than fit one page all come in', async (t) => {
  const fake = await github(t, many());
  const memory = createMemory();
  await memory.read(project('pages'));
  await fake.set({ issues: fake.state.issues.map((i) => ({ ...i, title: `${i.title} again`, updatedAt: after(i.number) })), prs: fake.state.prs.map((p) => ({ ...p, title: 'Again', updatedAt: after(p.number) })) });
  const next = await memory.read(project('pages'));
  assert.equal(next.issues.filter((i) => i.title.endsWith('again')).length, 150);
  assert.equal(next.prs.filter((p) => p.title === 'Again').length, 80);
});

test('the files are read again only when the default branch moved, or when one could not be read', async (t) => {
  const fake = await github(t, { issues: [issue(1)] });
  const memory = createMemory();
  const readme = async () => (await fake.calls()).filter((c) => c.a[1]?.endsWith('/readme')).length;
  await memory.read(project('files'));
  await memory.read(project('files'));
  assert.equal(await readme(), 1);
  await fake.set({ head: 'b'.repeat(40), readme: '# Changed' });
  assert.equal((await memory.read(project('files'))).readme.body, '# Changed');
  assert.equal(await readme(), 2);
});

test('issues of other repositories are asked in one question, and one that can’t be read is left out', async (t) => {
  const fake = await github(t, {
    issues: [issue(1, { body: 'Depends on: other/lib#3, other/gone#4' })],
    external: { 'other/lib#3': { title: 'Invented library', state: 'MERGED' } },
  });
  const memory = createMemory();
  const data = await memory.read(project('outside'));
  assert.deepEqual(data.external, { 'other/lib#3': { title: 'Invented library', state: 'CLOSED' } });
  assert.equal((await fake.calls()).filter((c) => c.a.join(' ').includes('x0: repository')).length, 1);
});

test('merging, approving and sending a fix ask GitHub for that pull request at that moment, and refuse when it changed', async (t) => {
  const { fake, dir, get, post } = await board(t, { start: ready() });
  await report(dir);
  const shown = (await get()).cards.find((c) => c.pr?.number === 5);
  assert.equal(shown.mergeBlocks.length, 0, String(shown.mergeBlocks));

  // The memory of the server is a minute old at most; meanwhile the pull request gets a new commit.
  await fake.set({ prs: [{ ...fake.state.prs[0], headRefOid: 'f'.repeat(40) }] });
  let asked = await askedForPull(fake);
  for (const action of ['merge', 'fix', 'reviewed', 'answer']) {
    const res = await post(`prs/5/${action}`, click(shown));
    assert.deepEqual([res.status, /new commits/.test(res.text)], [409, true], `${action}: ${res.text}`);
    assert.equal(await askedForPull(fake), ++asked, action);
  }
  // What the click found is on the page now.
  assert.equal((await get()).cards.find((c) => c.pr?.number === 5).pr.headSha, 'f'.repeat(40));
  assert.equal((await fake.calls()).filter((c) => c.a[1] === 'merge').length, 0);

  // A check that fails since the memory was made stops a merge, with the same commit.
  await fake.set({ prs: [{ ...ready().prs[0], commits: checks('FAILURE') }] });
  const failed = await post('prs/5/merge', click(shown));
  assert.deepEqual([failed.status, /A check fails/.test(failed.text)], [409, true], failed.text);

  // Nothing changed: the merge goes through, without reading everything again.
  await fake.set({ prs: ready().prs });
  const everything = async () => (await fake.calls()).filter((c) => c.a.join(' ').includes('orderBy:{field:CREATED_AT,direction:ASC}')).length;
  const before = await everything();
  const merged = await post('prs/5/merge', click(shown));
  assert.equal(merged.status, 200, merged.text);
  assert.equal(await everything(), before);
  assert.equal((await get()).cards.find((c) => c.pr?.number === 5).pr.state, 'MERGED');
});

test('accepting a report asks for that issue at that moment', async (t) => {
  const { fake, get, post } = await board(t, { start: { issues: [issue(9, { labels: { nodes: [{ name: 'feedback' }] } })] } });
  await get();
  await fake.set({ issues: [{ ...fake.state.issues[0], state: 'CLOSED', stateReason: 'NOT_PLANNED' }] });
  const res = await post('feedback/9/accept', {});
  assert.equal(res.status, 409, res.text);
  assert.ok((await fake.calls()).some((c) => c.a.join(' ').includes('issue(number:$n)')));
});

test('typing an idea and making it a ticket ask GitHub at that moment', async (t) => {
  const { fake, get, post } = await board(t, { start: { issues: [issue(7, { title: 'Gift wrapping', labels: { nodes: [{ name: 'idea' }] } })] } });
  await get();
  // The idea was closed after the last reading.
  await fake.set({ issues: [{ ...fake.state.issues[0], state: 'CLOSED' }] });
  const ticket = await post('ideas/7/ticket', {});
  assert.equal(ticket.status, 409, ticket.text);
  // Then the repository was made public.
  await fake.set({ isPrivate: false });
  const added = await post('ideas', { text: 'Offer gift wrapping' });
  assert.equal(added.status, 409, added.text);
  assert.equal((await fake.calls()).filter((c) => ['label', 'issue'].includes(c.a[0])).length, 0);
});
