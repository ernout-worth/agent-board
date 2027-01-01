// Heavy test runs take turns (AB-269). Everything here is invented and runs in temporary folders, with short commands of
// its own: no test writes in the board's own data/.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import './no-github.mjs';
import { readMerging } from '../src/merge-facts.mjs';
import { readLocal } from '../src/project.mjs';
import { readNotes } from '../src/pause.mjs';
import { bornSoon, commandOf, expectedOrder, locked, lookAt, mayBegin, meter, MIN_FREE, pageQueue, PAUSED_EXIT, queueOnPage, readQueue, readRuns, readTestQueue, replaced, REPLACED_EXIT, runsText, takeTurn, testQueueOf, testRunsOf } from '../src/test-runs.mjs';
import { board } from './board-on-fake.mjs';
import { issue, pull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(look, what) {
  for (let i = 0; i < 500; i++) {
    const value = await look();
    if (value) return value;
    await sleep(10);
  }
  return assert.fail(`never: ${what}`);
}
const temp = async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'turns-'));
  t.after(() => removeTempDir(dir));
  return dir;
};

// A command that says it began, waits until the test lets it go, and ends with the code the test gives. One whose test was
// killed ends by itself.
const HELD_OPEN = "setTimeout(()=>process.exit(1),60000);const f=require('node:fs');const[d,n]=process.argv.slice(1);f.writeFileSync(d+'/'+n+'.began','');setInterval(()=>{try{const s=f.readFileSync(d+'/'+n+'.go','utf8');if(s)process.exit(Number(s))}catch{}},10)";

/** A queue in a folder of its own, on a computer the test decides about. */
async function queue(t) {
  const root = await temp(t);
  // `part` is the part of the processors that is free, `free` what is free on the disk.
  const at = { part: 1, free: MIN_FREE, save: undefined, later: 0 };
  const running = [];
  const start = (name, { project = 'p', command, ...more } = {}) => {
    const signals = new EventEmitter();
    const said = [];
    const done = takeTurn({
      root, project: { id: project, name: `Invented ${project}` }, ticket: name, command: command ?? [process.execPath, '-e', HELD_OPEN, root, name], cwd: root,
      say: (line) => said.push(line), every: 20, stdio: 'ignore', signals, deps: { processorsFree: { look: () => {}, free: () => at.part }, freeNow: async () => at.free, save: at.save, timeNow: () => Date.now() + at.later }, ...more,
    });
    const run = { name, done, said, signals };
    running.push(run);
    return run;
  };
  const began = (name) => existsSync(join(root, `${name}.began`));
  const end = (name, code = 0) => writeFile(join(root, `${name}.go`), String(code));
  // What a test that failed half way left is let go, so no program stays behind.
  t.after(async () => {
    for (const r of running) r.signals.emit('SIGTERM', 'SIGTERM');
    await Promise.all(running.map((r) => r.done.catch(() => {})));
  });
  const records = async (project = 'p') => (await readRuns(root, project)).runs;
  const record = async (ticket, project) => (await records(project)).find((r) => r.ticket === ticket);
  const waits = (name, project) => until(async () => (await record(name, project))?.state === 'waits', `${name} waits`);
  const starts = (name) => until(() => began(name), `${name} begins`);
  /** Long enough for a waiting run to have looked a few times. */
  const still = async (name) => {
    await sleep(150);
    assert.equal(began(name), false, `${name} has not begun`);
  };
  const pause = async (project, paused = true) => {
    await mkdir(join(root, 'data', project, 'auto-merge'), { recursive: true });
    await writeFile(join(root, 'data', project, 'auto-merge', 'pause.json'), JSON.stringify({ paused, changedAt: '2026-01-01T00:00:00Z' }));
  };
  return { root, at, start, began, end, records, record, waits, starts, still, pause };
}

test('with a full computer heavy runs go one after the other, with room next to each other, and a third waits', async (t) => {
  const q = await queue(t);
  q.at.part = 0.2; // less than a quarter: no room
  const one = q.start('one', { max: 2 });
  await q.starts('one');
  const two = q.start('two', { max: 2 });
  await q.waits('two');
  await q.still('two');
  q.at.part = 0.3;
  await q.starts('two');
  const three = q.start('three', { max: 2 });
  await q.waits('three');
  await q.still('three');
  await q.end('one');
  await q.starts('three');
  await q.end('two');
  await q.end('three');
  assert.deepEqual(await Promise.all([one.done, two.done, three.done]), [0, 0, 0]);
});

test('a light run does not wait for a heavy one, and has one place of its own', async (t) => {
  const q = await queue(t);
  q.at.part = 0.05; // one in twenty: not less
  q.start('heavy');
  await q.starts('heavy');
  q.start('light', { light: true });
  await q.starts('light');
  q.start('second-light', { light: true, max: 3 });
  await q.waits('second-light');
  q.at.part = 1;
  await q.still('second-light');
  await q.end('light');
  await q.starts('second-light');
});

test('a second heavy run begins when at least a quarter was free, and not without a measurement (AB-350)', () => {
  const runs = [{ name: 'a', state: 'goes' }, { name: 'b', state: 'waits' }];
  const ask = (part, more = {}) => mayBegin({ runs, me: { name: 'b', light: false }, max: 2, free: () => part, ...more });
  assert.equal(ask(0.249), false);
  assert.equal(ask(0.25), true);
  assert.equal(ask(null), false);
  assert.equal(ask(1, { max: 1 }), false, 'the most runs are going');
  assert.equal(ask(0, { runs: [{ name: 'b', state: 'waits' }] }), true, 'the first run begins at once, however full the computer is');
});

/** Looks of an invented computer with 4 processors: one at each of `seconds`, with `part` of the time free all along. */
const looksAt = (seconds, part = 0.5, processors = 4) => {
  const see = seconds.map((second) => ({ at: second * 1000, processors, total: second * 1000 * processors, idle: second * 1000 * processors * part }));
  const made = meter(() => see.shift());
  for (const _ of seconds) made.look();
  return made;
};

test('the free part is measured over the last 30 to 60 seconds (AB-350)', () => {
  assert.equal(looksAt([0, 10, 20]).free(), null, 'too short');
  assert.equal(looksAt([0, 10, 20, 30]).free(), 0.5);
  // An ordinary minute and a half: full at first, then nearly all free. Only the last minute counts.
  let second = 0;
  const made = meter(() => {
    const idle = Math.max(0, second - 30) * 4000;
    return { at: second * 1000, processors: 4, total: second * 4000, idle };
  });
  for (; second <= 90; second += 10) made.look();
  assert.equal(made.free(), 1);
});

