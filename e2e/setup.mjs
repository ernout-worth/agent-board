// What the tests through the screens need before they start, and the start of their demo (`node e2e/setup.mjs`). No
// import of Playwright, so `npm test` can check it.
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { freePort } from '../test/ports.mjs';

const BOARDS = [4317, 4318]; // the board itself and `npm run demo`
/** How often another port is tried, when the one that was found is taken before the demo has it. */
const AGAIN = 3;

/** The port AGENT_BOARD_E2E_PORT chooses, never one of a board; null without it: the run then looks for a free one. */
export function e2ePort(env) {
  if (!env.AGENT_BOARD_E2E_PORT) return null;
  const port = Number(env.AGENT_BOARD_E2E_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`AGENT_BOARD_E2E_PORT must be a port from 1024 to 65535, not "${env.AGENT_BOARD_E2E_PORT}".`);
  if (BOARDS.includes(port)) throw new Error(`Port ${port} belongs to the board. Choose another in AGENT_BOARD_E2E_PORT.`);
  return port;
}

/** What the demo of the tests says once it listens. Playwright puts the port in AGENT_BOARD_E2E_FOUND, for every worker. */
export const listening = (port) => `The demo of the tests listens on port ${port}.`;
export const LISTENING = /The demo of the tests listens on port (?<agent_board_e2e_found>\d+)\./;

/** The demo on one port: the running program, or null when another program has that port. */
function startServer(port, env) {
  return new Promise((done, failed) => {
    const server = spawn(process.execPath, ['server.mjs', '--demo'], { cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let said = '';
    let errors = '';
    server.stdout.on('data', (d) => {
      said += d;
      if (said.includes('Agent board: ')) done(server);
    });
    server.stderr.on('data', (d) => {
      errors += d;
      process.stderr.write(d);
    });
    server.once('error', failed);
    server.once('close', (code) => (errors.includes(`Port ${port} is in use`) ? done(null) : failed(new Error(`The demo of the tests stopped with ${code}.`))));
  });
}

/** Starts the demo of the tests: always a program of its own, so a run never uses a demo that someone else started. */
export async function startDemo(env, { start = startServer, ask } = {}) {
  const chosen = e2ePort(env);
  for (let again = 0; ; again++) {
    let port = chosen;
    while (!port || (!chosen && BOARDS.includes(port))) port = await freePort(ask);
    const server = await start(port, env);
    if (server) return { port, server };
    if (chosen) throw new Error(`Port ${port} is in use. Choose another in AGENT_BOARD_E2E_PORT, or leave it out.`);
    if (again === AGAIN) throw new Error(`The demo of the tests found no free port: ${AGAIN + 1} times another program took it first.`);
  }
}

/** Chrome looks up no name and uses no proxy, so it reaches nothing but this computer. */
export const LOCAL_ONLY = ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--no-proxy-server'];

export const NO_CHROME = 'Google Chrome is not on this computer: install it yourself, then run npm run e2e again (it downloads no browser).';

/** Starts the browser once. Without Chrome the message is one sentence, without Playwright's advice to download one. */
export async function checkChrome(launch) {
  let browser;
  try {
    browser = await launch({ channel: 'chrome', args: LOCAL_ONLY });
  } catch (e) {
    if (!/distribution 'chrome' is not found/i.test(e.message)) throw e;
    const error = new Error(NO_CHROME);
    error.stack = NO_CHROME;
    throw error;
  }
  await browser.close();
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { port, server } = await startDemo(process.env);
  server.on('exit', (code) => process.exit(code ?? 1));
  console.log(listening(port));
}
