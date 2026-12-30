// The stand-ins of `gh` themselves: a test reads and changes them while a call of `gh` goes on. Everything is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { appendFile, mkdtemp, open, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { callsIn, checkRun, fakeGh, fakeGitHub, issue, onlyAsked, pull, status } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

test('a call that is only half written in the log is not read yet, and a broken line is still an error', async (t) => {
  for (const fake of [await fakeGh({}), await fakeGitHub()]) {
    t.after(() => removeTempDir(fake.bin));
    const log = join(fake.bin, 'calls.log');
    assert.deepEqual(await callsIn(log), [], 'no log yet');
    await appendFile(log, '{"a":["one"],"counts":true}\n{"a":["tw');
    assert.deepEqual((await fake.calls()).map((c) => c.a), [['one']]);
    await appendFile(log, 'o"],"counts":true}\n');
    assert.deepEqual((await fake.calls()).map((c) => c.a), [['one'], ['two']]);
    await appendFile(log, '{"a":\n{"a":["three"]}\n');
    await assert.rejects(fake.calls(), SyntaxError);
  }
});

// On Windows a file that is open can't be replaced, and the stand-in does not run there.
test('`set` puts a new file in the place of the old one, so a call that reads it gets one of the two whole', { skip: process.platform === 'win32' }, async (t) => {
  const fake = await fakeGitHub();
  t.after(() => removeTempDir(fake.bin));
  const file = join(fake.bin, 'state.json');
  const reader = await open(file);
  t.after(() => reader.close());
  await fake.set({ readme: '# Another, invented' });
  assert.equal(JSON.parse(await reader.readFile('utf8')).readme, '# Invented');
  const now = await open(file);
  t.after(() => now.close());
  assert.equal(JSON.parse(await now.readFile('utf8')).readme, '# Another, invented');
});

test('stand-in calls that save the state at the same moment all succeed, and leave a file that can be read', { skip: process.platform === 'win32' }, async (t) => {
  // A large state takes a while to write, so the calls are in each other's way.
  const fake = await fakeGitHub({ issues: [issue(1)], readme: 'x'.repeat(4_000_000) });
  t.after(() => removeTempDir(fake.bin));
  await Promise.all(Array.from({ length: 20 }, (_, i) => promisify(execFile)(join(fake.bin, 'gh'), ['issue', 'edit', '1', '--add-label', `invented-${i}`])));
  const state = JSON.parse(await readFile(join(fake.bin, 'state.json'), 'utf8'));
  assert.ok(state.issues[0].labels.nodes.length >= 1);
  assert.equal(state.readme.length, 4_000_000);
});

/** What `gh` of a stand-in prints on a question, as the board asks one. */
const answered = async (fake, question, vars = [], env = {}) => JSON.parse((await promisify(execFile)(join(fake.bin, 'gh'), ['api', 'graphql', '-f', `query=${question}`, ...vars], { env: { ...process.env, ...env } })).stdout).data;

test('asked for only the number, both stand-ins give only that, of a pull request and of an issue, in a list and by itself', { skip: process.platform === 'win32' }, async (t) => {
  for (const make of [fakeGh, fakeGitHub]) {
    const fake = await make({ isPrivate: true, issues: [issue(1)], prs: [pull(5)] });
    t.after(() => removeTempDir(fake.bin));
    const lists = await answered(fake, 'query{repository(owner:"o",name:"r"){issues(first:10){nodes{number}} pullRequests(first:10){nodes{number}}}}');
    assert.deepEqual(lists, { repository: { issues: { nodes: [{ number: 1 }] }, pullRequests: { nodes: [{ number: 5 }] } } }, make.name);
    for (const [field, number] of [['issue', 1], ['pullRequest', 5]]) {
      const one = await answered(fake, `query($n:Int!){repository(owner:"o",name:"r"){${field}(number:$n){number}}}`, ['-F', `n=${number}`]);
      assert.deepEqual(one, { repository: { [field]: { number } } }, `${make.name}, ${field}`);
    }
  }
});

test('a list that is longer than one page gives a cursor, and the rest after it, in both stand-ins', { skip: process.platform === 'win32' }, async (t) => {
  for (const make of [fakeGh, fakeGitHub]) {
    const fake = await make({ isPrivate: true, prs: [pull(1), pull(2), pull(3)] });
    t.after(() => removeTempDir(fake.bin));
    const question = 'query($after:String){repository(owner:"o",name:"r"){pullRequests(first:2,after:$after){pageInfo{hasNextPage endCursor} nodes{number}}}}';
    const first = (await answered(fake, question)).repository.pullRequests;
    assert.deepEqual(first, { pageInfo: { hasNextPage: true, endCursor: '2' }, nodes: [{ number: 1 }, { number: 2 }] }, make.name);
    const rest = (await answered(fake, question, ['-f', `after=${first.pageInfo.endCursor}`])).repository.pullRequests;
    assert.deepEqual([rest.pageInfo.hasNextPage, rest.nodes], [false, [{ number: 3 }]], make.name);
  }
});

