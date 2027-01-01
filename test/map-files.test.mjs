// A map in more than one file: docs/map.md and one small file per ticket in docs/map/. Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import './no-github.mjs';
import { linkedAdr } from '../public/request.js';
import { parseMap } from '../public/map.js';
import { specsHtml } from '../public/specs.js';
import { createMemory } from '../src/github-memory.mjs';
import { readMap } from '../src/github.mjs';
import { joinMap, readMapFiles } from '../src/map-files.mjs';
import { mapOf, readFiles } from '../src/project.mjs';
import { requestFrom, requestInstructions } from '../src/requests.mjs';
import { startInstructions, statusText } from '../src/team.mjs';
import { fakeGitHub, OWNER } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const lines = (...all) => all.join('\n');

const MAIN = lines(
  '# When someone buys', '1. **Buy.** They buy.', '',
  '# Parts', '', '## Customer', 'Buys.', '- place: left, outside', '', '## Team', 'Builds it.', '- place: middle', '- steps: 1', '- does: Builds.', '',
  '# Decisions', '- [0001](adr/0001-name.md) Team: Why build? To sell.', '',
  '# Open questions', '- Team: Which colour?', '  - Blue.', '  - Green.',
);
const PIECES = [
  { name: 'AB-9.md', text: lines('# Parts', '## Team', 'Tests it too.', '- does: Tests.', '- from Customer: a wish [2]', '## Shop', 'Sells.', '- place: right') },
  { name: 'AB-10.md', text: lines('# When someone buys', '2. **Pay.** They pay.', '# Decisions', '- D10 Shop: Why a shop? See [the ADR](../adr/0002-shop.md).') },
  { name: 'AB-100.md', text: lines('# Decisions', '- [0002](../adr/0002-shop.md) Shop: Why open? To sell.', '# Open questions', '- Shop: How late?', '  - Nine.', '  - Ten.') },
];
const joined = (pieces = PIECES) => joinMap(MAIN, pieces);

/* ---------- one file stays as it is ---------- */

test('a map in one file is read as before, value for value', () => {
  const text = lines('<!-- a comment -->', '# When someone buys', '1. **Buy.** They buy.', '', '# Parts', '', '## Customer', 'Buys.', '- place: left, outside', '', '## Shop', 'Sells things.', 'All day.', '- place: middle', '- steps: 1', '- does: Sells.', '- from Customer: an order [1]', '', '# Decisions', '- [0001](adr/0001-name.md) Shop: Why sell? To live.', '', '# Open questions', '- Shop: Which colour? [0001]', '  - Recommendation: Blue.', '  - Green.');
  const part = (name, slug, line, more) => ({ name, slug, line, about: '', place: null, runs: null, outside: false, module: false, parent: null, steps: [], technical: [], does: [], never: [], inside: [], text: [], stories: [], ...more });
  assert.deepStrictEqual(parseMap(text), {
    flows: [{ title: 'When someone buys', steps: [{ id: '1', title: 'Buy.', text: 'They buy.' }] }],
    parts: [part('Customer', 'customer', 7, { about: 'Buys.', place: 'left', outside: true }), part('Shop', 'shop', 11, { about: 'Sells things. All day.', place: 'middle', steps: ['1'], does: ['Sells.'] })],
    links: [{ from: 'customer', to: 'shop', text: 'an order', step: '1' }],
    decisions: [{ id: '0001', url: 'adr/0001-name.md', parts: ['shop'], q: 'Why sell?', a: 'To live.', raw: '- [0001](adr/0001-name.md) Shop: Why sell? To live.' }],
    proposed: [],
    withdrawn: [],
    questions: [{ parts: ['shop'], text: 'Which colour?', ref: '0001', item: 'Shop: Which colour? [0001]', options: [{ text: 'Blue.', detail: '', advised: true }, { text: 'Green.', detail: '', advised: false }] }],
    problems: [],
  });
  assert.equal(joinMap(text, []), text);
});

test('the mistakes of a map in one file have the same words, without a file', () => {
  const text = lines('stray', '# When it happens', '1. **One.** Text.', '1. **Again.**', '# Parts', '## Shop', '- place: middle', '## Shop', '# Decisions', '- D1 Shop: Why? Because.', '- D1 Ghost: Why? Because.');
  assert.deepStrictEqual(parseMap(text).problems, [
    { line: 1, text: 'This line stands before the first heading.' },
    { line: 4, text: 'Step 1 is there twice.' },
    { line: 8, text: 'There are two parts called "Shop".' },
    { line: 11, text: 'Decision d1 is there twice.' },
    { line: 11, text: 'There is no part called "Ghost".' },
  ]);
});

