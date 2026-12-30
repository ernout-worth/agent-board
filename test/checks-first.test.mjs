// A pull request comes to you when its checks are done, not before (AB-275). Everything here is invented.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { board as boardOnFake, click } from './board-on-fake.mjs';
import { issue, pull } from './demo.mjs';
import { fakeGitHub, pull as onGitHub, status } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

globalThis.document = { getElementById: () => ({ addEventListener() {}, classList: { toggle() {} } }), activeElement: null };
globalThis.location = { hash: '' };
globalThis.localStorage = { getItem: () => null, setItem() {} };

const { buildBoard, checksWaitOf, rememberChecks } = await import('../src/board.mjs');
const { createMemory } = await import('../src/github-memory.mjs');
const { readRuns, takeTurn } = await import('../src/test-runs.mjs');
const { autoMergeBlocks, mergeBlocks } = await import('../src/actions.mjs');
const { applyAutoFix } = await import('../src/auto-fix.mjs');
const { holdWaits } = await import('../src/waits.mjs');
const { turnOf } = await import('../src/turns.mjs');
const { statusText } = await import('../src/team.mjs');
const { overviewOf } = await import('../src/overview.mjs');
const { checksWaitText, laterOf, waitingOf, waitingReviewHtml, waitsLater } = await import('../public/decision.js');
const { boardViewHtml, needsOf } = await import('../public/board-view.js');
const { homeHtml } = await import('../public/home.js');
const { countOf } = await import('../public/overview.js');
const { ticketHtml } = await import('../public/ticket.js');
const { state } = await import('../public/shared.js');

