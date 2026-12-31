// What changed lately (AB-154), with a clock of its own. Every project here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { cardsOf, look, marksOf, noteChanges } from '../src/changes.mjs';
import { createMemory } from '../src/github-memory.mjs';
import { changedHtml } from '../public/marks.js';
import { specsHtml } from '../public/specs.js';
import { until } from './auto-merge-board.mjs';
import { board } from './board-on-fake.mjs';
import { fakeGitHub, issue } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const DAY = 86_400_000;
const START = Date.parse('2026-06-01T12:00:00Z');
const day = (n) => START + n * DAY;
const iso = (n) => new Date(day(n)).toISOString();
const doc = (name, text) => ({ name, path: `docs/adr/${name}`, version: `v-${name}`, text });
const adr = (...docs) => [{ id: 'adr', name: 'ADR', docs }];
const MAP = (answer = 'No.') => `# Parts\n\n## Shop\nSells.\n- place: middle, module\n\n# Decisions\n- 1 Shop: Do I need an account? ${answer}\n`;
const exists = (file) => stat(file).then(() => true, () => false);

/** What the board keeps after these looks, each [day, docs, commit day]. */
const after = (...looks) => looks.reduce((saved, [n, docs, commit]) => look(saved, cardsOf({ docs }), { now: day(n), commit: commit === undefined ? null : iso(commit) }) ?? saved, undefined);
const marks = (saved, n) => marksOf(saved, day(n)).docs;

test('a first look marks nothing, and says since when the board looks', () => {
  const saved = after([0, adr(doc('a.md', 'One.')), -3]);
  assert.deepEqual(marksOf(saved, day(0)), { since: iso(0), docs: {}, decisions: {} });
  assert.equal(saved.commit, iso(-3));
});

test('a file that was not there is new and another text is changed, each with the day of the commit in between', () => {
  const first = [0, adr(doc('a.md', 'One.')), -30];
  const added = after(first, [10, adr(doc('a.md', 'One.'), doc('b.md', 'Two.')), 4]);
  assert.deepEqual(marks(added, 10), { 'docs/adr/b.md': { kind: 'new', at: iso(4) } });
  const edited = after(first, [10, adr(doc('a.md', 'One, edited.')), 4]);
  assert.deepEqual(marks(edited, 10), { 'docs/adr/a.md': { kind: 'changed', at: iso(4) } });
});

test('without a newer commit the day is the day the board saw it', () => {
  const first = [0, adr(doc('a.md', 'One.')), -30];
  for (const commit of [undefined, -30, -40]) {
    assert.deepEqual(marks(after(first, [9, adr(doc('a.md', 'Two.')), commit]), 9), { 'docs/adr/a.md': { kind: 'changed', at: iso(9) } }, `commit ${commit}`);
  }
  // Without a commit at the first look, one from before it is not in between.
  const bare = [0, adr(doc('a.md', 'One.'))];
  assert.equal(marks(after(bare, [9, adr(doc('a.md', 'Two.')), -5]), 9)['docs/adr/a.md'].at, iso(9));
});

test('after 14 days the line is gone', () => {
  const saved = after([0, adr(doc('a.md', 'One.'))], [1, adr(doc('a.md', 'Two.'))]);
  assert.equal(Object.keys(marks(saved, 15)).length, 1);
  assert.deepEqual(marks(saved, 15.01), {});
});

test('only white space, and a new stamp on a short version, are no change', () => {
  const text = '# A\n\n## In short\nOne.\n\nShort text checked: 2026-05-01 · aaaaaaaaaaaa · bbbbbbbbbbbb\n\n## Details\nTwo words.';
  const saved = after([0, adr(doc('a.md', text))]);
  const same = [text.replace('Two words.', 'Two   words.\n\n'), text.replace('2026-05-01 · aaaaaaaaaaaa', '2026-06-02 · cccccccccccc'), text.replaceAll('\n', '\r\n')];
  for (const other of same) assert.equal(look(saved, cardsOf({ docs: adr(doc('a.md', other)) }), { now: day(1) }), null, other);
  assert.notEqual(look(saved, cardsOf({ docs: adr(doc('a.md', text.replace('One.', 'Other.'))) }), { now: day(1) }), null);
});

test('a card that goes away and comes back is not new again, and a text that cannot be read keeps what it had', () => {
  const other = doc('b.md', 'Two.');
  // While it is away something else is written down, and it is still not forgotten.
  const saved = after([0, adr(doc('a.md', 'One.'), other)], [1, adr(doc('b.md', 'Two, edited.'))], [2, adr(doc('a.md', null))], [3, adr(doc('a.md', 'One.'))]);
  assert.equal(marks(saved, 3)['docs/adr/a.md'], undefined);
});