test('after a clock that went back, a sleep or other processors the measurement starts again (AB-350)', () => {
  const after = (next, processors = 4) => {
    const see = [0, 10, 20, 30, 40, 50, ...next].map((second) => ({ at: second * 1000, processors: second === next[0] ? processors : 4, total: second * 4000, idle: second * 2000 }));
    const made = meter(() => see.shift());
    for (let i = see.length; i > 0; i--) made.look();
    return made.free();
  };
  assert.equal(after([60]), 0.5);
  assert.equal(after([45]), null, 'the clock went back');
  assert.equal(after([71]), null, 'nothing looked for more than 20 seconds');
  assert.equal(after([650]), null, 'a sleep of ten minutes');
  assert.equal(after([60], 8), null, 'another number of processors');
  // Set back a little between two looks: more processor time than fits in what the clock says.
  const see = [{ at: 0, total: 0 }, { at: 15_000, total: 60_000 }, { at: 30_000, total: 200_000 }].map((look) => ({ ...look, processors: 4, idle: 0 }));
  const made = meter(() => see.shift());
  for (let i = 0; i < 3; i++) made.look();
  assert.equal(made.free(), null);
});

test('a look adds up the times of all processors, and what was nothing of it (AB-350)', () => {
  const times = (user, nice, sys, idle, irq) => ({ times: { user, nice, sys, idle, irq } });
  assert.deepEqual(lookAt([times(1, 2, 3, 4, 5), times(10, 20, 30, 40, 50)], 7), { at: 7, processors: 2, idle: 44, total: 165 });
});

test('two that wait don’t both begin on one measurement: it must be made after the newest run began (AB-350)', () => {
  const made = looksAt([0, 10, 20, 30, 40]);
  const began = (second) => ({ name: 'a', state: 'goes', since: new Date(second * 1000).toISOString() });
  const ask = (other, of = made) => mayBegin({ runs: [other, { name: 'b', state: 'waits' }], me: { name: 'b', light: false }, max: 3, free: of.free, now: 70_000 });
  assert.equal(ask(began(0)), true);
  assert.equal(ask(began(11)), false, 'less than 30 seconds of looks after it');
  assert.equal(ask(began(41)), false, 'no look after it');
  // A run that is over by now took its share of that time too.
  const over = [began(0), { ...began(11), name: 'c', state: 'ended' }, { name: 'b', state: 'waits' }];
  assert.equal(mayBegin({ runs: over, me: { name: 'b', light: false }, max: 3, free: made.free, now: 70_000 }), false);
  assert.equal(ask(began(11), looksAt([10, 20, 30, 40, 50])), true);
  // A time far ahead is from a clock that was changed: it holds nobody up.
  assert.equal(ask(began(1000)), true);
});

test('a light run next to a heavy one waits until it has measured, and while less than one in twenty was free (AB-350)', () => {
  const runs = [{ name: 'a', state: 'goes' }, { name: 'l', state: 'waits', light: true, askedAt: new Date(0).toISOString() }];
  const ask = (part, now = 60_000) => mayBegin({ runs, me: { name: 'l', light: true }, max: 2, free: () => part, now });
  assert.equal(ask(0.049), false);
  assert.equal(ask(0.05), true);
  assert.equal(ask(null), false, 'not measured yet');
  assert.equal(ask(0, 10 * 60_000), true, 'never longer than ten minutes');
});

test('a run that waits looks at the processors itself, and begins when it has measured long enough (AB-350)', async (t) => {
  const q = await queue(t);
  const from = Date.now();
  let looks = 0;
  const own = () => {
    // Ten invented seconds between two looks, half of it free.
    const made = meter(() => ({ at: from + ++looks * 10_000, processors: 4, total: looks * 40_000, idle: looks * 20_000 }));
    return { processorsFree: made, freeNow: async () => MIN_FREE, timeNow: () => from + looks * 10_000 };
  };
  q.start('one', { max: 2 });
  await q.starts('one');
  const two = q.start('two', { max: 2, deps: own() });
  await q.starts('two');
  assert.ok(looks >= 4, `${looks} looks`);
  await q.end('one');
  await q.end('two');
  assert.equal(await two.done, 0);
});

test('a light run on a full computer is held back, though it has measured nothing yet when it starts (AB-350)', async (t) => {
  const q = await queue(t);
  q.start('heavy');
  await q.starts('heavy');
  const from = Date.now();
  let looks = 0;
  // Nothing free, and ten invented seconds between two looks.
  const made = meter(() => ({ at: from + ++looks * 10_000, processors: 4, total: looks * 40_000, idle: 0 }));
  q.start('light', { light: true, deps: { processorsFree: made, freeNow: async () => MIN_FREE } });
  await q.waits('light');
  await until(() => looks >= 6, 'it has measured');
  await q.still('light');
});

test('the page looks at the processors each time it asks for the queue (AB-350)', async (t) => {
  const root = await temp(t);
  let looks = 0;
  const made = meter(() => ({ at: ++looks * 15_000, processors: 4, total: looks * 60_000, idle: looks * 45_000 }));
  let queue;
  for (let i = 0; i < 3; i++) queue = await pageQueue(root, [], { meter: made });
  assert.equal(queue.free(), 0.75);
});

test('of two that wait it is the turn of who came first, also when nothing goes on', () => {
  const runs = [{ name: 'a', state: 'waits' }, { name: 'b', state: 'waits' }];
  const ask = (name) => mayBegin({ runs, me: { name, light: false }, max: 3, free: () => 1 });
  assert.equal(ask('b'), false);
  assert.equal(ask('a'), true);
});

test('a pause that comes while the turn is being taken still holds the run back', async (t) => {
  const q = await queue(t);
  // The free space is asked after the first look at the pause and before the run begins.
  const deps = { processorsFree: { look: () => {}, free: () => 1 }, freeNow: async () => (await q.pause('p'), MIN_FREE) };
  // Ends by itself, so a run that did begin fails this test instead of hanging it.
  const command = [process.execPath, '-e', "require('node:fs').writeFileSync(process.argv[1],'')", join(q.root, 'A-1.began')];
  assert.equal(await q.start('A-1', { deps, command }).done, PAUSED_EXIT);
  assert.equal(q.began('A-1'), false);
});

test('on pause a waiting run ends with 75 without starting, and is noted; another project goes on and a run that goes finishes', async (t) => {
  const q = await queue(t);
  q.at.part = 0;
  const first = q.start('first');
  await q.starts('first');
  const waiting = q.start('waiting', { session: 'local_one' });
  await q.waits('waiting');
  const other = q.start('other', { project: 'q' });
  await q.waits('other', 'q');
  await q.pause('p');
  assert.equal(await waiting.done, PAUSED_EXIT);
  assert.equal(q.began('waiting'), false);
  assert.match(waiting.said.join('\n'), /is on pause, so this run did not begin and nothing was tested/);
  const { notes } = await readNotes(q.root, 'p');
  assert.deepEqual(notes.map((n) => [n.session, n.step.startsWith('run again in turns-')]), [['local_one', true]]);
  await q.end('first', 3);
  assert.equal(await first.done, 3);
  await q.starts('other');
  await q.end('other');
  assert.equal(await other.done, 0);
  // One that is asked during the pause does not begin either, also with a free place.
  const late = q.start('late');
  assert.equal(await late.done, PAUSED_EXIT);
  assert.equal(q.began('late'), false);
  assert.match(late.said.join('\n'), /Name this run in your report/);
});

