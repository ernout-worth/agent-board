// `npm run e2e`: a browser walks through the screens of the demo. A plain object, so `npm test` can read it without an install.
import { e2ePort, LOCAL_ONLY } from './e2e/setup.mjs';

const port = e2ePort(process.env);
const url = `http://127.0.0.1:${port}`;

export default {
  testDir: 'e2e',
  testMatch: '*.e2e.mjs',
  globalSetup: './e2e/chrome.mjs',
  reporter: 'list',
  // The Chrome that is already on this computer, headless and with a profile of its own.
  use: { baseURL: url, channel: 'chrome', launchOptions: { args: LOCAL_ONLY } },
  projects: [
    { name: 'wide', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'narrow', use: { viewport: { width: 390, height: 844 } } },
  ],
  // Always a demo of its own: a port that is taken is an error, never a server to reuse.
  webServer: { command: 'node server.mjs --demo', url, reuseExistingServer: false, env: { PORT: String(port), AGENT_BOARD_DEMO_STILL: '1' } },
};