test('a field under another name, a fragment, `first` and `last` give what GitHub would give', () => {
  const data = { one: { number: 7, title: 'Invented', labels: { nodes: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] }, contexts: { nodes: [checkRun('build', 'SUCCESS'), status('lint', 'SUCCESS')] } } };
  assert.deepEqual(onlyAsked('query{kept:one{n:number labels(first:2){pageInfo{hasNextPage} nodes{name}}}}', data), { kept: { n: 7, labels: { pageInfo: { hasNextPage: true }, nodes: [{ name: 'a' }, { name: 'b' }] } } });
  assert.deepEqual(onlyAsked('query{one{labels(first:3){pageInfo{hasNextPage} nodes{name}}}}', data).one.labels.pageInfo, { hasNextPage: false });
  assert.deepEqual(onlyAsked('query{one{labels(last:1){nodes{name}}}}', data).one.labels, { nodes: [{ name: 'c' }] });
  assert.deepEqual(onlyAsked('query{one{contexts(first:9){nodes{... on CheckRun{name conclusion} ... on StatusContext{context}}}}}', data).one.contexts, { nodes: [{ name: 'build', conclusion: 'SUCCESS' }, { context: 'lint' }] });
  // The board asks the default branch twice in one question: once for its name, once for its checks.
  assert.deepEqual(onlyAsked('query{one{labels(first:3){nodes{name}}} one{number labels(first:3){pageInfo{hasNextPage}}}}', data).one, { labels: { nodes: [{ name: 'a' }, { name: 'b' }, { name: 'c' }], pageInfo: { hasNextPage: false } }, number: 7 });
  // A function gets the words between the parentheses, so one field can be asked twice.
  assert.deepEqual(onlyAsked('query{a:echo(first:1) b:echo(first:2)}', { echo: (args) => args }), { a: '(first:1)', b: '(first:2)' });
});

test('a field that is asked for and not invented is refused by name, so the test fails', { skip: process.platform === 'win32' }, async (t) => {
  assert.throws(() => onlyAsked('query{one{nodes{number}}}', { one: { nodes: [{}] } }), /one\.nodes\.number/);
  // No value is not the same: GitHub gives null for that too.
  assert.deepEqual(onlyAsked('query{one{number}}', { one: { number: null } }), { one: { number: null } });
  for (const make of [fakeGh, fakeGitHub]) {
    const fake = await make({ isPrivate: true, prs: [pull(5)] });
    t.after(() => removeTempDir(fake.bin));
    const refused = join(fake.bin, 'refused');
    await assert.rejects(answered(fake, 'query{repository(owner:"o",name:"r"){pullRequests(first:1){nodes{numbre}}}}', [], { AGENT_BOARD_GH_REFUSED: refused }), /numbre/);
    assert.match(await readFile(refused, 'utf8'), /repository\.pullRequests\.nodes\.numbre/, make.name);
  }
});

test('the stand-in of `fakeGh` writes a refusal down also for a program that was started with an environment of its own', { skip: process.platform === 'win32' }, async (t) => {
  const own = process.env.AGENT_BOARD_GH_REFUSED;
  // Assigning `undefined` would leave the text "undefined" behind.
  t.after(() => (own === undefined ? delete process.env.AGENT_BOARD_GH_REFUSED : (process.env.AGENT_BOARD_GH_REFUSED = own)));
  const dir = await mkdtemp(join(tmpdir(), 'refused-'));
  t.after(() => removeTempDir(dir));
  // The log of this run stays out of it: the one the stand-in is made with is read here.
  const made = join(dir, 'refused');
  process.env.AGENT_BOARD_GH_REFUSED = made;
  const fake = await fakeGh({ isPrivate: true, prs: [pull(5)] });
  t.after(() => removeTempDir(fake.bin));
  await assert.rejects(promisify(execFile)(join(fake.bin, 'gh'), ['api', 'graphql', '-f', 'query=query{repository{pullRequests(first:1){nodes{numbre}}}}'], { env: {} }), /numbre/);
  assert.match(await readFile(made, 'utf8'), /numbre/);
});