/** The number of a program that has ended. */
const gone = () => new Promise((resolve) => {
  const child = spawn(process.execPath, ['-e', '']);
  child.on('close', () => resolve(child.pid));
});
async function left(root, name, more) {
  await mkdir(join(root, 'data', 'p', 'test-runs'), { recursive: true });
  await writeFile(join(root, 'data', 'p', 'test-runs', `${name}.json`), JSON.stringify({ ticket: name, commit: null, light: false, state: 'goes', askedAt: new Date().toISOString(), ...more }));
}

test('a place held by a program that is gone is taken over, also one with the same number or from before a restart', async (t) => {
  const q = await queue(t);
  q.at.part = 0;
  await left(q.root, 'dead', { pid: await gone() });
  await left(q.root, 'number-again', { pid: process.pid, born: 'another time' });
  await left(q.root, 'before-restart', { pid: process.pid, askedAt: '2001-01-01T00:00:00Z' });
  assert.deepEqual((await q.records()).map((r) => r.state), ['cut', 'cut', 'cut']);
  const run = q.start('next');
  await q.starts('next');
  await q.end('next');
  assert.equal(await run.done, 0);
});

test('a command that still runs keeps the place when the program that started it is gone', async (t) => {
  const q = await queue(t);
  await left(q.root, 'orphan', { pid: await gone(), child: { pid: process.pid, at: new Date().toISOString() } });
  assert.deepEqual((await q.records()).map((r) => r.state), ['goes']);
});

test('the lock of a program that is gone is taken over, and never by two at once', async (t) => {
  const root = await temp(t);
  await mkdir(join(root, 'data', 'test-runs-lock'), { recursive: true });
  await writeFile(join(root, 'data', 'test-runs-lock', '1.json'), JSON.stringify({ pid: await gone(), at: new Date().toISOString() }));
  let inside = 0;
  let most = 0;
  let done = 0;
  const me = { pid: process.pid };
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (;;) {
      const turn = await locked(root, me, async () => {
        most = Math.max(most, ++inside);
        await sleep(15);
        inside--;
        done++;
      });
      if (!turn.busy) return;
      await sleep(5);
    }
  }));
  assert.deepEqual([most, done], [1, 8]);
});

test('who was slow to see that the holder is gone steps back when others have gone on', async (t) => {
  const root = await temp(t);
  const dir = join(root, 'data', 'test-runs-lock');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, '1.json'), JSON.stringify({ pid: process.pid, born: 'old', at: new Date().toISOString() }));
  let ran = false;
  // While it looks at the holder of number 1, others took numbers up to 5 and removed the ones below.
  const bornAt = async () => {
    await writeFile(join(dir, '5.json'), JSON.stringify({ free: true }));
    await removeTempDir(join(dir, '1.json'));
    return 'new';
  };
  assert.deepEqual(await locked(root, { pid: process.pid }, async () => (ran = true), { bornAt }), { busy: true });
  assert.equal(ran, false);
  assert.deepEqual(await readdir(dir), ['5.json']);
});

test('who came first goes first, also when a waiting run in between is stopped', async (t) => {
  const q = await queue(t);
  q.at.part = 0;
  q.start('a');
  await q.starts('a');
  const b = q.start('b');
  await q.waits('b');
  await sleep(5);
  q.start('c');
  await q.waits('c');
  await sleep(5);
  q.start('d');
  await q.waits('d');
  b.signals.emit('SIGTERM', 'SIGTERM');
  assert.equal(await b.done, 143);
  await q.end('a');
  await q.starts('c');
  await q.still('d');
  assert.equal(q.began('b'), false);
  await q.end('c');
  await q.starts('d');
});

test('what is written down: waiting, going on, ended and stopped, with the ticket and the commit', async (t) => {
  const q = await queue(t);
  q.at.part = 0;
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Invented', '-c', 'user.email=invented@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: q.root, env: { ...process.env, GIT_CONFIG_GLOBAL: join(q.root, 'no-config') } }).toString().trim();
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'invented');
  const commit = git('rev-parse', 'HEAD');
  const one = q.start('A-1');
  await q.starts('A-1');
  q.start('A-2').done.catch(() => {});
  await q.waits('A-2');
  const going = await q.record('A-1');
  assert.deepEqual([going.state, going.commit, Number.isNaN(Date.parse(going.since))], ['goes', commit, false]);
  assert.match(await runsText(q.root, 'p'), /## Test runs\n1 waiting, 1 going on\.\n- A-1 at [0-9a-f]{7}, since /);
  await q.end('A-1', 5);
  assert.equal(await one.done, 5);
  const ended = await q.record('A-1');
  assert.deepEqual([ended.state, ended.code, ended.ticket], ['ended', 5, 'A-1']);
  await q.starts('A-2');
});

test('a run that is stopped while its command goes is written down as cut off, with the signal', async (t) => {
  const q = await queue(t);
  const run = q.start('A-1');
  await q.starts('A-1');
  run.signals.emit('SIGINT', 'SIGINT');
  assert.equal(await run.done, 130);
  const record = await q.record('A-1');
  assert.deepEqual([record.state, record.signal], ['cut', 'SIGINT']);
  assert.equal(await runsText(q.root, 'p'), '');
});

test('runs that are over for a day are cleared up, and so is an old file that says nothing', async (t) => {
  const q = await queue(t);
  await left(q.root, 'old', { state: 'ended', endedAt: '2001-01-01T00:00:00Z' });
  await left(q.root, 'recent', { state: 'ended', endedAt: new Date().toISOString() });
  const broken = join(q.root, 'data', 'p', 'test-runs', 'broken.json');
  await writeFile(broken, '{ half');
  const { utimes } = await import('node:fs/promises');
  await utimes(broken, new Date(0), new Date(0));
  const run = q.start('A-1', { command: [process.execPath, '-e', ''] });
  assert.equal(await run.done, 0);
  assert.deepEqual((await q.records()).map((r) => r.ticket).sort(), ['A-1', 'recent']);
  assert.equal(existsSync(broken), false);
});

test('a file that is broken or can’t be written never stops the test run', async (t) => {
  const broken = await queue(t);
  await mkdir(join(broken.root, 'data', 'p', 'test-runs'), { recursive: true });
  await writeFile(join(broken.root, 'data', 'p', 'test-runs', 'x.json'), '{ half');
  await mkdir(join(broken.root, 'data', 'test-runs-lock'), { recursive: true });
  await writeFile(join(broken.root, 'data', 'test-runs-lock', '1.json'), '{ half');
  assert.equal(await broken.start('A-1', { command: [process.execPath, '-e', 'process.exit(4)'] }).done, 4);
  assert.match(await runsText(broken.root, 'p'), /Problem: .*test-runs\/x\.json/);
  // A file where a folder belongs: nothing can be written there.
  for (const path of [['data', 'p', 'test-runs'], ['data', 'test-runs-lock']]) {
    const q = await queue(t);
    await mkdir(join(q.root, ...path.slice(0, -1)), { recursive: true });
    await writeFile(join(q.root, ...path), '');
    const run = q.start('A-1', { command: [process.execPath, '-e', 'process.exit(4)'] });
    assert.equal(await run.done, 4, path.join('/'));
    assert.match(run.said.join('\n'), /can’t/);
  }
});