test('a decision of the map is a card by its number, and a design rule is one too; Security is not', () => {
  const cards = cardsOf({ docs: [{ id: 'design', docs: [doc('d.md', 'D.')] }, { id: 'security', docs: [doc('s.md', 'S.')] }], map: MAP() });
  assert.deepEqual(cards.map((c) => c.key), ['docs/adr/d.md', 'decision:1']);
  const saved = look(look(undefined, cards, { now: day(0) }), cardsOf({ map: MAP('Yes.') }), { now: day(1) });
  assert.deepEqual(marksOf(saved, day(1)).decisions, { 1: { kind: 'changed', at: iso(1) } });
});

test('a number that stands twice in the map is one card, so it does not change at every look', () => {
  const cards = cardsOf({ map: `${MAP()}- 1 Shop: Can I pay later? No.\n` });
  assert.deepEqual(cards.map((c) => c.key), ['decision:1']);
  assert.equal(look(look(undefined, cards, { now: day(0) }), cards, { now: day(1) }), null);
});

async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), 'board-changes-'));
  t.after(() => removeTempDir(root));
  return { root, file: join(root, 'data', 'p', 'changes.json') };
}

test('two looks without a change write nothing, and a reading that is not fresh writes nothing', async (t) => {
  const { root, file } = await folder(t);
  const see = (n, text, fresh = true) => noteChanges(root, 'p', { fresh, readAt: day(n), docs: adr(doc('a.md', text)), now: day(n) });
  assert.deepEqual(await see(0, 'One.', false), { marks: null }, 'before the first fresh reading nothing is known');
  assert.equal(await exists(file), false);
  await see(1, 'One.');
  const old = new Date('2026-01-01T00:00:00Z');
  await utimes(file, old, old);
  await see(2, 'One.');
  const { marks: shown } = await see(3, 'Two.', false);
  assert.deepEqual(shown.docs, {});
  assert.equal((await stat(file)).mtimeMs, old.getTime());
});

test('a reading older than one that was written does not write over it', async (t) => {
  const { root } = await folder(t);
  const see = (readAt, text) => noteChanges(root, 'p', { fresh: true, readAt, docs: adr(doc('a.md', text)), now: day(1) });
  await see(day(0), 'One.');
  await see(day(1), 'Two.');
  const { marks: shown } = await see(day(0.5), 'One.');
  const saved = JSON.parse(await readFile(join(root, 'data', 'p', 'changes.json'), 'utf8'));
  assert.equal(saved.items['docs/adr/a.md'].print, look(undefined, cardsOf({ docs: adr(doc('a.md', 'Two.')) }), { now: 0 }).items['docs/adr/a.md'].print);
  assert.equal(shown.docs['docs/adr/a.md'].kind, 'changed');
});

test('a broken file is not overwritten and gives one notice', async (t) => {
  const { root, file } = await folder(t);
  await mkdir(dirname(file), { recursive: true });
  for (const broken of ['{ not json', '[1]', '{"since":1}']) {
    await writeFile(file, broken);
    const said = await noteChanges(root, 'p', { fresh: true, readAt: day(1), docs: adr(doc('a.md', 'One.')), now: day(1) });
    assert.equal(said.marks, null);
    assert.match(said.notice, /data\/p\/changes\.json/);
    assert.equal(await readFile(file, 'utf8'), broken);
  }
});

test('the line says new or changed and how many days ago', () => {
  const at = new Date(2026, 5, 10, 23, 0);
  const said = (kind, now) => changedHtml({ kind, at: at.toISOString() }, now.getTime()).replace(/<[^>]*>/g, '');
  assert.equal(said('new', new Date(2026, 5, 16, 9, 0)), 'New 6 days ago');
  assert.equal(said('changed', new Date(2026, 5, 11, 1, 0)), 'Changed 1 day ago');
  assert.equal(said('changed', new Date(2026, 5, 10, 23, 30)), 'Changed today');
  assert.match(changedHtml({ kind: 'new', at: at.toISOString() }), /class="tag later"/);
});

test('a decision that changed says so on Specs', () => {
  const ui = { href: () => '#', ic: () => '', say: (t) => t, folds: {}, now: day(3) };
  const d = { id: 'p', name: 'Invented', repo: 'o/r', map: { text: MAP(), base: null }, changes: { since: iso(0), decisions: { 1: { kind: 'changed', at: iso(0) } } }, epics: [] };
  assert.match(specsHtml(d, { project: 'p', view: 'specs' }, null, ui), /Changed 3 days ago/);
  assert.doesNotMatch(specsHtml({ ...d, changes: { since: iso(0), decisions: {} } }, { project: 'p', view: 'specs' }, null, ui), /days ago/);
});

