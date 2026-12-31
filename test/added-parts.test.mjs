// The parts a pull request adds to the map (AB-300). The maps are invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addedParts, addedPartsReader, ASK_AGAIN, changesMap, partsFor } from '../src/added-parts.mjs';
import { mergeBaseArgs, readMapAt } from '../src/github.mjs';
import { joinMap } from '../src/map-files.mjs';

const map = (...names) => `# Parts\n\n${names.map((n) => `## ${n}\nDoes its work.\n- place: middle\n`).join('\n')}`;

test('only what the reviewed map has and the one the branch started from has not is added', () => {
  assert.deepEqual(addedParts(map('Shop'), map('Shop', 'Gifts', 'Vouchers')), ['Gifts', 'Vouchers']);
  assert.deepEqual(addedParts(map('Shop'), map('Shop')), []);
  // Gone or renamed adds nothing but the new name.
  assert.deepEqual(addedParts(map('Shop', 'Stock'), map('Store')), ['Store']);
});

test('a part in a piece of its own counts, and a part outside the product does not', () => {
  const reviewed = joinMap(map('Shop'), [{ name: 'SH-1.md', text: map('Gifts') }]);
  assert.deepEqual(addedParts(map('Shop'), reviewed), ['Gifts']);
  assert.deepEqual(addedParts(map('Shop'), `${map('Shop')}\n## Bank\nPays.\n- place: outside\n`), []);
});

test('without a map at the reviewed commit nothing is added', () => {
  assert.deepEqual(addedParts(map('Shop'), null), []);
  assert.deepEqual(addedParts(null, map('Shop')), ['Shop']);
});

test('only docs/map.md and the pieces in docs/map/ change the map', () => {
  assert.equal(changesMap(['src/a.mjs', 'docs/map.md']), true);
  assert.equal(changesMap(['docs/map/SH-1.md']), true);
  assert.equal(changesMap(['src/a.mjs', 'docs/map.md.bak', 'docs/maps/x.md', 'docs/map/picture.png', 'team/templates/map.md']), false);
  assert.equal(changesMap([]), false);
});

const project = { repo: 'o/r', account: 'invented' };
const pr = (more = {}) => ({ headSha: 'a'.repeat(40), baseRefName: 'main', files: ['docs/map.md'], filesComplete: true, ...more });

test('the map is asked where the branch left and at the reviewed commit, once per commit', async () => {
  const asked = [];
  let time = 0;
  let broken = false;
  const read = addedPartsReader({
    now: () => time,
    base: async (...a) => {
      asked.push(['base', ...a]);
      if (broken) throw new Error('invented trouble');
      return 'b'.repeat(40);
    },
    map: async (repo, commit) => (asked.push(['map', commit[0]]), commit[0] === 'b' ? map('Shop') : map('Shop', 'Gifts')),
  });
  assert.deepEqual(await read(project, pr()), ['Gifts']);
  assert.deepEqual(await read(project, pr()), ['Gifts']);
  assert.deepEqual(asked, [['base', 'o/r', 'main', 'a'.repeat(40), 'invented'], ['map', 'b'], ['map', 'a']]);
  // A question that failed is not asked again for a minute, and then it is.
  broken = true;
  const other = pr({ headSha: 'd'.repeat(40) });
  await assert.rejects(read(project, other), /invented trouble/);
  broken = false;
  time = ASK_AGAIN - 1;
  await assert.rejects(read(project, other), /invented trouble/);
  time = ASK_AGAIN;
  assert.deepEqual(await read(project, other), ['Gifts']);
});

test('GitHub is asked only for a part that is not on the map of the main branch, of a pull request that can have changed it', async () => {
  let asked = 0;
  const read = async () => (asked++, ['Gifts']);
  const of = (part, more = {}) => partsFor({ project, pr: pr(more.pr), report: { part }, parts: ['Shop'], read, ...more.args });
  assert.deepEqual(await of('Shop'), ['Shop']);
  assert.deepEqual(await of(undefined), ['Shop']);
  assert.deepEqual(await of('Gifts', { pr: { files: ['src/a.mjs'] } }), ['Shop']);
  // An empty list means any name, and no list that the map could not be read: neither is narrowed or made up.
  assert.deepEqual(await of('Gifts', { args: { parts: [] } }), []);
  assert.equal(await of('Gifts', { args: { parts: null } }), null);
  assert.deepEqual(await of('Gifts', { args: { project: { repo: null } } }), ['Shop']);
  assert.equal(asked, 0);
  assert.deepEqual(await of('Gifts'), ['Shop', 'Gifts']);
  assert.deepEqual(await of('Gifts', { pr: { files: [], filesComplete: false } }), ['Shop', 'Gifts']);
  assert.deepEqual(await of('Nowhere'), ['Shop', 'Gifts']);
  await assert.rejects(of('Gifts', { args: { read: async () => { throw new Error('invented trouble'); } } }), (e) => e.partsUnread === true && /could not be read: invented trouble$/.test(e.message));
});

test('the questions to GitHub are plain reads of a branch and a commit', async () => {
  const head = 'a'.repeat(40);
  assert.deepEqual(mergeBaseArgs({ repo: 'o/r', base: 'release/1 x', head }), ['api', `repos/o/r/compare/release/1%20x...${head}?per_page=1`, '--jq', '.merge_base_commit.sha']);
  for (const wrong of [{ repo: 'o/r/x' }, { head: 'main' }, { base: '' }, { base: 'a..b' }]) assert.throws(() => mergeBaseArgs({ repo: 'o/r', base: 'main', head, ...wrong }), /Not a branch and a commit/);
  await assert.rejects(readMapAt('o/r', 'main', null), /Not a commit/);
});

test('two readings at once ask one time, and a used up limit is not asked until it starts again', async () => {
  let time = 0;
  let asked = 0;
  const read = addedPartsReader({
    now: () => time,
    base: async () => {
      asked++;
      if (asked > 1) throw Object.assign(new Error('invented limit'), { limitUntil: 10 * ASK_AGAIN });
      return 'b'.repeat(40);
    },
    map: async () => map('Shop'),
  });
  assert.deepEqual(await Promise.all([read(project, pr()), read(project, pr())]), [[], []]);
  assert.equal(asked, 1);
  const other = pr({ headSha: 'd'.repeat(40) });
  await assert.rejects(read(project, other), /invented limit/);
  time = 10 * ASK_AGAIN - 1;
  await assert.rejects(read(project, other), /invented limit/);
  assert.equal(asked, 2);
  time++;
  await assert.rejects(read(project, other), /invented limit/);
  assert.equal(asked, 3);
});