test('with less than 4 GB free no run begins, and it says so', async (t) => {
  const q = await queue(t);
  q.at.free = MIN_FREE - 1;
  const run = q.start('A-1');
  assert.equal(await run.done, 1);
  assert.equal(q.began('A-1'), false);
  assert.match(run.said.join('\n'), /Less than 4 GB is free on the disk/);
  assert.deepEqual(await q.records(), []);
});

test('a disk so full that the run can’t be written down begins no run either', async (t) => {
  const q = await queue(t);
  q.at.free = 0;
  q.at.save = async () => {
    throw Object.assign(new Error('full'), { code: 'ENOSPC' });
  };
  const run = q.start('A-1');
  assert.equal(await run.done, 1);
  assert.equal(q.began('A-1'), false);
});

test('a run that can’t be written down as going holds up nobody behind it', async (t) => {
  const q = await queue(t);
  q.at.save = async (file, record) => {
    if (record.state === 'goes') throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    await writeFile(file, JSON.stringify(record));
  };
  q.start('A-1');
  await q.starts('A-1');
  q.at.save = undefined;
  q.start('A-2', { max: 2 });
  await q.starts('A-2');
});

test('a run that wrote its end while it was looked at keeps it', async (t) => {
  const q = await queue(t);
  await left(q.root, 'done', { pid: process.pid, born: 'old' });
  const bornAt = async () => {
    await left(q.root, 'done', { state: 'ended', code: 0, pid: process.pid, born: 'old' });
    return 'new';
  };
  const [run] = (await readRuns(q.root, 'p', { bornAt })).runs;
  assert.deepEqual([run.state, run.code], ['ended', 0]);
});

test('a lock that can’t be written free again is removed, and what was decided stands', async (t) => {
  const root = await temp(t);
  const file = join(root, 'data', 'test-runs-lock', '1.json');
  const turn = await locked(root, { pid: process.pid }, async () => {
    await removeTempDir(file);
    await mkdir(file);
    return 7;
  });
  assert.deepEqual(turn, { value: 7 });
});

test('a run that is stopped just as its turn comes starts nothing', async (t) => {
  const q = await queue(t);
  const signals = new EventEmitter();
  const deps = { processorsFree: { look: () => {}, free: () => 1 }, freeNow: async () => (signals.emit('SIGTERM', 'SIGTERM'), MIN_FREE) };
  // A program that is not there would give 127 if it were started.
  assert.equal(await q.start('A-1', { command: [q.root + "/no-such-program"], signals, deps }).done, 143);
});

test('the setting: 1, 2 and 3, and a value that is missing or wrong counts as 1 and is reported', async () => {
  for (const testRuns of [1, 2, 3]) assert.deepEqual(testRunsOf({ testRuns }), { runs: testRuns, problem: null });
  for (const settings of [{}, null, { testRuns: 0 }, { testRuns: -2 }, { testRuns: 1.5 }, { testRuns: '2' }]) {
    const { runs, problem } = testRunsOf(settings);
    assert.equal(runs, 1, JSON.stringify(settings));
    assert.match(problem, /"testRuns" must be a whole number from 1/);
  }
  assert.equal(testRunsOf(JSON.parse(await readFile(join(here, 'team', 'settings.json'), 'utf8'))).runs, 2);
});

test('on Windows npm and npx are run by Node, since only a shell can start their scripts', () => {
  const node = join('C:', 'node', 'node.exe');
  assert.deepEqual(commandOf(['npm', 'test'], 'win32', node), [node, [join('C:', 'node', 'node_modules', 'npm', 'bin', 'npm-cli.js'), 'test']]);
  assert.match(commandOf(['npx.cmd', 'x'], 'win32', node)[1][0], /npx-cli\.js$/);
  assert.deepEqual(commandOf(['git', 'status'], 'win32', node), ['git', ['status']]);
  assert.deepEqual(commandOf(['npm', 'test'], 'darwin', node), ['npm', ['test']]);
});

/* ---------- turns for projects, and a run that is replaced (AB-288) ---------- */

test('after five waiting runs of one project, the one of another project is next; the rest keep their order', async (t) => {
  const q = await queue(t);
  q.at.part = 0;
  q.start('p0');
  await q.starts('p0');
  const names = ['p1', 'p2', 'p3', 'p4', 'p5'];
  for (const name of names) {
    q.start(name);
    await q.waits(name);
    await sleep(5);
  }
  q.start('other', { project: 'q' });
  await q.waits('other', 'q');
  await q.end('p0');
  await q.starts('other');
  assert.equal(q.began('p1'), false);
  let before = 'other';
  for (const [i, name] of names.entries()) {
    await q.end(before);
    await q.starts(name);
    if (names[i + 1]) await q.still(names[i + 1]);
    before = name;
  }
});

/** Invented records, asked in the order given. */
const asked = (...list) => list.map((r, i) => ({ name: `r${i}`, same: 'x', state: 'waits', askedAt: new Date(2026, 0, 1, 0, i).toISOString(), ...r }));
const whoBegins = (runs, more = {}) => runs.filter((r) => r.state === 'waits' && mayBegin({ runs, me: { name: r.name, light: Boolean(r.light) }, max: 1, free: () => 1, ...more })).map((r) => r.name);

test('the turn is for the project whose last heavy run began longest ago, or that had none', () => {
  const ran = (project, since, more) => ({ project, state: 'ended', since, ...more });
  // p ran last of all, though also before q did: its newest run counts.
  assert.deepEqual(whoBegins(asked(ran('p', '3'), ran('q', '2'), ran('p', '1'), { project: 'p' }, { project: 'q' })), ['r4']);
  assert.deepEqual(whoBegins(asked(ran('p', '1'), ran('q', '2'), { project: 'q' }, { project: 'p' })), ['r3']);
  // None yet goes before one that had a turn, and of two such the first asked.
  assert.deepEqual(whoBegins(asked(ran('p', '1'), { project: 'p' }, { project: 'n' }, { project: 'm' })), ['r2']);
  // The light runs have no turns: who asked first.
  assert.deepEqual(whoBegins(asked(ran('p', '1', { light: true }), { project: 'p', light: true }, { project: 'q', light: true })), ['r1']);
  // A light run is no turn of the project.
  assert.deepEqual(whoBegins(asked(ran('p', '1', { light: true }), { project: 'p' }, { project: 'q' })), ['r1']);
});

test('a record of before this ticket is read as before: who asked first, and nobody waits for one that did not', () => {
  const old = { same: undefined };
  const ran = { project: 'p', state: 'ended', since: '1' };
  // An older command begins its run only when it asked first. So it is next then, whatever the projects did.
  assert.deepEqual(whoBegins(asked(ran, { project: 'p', ...old }, { project: 'q' })), ['r1']);
  // And it is not next when it asked later, or both it and the other would wait for ever.
  assert.deepEqual(whoBegins(asked({ ...ran, project: 'q' }, { project: 'q' }, { project: 'p', ...old })), ['r1']);
});

