// Epic: Vragen bij een baseline beantwoorden op het bord (AB-349): the whole way of an answer, on the board's own server with
// the stand-in for GitHub. One answer is for the project's file and one stays here; each holds a word that is nowhere else,
// and this looks where each word turns up. Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { board, later, ready, sleep } from './board-on-fake.mjs';
import { runWatch } from './ports.mjs';

const run = promisify(execFile);
const TEXT = ['# Security baselines', '', 'Compared: 2026-03-10, by the security specialist.', '', '## [Invented List](https://example.test/list), edition 2025',
  '- A1 [Item one](https://example.test/1): not looked at', '  <!-- Question: Who may join? Why: The code shows no step for it. -->',
  '- A2 [Item two](https://example.test/2): not looked at', '  <!-- Question: Who may leave? Why: The code shows no step for it. -->', ''].join('\n');
const SENT = 'Quibblefish';
const STAYS = 'Zanzibarroot';

const files = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));

test('a word that stays here reaches nothing, and one for the file only the request, the file, its own record and the page', async (t) => {
  const b = await board(t, { roles: ['security'], start: { ...ready(), baselines: TEXT } });
  let server = '';
  for (const stream of [b.server.stdout, b.server.stderr]) stream.on('data', (c) => (server += c));
  const options = { cwd: b.dir, env: b.env };
  let team = '';
  const heard = (out) => (team += `${out.stdout}${out.stderr}`);
  const ask = async (...args) => heard(await run(process.execPath, ['team.mjs', ...args], options).catch((e) => e));
  const watch = async () => heard(await runWatch(['p'], { ...options, timeout: 6000, killSignal: 'SIGKILL' }).catch((e) => e));
  const posted = async (path, body) => {
    const res = await b.post(path, body);
    assert.equal(res.status, 200, `${path}: ${res.text}`);
  };
  const saved = async () => {
    for (const [code, question, words, keep] of [['A1', 'Who may join?', `${SENT} opens the door.`, 'file'], ['A2', 'Who may leave?', `${STAYS} closes it.`, 'here']]) {
      await posted('baseline-answer', { action: 'save', version: 'b1', baseline: 'Invented List', edition: '2025', code, question, words, keep });
    }
  };
  const send = async () => posted('baseline-send', { version: 'b1', lines: (await b.get()).baselineSend });
  const requests = async () => Promise.all((await files(join(b.dir, 'data', 'p', 'requests'))).map(async (f) => JSON.parse(await readFile(f, 'utf8'))));

  // The board reads GitHub again, until it shows what is expected.
  const again = async (there) => {
    for (let i = 0; ; i++) {
      const page = await (await fetch(`${b.base}/api/projects/p?refresh=1`)).json();
      if (there(page)) return page;
      assert.ok(i < 50, `the board never showed it: ${JSON.stringify(page.requests)} ${page.error ?? ''}`);
      await sleep(200);
    }
  };

  await b.get();
  await saved();
  await send();
  await watch();
  await ask('start', 'security', 'p', 'request', '1');
  await ask('request-taken', 'p', '1');
  const own = join(b.dir, 'security-baselines.md');
  await writeFile(own, TEXT);
  await ask('baselines', 'p', own, 'answers', '1');
  await ask('baselines', 'p', own);
  const written = await readFile(own, 'utf8');
  await ask('request-pr', 'p', '1', '9');
  // Closed without a merge: both are "Not sent yet" again, and are sent again.
  const pr = { ...ready().prs[0], number: 9, state: 'CLOSED', closedAt: later(), updatedAt: later() };
  await b.fake.set({ prs: [...ready().prs, pr] });
  // The command writes nothing for a request whose pull request was closed.
  assert.match((await run(process.execPath, ['team.mjs', 'baselines', 'p', own, 'answers', '1'], options).catch((e) => e)).stderr, /closed without a merge/);
  // A pull request that was closed sent nothing.
  assert.deepEqual((await again((page) => page.requests[0]?.state === 'closed')).baselineSentBefore, []);
  await send();
  await ask('status', 'p');
  await ask('open', 'p');
  await ask('request-taken', 'p', '2');
  await ask('request-pr', 'p', '2', '10');
  await b.fake.set({ prs: [...ready().prs, pr, { ...pr, number: 10, state: 'MERGED', mergedAt: later() }], baselines: written });
  await ask('status', 'p');
  const last = await again((p) => p.requests.length === 0);
  const page = JSON.stringify(last);
  assert.equal(last.baselineSentBefore.length, 2);

  // The command writes nothing for a number that is no request with answers, or when the repository became public.
  const refused = async (n) => {
    await writeFile(own, TEXT);
    const out = await run(process.execPath, ['team.mjs', 'baselines', 'p', own, 'answers', n], options).then((o) => o.stdout, (e) => e.stderr);
    assert.equal(await readFile(own, 'utf8'), TEXT, out);
    team += out;
    return out;
  };
  await writeFile(join(b.dir, 'data', 'p', 'requests', '3.json'), JSON.stringify({ n: 3, kind: 'check', tab: 'security', status: 'new', path: 'docs/security-baselines.md', title: 'Invented', text: 'Invented', at: '2026-03-20T12:00:00Z' }));
  assert.match(await refused('3'), /There is no request with answers 3/);
  const dropped = join(b.dir, 'data', 'p', 'requests', '1.json');
  await writeFile(dropped, JSON.stringify({ ...JSON.parse(await readFile(dropped, 'utf8')), status: 'dropped' }));
  assert.match(await refused('1'), /There is no request with answers 1/);
  await b.fake.set({ isPrivate: false });
  assert.match(await refused('2'), /GitHub does not say that the repository of .* is private/);
  await writeFile(own, written);

  assert.equal((await requests()).length, 3, team);
  const calls = await b.fake.calls();
  assert.equal(calls.filter((c) => c.a[0] === 'issue' && c.a[1] === 'create').length, 2);
  const where = async (word) => {
    const found = [];
    for (const f of [...await files(join(b.dir, 'data')), own]) if ((await readFile(f, 'utf8')).includes(word)) found.push(relative(b.dir, f).split(sep).join('/').replace(/\d+\.json$/, 'n.json'));
    return [...new Set(found)].sort();
  };
  for (const [what, text] of [['calls to gh', JSON.stringify(calls)], ['team.mjs', team], ['the server', server]]) {
    assert.ok(!text.includes(STAYS), `the word that stays is in ${what}`);
    assert.ok(!text.includes(SENT), `the word for the file is in ${what}`);
  }
  assert.deepEqual(await where(STAYS), ['data/p/baseline-answers/n.json']);
  assert.deepEqual(await where(SENT), ['data/p/baseline-answers/n.json', 'data/p/requests/n.json', 'security-baselines.md']);
  assert.ok(page.includes(STAYS) && page.includes(SENT));
  assert.match(written, new RegExp(`Who may join\\?[^\\n]*\\n  <!-- Answered by the user, [0-9-]+: “${SENT} opens the door\\.” -->`));
  assert.match(written, /Who may leave\?[^\n]*\n  <!-- Answered by the user, [0-9-]+\. The answer is not in this file\. -->/);
});
