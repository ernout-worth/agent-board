// `npm run untested`: which changed line of code can be taken out without a test failing? A help for the coder of a
// sensitive ticket, no check. It works in a copy of the work folder in the temporary folder, so the folder itself is
// never written. It runs with low priority on at most half of the processors, for at most fifteen minutes.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { availableParallelism, getPriority, setPriority, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { removeTempDir } from './temp-dir.mjs';

/** The code whose lines are tried: no tests, texts or style. */
const CODE = ['src', 'public', 'server.mjs', 'team.mjs'];
const IS_CODE = /\.m?js$/;
const MINUTES = 15;
/** The niceness of the test runs: the user goes on working on this computer. */
const NICE = 10;
/** How many lines one call or condition may stand over and still be taken out. */
const LONGEST = 60;
/** How long a test file may take before anything is changed. */
const FIRST_LIMIT = 300_000;

/** The first failing result in what Node wrote, with its details, which say whether it only ran out of time. */
const NOT_OK = /^([ \t]*)not ok \d+([^\n]*)\n\1  ---\n([\s\S]*?)^\1  \.\.\.\n/m;
const TIMED_OUT = /^\s*failureType: '(testTimeoutFailure|cancelledByParent)'$/m;

// A server that a test stops by signal would not write which lines ran.
const SAY_WHAT_RAN = "data:text/javascript,process.once('SIGTERM',()=>{if(!process.listenerCount('SIGTERM'))process.exit(143)})";

const git = (dir, ...args) => execFileSync('git', ['--no-optional-locks', '-c', 'core.quotepath=off', ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

/** The lines that differ from `base`, per file, with their numbers in the work folder. */
export function changedLines(dir, base) {
  const from = git(dir, 'merge-base', base, 'HEAD').trim();
  const out = new Map();
  let file = null;
  for (const line of git(dir, 'diff', '-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', '--relative', from, '--', ...CODE).split('\n')) {
    if (line.startsWith('+++ ')) file = line.startsWith('+++ b/') ? line.slice(6).replace(/\t$/, '') : null;
    const hunk = file && /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!hunk || !IS_CODE.test(file)) continue;
    const start = Number(hunk[1]);
    for (let n = start; n < start + Number(hunk[2] ?? 1); n++) out.set(file, [...(out.get(file) ?? []), n]);
  }
  for (const f of git(dir, 'ls-files', '-o', '--exclude-standard', '--', ...CODE).split('\n').filter((f) => IS_CODE.test(f))) {
    out.set(f, readFileSync(join(dir, f), 'utf8').replace(/\n$/, '').split('\n').map((_, i) => i + 1));
  }
  return out;
}

/** A line that holds no code of its own: blank, a comment, only brackets, or an import. */
const noCode = (text) => /^\s*($|\/\/|\/\*|\*|import[\s{'"]|[\])}>`;,\s]+$)/.test(text);

/** The copy: every file that Git does not ignore, so no data, settings or packages of the work folder. */
function copyOf(dir, to) {
  for (const f of git(dir, 'ls-files', '-z', '-co', '--exclude-standard').split('\0').filter(Boolean)) {
    const from = join(dir, f);
    if (!existsSync(from) || !lstatSync(from).isFile()) continue;
    mkdirSync(dirname(join(to, f)), { recursive: true });
    copyFileSync(from, join(to, f));
  }
  // Some tests ask Git which files there are.
  execFileSync('git', ['init', '-q'], { cwd: to });
  execFileSync('git', ['add', '-A'], { cwd: to });
}

/** The test files that load one of `files`: by import, or by starting `server.mjs` or `team.mjs`. */
export function testsThatLoad(root, files) {
  const wanted = new Set(files.map((f) => join(root, f)));
  const read = new Map();
  const next = (path) => {
    if (!read.has(path)) {
      const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
      const named = [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|new URL\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)].map((m) => resolve(dirname(path), m[1]));
      // A test or its helper starts the program by name.
      const started = relative(root, path).startsWith('test') ? [...text.matchAll(/\b(server|team)\.mjs\b/g)].map((m) => join(root, m[0])) : [];
      read.set(path, [...named, ...started].filter((p) => IS_CODE.test(p)));
    }
    return read.get(path);
  };
  const loads = (start) => {
    const seen = new Set([start]);
    for (const path of seen) for (const p of next(path)) seen.add(p);
    return [...seen].some((p) => wanted.has(p));
  };
  const dir = join(root, 'test');
  return existsSync(dir) ? readdirSync(dir).filter((f) => /\.test\.m?js$/.test(f)).map((f) => `test/${f}`).filter((f) => loads(join(root, f))) : [];
}

/** Which characters of `file` ran, from what Node wrote down in `dir`; adds to `ran`. */
function addRan(dir, texts, ran) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    let result;
    try {
      ({ result } = JSON.parse(readFileSync(join(dir, name), 'utf8')));
    } catch (e) {
      if (e instanceof SyntaxError) continue; // a process that was killed while it wrote
      throw e;
    }
    for (const script of result) {
      if (!script.url.startsWith('file:')) continue;
      // Also a copy that a test made of the program elsewhere: the same place at the end, and just as long.
      const path = fileURLToPath(script.url).replaceAll('\\', '/');
      const whole = script.functions[0]?.ranges[0]?.endOffset;
      const [file, text] = [...texts].find(([f, t]) => path.endsWith(`/${f}`) && t.length === whole) ?? [];
      if (!file) continue;
      const count = new Uint8Array(text.length);
      // Outer ranges first, so the innermost one has the last word.
      const ranges = script.functions.flatMap((f) => f.ranges).sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
      for (const r of ranges) count.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
      const all = ran.get(file) ?? new Uint8Array(text.length);
      for (let i = 0; i < all.length; i++) all[i] |= count[i];
      ran.set(file, all);
    }
  }
}

/** Did any character of line `n` run? */
function lineRan(text, ran, n) {
  if (!ran) return false;
  const lines = text.split('\n');
  const start = lines.slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
  // The `export` before a function runs as the file loads, whether the function ever runs or not.
  const from = start + /^\s*(export\s+(default\s+)?)?/.exec(lines[n - 1])[0].length;
  for (let i = from; i < start + lines[n - 1].length; i++) if (ran[i] && /\S/.test(text[i])) return true;
  return false;
}

/** A test can leave a folder that nothing can be removed from. Links are not followed: what they point to stays as it is. */
function makeWritable(dir) {
  try {
    chmodSync(dir, lstatSync(dir).mode | 0o700);
    for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) makeWritable(join(dir, e.name));
  } catch (e) {
    if (!e.code) throw e; // what can't be changed, the removal names
  }
}

