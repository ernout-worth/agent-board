// What the tests through the screens need before they start. No import of Playwright, so `npm test` can check it.
const DEFAULT_PORT = 4390;
const BOARDS = [4317, 4318]; // the board itself and `npm run demo`

/** The port of the demo the tests start. AGENT_BOARD_E2E_PORT chooses another, never one of a board. */
export function e2ePort(env) {
  const port = Number(env.AGENT_BOARD_E2E_PORT || DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`AGENT_BOARD_E2E_PORT must be a port from 1024 to 65535, not "${env.AGENT_BOARD_E2E_PORT}".`);
  if (BOARDS.includes(port)) throw new Error(`Port ${port} belongs to the board. Choose another in AGENT_BOARD_E2E_PORT.`);
  return port;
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