/* ---------- more than one file ---------- */

test('the pieces make one map with docs/map.md, in the order of their names with numbers read as numbers', () => {
  const map = parseMap(joined());
  assert.deepEqual(map.problems, []);
  assert.deepEqual(map.parts.map((p) => p.name), ['Customer', 'Team', 'Shop']);
  const team = map.parts[1];
  assert.equal(team.about, 'Builds it. Tests it too.');
  assert.deepEqual(team.does, ['Builds.', 'Tests.']);
  assert.equal(team.place, 'middle');
  assert.deepEqual(map.links, [{ from: 'customer', to: 'team', text: 'a wish', step: '2' }]);
  assert.deepEqual(map.flows.map((f) => [f.title, f.steps.map((s) => s.id)]), [['When someone buys', ['1', '2']]]);
  assert.deepEqual(map.decisions.map((d) => [d.id, d.file]), [['0001', 'docs/map.md'], ['d10', 'docs/map/AB-10.md'], ['0002', 'docs/map/AB-100.md']]);
  assert.deepEqual(map.questions.map((q) => [q.text, q.file]), [['Which colour?', 'docs/map.md'], ['How late?', 'docs/map/AB-100.md']]);
  assert.deepEqual(joined().match(/AB-\d+\.md/g), ['AB-9.md', 'AB-10.md', 'AB-100.md']);
  for (const order of [[2, 0, 1], [2, 1, 0], [1, 2, 0]]) assert.equal(joined(order.map((i) => PIECES[i])), joined());
});

test('a mistake across files names the file and the line in it, and both files where two disagree', () => {
  const problems = parseMap(joinMap(MAIN, [{
    name: 'AB-2.md',
    text: lines('<!--', 'a comment keeps its lines', '-->', '# When someone buys', '1. **Buy again.**', '# Parts', '## Team', '- place: right', '## Ghost', '- to Nowhere: things', '# Decisions', '- [0001](../adr/0001-name.md) Team: Why build? Again.', '- D2 Nobody: Why? Because.'),
  }, { name: 'AB-3.md', text: lines('# Parts', '## Team', '- place: middle') }])).problems;
  const file = 'docs/map/AB-2.md';
  assert.deepStrictEqual(problems, [
    { line: 5, text: 'Step 1 is in two files: docs/map.md and docs/map/AB-2.md.', file },
    { line: 8, text: '"Team" has a different place in docs/map.md and in docs/map/AB-2.md.', file },
    { line: 9, text: '"Ghost" has no place. It is drawn in the middle.', file },
    { line: 10, text: 'There is no part called "Nowhere".', lost: true, file },
    { line: 12, text: 'Decision 0001 is in two files: docs/map.md and docs/map/AB-2.md.', file },
    { line: 13, text: 'There is no part called "Nobody".', file },
  ]);
});

test('a part twice in one piece is a mistake, and a comment never runs on into the next file', () => {
  const map = parseMap(joinMap(MAIN, [{ name: 'AB-2.md', text: lines('# Parts', '## Team', '## Team') }, { name: 'AB-3.md', text: '<!-- never closed' }, { name: 'AB-4.md', text: lines('# Decisions', '- D4 Team: Why? So.', '-->') }]));
  assert.deepEqual(map.problems[0], { line: 3, text: 'There are two parts called "Team".', file: 'docs/map/AB-2.md' });
  assert.equal(map.decisions.at(-1).id, 'd4');
});

test('a link in a piece leads where the same link in docs/map.md leads, and the line stays as written', () => {
  const [main, ten, hundred] = parseMap(joined()).decisions;
  assert.equal(main.url, 'adr/0001-name.md');
  assert.equal(hundred.url, 'adr/0002-shop.md');
  assert.equal(linkedAdr(hundred.url), 'docs/adr/0002-shop.md');
  assert.equal(ten.a, 'See [the ADR](adr/0002-shop.md).');
  assert.equal(hundred.raw, '- [0002](../adr/0002-shop.md) Shop: Why open? To sell.');
  const other = parseMap(joinMap(MAIN, [{ name: 'AB-2.md', text: lines('# Parts', '## Team', '- text: [a](../../README.md#x), [b](AB-3.md), [c](https://example.test/) and [d](#here)') }]));
  assert.deepEqual(other.parts[1].text, ['[a](../README.md#x), [b](map/AB-3.md), [c](https://example.test/) and [d](#here)']);
});