const NOW = Date.parse('2026-03-02T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ago = (ms) => new Date(NOW - ms).toISOString();
/** The time of day as the board writes it, wherever the test runs. */
const clock = (iso) => new Date(iso).toTimeString().slice(0, 5);
/** The day before it, where that was yesterday. */
const DAY = '(?:\\d+ \\w+ )?';
const SHA = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const passed = { name: 'test', source: '/', startedAt: ago(2 * HOUR), since: ago(2 * HOUR), result: 'SUCCESS', url: null };
const going = (since) => ({ ...passed, startedAt: since, since, result: 'IN_PROGRESS' });
/** A test run on this computer, as `readRuns` gives it. `clean`: the folder held nothing but this commit. */
const run = (over) => ({ ticket: 'AB-1', commit: SHA, clean: true, light: false, state: 'goes', askedAt: ago(30 * MINUTE), since: ago(20 * MINUTE), name: 'x.json', project: 'demo', ...over });
const ended = (at, over) => run({ state: 'ended', code: 0, endedAt: at, ...over });
const finding = (over) => ({ severity: 'important', kind: 'bug', title: 'It counts double', plain: 'Twice.', status: 'open', ...over });
const question = finding({ severity: 'question', title: 'Which of the two?', options: [{ text: 'This', asks: 'nothing' }, { text: 'That', asks: 'fix' }] });

/** AB-1 in PR 51, reviewed on its newest commit; AB-2 in PR 40, merged, with `others` as its checks. With `waits`, advice to wait, PR 40 is still open. */
function build({ checks = [], others = [passed], testRuns = [], findings = [], pr = {}, answers = [], waits = null } = {}) {
  const board = buildBoard({
    repo: 'example/demo', sessions: [], now: NOW, testRuns,
    issues: [issue(1, 'AB-1 · Thing 1', { body: '**Sensitive:** no' }), issue(2, 'AB-2 · Thing 2', { state: waits ? 'OPEN' : 'CLOSED' })],
    prs: [pull(51, 'AB-1 · Thing 1', { closes: [1], headSha: SHA, committedAt: ago(10 * MINUTE), checks, ...pr }), pull(40, 'AB-2 · Thing 2', { closes: [2], ...(!waits && { state: 'MERGED', mergedAt: ago(5 * HOUR) }), headSha: OLD, committedAt: ago(6 * HOUR), checks: others })],
    reports: { 51: { pr: 51, headSha: SHA, model: 'claude-opus-5-6', createdAt: ago(5 * MINUTE), summary: 'S', wouldMerge: true, findings } },
    reviewAnswers: { 51: answers },
  });
  if (waits) holdWaits(board.cards, waits);
  return { id: 'demo', name: 'Demo', repo: 'example/demo', ...board, briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [], notices: [], docs: [], releases: null, steps: null, specQuestions: 0 };
}
const card = (d) => d.cards.find((c) => c.number === 1);
const HEADING = 'Waits for its checks, not asked of the user yet';
/** The lines of `status` under one heading. */
const under = (text, heading) => text.split(/^## /m).find((part) => part.startsWith(heading)) ?? '';

/** The ticket is asked, or not, and Home, Overview, Board, `status` and the turn all say the same. */
async function says(d, asked, words, name) {
  const c = card(d);
  assert.equal(c.column, 'review', `${name}: the column stays`);
  assert.equal(waitsLater(c), !asked, `${name}: quiet`);
  const n = asked ? 1 : 0;
  assert.equal(waitingOf(d).length, n, `${name}: Home`);
  assert.equal(needsOf(d).length, n, `${name}: Board`);
  assert.equal(countOf((await overviewOf([{ id: 'demo', name: 'Demo' }], async () => d)).projects[0]), n, `${name}: Overview`);
  assert.equal(turnOf(c), asked ? 'you' : null, `${name}: turn`);
  const status = statusText({ name: 'Demo', cards: d.cards, columns: d.columns, now: NOW });
  assert.equal(/AB-1/.test(under(status, 'Waiting for the user')), asked, `${name}: status asks`);
  assert.equal(/AB-1/.test(under(status, HEADING)), !asked, `${name}: status waits`);
  // It is not "better merged later": that line on Home is about advice.
  assert.equal(laterOf(d).length, 0, `${name}: no advice`);
  if (words === null) return assert.equal(checksWaitText(c), '', `${name}: no words`);
  const text = checksWaitText(c);
  assert.match(text, words, name);
  assert.ok(under(status, asked ? 'Waiting for the user' : HEADING).includes(text), `${name}: status says it`);
  if (asked) assert.ok(waitingReviewHtml(c, '#x', { buttons: false }).includes(text), `${name}: in the row on Overview`);
  const r = { project: 'demo', view: 'board' };
  state.data = d;
  c.mergeBlocks = mergeBlocks(c.pr, c.report, c.fix, c.checksWait);
  assert.ok(!c.mergeBlocks.length || c.mergeBlocks.includes(text), `${name}: at the button`);
  assert.ok(boardViewHtml(d, r, { folds: { 'board/cards': true } }).includes(text), `${name}: on the card`);
  assert.ok(ticketHtml(c, d, r).includes(text), `${name}: in the panel`);
  if (!asked) assert.doesNotMatch(homeHtml(d, { project: 'demo', view: 'home' }), /Thing 1/, `${name}: not on Home`);
}

test('checks that run, or have not reported while this project gets them, are waited for', async () => {
  const since = ago(8 * MINUTE);
  await says(build({ checks: [going(since)] }), false, new RegExp(`^The checks are still running, since ${DAY}${clock(since)}`), 'running');
  await says(build(), false, /^The checks on the newest commit have not reported yet/, 'on another pull request');
  await says(build({ others: [], pr: { hadChecks: true } }), false, /^The checks on the newest commit have not reported yet/, 'on an earlier commit');
});

test('a project that never gets checks, a check that passed and one that fails work as before', async () => {
  await says(build({ others: [] }), true, null, 'never any');
  await says(build({ checks: [passed] }), true, null, 'passed');
  await says(build({ checks: [passed], testRuns: [run()] }), true, null, 'passed, while a run goes on here');
  const failed = card(build({ checks: [{ ...passed, result: 'FAILURE' }, going(ago(MINUTE))] }));
  assert.equal(checksWaitText(failed), '');
  assert.equal(waitsLater(failed), false);
  await says(build({ checks: [{ ...passed, result: 'FAILURE' }], testRuns: [run()] }), true, null, 'failed, while a run goes on here');
  assert.deepEqual(mergeBlocks(card(build({ others: [] })).pr, card(build({ others: [] })).report), ['No checks ran on this PR.']);
});

test('a queued check without a start counts from the newest commit', async () => {
  const queued = { ...passed, startedAt: null, since: null, result: 'QUEUED' };
  await says(build({ checks: [queued] }), false, /^The checks are still running/, 'queued');
  await says(build({ checks: [queued], pr: { committedAt: ago(3 * HOUR) } }), true, /3 hours/, 'queued for three hours');
});

test('it comes to you after an hour of nothing and after three hours of running, and says how long', async () => {
  const at = (committedAt) => build({ pr: { committedAt } });
  await says(at(ago(HOUR - 1000)), false, /not reported yet/, 'just before an hour');
  await says(at(ago(HOUR)), true, /1 hour/, 'an hour');
  await says(at('not a time'), true, /can.t tell since when/, 'a commit time that can’t be read');
  await says(at(ago(-HOUR)), true, /can.t tell since when/, 'a commit time still to come');
  await says(at(undefined), true, /can.t tell since when/, 'no commit time');

  await says(build({ checks: [going(ago(3 * HOUR - 1000))] }), false, /still running/, 'just before three hours');
  await says(build({ checks: [going(ago(3 * HOUR))] }), true, /3 hours/, 'three hours');
  await says(build({ checks: [going('not a time')] }), true, /can.t tell since when/, 'a start that can’t be read');
  // The oldest that still goes on counts, not one that is done.
  await says(build({ checks: [going(ago(MINUTE)), { ...going(ago(4 * HOUR)), name: 'lint' }] }), true, /4 hours/, 'the oldest');
  await says(build({ checks: [going(ago(MINUTE)), { ...passed, name: 'lint', since: ago(9 * HOUR), startedAt: ago(9 * HOUR) }] }), false, /still running/, 'one that is done');
});

test('a run on this computer counts for the commit it is of', async () => {
  const waits = run({ state: 'waits', since: undefined });
  await says(build({ testRuns: [waits] }), false, /^The tests wait for their turn on this computer/, 'waits');
  await says(build({ testRuns: [{ ...waits, askedAt: ago(9 * HOUR) }], pr: { committedAt: ago(9 * HOUR) } }), false, /wait for their turn/, 'waits without a limit');
  await says(build({ testRuns: [run()], pr: { committedAt: ago(2 * HOUR) } }), false, new RegExp(`^The tests run on this computer since ${DAY}${clock(ago(20 * MINUTE))}`), 'goes on');
  await says(build({ testRuns: [run()], others: [] }), false, /^The tests run on this computer/, 'goes on in a project without checks');
  await says(build({ testRuns: [run({ since: ago(3 * HOUR - 1000) })] }), false, /tests run on this computer/, 'just before three hours');
  await says(build({ testRuns: [run({ since: ago(3 * HOUR) })] }), true, /3 hours/, 'three hours');
  await says(build({ testRuns: [run({ since: 'not a time' })] }), true, /can.t tell since when/, 'a start that can’t be read');
  // One that goes on says more than one that waits or ended before it.
  await says(build({ testRuns: [ended(ago(40 * MINUTE)), run(), waits] }), false, /^The tests run on this computer/, 'the one that goes on');
});

test('a run that is over: a check can come for five minutes, then the board says that none did, and asks after an hour', async () => {
  const committed = { pr: { committedAt: ago(5 * HOUR) } };
  const after = (ms, over) => build({ ...committed, testRuns: [ended(ago(ms), over)] });
  await says(after(5 * MINUTE - 1000), false, /have not reported yet/, 'just ended');
  await says(after(5 * MINUTE), false, new RegExp(`ended at ${DAY}${clock(ago(5 * MINUTE))}.*no check`), 'five minutes');
  await says(after(HOUR - 1000), false, /ended at .*no check/, 'just before an hour');
  await says(after(HOUR), true, /1 hour/, 'an hour');
  await says(after(10 * MINUTE, { endedAt: 'not a time' }), true, /can.t tell since when/, 'an end that can’t be read');
  await says(after(10 * MINUTE, { state: 'cut', signal: 'SIGTERM', since: ago(4 * HOUR) }), false, /^The tests on this computer were cut off/, 'cut off');
  // What ends it is nowhere written down when the program is just gone: then its start counts.
  await says(build({ ...committed, testRuns: [run({ state: 'cut' })] }), false, /were cut off/, 'cut off without an end');
  // The next run in the queue writes an end on it, hours later: that may not start the hour again.
  await says(after(MINUTE, { state: 'cut', since: ago(4 * HOUR) }), true, /cut off.*4 hours/, 'cut off, and its end written by another run');
  await says(build({ checks: [passed], testRuns: [ended(ago(10 * MINUTE))] }), true, null, 'with a check after it');
  // Of more than one the newest counts, in whichever order they were read; one that can't be read is as good as over.
  const [older, newer, unread] = [ended(ago(4 * HOUR)), ended(ago(10 * MINUTE)), ended('not a time')];
  for (const testRuns of [[older, newer], [newer, older]]) await says(build({ ...committed, testRuns }), false, new RegExp(`ended at ${DAY}${clock(newer.endedAt)}`), 'the newest of two');
  for (const testRuns of [[unread, newer], [newer, unread]]) await says(build({ ...committed, testRuns }), true, /can.t tell since when/, 'one of two can’t be read');
  // Without checks nothing can come: as before.
  await says(build({ others: [], testRuns: [ended(ago(MINUTE))] }), true, null, 'ended in a project without checks');
});

test('a run of another commit, or of a folder with changes of its own, says nothing about this one', async () => {
  for (const [name, over] of [['older commit', { commit: OLD }], ['no commit', { commit: null }], ['changes in the folder', { clean: false }], ['not known whether there were', { clean: undefined }]]) {
    await says(build({ testRuns: [run(over)] }), false, /^The checks on the newest commit have not reported yet/, name);
    await says(build({ testRuns: [run(over)], pr: { committedAt: ago(HOUR) } }), true, /1 hour/, `${name}, after an hour`);
    await says(build({ testRuns: [run(over)], others: [] }), true, null, `${name}, without checks`);
  }
});

test('checks at GitHub and a run here give one line', async () => {
  const since = ago(8 * MINUTE);
  const d = build({ checks: [going(since)], testRuns: [run()] });
  // The oldest of the two that goes on.
  await says(d, false, new RegExp(`^The checks are still running, since ${DAY}${clock(ago(20 * MINUTE))}`), 'both');
  assert.doesNotMatch(checksWaitText(card(d)), /this computer/);
  await says(build({ checks: [going(since)], testRuns: [run({ since: ago(3 * HOUR) })] }), true, /3 hours/, 'the run here is over its time');
  await says(build({ checks: [going(ago(3 * HOUR))], testRuns: [run({ state: 'waits' })] }), true, /3 hours/, 'one that waits here holds no check that hangs');
});

test('an open important finding, an open question and a conflict are asked at once', async () => {
  const running = { checks: [going(ago(MINUTE))] };
  await says(build({ ...running, findings: [finding()] }), true, /still running/, 'important');
  await says(build({ ...running, findings: [question] }), true, /still running/, 'question');
  // With a conflict GitHub often runs no checks at all, and the fix can be asked now.
  await says(build({ ...running, pr: { mergeable: 'CONFLICTING' } }), true, /still running/, 'conflict');
  await says(build({ pr: { mergeable: 'CONFLICTING' } }), true, /not reported yet/, 'conflict, no checks yet');
  await says(build({ ...running, pr: { mergeable: 'UNKNOWN' } }), false, /still running/, 'not known whether it conflicts');
  await says(build({ ...running, findings: [finding({ severity: 'minor' })] }), false, /still running/, 'minor');
  await says(build({ ...running, findings: [finding({ status: 'resolved' })] }), false, /still running/, 'solved');
  await says(build({ ...running, findings: [question], answers: [{ question: question.title, choice: 'This', asks: 'nothing' }] }), false, /still running/, 'answered');
});

test('advice to wait comes first: a pull request whose checks run too stands under one heading', () => {
  const d = build({ checks: [going(ago(MINUTE))], waits: { 51: { ticket: 'AB-2', on: 40, reason: 'Both change the list.' } } });
  const c = card(d);
  assert.match(checksWaitText(c), /still running/);
  assert.equal(c.turn.line, 'better merged after AB-2');
  const status = statusText({ name: 'Demo', cards: d.cards, columns: d.columns, now: NOW });
  assert.match(under(status, 'Advised to wait, not asked of the user yet'), /AB-1/);
  assert.equal(under(status, HEADING), '');
  assert.equal(laterOf(d).length, 1);
});

test('the ten newest other pull requests say whether a project gets checks', () => {
  const pr = { number: 51, state: 'OPEN', headSha: SHA, committedAt: ago(MINUTE), checks: [] };
  // The oldest one had checks, `n` newer ones had none.
  const prs = (n) => [pr, { number: 1, checks: [passed] }, ...Array.from({ length: n }, (_, i) => ({ number: i + 2, checks: [] }))];
  assert.match(checksWaitOf(pr, { prs: prs(9), now: NOW }).text, /not reported yet/);
  assert.equal(checksWaitOf(pr, { prs: prs(10), now: NOW }), null);
});

test('the button, auto-merge and auto-fix answer as before in every case', () => {
  const checks = { running: [going(ago(MINUTE))], none: [], pass: [passed] };
  const holds = { running: ['checks-running'], none: ['no-checks'], pass: [] };
  const runs = [[], [run()], [run({ state: 'waits' })], [ended(ago(MINUTE))], [ended(ago(10 * MINUTE))], [run({ state: 'cut' })], [run({ commit: OLD })]];
  for (const [name, list] of Object.entries(checks)) {
    for (const testRuns of runs) {
      for (const others of [[], [passed]]) {
        const c = card(build({ checks: list, testRuns, others }));
        const where = `${name}, ${testRuns[0]?.state ?? 'no run'}`;
        assert.equal(mergeBlocks(c.pr, c.report, c.fix).length, holds[name].length, `${where}: button`);
        const ids = (x) => autoMergeBlocks(x, { now: NOW }).map((b) => b.id);
        assert.deepEqual(ids(c).filter((id) => /check/.test(id)), holds[name], `${where}: auto-merge`);
        assert.deepEqual(ids(c), ids({ ...c, checksWait: undefined }), `${where}: auto-merge without it`);
        // With something to fix, so that there is something for auto-fix to send.
        const broken = card(build({ checks: list, testRuns, others, findings: [finding({ advice: { do: 'now' } })] }));
        const sent = (x) => [...applyAutoFix([structuredClone(x)], { on: true, code: 'AB', now: NOW }).keys()];
        assert.deepEqual([sent(c), sent(broken)], [[], [51]], `${where}: auto-fix`);
      }
    }
  }
});

test('only an open pull request in Your review waits for its checks', () => {
  for (const pr of [{ state: 'MERGED', mergedAt: ago(MINUTE) }, { state: 'CLOSED' }]) assert.equal(checksWaitText(card(build({ pr }))), '');
  assert.equal(checksWaitText(card(build({ pr: { headSha: OLD } }))), '', 'not reviewed yet');
});

const temp = async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'checks-first-'));
  t.after(() => removeTempDir(dir));
  return dir;
};

