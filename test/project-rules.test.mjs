// The page and `status` go by the same rules, put on the board in one place (AB-283). Every project here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { closing, finding, posix, ready, report, run, running, SHA, takenBy, until } from './auto-merge-board.mjs';
import { board as server, later } from './board-on-fake.mjs';
import { issue, pull } from './demo.mjs';
import { checkRun, issue as anyIssue } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

globalThis.document = { getElementById: () => ({ addEventListener() {}, classList: { toggle() {} } }), activeElement: null };
globalThis.location = { hash: '' };
globalThis.localStorage = { getItem: () => null, setItem() {} };

const { HELD } = await import('../src/auto-fix.mjs');
const { readSwitches, RECORD } = await import('../src/auto.mjs');
const { ownRecord } = await import('../src/own-record.mjs');
const { readPause } = await import('../src/pause.mjs');
const { applyRules, buildWithReports, readLocal, readRemembered, withLastMerge } = await import('../src/project.mjs');
const { overviewHtml } = await import('../public/overview.js');

const passed = { name: 'test', source: 'Tests', result: 'SUCCESS', startedAt: later(), since: later(), url: null };
const main = (result) => ({ name: 'trunk', at: later(), last: later(), checks: [{ ...passed, result }], usual: [{ name: 'test', source: 'Tests' }], complete: true, came: true });
const DEPLOY = { doc: { text: 'Invented.' }, environments: [{ name: 'test', path: 'src/' }] };
const switches = (fix, merge) => ({ fix: { on: fix, changedAt: later() }, merge: { on: merge, changedAt: later() } });
const PAUSED = { paused: true, changedAt: later() };
const advice = (pr, on) => ({ pr, on, ticket: `T-${on - 4}`, reason: 'Invented.', at: later() });
const attempt = (more = {}) => ({ pr: 6, n: 1, of: 2, headSha: SHA(6), requestedAt: later(), minorOnly: false, request: { findings: [{ title: 'Asked' }], answers: [] }, ...more });
const goesBack = { 'reviews/6.json': report(6, { wouldMerge: false, findings: [finding('important', 'now')] }) };

/**
 * An invented project on this computer, with PR 5 that may merge by itself and PR 6, and what the rules make of it: `files` go in its
 * folder, `gh` over what was read of GitHub, and `given` over what the function gets, or a function that makes that of `root` and `project`; undefined is left out. Gives what the function gave, and the cards by pull request.
 */
async function rules(t, { files = {}, gh: more = {}, given = {} } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'project-rules-')));
  t.after(() => removeTempDir(root));
  const before = process.env.AGENT_BOARD_SESSIONS;
  process.env.AGENT_BOARD_SESSIONS = join(root, 'sessions');
  t.after(() => { if (before === undefined) delete process.env.AGENT_BOARD_SESSIONS; else process.env.AGENT_BOARD_SESSIONS = before; });
  const all = { 'auto-merge/switch.json': switches(true, true), 'reviews/5.json': report(5), 'reviews/6.json': report(6), ...files };
  for (const [name, value] of Object.entries(all)) {
    const file = join(root, 'data', 'p', name);
    await mkdir(dirname(file), { recursive: true });
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    await writeFile(file, text);
    // Switches the board saved itself: with its own record of them.
    if (name === 'auto-merge/switch.json') await ownRecord(root).keep('p', RECORD, text);
  }
  await mkdir(join(root, 'sessions'));
  // The board took each report from the folder of its reviewer. One that is no report stays as it was given.
  for (const n of [5, 6]) if (typeof all[`reviews/${n}.json`] !== 'string') await takenBy(root, `r${n}`, `Review of PR #${n}`, all[`reviews/${n}.json`], 1);
  const project = { id: 'p', name: 'Invented', code: 'P1AB', repo: 'example/p' };
  const gh = {
    issues: [issue(10, 'Epic', { subIssues: [1, 2].map((n) => ({ repo: 'example/p', number: n })) }), ...[1, 2].map((n) => issue(n, `T-${n} · Thing ${n}`, { body: '**Sensitive:** no' }))],
    prs: [5, 6].map((n) => pull(n, `T-${n - 4} · Thing ${n - 4}`, { closes: [n - 4], headSha: SHA(n), files: ['src/a.js'], checks: [passed] })),
    viewer: 'demo-owner', main: main('SUCCESS'), external: {}, map: null, releases: null, releasesUnread: null, ...more,
  };
  const local = await readLocal(project, root);
  const remembered = await readRemembered(root, 'p', gh.issues);
  const board = await buildWithReports({ project, root, gh, local, memory: remembered.tickets, take: false });
  const facts = { project, root, board, local, remembered, auto: await readSwitches(root, 'p'), pause: await readPause(root, 'p'), blocked: !local.found, releases: gh.releases, releasesUnread: gh.releasesUnread, main: withLastMerge(gh.main, gh.prs), ...(typeof given === 'function' ? await given({ root, project }) : given) };
  const gave = await applyRules(Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined)));
  return { gave, of: (n) => board.cards.find((c) => c.pr?.number === n), why: (n = 5) => board.cards.find((c) => c.pr?.number === n).autoMerge?.blocks.map((b) => b.id) };
}