test('a link in a piece that can’t be read stays as written, and the rest of the map is there', () => {
  const odd = ['\\\\', '\\\\?\\C:\\x'];
  const map = parseMap(joinMap(MAIN, [{ name: 'AB-2.md', text: lines('# Parts', '## Team', ...odd.map((url) => `- text: [x](${url})`), '- does: Ships.') }]));
  assert.deepEqual(map.problems, []);
  assert.deepEqual(map.parts[1].text, odd.map((url) => `[x](${url})`));
  assert.deepEqual(map.parts[1].does, ['Builds.', 'Ships.']);
});

test('the `steps:` lines of two files are added up', () => {
  const map = parseMap(joinMap(MAIN, [{ name: 'AB-2.md', text: lines('# When someone buys', '2. **Pay.** They pay.', '# Parts', '## Team', '- steps: 2') }]));
  assert.deepEqual(map.problems, []);
  assert.deepEqual(map.parts[1].steps, ['1', '2']);
});

test('two charts with the same title in one file stay two charts', () => {
  const text = lines('# When someone buys', '1. **Buy.**', '# When someone buys', '2. **Pay.**');
  assert.deepEqual(parseMap(text).flows.map((f) => f.steps.map((s) => s.id)), [['1'], ['2']]);
});

test('two names with the same number, as AB-9 and AB-09, have one order whatever the disk says', () => {
  const both = [{ name: 'AB-9.md', text: 'nine' }, { name: 'AB-09.md', text: 'oh nine' }];
  assert.deepEqual(joinMap(MAIN, both).match(/AB-\d+\.md/g), ['AB-09.md', 'AB-9.md']);
  assert.equal(joinMap(MAIN, [...both].reverse()), joinMap(MAIN, both));
});

test('a question with a link in a piece is named as the file has it', () => {
  const [, question] = parseMap(joinMap(MAIN, [{ name: 'AB-2.md', text: lines('# Open questions', '- Team: Is [this](../adr/0002-shop.md) right?') }])).questions;
  assert.equal(question.text, 'Is [this](adr/0002-shop.md) right?');
  assert.equal(question.item, 'Team: Is [this](../adr/0002-shop.md) right?');
});

/* ---------- requests from the board ---------- */

const docs = [{ id: 'adr', docs: [{ path: 'docs/adr/0002-shop.md' }] }];
const map = { text: joined(), version: 'v', folder: true };
const settings = JSON.parse(readFileSync(new URL('../team/settings.json', import.meta.url), 'utf8'));
const project = { id: 'demo', repo: 'example/demo', name: 'Demo', dir: '/demo' };
const told = (request) => {
  const { then, prompt } = startInstructions({ role: 'architect', project, settings, boardDir: '/b', target: {}, request: { ...request, status: 'new' } });
  return then?.message ?? prompt;
};

