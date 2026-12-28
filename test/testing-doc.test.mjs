// docs/testing.md tells the tester how to start this board with invented data, and what never to open.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const read = async (name) => (await readFile(new URL(`../${name}`, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
const HEADINGS = ['Start', 'Screens', 'Tests', 'Never'];
/** The text under `## <heading>`, up to the next heading of that level; null when the heading is not there. */
const under = (text, heading) => text.match(new RegExp(`^## ${heading}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'))?.[1] ?? null;

test('docs/testing.md and its template have the four headings', async () => {
  for (const file of ['docs/testing.md', 'team/templates/testing.md']) {
    const text = await read(file);
    for (const heading of HEADINGS) assert.ok(under(text, heading)?.trim(), `${file}: "## ${heading}" is missing or empty`);
  }
});

test('the board of the user, on port 4317, is under Never', async () => {
  assert.match(under(await read('docs/testing.md'), 'Never'), /127\.0\.0\.1:4317/);
});

test('Start gives a still demo on a port of its own, and names no address but 127.0.0.1', async () => {
  const text = await read('docs/testing.md');
  const start = under(text, 'Start');
  const [, port] = start.match(/^PORT=(\d+) AGENT_BOARD_DEMO_STILL=1 node server\.mjs --demo$/m) ?? [];
  assert.ok(port && !['4317', '4318'].includes(port), 'the command under Start needs a port that is not one of a board');
  assert.ok(start.includes(`http://127.0.0.1:${port}`));
  const [, powershell] = start.match(/^\$env:PORT=(\d+); \$env:AGENT_BOARD_DEMO_STILL=1; node server\.mjs --demo$/m) ?? [];
  assert.equal(powershell, port, 'the PowerShell command under Start needs the same still demo on the same port');
  for (const [, host] of text.matchAll(/https?:\/\/([^/:\s)]+)/g)) assert.equal(host, '127.0.0.1');
});

// Windows PowerShell 5.1 does not know `&&`.
test('no command in docs/testing.md joins two commands with &&', async () => {
  assert.doesNotMatch(await read('docs/testing.md'), /&&/);
});