test('a change to the files that decide about merging is held in the board’s own project, also through a link to its folder', async (t) => {
  const gh = { prs: [5, 6].map((n) => pull(n, `T-${n - 4} · Thing ${n - 4}`, { closes: [n - 4], headSha: SHA(n), files: ['src/auto.mjs'], checks: [passed] })) };
  const folders = {
    'its own folder': [(root) => root, true],
    'a link to it': [async (root) => { await symlink(root, join(root, 'link'), 'junction'); return join(root, 'link'); }, true],
    'another folder': [(root) => join(root, 'data'), false],
    'a folder that is gone': [(root) => join(root, 'gone'), true],
  };
  for (const [where, [folder, held]] of Object.entries(folders)) {
    const given = async ({ root, project }) => ({ project: { ...project, dir: await folder(root) } });
    assert.equal((await rules(t, { gh, given })).why(5).includes('rules'), held, where);
  }
});

test('settings that can’t be read count as a security specialist: a sensitive ticket waits for that report', async (t) => {
  const issues = [...[1, 2].map((n) => issue(n, `T-${n} · Thing ${n}`, { body: '**Sensitive:** yes, sign-in' }))];
  // The widest position, which only the demo has so far.
  const given = (settings) => async ({ root }) => {
    if (settings) {
      await mkdir(join(root, 'team'));
      await writeFile(join(root, 'team', 'settings.json'), settings);
    }
    const auto = await readSwitches(root, 'p');
    return { auto: { ...auto, merge: { ...auto.merge, on: true, all: true }, notLive: new Date().toISOString() } };
  };
  for (const [settings, held] of [[null, true], ['{', true], ['{}', false]]) {
    assert.equal((await rules(t, { gh: { issues }, given: given(settings) })).why(5).includes('security-report'), held, String(settings));
  }
});

test('on the widest position the rules look themselves whether the project is live (AB-259)', async (t) => {
  const issues = [...[1, 2].map((n) => issue(n, `T-${n} · Thing ${n}`, { body: '**Sensitive:** yes, sign-in' }))];
  const NOT_LIVE = { notLive: '2026-01-01T00:00:00.000Z' };
  const why = async (more, releases = null, releasesUnread = null) => {
    const auto = async ({ root }) => {
      await mkdir(join(root, 'team'), { recursive: true });
      await writeFile(join(root, 'team', 'settings.json'), '{}');
      const read = await readSwitches(root, 'p');
      return { auto: { ...read, ...more.auto, merge: { ...read.merge, on: true, all: true, ...more.merge } } };
    };
    return (await rules(t, { gh: { issues, releases, releasesUnread }, given: auto })).why(5);
  };
  const live = { doc: { text: 'x' }, environments: [{ name: 'shop', path: 'deploy', kind: 'production', live: true, rows: [] }], error: null };
  assert.deepEqual(await why({ auto: NOT_LIVE }), []);
  // Not sure, or live by now: as on ordinary tickets, also before the server has put the position back.
  assert.deepEqual(await why({}), ['sensitive']);
  assert.deepEqual(await why({ auto: NOT_LIVE }, live), ['sensitive']);
  assert.deepEqual(await why({ merge: { forLive: true } }, live), []);
  // What can't be read: nothing merges, also once accepted for a live project.
  assert.deepEqual(await why({ auto: NOT_LIVE }, null, 'no'), ['unread']);
  assert.deepEqual(await why({ auto: NOT_LIVE }, { ...live, environments: [{ ...live.environments[0], live: undefined }], error: 'no' }), ['unread']);
  assert.deepEqual(await why({ merge: { forLive: true } }, { ...live, error: 'no' }), ['unread']);
});

