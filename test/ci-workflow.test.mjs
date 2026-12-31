// What GitHub runs for this repository (AB-318): every action pinned, no more rights than reading the code, no secret.
// The files are read as text: `npm test` installs nothing that reads YAML.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';

const DIR = new URL('../.github/workflows/', import.meta.url);
const files = await Promise.all((await readdir(DIR)).filter((f) => /\.ya?ml$/.test(f)).map(async (name) => ({ name, text: (await readFile(new URL(name, DIR), 'utf8')).replace(/\r/g, '') })));
/** The lines that say something: without comments and empty lines. */
const lines = (text) => text.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
/** The jobs of a workflow, by name. */
const jobs = (text) => Object.fromEntries(lines(text).join('\n').split(/^jobs:$/m)[1].split(/^  (?=[\w-]+:$)/m).filter((b) => b.trim()).map((b) => [b.slice(0, b.indexOf(':')), b]));

test('every action is pinned to a full commit, and a checkout keeps no credentials', () => {
  assert.ok(files.length);
  for (const { name, text } of files) {
    const used = lines(text).filter((l) => /\buses\b/.test(l));
    assert.ok(used.length, name);
    for (const l of used) assert.match(l, /^\s*(- )?uses: [\w./-]+@[0-9a-f]{40}( #.*)?$/, `${name}: ${l}`);
    for (const [job, body] of Object.entries(jobs(text))) {
      const checkouts = body.match(/uses: actions\/checkout@/g)?.length ?? 0;
      assert.equal(body.match(/persist-credentials: false/g)?.length ?? 0, checkouts, `${name}: ${job}`);
    }
  }
});

test('no job has more rights than reading the code, and no secret is used', () => {
  for (const { name, text } of files) {
    const said = lines(text);
    const at = said.indexOf('permissions:');
    assert.equal(said.filter((l) => l.includes('permissions')).length, 1, name);
    assert.deepEqual([said[at + 1], /^\S/.test(said[at + 2])], ['  contents: read', true], name);
    assert.doesNotMatch(said.join('\n'), /\bsecrets\b|github\.token|GITHUB_TOKEN|pull_request_target/i, name);
  }
});

test('the tests through the screens are a job of their own, with a time limit and no way to hide a failure', () => {
  const all = jobs(files.find((f) => f.name === 'test.yml').text);
  const [name] = Object.keys(all).filter((k) => /- run: npm run e2e$/m.test(all[k]));
  assert.equal(name, 'e2e');
  assert.match(all.e2e, /^    name: Screens$/m);
  assert.match(all.e2e, /^    timeout-minutes: ([1-9]|1\d|20)$/m);
  assert.match(all.e2e, /- run: google-chrome --version\n/);
  // The only conditions: none skips the tests on a pull request or a push, and only the upload waits for a failure.
  assert.deepEqual(all.e2e.split('\n').filter((l) => /\bif:/.test(l)), ["    if: github.event_name != 'schedule'", '        if: failure()']);
  assert.match(all.e2e, /upload-artifact@[0-9a-f]{40}[^\n]*\n        if: failure\(\)\n/);
  assert.doesNotMatch(all.e2e, /continue-on-error|--retries|\|\| true/);
  assert.match(all.e2e, /name: screens-that-failed-\$\{\{ github\.run_attempt \}\}\n/);
});
