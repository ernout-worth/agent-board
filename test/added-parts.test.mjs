// The parts a pull request adds to the map (AB-300). The maps are invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addedParts, changesMap } from '../src/added-parts.mjs';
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
