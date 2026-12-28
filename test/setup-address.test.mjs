// Whoever follows the setup gets the board from this repository, and not from the one it is based on.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const HERE = 'https://github.com/ernout-worth/agent-board';
const read = async (name) => (await readFile(new URL(`../${name}`, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
/** The addresses in the prompts to paste and in the clone lines, without `.git`. */
const addresses = (text) => ({
  prompt: [...text.matchAll(/It is here: (\S+)/g)].map((m) => m[1]),
  clone: [...text.matchAll(/^git clone (\S+)/gm)].map((m) => m[1].replace(/\.git$/, '')),
});

test('every prompt and every clone line of the setup name this repository', async () => {
  for (const [file, prompts, clones] of [['README.md', 1, 0], ['SETUP.md', 0, 1], ['GUIDE.md', 1, 1]]) {
    const { prompt, clone } = addresses(await read(file));
    assert.deepEqual(prompt, Array(prompts).fill(HERE), `${file}: the prompt to paste`);
    assert.deepEqual(clone, Array(clones).fill(HERE), `${file}: the git clone line`);
  }
});