test('a run writes down which commit it tests, and whether the folder holds nothing else, again when it begins', async (t) => {
  const [root, cwd] = [await temp(t), await temp(t)];
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Invented', '-c', 'user.email=invented@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: join(root, 'no-config') } }).trim();
  git('init', '-q');
  await writeFile(join(cwd, 'a.txt'), 'one');
  git('add', '.');
  git('commit', '-q', '-m', 'invented');
  const first = git('rev-parse', 'HEAD');
  /** One run: `asked` happens once it waits, before its turn. Gives what was written down while it waited and at its end. */
  const go = async (ticket, asked = async () => {}) => {
    const waited = [];
    const { saveJson } = await import('../src/store.mjs');
    const save = async (file, record) => {
      await saveJson(file, record);
      if (record.state === 'waits' && !waited.length) {
        waited.push({ commit: record.commit, clean: record.clean });
        await asked();
      }
    };
    assert.equal(await takeTurn({ root, project: { id: 'p', name: 'Invented' }, ticket, command: [process.execPath, '-e', ''], cwd, say: () => {}, stdio: 'ignore', signals: new EventEmitter(), deps: { loadNow: () => 0, freeNow: async () => null, save } }), 0);
    const { commit, clean } = (await readRuns(root, 'p')).runs.find((r) => r.ticket === ticket);
    return [waited[0], { commit, clean }];
  };
  assert.deepEqual(await go('A-1'), [{ commit: first, clean: true }, { commit: first, clean: true }]);
  // Changed while it waited, and not in a commit.
  assert.deepEqual(await go('A-2', () => writeFile(join(cwd, 'a.txt'), 'two')), [{ commit: first, clean: true }, { commit: first, clean: false }]);
  // In a commit while it waited, that nobody pushed.
  const made = await go('A-3', async () => git('commit', '-q', '-am', 'invented too'));
  assert.deepEqual(made, [{ commit: first, clean: false }, { commit: git('rev-parse', 'HEAD'), clean: true }]);
  assert.notEqual(made[1].commit, first);
  // A new file changes what is tested too.
  assert.equal((await go('A-4', () => writeFile(join(cwd, 'b.txt'), 'new')))[1].clean, false);
  // No repository: nothing to go by.
  assert.equal((await readRuns(root, 'p')).runs.every((r) => typeof r.clean === 'boolean'), true);
});