test('the rules know which tickets are closed: an advice for a split up ticket ends with its epic', async (t) => {
  const files = { 'waits/5.json': { pr: 5, issue: 11, ticket: 'T-11', reason: 'x', at: '2026-01-01T00:00:00Z' } };
  for (const [state, held] of [['OPEN', ['advised']], ['CLOSED', []]]) {
    const issues = [...[1, 2].map((n) => issue(n, `T-${n} · Thing ${n}`, { body: '**Sensitive:** no' })), issue(11, 'T-11 · Split up', { labels: ['epic'], state })];
    assert.deepEqual((await rules(t, { files, gh: { issues } })).why(5), held, state);
  }
});

test('each fact of a project on this computer reaches the rules, with its own reason', async (t) => {
  const plain = await rules(t);
  assert.deepEqual([plain.why(5), plain.why(6), plain.of(5).autoMerge.on], [[], [], true]);
  const cases = {
    paused: { files: { 'auto-merge/pause.json': PAUSED } },
    environment: { gh: { releases: DEPLOY } },
    'main-fails': { gh: { main: main('FAILURE') } },
    sensitive: { files: { 'auto-merge/sensitive.json': [1] } },
    large: { files: { 'auto-merge/sensitive.json': { 1: { large: '' } } } },
  };
  for (const [id, more] of Object.entries(cases)) assert.deepEqual((await rules(t, more)).why(), [id], id);
  const unread = [
    { files: { 'waits/6.json': '{ half' } }, { files: { [`auto-merge/5-${SHA(5)}.json`]: '{ half' } }, { files: { 'auto-merge/fix-5-1.json': '{ half' } },
    { files: { 'auto-merge/sensitive.json': '{ half' } }, { gh: { releasesUnread: 'Invented.' } }, { given: { blocked: true } },
  ];
  for (const more of unread) assert.deepEqual((await rules(t, more)).why(), ['unread'], JSON.stringify(more));
  assert.equal((await rules(t, { gh: { main: main('FAILURE') } })).of(5).mainFails, 'A check on trunk fails.');
});

test('advice to wait counts, and advice that goes round is handed back and holds both', async (t) => {
  const one = await rules(t, { files: { 'waits/5.json': advice(5, 6) } });
  assert.deepEqual([one.of(5).advisedWait.reason, one.why(5), one.why(6), one.gave.circles], ['Invented.', ['advised'], [], []]);
  const round = await rules(t, { files: { 'waits/5.json': advice(5, 6), 'waits/6.json': advice(6, 5) } });
  assert.deepEqual([round.why(5), round.why(6), round.gave.circles.map((c) => c.prs), round.of(5).advisedWait], [['advised'], ['advised'], [[5, 6]], undefined]);
});

