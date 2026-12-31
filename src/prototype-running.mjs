// Whether something takes the connection on the port of a prototype (AB-121). The server connects to this computer only, closes
// at once, sends nothing and reads nothing: nothing of the prototype is asked, kept or shown. It starts and stops nothing.
import { connect } from 'node:net';
import { isPrototypePort } from './prototype.mjs';

/** Both are this computer. No address ever comes from a file. */
const HOSTS = ['127.0.0.1', '::1'];
const WAIT_MS = 300;
const EVERY_MS = 5000;

/** Whether `host` takes a connection on `port` within `ms`. A refusal, any other error and the time running out are all no. */
function takes(host, port, open, ms) {
  return new Promise((resolve) => {
    const socket = open({ host, port });
    const done = (yes) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(yes);
    };
    const timer = setTimeout(done, ms, false);
    // With nothing on a port of the range for outgoing connections, a connection can get that port as its own and connect to
    // itself: that is nothing running.
    socket.once('connect', () => done(socket.localPort !== port));
    socket.on('error', () => done(false));
  });
}

/**
 * Gives `withRunning(data)`: the data of one project as its page gets it, with `prototypeView.running`, the port that something
 * runs on, only when it does. Looked at most once in 5 seconds per project; in between the answer of the same port holds.
 * `ownPorts()` are the board's, which it never connects to.
 */
export function createLooker({ ownPorts, open = connect, ms = WAIT_MS, now = () => performance.now() }) {
  const last = new Map(); // project id -> { port, at, answer }
  return async function withRunning(data) {
    const view = data.prototypeView;
    // Without its folder the page doesn't say how to open it.
    const port = view?.there ? view.start?.port : null;
    if (!isPrototypePort(port, ownPorts())) return data;
    let seen = last.get(data.id);
    if (seen?.port !== port || now() - seen.at >= EVERY_MS) {
      seen = { port, at: now(), answer: Promise.all(HOSTS.map((host) => takes(host, port, open, ms))).then((all) => all.includes(true)) };
      last.set(data.id, seen);
    }
    return (await seen.answer) ? { ...data, prototypeView: { ...view, running: port } } : data;
  };
}
