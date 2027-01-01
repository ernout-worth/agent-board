// The board asks GitHub only for what changed. Every `gh` here is a stand-in
// with an invented project.
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createMemory, FORM, FULL_EVERY, REFRESH_GAP } from '../src/github-memory.mjs';
import { readReleaseReports } from '../src/github.mjs';
import { askedForPull, board, click, later, ready, report, sleep } from './board-on-fake.mjs';
import { checks, fakeGitHub, issue, pull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

/** A time after everything `many` holds. */
const after = (s) => later(1_000_000 + s);

/** A fake GitHub on the PATH of this process, for as long as the test lasts. */
async function github(t, start) {
  const fake = await fakeGitHub(start);
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = was;
    await removeTempDir(fake.bin);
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

/** The questions that read everything again, after the first `from` calls. */
const fullReads = async (fake, from = 0) => (await fake.calls()).slice(from).filter((c) => c.a.join(' ').includes('issues(first:100')).length;

test('a file that could not be read is asked again, also when nothing moved', async (t) => {
  const fake = await github(t, { issues: [issue(1)], failing: '/readme' });
  const memory = createMemory();
  assert.equal((await memory.read(project('failed'))).readme, null);
  await fake.set({ failing: '' });
  assert.equal((await memory.read(project('failed'))).readme?.body, '# Invented');
});

test('a releases document of which the history or a comparison could not be read is asked again', async (t) => {
  const node = (n, built) => ({ oid: String(n).repeat(40), committedDate: later(n), messageHeadline: 'Invented', associatedPullRequests: { nodes: [{ number: n, title: 'Invented', url: 'https://example.test/pull', body: `Built from: ${String(built).repeat(40)}`, state: 'MERGED', mergedAt: later(n), mergeCommit: { oid: String(n).repeat(40) } }] } });
  // Each case its own commits: an answer to a comparison is kept by its commits.
  for (const [id, failing, built] of [['history', 'history(path', [4, 3]], ['compare', '/compare/', [6, 5]]]) {
    const fake = await github(t, { releases: '# Releases\n\n## Environments\n- `test`: invented\n  - path: `env/test/`\n', history: [node(2, built[0]), node(1, built[1])], failing });
    const memory = createMemory();
    const documents = async () => (await fake.calls()).filter((c) => c.a.join(' ').includes('releases:object')).length;
    await memory.read(project(id));
    await fake.set({ failing: '' });
    await memory.read(project(id));
    assert.equal(await documents(), 2, id);
    await memory.read(project(id));
    assert.equal(await documents(), 2, `${id}: read right, so kept`);
  }
});

test('a used up limit on a file is not taken for a file that could not be read', async (t) => {
  const until = Math.ceil(Date.now() / 1000) * 1000 + 30_000;
  const fake = await github(t, { issues: [issue(1)], limitedUntil: until, limitOn: '/readme' });
  await assert.rejects(createMemory().read({ id: 'file-limit', repo: 'o/r', account: 'invented-file' }), (e) => e.limitUntil === until);
  assert.ok((await fake.calls()).length > 0);
});

test('another repository or another account under the same project is read from the start', async (t) => {
  const fake = await github(t, { issues: [issue(1)] });
  const memory = createMemory();
  await memory.read(project('moved'));
  for (const next of [{ id: 'moved', repo: 'o/other' }, { id: 'moved', repo: 'o/other', account: 'invented-other' }]) {
    const from = (await fake.calls()).length;
    await memory.read(next);
    assert.equal(await fullReads(fake, from), 1, JSON.stringify(next));
  }
});

test('an open pull request that is in neither list gives a full reading', async (t) => {
  const fake = await github(t, many());
  const memory = createMemory();
  await memory.read(project('gone'));
  await fake.set({ prs: fake.state.prs.filter((p) => p.number !== 200) });
  const next = await memory.read(project('gone'));
  assert.equal(next.prs.find((p) => p.number === 200), undefined);
});

test('an issue GitHub lists a moment late, with a time just before the newest seen, still comes in', async (t) => {
  const fake = await github(t, { issues: [issue(1, { updatedAt: later(10_000) })] });
  const memory = createMemory();
  await memory.read(project('late'));
  await fake.set({ issues: [...fake.state.issues, issue(2, { updatedAt: later(10_000 - 60) })] });
  assert.deepEqual((await memory.read(project('late'))).issues.map((i) => i.number), [1, 2]);
});

test('Refresh reads everything, but not twice within a minute', async (t) => {
  const fake = await github(t, { issues: [issue(1), issue(2), issue(3)] });
  let time = Date.now();
  const memory = createMemory({ now: () => time });
  const numbers = async (refresh) => (await memory.read(project('refresh'), { refresh })).issues.map((i) => i.number);
  await numbers(false);
  await fake.set({ issues: fake.state.issues.slice(1) });
  assert.deepEqual(await numbers(false), [1, 2, 3], 'a deleted issue is in no list of changes');
  assert.deepEqual(await numbers(true), [2, 3]);
  await fake.set({ issues: fake.state.issues.slice(1) });
  time += REFRESH_GAP - 1;
  assert.deepEqual(await numbers(true), [2, 3]);
  time += 1;
  assert.deepEqual(await numbers(true), [3]);
});

test('the Refresh button gives a full reading, also while another reading runs', async (t) => {
  const { fake, get } = await board(t, { start: { issues: [issue(1), issue(2)] }, refreshSeconds: 1 });
  await get();
  await fake.set({ issues: fake.state.issues.slice(1), slow: 1000 });
  await sleep(1100);
  await get(); // starts an ordinary reading and does not wait for it
  await sleep(300);
  const numbers = (await get('?refresh')).cards.map((c) => c.number);
  assert.deepEqual(numbers, [2]);
});

const second = () => pull(6, { commits: checks('SUCCESS') });
const card = (data, number) => data.cards.find((c) => c.pr?.number === number);
/** A board with two pull requests, on which a reading is running that takes three seconds and started before the clicks. */
async function reading(t) {
  const start = ready();
  const b = await board(t, { start: { ...start, prs: [...start.prs, second()] }, clickWait: 500 });
  await report(b.dir);
  const shown = await b.get();
  await b.fake.set({ slow: 3000 });
  const running = b.get('?refresh');
  await sleep(1200);
  return { ...b, shown, running };
}

test('a reading that started before two clicks and ends after them does not put the old state back', async (t) => {
  const { fake, get, post, shown, running } = await reading(t);
  const started = Date.now();
  // A new commit on one, found by a click; then a merge of the other.
  await fake.set({ prs: [fake.state.prs[0], { ...fake.state.prs[1], headRefOid: 'f'.repeat(40) }] });
  const refused = await post('prs/6/reviewed', click(card(shown, 6)));
  assert.equal(refused.status, 409, refused.text);
  const merged = await post('prs/5/merge', click(card(shown, 5)));
  assert.equal(merged.status, 200, merged.text);
  assert.ok(Date.now() - started < 2500, 'the click does not wait for the reading that runs');
  const data = await running;
  assert.deepEqual([card(data, 5).pr.state, card(data, 6).pr.headSha], ['MERGED', 'f'.repeat(40)]);
  const now = await get();
  assert.deepEqual([card(now, 5).pr.state, card(now, 6).pr.headSha], ['MERGED', 'f'.repeat(40)]);
});

test('after a merge the page is right about the ticket too, from a reading that started after the click', async (t) => {
  const { dir, get, post } = await board(t, { start: ready() });
  await report(dir);
  const shown = await get();
  const merged = await post('prs/5/merge', click(card(shown, 5)));
  assert.equal(merged.status, 200, merged.text);
  assert.equal(card(await get(), 5).column, 'done');
});

test('when the lists cannot be read but the one pull request can, the page still shows the merge', async (t) => {
  const { fake, dir, get, post } = await board(t, { start: ready() });
  await report(dir);
  const shown = await get();
  await fake.set({ failing: 'orderBy' });
  const merged = await post('prs/5/merge', click(card(shown, 5)));
  assert.equal(merged.status, 200, merged.text);
  const data = await get();
  assert.equal(card(data, 5).pr.state, 'MERGED');
  assert.ok(data.problems.some((p) => /HTTP 502/.test(p)), 'and says the rest could not be read');
});

test('what a click found is let go of once a reading that started later is in', async (t) => {
  const { fake, dir, get, post } = await board(t, { start: ready() });
  await report(dir);
  const shown = await get();
  const commit = (letter) => fake.set({ prs: [{ ...fake.state.prs[0], headRefOid: letter.repeat(40) }] });
  // A click finds a new commit, so the board holds on to what GitHub said at that moment.
  await commit('e');
  const refused = await post('prs/5/reviewed', click(card(shown, 5)));
  assert.equal(refused.status, 409, refused.text);
  await commit('f');
  assert.equal(card(await get('?refresh'), 5).pr.headSha, 'f'.repeat(40));
});

test('after a report is accepted the page shows it as accepted', async (t) => {
  const { get, post } = await board(t, { start: { issues: [issue(9, { labels: { nodes: [{ name: 'feedback' }] } })] } });
  await get();
  const accepted = await post('feedback/9/accept', {});
  assert.equal(accepted.status, 200, accepted.text);
  assert.equal((await get()).feedback.items.find((i) => i.number === 9).column, 'accepted');
});

test('after an idea is made a ticket the page has its card', async (t) => {
  const { get, post } = await board(t, { start: { issues: [issue(7, { title: 'Gift wrapping', labels: { nodes: [{ name: 'idea' }] } })] } });
  assert.equal((await get()).cards.find((c) => c.number === 7), undefined);
  const made = await post('ideas/7/ticket', {});
  assert.equal(made.status, 200, made.text);
  assert.ok((await get()).cards.find((c) => c.number === 7));
});

/* ---------- what the project reported of its releases (AB-312) ---------- */
const environments = (more = '') => `# Releases\n\n## Environments\n- \`sandbox\`: tries\n  - kind: sandbox\n  - reports: deployments\n- \`test\`: tests\n  - kind: test\n  - reports: deployments\n- \`acc\`: accepts\n  - kind: test\n  - reports: deployments\n- \`demo\`: shows\n  - kind: sandbox\n  - reports: deployments\n${more}`;
const NOT_ASKED = '- `production`: live\n  - kind: production\n  - reports: deployments\n- `other`: who knows\n  - reports: deployments\n- `quiet`: silent\n  - kind: test\n';
const deployed = (environment, id, state, at) => {
  const word = { state, description: null, createdAt: at, logUrl: null };
  return { databaseId: id, createdAt: at, commitOid: 'c'.repeat(40), description: null, environment, statuses: { nodes: [word] }, latestStatus: word };
};
const questions = async (fake) => (await fake.calls()).map((c) => c.a.join(' ')).filter((c) => c.includes('deployments('));

test('one question for four environments, none for production, no kind or without "reports"', async (t) => {
  const fake = await github(t, { releases: environments(NOT_ASKED), deployments: [deployed('sandbox', 1, 'SUCCESS', later(0)), deployed('Sandbox', 2, 'FAILURE', later(5))] });
  const read = await createMemory().read(project('reports'));
  const asked = await questions(fake);
  assert.equal(asked.length, 1);
  for (const name of ['sandbox', 'test', 'acc', 'demo']) assert.ok(asked[0].includes(`environments:["${name}"]`), name);
  for (const name of ['production', 'other', 'quiet']) assert.ok(!asked[0].includes(`environments:["${name}"]`), name);
  assert.deepEqual(read.releaseReports.environments.sandbox.map((d) => d.databaseId), [1], 'the exact name only');
});

test('a project where no environment reports is not asked about deployments', async (t) => {
  const fake = await github(t, { releases: '# Releases\n\n## Environments\n- `sandbox`: tries\n  - kind: sandbox\n' });
  const read = await createMemory().read(project('silent'));
  assert.equal((await questions(fake)).length, 0);
  assert.equal(Object.hasOwn(read, 'releaseReports'), false);
});

test('asked at every reading while a release goes on, otherwise once in ten minutes and always at Refresh', async (t) => {
  let time = Date.parse(later(60));
  const fake = await github(t, { releases: environments(), deployments: [deployed('sandbox', 1, 'IN_PROGRESS', later(0))] });
  const memory = createMemory({ now: () => time });
  const count = async (more, options) => {
    time += more;
    await memory.read(project('rhythm'), options);
    return (await questions(fake)).length;
  };
  assert.equal(await count(0), 1);
  assert.equal(await count(1000), 2, 'going on');
  await fake.set({ deployments: [deployed('sandbox', 1, 'SUCCESS', later(1))] });
  assert.equal(await count(1000), 3);
  assert.equal(await count(1000), 3, 'done');
  assert.equal(await count(1000, { refresh: true }), 4);
  assert.equal(await count(10 * 60_000), 5);
});

test('a question that fails keeps the last word with its time, and the rest is read as before', async (t) => {
  let time = Date.parse(later(60));
  const fake = await github(t, { releases: environments(), issues: [issue(1)], deployments: [deployed('sandbox', 1, 'IN_PROGRESS', later(0))] });
  const memory = createMemory({ now: () => time });
  const first = await memory.read(project('fails'));
  const readAt = time;
  await fake.set({ failing: 'deployments(', issues: [issue(1), issue(2)] });
  time += 1000;
  const next = await memory.read(project('fails'));
  assert.deepEqual(next.releaseReports.environments, first.releaseReports.environments);
  assert.equal(next.releaseReports.readAt, readAt);
  assert.match(next.releaseReports.error, /could not be read/);
  assert.equal(next.issues.length, 2);
});

test('an error of the board’s own code is not taken for GitHub that could not be read', async () => {
  const broken = { get name() { throw new TypeError('a mistake of ours'); } };
  await assert.rejects(readReleaseReports('o/r', null, [broken]), TypeError);
});

test('a compare that fails is tried again with the question about the releases, not at every reading', async (t) => {
  let time = Date.parse(later(60));
  const released = (id, commit, at) => ({ ...deployed('sandbox', id, 'SUCCESS', at), commitOid: commit.repeat(40) });
  const fake = await github(t, { releases: environments(), deployments: [released(1, 'c', later(0)), released(2, 'd', later(1))], failing: 'compare/' });
  const memory = createMemory({ now: () => time });
  const compares = async (options) => {
    time += 1000;
    await memory.read(project('compares'), options);
    return (await fake.calls()).filter((c) => c.a.join(' ').includes('compare/')).length;
  };
  assert.equal(await compares(), 1);
  assert.equal(await compares(), 1);
  assert.equal(await compares({ refresh: true }), 2);
  await fake.set({ failing: '' });
  assert.equal(await compares({ refresh: true }), 3);
  assert.equal(await compares({ refresh: true }), 3, 'once it answered, it is kept');
});

test('after a restart what was known is still there: kept when the question fails, and a done release is not asked again at once', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'releases-'));
  t.after(() => removeTempDir(root));
  let time = Date.parse(later(60));
  const fake = await github(t, { releases: environments(), deployments: [deployed('sandbox', 1, 'SUCCESS', later(0))] });
  const restarted = () => createMemory({ root, now: () => time });
  const first = await restarted().read(project('restart'));
  time += 1000;
  await restarted().read(project('restart'));
  assert.equal((await questions(fake)).length, 1, 'done: once in ten minutes, also after a restart');
  await fake.set({ failing: 'deployments(' });
  time += 10 * 60_000;
  const failed = await restarted().read(project('restart'));
  assert.equal((await questions(fake)).length, 2);
  assert.deepEqual(failed.releaseReports.environments, first.releaseReports.environments);
  assert.ok(failed.releaseReports.error);
});

