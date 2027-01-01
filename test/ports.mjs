// A port, the way a program of a test ends and how one is started, for a test that may not load Node's test runner: a browser
// test has a runner of its own, and with both in one process a small error just after a test ends the whole run.
// `free-port.mjs` is for the rest.
import { execFile, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { promisify } from 'node:util';

// The program's input closes when the test run is gone, also one that was killed, and that ends the program.
export const END_WITH_US = "data:text/javascript,process.stdin.on('end',()=>process.exit()).resume();process.stdin.unref?.()";

const askComputer = () => new Promise((resolve, reject) => {
  const s = createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** A port on 127.0.0.1 that nobody uses right now, never 4317: that one is the user's board. */
export async function freePort(ask = askComputer) {
  let port;
  do port = await ask();
  while (port === 4317);
  return port;
}

/** How often a program gets another port after the first one turned out to be taken. */
const RETRIES = 3;

/**
 * Whether a program that stopped is tried again on another port: only when it wrote that its port was taken, and not more
 * than `RETRIES` times. Another program can take a free port between the picking and the start.
 */
export const anotherPort = (retry, wrote) => retry < RETRIES && /Port \d+ is in use/.test(wrote);

const watchArgs = (args) => ['--import', END_WITH_US, 'team.mjs', 'watch', ...args];

/** `team.mjs watch` for a test that reads it while it runs. It ends with the test run, so its input stays a pipe. */
export const spawnWatch = (args, options) => spawn(process.execPath, watchArgs(args), { ...options, stdio: 'pipe' });

/** `team.mjs watch` for a test that waits until it ends: { stdout, stderr }, or a failure as `execFile` gives it. */
export const runWatch = (args, options) => promisify(execFile)(process.execPath, watchArgs(args), options);

/** How long a demo gets to write its start line. */
const START_LIMIT = 15_000;

/**
 * Starts a demo for a browser test and waits until it listens. It ends with the test run; the test stops it itself
 * before that. A demo that doesn't start is stopped, and the failure holds what it wrote. Was its port taken, then it
 * tries another one, as `anotherPort` says.
 * `port` is for a demo that has to come back on the port it had: that one gets no other.
 */
export async function startDemo({ cwd, env = { ...process.env, AGENT_BOARD_DEMO_STILL: '1' }, port, pick = freePort, limit = START_LIMIT } = {}) {
  for (let retry = 0; ; retry++) {
    const on = port ?? (await pick());
    try {
      return await demoOn(on, { cwd, env, limit });
    } catch (e) {
      // The demo is gone by now: `demoOn` fails only once it has ended.
      if (port !== undefined || e.late || !anotherPort(retry, e.message)) throw e;
    }
  }
}

/** One try to start the demo on this port. */
async function demoOn(on, { cwd, env, limit }) {
  const server = spawn(process.execPath, ['--import', END_WITH_US, 'server.mjs', '--demo'], { cwd, env: { ...env, PORT: String(on) } });
  let wrote = '';
  let late;
  let slow = false;
  let look;
  await new Promise((resolve, reject) => {
    look = (c) => {
      wrote += c;
      if (wrote.includes('Agent board:')) resolve();
    };
    server.stdout.on('data', look);
    server.stderr.on('data', look);
    server.once('error', reject);
    // 'close' and not 'exit': by then everything it wrote is here.
    server.once('close', (code, signal) => {
      const how = slow ? `did not start within ${limit / 1000} seconds` : `stopped with ${code ?? signal}`;
      reject(Object.assign(new Error(`The demo ${how}. It wrote: ${wrote.trim() || '(nothing)'}`), { late: slow }));
    });
    late = setTimeout(() => {
      slow = true;
      server.kill('SIGKILL');
    }, limit);
  }).finally(() => clearTimeout(late));
  // Read on, or a full pipe stops the demo.
  server.stdout.off('data', look).resume();
  server.stderr.off('data', look).resume();
  return { server, port: on, url: `http://127.0.0.1:${on}` };
}