test('what goes back to the coder is decided before what may merge, and each fact can hold it', async (t) => {
  const back = await rules(t, { files: goesBack });
  assert.deepEqual([back.of(6).column, back.of(6).goesBack, [...back.gave.fixing.send.keys()], back.of(6).autoMerge], ['building', true, [6], undefined]);
  const held = {
    paused: { files: { ...goesBack, 'auto-merge/pause.json': PAUSED } },
    unread: { files: goesBack, given: { blocked: true } },
    failed: { files: { ...goesBack, 'auto-fix-stuck.json': { 6: 'failed' } } },
    withdrawn: { files: { ...goesBack, 'auto-merge/fix-6-1.json': attempt({ withdrawn: later() }) } },
  };
  for (const [name, more] of Object.entries(held)) {
    const { of } = await rules(t, more);
    assert.deepEqual([of(6).column, of(6).autoHeld], ['review', HELD[name]], name);
  }
  // Held for a while only: it still goes back first.
  assert.ok((await rules(t, held.failed)).why(6).includes('goes-back'));
  const off = await rules(t, { files: { ...goesBack, 'auto-merge/switch.json': switches(false, false) } });
  assert.deepEqual([off.of(6).column, off.of(6).autoHeld, off.of(6).autoMerge.on], ['review', undefined, false]);
  // A request on disk that is newer than the attempt on this commit: that one was made already, so it isn't made again.
  const asked = { pr: 6, headSha: SHA(9), requestedAt: later(1), status: 'new', by: 'board', findings: [{ title: 'Asked' }], answers: [] };
  assert.equal((await rules(t, { files: { ...goesBack, 'auto-merge/fix-6-1.json': attempt(), 'fixes/6.json': asked } })).gave.fixing.send.size, 0);
});

test('what the board tried by itself is said, and a merge of the board is named', async (t) => {
  const tried = (n, more) => ({ [`auto-merge/${n}-${SHA(n)}.json`]: { pr: n, headSha: SHA(n), at: later(), ...more } });
  assert.deepEqual((await rules(t, { files: tried(5, { result: 'refused', reason: 'Invented.' }) })).why(), ['tried']);
  const issues = [issue(1, 'T-1 · Thing 1', { state: 'CLOSED', stateReason: 'COMPLETED' })];
  const prs = [pull(5, 'T-1 · Thing 1', { closes: [1], headSha: SHA(5), state: 'MERGED', mergedAt: later(9) })];
  assert.equal((await rules(t, { gh: { prs, issues }, files: tried(5, { result: 'merged', doneAt: later(9) }) })).of(5).mergedByBoard, later(9));
});

test('a brief gets the epic that the board found', async (t) => {
  const files = { 'briefs/things.md': '# Things\n\nStatus: approved\n', 'plans/things/plan.md': '# Plan: Things\n', 'plans/things/01-one.md': '# T-1 · Thing 1\n' };
  const { gave } = await rules(t, { files });
  assert.deepEqual(gave.briefs.map((b) => [b.slug, b.epic]), [['things', 10]]);
});

test('a fact that is needed and not given is an error that names it, and never a silent "no"', async (t) => {
  for (const name of ['project', 'root', 'board', 'local', 'auto', 'pause', 'blocked', 'remembered', 'releases', 'releasesUnread', 'main']) await assert.rejects(rules(t, { given: { [name]: undefined } }), new TypeError(`The rules of the board need ${name}.`));
  // The memory the server keeps counts, not only what is on disk.
  assert.deepEqual((await rules(t, { given: { remembered: { tickets: { 1: { sensitive: '' } }, unread: null } } })).why(), ['sensitive']);
  // "Not known" is given as null, and then the board merges nothing.
  assert.deepEqual((await rules(t, { given: { main: null } })).why(), ['main-unread']);
});

test('what only the server knows: old data, a try that failed and a look that could not go on', async (t) => {
  const old = await rules(t, { files: goesBack, given: { old: true } });
  assert.deepEqual([old.of(5).autoMerge.on, old.why(5), old.of(6).column, old.gave.fixing.send.size], [false, ['main-unread'], 'review', 0]);
  // What the server has goes before what is on disk.
  const failed = await rules(t, { files: { ...goesBack, 'auto-fix-stuck.json': {} }, given: { failed: { 6: 'failed' } } });
  assert.equal(failed.of(6).autoHeld, HELD.failed);
  assert.deepEqual((await rules(t, { given: { again: { 5: 'Invented.' } } })).why(), ['again']);
});