test('GitHub is asked for the time of the newest commit and of a commit status, and the board remembers that an earlier commit had checks', async (t) => {
  const at = '2026-03-01T10:00:00Z';
  const commits = (nodes) => ({ nodes: [{ commit: { committedDate: at, statusCheckRollup: nodes.length ? { contexts: { pageInfo: { hasNextPage: false }, nodes } } : null } }] });
  const first = onGitHub(5, { commits: commits([status('tests', 'PENDING', { at })]) });
  const fake = await fakeGitHub({ prs: [first] });
  const path = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = path;
    await removeTempDir(fake.bin);
  });
  const root = await temp(t);
  const project = { id: 'p', name: 'Invented', repo: 'o/r' };
  const memory = createMemory({ root });
  const pr = async (from = memory, more) => (await from.read(project, more)).prs[0];
  const one = await pr();
  assert.deepEqual([one.committedAt, one.checks[0].since, one.hadChecks], [at, at, undefined]);
  // The stand-in gives the time also when nobody asks for it, so the question itself is looked at.
  assert.ok((await fake.calls()).some((c) => /commits\(last:1\)\{nodes\{commit\{committedDate /.test(c.a.join(' '))));

  await fake.set({ prs: [{ ...first, headRefOid: 'f'.repeat(40), commits: commits([]) }] });
  assert.deepEqual([(await pr()).hadChecks, (await pr()).checks.length], [true, 0]);
  // Also when everything is read again, and after a restart.
  assert.equal((await pr(memory, { refresh: true })).hadChecks, true);
  assert.equal((await pr(createMemory({ root }))).hadChecks, true);
  assert.equal((await pr(createMemory())).hadChecks, undefined);
  // The number says nothing in another repository.
  const moved = createMemory();
  await fake.set({ prs: [first] });
  await pr(moved);
  await fake.set({ prs: [{ ...first, headRefOid: 'f'.repeat(40), commits: commits([]) }] });
  assert.equal((await moved.read({ ...project, repo: 'o/other' })).prs[0].hadChecks, undefined);
  assert.deepEqual(rememberChecks([{ number: 5, state: 'MERGED' }, { number: 6, state: 'OPEN' }], [{ number: 5, hadChecks: true }]), [{ number: 5, state: 'MERGED' }, { number: 6, state: 'OPEN' }]);
});

test('the board and `status` read the runs of this computer, and say the same', async (t) => {
  const now = new Date().toISOString();
  const head = '5'.repeat(40);
  const { dir, env, get } = await boardOnFake(t, { start: { prs: [onGitHub(5, { headRefOid: head, updatedAt: now, commits: { nodes: [{ commit: { committedDate: now, statusCheckRollup: null } }] } })] } });
  await mkdir(join(dir, 'data', 'p', 'reviews'), { recursive: true });
  await writeFile(join(dir, 'data', 'p', 'reviews', '5.json'), JSON.stringify({ pr: 5, headSha: head, model: 'm', createdAt: now, summary: 'S', wouldMerge: true, findings: [] }));
  await mkdir(join(dir, 'data', 'p', 'test-runs'), { recursive: true });
  const write = (over) => writeFile(join(dir, 'data', 'p', 'test-runs', 'a.json'), JSON.stringify({ ticket: 'A-1', commit: head, clean: true, light: false, state: 'goes', askedAt: now, since: now, pid: process.pid, ...over }));
  await write();
  const shown = async () => (await get()).cards.find((c) => c.pr?.number === 5);
  const c = await shown();
  assert.match(checksWaitText(c), /^The tests run on this computer since \d\d:\d\d\.$/);
  assert.deepEqual([waitsLater(c), c.turn.who, c.mergeBlocks], [true, null, [checksWaitText(c)]]);
  const said = under((await promisify(execFile)(process.execPath, ['team.mjs', 'status', 'p'], { cwd: dir, env })).stdout, HEADING);
  assert.ok(said.includes(checksWaitText(c)), said);
  await write({ clean: false });
  assert.equal(waitsLater(await shown()), false);
  // One that can't be read is named, and stops nothing.
  await writeFile(join(dir, 'data', 'p', 'test-runs', 'b.json'), 'no json');
  const { cards, notices } = await get();
  assert.ok(cards.length && notices.some((n) => n.includes('data/p/test-runs/b.json')), notices.join(' '));
});

test('after a new commit in a project with one pull request, a click, the page and `status` all know that checks come', async (t) => {
  const now = new Date().toISOString();
  const [first, second] = ['5'.repeat(40), '6'.repeat(40)];
  const on = (head, nodes) => ({ prs: [onGitHub(5, { headRefOid: head, updatedAt: now, commits: { nodes: [{ commit: { committedDate: now, statusCheckRollup: nodes && { contexts: { pageInfo: { hasNextPage: false }, nodes } } } }] } })] });
  const { fake, dir, env, get, post } = await boardOnFake(t, { start: on(first, [status('tests', 'SUCCESS', { at: now })]) });
  assert.equal((await get()).cards.find((c) => c.pr?.number === 5).pr.checksState, 'pass');
  await mkdir(join(dir, 'data', 'p', 'reviews'), { recursive: true });
  await writeFile(join(dir, 'data', 'p', 'reviews', '5.json'), JSON.stringify({ pr: 5, headSha: second, model: 'm', createdAt: now, summary: 'S', wouldMerge: true, findings: [] }));
  await fake.set(on(second, null));
  const words = 'The checks on the newest commit have not reported yet.';
  const shown = async () => (await get()).cards.find((c) => c.pr?.number === 5);
  // The click reads this pull request again, and is refused in the words of the page.
  const refused = await post('prs/5/merge', { ...click(await shown()), headSha: second });
  assert.ok(refused.status !== 200 && refused.text.includes(words), refused.text);
  const c = await shown();
  assert.deepEqual([c.pr.headSha, checksWaitText(c), waitsLater(c)], [second, words, true]);
  const said = (await promisify(execFile)(process.execPath, ['team.mjs', 'status', 'p'], { cwd: dir, env })).stdout;
  assert.ok(under(said, HEADING).includes(words), said);
  assert.doesNotMatch(under(said, 'Waiting for the user'), /#5|pull\/5/);
});