test('the instructions for changing, withdrawing and answering name the file the thing is in', () => {
  const line = parseMap(map.text).decisions[2].raw;
  for (const kind of ['change', 'withdraw']) {
    const request = requestFrom({ docs, map, body: { kind, tab: 'specs', decision: '0002', line, text: 'Another answer.' } });
    assert.equal(request.path, 'docs/map/AB-100.md', kind);
    assert.equal(request.linked, 'docs/adr/0002-shop.md', kind);
    assert.match(told(request), /`docs\/map\/AB-100\.md`/);
    assert.match(told(request), kind === 'change' ? /under `# Decisions` in `docs\/map\/AB-100\.md`/ : /to the heading `# Withdrawn` in `docs\/map\/AB-100\.md` \(make that heading after `# Proposed` if that file has none/);
    assert.match(requestInstructions({ project, request, boardDir: '/b' }).message, /File: `docs\/map\/AB-100\.md`/);
  }
  const answer = requestFrom({ map, body: { kind: 'answer', tab: 'specs', question: 'Shop: How late?', choice: 'Nine.' } });
  assert.equal(answer.path, 'docs/map/AB-100.md');
  assert.match(told(answer), /whose line is `Shop: How late\?`.*in a new file in `docs\/map\/`, named after its number \(D230 goes in `docs\/map\/D230\.md`\)/s);
  assert.match(told(answer), /in `docs\/map\/AB-100\.md`/);
  assert.doesNotMatch(requestInstructions({ project, request: answer, boardDir: '/b' }).message, /new file/);
});

test('in a project with one map file a request is what it was', () => {
  const one = { text: MAIN, version: 'v' };
  const request = requestFrom({ map: one, body: { kind: 'answer', tab: 'specs', question: 'Team: Which colour?', choice: 'Blue.' } });
  assert.equal(request.path, 'docs/map.md');
  assert.equal('folder' in request, false);
  assert.doesNotMatch(told(request), /new file|docs\/map\//);
  const line = parseMap(MAIN).decisions[0].raw;
  const change = requestFrom({ map: one, body: { kind: 'withdraw', tab: 'specs', decision: '0001', line, text: 'Gone.' } });
  assert.equal(change.path, 'docs/map.md');
  assert.match(told(change), /if the map has none/);
});

/* ---------- on the screen and in status ---------- */

const page = (map, over = {}) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], briefs: [], map, ...over }, { project: 'x', view: 'specs' }, null, { ic: () => '', href: () => '#', say: () => '', folds: {}, requests: [] });

test('Specs names the file of a mistake, and says when the map comes from the folder too', () => {
  const broken = { text: joinMap(MAIN, [{ name: 'AB-2.md', text: lines('# Decisions', '- nonsense') }]), url: 'https://example.test/map', base: null, folder: true };
  assert.match(page(broken), /<li>docs\/map\/AB-2\.md line 2: A decision looks like/);
  assert.match(page(broken), /docs\/map\.md<\/a> and the folder docs\/map\/ on GitHub/);
  assert.match(page(broken), /every view is drawn from docs\/map\.md and docs\/map\/;/);
  assert.match(page({ text: MAIN, base: null }), /every view is drawn from docs\/map\.md;/);
  assert.match(page({ text: MAIN, url: 'https://example.test/map', base: null }), /docs\/map\.md<\/a> on GitHub/);
  assert.match(page(null, { mapUnread: 'Couldn’t read docs/map/AB-2.md on GitHub: it is too large.' }), /The map could not be read/);
});

test('the page hears that the map has a folder, and a module’s page says so', () => {
  const read = { url: 'https://example.test/map', text: joinMap(MAIN.replace('- place: middle', '- place: middle, module'), [PIECES[0]]), version: 'v', folder: true };
  const shown = mapOf({ repo: 'o/r' }, read, null);
  assert.equal(shown.folder, true);
  assert.equal('folder' in mapOf({ repo: 'o/r' }, { url: 'u', text: MAIN }, null), false);
  const modulePage = (m) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], briefs: [], map: m }, { project: 'x', view: 'specs' }, 'team', { ic: () => '', href: () => '#', say: () => '', folds: {}, requests: [] });
  assert.match(modulePage(shown), /this part in docs\/map\.md and docs\/map\/, the files the agents read/);
  assert.match(modulePage({ ...shown, folder: false }), /this part in docs\/map\.md, the file the agents read/);
});

test('`status` names a mistake in the map with its file, and says nothing without one', () => {
  const text = (mapProblems) => statusText({ name: 'X', cards: [], columns: [], mapProblems });
  assert.match(text(parseMap(joinMap(MAIN, [{ name: 'AB-2.md', text: 'loose' }])).problems), /## Mistakes in the specs map\n- docs\/map\/AB-2\.md line 1: This line stands before/);
  assert.match(text([{ line: 3, text: 'Wrong.' }]), /- Line 3: Wrong\./);
  assert.doesNotMatch(text([]), /Mistakes/);
  assert.doesNotMatch(text(null), /Mistakes/);
});

/* ---------- from GitHub ---------- */

async function github(t, start) {
  const fake = await fakeGitHub({ map: MAIN, ...start });
  const old = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = old;
    await removeTempDir(fake.bin);
  });
  return fake;
}
const folder = Object.fromEntries(PIECES.map((p) => [p.name, p.text]));
const repo = { id: 'a', repo: 'o/r', account: 'invented' };
const questions = async (fake) => (await fake.counted()).map((c) => c.a.join(' ')).filter((c) => c.includes('mapFolder'));