const specs = (more = {}) => {
  const d = { id: 'p', name: 'Invented', repo: 'o/r', map: { text: `${MAP()}- 2 Shop: Can I pay later? No.\n`, base: null }, changes: { since: iso(-30), decisions: { 1: { kind: 'changed', at: iso(0) } } }, epics: [] };
  return specsHtml(d, { project: 'p', view: 'specs' }, null, { href: () => '#', ic: () => '', say: (t) => t, folds: {}, now: day(3), ...more });
};
const words = (html) => html.replace(/<[^>]*>/g, '');

test('Specs has the choice too, and its closed fold says how many decisions changed', () => {
  const all = specs();
  assert.match(words(all), /Why it is built this way 2.*1 changed/);
  assert.match(all, /aria-label="Which decisions"/);
  assert.match(words(all), /All 2Changed in 14 days 1/);
  assert.match(all, /Can I pay later/);
  const only = specs({ recent: true });
  assert.match(only, /Do I need an account/);
  assert.doesNotMatch(only, /Can I pay later/);
  assert.match(words(only), /1 of 2 technical decisions\.Showing what changed only\. Show all/);
});

test('a decision that waits for you is named while the choice hides it', () => {
  const requests = [{ tab: 'specs', decision: '2', state: 'pr', n: 1, pr: { number: 3 } }];
  assert.match(words(specs({ recent: true, requests })), /This filter hides 1 card that waits for you: “Can I pay later\?”/);
  assert.doesNotMatch(specs({ requests }), /This filter hides/);
  assert.doesNotMatch(specs({ recent: true }), /This filter hides/);
});

test('the board notes a change of what GitHub has, and not of a reading that failed', async (t) => {
  const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
  const b = await board(t, { refreshSeconds: 0, start: { issues: [issue(1)], adr: { '0001-a.md': '# A' }, map: MAP(), docsDay: ago(30) } });
  const file = join(b.dir, 'data', 'p', 'changes.json');
  const first = await b.get();
  assert.deepEqual(first.changes.decisions, {});
  assert.equal(first.docs[0].docs[0].changed, undefined);
  const before = await readFile(file, 'utf8');
  assert.match(before, /docs\/adr\/0001-a\.md/);
  assert.equal(JSON.parse(before).commit, b.fake.state.docsDay, 'the commit day is asked of GitHub');

  // Each way a reading can be half: nothing of it is written down. Each waits until the page shows that reading.
  const read = async (more, shows) => {
    await b.fake.set(more);
    return until(async () => {
      const data = await b.get();
      return shows(data) && data;
    });
  };
  await read({ head: 'b'.repeat(40), map: MAP('Yes.'), failing: 'adr:object' }, (data) => data.docs.length === 0 && data.map?.text.includes('Yes.'));
  assert.equal(await readFile(file, 'utf8'), before, 'the documents could not be read');
  await read({ head: 'c'.repeat(40), map: MAP(), adr: { '0001-a.md': '# A, edited' }, failing: '/contents/docs/map.md' }, (data) => data.mapUnread && data.docs[0]?.docs[0].title === 'A, edited');
  assert.equal(await readFile(file, 'utf8'), before, 'the map could not be read');

  const day2 = ago(2);
  const then = await read({ head: 'd'.repeat(40), map: MAP('Yes.'), adr: { '0001-a.md': '# A', '0002-b.md': '# B' }, docsDay: day2, failing: '' }, (data) => data.docs[0]?.docs[1]?.changed);
  assert.deepEqual(then.docs[0].docs[1].changed, { kind: 'new', at: day2 });
  assert.deepEqual(then.changes.decisions, { 1: { kind: 'changed', at: day2 } });

  // With GitHub away the last reading stays on the page; it is not a new look.
  await read({ down: true }, (data) => data.problems.some((p) => p.includes('502')));
  await rm(file);
  await b.get();
  assert.equal(await exists(file), false);
});

test('a reading saved before this start is not written down', async (t) => {
  const fake = await fakeGitHub({ issues: [issue(1)], adr: { '0001-a.md': '# A' } });
  const { root } = await folder(t);
  const path = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = path;
    await removeTempDir(fake.bin);
  });
  const project = { id: 'p', name: 'Invented', repo: 'o/r' };
  await createMemory({ root, now: () => Date.now() - 3 * 3_600_000 }).read(project);
  const last = await readFile(join(root, 'data', 'p', 'github', 'last.json'), 'utf8');
  const b = await board(t, {
    start: { issues: [issue(1)], adr: { '0001-a.md': '# A' }, slow: 4000 },
    prepare: async (dir) => {
      await mkdir(join(dir, 'data', 'p', 'github'), { recursive: true });
      await writeFile(join(dir, 'data', 'p', 'github', 'last.json'), last);
    },
  });
  const shown = await b.get();
  assert.equal(shown.reading, true);
  assert.equal(shown.changes, undefined);
  assert.equal(await exists(join(b.dir, 'data', 'p', 'changes.json')), false);
});