test('a newer run waits for a run of before this ticket that asked first, and leaves it in the queue', async (t) => {
  const q = await queue(t);
  await left(q.root, 'older', { state: 'waits', pid: process.pid, askedAt: new Date(Date.now() - 1000).toISOString() });
  q.start('A-1', { project: 'q' });
  await q.waits('A-1', 'q');
  await q.still('A-1');
  assert.equal((await q.record('older')).state, 'waits');
});

test('the same command asked again in the same folder replaces the one that waits, which ends without testing', async (t) => {
  const q = await queue(t);
  q.at.part = 0;
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Invented', '-c', 'user.email=invented@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: q.root, env: { ...process.env, GIT_CONFIG_GLOBAL: join(q.root, 'no-config') } });
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'first');
  q.start('A-1');
  await q.starts('A-1');
  // The same command as the one that goes on: it waits, and leaves that one alone.
  const old = q.start('A-1');
  await until(async () => (await q.records()).length === 2, 'the second waits');
  // Asked later, so it is never the one that replaces.
  await sleep(100);
  const between = q.start('B-1');
  await q.waits('B-1');
  git('commit', '-q', '--allow-empty', '-m', 'second');
  q.start('A-1');
  assert.equal(await old.done, REPLACED_EXIT);
  assert.deepEqual(old.said.slice(-1), ['A newer run of this command in this folder took its place, so this run did not begin and nothing was tested.']);
  assert.deepEqual((await q.records()).map((r) => [r.ticket, r.state]), [['A-1', 'goes'], ['B-1', 'waits'], ['A-1', 'waits']]);
  await q.end('A-1');
  await q.starts('B-1');
  assert.equal((await q.records()).at(-1).state, 'waits', 'the new one has no place it did not wait for');
  between.signals.emit('SIGTERM', 'SIGTERM');
});

test('only a later run of the same command in the same folder and project replaces, and only one that waits or has begun', () => {
  const me = { project: 'p', same: 'x', askedAt: '2' };
  const after = (more) => replaced([me, { ...me, state: 'waits', askedAt: '3', ...more }], me);
  assert.equal(after(), true);
  assert.equal(after({ state: 'ended', since: '4' }), true);
  assert.equal(after({ project: 'q' }), false);
  assert.equal(after({ same: 'y' }), false);
  assert.equal(after({ same: undefined }), false);
  assert.equal(after({ state: 'cut' }), false);
  assert.equal(after({ askedAt: '1' }), false);
});

test('what is written down tells another folder and another command apart', async (t) => {
  const q = await queue(t);
  const nothing = [process.execPath, '-e', ''];
  const elsewhere = await temp(t);
  // One after the other, so none of them ever waits.
  for (const [name, more] of [['one', {}], ['again', {}], ['folder', { cwd: elsewhere }], ['command', { command: [...nothing, 'x'] }]]) {
    assert.equal(await q.start(name, { command: nothing, ...more }).done, 0);
  }
  const same = Object.fromEntries((await q.records()).map((r) => [r.ticket, r.same]));
  assert.equal(same.again, same.one);
  assert.equal(new Set([same.one, same.folder, same.command]).size, 3);
});

test('a newer run of the same command that has begun already replaces the one that waits', async (t) => {
  const q = await queue(t);
  q.at.part = 0.05;
  q.start('hold');
  await q.starts('hold');
  const old = q.start('A-1');
  await q.waits('A-1');
  // A light one has a place of its own, so it begins while the heavy one waits.
  q.start('A-1', { light: true });
  assert.equal(await old.done, REPLACED_EXIT);
});

test('a light run next to a heavy one waits while next to nothing is free, ten minutes at most', async (t) => {
  const q = await queue(t);
  q.at.part = 0.04;
  q.start('heavy');
  await q.starts('heavy');
  q.start('light', { light: true });
  await q.waits('light');
  await q.still('light');
  q.at.later = 9 * 60_000;
  await q.still('light');
  q.at.later = 10 * 60_000;
  await q.starts('light');
});

test('without a heavy run that goes on a light run begins, however full the computer is', async (t) => {
  const q = await queue(t);
  q.at.part = 0;
  q.start('light', { light: true });
  await q.starts('light');
});

test('`status` says how many wait per project on the computer, and which is next', async (t) => {
  const q = await queue(t);
  const waits = (name, project, askedAt, more) => left(q.root, name, { state: 'waits', pid: process.pid, askedAt, same: name, ...more });
  // Seconds ago: a run asked before the computer started counts as gone, and one can have started just now.
  const at = (second) => new Date(Date.now() - 1000 * (10 - second)).toISOString();
  await left(q.root, 'ran', { state: 'ended', since: at(0), endedAt: at(0) });
  await waits('A-1', 'p', at(1));
  await waits('A-2', 'p', at(2));
  await mkdir(join(q.root, 'data', 'q', 'test-runs'), { recursive: true });
  const other = { ticket: 'B-1', light: false, state: 'waits', askedAt: at(3), same: 'b', pid: process.pid };
  await writeFile(join(q.root, 'data', 'q', 'test-runs', 'b.json'), JSON.stringify(other));
  const line = 'Waiting on this computer, per project: p 2, q 1. Next: B-1 of q.';
  assert.equal(await runsText(q.root, 'p'), ['## Test runs', '2 waiting, 0 going on.', line].join('\n'));
  assert.equal(await runsText(q.root, 'q'), ['## Test runs', '1 waiting, 0 going on.', line].join('\n'));
  // A project with nothing in the queue still hears what waits.
  assert.equal(await runsText(q.root, 'r'), ['## Test runs', '0 waiting, 0 going on.', line].join('\n'));
  await waits('A-3', 'p', at(4), { light: true });
  assert.match(await runsText(q.root, 'p'), /p 3, q 1\. Next: B-1 of q\. Next light run: A-3 of p\.$/);
});

/* ---------- the command ---------- */

/** A copy of the board with one invented project, and `turn` as an agent runs it. */
async function copy(t, settings) {
  const root = await temp(t);
  for (const n of ['team.mjs', 'src', 'public', 'team/settings.json']) await cp(join(here, n), join(root, n), { recursive: true });
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'Invented', code: 'INV1' }] }));
  if (settings) await writeFile(join(root, 'team', 'settings.json'), settings);
  const { CLAUDE_CODE_HOST_SESSION_ID: _, ...env } = process.env;
  const team = (...args) => promisify(execFile)(process.execPath, [join(root, 'team.mjs'), ...args], { cwd: root, env, timeout: 30_000 });
  return { root, env, team };
}

test('the exit code, the output and the arguments of the command come through unchanged, without a shell', async (t) => {
  const b = await copy(t);
  const words = ['a b', '"quoted"', "it's", '$HOME', '*', '--hard', '--', '--light', ''];
  const script = "process.stdout.write(JSON.stringify(process.argv.slice(1)));process.stderr.write('to stderr');process.exit(7)";
  await assert.rejects(b.team('turn', 'p', 'A-1', '--', process.execPath, '-e', script, '--', ...words), (e) => {
    assert.equal(e.code, 7);
    assert.deepEqual(JSON.parse(e.stdout), words);
    assert.match(e.stderr, /It is your turn[\s\S]*to stderr/);
    return true;
  });
  const [run] = (await readRuns(b.root, 'p')).runs;
  assert.deepEqual([run.ticket, run.state, run.code, run.light], ['A-1', 'ended', 7, false]);
  await b.team('turn', '--light', 'p', 'A-2', '--', process.execPath, '-e', '');
  assert.equal((await readRuns(b.root, 'p')).runs.find((r) => r.ticket === 'A-2').light, true);
});