test('GitHub: without the folder the map is docs/map.md as before; three pieces come in the one question already asked', async (t) => {
  const fake = await github(t);
  const before = await readFiles(repo);
  assert.deepStrictEqual(before.map, { url: 'https://example.test/map', text: MAIN, version: 'm1' });
  const calls = (await fake.counted()).length;
  await fake.set({ folder });
  const after = await readFiles(repo);
  assert.equal(after.map.text, joined());
  assert.equal(after.map.folder, true);
  assert.equal(after.complete, true);
  assert.equal((await fake.counted()).length, calls * 2);
  assert.equal((await questions(fake)).length, 2);
  assert.ok((await questions(fake)).every((q) => q.includes('HEAD:docs/adr') && q.includes('HEAD:docs/map"')));
  assert.notEqual(after.map.version, 'm1');
  await fake.set({ folder: { ...folder, 'AB-9.md': `${folder['AB-9.md']}\n- does: More.` } });
  assert.notEqual((await readFiles(repo)).map.version, after.map.version);
});

test('GitHub: a folder that can’t be read, and a file it cuts off, give an unread map and never a part of it', async (t) => {
  const fake = await github(t, { folder: { ...folder, 'AB-9.md': { text: '# Par', isTruncated: true } } });
  const cut = await readFiles(repo);
  assert.equal(cut.map, null);
  assert.match(cut.mapUnread, /docs\/map\/AB-9\.md/);
  assert.equal(cut.complete, false);
  await fake.set({ folder: { 'AB-9.md': { text: null, isBinary: true } } });
  assert.match((await readFiles(repo)).mapUnread, /docs\/map\/AB-9\.md/);
  await assert.rejects(readMap('o/r', 'invented'), /docs\/map\/AB-9\.md/);
  await fake.set({ folder, failing: 'object(expression' });
  const down = await readFiles(repo);
  assert.equal(down.map, null);
  assert.match(down.mapUnread, /docs\/map\//);
});

test('GitHub: the documents fail to read but there is no folder: the map is shown as before', async (t) => {
  await github(t, { failing: 'HEAD:docs/adr' });
  const got = await readFiles(repo);
  assert.equal(got.mapUnread, null);
  assert.equal(got.map.text, MAIN);
  assert.ok(got.docsUnread);
});

test('GitHub: the reading of one command (`readMap`) has the pieces too, and without docs/map.md there is no map', async (t) => {
  const fake = await github(t, { folder });
  assert.equal((await readMap('o/r', 'invented')).text, joined());
  await fake.set({ map: null });
  assert.equal(await readMap('o/r', 'invented'), null);
  assert.equal((await readFiles(repo)).map, null);
});

test('GitHub: a change in one piece is noticed by the next reading that is kept', async (t) => {
  const fake = await github(t, { folder });
  const memory = createMemory();
  const first = await memory.read(repo);
  await fake.set({ head: 'b'.repeat(40), folder: { ...folder, 'AB-11.md': lines('# Decisions', '- D11 Team: Why? So.') } });
  const second = await memory.read(repo);
  assert.equal(parseMap(second.map.text).decisions.length, parseMap(first.map.text).decisions.length + 1);
});

/* ---------- from disk, and the commands ---------- */

async function copy(t) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-pieces-'));
  t.after(() => removeTempDir(dir));
  for (const f of ['team', 'team.mjs', 'src', 'public', 'package.json']) await cp(join(here, f), join(dir, f), { recursive: true, filter: (x) => !x.endsWith('my-rules.md') });
  await mkdir(join(dir, 'work', 'docs', 'map'), { recursive: true });
  await mkdir(join(dir, 'sessions'));
  await writeFile(join(dir, 'work', 'docs', 'map.md'), MAIN);
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, projects: [{ id: 'p', name: 'P', code: 'P1AB', repo: 'o/r', account: 'invented' }] }));
  return dir;
}
const command = (dir, path, ...args) => new Promise((resolve) => execFile(process.execPath, ['team.mjs', ...args], { cwd: dir, env: { ...process.env, PATH: path, AGENT_BOARD_SESSIONS: join(dir, 'sessions') } }, (e, out, err) => resolve({ code: e?.code ?? 0, out, err })));