test('the demo gives its own lists, and then nothing of them is read from disk', async (t) => {
  const files = { ...goesBack, 'auto-merge/fix-6-1.json': '{ half', [`auto-merge/5-${SHA(5)}.json`]: '{ half', [`own-tickets/6-${SHA(6)}.json`]: '{ half' };
  const own = { 6: [{ pr: 6, headSha: SHA(6), ticket: 9, titles: ['Another'], at: later() }] };
  const { gave, of, why } = await rules(t, { files, given: { invented: { attempts: { 6: [attempt({ withdrawn: later() })] }, ownTickets: own, merges: { merges: { 5: [{ pr: 5, headSha: SHA(5), at: later(), result: 'refused', reason: 'Invented.' }] } } } } });
  assert.deepEqual([of(6).autoHeld, why(5), gave.fixing.ownTickets, gave.fixing.notices, gave.merging.notices], [HELD.withdrawn, ['tried'], own, [], []]);
});

/* ---------- the server and the command, on a copy ---------- */
const READ = "const { readProject } = await import('./src/project.mjs'); const { cards, briefs, adviceRound } = await readProject({ id: 'p', name: 'Invented', code: 'P1AB', repo: 'o/r' }, process.cwd()); console.log(JSON.stringify({ cards, briefs, adviceRound }));";
/** What the rules said of each card, as it comes over the line: the page has it that way too. */
const saidOf = ({ cards, briefs }) => JSON.parse(JSON.stringify({
  briefs: briefs.map((b) => [b.slug, b.epic]),
  cards: cards.map(({ id, column, turn, autoFix, autoHeld, goesBack: back, noLead, advisedWait, autoMerge, mainFails, mergedByBoard }) => ({ id, column, turn, autoFix, autoHeld, back, noLead, advisedWait, autoMerge, mainFails, mergedByBoard })),
}));
const both = async (b) => {
  const page = await b.get();
  const forStatus = JSON.parse((await run(process.execPath, ['--input-type=module', '-e', READ], { cwd: b.dir, env: b.env })).stdout);
  assert.deepEqual(saidOf(forStatus), saidOf(page));
  for (const text of forStatus.adviceRound) assert.ok(page.notices.some((line) => line.includes(text)), text);
  return { page, forStatus, card: (n) => page.cards.find((c) => c.pr?.number === n) };
};

test('`status` and the page give the same reasons for the same project', async (t) => {
  // On pause, so the timer changes nothing between the two readings.
  const start = { ...ready(5, 6, 7, 8), releases: '# Releases\n\n## Environments\n- `test`: invented\n  - path: `src/`\n', main: [{ at: '2026-05-01T10:00:00Z', runs: [checkRun('test', 'FAILURE')] }] };
  start.issues.push(anyIssue(10, { title: 'Epic', subIssues: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } }));
  // PR 6 closes a ticket too that is not on the board: that it was sensitive is only in the memory.
  start.prs[1].closingIssuesReferences = closing(2, 77);
  const files = {
    ...goesBack, 'briefs/things.md': '# Things\n\nStatus: approved\n', 'plans/things/plan.md': '# Plan: Things\n', 'plans/things/01-one.md': '# T-1 · Thing 1\n', 'auto-merge/pause.json': PAUSED, 'auto-merge/sensitive.json': [1, 77], 'waits/7.json': advice(7, 8), 'waits/8.json': advice(8, 7), 'waits/5.json': advice(5, 6),
    'auto-merge/fix-8-1.json': '{ half', [`auto-merge/7-${SHA(7)}.json`]: { pr: 7, headSha: SHA(7), at: later(), result: 'refused', reason: 'Invented.' },
  };
  const b = await running(t, { auto: { fix: true, merge: true }, start, files, refreshSeconds: 600 });
  const { card, forStatus } = await both(b);
  const why = (n) => card(n).autoMerge.blocks.map((x) => x.id);
  for (const id of ['paused', 'environment', 'main-fails', 'sensitive', 'advised']) assert.ok(why(5).includes(id), `${id}: ${why(5)}`);
  assert.ok(why(6).includes('sensitive'), String(why(6)));
  assert.deepEqual([card(6).autoHeld, why(7).includes('tried'), why(8).includes('unread'), forStatus.adviceRound.length], [HELD.paused, true, true, 1]);
  assert.deepEqual(forStatus.briefs.map((x) => [x.slug, x.epic]), [['things', 10]]);
  // And `status` says the pause where a ticket would go back to the coder.
  const { stdout } = await run(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env });
  assert.match(stdout, new RegExp(`T-2 · [^\\n]*: review report is in, [^\\n]*${HELD.paused}`));
});

