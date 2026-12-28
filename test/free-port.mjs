// How a test gets its port and starts the board's server. Test runs that happen at the same time on one computer must not
// take each other's port, so no test picks a number itself.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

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

const RETRIES = 3;
/** How long a server gets to write its start line. */
const START_LIMIT = 15_000;

/**
 * Starts a server on a free port and waits for its "Agent board:" line. Was the port taken after all, then it tries
 * another one, at most three times. A server that stops for any other reason fails at once, with what it said.
 * A server that writes no start line within `limit` is stopped here, and the failure holds what it wrote.
 * The caller stops `server`; `stderr()` gives what it wrote there until now.
 */
export async function startServer({ args = ['server.mjs'], cwd, env = process.env, pick = freePort, limit = START_LIMIT }) {
  for (let retry = 0; ; retry++) {
    const port = await pick();
    const server = spawn(process.execPath, args, { cwd, env: { ...env, PORT: String(port) } });
    let stdout = '';
    let stderr = '';
    let late;
    server.stderr.on('data', (c) => (stderr += c));
    const code = await new Promise((resolve, reject) => {
      const look = (c) => {
        stdout += c;
        if (!/Agent board:/.test(stdout)) return;
        server.stdout.off('data', look).resume(); // read on, or a full pipe stops the server
        resolve(null);
      };
      server.stdout.on('data', look);
      server.once('error', reject);
      server.once('close', (exit, signal) => resolve(exit ?? signal));
      late = setTimeout(() => resolve('late'), limit);
    }).finally(() => clearTimeout(late));
    if (code === 'late') {
      // SIGKILL: a server that hangs may not listen to a polite stop.
      const gone = server.exitCode === null && server.signalCode === null && new Promise((resolve) => server.once('exit', resolve));
      server.kill('SIGKILL');
      await gone;
      server.stdout.destroy();
      server.stderr.destroy();
      throw new Error(`The server did not start within ${limit / 1000} seconds. It wrote: ${`${stdout}${stderr}`.trim() || '(nothing)'}`);
    }
    if (code === null) return { server, port, stderr: () => stderr };
    if (retry === RETRIES || !/Port \d+ is in use/.test(stderr)) throw new Error(`The server stopped with ${code}: ${stderr.trim() || '(nothing on stderr)'}`);
  }
}
