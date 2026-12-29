// No test reaches GitHub. `npm test` loads this before every test file: the first `gh` on the PATH is one that refuses
// every question and writes it down, and a test during which that happened fails. A stand-in that a test prepared goes
// before it on the PATH. The GitHub CLI's own sign-in is out of sight too, so a `gh` found another way has none.
//
// No test reads the chats of the person who runs it either: the board and `team.mjs` get an empty folder, also over one that
// was set outside the run. A test that sets a folder of its own keeps it. A test that starts one of them with the user's own
// folder, or leaves that behind for the next test, fails; the program it started gets the empty folder.
import childProcess from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir, userInfo } from 'node:os';
import { delimiter, join, resolve, sep } from 'node:path';
import { afterEach } from 'node:test';

if (!process.env.AGENT_BOARD_GH_GUARD) {
  const dir = mkdtempSync(join(tmpdir(), 'no-github-'));
  writeFileSync(join(dir, 'package.json'), '{"type":"commonjs"}');
  writeFileSync(join(dir, 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2).join(' ');\nrequire('node:fs').appendFileSync(process.env.AGENT_BOARD_GH_REFUSED, a.slice(0, 200) + '\\n');\nconsole.error('gh: no test prepared this question: ' + a.slice(0, 200));\nprocess.exit(1);\n`);
  chmodSync(join(dir, 'gh'), 0o755);
  mkdirSync(join(dir, 'no-chats'));
  process.env.AGENT_BOARD_SESSIONS = join(dir, 'no-chats');
  Object.assign(process.env, { AGENT_BOARD_GH_GUARD: dir, PATH: `${dir}${delimiter}${process.env.PATH}`, GH_CONFIG_DIR: join(dir, 'signed-out'), GH_TOKEN: 'invented' });
  delete process.env.GITHUB_TOKEN;
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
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
function reads(args, env) {
  const program = args.find((a) => /(^|[\\/])(team|server)\.mjs$/.test(a));
  if (!program || args.includes('--demo') || !ownChats(env)) return false;
  took.push(`${program} was started with your own chat folder`);
  return true;
}

// Every program that is started goes by one of these three.
const spawnOne = childProcess.ChildProcess.prototype.spawn;
childProcess.ChildProcess.prototype.spawn = function (options) {
  const pairs = options.envPairs ?? [];
  const env = Object.fromEntries(pairs.map((p) => [p.slice(0, p.indexOf('=', 1)), p.slice(p.indexOf('=', 1) + 1)]));
  if (reads(options.args ?? [], env)) options.envPairs = [...pairs.filter((p) => !p.startsWith('AGENT_BOARD_SESSIONS=')), `AGENT_BOARD_SESSIONS=${noChats}`];
  return spawnOne.call(this, options);
};
for (const name of ['spawnSync', 'execFileSync']) {
  const sync = childProcess[name];
  childProcess[name] = (file, args, options) => {
    if (!Array.isArray(args)) [args, options] = [[], args];
    const env = options?.env ?? process.env;
    return sync(file, args, reads(args, env) ? { ...options, env: { ...env, AGENT_BOARD_SESSIONS: noChats } } : options);
  };
}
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
