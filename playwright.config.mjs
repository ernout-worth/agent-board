// `npm run e2e`: a browser walks through the screens of the demo. A plain object, so `npm test` can read it without an install.
import { e2ePort, LISTENING, LOCAL_ONLY } from './e2e/setup.mjs';

// Without a chosen port the demo finds one and says which. Every worker reads this file after that, so it has it too;
// the process that starts the demo reads it before, and opens no page.
const url = `http://127.0.0.1:${e2ePort(process.env) ?? process.env.AGENT_BOARD_E2E_FOUND ?? 0}`;

export default {
  testDir: 'e2e',
  testMatch: '*.e2e.mjs',
  globalSetup: './e2e/chrome.mjs',
  reporter: 'list',
  // On GitHub a `test.only` that was left in fails the run: else that one test runs alone and the check is green.
  forbidOnly: !!process.env.CI,
  // The Chrome that is already on this computer, headless and with a profile of its own.
  // On GitHub (CI is set there) a failed test keeps its trace and a screenshot, which the job saves. No snapshots in the
  // trace: for those Playwright puts a script in every frame, and the designs' sandboxed frames report that as an error.
  use: { baseURL: url, channel: 'chrome', launchOptions: { args: LOCAL_ONLY }, ...(process.env.CI ? { trace: { mode: 'retain-on-failure', snapshots: false }, screenshot: 'only-on-failure' } : {}) },
  projects: [
    { name: 'wide', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'narrow', use: { viewport: { width: 390, height: 844 } } },
  ],
  // Always a demo of its own: it waits for what that one program says, never for whatever answers on a port.
  webServer: { command: 'node e2e/setup.mjs', wait: { stdout: LISTENING }, env: { AGENT_BOARD_DEMO_STILL: '1' } },
};
