// No test reaches GitHub. `npm test` loads this before every test file: the first `gh` on the PATH is one that refuses
// every question and writes it down, and a test during which that happened fails. A stand-in that a test prepared goes
// before it on the PATH. The GitHub CLI's own sign-in is out of sight too, so a `gh` found another way has none.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach } from 'node:test';

if (!process.env.AGENT_BOARD_GH_GUARD) {
  const dir = mkdtempSync(join(tmpdir(), 'no-github-'));
  writeFileSync(join(dir, 'package.json'), '{"type":"commonjs"}');
  writeFileSync(join(dir, 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2).join(' ');\nrequire('node:fs').appendFileSync(process.env.AGENT_BOARD_GH_REFUSED, a.slice(0, 200) + '\\n');\nconsole.error('gh: no test prepared this question: ' + a.slice(0, 200));\nprocess.exit(1);\n`);
  chmodSync(join(dir, 'gh'), 0o755);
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

afterEach(() => {
  const why = refused();
  if (why) throw new Error(why);
});
// What was asked outside a test, or after the last one.
process.on('exit', () => {
  const why = refused();
  if (!why) return;
  console.error(why);
  process.exitCode = 1;
});