test('they are the same too when the memory of sensitive tickets can’t be read', async (t) => {
  const b = await running(t, { files: { 'auto-merge/pause.json': PAUSED, 'auto-merge/sensitive.json': '{ half' }, refreshSeconds: 600 });
  assert.deepEqual((await both(b)).card(5).autoMerge.blocks.map((x) => x.id), ['paused', 'unread']);
});

test('they are the same too for what the board sent back by itself', async (t) => {
  const b = await running(t, { auto: { fix: true }, start: ready(5, 6), files: goesBack, refreshSeconds: 600 });
  // The attempt is saved first and the request after it: only then does nothing change any more.
  await until(() => readFile(join(b.data, 'fixes', '6.json'), 'utf8').catch(() => null), 'the request');
  const { card } = await both(b);
  assert.deepEqual([card(6).column, card(6).autoFix.n, card(5).column], ['building', 1, 'review']);
});

test('the page goes by the last try that the server knows of, also when it is not on disk', { skip: !posix || process.getuid?.() === 0 }, async (t) => {
  const b = await running(t, { auto: { fix: true }, start: ready(5, 6), files: goesBack, refreshSeconds: 600, prepare: (dir) => mkdir(join(dir, 'data', 'p', 'fixes'), { mode: 0o555 }) });
  await until(async () => (await b.card(6)).autoHeld === HELD.failed, 'the try that failed');
  await b.put('auto-fix-stuck.json', {});
  assert.equal((await b.card(6)).autoHeld, HELD.failed);
});

test('the demo goes by its own attempts, own tickets and merges', async () => {
  const { port } = await startServer({ args: ['server.mjs', '--demo'], cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1' } });
  const base = `http://127.0.0.1:${port}`;
  const card = async (n) => (await (await fetch(`${base}/api/projects/demo`)).json()).cards.find((c) => c.pr?.number === n);
  assert.equal((await card(434)).autoFix.n, 2);
  assert.ok((await card(435)).ownTickets);
  const on = await fetch(`${base}/api/projects/demo/auto-merge`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ on: true }) });
  assert.equal(on.status, 200);
  await until(async () => (await card(436)).mergedByBoard, 'a merge of the demo');
});

test('a project that could not be read at all still has its button Pause on Overview', async (t) => {
  // A folder where a brief should be: nothing of the project can be put together.
  const b = await server(t, { prepare: (dir) => mkdir(join(dir, 'data', 'p', 'briefs', 'broken.md'), { recursive: true }) });
  const overview = async () => (await fetch(`${b.base}/api/overview`)).json();
  const button = async (word) => {
    const all = await overview();
    assert.ok(all.projects[0].error);
    assert.match(overviewHtml(all), /Couldn’t read this project/);
    assert.match(overviewHtml(all), new RegExp(`<button[^>]*data-pause="p"[^>]*>${word}<`));
  };
  await button('Pause');
  assert.equal((await b.post('pause', { paused: true })).status, 200);
  await button('Play');
  await removeTempDir(join(b.dir, 'data', 'p', 'briefs', 'broken.md'));
  assert.equal((await overview()).projects[0].error, undefined);
});
