// The board asks GitHub only for what changed, and stops asking when the limit is used up. Every `gh` here is a stand-in
// with an invented project.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { writeAnswer } from '../src/answers.mjs';
import { clock, limitUntil } from '../src/github.mjs';
import { createMemory, FULL_EVERY, patient } from '../src/github-memory.mjs';
import { writeIdeaRequest } from '../src/idea-requests.mjs';
import { checks, fakeGitHub, issue, pull } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';

const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const later = (s = 0) => new Date(Date.parse('2026-06-01T10:00:00Z') + s * 1000).toISOString();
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

const many = () => ({
  issues: Array.from({ length: 150 }, (_, i) => issue(i + 1, { updatedAt: later(i * 3600) })),
  prs: Array.from({ length: 80 }, (_, i) => pull(200 + i, { updatedAt: later(i * 3600), ...(i < 77 && { state: 'MERGED', mergedAt: later(i * 3600) }) })),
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
  change(prs, 277, { commits: checks('FAILURE') });
  change(prs, 278, { mergeable: 'CONFLICTING' });
  change(prs, 279, { state: 'MERGED', mergedAt: after(4), updatedAt: after(4) });
  await fake.set({ issues: issues.filter((i) => i.number !== 5), prs });

  const next = await memory.read(project('changes'));
  const of = (list, number) => list.find((x) => x.number === number);
  assert.equal(of(next.issues, 2).title, 'T-2 · Renamed');
  assert.equal(of(next.issues, 3).state, 'OPEN');
  assert.equal(of(next.issues, 4).state, 'CLOSED');
  assert.equal(of(next.issues, 151).state, 'OPEN');
  assert.deepEqual(of(next.issues, 1).subIssues, [{ repo: 'o/r', number: 151 }]);
  assert.deepEqual(of(next.prs, 277).checks.map((c) => c.result), ['FAILURE']);
  assert.equal(of(next.prs, 278).mergeable, 'CONFLICTING');
  assert.equal(of(next.prs, 279).state, 'MERGED');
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

/** The board's own server on a copy in a temporary folder, with the fake GitHub as the only `gh` it can find first. */
async function board(t, { start = {}, refreshSeconds = 60, account } = {}) {
  const fake = await fakeGitHub(start);
  const dir = await mkdtemp(join(tmpdir(), 'board-memory-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(fake.bin, { recursive: true, force: true });
  });
  for (const f of ['server.mjs', 'team.mjs', 'src', 'public', 'team']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await mkdir(join(dir, 'sessions'));
  // One chat of another folder: without any, the board says so and takes no click.
  await writeFile(join(dir, 'sessions', 'local_x.json'), JSON.stringify({ sessionId: 'local_x', title: 'Invented', cwd: join(dir, 'elsewhere') }));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds, projects: [{ id: 'p', name: 'Invented', code: 'P1AB', repo: 'o/r', ...(account && { account }) }] }));
  const env = { ...process.env, PATH: fake.path, AGENT_BOARD_SESSIONS: join(dir, 'sessions'), AGENT_BOARD_RECORD_MS: '600000' };
  const { server, port } = await startServer({ cwd: dir, env });
  const base = `http://127.0.0.1:${port}`;
  const get = async (query = '') => (await fetch(`${base}/api/projects/p${query}`)).json();
  const post = async (path, body) => {
    const res = await fetch(`${base}/api/projects/p/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  };
  return { fake, dir, env, server, get, post };
}

/** A pull request with a report on its commit and a passing check: the board can merge it. */
const ready = () => ({ issues: [issue(1)], prs: [pull(5, { commits: checks('SUCCESS'), closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] });
const report = (dir) => mkdir(join(dir, 'data', 'p', 'reviews'), { recursive: true }).then(() => writeFile(join(dir, 'data', 'p', 'reviews', '5.json'), JSON.stringify({ pr: 5, headSha: '5'.repeat(40), createdAt: later(), summary: 'Invented.', findings: [{ title: 'Invented finding', severity: 'minor', plain: 'Invented.', comment: 'Invented.' }] })));
const click = (shown) => ({ headSha: shown.pr.headSha, report: shown.reportSeen, securityReport: shown.securitySeen, findings: [0], note: 'Please' });
const askedForPull = async (fake) => (await fake.calls()).filter((c) => c.a.join(' ').includes('pullRequest(number:$n)')).length;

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

test('after "limit used up" the server asks nothing until that time, says so on the page, and then goes on by itself', async (t) => {
  const { fake, dir, get, post } = await board(t, { start: ready(), refreshSeconds: 1 });
  await report(dir);
  await mkdir(join(dir, 'data', 'p', 'briefs'), { recursive: true });
  await writeFile(join(dir, 'data', 'p', 'briefs', 'returns.md'), '# Returns\nStatus: draft\n\n## Open questions\n- How long?\n  - Advies: 30 days.\n  - 14 days.\n');
  const first = await get();
  const readAt = first.readAt;
  const until = Math.ceil(Date.now() / 1000) * 1000 + 4000;
  await fake.set({ limitedUntil: until });
  await sleep(1100);
  // This one starts the reading that runs into the limit; the page does not wait for it.
  await get();
  await sleep(600);
  const limited = await get();
  const said = `GitHub’s limit is used up: the board asks again at ${clock(until)}. What you see of GitHub was read at ${clock(readAt)}.`;
  assert.deepEqual(limited.problems.filter((p) => /limit/i.test(p)), [said]);
  assert.equal(limited.cards.length, first.cards.length);

  const asked = (await fake.calls()).length;
  await sleep(1100);
  await get();
  await get('?refresh');
  const merge = await post('prs/5/merge', click(first.cards[0]));
  assert.deepEqual([merge.status, /limit is used up/.test(merge.text)], [409, true], merge.text);
  // An answer on this computer still works.
  const answered = await post('briefs/returns/answer', { question: 'How long?', choice: '14 days.' });
  assert.equal(answered.status, 200, answered.text);
  assert.equal((await fake.calls()).length, asked, 'no question while the limit is used up');

  await sleep(until - Date.now() + 1100);
  const again = await get('?refresh');
  assert.ok((await fake.calls()).length > asked);
  assert.ok(again.readAt > readAt);
  assert.deepEqual(again.problems.filter((p) => /limit/i.test(p)), []);
});

test('with less than a tenth of the limit left a page is read every five minutes, and as usual otherwise', async (t) => {
  for (const [remaining, readings] of [[499, 1], [501, 2]]) {
    const { fake, get } = await board(t, { start: { issues: [issue(1)], remaining }, refreshSeconds: 1 });
    await get();
    const one = (await fake.counted()).length;
    await sleep(1100);
    await get();
    await sleep(200);
    assert.equal((await fake.counted()).length > one, readings === 2, `${remaining} left`);
  }
});

test('`watch` asks nothing while the limit is used up, and goes on by itself', async (t) => {
  const { fake, dir, env } = await board(t, { start: { issues: [issue(7, { title: 'Gift wrapping', labels: { nodes: [{ name: 'idea' }] } })] } });
  await writeIdeaRequest(dir, 'p', { number: 7, title: 'Gift wrapping', url: 'https://example.test/o/r/issues/7' });
  const until = Math.ceil(Date.now() / 1000) * 1000 + 6000;
  await fake.set({ limitedUntil: until });
  const watch = spawn(process.execPath, ['team.mjs', 'watch', 'p'], { cwd: dir, env });
  t.after(() => watch.kill());
  let out = '';
  watch.stdout.on('data', (c) => (out += c));
  await new Promise((resolve, reject) => {
    watch.on('close', resolve);
    setTimeout(() => reject(new Error('watch did not pass on the idea')), 20_000).unref();
  });
  assert.equal(JSON.parse(out)[0].number, 7);
  const times = (await fake.calls()).filter((c) => c.a[1] !== 'rate_limit').map((c) => c.at);
  assert.equal(times.filter((at) => at < until).length, 2, 'one reading hit the limit (two lists side by side)');
  assert.ok(times.filter((at) => at >= until).length >= 2);
});

test('`watch` waits longer after each failure, and an answer on this computer comes through in the meantime', async (t) => {
  const { fake, dir, env } = await board(t, { start: { down: true } });
  await writeIdeaRequest(dir, 'p', { number: 7, title: 'Gift wrapping', url: 'https://example.test/o/r/issues/7' });
  const watch = spawn(process.execPath, ['team.mjs', 'watch', 'p'], { cwd: dir, env });
  t.after(() => watch.kill());
  let out = '';
  watch.stdout.on('data', (c) => (out += c));
  await sleep(5000); // asked at 0 and 2 seconds; the next is at 12
  const asked = (await fake.calls()).length;
  assert.equal(asked, 4, 'two readings of two lists each');
  await mkdir(join(dir, 'data', 'p', 'briefs'), { recursive: true });
  await writeFile(join(dir, 'data', 'p', 'briefs', 'returns.md'), '# Returns\nStatus: draft\n\n## Open questions\n- How long?\n  - 14 days.\n');
  await writeAnswer(dir, 'p', 'returns', { n: 1, question: 'How long?', choice: '14 days.', advised: false, own: '', at: later(), status: 'new' });
  await new Promise((resolve, reject) => {
    watch.on('close', resolve);
    setTimeout(() => reject(new Error('the answer did not come through')), 4000).unref();
  });
  assert.match(out, /How long\?/);
  assert.equal((await fake.calls()).length, asked);
});

test('the waits after failures in a row are 2, 10, 30 and 60 seconds, and start again after a success', async () => {
  let time = 0;
  let works = false;
  const asked = [];
  const said = [];
  const read = patient(async () => {
    asked.push(time / 1000);
    if (!works) throw new Error('GitHub could not be read: down');
    return ['found'];
  }, { now: () => time, expected: () => true, failed: () => said.push(time / 1000) });
  for (; time <= 175_000; time += 1000) await read({ id: 'p' });
  assert.deepEqual(asked, [0, 2, 12, 42, 102, 162]);
  assert.deepEqual(said, [0]);
  works = true;
  time = 222_000;
  assert.deepEqual(await read({ id: 'p' }), ['found']);
  works = false;
  await read({ id: 'p' });
  time += 2000;
  await read({ id: 'p' });
  assert.deepEqual(asked.slice(-3), [222, 222, 224]);
  // Never before the time a used up limit starts again.
  const spent = patient(async () => {
    asked.push(time);
    throw Object.assign(new Error('used up'), { limitUntil: 900_000 });
  }, { now: () => time, expected: () => true, failed: () => {} });
  time = 300_000;
  await spent({ id: 'p' });
  time = 899_000;
  await spent({ id: 'p' });
  assert.equal(asked.at(-1), 300_000);
});

test('a limit is kept for the account that used it up', async (t) => {
  const fake = await github(t, { limitedUntil: Math.ceil(Date.now() / 1000) * 1000 + 60_000 });
  await assert.rejects(createMemory().read({ id: 'a', repo: 'o/r', account: 'invented-a' }), (e) => e.limitUntil === fake.state.limitedUntil);
  assert.equal(limitUntil('invented-a'), fake.state.limitedUntil);
  assert.equal(limitUntil('invented-b'), null);
});

/** Runs `body` as a test file of its own, the way `npm test` does. */
async function inATestRun(t, body) {
  const dir = await mkdtemp(join(tmpdir(), 'board-guard-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'x.test.mjs');
  await writeFile(file, `import assert from 'node:assert/strict';\nimport { execFileSync } from 'node:child_process';\nimport { writeFileSync } from 'node:fs';\nimport { test } from 'node:test';\nimport { startServer } from ${JSON.stringify(pathToFileURL(join(here, 'test', 'free-port.mjs')).href)};\nconst dir = ${JSON.stringify(dir)};\n${body}`);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const guard = pathToFileURL(join(here, 'test', 'no-github.mjs')).href;
  try {
    const { stdout } = await run(process.execPath, ['--import', guard, '--test', '--test-timeout=5000', '--test-reporter=tap', file], { env, timeout: 30_000 });
    return { code: 0, out: stdout, dir };
  } catch (e) {
    return { code: e.code, out: e.stdout, dir };
  }
}

test('a question a test did not prepare makes that test fail', async (t) => {
  const { code, out } = await inATestRun(t, `test('asks', () => { try { execFileSync('gh', ['api', 'invented'], { stdio: 'ignore' }); } catch {} });\ntest('does not', () => {});`);
  assert.equal(code, 1, out);
  assert.match(out, /^not ok 1 - asks[\s\S]*A question to GitHub that no test prepared/m);
  assert.match(out, /^ok 2 - does not/m);
});

test('no server is left after a test that fails or hangs', async (t) => {
  // A server that only says it is there and writes down its process.
  const server = "require('node:fs').writeFileSync(process.argv[1], String(process.pid)); console.log('Agent board:'); setInterval(() => {}, 1000);";
  const start = (name) => `await startServer({ args: ['-e', ${JSON.stringify(server)}, dir + '/${name}'], cwd: dir });`;
  const alive = (pid) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  // The second test looks, so the server of the first is gone while the run goes on.
  const { code, out, dir } = await inATestRun(t, `test('fails', async () => { ${start('one')} assert.fail('invented'); });\ntest('looks', async () => { await new Promise((r) => setTimeout(r, 500)); assert.throws(() => process.kill(Number(require_(dir + '/one')), 0)); });\ntest('hangs', async () => { ${start('two')} await new Promise(() => setInterval(() => {}, 1000)); });\nfunction require_(f) { return execFileSync('cat', [f]).toString(); }`);
  assert.equal(code, 1, out);
  assert.match(out, /^ok 2 - looks/m);
  for (const name of ['one', 'two']) {
    const pid = Number(await readFile(join(dir, name), 'utf8'));
    await sleep(200);
    const left = alive(pid);
    if (left) process.kill(pid);
    assert.ok(!left, `the server of the test that ${name === 'one' ? 'failed' : 'hung'} is still there`);
  }
});
