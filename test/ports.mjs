// A port and the way a server ends, for a test that may not load Node's test runner: a browser test has a runner of its
// own, and with both in one process a small error just after a test ends the whole run. `free-port.mjs` is for the rest.
import { createServer } from 'node:net';

// The server's input closes when the test run is gone, also one that was killed, and that ends the server.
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
