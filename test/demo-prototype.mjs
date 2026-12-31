// The invented prototype of the demo shop (AB-121): one page, on this computer only. You start it yourself, with
// `node test/demo-prototype.mjs`; the board only sees that something runs on its port.
import { realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

/** Not a port of the board or of its demo. */
export const PROTOTYPE_PORT = 4411;

const PAGE = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark"><title>Demo shop, prototype</title>
<body style="font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 30rem; padding: 0 1rem">
<h1>Demo shop</h1><p>An invented prototype. Nothing here is sold, kept or sent.</p>
<ul><li>A wooden spoon, € 4</li><li>A blue mug, € 9</li></ul></body></html>`;

// Also through a linked folder: Node names the module by where it really is.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE))
    .listen(PROTOTYPE_PORT, '127.0.0.1', () => console.log(`The prototype of the demo shop: http://localhost:${PROTOTYPE_PORT} (stop it with Ctrl+C)`));
}