test('from disk the folder map/ next to docs/map.md comes along; another file name does not', async (t) => {
  const dir = await copy(t);
  const file = join(dir, 'work', 'docs', 'map.md');
  assert.equal(await readMapFiles(file), MAIN);
  for (const p of PIECES) await writeFile(join(dir, 'work', 'docs', 'map', p.name), p.text);
  await writeFile(join(dir, 'work', 'docs', 'map', 'notes.txt'), 'no piece');
  await mkdir(join(dir, 'work', 'docs', 'map', 'old.md'));
  assert.equal(await readMapFiles(file), joined());
  const other = join(dir, 'work', 'docs', 'other.md');
  await writeFile(other, MAIN);
  assert.equal(await readMapFiles(other), MAIN);
});

test('a folder map/ that can’t be opened is reported, never left out', async (t) => {
  const dir = await copy(t);
  const folder = join(dir, 'work', 'docs', 'map');
  await rm(folder, { recursive: true });
  // A link to itself: opening it fails with ELOOP, also for someone who may read everything.
  await symlink('map', folder);
  await assert.rejects(readMapFiles(join(dir, 'work', 'docs', 'map.md')), { code: 'ELOOP' });
});

test('`map` finds a mistake that is only in map/, and `security` knows a part that is only there', async (t) => {
  const dir = await copy(t);
  const file = join(dir, 'work', 'docs', 'map.md');
  await writeFile(join(dir, 'work', 'docs', 'map', 'AB-2.md'), lines('# Parts', '## Warehouse', 'Keeps.', '- place: right', '# Decisions', '- nonsense'));
  const bad = await command(dir, process.env.PATH, 'map', 'p', file);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /- docs\/map\/AB-2\.md line 6: A decision looks like/);
  const security = join(dir, 'work', 'docs', 'security.md');
  const template = readFileSync(join(here, 'team', 'templates', 'security.md'), 'utf8').replace(/^(- Part:).*$/gm, '$1 Warehouse');
  await writeFile(security, template);
  const checked = await command(dir, process.env.PATH, 'security', 'p', security);
  assert.doesNotMatch(checked.err, /is not a part on the map/);
  // A piece that can't be read is said, and the map is not swapped for another one in silence.
  await symlink(join(dir, 'gone.md'), join(dir, 'work', 'docs', 'map', 'AB-3.md'));
  const broken = await command(dir, process.env.PATH, 'security', 'p', security);
  assert.match(broken.out + broken.err, /could not be checked\. ENOENT.*AB-3\.md/);
});

test('`status` and `open` name a mistake of a piece once', async (t) => {
  const dir = await copy(t);
  const fake = await fakeGitHub({ map: MAIN, folder: { 'AB-2.md': 'loose' }, issues: [{ number: 1, title: 'P-1 · One', url: 'https://example.test/1', state: 'OPEN', stateReason: null, body: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', closedAt: null, labels: { nodes: [] }, subIssues: { nodes: [] }, author: OWNER }] });
  t.after(() => removeTempDir(fake.bin));
  for (const name of ['status', 'open']) {
    const got = await command(dir, `${fake.bin}${delimiter}${process.env.PATH}`, name, 'p');
    assert.equal(got.out.match(/## Mistakes in the specs map\n- docs\/map\/AB-2\.md line 1:/g)?.length, 1, `${name}: ${got.err}${got.out}`);
    assert.equal(got.out.match(/## Mistakes/g).length, 1, name);
  }
});

test('two files that say something different about where one part runs are a mistake that names both, and the same place twice is fine', () => {
  const main = lines('# Parts', '## Team', '- place: middle', '- runs: Web server');
  const same = parseMap(joinMap(main, [{ name: 'AB-2.md', text: lines('# Parts', '## Team', '- runs: web server') }]));
  assert.deepEqual([same.problems, same.parts[0].runs], [[], 'Web server']);
  const other = parseMap(joinMap(main, [{ name: 'AB-2.md', text: lines('# Parts', '## Team', '- does: x', '- runs: A laptop') }]));
  assert.deepEqual(other.problems, [{ file: 'docs/map/AB-2.md', line: 4, text: '"Team" runs somewhere else in docs/map.md than in docs/map/AB-2.md.' }]);
  assert.equal(other.parts[0].runs, 'Web server');
});
