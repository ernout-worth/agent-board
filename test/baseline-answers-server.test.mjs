// Epic: Documenten (AB-348): the click on a question about a baseline, against the board's own server, and that nothing of an
// answer leaves the computer. Everything here is invented; GitHub is the fake of board-on-fake.mjs.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { board, ready, sleep } from './board-on-fake.mjs';
import { startServer } from './free-port.mjs';
import { runWatch } from './ports.mjs';

const run = promisify(execFile);
const TEXT = ['# Security baselines', '', 'Compared: 2026-03-10, by the security specialist.', '', '## [Invented List](https://example.test/list), edition 2025',
  '- A1 [Item one](https://example.test/1): not looked at', '  <!-- Question: Who may join? Why: The code shows no step for it. -->',
  '- A2 [Item two](https://example.test/2): not looked at', '  <!-- Question: Who may leave? Why: The code shows no step for it. -->', ''].join('\n');
const KEY = `ghp_${'a1b2'.repeat(6)}`;

const files = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));

async function started(t, { roles = ['security'], isPrivate = true } = {}) {
  const b = await board(t, { roles, start: { ...ready(), baselines: TEXT, isPrivate } });
  let said = '';
  for (const stream of [b.server.stdout, b.server.stderr]) stream.on('data', (c) => (said += c));
  const answer = (code, question, more = {}) => ({ action: 'save', version: 'b1', baseline: 'Invented List', edition: '2025', code, question, words: 'The owner.', keep: 'file', ...more });
  const kept = () => files(join(b.dir, 'data', 'p', 'baseline-answers'));
  return { ...b, answer, kept, said: () => said };
}
const ONE = ['A1', 'Who may join?'];
const TWO = ['A2', 'Who may leave?'];

test('only the board’s own page, as JSON, saves an answer, and the page then holds it', async (t) => {
  const b = await started(t);
  assert.equal((await b.get()).baselineAnswers, undefined);
  const raw = (headers) => fetch(`${b.base}/api/projects/p/baseline-answer`, { method: 'POST', headers: { 'content-type': 'application/json', origin: b.base, ...headers }, body: JSON.stringify(b.answer(...ONE)) });
  assert.equal((await raw({ origin: 'http://example.test' })).status, 403);
  assert.equal((await raw({ 'content-type': 'text/plain' })).status, 403);
  assert.equal((await b.post('baseline-answer', b.answer(...ONE, { version: 'b0' }))).status, 409);
  assert.deepEqual(await b.kept(), []);
  // What the first page asked beside itself can still be on its way: count once it is quiet.
  let calls = 0;
  for (let seen = -1; seen !== calls; await sleep(700)) [seen, calls] = [calls, (await b.fake.calls()).length];
  const saved = await b.post('baseline-answer', b.answer(...ONE));
  assert.deepEqual([saved.status, JSON.parse(saved.text).message], [200, 'Answer saved.']);
  // The click asks nothing of GitHub.
  assert.equal((await b.fake.calls()).length, calls);
  assert.deepEqual((await b.get()).baselineAnswers.map((r) => r.words), ['The owner.']);
});

for (const [what, over, said] of [['a public repository', { isPrivate: false }, /private repository/], ['a project without the security specialist', { roles: [] }, /specialist is not on/]]) {
  test(`for ${what} a click is refused, saves nothing and the page holds no answer`, async (t) => {
    const b = await started(t, over);
    await b.get();
    const refused = await b.post('baseline-answer', b.answer(...ONE));
    assert.equal(refused.status, 409);
    assert.match(refused.text, said);
    assert.deepEqual(await b.kept(), []);
    // Neither one that was saved while it still could.
    const dir = join(b.dir, 'data', 'p', 'baseline-answers');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '1.json'), JSON.stringify({ kind: 'answer', baseline: 'Invented List', edition: '2025', code: 'A1', question: 'Who may join?', words: 'The owner.', day: '2026-03-20', keep: 'here' }));
    assert.equal((await b.get()).baselineAnswers, undefined);
  });
}

test('before the project was read a click is refused', async (t) => {
  const b = await started(t);
  const refused = await b.post('baseline-answer', b.answer(...ONE));
  assert.equal(refused.status, 409);
  assert.match(refused.text, /has not been read/);
});

test('what was read before the board started is not enough to save on', async (t) => {
  const first = await started(t);
  await first.get();
  // The reading is kept on disk, for the next start.
  const saved = join(first.dir, 'data', 'p', 'github', 'last.json');
  for (let i = 0; i < 100 && !(await access(saved).then(() => true, () => false)); i++) await sleep(100);
  const gone = new Promise((resolve) => first.server.once('exit', resolve));
  first.server.kill();
  await gone;
  // The next start shows that reading while GitHub is still being asked.
  await first.fake.set({ slow: 20_000 });
  const { server, port } = await startServer({ cwd: first.dir, env: first.env });
  t.after(() => server.kill());
  const base = `http://127.0.0.1:${port}`;
  const shown = await (await fetch(`${base}/api/projects/p`)).json();
  assert.equal(shown.privateRepo, true);
  const res = await fetch(`${base}/api/projects/p/baseline-answer`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(first.answer(...ONE)) });
  assert.equal(res.status, 409);
  assert.match(await res.text(), /has not been read from GitHub since the board started/);
  assert.deepEqual(await first.kept(), []);
});

test('nothing of an answer leaves the computer: not to GitHub, not to another file, the server’s output or team.mjs', async (t) => {
  const b = await started(t);
  await b.get();
  for (const [at, keep, word] of [[ONE, 'file', 'Zebraword'], [TWO, 'here', 'Quokkaword']]) assert.equal((await b.post('baseline-answer', b.answer(...at, { words: `${word} decides.`, keep }))).status, 200);
  // A refused one too.
  assert.equal((await b.post('baseline-answer', b.answer(...ONE, { words: `Wombatword ${KEY}` }))).status, 409);
  await b.get('?refresh');
  await (await fetch(`${b.base}/api/overview?refresh`)).text();
  const words = /Zebraword|Quokkaword|Wombatword|a1b2a1b2/;
  const options = { cwd: b.dir, env: b.env };
  const said = (out) => `${out.stdout}${out.stderr}`;
  for (const command of ['status', 'open', 'baselines']) assert.doesNotMatch(said(await run(process.execPath, ['team.mjs', command, 'p'], options).catch((e) => e)), words, command);
  // It goes on until something is asked, so it gets a few seconds and is then ended here.
  assert.doesNotMatch(said(await runWatch(['p'], { ...options, timeout: 6000, killSignal: 'SIGKILL' }).catch((e) => e)), words, 'while it waits');
  assert.doesNotMatch(JSON.stringify(await b.fake.calls()), words);
  assert.doesNotMatch(b.said(), words);
  const holding = [];
  for (const file of await files(join(b.dir, 'data'))) if (words.test(await readFile(file, 'utf8'))) holding.push(relative(join(b.dir, 'data'), file).split(sep).join('/'));
  assert.deepEqual(holding.sort(), ['p/baseline-answers/1.json', 'p/baseline-answers/2.json']);
  assert.match(JSON.stringify(await b.get()), /Zebraword[\s\S]*Quokkaword/);
});