test('`turn` refuses what it can’t run, and a linked copy of the board', async (t) => {
  const b = await copy(t);
  const fails = (words) => (e) => {
    assert.equal(e.code, 1);
    assert.match(e.stderr, words);
    return true;
  };
  for (const args of [[], ['p', 'A-1'], ['p', 'A-1', '--'], ['p', '--', 'x'], ['p', 'A-1', 'more', '--', 'x']]) await assert.rejects(b.team('turn', ...args), fails(/Use: node team\.mjs turn/));
  await assert.rejects(b.team('turn', 'nope', 'A-1', '--', 'x'), fails(/Unknown project "nope"/));
  await assert.rejects(b.team('turn', 'p', 'A-1', '--', 'no-such-program-here'), (e) => e.code === 127 && /could not be started/.test(e.stderr));
  await writeFile(join(b.root, '.git'), 'gitdir: /invented/board/.git/worktrees/one\n');
  await assert.rejects(b.team('turn', 'p', 'A-1', '--', 'x'), fails(/linked copy of the board.*node "\/invented\/board\/team\.mjs" turn/s));
});

test('the command on pause ends with 75, starts nothing and notes the run under the session that asked', async (t) => {
  const b = await copy(t);
  await mkdir(join(b.root, 'data', 'p', 'auto-merge'), { recursive: true });
  await writeFile(join(b.root, 'data', 'p', 'auto-merge', 'pause.json'), JSON.stringify({ paused: true, changedAt: '2026-01-01T00:00:00Z' }));
  const env = { ...b.env, CLAUDE_CODE_HOST_SESSION_ID: 'local_one' };
  await assert.rejects(promisify(execFile)(process.execPath, [join(b.root, 'team.mjs'), 'turn', 'p', 'A-1', '--', process.execPath, '-e', "require('node:fs').writeFileSync('began', '')"], { cwd: b.root, env }), (e) => e.code === PAUSED_EXIT);
  assert.equal(existsSync(join(b.root, 'began')), false);
  assert.deepEqual((await readNotes(b.root, 'p')).notes.map((n) => n.session), ['local_one']);
});