test('what was known stays when the releases document could not be read', async (t) => {
  const fake = await github(t, { releases: environments(), deployments: [deployed('sandbox', 1, 'SUCCESS', later(0))] });
  const memory = createMemory();
  const first = await memory.read(project('document'));
  await fake.set({ failing: 'releases:object', head: 'b'.repeat(40) });
  const next = await memory.read(project('document'));
  assert.ok(next.releasesUnread);
  assert.deepEqual(next.releaseReports.environments, first.releaseReports.environments);
});

test('a mistake of the board while it reads the answer is not taken for GitHub that could not be read', async (t) => {
  await github(t, {});
  let asked = 0;
  // Fine for the question, broken where the answer is read.
  const broken = { get name() { if (asked++) throw new TypeError('a mistake of ours'); return 'sandbox'; } };
  await assert.rejects(readReleaseReports('o/r', null, [broken]), TypeError);
});

test('a reading that was saved before the board knew who wrote what is not used, and the first new one knows', async (t) => {
  await github(t, { issues: [issue(1), issue(2, { author: { __typename: 'User', login: 'a-visitor' } })], prs: [pull(5, { author: { __typename: 'Bot', login: 'updater' } })] });
  const root = await mkdtemp(join(tmpdir(), 'saved-before-'));
  t.after(() => removeTempDir(root));
  await mkdir(join(root, 'data', 'p', 'github'), { recursive: true });
  await writeFile(join(root, 'data', 'p', 'github', 'last.json'), JSON.stringify({ form: FORM - 1, repo: 'o/r', account: null, readAt: Date.now(), data: { issues: [], prs: [], docs: [] } }));
  const memory = createMemory({ root });
  assert.equal(await memory.last(project('p')), null);
  const data = await memory.read(project('p'));
  assert.equal(data.viewer, 'invented');
  assert.deepEqual(data.issues.map((i) => i.author), ['invented', 'a-visitor']);
  assert.deepEqual(data.prs.map((p) => [p.author, p.fromFork, p.headOwner]), [['updater[bot]', false, 'invented']]);
  assert.ok(FORM > 7);
});
