// No test reaches GitHub. `npm test` loads this before every test file: the first `gh` on the PATH is one that refuses
// every question and writes it down, and a test during which that happened fails. A stand-in that a test prepared goes
// before it on the PATH. The GitHub CLI's own sign-in is out of sight too, so a `gh` found another way has none.
//
// What a test file and its programs make in the computer's temporary folder goes in one folder, which goes away at the end.
//
// No test reads or writes the board's record in the user's own folder.
//
// No test reads the chats of the person who runs it either: the board and `team.mjs` get an empty folder, also over one that
// was set outside the run. A test that sets a folder of its own keeps it. A test that starts one of them with the user's own
// folder, or leaves that behind for the next test, fails; the program it started gets the empty folder.
import childProcess from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir, userInfo } from 'node:os';
import { delimiter, join, resolve, sep } from 'node:path';
import { afterEach } from 'node:test';

if (!process.env.AGENT_BOARD_GH_GUARD) {
  const dir = mkdtempSync(join(tmpdir(), 'no-github-'));
  // In a folder of its own: its `package.json` must say nothing about what a test puts in the temporary folder below.
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'package.json'), '{"type":"commonjs"}');
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2).join(' ');\nrequire('node:fs').appendFileSync(process.env.AGENT_BOARD_GH_REFUSED, a.slice(0, 200) + '\\n');\nconsole.error('gh: no test prepared this question: ' + a.slice(0, 200));\nprocess.exit(1);\n`);
  chmodSync(join(bin, 'gh'), 0o755);
  mkdirSync(join(dir, 'no-chats'));
  // The temporary folder of the run and of every program it starts, so no test can leave one behind (AB-353). Nothing that
  // runs share lives there: the queue for heavy runs is in the board's own data/.
  const tmp = join(dir, 'tmp');
  mkdirSync(tmp);
  Object.assign(process.env, { TMPDIR: tmp, TEMP: tmp, TMP: tmp });
  process.env.AGENT_BOARD_SESSIONS = join(dir, 'no-chats');
  // The board's own record of its switches (src/own-record.mjs): never the one in the user's folder.
  process.env.AGENT_BOARD_OWN_RECORD = join(dir, 'own-record');
  // Where Claude Code keeps whole conversations: a folder that is not there.
  process.env.CLAUDE_CONFIG_DIR = join(dir, 'no-claude');
  Object.assign(process.env, { AGENT_BOARD_GH_GUARD: dir, PATH: `${bin}${delimiter}${process.env.PATH}`, GH_CONFIG_DIR: join(dir, 'signed-out'), GH_TOKEN: 'invented' });
  delete process.env.GITHUB_TOKEN;
  // What stays is what a program still writes in or a test locked, and the run is no worse for it.
  const remove = (path) => {
    try {
      rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch (e) {
      if (!['ENOTEMPTY', 'EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
    }
  };
  process.on('exit', () => {
    // Each on its own first: one that stays must not keep the others.
    if (existsSync(tmp)) for (const name of readdirSync(tmp)) remove(join(tmp, name));
    remove(dir);
  });
}

// A log of its own for each test file; the programs it starts inherit it.
const log = join(process.env.AGENT_BOARD_GH_GUARD, `refused-${process.pid}`);
process.env.AGENT_BOARD_GH_REFUSED = log;

/** What was refused since the last look, as one sentence, or null. */
function refused() {
  if (!existsSync(log)) return null;
  const asked = readFileSync(log, 'utf8').trim();
  rmSync(log, { force: true });
  return `A question to GitHub that no test prepared:\n${asked}`;
}

const noChats = join(process.env.AGENT_BOARD_GH_GUARD, 'no-chats');
// The home of who runs this, also when `HOME` says something else, and where Claude desktop keeps chats in it (src/local.mjs).
const home = userInfo().homedir;
const theirs = [['Library', 'Application Support', 'Claude'], ['.config', 'Claude'], ['AppData', 'Roaming', 'Claude'], ['AppData', 'Local', 'Claude-Data'], ['AppData', 'Local', 'Packages']].map((p) => join(home, ...p));
const within = (child, parent) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/** Would a program with this environment read the user's own chats? */
function ownChats(env) {
  const set = env.AGENT_BOARD_SESSIONS;
  if (set) return theirs.some((t) => within(resolve(set), t) || within(t, resolve(set)));
  return resolve((process.platform === 'win32' ? env.USERPROFILE : env.HOME) || home) === resolve(home);
}

const took = [];
/** Does this start the board or a command on the user's chats? Then it is written down. The demo reads no chats. */
function reads(words, env) {
  // The whole line, so a program named inside a shell string is seen too.
  const line = words.join(' ');
  const program = /(?:^|[\\/\s"'])((?:team|server)\.mjs)(?=$|[\s"'])/.exec(line)?.[1];
  if (!program || /(?:^|[\s"'])--demo(?=$|[\s"'])/.test(line) || !ownChats(env)) return false;
  took.push(`${program} was started with your own chat folder`);
  return true;
}
/** The options to start with: the same ones, or with the empty chat folder. */
function shielded(words, options) {
  const env = options?.env ?? process.env;
  return reads(words, env) ? { ...options, env: { ...env, AGENT_BOARD_SESSIONS: noChats } } : options;
}

// Every program that is started goes by one of these: the first for all that are not waited for.
const spawnOne = childProcess.ChildProcess.prototype.spawn;
childProcess.ChildProcess.prototype.spawn = function (options) {
  const pairs = options.envPairs ?? [];
  const env = Object.fromEntries(pairs.map((p) => [p.slice(0, p.indexOf('=', 1)), p.slice(p.indexOf('=', 1) + 1)]));
  if (reads(options.args ?? [], env)) options.envPairs = [...pairs.filter((p) => !p.startsWith('AGENT_BOARD_SESSIONS=')), `AGENT_BOARD_SESSIONS=${noChats}`];
  return spawnOne.call(this, options);
};
const { spawnSync, execFileSync, execSync } = childProcess;
for (const [name, sync] of Object.entries({ spawnSync, execFileSync })) {
  childProcess[name] = (file, ...rest) => {
    // The arguments may be left out, or given as nothing; the options come after them.
    const args = Array.isArray(rest[0]) || rest[0] == null ? (rest.shift() ?? []) : [];
    return sync(file, args, shielded([file, ...args], rest[0]));
  };
}
childProcess.execSync = (command, options) => execSync(command, shielded([command], options));
syncBuiltinESMExports();

/** What went wrong with the chats since the last look, as one sentence, or null. */
function chats() {
  // A test can take the folder away for the tests after it, which call the board's code themselves.
  if (ownChats(process.env)) {
    took.push('this process was left with your own chat folder');
    process.env.AGENT_BOARD_SESSIONS = noChats;
  }
  return took.length ? `No test reads your chats:\n${took.splice(0).join('\n')}` : null;
}

const wrong = () => [refused(), chats()].filter(Boolean).join('\n');

afterEach(() => {
  const why = wrong();
  if (why) throw new Error(why);
});
// What was asked outside a test, or after the last one.
process.on('exit', () => {
  const why = wrong();
  if (!why) return;
  console.error(why);
  process.exitCode = 1;
});