test('a run that is killed counts as cut off, and `status` says how many wait and which go on', async (t) => {
  const b = await copy(t, JSON.stringify({ roles: {}, testRuns: 1 }));
  const start = (ticket) => {
    const child = spawn(process.execPath, [join(b.root, 'team.mjs'), 'turn', 'p', ticket, '--', process.execPath, '-e', HELD_OPEN, b.root, ticket], { cwd: b.root, env: b.env, stdio: 'ignore' });
    t.after(async () => {
      await writeFile(join(b.root, `${ticket}.go`), '0').catch(() => {});
      child.kill();
    });
    return child;
  };
  const state = async (ticket) => (await readRuns(b.root, 'p')).runs.find((r) => r.ticket === ticket)?.state;
  const one = start('A-1');
  await until(() => existsSync(join(b.root, 'A-1.began')), 'A-1 begins');
  const two = start('A-2');
  await until(async () => (await state('A-2')) === 'waits', 'A-2 waits');
  assert.match((await b.team('status', 'p')).stdout, /## Test runs\n1 waiting, 1 going on\.\n- A-1/);
  two.kill('SIGKILL');
  await until(async () => (await state('A-2')) === 'cut', 'A-2 is cut off');
  // Stopped with a signal: the command goes with it.
  one.kill('SIGTERM');
  await until(async () => (await state('A-1')) === 'cut', 'A-1 is cut off');
});

test('`status` reports a setting that is wrong', async (t) => {
  const b = await copy(t, JSON.stringify({ roles: {}, testRuns: 'many' }));
  assert.match((await b.team('status', 'p')).stdout, /"testRuns" must be a whole number from 1, not "many"/);
  assert.match((await b.team('turn', 'p', 'A-1', '--', process.execPath, '-e', '')).stderr, /It counts as 1/);
});

test('a run that ended with 0 never opens the button to merge and changes nothing for auto-merge', async (t) => {
  const b = await board(t, { start: { issues: [issue(1)], prs: [pull(5, { closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] } });
  const before = (await b.get()).cards;
  const merging = await readMerging(b.dir, 'p');
  assert.equal(await takeTurn({ root: b.dir, project: { id: 'p', name: 'Invented' }, ticket: 'A-1', command: [process.execPath, '-e', ''], cwd: b.dir, say: () => {}, stdio: 'ignore', signals: new EventEmitter() }), 0);
  assert.deepEqual((await b.get()).cards, before);
  assert.deepEqual(await readMerging(b.dir, 'p'), merging);
});

test('the expected order is what a turn would choose, one after the other, over projects and light runs', () => {
  const at = (n) => `2026-05-04T10:${String(n).padStart(2, '0')}:00.000Z`;
  const waits = (name, project, n, light = false) => ({ name, project, light, same: name, state: 'waits', askedAt: at(n) });
  const names = (runs) => expectedOrder(runs).map((r) => r.name);
  assert.deepEqual(names([]), []);
  // Project a began last, so b is first; then they take turns.
  const runs = [{ name: 'gone', project: 'a', state: 'ended', since: at(1), askedAt: at(0) }, waits('a1', 'a', 2), waits('a2', 'a', 3), waits('b1', 'b', 4), waits('b2', 'b', 5)];
  assert.deepEqual(names(runs), ['b1', 'a1', 'b2', 'a2']);
  // Light runs have their own turn, in the order asked; up next, the one asked first stands first.
  assert.deepEqual(names([waits('h1', 'a', 2), waits('h2', 'a', 3), waits('l1', 'a', 1, true), waits('l2', 'b', 4, true)]), ['l1', 'h1', 'h2', 'l2']);
});

test('a run keeps the id of the session that asked it, and nothing else of it', async (t) => {
  const q = await queue(t);
  const first = q.start('first', { session: 'local_one' });
  // One after the other: of two started at once, either can ask first.
  await q.starts('first');
  const second = q.start('second');
  await until(async () => (await readRuns(q.root, 'p')).runs.length === 2, 'two runs');
  const { runs } = await readRuns(q.root, 'p');
  assert.deepEqual(runs.map((r) => r.session).sort(), ['local_one', undefined].sort());
  await q.end('first');
  await q.starts('second');
  await q.end('second');
  await Promise.all([first.done, second.done]);
});

test('the queue for the page counts per project, lists those going on first and links only tickets of this project', () => {
  const at = (n) => `2026-05-04T10:${String(n).padStart(2, '0')}:00.000Z`;
  const one = (name, project, ticket, state, n, more = {}) => ({ name, project, ticket, state, light: false, same: name, askedAt: at(n), ...(state === 'goes' && { since: at(n + 1) }), commit: 'abc1234', child: { pid: 4242 }, pid: 4243, born: 'then', session: 'local_x', folder: '/secret', ...more });
  const runs = [one('a', 'a', 'A-1', 'goes', 1), one('b', 'b', 'B-1', 'waits', 2), one('c', 'a', '#7', 'waits', 3, { light: true }), one('d', 'a', 'A-9', 'cut', 4), one('e', 'a', 'A-8', 'ended', 4)];
  const cards = [{ id: 11, key: 'A-1', number: 1 }, { id: 17, key: null, number: 7 }, { id: 99, key: 'B-1', number: 9 }];
  const page = queueOnPage({ runs, names: { a: 'Alpha' }, max: 2, busy: 0, processors: 4 }, { project: 'a', cards });
  assert.deepEqual([page.going, page.waiting, page.per], [1, 2, [{ project: 'Alpha', going: 1, waiting: 1 }, { project: 'b', going: 0, waiting: 1 }]]);
  assert.deepEqual(page.list, [
    { ticket: 'A-1', id: 11, project: 'Alpha', since: Date.parse(at(2)), goes: true, light: false },
    { ticket: 'B-1', project: 'b', since: Date.parse(at(2)), goes: false, light: false },
    { ticket: '#7', id: 17, project: 'Alpha', since: Date.parse(at(3)), goes: false, light: true },
  ]);
  assert.doesNotMatch(JSON.stringify(page), /abc1234|4242|4243|secret|local_x|then/);
  assert.equal(page.list[1].ticket, expectedOrder(runs)[0].ticket);
  assert.deepEqual([page.busy, page.unread], [false, false]);
  assert.equal(queueOnPage({ runs, unread: ['x'] }, { project: 'a' }).unread, true);
  assert.deepEqual(queueOnPage({ runs: [] }, { project: 'a' }), { going: 0, waiting: 0, per: [], list: [], busy: false, unread: false });
});

test('the page says the computer is busy only when a place is free and too little was free to fill it', () => {
  const run = (name, state, light = false) => ({ name, project: 'p', ticket: name, state, light, same: name, askedAt: new Date().toISOString(), ...(state === 'goes' && { since: new Date().toISOString() }) });
  const held = (runs, { part = 0, ...more } = {}) => queueOnPage({ runs, max: 2, free: () => part, ...more }, { project: 'p' }).busy;
  assert.equal(held([run('a', 'goes'), run('b', 'waits')]), true);
  assert.equal(held([run('a', 'goes'), run('b', 'waits')], { part: 0.5 }), false);
  assert.equal(held([run('a', 'goes'), run('b', 'waits')], { max: 1 }), false, 'no place is free');
  assert.equal(held([run('a', 'goes'), run('b', 'waits')], { part: null }), false, 'nothing is measured');
  assert.equal(held([run('b', 'waits')]), false, 'it begins at once');
  assert.equal(held([run('a', 'goes'), run('l', 'waits', true)]), true);
  assert.equal(held([run('a', 'goes'), run('l', 'goes', true), run('m', 'waits', true)]), false);
});

test('the queue of the computer holds every project, and says what could not be read', async (t) => {
  const root = await temp(t);
  for (const id of ['a', 'b']) await mkdir(join(root, 'data', id, 'test-runs'), { recursive: true });
  const record = { ticket: 'A-1', state: 'ended', askedAt: '2026-05-04T10:00:00.000Z' };
  await writeFile(join(root, 'data', 'a', 'test-runs', 'one.json'), JSON.stringify(record));
  await writeFile(join(root, 'data', 'b', 'test-runs', 'two.json'), 'not json');
  const found = await readQueue(root);
  assert.deepEqual(found.runs.map((r) => [r.project, r.ticket]), [['a', 'A-1']]);
  assert.equal(found.unread.length, 1);
  // A file where the folder of the runs should be: the folder can't be read.
  await mkdir(join(root, 'data', 'c'));
  await writeFile(join(root, 'data', 'c', 'test-runs'), '');
  const again = await readQueue(root);
  assert.equal(again.unread.length, 2);
  assert.match(again.unread.join(' '), /data\/c\/test-runs/);
  assert.deepEqual(again.runs.map((r) => r.ticket), ['A-1']);
});

test('status and the page give the same first run, also when it is not the one asked first', async (t) => {
  const root = await temp(t);
  const at = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();
  const put = async (project, name, more) => {
    await mkdir(join(root, 'data', project, 'test-runs'), { recursive: true });
    await writeFile(join(root, 'data', project, 'test-runs', `${name}.json`), JSON.stringify({ ticket: name, same: name, pid: process.pid, askedAt: at(20), state: 'waits', ...more }));
  };
  await put('a', 'A-0', { state: 'ended', askedAt: at(40), since: at(30), endedAt: at(25) });
  await put('a', 'A-1', { askedAt: at(20) });
  await put('b', 'B-1', { askedAt: at(10) });
  assert.match(await runsText(root, 'a'), /Next: B-1 of b\./);
  assert.equal(queueOnPage(await readQueue(root), { project: 'a' }).list[0].ticket, 'B-1');
});

test('who asks for the queue while it is read gets that reading, and a later one reads again', async (t) => {
  const root = await temp(t);
  await mkdir(join(root, 'data', 'a', 'test-runs'), { recursive: true });
  await mkdir(join(root, 'team'));
  await writeFile(join(root, 'team', 'settings.json'), '{"testRuns":3}');
  const put = (name) => writeFile(join(root, 'data', 'a', 'test-runs', `${name}.json`), JSON.stringify({ ticket: name, state: 'ended', askedAt: '2026-05-04T10:00:00.000Z' }));
  await put('one');
  const first = pageQueue(root, [{ id: 'a', name: 'Alpha' }]);
  const second = pageQueue(root, [{ id: 'a', name: 'Other' }]);
  const [one, two] = await Promise.all([first, second]);
  assert.equal(one.runs, two.runs, 'one reading');
  assert.deepEqual([one.max, one.names, two.names], [3, { a: 'Alpha' }, { a: 'Other' }]);
  assert.deepEqual([...one.by], [['a', []]]);
  await put('two');
  assert.equal((await pageQueue(root, [])).runs.length, 2);
});

test('when a program started is asked once in a while, and no answer is not kept', async () => {
  let asked = 0;
  const ask = async () => `born ${++asked}`;
  assert.equal(await bornSoon(901001, ask, 1000), 'born 1');
  assert.equal(await bornSoon(901001, ask, 30_000), 'born 1');
  assert.equal(await bornSoon(901001, ask, 31_001), 'born 2');
  const none = async () => (asked++, null);
  await bornSoon(901002, none, 1000);
  await bornSoon(901002, none, 1000);
  assert.equal(asked, 4);
});

test('the server gives the tab Team the queue of every project, and the board only the runs of its own', async (t) => {
  const at = new Date().toISOString();
  const b = await board(t, {
    prepare: async (dir) => {
      for (const [id, ticket] of [['p', 'P-1'], ['other', 'O-1']]) {
        await mkdir(join(dir, 'data', id, 'test-runs'), { recursive: true });
        await writeFile(join(dir, 'data', id, 'test-runs', 'one.json'), JSON.stringify({ ticket, state: 'waits', askedAt: at, pid: process.pid }));
      }
    },
  });
  const { team } = await b.get();
  assert.deepEqual(team.tests.per.map((r) => `${r.project} ${r.waiting}`).sort(), ['Invented 1', 'other 1']);
  assert.equal(team.tests.waiting, 2);
});

test('the projects of one round share one reading of the queue', async (t) => {
  const root = await temp(t);
  // No session of this computer is read.
  const before = process.env.AGENT_BOARD_SESSIONS;
  process.env.AGENT_BOARD_SESSIONS = join(root, 'sessions');
  t.after(() => (before === undefined ? delete process.env.AGENT_BOARD_SESSIONS : (process.env.AGENT_BOARD_SESSIONS = before)));
  // The first has more to read before the queue than the second.
  await mkdir(join(root, 'data', 'a', 'plans'), { recursive: true });
  for (let i = 0; i < 40; i++) await writeFile(join(root, 'data', 'a', 'plans', `plan-${i}.md`), '# Invented');
  const projects = ['a', 'b'].map((id) => ({ id, name: id, dir: join(root, 'nowhere', id) }));
  const [a, b] = await Promise.all(projects.map((p) => readLocal(p, root, projects)));
  assert.equal(a.testQueue.runs, b.testQueue.runs);
});

/* ---------- this computer's own choice (AB-351) ---------- */

const choose = (root, testQueue) => writeFile(join(root, 'config.json'), JSON.stringify({ testQueue }));

test('`testQueue` in config.json: left out, right, just outside the limits and of another kind (AB-351)', () => {
  const nothing = { runs: null, free: null, problem: null };
  for (const config of [null, {}, { testQueue: {} }]) assert.deepEqual(testQueueOf(config), nothing, JSON.stringify(config));
  for (const [runs, free] of [[1, 0.1], [6, 0.5], [3, 0.15]]) assert.deepEqual(testQueueOf({ testQueue: { runs, free } }), { runs, free, problem: null });
  assert.deepEqual(testQueueOf({ testQueue: { runs: 3 } }), { runs: 3, free: null, problem: null });
  assert.deepEqual(testQueueOf({ testQueue: { free: 0.2 } }), { runs: null, free: 0.2, problem: null });
  for (const runs of [0, 7, 2.5, '3', null]) {
    const found = testQueueOf({ testQueue: { runs, free: 0.2 } });
    assert.deepEqual([found.runs, found.free], [null, 0.2], JSON.stringify(runs));
    assert.match(found.problem, /^config\.json: "testQueue\.runs" must be a whole number from 1 to 6, not [^;]+\. What is wrong counts as if it isn’t there\.$/);
  }
  for (const free of [0.09, 0.51, 15, '0.2', null]) {
    const found = testQueueOf({ testQueue: { runs: 2, free } });
    assert.deepEqual([found.runs, found.free], [2, null], JSON.stringify(free));
    assert.match(found.problem, /"testQueue\.free" must be a number from 0\.1 to 0\.5/);
  }
  assert.equal(testQueueOf({ testQueue: { runs: 9, free: 9 } }).problem.split('\n').length, 1);
  for (const testQueue of [3, 'much', null, [3]]) assert.match(testQueueOf({ testQueue }).problem, /"testQueue" must be like/, JSON.stringify(testQueue));
});

test('a config.json that is missing or can’t be read chooses nothing, and it is never written (AB-351)', async (t) => {
  const root = await temp(t);
  const nothing = { runs: null, free: null, problem: null };
  assert.deepEqual(await readTestQueue(root), nothing);
  assert.equal(existsSync(join(root, 'config.json')), false);
  await writeFile(join(root, 'config.json'), '{"testQueue": {"runs": 3');
  assert.deepEqual(await readTestQueue(root), nothing);
  await choose(root, { runs: 3 });
  assert.equal((await readTestQueue(root)).runs, 3);
});

test('with `runs` 3 a third run begins when enough was free since the second began, and not before (AB-351)', () => {
  const runs = [{ name: 'a', state: 'goes', since: new Date(0).toISOString() }, { name: 'b', state: 'goes', since: new Date(11_000).toISOString() }, { name: 'c', state: 'waits' }];
  const ask = (more) => mayBegin({ runs, me: { name: 'c', light: false }, max: 3, free: () => 0.2, spare: 0.15, now: 70_000, ...more });
  assert.equal(ask(), true);
  assert.equal(ask({ spare: undefined }), false, 'less than a quarter');
  assert.equal(ask({ free: () => 0.14 }), false);
  assert.equal(ask({ max: 2 }), false);
  assert.equal(ask({ free: looksAt([0, 10, 20, 30, 40]).free }), false, 'measured from before the second began');
  assert.equal(ask({ free: looksAt([20, 30, 40, 50]).free }), true);
});

test('a change in config.json counts for a run that waits already, for both values (AB-351)', async (t) => {
  const q = await queue(t);
  q.at.part = 0.2;
  q.start('one');
  await q.starts('one');
  q.start('two', { max: 2 });
  await q.waits('two');
  await q.still('two');
  await choose(q.root, { free: 0.15 });
  await q.starts('two');
  q.start('three', { max: 2 });
  await q.waits('three');
  await q.still('three');
  await choose(q.root, { free: 0.15, runs: 3 });
  await q.starts('three');
});

test('`runs` goes before `testRuns`, also when it is lower (AB-351)', async (t) => {
  const q = await queue(t);
  await choose(q.root, { runs: 1 });
  q.start('one', { max: 2 });
  await q.starts('one');
  q.start('two', { max: 2 });
  await q.waits('two');
  await q.still('two');
});

test('the page goes by the same values (AB-351)', async (t) => {
  const root = await temp(t);
  await mkdir(join(root, 'team'));
  await writeFile(join(root, 'team', 'settings.json'), '{"testRuns":2}');
  await choose(root, { runs: 3, free: 0.15 });
  const found = await pageQueue(root, []);
  assert.deepEqual([found.max, found.spare], [3, 0.15]);
  const run = (name, state) => ({ name, project: 'p', ticket: name, state, same: name, askedAt: new Date().toISOString(), ...(state === 'goes' && { since: new Date(0).toISOString() }) });
  const busy = (part, spare) => queueOnPage({ runs: [run('a', 'goes'), run('b', 'waits')], max: 2, free: () => part, spare }, { project: 'p' }).busy;
  assert.deepEqual([busy(0.2), busy(0.2, 0.15), busy(0.1, 0.15), busy(0.3, 0.5)], [true, false, true, true]);
});

test('`status` and `turn` say in one line what is wrong in config.json (AB-351)', async (t) => {
  const b = await copy(t);
  await writeFile(join(b.root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'Invented', code: 'INV1' }], testQueue: { runs: 9 } }));
  const line = /^config\.json: "testQueue\.runs" must be a whole number from 1 to 6, not 9\./m;
  assert.match((await b.team('status', 'p')).stdout, line);
  assert.match((await b.team('turn', 'p', 'A-1', '--', process.execPath, '-e', '')).stderr, line);
});