export async function untested({ dir = process.cwd(), base, minutes = MINUTES, jobs = Math.max(1, Math.floor(availableParallelism() / 2)), log = () => {}, signal } = {}) {
  const began = Date.now();
  const deadline = began + Math.min(minutes, MINUTES) * 60_000;
  const against = base ?? ['origin/main', 'main'].find((ref) => spawnSync('git', ['rev-parse', '-q', '--verify', ref], { cwd: dir }).status === 0);
  if (!against) throw new Error('There is no origin/main or main branch to compare with.');
  const changed = changedLines(dir, against);
  const result = { lines: 0, noticed: 0, skipped: 0, unnoticed: [], notRun: [], unknown: [], slow: [], notLooked: [], failing: [], stayed: null, tests: 0, seconds: 0 };
  if (!changed.size) return result;

  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'untested-')));
  const running = new Set();
  const kill = (child) => {
    try {
      // The whole group, so the servers a test started end with it.
      process.kill(-child.pid, 'SIGKILL');
    } catch (e) {
      // Gone already; macOS says EPERM of a group of which only a dead process is left.
      if (e.code !== 'ESRCH' && e.code !== 'EPERM') throw e;
    }
  };
  const left = (child) => {
    try {
      return process.kill(-child.pid, 0);
    } catch (e) {
      if (e.code !== 'ESRCH' && e.code !== 'EPERM') throw e;
      return false;
    }
  };
  const stopAll = () => running.forEach(kill);
  signal?.addEventListener('abort', stopAll);
  const over = () => signal?.aborted || Date.now() >= deadline;
  try {
    const root = join(tmp, 'copy');
    copyOf(dir, root);
    const guard = existsSync(join(root, 'test/no-github.mjs')) ? ['--import', pathToFileURL(join(root, 'test/no-github.mjs')).href] : [];
    // A run that is killed removes none of its temporary folders, so they are made in here.
    mkdirSync(join(tmp, 'tmp'));
    const env = { ...process.env, TMPDIR: join(tmp, 'tmp') };
    // Inside another test run Node would take this one for a part of it.
    delete env.NODE_TEST_CONTEXT;
    delete env.NODE_V8_COVERAGE;

    /** One test file: does it pass? It is stopped at its first failing test, and after `limit`, which is 'late'. */
    const run = (test, limit, more = {}) => new Promise((done) => {
      const child = spawn(process.execPath, [...guard, '--test', '--test-reporter=tap', `--test-timeout=${limit}`, test], { cwd: root, env: { ...env, ...more }, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
      running.add(child);
      try {
        // Before it starts anything of its own, which then has the same.
        // macOS has a priority 20, which `getPriority` gives and `setPriority` does not take.
        if (child.pid) setPriority(child.pid, Math.min(19, Math.max(NICE, getPriority())));
      } catch {
        // A courtesy to the computer, no condition for the test: also when the run ended already.
      }
      let passed = null;
      let text = '';
      let slow = false;
      const stop = (value) => {
        passed ??= value;
        kill(child);
      };
      // Out of time says nothing about the line.
      const late = setTimeout(() => stop('late'), Math.max(0, Math.min(limit, deadline - Date.now())));
      child.stdout.on('data', (c) => {
        text += c;
        for (let found; (found = NOT_OK.exec(text)); text = text.slice(found.index + found[0].length)) {
          const [, , title, details] = found;
          if (/# (TODO|SKIP)/.test(title)) continue;
          // A test that ran out of time has not noticed anything; another one in the file still may.
          if (TIMED_OUT.test(details)) slow = true;
          else stop(false);
        }
      });
      child.on('close', async (code) => {
        clearTimeout(late);
        // A server the test stopped may still be writing which lines ran.
        for (let i = 0; more.NODE_V8_COVERAGE && i < 100 && left(child); i++) await sleep(50);
        kill(child);
        running.delete(child);
        done(passed ?? (slow ? 'late' : code === 0));
      });
    });

    /** At most `jobs` test files at a time; ends at the first one for which `each` says so. */
    const pool = async (items, each) => {
      let next = 0;
      let stopped = false;
      await Promise.all(Array.from({ length: jobs }, async () => {
        while (!stopped && !over() && next < items.length) {
          if (await each(items[next++], () => stopped)) {
            stopped = true;
            stopAll();
          }
        }
      }));
    };

    const texts = new Map([...changed.keys()].map((f) => [f, readFileSync(join(root, f), 'utf8')]));
    const tests = testsThatLoad(root, [...changed.keys()]);
    log(`${[...changed.values()].flat().length} changed lines in ${changed.size} files; ${tests.length} test files load them.`);

    // First every test file as it is: which lines it runs, how long it takes, and whether it passes at all.
    const seen = new Map(); // test file → { took, ran }
    await pool(tests, async (test) => {
      const start = Date.now();
      const coverage = join(tmp, 'coverage', String(seen.size), test.replace(/\W/g, '-'));
      const passed = await run(test, FIRST_LIMIT, { NODE_V8_COVERAGE: coverage, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import="${SAY_WHAT_RAN}"` });
      if (passed !== true) {
        if (!over()) result.failing.push(test);
        return false;
      }
      const ran = new Map();
      addRan(coverage, texts, ran);
      await removeTempDir(coverage).catch(() => {}); // it goes with the copy, or is named then
      seen.set(test, { took: Date.now() - start, ran });
      return false;
    });
    result.tests = seen.size;
    const known = seen.size + result.failing.length === tests.length;
    log(`Every one of them ran once in ${Math.round((Date.now() - began) / 1000)} seconds.`);

    const check = (path) => spawnSync(process.execPath, ['--check', path], { env, stdio: 'ignore' }).status === 0;
    for (const [file, numbers] of changed) {
      const text = texts.get(file);
      const lines = text.split('\n');
      const path = join(root, file);
      // A test file that could not be used may be the one that notices a line of this file.
      const blind = testsThatLoad(root, [file]).filter((t) => result.failing.includes(t));
      // The test files that noticed a line of this file: they go first for the next one.
      const noticers = new Set();
      for (const n of numbers) {
        if (noCode(lines[n - 1] ?? '')) continue;
        result.lines++;
        const at = { file, line: n, text: lines[n - 1].trim() };
        if (!known || over()) {
          result.notLooked.push(at);
          continue;
        }
        // The line alone, or as many lines as it takes to leave code that is still valid.
        let taken = 0;
        for (let count = 1; count <= LONGEST && n - 1 + count <= lines.length && !taken; count++) {
          writeFileSync(path, lines.toSpliced(n - 1, count, ...Array(count).fill('')).join('\n'));
          if (check(path)) taken = count;
        }
        if (!taken) {
          result.skipped++;
        } else {
          at.to = n + taken - 1;
          const loading = [...seen].filter(([, t]) => lineRan(text, t.ran.get(file), n));
          // A failure ends the search, so the likely ones go first, and among those the fast ones.
          const name = file.replace(/^.*\/|\.\w+$/g, '');
          const likely = (test) => noticers.has(test) * 2 + test.includes(name);
          loading.sort(([a, x], [b, y]) => likely(b) - likely(a) || x.took - y.took);
          let noticed = false;
          let unsure = false;
          await pool(loading, async ([test, t], stopped) => {
            const passed = await run(test, t.took * 3 + 15_000);
            // Killed because another file had already failed, or because the command was stopped: that is no answer.
            if (stopped() || signal?.aborted) return false;
            if (passed === 'late') unsure = true;
            else if (!passed) {
              noticed = true;
              noticers.add(test);
            }
            return noticed;
          });
          if (noticed) result.noticed++;
          else if (over()) result.notLooked.push(at);
          // Too slow can be a busy computer as well as the line: that is not known.
          else if (unsure) result.slow.push(at);
          else (blind.length ? result.unknown : loading.length ? result.unnoticed : result.notRun).push(at);
          log(`${file}:${n} ${noticed ? 'noticed' : over() ? 'out of time' : unsure || blind.length ? 'not known' : loading.length ? 'NOT noticed' : 'no test runs it'}`);
        }
        writeFileSync(path, text);
      }
    }
    return result;
  } finally {
    stopAll();
    signal?.removeEventListener('abort', stopAll);
    makeWritable(tmp);
    // What can't be removed is no reason to lose what was found.
    await removeTempDir(tmp).catch((e) => (result.stayed = `${tmp} (${e.code ?? e.message})`));
    result.seconds = Math.round((Date.now() - began) / 1000);
  }
}

/** What the command says at the end. */
export function report(r) {
  const where = (l) => `  ${l.file}:${l.line}${l.to > l.line ? ` (to ${l.to})` : ''}  ${l.text.slice(0, 100)}`;
  const part = (title, list) => (list.length ? [`\n${title} (${list.length}):`, ...list.map(where)] : []);
  const clean = !r.unnoticed.length && !r.notRun.length && !r.unknown.length && !r.slow.length && !r.notLooked.length && !r.failing.length;
  return [
    `${r.lines} changed lines of code: ${r.noticed} noticed, ${r.unnoticed.length} not noticed, ${r.notRun.length} run by no test, ${r.unknown.length + r.slow.length} not known, ${r.skipped} skipped (can't be taken out), ${r.notLooked.length} not looked at. ${r.seconds} seconds.`,
    ...part('No test noticed that these were taken out', r.unnoticed),
    ...part('No unit test runs these', r.notRun),
    ...part('Not known: a test file that loads these could not be used, and no other noticed them', r.unknown),
    ...part('Not known: a test took too long without these, and no other noticed them', r.slow),
    ...(r.notLooked.length ? [`\nThe time was up, or the run was stopped: ${r.notLooked.length} lines were not looked at.`, ...r.notLooked.map(where)] : []),
    ...(r.failing.length ? [`\nThese test files fail or take too long before anything is changed, so they can notice nothing: ${r.failing.join(', ')}`] : []),
    ...(clean ? [r.lines ? '\nA test notices each line that could be taken out.' : '\nNo changed line of code.'] : []),
    ...(r.stayed ? [`\nThe copy could not be removed and stayed: ${r.stayed}. You can remove it yourself.`] : []),
  ].join('\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const stop = new AbortController();
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => stop.abort());
  console.log(report(await untested({ log: (l) => console.error(l), signal: stop.signal })));
}
